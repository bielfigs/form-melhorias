/* Sobe um Supabase falso + a API num processo só, roda as asserções e sai.
   Serve para validar o contrato do back-end sem precisar do banco real. */
import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PORTA_MOCK = 54399;
const PORTA_API = 3199;

process.env.SUPABASE_URL = `http://127.0.0.1:${PORTA_MOCK}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.ADMIN_TOKEN = 'tok123';
process.env.PORT = String(PORTA_API);
process.env.RATE_LIMIT_MAX = '1000'; // afrouxa só para o teste

const gravados = [];

// ---------- Supabase falso ----------
const mock = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => (corpo += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.includes('/rpc/registrar_resposta')) {
      const { dados } = JSON.parse(corpo || '{}');
      const id = randomUUID();
      gravados.push({ id, ...dados });
      return res.end(JSON.stringify([{ id_resposta: id, criado_em: new Date().toISOString() }]));
    }
    if (req.url.includes('respostas_completas')) {
      res.setHeader('Content-Range', `0-0/${gravados.length}`);
      return res.end(JSON.stringify(gravados.map((g) => ({ ...g, melhorias: g.melhorias }))));
    }
    if (req.url.includes('estatisticas_por_volume')) {
      return res.end(JSON.stringify([{ volume_analises: '6 a 10', respostas: 1, nota_media: 9 }]));
    }
    if (req.url.includes('estatisticas')) {
      return res.end(JSON.stringify({ total_respostas: gravados.length, nota_media: 9 }));
    }
    res.setHeader('Content-Range', '0-0/0');
    res.end('[]');
  });
});

await new Promise((r) => mock.listen(PORTA_MOCK, r));

const { default: app } = await import('./src/server.js');
await new Promise((r) => setTimeout(r, 500));

const base = `http://127.0.0.1:${PORTA_API}`;
let falhas = 0;

async function checar(nome, opcoes, esperado) {
  const { rota = '/api/respostas', metodo = 'GET', corpo, token } = opcoes;
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (token) cabecalhos.Authorization = `Bearer ${token}`;

  const r = await fetch(base + rota, {
    method: metodo,
    headers: cabecalhos,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  const ok = r.status === esperado;
  if (!ok) falhas++;
  console.log(
    `${ok ? 'PASSOU' : 'FALHOU'}  ${nome}\n         esperado ${esperado}, veio ${r.status} :: ${JSON.stringify(json).slice(0, 130)}`
  );
  return json;
}

const valido = {
  nome: 'João da Silva',
  email: 'joao@teste.com',
  imobiliaria: 'Imobiliária Central',
  melhorias: ['O prazo de análise podia ser menor', 'Falta um relatório mensal'],
  volumeAnalises: '6 a 10',
  nota: 9,
};

console.log('\n=== POST /api/respostas ===');
const criado = await checar('envio válido', { metodo: 'POST', corpo: valido }, 201);
console.log('         payload gravado no banco falso:', JSON.stringify(gravados[0]?.melhorias));

await checar('campo aberto em branco', { metodo: 'POST', corpo: { ...valido, melhorias: ['ok', '   '] } }, 400);
await checar('nenhum campo aberto', { metodo: 'POST', corpo: { ...valido, melhorias: [] } }, 400);
await checar('11 campos abertos', { metodo: 'POST', corpo: { ...valido, melhorias: Array(11).fill('x') } }, 400);
await checar('faixa de volume inválida', { metodo: 'POST', corpo: { ...valido, volumeAnalises: '20 a 30' } }, 400);
await checar('nota 11', { metodo: 'POST', corpo: { ...valido, nota: 11 } }, 400);
await checar('nota 0 é válida', { metodo: 'POST', corpo: { ...valido, nota: 0 } }, 201);
await checar('sem nome', { metodo: 'POST', corpo: { ...valido, nome: '' } }, 400);
await checar('sem imobiliária', { metodo: 'POST', corpo: { ...valido, imobiliaria: '' } }, 400);
await checar('e-mail vazio é aceito', { metodo: 'POST', corpo: { ...valido, email: '' } }, 201);
await checar('e-mail inválido', { metodo: 'POST', corpo: { ...valido, email: 'nao-e-email' } }, 400);
await checar('texto gigante (sem limite de caracteres)', { metodo: 'POST', corpo: { ...valido, melhorias: ['a'.repeat(50000)] } }, 201);

console.log('\n=== corpo acima do teto ===');
await checar('payload de 2 MB', { metodo: 'POST', corpo: { ...valido, melhorias: ['a'.repeat(2_000_000)] } }, 413);

console.log('\n=== rotas admin ===');
await checar('lista sem token', {}, 401);
await checar('lista com token errado', { token: 'errado' }, 401);
await checar('lista com token correto', { token: 'tok123' }, 200);
await checar('estatísticas com token', { rota: '/api/estatisticas', token: 'tok123' }, 200);
await checar('health é público', { rota: '/api/health' }, 200);

console.log('\n=== contrato de confirmação exigido pelo front ===');
const temContrato = criado?.sucesso === true && typeof criado?.id === 'string' && criado?.criadoEm;
console.log(`${temContrato ? 'PASSOU' : 'FALHOU'}  resposta traz { sucesso, id, criadoEm }`);
if (!temContrato) falhas++;

console.log(`\n${falhas === 0 ? 'TODOS OS TESTES PASSARAM' : falhas + ' TESTE(S) FALHARAM'}\n`);
process.exit(falhas === 0 ? 0 : 1);
