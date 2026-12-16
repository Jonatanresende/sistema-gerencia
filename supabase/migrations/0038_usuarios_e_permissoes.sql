-- =============================================================================
-- 0038 — USUÁRIOS E PERMISSÕES: ADMINISTRADOR E ATENDENTE
-- =============================================================================
--
-- Até aqui, quem tinha login podia tudo: todas as políticas eram
-- `for all to authenticated using (true)`. Agora cada usuário tem uma FUNÇÃO:
--
--   administrador  tudo, como antes
--   atendente      o dia a dia — Dashboard, CRM, Conversas, Agenda, Leads,
--                  Clientes —, sem apagar nada, sem mexer na IA, no WhatsApp,
--                  nos serviços, nos profissionais nem nos dados da empresa
--
-- ── POR QUE A REGRA MORA AQUI, E NÃO SÓ NA TELA ─────────────────────────────
--
-- A atendente tem login. Com ele e a chave pública (que está no navegador),
-- qualquer pessoa com um pouco de conhecimento fala com o banco direto, sem
-- passar pela tela. Esconder um botão é conselho; quem recusa é o banco.
-- A tela esconde o que ela não pode usar, e a Edge Function confere a função
-- nas rotas dela — mas a última palavra é destas políticas.
--
-- ── O QUE MUDA ──────────────────────────────────────────────────────────────
--
-- 1. `usuarios` ganha `funcao` e `ativo`. Quem já existe vira ADMINISTRADOR:
--    ninguém perde acesso na atualização.
-- 2. `eh_admin()` e `usuario_ativo()`, as duas perguntas das políticas.
-- 3. Cada um edita só o próprio nome e foto — e NÃO a própria função
--    (permissão de coluna). Sem isso, a atendente se promovia sozinha.
-- 4. Nunca zero administradores ativos (trigger).
-- 5. O primeiro usuário de um banco novo nasce administrador.
-- 6. As políticas, separadas por ação (tabela no fim do cabeçalho).
-- 7. Na ficha, quem não é administrador não troca o WhatsApp nem um nome já
--    preenchido (trigger). Nome VAZIO a atendente preenche.
-- 8. Usuário desativado não passa em política nenhuma — perde o acesso na
--    hora, sem esperar o login dele expirar.
--
-- | Tabela | Lê | Cria e altera | Apaga |
-- |---|---|---|---|
-- | crm_clinica_dados, consultas, mensagens_whatsapp | todos | todos | administrador |
-- | configuracoes_clinica, horario_comercial, servicos_clinica, profissionais, profissional_horarios, profissional_bloqueios, profissional_servicos, configuracoes_agente | todos | administrador | administrador |
-- | agente_uso_ia, agente_followups | administrador | (só a Edge Function) | — |
-- | whatsapp_numeros | todos (sem o token, 0031) | (só a Edge Function) | — |
-- | usuarios | todos | o próprio nome e foto | — |
--
-- "Todos" = quem tem login E está ativo.
--
-- ⚠️ A Atendente de IA e o follow-up escrevem com a `service_role`, que passa
-- por cima do RLS e do trigger da ficha: nada disto muda o que ela faz.
--
-- ⚠️ O cadastro público do Supabase precisa estar DESLIGADO
-- (`disable_signup`), e isso não é SQL: é configuração do Auth. A instalação
-- desliga (`npm run instalar:usuario`); quem atualiza da v1 desliga pelo painel
-- (ATUALIZACAO.md). Sem isso, qualquer um cria conta — agora como atendente,
-- mas ainda lendo todos os contatos.
--
-- Documentação: DATABASE.md seção 4.24 (e a seção 6, Segurança)
-- =============================================================================


-- =============================================================================
-- 1. A FUNÇÃO E O "ATIVO"
-- =============================================================================

alter table public.usuarios
  add column if not exists funcao text not null default 'atendente'
    check (funcao in ('administrador', 'atendente')),
  add column if not exists ativo boolean not null default true;

-- Quem já existia vira administrador. Roda uma vez: só agora todo mundo está
-- no padrão 'atendente' recém-criado.
update public.usuarios set funcao = 'administrador';


-- =============================================================================
-- 2. AS DUAS PERGUNTAS DAS POLÍTICAS
--
-- `security definer` por um motivo só: a política de `usuarios` chama
-- `usuario_ativo()`, e uma função comum leria `usuarios` passando pela mesma
-- política — recursão infinita. Como dona, ela lê direto.
--
-- ⚠️ Exceção consciente à regra da 0028 ("definer só a service_role
-- executa"): estas DUAS têm que ser executáveis por `authenticated`, porque
-- quem as chama é a política, no papel de quem fez a consulta. Elas só dizem
-- algo sobre QUEM PERGUNTA (`auth.uid()`), e nada sobre os outros.
-- =============================================================================

create or replace function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.usuarios
     where id = auth.uid() and funcao = 'administrador' and ativo
  )
