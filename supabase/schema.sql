-- ============================================================
--  FORMULÁRIO DE MELHORIAS — WISE IMOB
--  Cole este arquivo inteiro no SQL Editor do Supabase e execute.
--  É idempotente: pode rodar de novo sem quebrar nada.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1. TABELA PRINCIPAL
-- ------------------------------------------------------------
create table if not exists public.respostas (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),

  nome        text not null check (char_length(btrim(nome)) between 2 and 120),
  email       text check (email is null or email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  imobiliaria text not null check (char_length(btrim(imobiliaria)) between 2 and 120),

  -- Espelha exatamente os "value" do bloco PERGUNTAS do front.
  volume_analises text not null check (volume_analises in ('0 a 5', '6 a 10', '11 a 15', '16+')),

  -- Nota de 0 a 10 da barra de arrastar.
  nota smallint not null check (nota between 0 and 10),

  -- Auditoria. Apague estas duas colunas se não quiser coletar.
  ip_address  text,
  user_agent  text
);

comment on table public.respostas is 'Uma linha por envio do formulário de melhorias.';

-- ------------------------------------------------------------
-- 2. TABELA FILHA — CAMPOS ABERTOS
--    Uma linha por texto. Assim dá para ler, filtrar e categorizar
--    cada ponto de melhoria depois, sem quebrar JSON na mão.
-- ------------------------------------------------------------
create table if not exists public.melhorias (
  id          uuid primary key default gen_random_uuid(),
  resposta_id uuid not null references public.respostas(id) on delete cascade,
  ordem       smallint not null,
  texto       text not null check (char_length(btrim(texto)) > 0),
  created_at  timestamptz not null default now(),

  unique (resposta_id, ordem)
);

comment on table public.melhorias is 'Textos livres do formulário; N por resposta, na ordem em que foram escritos.';

-- ------------------------------------------------------------
-- 3. ÍNDICES
-- ------------------------------------------------------------
create index if not exists respostas_created_at_idx  on public.respostas (created_at desc);
create index if not exists respostas_imobiliaria_idx on public.respostas (btrim(lower(imobiliaria)));
create index if not exists respostas_nota_idx        on public.respostas (nota);
create index if not exists respostas_volume_idx      on public.respostas (volume_analises);
create index if not exists melhorias_resposta_idx    on public.melhorias (resposta_id);

-- ------------------------------------------------------------
-- 4. RLS
--    Ligado nas duas tabelas e SEM policy nenhuma de propósito:
--    isso bloqueia anon e authenticated por completo. O back-end
--    entra com a chave service_role, que ignora RLS.
--    Nunca exponha a service_role no front.
-- ------------------------------------------------------------
alter table public.respostas enable row level security;
alter table public.melhorias enable row level security;

revoke all on table public.respostas from anon, authenticated;
revoke all on table public.melhorias from anon, authenticated;

-- ------------------------------------------------------------
-- 5. GRAVAÇÃO ATÔMICA
--    A resposta e seus textos precisam entrar juntos. Via REST
--    seriam dois inserts separados: se o segundo falhasse, sobraria
--    uma resposta órfã e o front mostraria "registrado" para algo
--    incompleto. Esta função resolve os dois numa transação só e
--    devolve o id — que é a prova de gravação que o front exige.
-- ------------------------------------------------------------
create or replace function public.registrar_resposta(dados jsonb)
returns table (id_resposta uuid, criado_em timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id      uuid;
  v_criado  timestamptz;
begin
  insert into public.respostas (
    nome, email, imobiliaria, volume_analises, nota, ip_address, user_agent
  )
  values (
    btrim(dados ->> 'nome'),
    nullif(btrim(coalesce(dados ->> 'email', '')), ''),
    btrim(dados ->> 'imobiliaria'),
    dados ->> 'volumeAnalises',
    (dados ->> 'nota')::smallint,
    nullif(coalesce(dados ->> 'ip', ''), ''),
    nullif(coalesce(dados ->> 'userAgent', ''), '')
  )
  returning respostas.id, respostas.created_at
  into v_id, v_criado;

  insert into public.melhorias (resposta_id, ordem, texto)
  select v_id, item.ord::smallint, btrim(item.texto)
  from jsonb_array_elements_text(coalesce(dados -> 'melhorias', '[]'::jsonb))
       with ordinality as item(texto, ord)
  where btrim(item.texto) <> '';

  return query select v_id, v_criado;
end;
$$;

revoke all on function public.registrar_resposta(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 6. VIEWS DE LEITURA
--    security_invoker fica OFF (padrão), então elas leem os dados
--    normalmente — mas o acesso é revogado de anon/authenticated
--    logo abaixo, senão a API pública do Supabase leria tudo.
-- ------------------------------------------------------------

-- 6.1 Resposta com os textos já agrupados
create or replace view public.respostas_completas as
select
  r.*,
  coalesce(
    (select jsonb_agg(m.texto order by m.ordem)
       from public.melhorias m
      where m.resposta_id = r.id),
    '[]'::jsonb
  ) as melhorias
from public.respostas r;

-- 6.2 Números gerais
create or replace view public.estatisticas as
select
  count(*)                                            as total_respostas,
  count(distinct btrim(lower(imobiliaria)))           as total_imobiliarias,
  round(avg(nota)::numeric, 2)                        as nota_media,
  count(*) filter (where nota >= 9)                   as notas_9_10,
  count(*) filter (where nota between 7 and 8)        as notas_7_8,
  count(*) filter (where nota <= 6)                   as notas_0_6,
  (select count(*) from public.melhorias)             as total_pontos_melhoria,
  max(created_at)                                     as ultima_resposta
from public.respostas;

-- 6.3 Nota média por faixa de volume de análises
create or replace view public.estatisticas_por_volume as
select
  volume_analises,
  count(*)                     as respostas,
  round(avg(nota)::numeric, 2) as nota_media
from public.respostas
group by volume_analises
order by case volume_analises
           when '0 a 5'   then 1
           when '6 a 10'  then 2
           when '11 a 15' then 3
           when '16+'     then 4
         end;

revoke all on public.respostas_completas      from anon, authenticated;
revoke all on public.estatisticas             from anon, authenticated;
revoke all on public.estatisticas_por_volume  from anon, authenticated;
