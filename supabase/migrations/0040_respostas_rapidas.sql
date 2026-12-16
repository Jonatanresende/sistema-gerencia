-- =============================================================================
-- 0040 — RESPOSTAS RÁPIDAS
-- =============================================================================
--
-- Em Conversas, com a conversa assumida, quem digita `/` vê as respostas
-- prontas da equipe e escolhe uma: o texto vai para a caixa, e a pessoa
-- confere antes de enviar. É o "/atalho" do WhatsApp Business.
--
-- ── DE QUEM É CADA UMA (decisão do produto) ─────────────────────────────────
--
-- A lista é UMA, da equipe toda: todo mundo vê e usa todas.
--
--   | O que                    | Quem                                    |
--   |--------------------------|-----------------------------------------|
--   | ver e usar               | qualquer usuário ativo                  |
--   | criar                    | qualquer usuário ativo                  |
--   | editar                   | só quem criou                           |
--   | excluir                  | quem criou, ou um administrador         |
--
-- O administrador exclui as dos outros porque, quando alguém sai da equipe e o
-- usuário é excluído, as respostas dele ficam sem dono (`criado_por` nulo) — e
-- sem a exceção ninguém mais as tiraria da lista. Editar a dos outros, nem ele:
-- o texto de uma resposta é de quem o escreveu.
--
-- Quem recusa é o banco (as políticas da seção 3), e não a tela: a atendente
-- tem login, e com ele fala com o banco por fora da tela.
--
-- ── O ATALHO ────────────────────────────────────────────────────────────────
--
-- Único na equipe: dois `/pix` deixariam a pessoa escolhendo no escuro. Sempre
-- em minúsculas e sem a barra (o trigger da seção 2 arruma o que chegar), com
-- letras — acentuadas também —, números, `-` e `_`. Sem espaço: o espaço é o
-- que encerra o atalho na hora de digitar.
--
-- Documentação: DATABASE.md seção 4.26
-- =============================================================================


-- =============================================================================
-- 1. A TABELA
-- =============================================================================

create table if not exists public.respostas_rapidas (
  id          uuid primary key default gen_random_uuid(),
  atalho      text not null,
  texto       text not null,
  -- Preenchido pelo trigger, com quem está logado — nunca pelo que a tela
  -- mandar. `set null` quando o usuário é excluído: a resposta fica.
  criado_por  uuid references public.usuarios (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint respostas_rapidas_atalho_formato
    check (atalho ~ '^[[:alnum:]_-]{1,30}$' and atalho = lower(atalho)),
  -- 4.000 caracteres: folga para um texto longo de explicação, sem virar
  -- depósito de documento (o WhatsApp corta a mensagem bem depois disso).
  constraint respostas_rapidas_texto_tamanho
    check (char_length(texto) between 1 and 4000)
);

create unique index if not exists respostas_rapidas_atalho_unico
  on public.respostas_rapidas (atalho);


-- =============================================================================
-- 2. O QUE O TRIGGER ARRUMA
--
--   - o atalho: sem espaços nas pontas, sem a barra da frente, em minúsculas;
--   - o texto: sem espaços e linhas vazias nas pontas;
--   - quem criou: no INSERT, sempre quem está logado. No UPDATE, não muda —
--     a não ser para nulo, que é o `on delete set null` do usuário excluído.
-- =============================================================================

create or replace function public.respostas_rapidas_arrumar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.atalho := lower(ltrim(btrim(new.atalho), '/'));
  new.texto := btrim(new.texto, E' \t\r\n');

  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.criado_por := auth.uid();
    end if;
  else
    if new.criado_por is distinct from old.criado_por and new.criado_por is not null then
      new.criado_por := old.criado_por;
    end if;
    new.updated_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists respostas_rapidas_arrumar on public.respostas_rapidas;
create trigger respostas_rapidas_arrumar
  before insert or update on public.respostas_rapidas
  for each row execute function public.respostas_rapidas_arrumar();


-- =============================================================================
-- 3. QUEM PODE O QUÊ
-- =============================================================================

alter table public.respostas_rapidas enable row level security;

drop policy if exists "respostas_rapidas_le" on public.respostas_rapidas;
create policy "respostas_rapidas_le" on public.respostas_rapidas
  for select to authenticated using ((select public.usuario_ativo()));

drop policy if exists "respostas_rapidas_cria" on public.respostas_rapidas;
create policy "respostas_rapidas_cria" on public.respostas_rapidas
  for insert to authenticated
  with check ((select public.usuario_ativo()) and criado_por = (select auth.uid()));

drop policy if exists "respostas_rapidas_altera" on public.respostas_rapidas;
create policy "respostas_rapidas_altera" on public.respostas_rapidas
  for update to authenticated
  using ((select public.usuario_ativo()) and criado_por = (select auth.uid()))
  with check (criado_por = (select auth.uid()));

drop policy if exists "respostas_rapidas_apaga" on public.respostas_rapidas;
create policy "respostas_rapidas_apaga" on public.respostas_rapidas
  for delete to authenticated
  using (
    (select public.eh_admin())
    or ((select public.usuario_ativo()) and criado_por = (select auth.uid()))
  );

-- O Supabase dá `all` a quem tem login em toda tabela nova — inclusive
-- TRUNCATE, que passa por cima das políticas. Fica só o que a tela usa.
revoke all on public.respostas_rapidas from anon, authenticated;
grant select, insert, update, delete on public.respostas_rapidas to authenticated;


-- =============================================================================
-- 4. NO REGISTRO DE ATIVIDADES (0039)
--
-- Área própria, "Respostas rápidas". O texto entra nos detalhes da alteração
-- cortado em 1.000 caracteres, como todo texto longo do registro.
-- =============================================================================

create or replace function public.registro_respostas_rapidas()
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
    perform public.registro_gravar(autor, 'respostas_rapidas', 'resposta_criada',
      'criou a resposta rápida', false, '/' || new.atalho, null, null);
  elsif tg_op = 'DELETE' then
    perform public.registro_gravar(autor, 'respostas_rapidas', 'resposta_excluida',
      'excluiu a resposta rápida', true, '/' || old.atalho, null, null);
  else
    d := public.registro_diferencas(to_jsonb(old), to_jsonb(new), array['atalho', 'texto']);
    if d <> '[]'::jsonb then
      perform public.registro_gravar(autor, 'respostas_rapidas', 'resposta_alterada',
        'alterou a resposta rápida', false, '/' || new.atalho, null, d);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists registro_respostas_rapidas on public.respostas_rapidas;
create trigger registro_respostas_rapidas
  after insert or update or delete on public.respostas_rapidas
  for each row execute function public.registro_respostas_rapidas();


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- As 4 políticas? (esperado: _le, _cria, _altera, _apaga)
--   select policyname, cmd from pg_policies where tablename = 'respostas_rapidas' order by 1;

-- Os 2 triggers? (esperado: respostas_rapidas_arrumar, registro_respostas_rapidas)
--   select tgname from pg_trigger
--    where tgrelid = 'public.respostas_rapidas'::regclass and not tgisinternal;
