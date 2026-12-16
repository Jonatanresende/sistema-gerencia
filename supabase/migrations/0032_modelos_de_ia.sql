-- =============================================================================
-- 0032 — MODELOS DE IA: GERAÇÕES 6 E 5.6 DA OPENAI, CLAUDE 5.5
-- =============================================================================
--
-- A lista do seletor (src/lib/modelosIA.ts) trocou em 27/10/2026:
--
--   · Saíram: gpt-4.1-mini e gpt-4.1 (a geração 4.1 vai ser descontinuada) e
--     gpt-5, gpt-5.1, gpt-5.4-mini e gpt-5.5 (os novos fazem o mesmo por menos).
--   · Entraram: gpt-6-luna, gpt-6.1-terra, gpt-6.1-sol, gpt-5.6-luna,
--     gpt-5.6-terra, gpt-5.6-sol, claude-haiku-5-5, claude-sonnet-5-5 e
--     claude-opus-5-5. Os Claude 5 continuam.
--
-- Sem esta migração, quem estava num modelo que saiu abria a tela sem nenhum
-- card marcado — e a atendente seguia chamando um modelo que a OpenAI vai
-- desligar. O dia em que desligasse, ela ficaria muda.
--
-- ── PARA ONDE VAI CADA UM ───────────────────────────────────────────────────
--
-- Pelo degrau, e não pelo número: quem escolheu o barato continua no barato.
--
--   gpt-4.1-mini, gpt-5.4-mini → gpt-6-luna     (o barato, e o padrão novo)
--   gpt-4.1, gpt-5, gpt-5.1    → gpt-6.1-terra  (meio-termo, e mais barato
--                                                 que qualquer um deles)
--   gpt-5.5                    → gpt-6.1-sol    (o mais capaz)
--
-- Modelo que não está nesta lista (um Claude, ou um que alguém gravou à mão)
-- fica como está. A coluna continua sem CHECK — ver o comentário de
-- `ModeloAgente` em src/types/index.ts.
--
-- ⚠️ Os modelos novos só funcionam com a Edge Function `whatsapp` publicada
-- DEPOIS desta versão: eles exigem a rota /v1/responses da OpenAI, e a função
-- antiga usa a /v1/chat/completions (ver `llm.ts`). Rodar a migração e não
-- republicar a função deixa a atendente muda.
--
-- Documentação: DATABASE.md seção 2 (configuracoes_agente)
-- =============================================================================


alter table public.configuracoes_agente
  alter column modelo set default 'gpt-6-luna';

update public.configuracoes_agente
   set modelo = case modelo
                  when 'gpt-4.1-mini' then 'gpt-6-luna'
                  when 'gpt-5.4-mini' then 'gpt-6-luna'
                  when 'gpt-4.1'      then 'gpt-6.1-terra'
                  when 'gpt-5'        then 'gpt-6.1-terra'
                  when 'gpt-5.1'      then 'gpt-6.1-terra'
                  when 'gpt-5.5'      then 'gpt-6.1-sol'
                end
 where modelo in ('gpt-4.1-mini', 'gpt-5.4-mini', 'gpt-4.1', 'gpt-5', 'gpt-5.1', 'gpt-5.5');


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- O padrão mudou? (esperado: 'gpt-6-luna'::text)
--   select column_default from information_schema.columns
--   where table_schema = 'public' and table_name = 'configuracoes_agente'
--     and column_name = 'modelo';

-- Ninguém ficou num modelo que saiu? (esperado: 0)
--   select count(*) from public.configuracoes_agente
--   where modelo in ('gpt-4.1-mini', 'gpt-5.4-mini', 'gpt-4.1', 'gpt-5', 'gpt-5.1', 'gpt-5.5');
