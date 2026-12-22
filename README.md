# Núcleo — Sistema de Gestão

Sistema web de gestão para negócios que atendem com hora marcada — clínica,
barbearia, estúdio, oficina —, feito para trabalhar em conjunto com um
**Agente de IA que atende os clientes pelo WhatsApp**.

O agente conversa, qualifica e agenda. Este sistema é onde a equipe da empresa
acompanha tudo: o funil de leads, os agendamentos, o faturamento e as métricas
de desempenho do próprio agente.

---

> # 👉 Acabou de receber acesso? Comece aqui.
>
> ## **[`INSTALACAO.md`](INSTALACAO.md)** — do zero até a atendente de IA atendendo
>
> São seis partes e cerca de uma hora e meia. Ele separa **o que você faz** (criar
> as contas, colar as chaves, clicar nos painéis) do **que a IA da sua IDE faz
> sozinha** (montar o banco, publicar as funções).
>
> **Usando Claude Code, Codex ou outra IDE com IA?** Abra o projeto e peça:
>
> ```
> Leia o INSTALACAO.md e me guie pela instalação, do começo.
> ```
>
> Ela conhece o repositório e conduz você passo a passo.
>
> ---
>
> ⚠️ **Uma coisa que quase todo mundo esquece, e que não é opcional:** o banco
> nasce **sem nenhum serviço cadastrado** — e é dessa lista que a atendente de
> IA tira o que oferece aos seus clientes. Cadastrar os seus é a
> **[parte 5](INSTALACAO.md)**, e ela vem antes de ligar o WhatsApp.

---

## Índice

