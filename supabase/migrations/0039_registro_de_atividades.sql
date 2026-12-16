-- =============================================================================
-- 0039 — REGISTRO DE ATIVIDADES: QUEM FEZ O QUÊ
-- =============================================================================
--
-- Com mais de uma pessoa usando o sistema (0038), "quem mudou a etapa desta
-- pessoa?", "quem cancelou este horário?" e "quem desativou o Felipe?" passam a
-- ter dono. Esta migração guarda a resposta, e a página Registro de atividades
-- (só administrador) mostra.
--
-- ── QUEM ESCREVE NO REGISTRO ────────────────────────────────────────────────
--
-- O BANCO, por triggers, e não a tela. Uma alteração feita por fora da tela —
-- com o login de alguém e a chave pública — entra do mesmo jeito. As ações que
-- só existem na Edge Function (apagar pessoa, chaves de IA, números de
-- WhatsApp, usuários) ela mesma registra, por `registro_gravar()`. E a
-- entrada no sistema vem de um trigger em `auth.sessions`: cada login com
-- senha cria uma sessão.
--
-- ── O QUE NÃO ENTRA (decisão do produto) ────────────────────────────────────
--
-- 1. A Atendente de IA e o follow-up. Eles escrevem com a `service_role`, e
--    `registro_autor()` só devolve alguém para quem tem login.
-- 2. As consequências automáticas. A baixa "compareceu" entra; o "virou
--    Cliente" que o trigger da 0015 faz em seguida, não — ele roda dentro de
--    outro trigger, e `pg_trigger_depth()` passa de 1.
-- 3. As mensagens enviadas: já estão em Conversas, com o nome de quem mandou.
-- 4. Segredo: chave de IA só com os 4 finais; senha e token, nunca.
--
-- ── NINGUÉM APAGA NEM EDITA ─────────────────────────────────────────────────
--
-- Nem o administrador. Um registro que se edita não prova nada. Quem tem login
-- só LÊ (e só o administrador); a escrita é das funções daqui. Apagar e
-- alterar uma linha é recusado por trigger, com duas exceções, as duas desta
-- migração e as duas por função:
--
--   registro_limpar()            o que passou de 6 meses, todo dia (pg_cron)
--   registro_anonimizar_lead()   a pessoa apagada pela LGPD (ver abaixo)
--
-- ── PESSOA APAGADA (LGPD) ───────────────────────────────────────────────────
--
-- O "Apagar pessoa" existe para o direito ao esquecimento. Se o registro
-- guardasse o nome e o telefone dela, apagar não apagaria. Então, antes de
-- apagar, a Edge Function chama `registro_anonimizar_lead()`: as linhas
-- continuam (quem fez o quê, e quando), com o nome trocado por "pessoa
-- apagada" e os detalhes zerados.
--
-- Documentação: DATABASE.md seção 4.25
-- =============================================================================


-- =============================================================================
-- 1. A TABELA
--
-- Cada linha vira um cartão na página:
--
--   **usuario_nome** <verbo, em vermelho se destrutiva> **alvo_nome**
--   criado_em
--   Ver detalhes → detalhes: [{ campo, antes, depois }]
--
-- O nome de quem fez é GUARDADO na hora (`usuario_nome`), e não lido depois:
-- quem trocar de nome amanhã não reescreve o que fez ontem.
-- =============================================================================

create table if not exists public.registro_atividades (
  id            bigint generated always as identity primary key,
  criado_em     timestamptz not null default now(),
  usuario_id    uuid references public.usuarios (id) on delete set null,
  usuario_nome  text not null default '',
  -- leads, agenda, profissionais, servicos, configuracoes, atendente_ia,
  -- whatsapp, usuarios, acesso — o filtro "tipo" da página.
  area          text not null,
  acao          text not null,
  verbo         text not null,
  destrutiva    boolean not null default false,
  alvo_nome     text,
  lead_id       uuid,
  detalhes      jsonb
);

create index if not exists registro_atividades_quando on public.registro_atividades (criado_em desc);
create index if not exists registro_atividades_quem on public.registro_atividades (usuario_id, criado_em desc);
create index if not exists registro_atividades_area on public.registro_atividades (area, criado_em desc);
create index if not exists registro_atividades_lead on public.registro_atividades (lead_id) where lead_id is not null;

