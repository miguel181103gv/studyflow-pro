-- =============================================================================
-- StudyFlow Pro — Migration Idempotente: Módulo JURISPRUDÊNCIA (Fase 1 + Comentário)
-- Pode ser executada mais de uma vez no SQL Editor do Supabase sem erros nem duplicatas.
-- =============================================================================

create extension if not exists "uuid-ossp";

-- -----------------------------------------------------------------------------
-- 1. Tabela principal: public.jurisprudencias
-- -----------------------------------------------------------------------------
create table if not exists public.jurisprudencias (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  tribunal text not null check (tribunal in ('TST', 'STF', 'STJ')),
  tipo text not null,
  numero text not null,
  ementa text not null default '',
  enunciado text not null default '',
  status text not null default 'vigente' check (status in ('vigente', 'cancelada', 'alterada')),
  data_status text,
  historico_redacao text,
  origem text not null default '',
  tese text not null default '',
  materia text not null default '',
  assunto text not null default '',
  tema text not null default '',
  comentario text not null default '',
  comentario_gerado_por_ia boolean not null default false,
  anotacao_pessoal text not null default '',
  prioridade text not null default 'normal' check (prioridade in ('normal', 'alta')),
  favorito boolean not null default false,
  lido boolean not null default false,
  releituras integer not null default 0,
  grifos jsonb not null default '{}'::jsonb,
  artigos_relacionados text[] not null default '{}'::text[],
  sugestoes_ia jsonb,
  lei_seca_source_id text,
  fonte text not null default '',
  data_importacao timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Garantia idempotente de todas as colunas caso a tabela já exista de versão anterior
alter table public.jurisprudencias add column if not exists ementa text not null default '';
alter table public.jurisprudencias add column if not exists historico_redacao text;
alter table public.jurisprudencias add column if not exists origem text not null default '';
alter table public.jurisprudencias add column if not exists tese text not null default '';
alter table public.jurisprudencias add column if not exists materia text not null default '';
alter table public.jurisprudencias add column if not exists assunto text not null default '';
alter table public.jurisprudencias add column if not exists tema text not null default '';
alter table public.jurisprudencias add column if not exists comentario text not null default '';
alter table public.jurisprudencias add column if not exists comentario_gerado_por_ia boolean not null default false;
alter table public.jurisprudencias add column if not exists anotacao_pessoal text not null default '';
alter table public.jurisprudencias add column if not exists sugestoes_ia jsonb;
alter table public.jurisprudencias add column if not exists lei_seca_source_id text;

-- -----------------------------------------------------------------------------
-- 2. Tabela de vínculo com artigos da Lei Seca: public.jurisprudencia_artigos
-- -----------------------------------------------------------------------------
create table if not exists public.jurisprudencia_artigos (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  jurisprudencia_id uuid not null references public.jurisprudencias(id) on delete cascade,
  lei_seca_article_id text,
  lei_nome text not null default '',
  artigo_label text not null,
  confirmado boolean not null default true,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. Índices e Unicidade (impede duplicatas por usuário + perfil + tribunal + tipo + número)
-- -----------------------------------------------------------------------------
create unique index if not exists uq_jurisprudencias_user_profile_key
  on public.jurisprudencias (user_id, profile_id, upper(trim(tribunal)), upper(trim(tipo)), upper(trim(numero)));

create index if not exists idx_jurisprudencias_profile_tribunal
  on public.jurisprudencias (profile_id, tribunal);

create index if not exists idx_jurisprudencias_profile_tipo
  on public.jurisprudencias (profile_id, tipo);

create index if not exists idx_jurisprudencias_profile_numero
  on public.jurisprudencias (profile_id, numero);

create index if not exists idx_jurisprudencias_profile_materia
  on public.jurisprudencias (profile_id, materia);

create index if not exists idx_jurisprudencias_profile_tema
  on public.jurisprudencias (profile_id, tema);

create unique index if not exists uq_jurisprudencia_artigos_link
  on public.jurisprudencia_artigos (jurisprudencia_id, lower(trim(artigo_label)));

create index if not exists idx_jurisprudencia_artigos_profile
  on public.jurisprudencia_artigos (profile_id, lei_seca_article_id);

-- -----------------------------------------------------------------------------
-- 4. Row Level Security (RLS) por usuário
-- -----------------------------------------------------------------------------
alter table public.jurisprudencias enable row level security;
alter table public.jurisprudencia_artigos enable row level security;

do $$
declare
  t text;
begin
  for t in select unnest(array['jurisprudencias', 'jurisprudencia_artigos'])
  loop
    execute format('drop policy if exists "own_data_select" on public.%I', t);
    execute format('create policy "own_data_select" on public.%I for select using (auth.uid() = user_id)', t);
    execute format('drop policy if exists "own_data_insert" on public.%I', t);
    execute format('create policy "own_data_insert" on public.%I for insert with check (auth.uid() = user_id)', t);
    execute format('drop policy if exists "own_data_update" on public.%I', t);
    execute format('create policy "own_data_update" on public.%I for update using (auth.uid() = user_id) with check (auth.uid() = user_id)', t);
    execute format('drop policy if exists "own_data_delete" on public.%I', t);
    execute format('create policy "own_data_delete" on public.%I for delete using (auth.uid() = user_id)', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 5. CONSULTA DE AUDITORIA (Antes / Depois da migração via Assistente no app)
--    Execute separadamente para conferir seus 27 itens na Lei Seca (14 TST, 8 STF, 3 OJs, 1 STJ, 1 genérica)
--    e depois conferir os registros migrados em public.jurisprudencias.
-- -----------------------------------------------------------------------------
-- /*
-- -- ANTES (lendo o snapshot JSON da Lei Seca salvo em ai_reports):
-- with lei_seca_items as (
--   select
--     r.profile_id,
--     jsonb_array_elements((r.content_markdown::jsonb)->'articles') as item
--   from public.ai_reports r
--   where r.period_type = '__SYNC_LEI_SECA__'
-- )
-- select
--   case
--     when (item->>'lawName' || ' ' || item->>'title') ~* 's[úu]mula\s+vinculante' then 'Súmulas Vinculantes STF'
--     when (item->>'lawName' || ' ' || item->>'title') ~* '\boj\b|orienta[çc][ãa]o\s+jurisprudencial' and (item->>'lawName' || ' ' || item->>'title') ~* '\btst\b' then 'OJs TST'
--     when (item->>'lawName' || ' ' || item->>'title') ~* 's[úu]mula' and (item->>'lawName' || ' ' || item->>'title') ~* '\btst\b' then 'Súmulas TST'
--     when (item->>'lawName' || ' ' || item->>'title') ~* 's[úu]mula' and (item->>'lawName' || ' ' || item->>'title') ~* '\bstf\b' then 'Súmulas STF'
--     when (item->>'lawName' || ' ' || item->>'title') ~* 's[úu]mula' and (item->>'lawName' || ' ' || item->>'title') ~* '\bstj\b' then 'Súmulas STJ'
--     when (item->>'lawName' || ' ' || item->>'title') ~* 's[úu]mula|\boj\b' then 'Súmulas (sem tribunal)'
--     else 'Lei Seca (não jurisprudência)'
--   end as categoria,
--   count(*) as total
-- from lei_seca_items
-- group by 1
-- order by 2 desc;
--
-- -- DEPOIS (conferindo public.jurisprudencias):
-- select tribunal, tipo, count(*) as total
-- from public.jurisprudencias
-- group by tribunal, tipo
-- order by tribunal, tipo;
-- */
