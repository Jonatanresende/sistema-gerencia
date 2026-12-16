-- =============================================================================
-- 0031 — VÁRIOS NÚMEROS DE WHATSAPP, CONECTADOS PELA TELA
--
-- Até aqui a empresa tinha UM número, e as credenciais da ponte moravam nas
-- secrets da Edge Function (`EVOLUTION_*`, `UAZAPI_*`). Trocar de número ou de
-- servidor exigia terminal. E a ponte era uma só: a `0017` escolhia QUAL estava
-- ativa, nunca as duas.
--
-- Agora cada número é uma linha, com a sua ponte e as suas credenciais — e um
-- número na Evolution convive com outro na uazapi. Quem cadastra é a página
-- WhatsApp, pela Edge Function; quem lê a credencial é só a Edge Function.
--
-- ── 1. A CREDENCIAL NÃO PODE SER LIDA PELO NAVEGADOR ───────────────────────
--
-- O token da instância manda mensagem pelo WhatsApp da empresa. Tabela lida
-- por `authenticated` é tabela lida por qualquer pessoa com login e o DevTools
-- aberto — o mesmo motivo de a `0017` ter deixado as chaves fora do banco.
--
-- A saída não é uma view "sem a coluna do token": view que lê o que o RLS
-- esconde precisa rodar como a dona, e é exatamente o que a consulta de
-- segurança da seção 10 do DATABASE.md acusa (armadilha 1). É **permissão por
-- coluna**: `authenticated` lê as colunas de identificação — servidor,
-- instância, os quatro últimos caracteres —, e o `token` não consta do grant.
-- Servidor e instância sem o token não abrem nada, e já apareciam na tela
-- antes desta migração.
--
-- ⚠️ Consequência para a tela: `select('*')` nesta tabela FALHA para quem tem
-- login (`permission denied`). Liste as colunas — ver `COLUNAS_DA_TELA` em
-- `src/lib/whatsappNumeros.ts`.
--
-- E nenhuma escrita pelo navegador: cadastrar, editar e remover passam pela
-- Edge Function, que confere a credencial na ponte antes de gravar.
--
-- ── 2. A CONVERSA FICA NO NÚMERO EM QUE COMEÇOU ────────────────────────────
--
-- Cada mensagem grava por qual número entrou ou saiu (`numero_id`). A resposta
-- sai pelo número da ÚLTIMA mensagem do cliente: quem escreveu para a
-- recepção recebe da recepção, mesmo que antes tenha falado com outro número.
--
-- O cliente continua sendo UM só (`whatsapp_lead` é único, `0003`): a mesma
-- pessoa escrevendo para dois números da empresa é a mesma ficha.
--
-- ── 3. QUEM JÁ TINHA A v1 NÃO PERDE NADA ───────────────────────────────────
--
-- Esta migração não sabe as credenciais — elas estão nas secrets, que o banco
-- não lê. Quem traz o número antigo para a tabela é a Edge Function, na
-- primeira vez que alguém precisa da lista (`carregarNumeros()`, em
-- `_shared/pontes.ts`): cria a linha com as secrets da ponte que estava ativa
-- e marca as mensagens antigas como desse número. `whatsapp_importado_em` é a
-- trava para isso acontecer uma vez só — inclusive na instalação nova, onde
-- não há o que trazer.
--
-- A coluna `provedor_whatsapp` (0017) fica, e deixa de mandar: cada número tem
-- a sua ponte. Ela só diz, nessa importação, qual das secrets era a ativa.
--
-- Regra do projeto: mudou o CHECK de `provedor`, mude o `PONTES` de
-- `_shared/pontes.ts` e o `PROVEDORES` de `src/lib/whatsappNumeros.ts` no
-- mesmo commit.
--
-- Documentação: DATABASE.md seção 4.21
-- =============================================================================


-- =============================================================================
-- 1. A TABELA DOS NÚMEROS
-- =============================================================================