alter table public.registro_atividades enable row level security;

drop policy if exists "registro_atividades_le" on public.registro_atividades;
create policy "registro_atividades_le" on public.registro_atividades
  for select to authenticated using ((select public.eh_admin()));

-- Ninguém escreve direto: nem quem tem login, nem a Edge Function. A escrita
-- é de `registro_gravar()`, que roda como dona.
revoke all on public.registro_atividades from anon, authenticated, service_role;
grant select on public.registro_atividades to authenticated;


-- =============================================================================
-- 2. NINGUÉM APAGA NEM EDITA
-- =============================================================================

create or replace function public.registro_imutavel()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('nucleo.registro_manutencao', true), '') <> 'on' then
    raise exception 'registro_imutavel'
      using hint = 'O registro de atividades não se altera nem se apaga (0039).';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists registro_imutavel on public.registro_atividades;
create trigger registro_imutavel
  before update or delete on public.registro_atividades
  for each row execute function public.registro_imutavel();

drop trigger if exists registro_imutavel_truncate on public.registro_atividades;
create trigger registro_imutavel_truncate
  before truncate on public.registro_atividades
  for each statement execute function public.registro_imutavel();


-- =============================================================================
-- 3. GRAVAR
-- =============================================================================

/**
 * Quem fez — para os triggers. `null` = não registrar:
 *   - sem login de gente (a IA e o follow-up, com a `service_role`; o painel
 *     do Supabase; as migrações);
 *   - consequência automática: o trigger roda dentro de outro trigger.
 */
create or replace function public.registro_autor()
returns uuid
language sql
stable
set search_path = public
as $$
  select case
    when coalesce(auth.role(), '') = 'authenticated' and pg_trigger_depth() <= 1
      then auth.uid()
  end
$$;

