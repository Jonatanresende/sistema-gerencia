-- =============================================================================
-- 0041 — TAGS
-- =============================================================================
--
-- Etiquetas que a equipe cria e põe nas pessoas: "VIP", "Orçamento enviado",
-- "Indicação". Aparecem em Conversas (no painel da direita, no cartão de cada
-- conversa e no filtro), na ficha do lead, e em Leads e Clientes (com filtro).
--
-- A TAG É DA PESSOA, não da conversa: no Núcleo cada conversa é de um lead
-- (`crm_clinica_dados`), e a tag vai junto para toda tela onde ele aparece.
--
-- ── QUEM PODE O QUÊ (decisão do produto) ────────────────────────────────────
--
--   | O que                          | Quem                          |
--   |--------------------------------|-------------------------------|
--   | ver as tags                    | qualquer usuário ativo        |
--   | criar uma tag                  | qualquer usuário ativo        |
--   | pôr e tirar tag de uma pessoa  | qualquer usuário ativo        |
--   | renomear uma tag               | só o administrador            |
--   | excluir uma tag                | só o administrador            |
--
-- Quem cria NÃO exclui a própria tag: a lista é da equipe, e uma tag que
-- some leva junto a marcação de todas as pessoas que a tinham. Renomear tem a
-- mesma regra: "VIP" virando "Inadimplente" muda o sentido para todo mundo.
-- Quem recusa é o banco (seção 4), não a tela.
--
-- ── A COR ───────────────────────────────────────────────────────────────────
--
-- O sistema escolhe, e ninguém troca: `cor` é o número de uma das 8 cores da
-- paleta da tela (`src/lib/tags.ts`), a menos usada no momento da criação —
-- assim as primeiras 8 tags saem todas diferentes.
--
-- ── O NOME ──────────────────────────────────────────────────────────────────
--
-- Único na equipe, sem diferença de maiúscula ("VIP" e "vip" são a mesma), de
-- 1 a 30 caracteres. Os espaços repetidos viram um.
--
-- ── PESSOA APAGADA ──────────────────────────────────────────────────────────
--
-- `lead_tags` cai junto (`on delete cascade`). E o registro de "pôs/tirou a
-- tag" tem `lead_id`, então o `registro_anonimizar_lead()` (0039) tira o nome
-- da pessoa dele também.
--
-- Documentação: DATABASE.md seção 4.27
-- =============================================================================


-- =============================================================================
-- 1. AS TABELAS
-- =============================================================================

create table if not exists public.tags (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null,
  -- Índice na paleta da tela (0 a 7). Escolhido pelo trigger.
  cor         smallint not null default 0,
  criado_por  uuid references public.usuarios (id) on delete set null,
  created_at  timestamptz not null default now(),

  constraint tags_nome_tamanho check (char_length(nome) between 1 and 30),
  constraint tags_cor_paleta check (cor between 0 and 7)
);

create unique index if not exists tags_nome_unico on public.tags (lower(nome));

-- Uma linha = esta pessoa tem esta tag.
create table if not exists public.lead_tags (
  lead_id     uuid not null references public.crm_clinica_dados (id) on delete cascade,
  tag_id      uuid not null references public.tags (id) on delete cascade,
  criado_por  uuid references public.usuarios (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (lead_id, tag_id)
);

-- A chave primária já serve "as tags desta pessoa"; este serve "quem tem esta
-- tag" (o filtro, e a contagem antes de excluir).
create index if not exists lead_tags_tag on public.lead_tags (tag_id);


-- =============================================================================
-- 2. O QUE OS TRIGGERS ARRUMAM
-- =============================================================================

create or replace function public.tags_arrumar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.nome := regexp_replace(btrim(new.nome), '\s+', ' ', 'g');

  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.criado_por := auth.uid();
    end if;
    -- A cor menos usada; no empate, a primeira da paleta.
    select c into new.cor
      from generate_series(0, 7) as c
     order by (select count(*) from public.tags t where t.cor = c), c
     limit 1;
  else
    -- Quem criou e a cor não mudam. `criado_por` só vira nulo: é o
    -- `on delete set null` do usuário excluído.
    if new.criado_por is distinct from old.criado_por and new.criado_por is not null then
      new.criado_por := old.criado_por;
    end if;
    new.cor := old.cor;
  end if;

  return new;
end;
$$;

drop trigger if exists tags_arrumar on public.tags;
create trigger tags_arrumar
  before insert or update on public.tags
  for each row execute function public.tags_arrumar();

create or replace function public.lead_tags_arrumar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.criado_por := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists lead_tags_arrumar on public.lead_tags;
create trigger lead_tags_arrumar
  before insert on public.lead_tags
  for each row execute function public.lead_tags_arrumar();


-- =============================================================================
-- 3. NO REGISTRO DE ATIVIDADES (0039) — área "Tags"
--
--   criou a tag VIP                         (tags, insert)
--   renomeou a tag VIP  → detalhes          (tags, update)
--   excluiu a tag VIP   → quantas pessoas   (tags, delete — ANTES de apagar,
--                                            senão a cascata já levou a conta)
--   pôs a tag "VIP" em Maria                (lead_tags, insert)
--   tirou a tag "VIP" de Maria              (lead_tags, delete)
--
-- A cascata (tag excluída, pessoa apagada) NÃO gera um "tirou" por pessoa: o
-- `registro_lead_tags` pula quando a tag ou a pessoa já não existem.
-- =============================================================================

create or replace function public.registro_tags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  d jsonb;
  n integer;
begin
  -- ⚠️ No DELETE este trigger é BEFORE: devolver nulo CANCELARIA a exclusão.
  -- Por isso o `old` em toda saída do DELETE, inclusive a de "sem autor".
  if autor is null then
    return case when tg_op = 'DELETE' then old end;
  end if;

  if tg_op = 'INSERT' then
    perform public.registro_gravar(autor, 'tags', 'tag_criada', 'criou a tag', false, new.nome, null, null);
  elsif tg_op = 'DELETE' then
    select count(*) into n from public.lead_tags where tag_id = old.id;
    perform public.registro_gravar(autor, 'tags', 'tag_excluida', 'excluiu a tag', true, old.nome, null,
      jsonb_build_array(jsonb_build_object('campo', 'pessoas_com_a_tag', 'antes', null, 'depois', n)));
    return old;
  else
    d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array['nome']);
    if d <> '[]'::jsonb then
      perform public.registro_gravar(autor, 'tags', 'tag_renomeada', 'renomeou a tag', false, new.nome, null, d);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists registro_tags on public.tags;
