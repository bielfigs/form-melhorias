import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !chave) {
  throw new Error(
    'Faltam SUPABASE_URL e/ou SUPABASE_SERVICE_ROLE_KEY no .env. ' +
    'Pegue os dois em Settings → API no painel do Supabase.'
  );
}

/* service_role ignora RLS e dá acesso total ao banco.
   Só existe aqui no servidor — nunca no HTML. */
export const supabase = createClient(url, chave, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const TABELA = 'respostas';
export const VIEW_COMPLETA = 'respostas_completas';