/** Uma linha do registro. Sem autor, não grava nada. */
create or replace function public.registro_gravar(
  p_usuario    uuid,
  p_area       text,
  p_acao       text,
  p_verbo      text,
  p_destrutiva boolean,
  p_alvo       text,
  p_lead       uuid,
  p_detalhes   jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_usuario is null then return; end if;
  insert into public.registro_atividades
    (usuario_id, usuario_nome, area, acao, verbo, destrutiva, alvo_nome, lead_id, detalhes)
  values (
    p_usuario,
    coalesce(
      (select nullif(btrim(nome), '') from public.usuarios where id = p_usuario),
      (select email from auth.users where id = p_usuario),
      ''
    ),
    p_area, p_acao, p_verbo, coalesce(p_destrutiva, false), p_alvo, p_lead,
    case when p_detalhes is null or p_detalhes = '[]'::jsonb then null else p_detalhes end
  );
end;
$$;

-- Só a Edge Function chama de fora (as rotas de sistema). Os triggers chamam
-- como donos, e não precisam do grant.
revoke execute on function public.registro_gravar(uuid, text, text, text, boolean, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.registro_gravar(uuid, text, text, text, boolean, text, uuid, jsonb)
  to service_role;

/** O valor que vai para os detalhes: texto longo cortado; o prompt, nunca inteiro. */
create or replace function public.registro_valor(p_campo text, v jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when v is null or v = 'null'::jsonb then null
    when p_campo = 'prompt' then to_jsonb('(texto alterado)'::text)
    when jsonb_typeof(v) = 'string' and length(v #>> '{}') > 1000
      then to_jsonb(left(v #>> '{}', 1000) || '…')
    else v
  end
$$;

/** [{ campo, antes, depois }] dos campos que mudaram, na ordem dada. */
create or replace function public.registro_diferencas(antes jsonb, depois jsonb, campos text[])
returns jsonb
language sql
immutable
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'campo', c,
             'antes', public.registro_valor(c, antes -> c),
             'depois', public.registro_valor(c, depois -> c)
           ) order by ordem), '[]'::jsonb)
    from unnest(campos) with ordinality as u(c, ordem)
   where coalesce(antes -> c, 'null'::jsonb) is distinct from coalesce(depois -> c, 'null'::jsonb)
$$;

/** Como uma pessoa aparece no registro: o nome, ou o número, ou "contato sem nome". */
create or replace function public.registro_nome_do_lead(p_lead uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(btrim(nome_lead), ''), '+' || whatsapp_lead, 'contato sem nome')
    from public.crm_clinica_dados where id = p_lead
$$;

revoke execute on function public.registro_nome_do_lead(uuid) from public, anon, authenticated;

create or replace function public.registro_nome_do_profissional(p_prof uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select btrim(nome || ' ' || coalesce(sobrenome, '')) from public.profissionais where id = p_prof
$$;

revoke execute on function public.registro_nome_do_profissional(uuid) from public, anon, authenticated;

create or replace function public.registro_dia(d smallint)
returns text
language sql
immutable
as $$
  select (array['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'])[d + 1]
$$;


-- =============================================================================
-- 4. OS TRIGGERS
--
-- Todos AFTER e `security definer` (gravam numa tabela que ninguém mais
-- grava). Todos começam por `registro_autor()`: sem autor, nada.
-- =============================================================================

-- ── 4.1 Leads e Clientes ────────────────────────────────────────────────────

create or replace function public.registro_leads()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  alvo  text;
  d     jsonb;
begin
  if autor is null then return null; end if;

  if tg_op = 'INSERT' then
    alvo := coalesce(nullif(btrim(new.nome_lead), ''), '+' || new.whatsapp_lead);
    perform public.registro_gravar(autor, 'leads', 'lead_criado', 'cadastrou', false, alvo, new.id,
      public.registro_diferencas('{}', to_jsonb(new),
        array['nome_lead','whatsapp_lead','status','procedimentos_interesse']));
    return null;
  end if;

  if tg_op = 'DELETE' then
    perform public.registro_gravar(autor, 'leads', 'lead_apagado', 'apagou', true, 'pessoa apagada', null, null);
    return null;
  end if;

  alvo := coalesce(nullif(btrim(new.nome_lead), ''), nullif(btrim(old.nome_lead), ''), '+' || new.whatsapp_lead);

  if new.agente_pausado is distinct from old.agente_pausado then
    perform public.registro_gravar(autor, 'leads',
      case when new.agente_pausado then 'conversa_assumida' else 'conversa_devolvida' end,
      case when new.agente_pausado then 'assumiu a conversa de' else 'devolveu para a IA a conversa de' end,
      false, alvo, new.id, null);
  end if;

  if new.status is distinct from old.status then
    perform public.registro_gravar(autor, 'leads', 'etapa', 'mudou a etapa de', false, alvo, new.id,
      public.registro_diferencas(to_jsonb(old), to_jsonb(new), array['status']));
  end if;

  d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array[
    'nome_lead','whatsapp_lead','data_nascimento','procedimentos_interesse',
    'valor_pago_acumulado','anotacoes','nao_perturbe']);
  if d <> '[]'::jsonb then
    perform public.registro_gravar(autor, 'leads', 'ficha', 'alterou a ficha de', false, alvo, new.id, d);
  end if;

  return null;
end;
$$;

drop trigger if exists registro_leads on public.crm_clinica_dados;
create trigger registro_leads
  after insert or update or delete on public.crm_clinica_dados
  for each row execute function public.registro_leads();

-- ── 4.2 Agenda ──────────────────────────────────────────────────────────────

create or replace function public.registro_agenda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  linha public.consultas;
  alvo  text;
  quadro jsonb;
  d     jsonb;
begin
  if autor is null then return null; end if;
  linha := case when tg_op = 'DELETE' then old else new end;
  alvo := public.registro_nome_do_lead(linha.lead_id);

  -- O agendamento como ficou, para os detalhes: com o NOME do profissional,
  -- e não o id, que ninguém lê.
  quadro := jsonb_build_object(
    'data_consulta', linha.data_consulta,
    'procedimento', linha.procedimento,
    'profissional', public.registro_nome_do_profissional(linha.profissional_id),
    'status', linha.status);

  if tg_op = 'INSERT' then
    perform public.registro_gravar(autor, 'agenda', 'agendamento_criado', 'marcou um horário para', false,
      alvo, linha.lead_id,
      public.registro_diferencas('{}', quadro, array['data_consulta','procedimento','profissional','status']));
    return null;
  end if;

  if tg_op = 'DELETE' then
    perform public.registro_gravar(autor, 'agenda', 'agendamento_apagado', 'apagou o agendamento de', true,
      alvo, linha.lead_id,
      public.registro_diferencas(quadro, '{}', array['data_consulta','procedimento','profissional']));
    return null;
  end if;

  d := public.registro_diferencas(
    jsonb_build_object(
      'data_consulta', old.data_consulta, 'procedimento', old.procedimento,
      'profissional', public.registro_nome_do_profissional(old.profissional_id),
      'status', old.status, 'duracao_minutos', old.duracao_minutos,
      'valor_pago', old.valor_pago, 'observacoes', old.observacoes,
      'motivo_cancelamento', old.motivo_cancelamento),
    quadro || jsonb_build_object(
      'duracao_minutos', new.duracao_minutos, 'valor_pago', new.valor_pago,
      'observacoes', new.observacoes, 'motivo_cancelamento', new.motivo_cancelamento),
    array['data_consulta','profissional','procedimento','status','duracao_minutos',
          'valor_pago','observacoes','motivo_cancelamento']);
  if d = '[]'::jsonb then return null; end if;

  if new.status is distinct from old.status and new.status = 'cancelada' then
    perform public.registro_gravar(autor, 'agenda', 'agendamento_cancelado', 'cancelou o agendamento de', true, alvo, new.lead_id, d);
  elsif new.status is distinct from old.status and new.status = 'realizada' then
    perform public.registro_gravar(autor, 'agenda', 'baixa_compareceu', 'deu baixa (compareceu) no agendamento de', false, alvo, new.lead_id, d);
  elsif new.status is distinct from old.status and new.status = 'faltou' then
    perform public.registro_gravar(autor, 'agenda', 'baixa_faltou', 'deu baixa (faltou) no agendamento de', false, alvo, new.lead_id, d);
  elsif new.data_consulta is distinct from old.data_consulta or new.profissional_id is distinct from old.profissional_id then
    perform public.registro_gravar(autor, 'agenda', 'agendamento_remarcado', 'remarcou o agendamento de', false, alvo, new.lead_id, d);
  else
    perform public.registro_gravar(autor, 'agenda', 'agendamento_alterado', 'alterou o agendamento de', false, alvo, new.lead_id, d);
  end if;
  return null;
end;
$$;

drop trigger if exists registro_agenda on public.consultas;
create trigger registro_agenda
  after insert or update or delete on public.consultas
  for each row execute function public.registro_agenda();

-- ── 4.3 Profissionais ───────────────────────────────────────────────────────

create or replace function public.registro_profissionais()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  d jsonb;
begin
  if autor is null then return null; end if;

  if tg_op = 'INSERT' then
    perform public.registro_gravar(autor, 'profissionais', 'profissional_criado', 'cadastrou o profissional', false,
      btrim(new.nome || ' ' || coalesce(new.sobrenome, '')), null, null);
  elsif tg_op = 'DELETE' then
    perform public.registro_gravar(autor, 'profissionais', 'profissional_excluido', 'excluiu o profissional', true,
      btrim(old.nome || ' ' || coalesce(old.sobrenome, '')), null, null);
  elsif new.ativo is distinct from old.ativo then
    perform public.registro_gravar(autor, 'profissionais',
      case when new.ativo then 'profissional_ativado' else 'profissional_desativado' end,
      case when new.ativo then 'ativou o profissional' else 'desativou o profissional' end,
      not new.ativo, btrim(new.nome || ' ' || coalesce(new.sobrenome, '')), null, null);
  else
    d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array['nome','sobrenome','cor']);
    if d <> '[]'::jsonb then
      perform public.registro_gravar(autor, 'profissionais', 'profissional_alterado', 'alterou o profissional', false,
        btrim(new.nome || ' ' || coalesce(new.sobrenome, '')), null, d);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists registro_profissionais on public.profissionais;
create trigger registro_profissionais
  after insert or update or delete on public.profissionais
  for each row execute function public.registro_profissionais();

-- A jornada: só o que MUDOU num dia que já existia. A criação do profissional
-- já é uma linha; os sete dias dela seriam sete linhas de ruído.
create or replace function public.registro_jornada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  antes text;
  depois text;
begin
  if autor is null then return null; end if;
  antes := case when old.ativo then to_char(old.hora_inicio, 'HH24:MI') || '–' || to_char(old.hora_fim, 'HH24:MI') else 'Não atende' end;
  depois := case when new.ativo then to_char(new.hora_inicio, 'HH24:MI') || '–' || to_char(new.hora_fim, 'HH24:MI') else 'Não atende' end;
  if antes is distinct from depois then
    perform public.registro_gravar(autor, 'profissionais', 'jornada', 'alterou a jornada de', false,
      public.registro_nome_do_profissional(new.profissional_id), null,
      jsonb_build_array(jsonb_build_object('campo', public.registro_dia(new.dia_semana), 'antes', antes, 'depois', depois)));
  end if;
  return null;
end;
$$;

drop trigger if exists registro_jornada on public.profissional_horarios;
create trigger registro_jornada
  after update on public.profissional_horarios
  for each row execute function public.registro_jornada();

create or replace function public.registro_servicos_do_profissional()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  linha public.profissional_servicos;
  servico text;
begin
  if autor is null then return null; end if;
  linha := case when tg_op = 'DELETE' then old else new end;
  select nome into servico from public.servicos_clinica where id = linha.servico_id;
  perform public.registro_gravar(autor, 'profissionais', 'servicos_do_profissional',
    'alterou os serviços de', false, public.registro_nome_do_profissional(linha.profissional_id), null,
    jsonb_build_array(jsonb_build_object(
      'campo', 'servico',
      'antes', case when tg_op = 'DELETE' then to_jsonb(servico) end,
      'depois', case when tg_op = 'INSERT' then to_jsonb(servico) end)));
  return null;
end;
$$;

drop trigger if exists registro_servicos_do_profissional on public.profissional_servicos;
create trigger registro_servicos_do_profissional
  after insert or delete on public.profissional_servicos
  for each row execute function public.registro_servicos_do_profissional();

-- ── 4.4 Serviços ────────────────────────────────────────────────────────────

create or replace function public.registro_servicos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  d jsonb;
begin
  if autor is null then return null; end if;

  if tg_op = 'INSERT' then
    perform public.registro_gravar(autor, 'servicos', 'servico_criado', 'cadastrou o serviço', false, new.nome, null, null);
  elsif tg_op = 'DELETE' then
    perform public.registro_gravar(autor, 'servicos', 'servico_excluido', 'excluiu o serviço', true, old.nome, null, null);
  elsif new.ativo is distinct from old.ativo then
    perform public.registro_gravar(autor, 'servicos',
      case when new.ativo then 'servico_ativado' else 'servico_desativado' end,
      case when new.ativo then 'ativou o serviço' else 'desativou o serviço' end,
      not new.ativo, new.nome, null, null);
  else
    d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array[
      'nome','descricao','descricao_longa','preco_a_partir_de','duracao_minutos','exige_avaliacao','e_avaliacao']);
    if d <> '[]'::jsonb then
      perform public.registro_gravar(autor, 'servicos', 'servico_alterado', 'alterou o serviço', false, new.nome, null, d);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists registro_servicos on public.servicos_clinica;
create trigger registro_servicos
  after insert or update or delete on public.servicos_clinica
  for each row execute function public.registro_servicos();

-- ── 4.5 Configurações: empresa e horário de funcionamento ───────────────────

create or replace function public.registro_empresa()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  antes jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  d jsonb;
begin
  if autor is null then return null; end if;

  -- A logo e a cor têm frase própria; o resto é "dados da empresa".
  if (antes ->> 'logo_url') is distinct from new.logo_url then
    perform public.registro_gravar(autor, 'configuracoes',
      case when new.logo_url is null then 'logo_removida' else 'logo_trocada' end,
      case when new.logo_url is null then 'removeu a logo da empresa' else 'trocou a logo da empresa' end,
      new.logo_url is null, null, null, null);
  end if;

  if (antes ->> 'cor_sistema') is distinct from new.cor_sistema then
    perform public.registro_gravar(autor, 'configuracoes', 'cor', 'trocou a cor do sistema', false, null, null,
      public.registro_diferencas(antes, to_jsonb(new), array['cor_sistema']));
  end if;

  d := public.registro_diferencas(antes, to_jsonb(new), array[
    'nome_clinica','endereco','bairro','cidade','estado','cep',
    'google_maps_url','instagram_url','site_url','fuso_horario']);
  if d <> '[]'::jsonb then
    perform public.registro_gravar(autor, 'configuracoes', 'empresa', 'alterou os dados da empresa', false, null, null, d);
  end if;
  return null;
end;
$$;

drop trigger if exists registro_empresa on public.configuracoes_clinica;
create trigger registro_empresa
  after insert or update on public.configuracoes_clinica
  for each row execute function public.registro_empresa();

create or replace function public.registro_horario_comercial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  antes text;
  depois text;
begin
  if autor is null then return null; end if;
  antes := case
    when tg_op = 'INSERT' then null
    when old.ativo then to_char(old.hora_inicio, 'HH24:MI') || '–' || to_char(old.hora_fim, 'HH24:MI')
    else 'Fechado' end;
  depois := case when new.ativo then to_char(new.hora_inicio, 'HH24:MI') || '–' || to_char(new.hora_fim, 'HH24:MI') else 'Fechado' end;
  if antes is distinct from depois then
    perform public.registro_gravar(autor, 'configuracoes', 'horario', 'alterou o horário de funcionamento', false, null, null,
      jsonb_build_array(jsonb_build_object('campo', public.registro_dia(new.dia_semana), 'antes', antes, 'depois', depois)));
  end if;
  return null;
end;
$$;

drop trigger if exists registro_horario_comercial on public.horario_comercial;
create trigger registro_horario_comercial
  after insert or update on public.horario_comercial
  for each row execute function public.registro_horario_comercial();

-- ── 4.6 Atendente de IA ─────────────────────────────────────────────────────

create or replace function public.registro_atendente_ia()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  autor uuid := public.registro_autor();
  d jsonb;
begin
  if autor is null then return null; end if;

  if new.ativo is distinct from old.ativo then
    perform public.registro_gravar(autor, 'atendente_ia',
      case when new.ativo then 'ia_ligada' else 'ia_desligada' end,
      case when new.ativo then 'ligou a atendente de IA' else 'desligou a atendente de IA' end,
      not new.ativo, null, null, null);
  end if;

  if new.modo_teste is distinct from old.modo_teste then
    perform public.registro_gravar(autor, 'atendente_ia',
      case when new.modo_teste then 'modo_teste_ligado' else 'modo_teste_desligado' end,
      case when new.modo_teste then 'ligou o modo teste' else 'desligou o modo teste' end,
      false, null, null, null);
  end if;

  if new.followup_ativo is distinct from old.followup_ativo then
    perform public.registro_gravar(autor, 'atendente_ia',
      case when new.followup_ativo then 'followup_ligado' else 'followup_desligado' end,
      case when new.followup_ativo then 'ligou o follow-up' else 'desligou o follow-up' end,
      not new.followup_ativo, null, null, null);
  end if;

  d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array['modelo']);
  if d <> '[]'::jsonb then
    perform public.registro_gravar(autor, 'atendente_ia', 'modelo', 'trocou o modelo da atendente de IA', false, null, null, d);
  end if;

  if new.prompt is distinct from old.prompt then
    perform public.registro_gravar(autor, 'atendente_ia', 'prompt', 'alterou o prompt da atendente de IA', false, null, null, null);
  end if;

  d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array['nome_agente','numeros_teste']);
  if d <> '[]'::jsonb then
    perform public.registro_gravar(autor, 'atendente_ia', 'atendente_ia', 'alterou a atendente de IA', false, null, null, d);
  end if;

  d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array[
    'followup_1_minutos','followup_2_horas','followup_inicio','followup_fim']);
  if d <> '[]'::jsonb then
    perform public.registro_gravar(autor, 'atendente_ia', 'followup', 'alterou o follow-up', false, null, null, d);
  end if;

  return null;