$$;

create or replace function public.usuario_ativo()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.usuarios where id = auth.uid() and ativo)
$$;

revoke execute on function public.eh_admin() from public, anon;
revoke execute on function public.usuario_ativo() from public, anon;
grant execute on function public.eh_admin() to authenticated, service_role;
grant execute on function public.usuario_ativo() to authenticated, service_role;


-- =============================================================================
-- 3. CADA UM EDITA O PRÓPRIO NOME E FOTO — E NÃO A PRÓPRIA FUNÇÃO
--
-- A política `usuarios_update_own` (0001) deixa cada um alterar a PRÓPRIA
-- linha, inteira. Com `funcao` e `ativo` nela, isso seria a atendente se
-- promovendo a administradora com um `update` só. A permissão de coluna fecha:
-- quem tem login altera `nome` e `avatar_url`, e mais nada. Função e ativo,
-- só a Edge Function (rotas /usuarios/*).
-- =============================================================================

revoke insert, update, delete on public.usuarios from authenticated, anon;
grant update (nome, avatar_url) on public.usuarios to authenticated;


-- =============================================================================
-- 4. NUNCA ZERO ADMINISTRADORES ATIVOS
--
-- A tela e a Edge Function já não deixam ninguém rebaixar ou desativar a si
-- mesmo; isto cobre o resto — inclusive dois administradores se rebaixando um
-- ao outro ao mesmo tempo (a trava transacional faz um esperar o outro).
-- =============================================================================

create or replace function public.usuarios_sempre_um_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.funcao = 'administrador' and old.ativo
     and not (new.funcao = 'administrador' and new.ativo) then
    perform pg_advisory_xact_lock(hashtext('usuarios_sempre_um_admin'));
    if not exists (
      select 1 from public.usuarios
       where id <> old.id and funcao = 'administrador' and ativo
    ) then
      raise exception 'ultimo_administrador'
        using hint = 'O sistema precisa de pelo menos um administrador ativo.';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.usuarios_sempre_um_admin() from public, anon, authenticated;

drop trigger if exists usuarios_sempre_um_admin on public.usuarios;
create trigger usuarios_sempre_um_admin
  before update of funcao, ativo on public.usuarios
  for each row execute function public.usuarios_sempre_um_admin();


-- =============================================================================
-- 5. O PRIMEIRO USUÁRIO DE UM BANCO NOVO NASCE ADMINISTRADOR
--
-- Recria a `handle_new_user()` da 0001 — mesmo corpo, mais a função. Sem
-- nenhum administrador ativo, quem chega é administrador: é o caso da
-- instalação (`npm run instalar:usuario`, ou o "Add user" do painel). Depois
-- disso, todo usuário nasce atendente, e quem promove é a página Usuários.
--
-- Não abre porta: com o cadastro público desligado, só o administrador cria
-- usuário — e um banco com administrador nunca mais fica sem (seção 4).
-- `create or replace` mantém o trigger e as permissões da 0001.
-- =============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.usuarios (id, nome, funcao)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nome', ''),
    case
      when exists (select 1 from public.usuarios where funcao = 'administrador' and ativo)
        then 'atendente'
      else 'administrador'
    end
  );
  return new;
end;
$$;


-- =============================================================================
-- 6. AS POLÍTICAS, SEPARADAS POR AÇÃO
--
-- `(select public.eh_admin())`, com o `select` em volta, e não a chamada
-- solta: assim o Postgres pergunta UMA vez por consulta, e não uma por linha.
--
-- Política é OU: numa tabela com "todos leem" e "administrador faz tudo", a
-- atendente lê (pela primeira) e não escreve (nenhuma das duas deixa).
-- =============================================================================

-- ── 6.1 A atendente cria e altera; só o administrador apaga ─────────────────

drop policy if exists "leads_all" on public.crm_clinica_dados;
create policy "leads_le" on public.crm_clinica_dados
  for select to authenticated using ((select public.usuario_ativo()));
create policy "leads_cria" on public.crm_clinica_dados
  for insert to authenticated with check ((select public.usuario_ativo()));
create policy "leads_altera" on public.crm_clinica_dados
  for update to authenticated
  using ((select public.usuario_ativo())) with check ((select public.usuario_ativo()));
create policy "leads_apaga" on public.crm_clinica_dados
  for delete to authenticated using ((select public.eh_admin()));
-- A view `crm_clinica` herda estas, graças ao security_invoker (0028).

drop policy if exists "consultas_all" on public.consultas;
create policy "consultas_le" on public.consultas
  for select to authenticated using ((select public.usuario_ativo()));
create policy "consultas_cria" on public.consultas
  for insert to authenticated with check ((select public.usuario_ativo()));
create policy "consultas_altera" on public.consultas
  for update to authenticated
  using ((select public.usuario_ativo())) with check ((select public.usuario_ativo()));
create policy "consultas_apaga" on public.consultas
  for delete to authenticated using ((select public.eh_admin()));

drop policy if exists "mensagens_whatsapp_all" on public.mensagens_whatsapp;
create policy "mensagens_whatsapp_le" on public.mensagens_whatsapp
  for select to authenticated using ((select public.usuario_ativo()));
create policy "mensagens_whatsapp_cria" on public.mensagens_whatsapp
  for insert to authenticated with check ((select public.usuario_ativo()));
create policy "mensagens_whatsapp_altera" on public.mensagens_whatsapp
  for update to authenticated
  using ((select public.usuario_ativo())) with check ((select public.usuario_ativo()));
create policy "mensagens_whatsapp_apaga" on public.mensagens_whatsapp
  for delete to authenticated using ((select public.eh_admin()));

-- ── 6.2 Todos leem; só o administrador escreve ──────────────────────────────

drop policy if exists "clinica_all" on public.configuracoes_clinica;
create policy "clinica_le" on public.configuracoes_clinica
  for select to authenticated using ((select public.usuario_ativo()));
create policy "clinica_admin" on public.configuracoes_clinica
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

drop policy if exists "horario_all" on public.horario_comercial;
create policy "horario_le" on public.horario_comercial
  for select to authenticated using ((select public.usuario_ativo()));
create policy "horario_admin" on public.horario_comercial
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

drop policy if exists "servicos_all" on public.servicos_clinica;
create policy "servicos_le" on public.servicos_clinica
  for select to authenticated using ((select public.usuario_ativo()));
create policy "servicos_admin" on public.servicos_clinica
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

drop policy if exists "profissionais_all" on public.profissionais;
create policy "profissionais_le" on public.profissionais
  for select to authenticated using ((select public.usuario_ativo()));
create policy "profissionais_admin" on public.profissionais
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

drop policy if exists "profissional_horarios_all" on public.profissional_horarios;
create policy "profissional_horarios_le" on public.profissional_horarios
  for select to authenticated using ((select public.usuario_ativo()));
create policy "profissional_horarios_admin" on public.profissional_horarios
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

drop policy if exists "profissional_bloqueios_all" on public.profissional_bloqueios;
create policy "profissional_bloqueios_le" on public.profissional_bloqueios
  for select to authenticated using ((select public.usuario_ativo()));
create policy "profissional_bloqueios_admin" on public.profissional_bloqueios
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

drop policy if exists "profissional_servicos_all" on public.profissional_servicos;
create policy "profissional_servicos_le" on public.profissional_servicos
  for select to authenticated using ((select public.usuario_ativo()));
create policy "profissional_servicos_admin" on public.profissional_servicos
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

-- O nome da atendente de IA é lido por toda tela (Layout); o resto da linha —
-- liga/desliga, modelo, prompt, follow-up — só o administrador muda.
drop policy if exists "configuracoes_agente_all" on public.configuracoes_agente;
create policy "configuracoes_agente_le" on public.configuracoes_agente
  for select to authenticated using ((select public.usuario_ativo()));
create policy "configuracoes_agente_admin" on public.configuracoes_agente
  for all to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

-- ── 6.3 Só o administrador lê ───────────────────────────────────────────────

-- A página Gastos de IA (0036): é da parte da atendente de IA.
drop policy if exists "agente_uso_ia_le" on public.agente_uso_ia;
create policy "agente_uso_ia_le" on public.agente_uso_ia
  for select to authenticated using ((select public.eh_admin()));

-- O histórico do follow-up (0030): idem.
drop policy if exists "agente_followups_le" on public.agente_followups;
create policy "agente_followups_le" on public.agente_followups
  for select to authenticated using ((select public.eh_admin()));

-- ── 6.4 Todos leem, e ninguém escreve pela tela ─────────────────────────────

-- Os números (0031): Conversas mostra a etiqueta de cada um. O token continua
-- fora do grant de coluna; escrita, só pela Edge Function.
drop policy if exists "whatsapp_numeros_le" on public.whatsapp_numeros;
create policy "whatsapp_numeros_le" on public.whatsapp_numeros
  for select to authenticated using ((select public.usuario_ativo()));

-- A equipe se enxerga (o nome de quem mandou cada mensagem); cada um altera a
-- própria linha, nas colunas da seção 3.
drop policy if exists "usuarios_select" on public.usuarios;
create policy "usuarios_select" on public.usuarios
  for select to authenticated using ((select public.usuario_ativo()));

drop policy if exists "usuarios_update_own" on public.usuarios;
create policy "usuarios_update_own" on public.usuarios
  for update to authenticated
  using (auth.uid() = id and (select public.usuario_ativo()))
  with check (auth.uid() = id);

-- ── 6.5 Storage ─────────────────────────────────────────────────────────────

-- A logo é da empresa: só o administrador troca ou remove. (A foto de perfil
-- continua de cada um — `avatars_own_*`, 0001 e 0020.)
drop policy if exists "logos_team_insert" on storage.objects;
drop policy if exists "logos_team_update" on storage.objects;
drop policy if exists "logos_team_delete" on storage.objects;
create policy "logos_admin_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'logos' and (select public.eh_admin()));
create policy "logos_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'logos' and (select public.eh_admin()));
create policy "logos_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'logos' and (select public.eh_admin()));

-- A mídia das conversas: quem está ativo.
drop policy if exists "midias_whatsapp_equipe_le" on storage.objects;
drop policy if exists "midias_whatsapp_equipe_grava" on storage.objects;
create policy "midias_whatsapp_equipe_le" on storage.objects
  for select to authenticated
  using (bucket_id = 'midias-whatsapp' and (select public.usuario_ativo()));
create policy "midias_whatsapp_equipe_grava" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'midias-whatsapp' and (select public.usuario_ativo()));


-- =============================================================================
-- 7. NA FICHA: WHATSAPP E NOME JÁ PREENCHIDO, SÓ O ADMINISTRADOR TROCA
--
-- Não dá para fazer por permissão de coluna: a atendente PODE gravar o nome
-- quando ele está vazio — o lead que chegou e a IA ainda não perguntou. A
-- regra depende do valor antigo, e isso é trigger.
--
-- Vale só para quem tem login (`auth.role() = 'authenticated'`). A Atendente
-- de IA (`service_role`) continua gravando o nome que o cliente diz, e o
-- painel do Supabase e as migrações também passam.
--
-- O nome do trigger começa com `crm_t`: os triggers BEFORE rodam em ordem
-- alfabética, e este precisa vir DEPOIS do `crm_clinica_normaliza_whatsapp`
-- — senão o mesmo número, só que formatado, pareceria uma troca.
-- =============================================================================

create or replace function public.crm_trava_nome_e_whatsapp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' or public.eh_admin() then
    return new;
  end if;

  if new.whatsapp_lead is distinct from old.whatsapp_lead then
    raise exception 'so_administrador_troca_whatsapp' using errcode = '42501';
  end if;

  if nullif(btrim(coalesce(old.nome_lead, '')), '') is not null
     and new.nome_lead is distinct from old.nome_lead then
    raise exception 'so_administrador_troca_nome' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists crm_trava_nome_e_whatsapp on public.crm_clinica_dados;
create trigger crm_trava_nome_e_whatsapp
  before update of nome_lead, whatsapp_lead on public.crm_clinica_dados
  for each row execute function public.crm_trava_nome_e_whatsapp();


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- Todos os usuários de antes são administradores? (esperado: só 'administrador')
--   select funcao, ativo, count(*) from public.usuarios group by 1, 2;

-- Sobrou alguma política "tudo para todos"? (esperado: nenhuma linha)
--   select tablename, policyname from pg_policies
--    where schemaname in ('public', 'storage')
--      and qual = 'true' and cmd in ('ALL', 'DELETE', 'UPDATE', 'INSERT');

-- A atendente não altera a própria função? (esperado: só nome e avatar_url)
--   select column_name from information_schema.column_privileges
--    where table_name = 'usuarios' and grantee = 'authenticated'
--      and privilege_type = 'UPDATE';

-- As duas perguntas: authenticated executa, anon não. (esperado: t, f)
--   select has_function_privilege('authenticated', 'public.eh_admin()', 'execute'),
--          has_function_privilege('anon', 'public.eh_admin()', 'execute');
