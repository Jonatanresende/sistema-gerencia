-- =============================================================================
-- 0036 — GASTO DE TOKENS: QUANTO A IA CUSTA, CHAMADA POR CHAMADA
--
-- Até aqui o sistema não guardava quanto cada chamada ao modelo gastava: a
-- OpenAI e a Anthropic informam isso em toda resposta, e a Edge Function
-- jogava fora. Esta migração cria o lugar onde o gasto fica, e a função que a
-- página Gastos de IA lê.
--
-- ── UMA LINHA POR CHAMADA, E NÃO POR MENSAGEM ──────────────────────────────
--
-- Uma resposta com ferramenta faz de 2 a 4 chamadas, cada uma com o prompt
-- inteiro de novo. Somar por mensagem esconderia o que encarece a conta.
--
-- ── O CUSTO É GRAVADO, E NÃO RECALCULADO ────────────────────────────────────
--
-- `custo_usd` sai da tabela de preço da Edge Function (`_shared/gastos.ts`) na
-- hora da chamada. Preço que mude depois não reescreve o histórico. Modelo sem
-- preço na tabela grava os tokens com custo nulo, e a página conta à parte.
-- `custo_informado_usd` é o custo que o próprio fornecedor devolve — o
-- OpenRouter faz isso (melhoria 4b); OpenAI e Anthropic, não.
--
-- ── O QUE NÃO ENTRA ─────────────────────────────────────────────────────────
--
-- O áudio. O Whisper cobra por minuto, e não por token: a página avisa que o
-- total não inclui a transcrição.
--
-- ── QUEM VEM DA V1 ──────────────────────────────────────────────────────────
--
-- Começa a contar no dia em que a função nova é publicada. Antes disso nada
-- era gravado, e não há como reconstruir.
--
-- Documentação: DATABASE.md seção 4.22
-- =============================================================================


-- =============================================================================
-- 1. A TABELA
-- =============================================================================

create table if not exists public.agente_uso_ia (
  id                   uuid        primary key default gen_random_uuid(),
  criado_em            timestamptz not null default now(),
  -- De onde veio a chamada: a resposta da atendente (cada volta do laço de
  -- ferramentas), o follow-up ou a descrição de uma foto.
  tipo                 text        not null check (tipo in ('resposta', 'follow_up', 'foto')),
  modelo               text        not null,
  fornecedor           text        not null,
  -- A conversa e o número. `set null`, e não `cascade`: excluir um contato
  -- apaga o que é dele, mas o dinheiro já foi gasto e continua no total.
  lead_id              uuid        references public.crm_clinica_dados(id) on delete set null,
  numero_id            uuid        references public.whatsapp_numeros(id)  on delete set null,
  -- Disjuntos: somados, dão a entrada inteira. Ver `UsoLLM` em `llm.ts`.
  tokens_entrada       integer     not null default 0,
  tokens_cache         integer     not null default 0,
  tokens_escrita_cache integer     not null default 0,
  tokens_saida         integer     not null default 0,
  custo_usd            numeric(14, 8),
  custo_informado_usd  numeric(14, 8)
);

create index if not exists agente_uso_ia_criado_idx on public.agente_uso_ia (criado_em desc);
create index if not exists agente_uso_ia_lead_idx   on public.agente_uso_ia (lead_id, criado_em desc);
create index if not exists agente_uso_ia_numero_idx on public.agente_uso_ia (numero_id, criado_em desc);

comment on table public.agente_uso_ia is
  'Uma chamada ao modelo de IA por linha, com os tokens e o custo em dolar '
  'do dia. Quem escreve e a Edge Function (service_role); a tela so le, pela '
  'gastos_ia_resumo().';

-- A equipe LÊ, e não escreve. Quem grava é a Edge Function, com a service_role.
alter table public.agente_uso_ia enable row level security;

revoke all on public.agente_uso_ia from anon, authenticated;
grant select on public.agente_uso_ia to authenticated;
grant all on public.agente_uso_ia to service_role;

drop policy if exists "agente_uso_ia_le" on public.agente_uso_ia;
create policy "agente_uso_ia_le" on public.agente_uso_ia
  for select to authenticated using (true);


-- =============================================================================
-- 2. O RESUMO QUE A PÁGINA LÊ
--
-- Uma função, e não a tela somando linhas: um mês movimentado passa de mil
-- chamadas, e o PostgREST corta a leitura em mil linhas. Somando aqui, a tela
-- recebe um JSON pequeno, e a conta nunca sai pela metade.
--
-- `security invoker` (o padrão): quem chama é o usuário logado, e o RLS vale.
-- Sem login, a chave pública nem executa (revoke abaixo).
--
-- Os dias são do fuso da empresa, como no Dashboard (0024): a sessão do
-- PostgREST roda em UTC, e uma chamada das 23h cairia no dia seguinte.
-- =============================================================================