end;
$$;

drop trigger if exists registro_atendente_ia on public.configuracoes_agente;
create trigger registro_atendente_ia
  after update on public.configuracoes_agente
  for each row execute function public.registro_atendente_ia();

-- ── 4.7 Entrada no sistema ──────────────────────────────────────────────────
--
-- Cada login com senha cria uma linha em `auth.sessions` (renovar a sessão
-- não cria). Quem grava ali é o Auth do Supabase, não a tela: entra mesmo quem
-- entrar por fora dela.
--
-- ⚠️ ESTE TRIGGER NÃO PODE DERRUBAR UM LOGIN. Qualquer erro aqui é engolido:
-- registro faltando é ruim; ninguém conseguir entrar é muito pior.

create or replace function public.registro_entrada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform public.registro_gravar(new.user_id, 'acesso', 'entrou', 'entrou no sistema', false, null, null,
      jsonb_build_array(
        jsonb_build_object('campo', 'aparelho', 'antes', null, 'depois', left(coalesce(new.user_agent, ''), 300)),
        jsonb_build_object('campo', 'ip', 'antes', null, 'depois', host(new.ip))));
  exception when others then
    null;
  end;
  return null;
end;
$$;

revoke execute on function public.registro_entrada() from public, anon, authenticated;

drop trigger if exists registro_entrada on auth.sessions;
create trigger registro_entrada
  after insert on auth.sessions
  for each row execute function public.registro_entrada();