create trigger registro_tags
  after insert or update on public.tags
  for each row execute function public.registro_tags();

drop trigger if exists registro_tags_excluida on public.tags;
create trigger registro_tags_excluida
  before delete on public.tags
  for each row execute function public.registro_tags();

create or replace function public.registro_lead_tags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  linha public.lead_tags;
  nome_tag text;
begin
  if autor is null then return null; end if;
  if tg_op = 'DELETE' then linha := old; else linha := new; end if;
  select nome into nome_tag from public.tags where id = linha.tag_id;

  -- A tag ou a pessoa já não existem: é a cascata de uma exclusão, e não
  -- alguém tirando a tag. O `pg_trigger_depth()` do `registro_autor()` NÃO
  -- pega este caso (visto no teste: a cascata chega aqui com profundidade 1),
  -- e sem esta trava cada pessoa ganharia um "tirou a tag """ — sem nome.
  if tg_op = 'DELETE' and (
       nome_tag is null
       or not exists (select 1 from public.crm_clinica_dados where id = linha.lead_id)
     ) then
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform public.registro_gravar(autor, 'tags', 'tag_posta',
      format('pôs a tag "%s" em', nome_tag), false,
      public.registro_nome_do_lead(linha.lead_id), linha.lead_id, null);
  else
    perform public.registro_gravar(autor, 'tags', 'tag_tirada',
      format('tirou a tag "%s" de', nome_tag), false,
      public.registro_nome_do_lead(linha.lead_id), linha.lead_id, null);
  end if;
  return null;
end;
$$;

drop trigger if exists registro_lead_tags on public.lead_tags;
create trigger registro_lead_tags
  after insert or delete on public.lead_tags
  for each row execute function public.registro_lead_tags();


-- =============================================================================
-- 4. QUEM PODE O QUÊ
-- =============================================================================

alter table public.tags enable row level security;
alter table public.lead_tags enable row level security;

drop policy if exists "tags_le" on public.tags;
create policy "tags_le" on public.tags
  for select to authenticated using ((select public.usuario_ativo()));

drop policy if exists "tags_cria" on public.tags;
create policy "tags_cria" on public.tags
  for insert to authenticated
  with check ((select public.usuario_ativo()) and criado_por = (select auth.uid()));

drop policy if exists "tags_renomeia" on public.tags;
create policy "tags_renomeia" on public.tags
  for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

drop policy if exists "tags_apaga" on public.tags;
create policy "tags_apaga" on public.tags
  for delete to authenticated using ((select public.eh_admin()));

drop policy if exists "lead_tags_le" on public.lead_tags;
create policy "lead_tags_le" on public.lead_tags
  for select to authenticated using ((select public.usuario_ativo()));

drop policy if exists "lead_tags_poe" on public.lead_tags;
create policy "lead_tags_poe" on public.lead_tags
  for insert to authenticated
  with check ((select public.usuario_ativo()) and criado_por = (select auth.uid()));

drop policy if exists "lead_tags_tira" on public.lead_tags;
create policy "lead_tags_tira" on public.lead_tags
  for delete to authenticated using ((select public.usuario_ativo()));

-- O Supabase dá `all` a quem tem login em toda tabela nova — inclusive
-- TRUNCATE, que passa por cima das políticas. Fica só o que a tela usa.
revoke all on public.tags, public.lead_tags from anon, authenticated;
grant select, insert, update, delete on public.tags to authenticated;
grant select, insert, delete on public.lead_tags to authenticated;


-- =============================================================================
-- 5. REALTIME
--
-- Conversas escuta as duas: a tag que a colega pôs aparece no cartão sem F5.
-- =============================================================================

do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'tags') then
    alter publication supabase_realtime add table public.tags;
  end if;
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'lead_tags') then
    alter publication supabase_realtime add table public.lead_tags;
  end if;
end;
$$;


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- As 7 políticas? (tags: _le, _cria, _renomeia, _apaga; lead_tags: _le, _poe, _tira)
--   select tablename, policyname, cmd from pg_policies
--    where tablename in ('tags', 'lead_tags') order by 1, 2;

-- Os 5 triggers? (tags_arrumar, registro_tags, registro_tags_excluida,
-- lead_tags_arrumar, registro_lead_tags)
--   select tgrelid::regclass, tgname from pg_trigger
--    where tgrelid in ('public.tags'::regclass, 'public.lead_tags'::regclass) and not tgisinternal;

-- No Realtime? (esperado: 2 linhas)
--   select tablename from pg_publication_tables
--    where pubname = 'supabase_realtime' and tablename in ('tags', 'lead_tags');