create or replace function public.gastos_ia_resumo(
  p_inicio timestamptz,
  p_fim    timestamptz,
  p_lead   uuid default null,
  p_numero uuid default null
)
returns jsonb
language sql
stable
set search_path to 'public'
as $$
  with fuso as (
    select coalesce(nullif(fuso_horario, ''), 'America/Sao_Paulo') as tz
    from public.configuracoes_clinica limit 1
  ),
  u as (
    select *
    from public.agente_uso_ia
    where criado_em >= p_inicio and criado_em < p_fim
      and (p_lead   is null or lead_id   = p_lead)
      and (p_numero is null or numero_id = p_numero)
  )
  select jsonb_build_object(
    'total', (
      select jsonb_build_object(
        'custo',     coalesce(sum(coalesce(custo_informado_usd, custo_usd)), 0),
        'chamadas',  count(*),
        'entrada',   coalesce(sum(tokens_entrada), 0),
        'cache',     coalesce(sum(tokens_cache + tokens_escrita_cache), 0),
        'saida',     coalesce(sum(tokens_saida), 0),
        'sem_preco', count(*) filter (where custo_usd is null and custo_informado_usd is null)
      ) from u
    ),
    'por_modelo', coalesce((
      select jsonb_agg(x order by x.custo desc nulls last) from (
        select modelo, fornecedor,
               sum(coalesce(custo_informado_usd, custo_usd)) as custo,
               count(*) as chamadas,
               sum(tokens_entrada + tokens_cache + tokens_escrita_cache + tokens_saida) as tokens
        from u group by modelo, fornecedor
      ) x
    ), '[]'::jsonb),
    'por_tipo', coalesce((
      select jsonb_agg(x order by x.custo desc nulls last) from (
        select tipo, sum(coalesce(custo_informado_usd, custo_usd)) as custo, count(*) as chamadas
        from u group by tipo
      ) x
    ), '[]'::jsonb),
    'por_numero', coalesce((
      select jsonb_agg(x order by x.custo desc nulls last) from (
        select u.numero_id, n.apelido,
               sum(coalesce(custo_informado_usd, custo_usd)) as custo, count(*) as chamadas
        from u left join public.whatsapp_numeros n on n.id = u.numero_id
        group by u.numero_id, n.apelido
      ) x
    ), '[]'::jsonb),
    -- As 20 conversas que mais gastaram: é a pergunta "quem está saindo caro?".
    'por_conversa', coalesce((
      select jsonb_agg(x order by x.custo desc nulls last) from (
        select u.lead_id, l.nome_lead as nome, l.whatsapp_lead as whatsapp,
               sum(coalesce(custo_informado_usd, custo_usd)) as custo, count(*) as chamadas
        from u left join public.crm_clinica_dados l on l.id = u.lead_id
        where u.lead_id is not null
        group by u.lead_id, l.nome_lead, l.whatsapp_lead
        order by custo desc nulls last
        limit 20
      ) x
    ), '[]'::jsonb),
    'por_dia', coalesce((
      select jsonb_agg(x order by x.dia) from (
        select (u.criado_em at time zone fuso.tz)::date as dia,
               sum(coalesce(custo_informado_usd, custo_usd)) as custo
        from u cross join fuso
        group by 1
      ) x
    ), '[]'::jsonb)
  )
$$;

comment on function public.gastos_ia_resumo(timestamptz, timestamptz, uuid, uuid) is
  'Resumo do gasto de IA no periodo (total, por modelo, tipo, numero, as 20 '
  'conversas mais caras e por dia no fuso da empresa). Lida pela pagina '
  'Gastos de IA; respeita o RLS de quem chama.';

revoke execute on function public.gastos_ia_resumo(timestamptz, timestamptz, uuid, uuid)
  from public, anon;
grant execute on function public.gastos_ia_resumo(timestamptz, timestamptz, uuid, uuid)
  to authenticated, service_role;


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================
--
--   -- A tabela existe, com RLS, e a chave pública não lê (esperado: true, false)
--   select relrowsecurity,
--          has_table_privilege('anon', 'public.agente_uso_ia', 'select')
--   from pg_class where relname = 'agente_uso_ia';
--
--   -- A chave pública não executa o resumo (esperado: false)
--   select has_function_privilege('anon',
--     'public.gastos_ia_resumo(timestamptz, timestamptz, uuid, uuid)', 'execute');
--
--   -- O resumo de hoje (esperado num banco novo: total zerado, listas vazias)
--   select public.gastos_ia_resumo(date_trunc('day', now()), now() + interval '1 day');