create table if not exists public.whatsapp_numeros (
  id               uuid primary key default gen_random_uuid(),

  -- Como a equipe chama este número: "Recepção", "Comercial", o nome da
  -- atendente. É o que aparece no cartão e na etiqueta de Conversas.
  apelido          text not null default 'WhatsApp',

  provedor         text not null
                     check (provedor in ('evolution', 'uazapi')),

  -- Endereço da ponte, sem barra no fim. Não é segredo: o que protege a API é
  -- o token, não o host ser desconhecido.
  servidor         text not null,

  -- O nome da instância na Evolution. A uazapi não tem: lá, a instância É o
  -- token. Nulo na uazapi.
  instancia        text,

  -- ⚠️ A CREDENCIAL. Na Evolution, a `apikey`; na uazapi, o token DA
  -- INSTÂNCIA (nunca o admin). Fora do grant de `authenticated` — ver o
  -- cabeçalho, ponto 1.
  token            text not null,

  -- Os quatro últimos caracteres do token, para a tela conferir QUAL token
  -- está cadastrado sem nunca ver o token. Calculada, nunca escrita.
  token_final      text generated always as (right(token, 4)) stored,

  -- O número conectado nesta instância, canônico (só dígitos, com DDI). Quem
  -- preenche é a Edge Function, quando lê o estado da ponte. Nulo até a
  -- primeira conexão.
  numero           text,

  -- A atendente de IA responde neste número? Desligado, as mensagens entram
  -- e aparecem em Conversas, mas só a equipe responde — é o número da equipe.
  atendente_ativa  boolean not null default true,

  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);

comment on table public.whatsapp_numeros is
  'Os números de WhatsApp da empresa, cada um com a sua ponte (evolution ou '
  'uazapi) e as suas credenciais. O token NUNCA é legível por authenticated '
  '(permissão por coluna). Escrita só pela Edge Function whatsapp.';

comment on column public.whatsapp_numeros.token is
  'Credencial da ponte. Só a service_role lê. Nunca entra no grant de authenticated.';

create or replace function public.whatsapp_numeros_atualizado_em()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

drop trigger if exists whatsapp_numeros_atualizado_em on public.whatsapp_numeros;
create trigger whatsapp_numeros_atualizado_em
  before update on public.whatsapp_numeros
  for each row execute function public.whatsapp_numeros_atualizado_em();


-- =============================================================================
-- 2. QUEM LÊ O QUÊ
--
-- O Supabase dá ALL a `anon` e `authenticated` em toda tabela nova de
-- `public` (default privileges). O `revoke` vem primeiro, e o grant devolve
-- só as colunas de identificação. RLS ligado, com leitura para quem tem login
-- e nenhuma política de escrita.
-- =============================================================================

alter table public.whatsapp_numeros enable row level security;

revoke all on public.whatsapp_numeros from anon, authenticated;

grant select (
  id, apelido, provedor, servidor, instancia, token_final, numero,
  atendente_ativa, criado_em, atualizado_em
) on public.whatsapp_numeros to authenticated;

grant all on public.whatsapp_numeros to service_role;

drop policy if exists "whatsapp_numeros_le" on public.whatsapp_numeros;
create policy "whatsapp_numeros_le" on public.whatsapp_numeros
  for select to authenticated using (true);


-- =============================================================================
-- 3. POR QUAL NÚMERO CADA MENSAGEM PASSOU
--
-- `on delete set null`: remover um número da tela não apaga a conversa. As
-- mensagens ficam, sem número — e a resposta seguinte sai pelo último outro
-- número que o cliente usou, ou pelo padrão (o mais antigo), até ele escrever
-- de novo por algum.
-- =============================================================================

alter table public.mensagens_whatsapp
  add column if not exists numero_id uuid
    references public.whatsapp_numeros(id) on delete set null;

create index if not exists mensagens_whatsapp_numero_idx
  on public.mensagens_whatsapp (lead_id, numero_id, criada_em);

comment on column public.mensagens_whatsapp.numero_id is
  'Por qual número da empresa a mensagem entrou ou saiu. A resposta sai pelo '
  'número da última mensagem do cliente. Nulo = anterior à 0031, ou número removido.';


-- =============================================================================
-- 4. A TRAVA DA IMPORTAÇÃO
-- =============================================================================

alter table public.configuracoes_agente
  add column if not exists whatsapp_importado_em timestamptz;

comment on column public.configuracoes_agente.whatsapp_importado_em is
  'Quando a Edge Function trouxe o número das secrets (v1) para whatsapp_numeros. '
  'Preenchida também quando não havia o que trazer: a importação acontece uma vez só.';

comment on column public.configuracoes_agente.provedor_whatsapp is
  'Desde a 0031 não manda mais: cada número de whatsapp_numeros tem a sua ponte. '
  'Só é lida na importação das secrets da v1, para saber qual delas era a ativa.';


