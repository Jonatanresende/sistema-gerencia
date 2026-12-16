-- =============================================================================
-- 0034 — SAI A API EXTERNA DA AGENDA (TOKEN E API)
--
-- A `0004` criou duas coisas: as regras de agendamento (`agenda_*`) e uma porta
-- de fora para elas — a Edge Function `agenda`, com token próprio guardado em
-- `api_tokens`. A porta era para um agente no n8n, desenho abandonado antes de
-- rodar: a atendente de IA mora no próprio projeto e chama as funções SQL
-- direto, sem token.
--
-- Sobrou uma porta que ninguém usa e que qualquer login abria: a página Token e
-- API deixava qualquer pessoa da equipe criar uma chave que marca, cancela e
-- consulta agendamentos de fora do sistema. Porta sem uso é só superfície.
--
-- ── O QUE SAI ──────────────────────────────────────────────────────────────
--
--   * `api_token_valido()` — a conferência do token, chamada só pela `agenda`.
--   * `api_tokens` — com ela vão o índice `api_tokens_ativo_idx` e a política
--     `api_tokens_all`. Os tokens já criados morrem aqui: nada mais os aceita.
--
-- ── O QUE FICA ─────────────────────────────────────────────────────────────
--
-- Todas as funções `agenda_*` da `0004`. São o motor do agendamento da
-- atendente de IA, que as chama direto. Sai só a porta, não o motor.
--
-- ⚠️ A Edge Function `agenda` não se apaga por migração. Quem atualiza da v1
-- apaga à mão (ATUALIZACAO.md); sem a `api_token_valido`, ela responde 500 a
-- qualquer chamada — fechada, mas ainda no ar.
--
-- Documentação: DATABASE.md seção 4 e CLAUDE.md ("A agenda não tem porta de
-- fora")
-- =============================================================================

begin;

drop function if exists public.api_token_valido(text);
drop table if exists public.api_tokens;

commit;


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- A tabela e a função sumiram? (esperado: 0 linhas nas duas)
--   select tablename from pg_tables where schemaname = 'public' and tablename = 'api_tokens';
--   select proname from pg_proc where proname = 'api_token_valido';

-- O motor ficou? (esperado: as sete funções agenda_*)
--   select proname from pg_proc
--    where pronamespace = 'public'::regnamespace and proname like 'agenda\_%'
--    order by 1;
