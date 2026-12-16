-- =============================================================================
-- 0035 — CHAVES DE IA PELA TELA, GUARDADAS NO VAULT
-- =============================================================================
--
-- Até aqui as chaves da OpenAI e da Anthropic moravam só nas secrets da Edge
-- Function, e o único jeito de pôr ou trocar uma era o terminal
-- (`npm run agente:secrets`). Agora a aba "Chaves de IA", na página da
-- Atendente de IA, cadastra e troca — e a chave vai para o **Vault**.
--
-- ── POR QUE O VAULT, E NÃO UMA TABELA ───────────────────────────────────────
--
-- No Vault a chave fica CIFRADA, e a chave que decifra não mora no banco: o
-- Supabase a guarda fora dele. Um backup ou uma cópia do banco mostra só texto
-- embaralhado. Numa tabela, por mais trancada que estivesse, a chave estaria
-- legível em qualquer cópia.
--
-- E não há tabela nenhuma: o nome do segredo (`chave_ia_openai`...) diz de
-- quem ele é, e a data de atualização o Vault já guarda. Nada novo fica
-- visível para quem tem login.
--
-- ── QUEM LÊ ─────────────────────────────────────────────────────────────────
--
-- Só a Edge Function (`service_role`), pelas três funções abaixo. Elas são
-- `security definer` porque o Vault não é legível por qualquer papel — e por
-- isso são REVOGADAS de `public`, `anon` e `authenticated` (ver a 0028 e a
-- 0030: o `from public` não é redundante).
--
-- A tela nunca recebe a chave: a função manda para ela se existe, de onde vem
-- e os 4 últimos caracteres (ver `estadoDasChaves()`, em `_shared/llm.ts`).
--
-- ── E A SECRET ANTIGA ───────────────────────────────────────────────────────
--
-- Continua valendo, de reserva: sem chave no Vault, a função usa a secret.
-- Quem vem da v1 não recadastra nada. A primeira chave salva na tela passa a
-- valer no lugar da secret; remover da tela faz a secret voltar.
--
-- ⚠️ O Vault NÃO vai junto numa cópia do banco para outro projeto: a chave que
-- decifra é do projeto. Quem copia recadastra as chaves na tela.
--
-- Documentação: DATABASE.md seção 4.22
-- =============================================================================


-- O nome do segredo vem do fornecedor, e o fornecedor vem da tela. A regra de
-- formato é o que impede um pedido de alcançar outro segredo do Vault (o
-- `followup_segredo`, por exemplo): só existe `chave_ia_` + letras.
create or replace function public.chave_ia_nome(p_fornecedor text)
returns text
language plpgsql
immutable
set search_path to 'public'
as $$
begin
  if p_fornecedor is null or p_fornecedor !~ '^[a-z]{2,20}$' then
    raise exception 'fornecedor invalido';
  end if;
  return 'chave_ia_' || p_fornecedor;
end;
$$;


-- Cria ou troca. A Edge Function já testou a chave no fornecedor antes.
--
-- ⚠️ As mensagens de erro NÃO levam a chave: o PostgREST as devolve para quem
-- chamou, e quem chamou escreve log.
create or replace function public.chave_ia_gravar(p_fornecedor text, p_chave text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_nome text := public.chave_ia_nome(p_fornecedor);
  v_id   uuid;
begin
  if p_chave is null or length(p_chave) < 20 then
    raise exception 'chave curta demais';
  end if;

  -- O Vault não tem "upsert": ou cria, ou atualiza pelo id. Mesmo jeito do
  -- `npm run followup:ligar`.
  select id into v_id from vault.secrets where name = v_nome;

  if v_id is null then
    perform vault.create_secret(p_chave, v_nome, 'Chave de IA, cadastrada na aba Chaves de IA');
  else
    perform vault.update_secret(v_id, p_chave);
  end if;
end;
$$;


-- A chave e quando foi salva. Nenhuma linha = não há chave na tela.
create or replace function public.chave_ia_ler(p_fornecedor text)
returns table (chave text, atualizada_em timestamptz)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  return query
    select d.decrypted_secret, d.updated_at
    from vault.decrypted_secrets d
    where d.name = public.chave_ia_nome(p_fornecedor);
end;
$$;


create or replace function public.chave_ia_apagar(p_fornecedor text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  delete from vault.secrets where name = public.chave_ia_nome(p_fornecedor);
end;
$$;


comment on function public.chave_ia_gravar(text, text) is
  'Grava a chave de um fornecedor de IA no Vault (chave_ia_<fornecedor>). So a '
  'service_role executa; a Edge Function testa a chave antes.';
comment on function public.chave_ia_ler(text) is
  'Le a chave de um fornecedor de IA do Vault. So a service_role executa. A '
  'chave nunca vai para a tela: a Edge Function manda so os 4 ultimos caracteres.';
comment on function public.chave_ia_apagar(text) is
  'Tira a chave do Vault. Se houver secret na Edge Function, ela volta a valer.';


revoke execute on function public.chave_ia_nome(text)         from public, anon, authenticated;
revoke execute on function public.chave_ia_gravar(text, text) from public, anon, authenticated;
revoke execute on function public.chave_ia_ler(text)          from public, anon, authenticated;
revoke execute on function public.chave_ia_apagar(text)       from public, anon, authenticated;

grant execute on function public.chave_ia_nome(text)         to service_role;
grant execute on function public.chave_ia_gravar(text, text) to service_role;
grant execute on function public.chave_ia_ler(text)          to service_role;
grant execute on function public.chave_ia_apagar(text)       to service_role;


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- Só a service_role executa? (esperado: 4 linhas, todas com false, false, true)
--   select p.proname,
--          has_function_privilege('anon', p.oid, 'execute')          as anon,
--          has_function_privilege('authenticated', p.oid, 'execute') as logado,
--          has_function_privilege('service_role', p.oid, 'execute')  as servidor
--   from pg_proc p
--   where p.pronamespace = 'public'::regnamespace and p.proname like 'chave_ia_%';

-- O nome não escapa do prefixo? (esperado: erro "fornecedor invalido")
--   select public.chave_ia_nome('../followup_segredo');