-- =============================================================================
-- 5. `conversas_lista` GANHA O NÚMERO DA CONVERSA
--
-- O número da última mensagem — é por ele que a resposta sai, e é ele que a
-- etiqueta e o filtro de Conversas mostram. No FIM da lista, pelo motivo de
-- sempre (0014): `create or replace view` só aceita coluna nova no fim.
--
-- ⚠️ `security_invoker` repetido de propósito. Ver a armadilha 1 do CLAUDE.md:
-- recriar view já perdeu essa opção uma vez.
-- =============================================================================

create or replace view public.conversas_lista
with (security_invoker = true)
as
  select
    d.id                          as lead_id,
    d.nome_lead,
    d.whatsapp_lead,
    d.status,
    d.agente_pausado,
    d.assumido_por,
    d.assumido_em,
    u.nome                        as assumido_por_nome,
    ultima.conteudo               as ultimo_conteudo,
    ultima.tipo                   as ultimo_tipo,
    ultima.autor                  as ultimo_autor,
    ultima.criada_em              as ultima_em,
    coalesce(pendentes.total, 0)  as nao_lidas,
    d.data_agendamento,
    ultima.numero_id

  from public.crm_clinica_dados d

  join lateral (
    select m.conteudo, m.tipo, m.autor, m.criada_em, m.numero_id
      from public.mensagens_whatsapp m
     where m.lead_id = d.id
     order by m.criada_em desc
     limit 1
  ) ultima on true

  left join lateral (
    select count(*) as total
      from public.mensagens_whatsapp m
     where m.lead_id = d.id
       and m.autor = 'paciente'
       and not m.lida
  ) pendentes on true

  left join public.usuarios u on u.id = d.assumido_por;

comment on view public.conversas_lista is
  'Uma linha por conversa do WhatsApp, com a última mensagem, o número de não '
  'lidas, quem assumiu, a consulta marcada e o número da empresa da última '
  'mensagem. Calculada na leitura. Ordene na consulta: `order=ultima_em.desc`. '
  'Para "quem agendou?" use `data_agendamento is not null`, NUNCA `status`.';


-- =============================================================================
-- 6. FOLLOW-UP SÓ ONDE A ATENDENTE ATENDE
--
-- `followups_pendentes()` (0030) inteira, com UMA trava a mais: o número da
-- última mensagem do cliente precisa estar com a atendente ligada. Sem ela, o
-- número da equipe — o que a IA não responde — receberia "ainda está aí?"
-- escrito pela IA.
--
-- O número da conversa é o MESMO que `numeroDaConversa()` escolhe na Edge
-- Function: o da última mensagem do cliente QUE AINDA TEM número. Sem nenhum
-- (conversa anterior à 0031, ou todos os números dela removidos), é o padrão
-- — o mais antigo. As duas regras precisam ser a mesma: se o SQL olhasse a
-- última mensagem com o número nulo e a função pulasse para a anterior, um
-- número removido abriria a porta para o follow-up sair pelo número da
-- equipe.
--
-- `create or replace` mantém as permissões (o revoke da 0030 continua valendo).
-- =============================================================================

