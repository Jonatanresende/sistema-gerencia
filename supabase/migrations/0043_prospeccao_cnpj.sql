-- 0043 — PROSPECÇÃO A PARTIR DOS DADOS ABERTOS DO CNPJ
-- Dados cadastrais importados da Receita Federal; não se relaciona à Places API.

create table if not exists public.prospects (
  id                  uuid primary key default gen_random_uuid(),
  cnpj                text not null,
  nome                text not null default '',
  cnae_principal      text not null default '',
  cnaes_secundarios   text not null default '',
  uf                  text not null default '',
  municipio_codigo    text not null default '',
  municipio           text not null default '',
  email               text not null default '',
  status              text not null default 'importado'
                        check (status in ('importado', 'aprovado', 'rejeitado', 'contato_iniciado')),
  nao_contatar        boolean not null default false,
  origem              text not null default 'Receita Federal — dados abertos do CNPJ',
  referencia_dados    text not null,
  criado_por          uuid references public.usuarios (id) on delete set null,
  responsavel_id      uuid references public.usuarios (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint prospects_cnpj_formato check (cnpj ~ '^[A-Z0-9]{14}$'),
  constraint prospects_uf_formato check (uf = '' or uf ~ '^[A-Z]{2}$'),
  constraint prospects_referencia_formato check (referencia_dados ~ '^[0-9]{4}-[0-9]{2}$'),
  constraint prospects_nome_tamanho check (char_length(nome) <= 300),
  constraint prospects_email_tamanho check (char_length(email) <= 254)
);

create unique index if not exists prospects_cnpj_unico on public.prospects (cnpj);
create index if not exists prospects_status_local on public.prospects (status, uf, municipio_codigo);
create index if not exists prospects_cnae on public.prospects (cnae_principal);
create index if not exists prospects_email on public.prospects (email) where email <> '';

alter table public.prospects enable row level security;
revoke all on public.prospects from anon;
grant select, insert, update, delete on public.prospects to authenticated;
grant all on public.prospects to service_role;

drop policy if exists "prospects_le" on public.prospects;
create policy "prospects_le" on public.prospects
  for select to authenticated using ((select public.usuario_ativo()));
drop policy if exists "prospects_criar" on public.prospects;
create policy "prospects_criar" on public.prospects
  for insert to authenticated with check ((select public.usuario_ativo()));
drop policy if exists "prospects_editar" on public.prospects;
create policy "prospects_editar" on public.prospects
  for update to authenticated using ((select public.usuario_ativo()))
  with check ((select public.usuario_ativo()));
drop policy if exists "prospects_apagar" on public.prospects;
create policy "prospects_apagar" on public.prospects
  for delete to authenticated using ((select public.usuario_ativo()));

drop trigger if exists prospects_updated_at on public.prospects;
create trigger prospects_updated_at
  before update on public.prospects
  for each row execute function public.set_updated_at();

create table if not exists public.prospeccao_envios (
  id                  uuid primary key default gen_random_uuid(),
  prospect_id         uuid not null references public.prospects (id) on delete cascade,
  etapa               integer not null check (etapa > 0),
  status              text not null default 'reservado'
                        check (status in ('reservado', 'enviado', 'falhou', 'cancelado')),
  reservado_em        timestamptz not null default now(),
  enviado_em          timestamptz,
  provedor_id         text not null default '',
  erro                text not null default '',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint prospeccao_envios_prospect_etapa_unico unique (prospect_id, etapa)
);

create index if not exists prospeccao_envios_status_reserva
  on public.prospeccao_envios (status, reservado_em);
alter table public.prospeccao_envios enable row level security;
revoke all on public.prospeccao_envios from anon;
grant select, insert, update, delete on public.prospeccao_envios to authenticated;
grant all on public.prospeccao_envios to service_role;
drop policy if exists "prospeccao_envios_admin" on public.prospeccao_envios;
create policy "prospeccao_envios_admin" on public.prospeccao_envios
  for all to authenticated using ((select public.eh_admin()))
  with check ((select public.eh_admin()));
drop trigger if exists prospeccao_envios_updated_at on public.prospeccao_envios;
create trigger prospeccao_envios_updated_at
  before update on public.prospeccao_envios
  for each row execute function public.set_updated_at();

create table if not exists public.prospeccao_config (
  id                  boolean primary key default true check (id),
  ligado              boolean not null default false,
  modo_teste          boolean not null default true,
  limite_diario       integer not null default 20 check (limite_diario between 1 and 10000),
  janela_inicio       time not null default time '09:00',
  janela_fim          time not null default time '17:00',
  updated_at          timestamptz not null default now(),
  constraint prospeccao_config_janela_valida check (janela_inicio < janela_fim)
);
insert into public.prospeccao_config (id) values (true) on conflict (id) do nothing;

alter table public.prospeccao_config enable row level security;
revoke all on public.prospeccao_config from anon;
grant select, insert, update, delete on public.prospeccao_config to authenticated;
grant all on public.prospeccao_config to service_role;
drop policy if exists "prospeccao_config_admin" on public.prospeccao_config;
create policy "prospeccao_config_admin" on public.prospeccao_config
  for all to authenticated using ((select public.eh_admin()))
  with check ((select public.eh_admin()));
