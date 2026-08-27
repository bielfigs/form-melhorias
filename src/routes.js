import { Router } from 'express';
import { supabase, TABELA, VIEW_COMPLETA } from './supabase.js';
import { respostaSchema, paraPayloadDoBanco } from './schema.js';

export const router = Router();

// ---------- Autenticação simples das rotas de leitura ----------
function exigirAdmin(req, res, next) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return res.status(500).json({ erro: 'ADMIN_TOKEN não configurado.' });

  const enviado = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (enviado !== token) return res.status(401).json({ erro: 'Não autorizado.' });
  next();
}

// ============================================================
//  POST /api/respostas  (público)
// ============================================================
router.post('/respostas', async (req, res) => {
  const parsed = respostaSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      erro: 'Dados inválidos.',
      detalhes: parsed.error.issues.map((i) => ({
        campo: i.path.join('.'),
        mensagem: i.message,
      })),
    });
  }

  const payload = paraPayloadDoBanco(parsed.data, {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });

  // Grava resposta + textos numa transação só (ver schema.sql).
  const { data, error } = await supabase.rpc('registrar_resposta', { dados: payload });

  if (error) {
    console.error('[supabase:rpc registrar_resposta]', error);
    return res.status(500).json({ erro: 'Não foi possível salvar suas respostas.' });
  }

  const linha = Array.isArray(data) ? data[0] : data;

  /* O front só mostra a tela de sucesso se vier { sucesso: true, id }.
     Sem id, nada foi gravado — então devolvemos erro em vez de um 201 vazio. */
  if (!linha?.id_resposta) {
    console.error('[registrar_resposta] retorno sem id:', data);
    return res.status(500).json({ erro: 'A gravação não foi confirmada pelo banco.' });
  }

  res.status(201).json({
    sucesso: true,
    id: linha.id_resposta,
    criadoEm: linha.criado_em,
  });
});

// ============================================================
//  GET /api/respostas  (admin) — lista paginada
//  Filtros: pagina, limite, imobiliaria, notaMin, notaMax, volume
// ============================================================
router.get('/respostas', exigirAdmin, async (req, res) => {
  const pagina = Math.max(1, Number(req.query.pagina) || 1);
  const limite = Math.min(100, Math.max(1, Number(req.query.limite) || 20));
  const de = (pagina - 1) * limite;

  let query = supabase
    .from(VIEW_COMPLETA)
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(de, de + limite - 1);

  if (req.query.imobiliaria) query = query.ilike('imobiliaria', `%${req.query.imobiliaria}%`);
  if (req.query.volume) query = query.eq('volume_analises', req.query.volume);
  if (req.query.notaMin !== undefined) query = query.gte('nota', Number(req.query.notaMin));
  if (req.query.notaMax !== undefined) query = query.lte('nota', Number(req.query.notaMax));

  const { data, error, count } = await query;

  if (error) {
    console.error('[supabase:select respostas]', error);
    return res.status(500).json({ erro: 'Não foi possível listar as respostas.' });
  }

  res.json({
    pagina,
    limite,
    total: count ?? 0,
    totalPaginas: Math.ceil((count ?? 0) / limite),
    dados: data,
  });
});

// ============================================================
//  GET /api/respostas/:id  (admin)
// ============================================================
router.get('/respostas/:id', exigirAdmin, async (req, res) => {
  const { data, error } = await supabase
    .from(VIEW_COMPLETA)
    .select('*')
    .eq('id', req.params.id)
    .maybeSingle();

  if (error) {
    console.error('[supabase:select resposta]', error);
    return res.status(500).json({ erro: 'Não foi possível buscar a resposta.' });
  }
  if (!data) return res.status(404).json({ erro: 'Resposta não encontrada.' });

  res.json(data);
});

// ============================================================
//  DELETE /api/respostas/:id  (admin)
//  O ON DELETE CASCADE apaga os textos junto.
// ============================================================
router.delete('/respostas/:id', exigirAdmin, async (req, res) => {
  const { data, error } = await supabase
    .from(TABELA)
    .delete()
    .eq('id', req.params.id)
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[supabase:delete]', error);
    return res.status(500).json({ erro: 'Não foi possível excluir a resposta.' });
  }
  if (!data) return res.status(404).json({ erro: 'Resposta não encontrada.' });

  res.json({ sucesso: true, id: data.id });
});

// ============================================================
//  GET /api/estatisticas  (admin)
// ============================================================
router.get('/estatisticas', exigirAdmin, async (_req, res) => {
  const [geral, porVolume] = await Promise.all([
    supabase.from('estatisticas').select('*').maybeSingle(),
    supabase.from('estatisticas_por_volume').select('*'),
  ]);

  if (geral.error || porVolume.error) {
    console.error('[supabase:estatisticas]', geral.error || porVolume.error);
    return res.status(500).json({ erro: 'Não foi possível calcular as estatísticas.' });
  }

  res.json({ geral: geral.data, porVolume: porVolume.data });
});

// ============================================================
//  GET /api/health  (público)
// ============================================================
router.get('/health', async (_req, res) => {
  const { error } = await supabase.from(TABELA).select('id', { head: true, count: 'exact' });
  if (error) return res.status(503).json({ status: 'degradado', banco: false });
  res.json({ status: 'ok', banco: true, hora: new Date().toISOString() });
});