create or replace function public.followups_pendentes()
returns table (
  lead_id        uuid,
  whatsapp       text,
  nome           text,
  etapa          smallint,
  minutos_calado integer
)
language sql
stable
set search_path to 'public'
as $$
  with cfg as (
    select * from public.configuracoes_agente limit 1
  ),
  clinica as (
    select coalesce(nullif(fuso_horario, ''), 'America/Sao_Paulo') as tz
    from public.configuracoes_clinica limit 1
  ),
  conversa as (
    select
      m.lead_id,
      max(m.criada_em) filter (where m.autor = 'paciente')      as ultima_do_lead,
      (array_agg(m.autor order by m.criada_em desc))[1]         as ultimo_autor,
      (array_agg(m.numero_id order by m.criada_em desc)
         filter (where m.autor = 'paciente'
                   and m.numero_id is not null))[1]             as numero_id
    from public.mensagens_whatsapp m
    group by m.lead_id
  ),
  -- O último agendamento de cada pessoa, para saber se ela cancelou.
  ultimo_agendamento as (
    select distinct on (c.lead_id) c.lead_id, c.status
    from public.consultas c
    order by c.lead_id, c.data_consulta desc
  ),
  candidatos as (
    select
      l.id                                                             as lead_id,
      l.whatsapp_lead                                                  as whatsapp,
      l.nome_lead                                                      as nome,
      c.ultima_do_lead,
      (extract(epoch from (now() - c.ultima_do_lead)) / 60)::integer   as minutos_calado,
      coalesce(ua.status, '')                                          as ultimo_status
    from public.crm_clinica_dados l
    join conversa c on c.lead_id = l.id
    left join ultimo_agendamento ua on ua.lead_id = l.id
    cross join cfg
    where cfg.ativo
      and cfg.followup_ativo
      and l.whatsapp_lead is not null
      and not l.agente_pausado
      and l.assumido_por is null
      -- Pediu para não ser mais procurada. Ver a seção 3.5.
      and not l.nao_perturbe
      -- CLIENTE NÃO RECEBE FOLLOW-UP. Ver a 0030.
      and l.status not in ('consulta_realizada', 'paciente_recorrente')
      and c.ultima_do_lead is not null
      -- A última palavra tem que ser dela.
      and c.ultimo_autor <> 'paciente'
      -- Quem já tem hora marcada não recebe. Lembrete de consulta é outra coisa.
      and not exists (
        select 1 from public.consultas ag
        where ag.lead_id = l.id
          and ag.status = 'agendada'
          and ag.data_consulta > now()
      )
      -- A mesma trava do webhook: agente ligado, e o modo teste respeitado.
      and public.agente_deve_responder(l.whatsapp_lead)
      -- 0031: o número da conversa precisa estar com a atendente ligada. Sem
      -- número na conversa, vale o padrão; sem número nenhum cadastrado, não
      -- há por onde enviar, e a Edge Function devolve a reserva.
      and coalesce(
        (select n.atendente_ativa from public.whatsapp_numeros n where n.id = c.numero_id),
        (select n.atendente_ativa from public.whatsapp_numeros n order by n.criado_em limit 1),
        true
      )
  )
  -- Etapa 1: entre o prazo curto e o longo.
  select c.lead_id, c.whatsapp, c.nome, 1::smallint, c.minutos_calado
  from candidatos c cross join cfg
  where c.ultima_do_lead <= now() - make_interval(mins  => cfg.followup_1_minutos)
    and c.ultima_do_lead >  now() - make_interval(hours => cfg.followup_2_horas)
    -- Quem acabou de cancelar não recebe o toque curto. Ver a 0030.
    and c.ultimo_status <> 'cancelada'
    and not exists (
      select 1 from public.agente_followups f
      where f.lead_id = c.lead_id and f.etapa = 1 and f.enviado_em > c.ultima_do_lead
    )

  union all

  -- Etapa 2: a última tentativa, e só dentro da janela.
  select c.lead_id, c.whatsapp, c.nome, 2::smallint, c.minutos_calado
  from candidatos c cross join cfg cross join clinica
  where c.ultima_do_lead <= now() - make_interval(hours => cfg.followup_2_horas)
    and not exists (
      select 1 from public.agente_followups f
      where f.lead_id = c.lead_id and f.etapa = 2 and f.enviado_em > c.ultima_do_lead
    )
    and ((now() at time zone clinica.tz)::time
         between cfg.followup_inicio and cfg.followup_fim)
$$;


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- A tabela tem RLS, e quem tem login NÃO lê o token? (esperado: só as colunas
-- do grant — `token` não aparece)
--   select column_name from information_schema.column_privileges
--    where table_name = 'whatsapp_numeros' and grantee = 'authenticated'
--      and privilege_type = 'SELECT' order by 1;

-- Nenhuma escrita para quem tem login? (esperado: 0 linhas)
--   select privilege_type from information_schema.table_privileges
--    where table_name = 'whatsapp_numeros' and grantee in ('anon', 'authenticated');

-- O security_invoker sobreviveu ao replace? (esperado: {security_invoker=true})
--   select reloptions from pg_class where relname = 'conversas_lista';

-- Os números e as conversas de cada um
--   select n.apelido, n.provedor, n.numero, n.atendente_ativa,
--          count(m.id) as mensagens
--     from public.whatsapp_numeros n
--     left join public.mensagens_whatsapp m on m.numero_id = n.id
--    group by n.id order by n.criado_em;