-- =============================================================================
-- 5. "TROQUEI A MINHA SENHA"
--
-- A troca é do Auth (`updateUser`), que grava em `auth.users` sem dizer quem
-- pediu — a mesma escrita da "Gerar nova senha" do administrador. Então a
-- tela avisa, depois de trocar, por esta função: ela só registra QUEM chama, e
-- uma vez por minuto no máximo, para ninguém encher o registro.
-- =============================================================================

create or replace function public.registrar_senha_trocada()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return; end if;
  if exists (
    select 1 from public.registro_atividades
     where usuario_id = auth.uid() and acao = 'senha_trocada' and criado_em > now() - interval '1 minute'
  ) then return; end if;
  perform public.registro_gravar(auth.uid(), 'usuarios', 'senha_trocada', 'trocou a própria senha', false, null, null, null);
end;
$$;

revoke execute on function public.registrar_senha_trocada() from public, anon;
grant execute on function public.registrar_senha_trocada() to authenticated;


-- =============================================================================
-- 6. AS DUAS EXCEÇÕES À IMUTABILIDADE
-- =============================================================================

/** Pessoa apagada (LGPD): as linhas ficam, sem o nome e sem os detalhes. */
create or replace function public.registro_anonimizar_lead(p_lead uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  perform set_config('nucleo.registro_manutencao', 'on', true);
  update public.registro_atividades
     set alvo_nome = 'pessoa apagada', detalhes = null
   where lead_id = p_lead;
  get diagnostics n = row_count;
  perform set_config('nucleo.registro_manutencao', '', true);
  return n;
end;
$$;

revoke execute on function public.registro_anonimizar_lead(uuid) from public, anon, authenticated;
grant execute on function public.registro_anonimizar_lead(uuid) to service_role;

/** O que passou de 6 meses. O pg_cron chama todo dia. */
create or replace function public.registro_limpar()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  perform set_config('nucleo.registro_manutencao', 'on', true);
  delete from public.registro_atividades where criado_em < now() - interval '6 months';
  get diagnostics n = row_count;
  perform set_config('nucleo.registro_manutencao', '', true);
  return n;
end;
$$;

revoke execute on function public.registro_limpar() from public, anon, authenticated;

-- Todo dia às 03:30 UTC. O pg_cron já existe desde a 0030.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'registro_limpeza') then
    perform cron.unschedule('registro_limpeza');
  end if;
  perform cron.schedule('registro_limpeza', '30 3 * * *', 'select public.registro_limpar()');
end;
$$;


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- Os triggers existem? (esperado: 10 linhas)
--   select tgname, tgrelid::regclass from pg_trigger
--    where tgname like 'registro_%' and not tgisinternal and tgname not like 'registro_imutavel%';

-- Quem tem login só lê? (esperado: authenticated | SELECT, e nada para anon)
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_name = 'registro_atividades' and grantee in ('anon', 'authenticated', 'service_role');

-- A limpeza está agendada? (esperado: 1 linha, '30 3 * * *')
--   select jobname, schedule from cron.job where jobname = 'registro_limpeza';
