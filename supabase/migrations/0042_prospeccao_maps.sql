-- 0042 — PROSPECÇÃO NO GOOGLE MAPS
--
-- O Google Places restringe a cópia e o armazenamento de conteúdo retornado
-- pela API. A tabela guarda somente o place_id permitido e dados de trabalho
-- escritos pela equipe; nome, endereço e outros detalhes são buscados ao vivo.

create table if not exists public.prospeccoes_maps (
  id              uuid primary key default gen_random_uuid(),
  place_id        text not null,
  referencia      text not null default '',
  status          text not null default 'nova'
                    check (status in ('nova', 'pesquisar', 'pronto_contato', 'contatado', 'negociacao', 'convertida', 'sem_interesse')),
  anotacoes       text not null default '',
  proxima_acao    timestamptz,
  lead_id         uuid unique references public.crm_clinica_dados (id) on delete set null,
  criado_por      uuid references public.usuarios (id) on delete set null,
  responsavel_id  uuid references public.usuarios (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint prospeccoes_maps_place_id_vazio check (btrim(place_id) <> ''),
  constraint prospeccoes_maps_referencia_tamanho check (char_length(referencia) <= 160),
  constraint prospeccoes_maps_anotacoes_tamanho check (char_length(anotacoes) <= 5000)
);

create unique index if not exists prospeccoes_maps_place_id_unico
  on public.prospeccoes_maps (place_id);
create index if not exists prospeccoes_maps_status_quando
  on public.prospeccoes_maps (status, created_at desc);
create index if not exists prospeccoes_maps_responsavel
  on public.prospeccoes_maps (responsavel_id, created_at desc);

alter table public.prospeccoes_maps enable row level security;
revoke all on public.prospeccoes_maps from anon;
grant select, insert, update, delete on public.prospeccoes_maps to authenticated;

drop policy if exists "prospeccoes_maps_le" on public.prospeccoes_maps;
create policy "prospeccoes_maps_le" on public.prospeccoes_maps
  for select to authenticated using ((select public.usuario_ativo()));

drop policy if exists "prospeccoes_maps_criar" on public.prospeccoes_maps;
create policy "prospeccoes_maps_criar" on public.prospeccoes_maps
  for insert to authenticated with check ((select public.usuario_ativo()));

drop policy if exists "prospeccoes_maps_editar" on public.prospeccoes_maps;
create policy "prospeccoes_maps_editar" on public.prospeccoes_maps
  for update to authenticated using ((select public.usuario_ativo()))
  with check ((select public.usuario_ativo()));

drop policy if exists "prospeccoes_maps_apagar" on public.prospeccoes_maps;
create policy "prospeccoes_maps_apagar" on public.prospeccoes_maps
  for delete to authenticated using ((select public.usuario_ativo()));

drop trigger if exists prospeccoes_maps_updated_at on public.prospeccoes_maps;
create trigger prospeccoes_maps_updated_at
  before update on public.prospeccoes_maps
  for each row execute function public.set_updated_at();

create or replace function public.prospeccoes_maps_arrumar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.place_id := btrim(new.place_id);
  new.referencia := regexp_replace(btrim(new.referencia), '\s+', ' ', 'g');
  if auth.uid() is not null then
    if tg_op = 'INSERT' then new.criado_por := auth.uid(); end if;
    new.responsavel_id := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists prospeccoes_maps_arrumar on public.prospeccoes_maps;
create trigger prospeccoes_maps_arrumar
  before insert or update on public.prospeccoes_maps
  for each row execute function public.prospeccoes_maps_arrumar();

create or replace function public.prospeccoes_maps_registrar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  alvo text;
  detalhes jsonb;
begin
  if autor is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    alvo := coalesce(nullif(new.referencia, ''), 'prospecção Google Maps');
    detalhes := jsonb_build_array(
      jsonb_build_object('campo', 'status', 'antes', null, 'depois', new.status),
      jsonb_build_object('campo', 'place_id', 'antes', null, 'depois', new.place_id)
    );
    perform public.registro_gravar(autor, 'prospeccao', 'prospeccao_criada', 'adicionou à prospecção', false, alvo, null, detalhes);
    return new;
  elsif tg_op = 'DELETE' then
    alvo := coalesce(nullif(old.referencia, ''), 'prospecção Google Maps');
    detalhes := jsonb_build_array(jsonb_build_object('campo', 'status', 'antes', old.status, 'depois', null));
    perform public.registro_gravar(autor, 'prospeccao', 'prospeccao_excluida', 'removeu da prospecção', true, alvo, null, detalhes);
    return old;
  else
    alvo := coalesce(nullif(new.referencia, ''), 'prospecção Google Maps');
    detalhes := public.registro_diferencas(
      to_jsonb(old), to_jsonb(new), array['referencia', 'status', 'anotacoes', 'proxima_acao', 'responsavel_id']
    );
    if detalhes <> '[]'::jsonb then
      perform public.registro_gravar(autor, 'prospeccao', 'prospeccao_atualizada', 'atualizou a prospecção', false, alvo, null, detalhes);
    end if;
    return new;
  end if;
end;
$$;

drop trigger if exists prospeccoes_maps_registrar on public.prospeccoes_maps;
create trigger prospeccoes_maps_registrar
  after insert or update or delete on public.prospeccoes_maps
  for each row execute function public.prospeccoes_maps_registrar();

-- A conversão só aceita nome e telefone informados pela equipe a partir de
-- uma fonte própria. Nenhum dado retornado pela Places API entra no CRM.
create or replace function public.prospeccoes_maps_converter(
  p_prospeccao_id uuid,
  p_nome text,
  p_whatsapp text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.prospeccoes_maps;
  contato uuid;
  telefone text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
begin
  if auth.uid() is null or not public.usuario_ativo() then
    raise exception 'sem_sessao' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_nome, ''))) not between 2 and 160 then
    raise exception 'nome_invalido' using errcode = '22023';
  end if;
  if char_length(telefone) not between 8 and 15 then
    raise exception 'whatsapp_invalido' using errcode = '22023';
  end if;

  select * into p
    from public.prospeccoes_maps
   where id = p_prospeccao_id
   for update;
  if not found then
    raise exception 'prospeccao_nao_encontrada' using errcode = 'P0002';
  end if;
  if p.lead_id is not null then return p.lead_id; end if;

  select id into contato
    from public.crm_clinica_dados
   where whatsapp_lead = telefone
   limit 1;

  if contato is null then
    insert into public.crm_clinica_dados (nome_lead, whatsapp_lead, status, anotacoes)
    values (
      btrim(p_nome), telefone, 'conversando',
      'Origem: prospecção. Dados de contato informados pela equipe.'
    )
    returning id into contato;
  end if;

  update public.prospeccoes_maps
     set lead_id = contato, status = 'convertida'
   where id = p_prospeccao_id;
  return contato;
end;
$$;

revoke execute on function public.prospeccoes_maps_converter(uuid, text, text) from public, anon;
grant execute on function public.prospeccoes_maps_converter(uuid, text, text) to authenticated;