- [O que o sistema faz](#o-que-o-sistema-faz)
- [Tecnologias](#tecnologias)
- [Instalação passo a passo](#instalação-passo-a-passo)
- [Deploy na Vercel](#deploy-na-vercel)
- [Como o banco está organizado](#como-o-banco-está-organizado)
- [Segurança](#segurança)
- [Integração com o Agente de IA](#integração-com-o-agente-de-ia)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Problemas comuns](#problemas-comuns)
- [Documentação completa](#documentação-completa)

---

## O que o sistema faz

Funciona no computador, no tablet e no **celular**: no celular a barra lateral
vira o menu ☰, as tabelas viram cartões e cada tela mostra uma coisa de cada
vez — em Conversas, por exemplo, a lista e a conversa se alternam, como no
próprio WhatsApp.

### 📊 Dashboard

Visão geral da operação, com filtro por período (hoje, últimos 7 dias, este mês,
intervalo personalizado…).

- Novos contatos, agendamentos e taxa de conversão
- Atendimentos × agendamentos, dia a dia do período
- Gráfico de contatos por dia da semana
- **Agendamentos por profissional**, cada barra na cor do próprio profissional
- **Serviços: procurado × realizado** — quantos declararam interesse e
  quantos de fato aconteceram; a distância entre as duas barras é a informação
- Lista dos próximos agendamentos

> Todos os números são contados **no banco** (migração `0024`): a tela não
> carrega os leads para somar. Antes carregava, e o servidor cortava em mil
> linhas sem avisar.

### 🗂️ CRM (Kanban)

Quadro com as 9 etapas do funil e arrastar-e-soltar entre colunas.

- O status é salvo no banco assim que o card é solto
- **Atualiza sozinho**: quando o Agente de IA move um lead pelo WhatsApp, o card
  anda na tela sem precisar recarregar (via Supabase Realtime)
- Cada card mostra há quanto tempo foi a última interação

### 📍 Prospecção

Busca estabelecimentos por atividade e região no Google Maps e acompanha a
prospecção numa lista própria: referência interna, etapa, notas e próxima ação.
O módulo guarda o `place_id` e os dados escritos pela equipe; nome e endereço
retornados pelo Google aparecem durante a busca e não são copiados para o banco.
Quando há interesse, a equipe informa nome e WhatsApp obtidos diretamente e
cria o lead no CRM. Veja [`PROSPECCAO-MAPS.md`](PROSPECCAO-MAPS.md) para a
configuração da Places API e as regras de uso.

### 📱 WhatsApp

Os números de WhatsApp da empresa, **um cartão por número**, cadastrados pela
tela — sem terminal.

- Cada número tem a **sua** ponte: um na Evolution e outro na uazapi convivem
- **Adicionar número**: escolha a ponte, cole o endereço e o token da instância.
  O sistema confere no servidor antes de gravar, e o token nunca volta para a
  tela — ela mostra só os quatro últimos caracteres
- **O token só vai para endereço seguro**: `https`, nunca um endereço interno,
  e a uazapi só nos domínios dela. Trocar o endereço de um número pede o token
  de novo
- Cada cartão diz se o número está conectado, religa, desconecta e aponta o
  webhook (**Apontar para cá**)
- A atendente de IA liga e desliga **por número**: desligada, é o número da
  equipe, e só gente responde ali
- **A conversa fica no número em que começou**: a resposta sai sempre pelo
  número para o qual o cliente escreveu. Com dois ou mais números, Conversas
  mostra de qual é cada conversa e filtra por número
- Se qualquer número cair, uma faixa vermelha no topo do sistema avisa qual

### 📅 Agenda

Calendário com **todas as agendas da empresa ao mesmo tempo**, cada profissional
na sua cor.

- Visualização **semanal** (grade de horas, estilo Google Calendar) e **mensal**
- Filtro por profissional — ligue e desligue agendas para comparar
- Clique num horário vazio para já abrir o agendamento naquele dia e hora
- **Novo agendamento**: escolhe a agenda, data, horário, duração e o serviço,
  da lista do catálogo. Se o cliente ainda não existir, é criado no CRM na hora
- Avisa antes de marcar fora da jornada do profissional ou sobre um bloqueio
- **Atualiza sozinha**: agendamento marcado pelo Agente de IA aparece na tela
- Agendamento duplicado é **impossível** — quem impede é o próprio banco, não a tela

### 💼 Profissionais

Quem atende na empresa: nome, sobrenome, cor, horários de atuação e os serviços
que faz.

Cadastrar um profissional **já cria a agenda dele** — não existe passo separado,
porque a agenda de alguém são os agendamentos dessa pessoa. A cor escolhida aqui
é a cor dos blocos no calendário.

Profissional com agendamentos não pode ser excluído (o banco impede, para
preservar o histórico) — pode ser **desativado**, o que o tira da agenda e dos
seletores.

### 🧾 Serviços

O catálogo de serviços oferecidos — é dele que a atendente de IA tira o que
oferece e o que marca. No topo fica a **porta de entrada**, opcional: o serviço
que vem antes dos outros, como uma avaliação ou um orçamento.

### 👥 Leads e 🤝 Clientes

Duas páginas separadas, alimentadas pela mesma base:

| Página | Quem aparece |
|---|---|
| **Leads** | Ainda não foram atendidos — inclusive quem já agendou |
| **Clientes** | Já foram atendidos pelo menos uma vez |

A migração de uma página para a outra é automática, quando o status vira
"Compareceu".

Ambas têm busca por nome ou telefone, filtro por período e **exportação em PDF e
CSV**.

### 📇 Ficha do contato

- Dados cadastrais, data de nascimento e valor acumulado
- Histórico de agendamentos, com serviço, data, status e valor pago
- Resumo da conversa com o Agente de IA
- Anotações livres da equipe
- Troca de status pelo funil

### ⚙️ Configurações

- **Perfil** — nome e foto do usuário, logotipo da empresa (só o
  administrador) e a troca de senha, com medidor de força
- **Empresa** — nome, endereço, bairro, cidade, UF, CEP, Google Maps, Instagram
  e site; logo abaixo, o fuso da empresa e os horários de funcionamento por dia
  da semana (o que a Atendente de IA anuncia ao cliente, e o fuso em que o
  Dashboard agrupa os dias); depois, a prévia exata do que o Agente de IA lê e a
  cor do sistema

No menu do seu nome, no rodapé da barra lateral, fica a página
**Administração**, só do administrador. Ela tem cinco abas: **Atendente de
IA**, **WhatsApp**, **Gastos de IA** — quanto o agente gastou, em tokens e em
dólar, com filtro por período, número e conversa, e separado por modelo e por
tipo (resposta, follow-up e descrição de foto) —, **Usuários** e **Logs** (o
registro de atividades).

### 👤 Usuários: administrador e atendente

Cada pessoa da equipe tem o seu login, com uma de duas funções:

| Função | O que faz |
|---|---|
| **Administrador** | Tudo |
| **Atendente** | O dia a dia: Dashboard, CRM, Conversas, Agenda, Leads e Clientes. Vê Profissionais e Serviços sem mexer; em Configurações, só a aba Perfil. Não apaga nada, não troca o WhatsApp nem um nome já preenchido na ficha, e não vê o menu do nome |

- **O administrador cria pela tela**: nome, e-mail e função. O sistema gera
  uma senha forte e mostra **uma vez só**, para entregar à pessoa. **Nenhum
  e-mail é enviado**
- Esqueceu a senha: **Gerar nova senha**
- Quem sai da empresa é **desativado**, não apagado: perde o acesso na hora, e
  o nome continua nas mensagens que mandou
- Ninguém muda a própria função nem se desativa, e o sistema nunca fica sem
  administrador
- A faixa "WhatsApp caiu" aparece para todos; o link para resolver, só para o
  administrador

### 📜 Registro de atividades (aba Logs)

Na aba **Logs** da Administração, quem fez o quê no sistema: *"Maria **cancelou o agendamento de** João"*, com a
data e um **Ver detalhes** com o antes e o depois de cada campo. O verbo fica
em vermelho quando a ação apaga, cancela ou desativa.

- Filtro por período, por usuário e por tipo (leads, agenda, serviços,
  WhatsApp, usuários, entradas no sistema…), e exportação em CSV
- Entra o que a equipe faz — inclusive quem entrou no sistema e quando. **Não
  entra** o que a Atendente de IA faz sozinha, nem as mensagens enviadas (essas
  já estão em Conversas)
- **Ninguém apaga nem edita** uma linha, nem o administrador. O que passa de 6
  meses sai sozinho
- Quem é apagado pelo "Apagar pessoa" (LGPD) vira "pessoa apagada" no registro

---

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Interface | React 19 + TypeScript 6 |
| Build | Vite 8 |
| Rotas | React Router 7 |
| Backend | Supabase (PostgreSQL 17 + Auth + Storage + Realtime) |
| Gráficos | Recharts |
| Kanban | dnd-kit |
| PDF | jsPDF + jsPDF-AutoTable |
| Ícones | Lucide |
| Força de senha | zxcvbn |
| Servidor | Edge Functions do Supabase (Deno) — `whatsapp/`, `prospeccao-maps/` |

**A tela não tem servidor próprio:** o front conversa direto com o Supabase, e
a segurança fica a cargo do **Row Level Security** do PostgreSQL. O front fala
direto com o banco, exceto pela busca de prospecção: a função `prospeccao-maps`
guarda a chave privada do Google e só atende usuários ativos.

---

## Instalação passo a passo

> ### 📘 O passo a passo completo é o [`INSTALACAO.md`](INSTALACAO.md)
>
> Do zero até a Letícia atendendo no WhatsApp, com o que **você** faz e o que a
> **IA da sua IDE** faz, separados. Esta seção é só o resumo — se as duas
> discordarem, vale o `INSTALACAO.md`.

**Leva cerca de uma hora e meia**, e boa parte dela é criar conta em site.

| | Etapa | O que é |
|:-:|---|---|
| 👤 | **Contas** | Supabase, OpenAI e **uma** ponte de WhatsApp (Evolution ou uazapi); outros números, até em outra ponte, se cadastram depois, pela tela |
| 👤🤖 | **Os arquivos** | Você cola as chaves do Supabase no `.env` e no `.supabase-token.local`; o `agente-ia/.env.agente.local` a IA preenche sozinha (o segredo do webhook); ela confere, sem ver valor |
| 🤖 | **A IDE** | Migrações, a função do agente, o **seu acesso** e o link do sistema na sua máquina |
| 👤 | **Pela tela** | Trocar a senha · cadastrar e conectar o número, na página **WhatsApp** · criar os usuários da equipe, na página **Usuários** · Vercel, se for pôr na internet |
| 👤 | **Encerrar** | Testar, e **revogar os dois tokens** da instalação |

Para começar, abra o projeto na IDE e diga *"Quero instalar este sistema"* — a
IA conduz o resto, uma parte de cada vez. **Nenhuma chave passa pelo chat.**

**Dá para parar antes da Letícia.** O sistema de gestão — agenda, CRM,
clientes, faturamento — funciona inteiro sem ela, e a equipe atende à mão pela
tela Conversas.

### Pré-requisitos

- **Node.js 20.19+ ou 22.12+** — verifique com `node -v`. É a exigência do
  Vite 8; um Node 20.0–20.18, ou qualquer 21, falha no `npm install`
- Uma conta gratuita no [Supabase](https://supabase.com)
- Git, e uma **IDE com IA** (Claude Code, Codex, Cursor) — é ela quem monta o
  banco

### 🔒 O repositório é privado

`git clone` sozinho **não funciona**: o GitHub pede credencial e o clone falha.
**Peça acesso ao autor** informando o seu usuário do GitHub, e depois autentique
o clone — com um Personal Access Token entregue à sua IA, ou `gh auth login` /
chave SSH se estiver fazendo à mão.

```bash
git clone https://github.com/afonsopereiralopes/agente-crm-generico.git
cd agente-crm-generico
npm install
```

### Comandos disponíveis

```bash
npm run dev             # servidor de desenvolvimento
npm run build           # build de produção (roda o TypeScript antes)
npm run preview         # pré-visualiza o build
npm run lint            # análise estática

npm run prompt          # agente-ia/prompt.md → a Edge Function
npm run agente:secrets  # sobe o WEBHOOK_SEGREDO para os secrets (chaves de IA: na tela)
npm run agente:deploy   # regera o prompt e publica a função whatsapp

npm run instalar:conferir   # confere os 3 arquivos de chave, sem mostrar valor
npm run instalar:segredo    # gera o segredo do webhook no agente-ia/.env.agente.local
npm run instalar:usuario -- email@empresa.com.br   # o primeiro usuário (administrador), já confirmado;
                                                   # liga a senha de 16 e desliga o cadastro público

npm run followup:ligar      # agenda o follow-up automático (cron de minuto em minuto)
npm run followup:desligar   # tira o cron da agenda
npm run followup:estado     # o job, as últimas batidas e a fila de agora
```

Os de publicar e o `instalar:usuario` leem o seu projeto e o seu token de
`.supabase-token.local`. Nada de projeto de ninguém fica escrito em arquivo
versionado.

---

## Deploy na Vercel

O sistema é uma SPA estática que fala com o Supabase pelo navegador — a Vercel
serve o `dist/` e pronto. A detecção automática já acerta o framework (Vite), o
comando (`npm run build`) e a pasta (`dist`).

**Uma coisa precisa ser feita à mão**, detalhada na
[parte 4.4 do `INSTALACAO.md`](INSTALACAO.md): **as duas variáveis de
ambiente**, em Settings → Environment Variables. Sem elas o build **não
falha** — o Vite embute `undefined`, o site sobe, e a tela fica em branco no
primeiro acesso ao banco.

> A política de senha do Supabase Auth e o cadastro público desligado, que não
> vêm em migração, já foram feitos na instalação pelo
> `npm run instalar:usuario`. Sem eles, um projeto novo aceita senha de seis
> caracteres — e qualquer pessoa cria uma conta.

O `vercel.json` já está no repositório, com uma coisa só: o rewrite de `/(.*)`
para `/index.html`. **Não é enfeite** — as rotas são client-side, e sem ele
entrar direto em `/agenda` ou dar F5 numa ficha devolve 404 da Vercel. Navegar
pelo menu continuaria funcionando, então o defeito só apareceria quando alguém
compartilhasse um link.

> **O que NÃO precisa:** configurar Redirect URLs no Supabase Auth. O login é
> `signInWithPassword`, sem OAuth e sem link mágico — nada volta por redirect.

> A Edge Function da Atendente de IA **não** vai para a Vercel — ela roda no
> Supabase e continua onde está. O deploy aqui é só do sistema que a equipe usa.

---

## Como o banco está organizado

Dezesseis tabelas e cinco views no schema `public` (os nomes vêm da clínica onde o
sistema nasceu: `consultas` são os agendamentos, `procedimentos` são os serviços
e `clinica` quer dizer a empresa):

| Objeto | Papel |
|---|---|
| `crm_clinica_dados` | Tabela principal — leads e clientes |
| `crm_clinica` | **View** sobre a tabela acima (leia o aviso abaixo) |
| `consultas` | Agendamentos — ligam um lead a um profissional e a um horário |
| `profissionais` | Quem atende. **A agenda de cada um são os agendamentos dele** |
| `profissional_horarios` | Jornada de trabalho, por dia da semana |
| `profissional_bloqueios` | Férias, feriados, almoço |
| `profissional_servicos` | Os serviços que cada profissional faz — nenhum marcado, faz todos |
| `usuarios` | Perfis da equipe, espelhando o Auth, com a função de cada um (administrador ou atendente) |
| `configuracoes_clinica` | Identidade, endereço e fuso horário da empresa |
| `horario_comercial` | Grade de atendimento da empresa |
| `servicos_clinica` | Catálogo de serviços |
| `mensagens_whatsapp` | Cada mensagem trocada no WhatsApp — a memória do Agente de IA |
| `configuracoes_agente` | Linha única: modelo, prompt, liga/desliga e modo teste do agente |
| `agente_followups` | Cada follow-up que o agente enviou — o que impede o mesmo toque duas vezes |
| `whatsapp_numeros` | Os números de WhatsApp da empresa, cada um com a sua ponte. **O token não é legível nem por quem tem login** |
| `agente_uso_ia` | Cada chamada ao modelo de IA, com tokens e custo — a fonte da página Gastos de IA |
| `registro_atividades` | Quem fez o quê no sistema. **Ninguém apaga nem edita**, nem o administrador |
| `conversas_lista` | **View** — uma linha por conversa do WhatsApp, para a tela Conversas |
| `informacoes_clinica_agente` | **View** — dados da empresa em frases prontas, para o Agente de IA |
| `procedimentos_clinica_agente` | **View** — serviços ativos em frases prontas, para o Agente de IA |
| `profissionais_clinica_agente` | **View** — profissionais ativos e a jornada de cada um, para o Agente de IA |

### ⚠️ Não existe tabela de agenda — e é de propósito

A agenda de um profissional é o conjunto de agendamentos com o `profissional_id`
dele. Cadastrar o profissional já cria a agenda; não há como as duas coisas
ficarem fora de sincronia, porque são a mesma coisa.

### ⚠️ Um WhatsApp, uma pessoa

O `whatsapp_lead` é gravado sempre no mesmo formato — só dígitos, com o código
do país: `5511987654321`, exatamente como a Evolution entrega. Um índice único
impede que duas pessoas fiquem com o mesmo número, e um gatilho tira a
pontuação antes de gravar, para `+55 (11) 98765-4321` e `5511987654321` não
virarem dois registros do mesmo telefone.

Nos formulários, o campo tem seletor de país e trava a quantidade de dígitos de
cada um. Se o número já for de alguém, a tela diz de quem é e leva até essa
pessoa em vez de criar contato repetido.

Contato sem telefone é permitido, e vários deles convivem — o índice ignora
vazios.

E a mesma pessoa escrevendo para **dois números da empresa** continua sendo uma
ficha só: o número da empresa fica gravado em cada mensagem, não na pessoa.

### ⚠️ O banco impede agendamento duplo

A restrição `consultas_sem_sobreposicao` não deixa um profissional ter dois
agendamentos ativos se sobrepondo. Está no banco, e não na tela, porque a recepção
e o Agente de IA marcam ao mesmo tempo: verificar antes e gravar depois deixa uma
janela em que os dois passam — e o resultado é dois clientes na mesma cadeira.

Agendamento cancelado libera o horário automaticamente.

### ⚠️ `crm_clinica` é uma view, não uma tabela

Este é o ponto que mais confunde quem pega o projeto.

A tabela física é `crm_clinica_dados`. A view `crm_clinica` repassa todas as
colunas dela e **acrescenta uma calculada**: `minutos_ultima_mensagem`, o "há X
minutos" que aparece nos cards do CRM.

Ela precisa ser calculada na leitura porque, gravada numa coluna comum, o número
congelaria: um lead parado há 3 horas continuaria exibindo "há 2 minutos" para
sempre, já que ninguém reescreveu a linha nesse meio-tempo.

Na prática:

- **Leitura e escrita usam `crm_clinica`.** A view é auto-atualizável, então
  `insert`, `update` e `delete` funcionam normalmente
- **Nunca grave em `minutos_ultima_mensagem`** — é calculada
- **Realtime assina `crm_clinica_dados`**, a tabela. O PostgreSQL só replica
  tabelas; assinar a view não dá erro, apenas nunca dispara

O detalhamento completo está em [`DATABASE.md`](DATABASE.md).

### Status do funil

A coluna `status` aceita exatamente estes nove valores:

| Valor | Significado | Página |
|---|---|---|
| `iniciou_conversa` | Chegou, sem interação ainda | Leads |
| `conversando` | Em conversa com o agente | Leads |
| `consulta_agendada` | Agendamento marcado | Leads |
| `consulta_cancelada` | Agendamento cancelado | Leads |
| `follow_up_1_feito` | Primeira retomada enviada, aos 20 minutos de silêncio | Leads |
| `follow_up_2_feito` | Segunda retomada, às 24 horas | Leads |
| `follow_up_3_feito` | Terceira retomada. **Nada escreve este status** — a coluna só recebe quem a equipe arrastar | Leads |
| `consulta_realizada` | Compareceu | **Clientes** |
| `paciente_recorrente` | Voltou mais de uma vez | **Clientes** |

Para alterar essa lista é preciso mexer em **dois lugares**: a restrição `CHECK`
no banco e o tipo `LeadStatus` em [`src/types/index.ts`](src/types/index.ts).
Nada sincroniza os dois automaticamente.

---

## Segurança

### As duas chaves do Supabase

| Chave | Onde pode ficar | O que faz |
|---|---|---|
| `anon` | No frontend, sem problema | Respeita o RLS — só enxerga o que as políticas permitem |
| `service_role` | **Só no servidor** | **Ignora todo o RLS.** Acesso total ao banco |

A chave `anon` é pública por natureza: ela vai embutida no JavaScript entregue ao
navegador. Isso é seguro **porque o RLS está ativo**.

A `service_role` **nunca** pode aparecer no frontend, no `.env` deste projeto,
num print de tela ou numa mensagem de chat. Quem a tiver, lê e escreve tudo.

### Nunca envie o `.env` para o Git

O arquivo já está listado no [`.gitignore`](.gitignore). Confirme antes de
commitar:

```bash
git check-ignore -v .env    # deve responder com a linha do .gitignore
git status                  # o .env não pode aparecer aqui
```

Se algum segredo for commitado por engano, **trocar o arquivo não basta** — ele
continua no histórico do Git. É preciso revogar a credencial e gerar outra.

### Controle de acesso

O RLS está ativo em todas as tabelas (a conta das políticas vive só na
[seção 10 do `DATABASE.md`](DATABASE.md), que é onde está a consulta que a
confere). O modelo atual é:

- Quem **não** está autenticado não enxerga absolutamente nada
- Quem está autenticado e **ativo** é da equipe, e o que pode depende da
  **função** (migração `0038`):

  | | Atendente | Administrador |
  |---|:---:|:---:|
  | Ler e editar contatos, agendamentos e conversas | ✔ | ✔ |
  | Apagar contato, conversa ou agendamento | — | ✔ |
  | Trocar o WhatsApp ou um nome já preenchido da ficha | — | ✔ |
  | Mexer em serviços, profissionais, dados e horário da empresa, logo e Atendente de IA | só vê | ✔ |
  | Gastos de IA, histórico do follow-up e registro de atividades | — | ✔ |
  | Números de WhatsApp, chaves de IA e usuários | — | ✔ |

- **Quem recusa é o banco, não a tela.** A atendente tem login, e com ele e a
  chave pública fala com o banco direto. Por isso a regra mora nas políticas
  do banco e na Edge Function; a tela só esconde o que eles vão recusar
- **Usuário desativado perde o acesso na hora**, sem esperar o login expirar:
  nenhuma política deixa ele passar
- Cada usuário só edita o próprio nome e foto — e **não a própria função**
- **A exceção é o token de cada número de WhatsApp**: nem quem está
  autenticado o lê. Ele manda mensagem pelo WhatsApp da empresa, então só o
  servidor o enxerga — a tela recebe os quatro últimos caracteres

### Cadastro público desligado

O Supabase vem com o cadastro público **ligado**: qualquer um com a chave
pública — que está no navegador de qualquer visitante — cria uma conta e entra.
O `npm run instalar:usuario` desliga. Usuário só nasce pelas mãos do
administrador, na página Usuários. É configuração do Auth, não do banco: se um
dia alguém religar no painel, nenhuma migração percebe.

### Senha

**16 caracteres ou mais**, com minúscula, maiúscula, número e símbolo — regra
do Auth do Supabase, ligada pelo `instalar:usuario`, e não só da tela. Senha
antiga continua entrando; a regra vale ao criar ou trocar. A senha que a
página Usuários gera tem 20, aparece uma vez e não fica guardada em lugar
nenhum.

### Registro de atividades

Cada ação da equipe fica registrada com quem fez e quando — e **ninguém apaga
nem edita** o registro, nem o administrador: um registro que se edita não
prova nada. Quem escreve é o próprio banco, por gatilhos, e não a tela, então
uma alteração feita por fora dela entra do mesmo jeito. Segredo nunca entra:
chave de IA só com os quatro últimos caracteres, senha e token nunca.

### Proteção do login

A tela de login bloqueia por 30 segundos após 3 tentativas erradas. É uma
proteção de interface, não substitui as políticas do Supabase.

---

## Integração com o Agente de IA

O agente é a **Letícia**, e ela mora dentro deste repositório: a Edge Function
`supabase/functions/whatsapp/`.

Quem entrega as mensagens é a ponte de cada número da empresa —
**Evolution API v2** ou **uazapi v2**, uma por número, e dá para misturar.
Os números se cadastram na página **WhatsApp**, e cadastrar ou trocar vale na
mensagem seguinte, sem republicar nada. A resposta sai sempre pelo número para
o qual o cliente escreveu.

> Até a migração `0031` era **um** número, com as credenciais nas secrets do
> servidor e a ponte escolhida num seletor da Atendente de IA. Quem atualiza
> não perde nada: o número antigo aparece sozinho na página WhatsApp.

Quem pensa é o modelo escolhido na mesma tela: seis da **OpenAI**, cinco da
**Anthropic**, ou dezessete pelo **OpenRouter** — uma chave só para os mesmos
GPT e Claude e mais Gemini, DeepSeek, Qwen, Mistral e Grok. As chaves de IA se
cadastram ali mesmo, na aba **Chaves de IA**, e vão cifradas para o Vault do
Supabase — a tela nunca as mostra de volta. É a chave da OpenAI que transcreve
os áudios; as fotos ela descreve também, e sem ela quem descreve é o
OpenRouter.

Ela também **volta a falar sozinha** quando a conversa esfria: 20 minutos e 24
horas depois da última mensagem da pessoa, sempre das 9h às 19h. Não recebe
follow-up quem **já é cliente**, quem **pediu para não ser procurado** ou se
irritou com o contato, quem tem **hora marcada**, quem falou por último, nem
conversa assumida pela equipe — e o modo teste vale igual. Quem cancelou pula
o toque curto e recebe, no dia seguinte, um convite para remarcar. **Sai
ligado da instalação** (`npm run followup:ligar`, na parte 3 do
`INSTALACAO.md`). A seção 8.6 do [`agente-ia/README.md`](agente-ia/README.md)
conta o resto.

**📘 Tudo sobre ela está em [`agente-ia/`](agente-ia/)** — comece pelo
[`agente-ia/README.md`](agente-ia/README.md).

> Um desenho anterior usava **Chatwoot** e **n8n**, e foi abandonado antes de
> rodar. Sobraram no schema as colunas `*_chatwoot` de `crm_clinica_dados`, que
> ninguém escreve.

### O que o agente lê e o que ele grava

Esta é a lista fechada.

| Objeto | Acesso | Para quê |
|---|:---:|---|
| `crm_clinica` | **lê e grava** | Cria o lead que chegou pelo WhatsApp, avança o status e preenche nome, serviço de interesse e resumo |
| `mensagens_whatsapp` | **lê e grava** | A memória da conversa: cada mensagem trocada, para lembrar do que já foi dito |
| `consultas` | **grava só por função SQL** | Marcar, remarcar e cancelar. Lê direto, só os agendamentos daquele contato |
| bucket `midias-whatsapp` | **grava** | O áudio e a foto que o contato mandou. É privado |
| `informacoes_clinica_agente` | **só lê** | Endereço, bairro, cidade/UF, CEP, horário de atendimento, Google Maps, Instagram e site |
| `procedimentos_clinica_agente` | **só lê** | Os serviços ativos, com a descrição curta de cada um |
| `profissionais_clinica_agente` | **só lê** | Os profissionais ativos e a jornada de cada um |
| `servicos_clinica` | **só lê** | A explicação completa de **um** serviço, quando o cliente pergunta |
| `whatsapp_numeros` | **lê e grava** | A ponte e o token de cada número — por onde a mensagem chegou e por onde a resposta sai. Grava o cadastro feito na página WhatsApp |
| `configuracoes_agente` | **só lê** | Modelo, prompt e a regra do modo teste |
| `configuracoes_clinica` | **só lê** | Só o fuso horário |

As três views `*_agente` são **de coluna única**, com uma informação por linha, já
escrita como frase — o agente lê e fala, sem montar texto. Os exemplos são da
clínica onde o sistema nasceu:

```sql
select informacao   from public.informacoes_clinica_agente;
-- Rua: Rua das Flores, 120 - sala 3
-- Cidade: São Paulo/SP
-- Atendimento: segunda a sexta das 08:00 às 18:00, sábado das 08:00 às 12:00

select procedimento from public.procedimentos_clinica_agente;
-- Clareamento Dental: Gel clareador que remove manchas e deixa os dentes
-- vários tons mais claros

select profissional from public.profissionais_clinica_agente;
-- João Pereira: atende segunda a sexta das 08:00 às 18:00
```

Elas são **calculadas na leitura**, a partir de `configuracoes_clinica`,
`horario_comercial`, `servicos_clinica`, `profissionais` e
`profissional_horarios`. O que a equipe salva nas telas vale na conversa
seguinte: não há nada para sincronizar, e não existe o estado "desatualizada".

**Nenhum outro objeto do banco é acessado pelo agente** — nem mesmo as tabelas
que alimentam essas views. `profissionais`, jornadas, bloqueios e `usuarios`
ficam fora do alcance dele.

> As views são para **conversar**, não para operar: nenhuma traz `id`. Quando o
> cliente pede um profissional pelo nome, é o código da ferramenta que resolve o
> `profissional_id` — uuid em prompt é convite para alucinação.

### Agenda é sempre por função SQL, nunca por `INSERT`

O agente **não** insere em `consultas` e **não** grava `data_agendamento` na
ficha do lead. Ele chama `agenda_marcar`, `agenda_remarcar` e `agenda_cancelar`,
direto, por RPC.

Marcar um agendamento não é gravar uma linha: é conferir a jornada do
profissional, recusar conflito com o que já existe, escolher um profissional
livre quando o cliente não tem preferência e, ao remarcar, mover tudo num passo
só. Um `INSERT` direto pularia tudo isso — e, ao bater na restrição de sobreposição,
devolveria um erro cru do Postgres bem na hora de responder alguém que está
esperando no WhatsApp.

O resto (data na ficha, status no funil) um trigger do banco mantém sozinho.

### A agenda não tem porta de fora

Até a v1 havia uma API da agenda, com token próprio, feita para um agente no
n8n que nunca rodou. Saiu na migração `0034`: ninguém usava, e qualquer login
criava uma chave que marcava e cancelava de fora do sistema. As funções
`agenda_*` ficam — são elas que a Letícia chama. Detalhes em
[`CLAUDE.md`](CLAUDE.md), "A agenda não tem porta de fora".

### ⚠️ Automação sem sessão precisa da chave `service_role`

As políticas de RLS liberam apenas o papel `authenticated`, que corresponde a uma
sessão de usuário logado. **Servidor não tem sessão.**

A Edge Function recebe a `service_role key` do próprio Supabase, então isso já
está resolvido para a Letícia. Vale para qualquer outra automação que alguém
aponte para o banco: com a chave `anon`, as gravações **falham em silêncio** —
`200 OK`, zero linhas afetadas, nenhum lead no sistema.

Essa chave **nunca** vai para o navegador. No frontend roda a `anon key`,
protegida por RLS.

O fluxo completo está na seção 8 do [`DATABASE.md`](DATABASE.md).

---

## Estrutura do projeto

```
agente-crm-generico/
├── src/                          A TELA (React, roda no navegador)
│   ├── components/       Sidebar, Layout, rota protegida, pessoas, calendário,
│   │   │                 modais e as colunas da tela Conversas
│   │   └── RotaDeAdministrador.tsx  as páginas só do administrador
│   ├── pages/            Login, Dashboard, CRM, Conversas, WhatsApp, Agenda,
│   │   │                 Profissionais, Serviços, Leads, Clientes, Ficha,
│   │   │                 Atendente de IA, Gastos de IA, Configurações
│   │   ├── Administracao.tsx       a página com as 5 abas do administrador
│   │   ├── Usuarios.tsx            criar, promover, desativar, gerar senha
│   │   └── RegistroAtividades.tsx  aba Logs: quem fez o quê, com filtros e CSV
│   ├── lib/              Supabase, regra Lead × Cliente, cores, agenda,
│   │   │                 período, telefones, conversas e números do WhatsApp
│   │   ├── permissoes.ts  a função de quem está logado (só esconde; quem recusa é o banco)
│   │   ├── usuarios.ts    a página Usuários, pela Edge Function
│   │   └── registro.ts    leitura e texto do registro de atividades
│   ├── types/            tipos espelhando o schema do banco
│   └── index.css         fonte, Tailwind e animações
├── supabase/                     O SERVIDOR
│   ├── migrations/       o SQL que cria o banco inteiro (rode em ordem)
│   └── functions/
│       ├── whatsapp/     a Atendente de IA: recebe a mensagem e responde —
│       │                 e as rotas de sistema da tela (números, chaves, usuários)
│       └── _shared/      as peças dela: modelos de IA, as duas pontes
│           │             de WhatsApp e os números da empresa, o prompt montado
│           │             e a conversão de fuso
│           └── usuarios.ts  criar login, gerar senha e bloquear, no Auth
├── agente-ia/                    O CONTEÚDO DA ATENDENTE
│   ├── prompt.md         o prompt dela — quem ela é e como se comporta
│   ├── descritor-de-fotos.md  o que o modelo de visão escreve sobre uma foto
│   ├── GUIA-DO-PROMPT.md como escrever o prompt de outra empresa
│   └── README.md         tudo sobre ela: decisões, ferramentas, custos
├── kits/
│   └── clinica-odontologica/  serviços, prompt e descritor prontos para clínica
├── public/               favicon
├── INSTALACAO.md         do zero até a Letícia atendendo
├── ADAPTAR-CLINICAS.md   adaptar a uma clínica (com o kit odontológico)
├── ADAPTAR-OUTROS-NICHOS.md  adaptar a qualquer outro ramo
├── DATABASE.md           documentação completa do banco
├── CLAUDE.md             convenções e orientações de desenvolvimento
├── AGENTS.md             aponta para o CLAUDE.md (é o que o Codex e o Cursor leem)
└── .env                  suas credenciais (NÃO versionado)
```

Toda a estilização é feita com objetos `style` inline. O Tailwind está instalado
mas nenhuma classe utilitária é usada — mantenha o padrão para não deixar a base
inconsistente.

---

## Problemas comuns

<details>
<summary><strong>A tela fica em branco ao abrir</strong></summary>

Falta o arquivo `.env` ou ele tem valores errados. Confira se as duas variáveis
começam com `VITE_` — sem esse prefixo o Vite não as expõe ao navegador. Depois
de criar ou editar o `.env`, **reinicie o `npm run dev`**.
</details>

<details>
<summary><strong>"E-mail ou senha incorretos", mas a senha está certa</strong></summary>

O usuário provavelmente foi criado pelo painel sem o `Auto Confirm User` — quem
nasce pelo `npm run instalar:usuario` já vem confirmado. No painel, em
**Authentication → Users**, verifique se a coluna de confirmação está preenchida.
</details>

<details>
<summary><strong>Login funciona, mas a tela de Configurações quebra</strong></summary>

O perfil na tabela `usuarios` não foi criado. Confirme que o trigger
`on_auth_user_created` existe — ele faz parte da migração:

```sql
select tgname from pg_trigger where tgname = 'on_auth_user_created';
```
</details>

<details>
<summary><strong>As telas abrem vazias, mesmo com dados no banco</strong></summary>

Provável falha nas políticas de RLS. Confira quantas existem — o número
esperado está na [seção 10 do `DATABASE.md`](DATABASE.md):

```sql
select schemaname, count(*) from pg_policies
where schemaname in ('public', 'storage') group by schemaname;
```
</details>

<details>
<summary><strong>O Kanban não atualiza sozinho</strong></summary>

A tabela não está publicada no Realtime. São **três**, e cada uma sustenta uma
tela diferente:

```sql
select tablename from pg_publication_tables
where pubname = 'supabase_realtime';
-- esperado: consultas, crm_clinica_dados, mensagens_whatsapp
```

Faltando alguma, rode só a que faltou:

```sql
alter publication supabase_realtime add table public.crm_clinica_dados;
alter publication supabase_realtime add table public.consultas;
alter publication supabase_realtime add table public.mensagens_whatsapp;
```

> ⚠️ **É sempre a TABELA, nunca a view.** `crm_clinica` é view, e assinar view
> não dá erro — apenas nunca dispara. Detalhes na seção 8.6 do
> [`DATABASE.md`](DATABASE.md).
</details>

<details>
<summary><strong>Uma automação de fora não grava nada, mas também não dá erro</strong></summary>

Ela está usando a chave `anon` sem sessão. O RLS libera apenas `authenticated`,
então a escrita é descartada em silêncio: `200 OK`, zero linhas.

> **Isto não vale para a Atendente de IA.** A Edge Function deste repositório
> recebe a `service_role key` do próprio Supabase, sem configuração. O sistema
> não tem porta para automação de fora — integrar uma é decisão nova de
> desenho (ver "A agenda não tem porta de fora", no [`CLAUDE.md`](CLAUDE.md)).
</details>

<details>
<summary><strong>"Esse horário acabou de ser ocupado" ao tentar agendar</strong></summary>

Não é erro do sistema: o banco recusou dois agendamentos se sobrepondo na agenda
do mesmo profissional. Costuma acontecer quando o Agente de IA marcou naquele
horário com o modal já aberto na tela.

Escolha outro horário, outra agenda, ou cancele o agendamento que está ocupando o
espaço — cancelamento libera o horário na hora. Repetir a mesma tentativa dá
sempre o mesmo resultado.
</details>

<details>
<summary><strong>"Esse número já é de outra pessoa" ao cadastrar</strong></summary>

É a proteção contra contato duplicado funcionando. O aviso mostra de quem é o
número e oferece abrir a ficha (ou, no agendamento, marcar direto para essa
pessoa) — normalmente é o que você quer, porque a pessoa já estava no sistema.

Se as duas pessoas realmente existem e uma delas está com o telefone errado,
corrija o número na ficha dela antes.
</details>

<details>
<summary><strong>O campo não aceita o telefone que eu digitei</strong></summary>

A quantidade de dígitos precisa bater com a do país escolhido no seletor. O
próprio campo mostra quantos faltam enquanto você digita.

Atenção ao país: Brasil tem 11 dígitos no celular (com o 9) e 10 no fixo, e
celular argentino no WhatsApp leva um 9 antes do código de área. Estados Unidos
e Canadá dividem o código +1 — tanto faz qual dos dois você escolher.
</details>

<details>
<summary><strong>Não consigo excluir um profissional</strong></summary>

Ele tem agendamentos registrados, e o banco protege o histórico. Use o botão de
**desativar**: ele sai da agenda e dos seletores de agendamento, mas os
agendamentos antigos continuam íntegros.
</details>

<details>
<summary><strong>A Agenda não mostra o que o Agente de IA marcou</strong></summary>

A tabela não está publicada no Realtime, e a tela só atualiza ao recarregar:

```sql
select tablename from pg_publication_tables
where pubname = 'supabase_realtime';
-- esperado: consultas, crm_clinica_dados, mensagens_whatsapp
```

Se `consultas` estiver lá e o agendamento mesmo assim não aparecer, veja o log da
função `whatsapp` no painel do Supabase: marcar passa por `agenda_marcar`, e
uma recusa dela (horário ocupado, serviço fora do catálogo) volta como
resposta ao cliente, não como erro.
</details>

---

## Documentação completa

| Arquivo | Conteúdo |
|---|---|
| [`INSTALACAO.md`](INSTALACAO.md) | **O passo a passo da instalação**, do zero até a Letícia atendendo — separando o que você faz do que a IA da IDE faz |
| [`ADAPTAR-CLINICAS.md`](ADAPTAR-CLINICAS.md) | **Adaptar a uma clínica**: o kit odontológico pronto, e o caminho para outras especialidades |
| [`ADAPTAR-OUTROS-NICHOS.md`](ADAPTAR-OUTROS-NICHOS.md) | **Adaptar a qualquer outro ramo**: as perguntas que a IA faz, e o kit do seu ramo que sai delas |
| [`DATABASE.md`](DATABASE.md) | Referência completa do banco: todas as colunas, RLS, Storage, Realtime, armadilhas e consultas de verificação |
| [`CLAUDE.md`](CLAUDE.md) | Convenções de código, design system, rotas e débito técnico conhecido |
| [`agente-ia/README.md`](agente-ia/README.md) | **A Atendente de IA por inteiro**: como funciona, as nove ferramentas, a memória, os custos e o que cada teste real quebrou |
| [`agente-ia/GUIA-DO-PROMPT.md`](agente-ia/GUIA-DO-PROMPT.md) | **Levando o sistema para outra empresa**: o que no prompt é conteúdo seu e o que é contrato com o código |
| [`supabase/migrations/`](supabase/migrations/) | O SQL que recria o banco do zero |

---

## Licença

**Projeto privado.** O repositório não é público: o acesso é concedido pelo
autor, conta a conta, a quem pedir.

Quem recebe acesso pode instalar o sistema, rodá-lo para a sua empresa ou a de
um cliente, e modificá-lo à vontade — inclusive acrescentar funcionalidades. O
que não está autorizado é redistribuir o código para terceiros: quem quiser
usar, pede o próprio acesso.

> Não há licença aberta formal (MIT, Apache) declarada aqui. Se um dia isso
> mudar, é este bloco que muda.
