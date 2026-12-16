-- =============================================================================
-- 0037 — FOLLOW-UP: 20 MINUTOS, E AS DUAS ETAPAS SÓ DAS 9H ÀS 19H
--
-- Decisão de produto (Afonso, 27/10/2026):
--
--   · Etapa 1 aos 20 minutos de silêncio do lead (era 10).
--   · Etapa 2 continua às 24 horas.
--   · As DUAS só saem dentro da janela, que passa a ser 9h às 19h (era 9h às
--     20h30, e só a etapa 2 respeitava).
--
-- ── A ETAPA 1 QUE VENCE FORA DA JANELA É PULADA, NÃO ADIADA ─────────────────
--
-- O lead para de responder às 18h50; os 20 minutos vencem às 19h10, fora da
-- janela. Esperar até as 9h do dia seguinte faria o "ainda está aí?" chegar
-- catorze horas depois — e um toque que finge ser de agora, quando não é,
-- soa como robô. Então ela é PULADA: a próxima mensagem é a etapa 2, às 24
-- horas (ou na abertura seguinte da janela, se as 24 horas também caírem fora).
--
-- A regra concreta: a etapa 1 só sai se o momento em que ela VENCE (última
-- mensagem do lead + 20 minutos) cai dentro da janela, no mesmo dia de agora.
-- O "mesmo dia" é o que impede a batida das 9h de pegar quem venceu às 19h10
-- da véspera e ainda está, tecnicamente, dentro das 24 horas da etapa 1.
--
-- ── LIGADO DESDE A INSTALAÇÃO ───────────────────────────────────────────────
--
-- `followup_ativo` já nasce `true` (0030). O que deixava o follow-up parado
-- era o cron, que só existe depois de `npm run followup:ligar` — e a
-- instalação passa a rodar esse comando (INSTALACAO.md, parte 3). Nada sai
-- para cliente nenhum antes da hora: a atendente nasce desligada e em modo
-- teste, e a `agente_deve_responder()` vale igual aqui.
--
-- Esta migração não agenda o cron, pela mesma razão da 0030: o endereço da
-- função e o segredo são da instalação, e não entram em arquivo versionado.
--
-- Documentação: DATABASE.md seção 4.20
-- =============================================================================


-- =============================================================================
-- 1. OS NOVOS PADRÕES
--
-- Quem ainda está nos padrões antigos passa para os novos. Quem mudou à mão
-- (não há tela para isso, só SQL) fica com o que escolheu.
-- =============================================================================

alter table public.configuracoes_agente
  alter column followup_1_minutos set default 20,
  alter column followup_fim       set default '19:00';

update public.configuracoes_agente set followup_1_minutos = 20
 where followup_1_minutos = 10;

update public.configuracoes_agente set followup_fim = '19:00'
 where followup_fim = '20:30';

comment on column public.configuracoes_agente.followup_1_minutos is
  'Minutos de silencio do LEAD ate a etapa 1. Se esse momento cair fora da '
  'janela, a etapa 1 e pulada (0037).';
comment on column public.configuracoes_agente.followup_inicio is
  'Abertura da janela do follow-up, no fuso da empresa. Vale para as duas '
  'etapas (0037).';
comment on column public.configuracoes_agente.followup_fim is
  'Fechamento da janela do follow-up, no fuso da empresa. Vale para as duas '
  'etapas (0037).';


-- =============================================================================
-- 2. QUEM ESTÁ DEVENDO FOLLOW-UP
--
-- A versão da 0031 inteira; muda só o bloco da etapa 1, que ganha a janela.
-- `create or replace` mantém as permissões (revogada de anon e authenticated,
-- liberada para a service_role, como deixou a 0030).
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
      -- Pediu para não ser mais procurada. Ver a 0030, seção 3.5.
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
      -- 0031: o número da conversa precisa estar com a atendente ligada.
      and coalesce(
        (select n.atendente_ativa from public.whatsapp_numeros n where n.id = c.numero_id),
        (select n.atendente_ativa from public.whatsapp_numeros n order by n.criado_em limit 1),
        true
      )
  )
  -- Etapa 1: entre o prazo curto e o longo, e só se VENCEU dentro da janela.
  select c.lead_id, c.whatsapp, c.nome, 1::smallint, c.minutos_calado
  from candidatos c cross join cfg cross join clinica
  cross join lateral (
    select (c.ultima_do_lead + make_interval(mins => cfg.followup_1_minutos))
             at time zone clinica.tz as vence,
           now() at time zone clinica.tz as agora
  ) t
  where c.ultima_do_lead <= now() - make_interval(mins  => cfg.followup_1_minutos)
    and c.ultima_do_lead >  now() - make_interval(hours => cfg.followup_2_horas)
    -- 0037: venceu fora da janela, ou num dia que já passou? Pulada.
    and t.vence::time between cfg.followup_inicio and cfg.followup_fim
    and t.vence::date = t.agora::date
    and t.agora::time between cfg.followup_inicio and cfg.followup_fim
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
--
--   -- Os padrões novos (esperado: 20 e 19:00, salvo quem mudou à mão)
--   select followup_ativo, followup_1_minutos, followup_2_horas,
--          followup_inicio, followup_fim
--   from public.configuracoes_agente;
--
--   -- A função continua fechada para a chave pública (esperado: false, false)
--   select has_function_privilege('anon', 'public.followups_pendentes()', 'execute'),
--          has_function_privilege('authenticated', 'public.followups_pendentes()', 'execute');
--
--   -- A fila de agora
--   select * from public.followups_pendentes();
