# Instalação — do zero até a Letícia atendendo

Este é o **caminho completo**. O [`README.md`](README.md) conta o que o sistema
faz; este arquivo conta como colocá-lo no ar.

> ### 📌 Só existe um passo a passo, e é este
>
> A instalação já esteve espalhada em três documentos, e eles discordavam entre
> si. Agora **este arquivo manda**: se algum outro texto do repositório
> descrever a instalação de outro jeito, o certo é o que está aqui.

> ### 👉 Como começar
>
> Abra o projeto na sua IDE com IA (Claude Code, Codex, Cursor) e diga:
>
> *"Quero instalar este sistema."*
>
> A IA lê o [`CLAUDE.md`](CLAUDE.md), vê que é uma instalação nova e conduz
> daqui, uma parte de cada vez. Este arquivo é o roteiro que ela segue — e o
> que você lê para saber o que vem pela frente.

---

## Como este guia é organizado

Instalar não é uma coisa só — são duas, e elas se alternam. Umas só você pode
fazer, porque passam pela sua conta ou pelo seu celular; o resto a **IA da sua
IDE** faz sozinha.

Cada parte abaixo diz de quem é a vez:

| | Parte | O que acontece | Tempo |
|:-:|---|---|---|
| 👤 | **1. As contas** | Você cria as contas e copia 4 valores — a chave de IA e a ponte de WhatsApp ficam guardadas para a tela | ~20 min |
| 👤🤖 | **2. Os arquivos** | A IA abre 2 arquivos, você cola os 4 valores, ela confere — e você diz o seu **e-mail de administrador** | ~5 min |
| 🤖 | **3. A IDE trabalha** | O banco, as funções, o seu acesso e, por último, o link do sistema | ~10 min |
| 👤 | **4. Entrar e conectar** | Pela tela: trocar a senha, conectar o WhatsApp e criar a equipe | ~10 min |
| 👤 | **5. A cara da sua empresa** | Dentro do sistema: a empresa, os horários, os serviços | ~30 min |
| 👤 | **6. Conferir e encerrar** | O teste final, e revogar o que sobrou | ~10 min |

**O que é opcional:** o WhatsApp (4.2 e 4.3) e a Vercel (4.4). Sem o WhatsApp,
o sistema de gestão — agenda, CRM, clientes, faturamento — funciona inteiro,
e a Letícia fica para depois. Sem a Vercel, ele roda na sua máquina.

> 🔒 **Você não cola chave nenhuma no chat.** Elas vão para arquivos na sua
> máquina, e a IA confere se estão certas sem precisar ver o valor (parte 2).
> Chave colada na conversa fica gravada no histórico — e uma delas, o token do
> Supabase, abre a sua conta inteira.

> ⚠️ **A parte 5 não é opcional, e é a que mais se esquece.** O banco nasce
> **sem nenhum serviço cadastrado e sem o nome da empresa** — e é dessa lista
> que a Letícia tira o que oferece. Instalar sem fazer a parte 5 deixa o
> sistema **funcionando e sem nada para oferecer**: ela não consegue marcar
> coisa nenhuma.

---

## Parte 0 — Antes de começar

### O que precisa estar na máquina

- **Node.js 20.19+ ou 22.12+** — confira com `node -v`. É a exigência do Vite 8;
  um Node 20.0–20.18, ou qualquer 21, falha no `npm install`
- **Git**
- Uma **IDE com IA** — Claude Code, Codex, Cursor. É ela quem monta o banco

### O repositório é privado

`git clone` sozinho **não funciona**: o GitHub pede credencial e falha.

1. **Peça acesso ao autor**, informando o seu usuário do GitHub
2. **Autentique o clone.** Gere um **Personal Access Token do GitHub** com
   permissão de leitura e entregue à sua IA — `git clone` interativo abre um
   diálogo que ela não consegue responder. Fazendo à mão, `gh auth login` ou
   uma chave SSH resolvem igual

```bash
git clone https://github.com/afonsopereiralopes/agente-crm-generico.git
cd agente-crm-generico
npm install
```

> ⚠️ **Esse token do GitHub é descartável.** Terminado o clone, revogue em
> **github.com → Settings → Developer settings → Tokens**. É o primeiro de
> dois tokens que morrem no fim desta instalação.

---

## Parte 1 — 👤 As contas

Nesta parte você não roda nenhum comando. Só cria contas e **copia quatro
valores** (1️⃣ a 4️⃣), que vão para os dois arquivos da parte 2.

A chave de IA (1.3) e os dados da ponte de WhatsApp (1.4) **não vão em
arquivo**: você guarda e cola na tela do sistema, na parte 4.

> **Dá para colar direto nos arquivos.** Peça à IA para criá-los antes (é o
> primeiro passo da parte 2) e cole cada valor assim que copiar. Juntar tudo
> num bloco de notas cria mais uma cópia das chaves, esquecida no computador.

### 1.1. Supabase — o banco e o servidor

Crie uma conta em [supabase.com](https://supabase.com) e depois
**New Project**.

- Escolha a região mais perto dos seus usuários — no Brasil,
  `South America (São Paulo)`
- **Guarde a senha do banco num gerenciador de senhas.** Ela aparece uma vez só
- Espere alguns minutos até o projeto ficar pronto

Depois, em **Settings → API Keys**, copie:

| # | Valor | Onde está | Parece com |
|:-:|---|---|---|
| 1️⃣ | **Project URL** | campo "Project URL" | `https://abcdefgh….supabase.co` |
| 2️⃣ | **A chave pública** | a `anon` / `public` — nos projetos novos, a **publishable** | `eyJhbGciOi…` (bem longa) ou `sb_publishable_…` |
| 3️⃣ | **Project ref** | as 20 letras dentro da Project URL | `abcdefghijklmnopqrst` |

> ⚠️ **Na mesma tela existe a chave secreta — `service_role`, ou `sb_secret_…`
> nos projetos novos. Não copie.** Ela ignora toda a segurança do banco, e o
> lugar dela não é nenhum arquivo deste projeto — o Supabase entrega ela
> sozinho para as funções que precisam. Se ela for parar no `.env` por engano,
> a conferência da parte 2 acusa.

### 1.2. O token da conta do Supabase

Este é diferente dos outros: é da **sua conta**, não do projeto — dá acesso a
todos os seus projetos, inclusive os que não têm nada a ver com este sistema.

Em [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens)
→ **Generate new token**.

| # | Valor | Parece com |
|:-:|---|---|
| 4️⃣ | **Personal Access Token** | `sbp_…` |

- **Dê um nome que você reconheça depois**: `instalacao-nucleo`. É por
  esse nome que você vai achá-lo para revogar, mesmo que já tenha apagado o
  arquivo
- Copie o valor agora — ele aparece uma vez só

> **Por que isto existe:** o comando `supabase login` abre o navegador e espera
> alguém colar um código. A IA da IDE não consegue fazer esse passo. Com o
> token num arquivo, ela aplica as migrações, publica as funções e cria o seu
> acesso sozinha — **é a única razão.** Na parte 6 ele é revogado.

### 1.3. A chave da OpenAI — e o teto de gasto

| # | Valor | Onde | Parece com |
|:-:|---|---|---|
| 5️⃣ | **A chave da OpenAI** | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | `sk-…` |

Crie a conta, ponha crédito e crie a chave. **Ela não vai em arquivo nenhum:**
você cola ela na tela, na parte 4.5, e o sistema guarda cifrada no Supabase.
Por enquanto, só guarde num lugar seguro.

> ⚠️ **Ela é obrigatória mesmo se você escolher um modelo Claude na tela.** É a
> OpenAI que transcreve os áudios e descreve as fotos — e o cliente brasileiro
> manda áudio na primeira mensagem. Sem ela, a Letícia trava logo no começo.

> 🛑 **Ponha um teto de gasto mensal — não é opcional.** Em
> [Organization → Limits](https://platform.openai.com/settings/organization/limits),
> defina o valor do mês e ligue o **hard limit**: passou dele, a OpenAI para de
> atender em vez de continuar cobrando. É o que limita o prejuízo se a chave um
> dia vazar.

Duas chaves **opcionais**, que só aumentam a lista de modelos no seletor —
sem elas, os modelos delas aparecem desligados, com o motivo escrito, e os GPT
da OpenAI continuam disponíveis:

- **Anthropic** ([platform.claude.com](https://platform.claude.com/settings/keys)
  → API Keys): libera os modelos Claude. Ponha teto de gasto nela também
  ([Limits](https://platform.claude.com/settings/limits)).
- **OpenRouter** ([openrouter.ai/keys](https://openrouter.ai/keys)): uma chave
  só que dá acesso a modelos de várias empresas — GPT, Claude, DeepSeek, Qwen,
  Gemini, Mistral, Grok. Funciona com crédito pago antes: o que você colocou é
  o máximo que ela gasta.

Todas se colam no mesmo lugar, na tela (parte 4.5).

### 1.4. Uma ponte de WhatsApp

O WhatsApp não deixa um sistema conversar com ele diretamente. Precisa de um
intermediário, e o sistema aceita dois:

| | **Evolution API v2** | **uazapi v2** |
|---|---|---|
| Como é | Você instala num servidor seu | Serviço pronto, você só assina |
| Custo | ~R$ 40/mês do servidor | mensalidade do serviço |
| Dá mais trabalho? | Sim — é você quem sobe | Não |
| Tem teste grátis? | — | Sim: `https://free.uazapi.dev` |

**Cada número da empresa pode usar uma**, e dá para misturar: a recepção na
uazapi, o comercial na Evolution. Para começar, um número basta.

Crie a instância do número no painel da ponte e **deixe os dados à mão** — eles
**não vão em arquivo nenhum**: você cola na tela do sistema, na parte 4.

| Ponte | O que copiar do painel dela |
|---|---|
| **Evolution** | O endereço do servidor, a chave da API e o nome da instância |
| **uazapi** | O endereço do servidor (*Server URL*) e o token **da instância** |

> ⚠️ **Na uazapi, não é o token admin.** Ela também dá um token da conta, que
> cria e apaga instâncias. Este sistema **nunca cria instância** — ele conecta a
> que já existe, e o token da instância basta.

> **O número: um chip só para isso, nunca o principal da empresa.** As duas
> pontes são WhatsApp não oficial, e o WhatsApp pode bloquear o número. Ele é
> conectado pela tela, na parte 4.

### 1.5. O segredo do webhook — a IA gera

Não é de site nenhum, e **você não precisa fazer nada**: na parte 2, a IA gera
um segredo aleatório de 48 caracteres e guarda no terceiro arquivo,
`agente-ia/.env.agente.local`, sem mostrar o valor.

> **Para que serve:** a função que recebe as mensagens fica num endereço
> público, e quem chama é a ponte de WhatsApp — que não tem login no Supabase.
> Então a tranca é este segredo, conferido dentro da própria função. Sem ele,
> qualquer pessoa que descubra o endereço faz a Letícia responder por sua conta,
> gastando a sua chave da OpenAI.

---

## Parte 2 — 👤🤖 Os arquivos

**A IA cria três arquivos, mas só dois abrem para você:** o `.env` e o
`.supabase-token.local`. Você cola cada valor depois do `=` e salva. O
terceiro, `agente-ia/.env.agente.local`, ela preenche sozinha. Nenhum comando
da sua parte, e nenhuma chave no chat.

O que ela roda para criar, a partir dos moldes:

```bash
cp .env.example                   .env
cp .supabase-token.example        .supabase-token.local
npm run instalar:segredo          # cria o terceiro e gera o segredo do webhook
```

> **Por que eles não vêm prontos no clone:** os três estão no `.gitignore`, e é
> isso que impede a sua chave de subir junto num `push`. O que é versionado é
> o **molde** de cada um — e cada molde tem, dentro dele, o comentário
> explicando de onde vem cada valor.

### `.env` — a tela

```env
VITE_SUPABASE_URL=          ← 1️⃣ Project URL
VITE_SUPABASE_ANON_KEY=     ← 2️⃣ a chave pública
```

> ⚠️ **Nunca ponha outra chave aqui.** Este arquivo vira JavaScript entregue ao
> navegador: o que estiver nele é visível para qualquer visitante do site. A
> chave pública pode, porque é pública por natureza e o banco a limita. As
> chaves de IA **não** — elas vão pela tela, na parte 4.5.

### `.supabase-token.local` — a instalação

```env
SUPABASE_ACCESS_TOKEN=      ← 4️⃣ o sbp_…
SUPABASE_PROJECT_REF=       ← 3️⃣ as 20 letras
```

⛔ **Este arquivo nasce para morrer.** Ele existe só durante a instalação, e é
apagado na parte 6.

### `agente-ia/.env.agente.local` — a Letícia (a IA preenche)

**Você não abre este.** O `npm run instalar:segredo` cria o arquivo e preenche
a única linha que importa:

```env
WEBHOOK_SEGREDO=            ← 48 caracteres aleatórios, gerados pela IA
```

O valor não aparece em lugar nenhum — nem no chat, nem no terminal. Se o
arquivo já tiver um segredo, o comando **não troca**: a ponte de WhatsApp que
já foi apontada continuaria mandando o antigo, e a Letícia pararia de
responder.

> **As chaves de IA não entram aqui.** A da OpenAI (e a da Anthropic, se
> houver) se cadastra na tela, na aba **Chaves de IA** (parte 4.5), e vai
> cifrada para o Vault do Supabase.

> **A ponte de WhatsApp não entra aqui.** Até a v1 entrava; agora cada número
> se cadastra pela tela, na parte 4, e o token dele vai para uma tabela que o
> navegador não lê.

> **Este arquivo fica parado, e é de propósito.** Na parte 3 o segredo **sobe**
> para os secrets do Supabase, e é de lá que a função lê. O arquivo continua
> aqui porque os secrets do Supabase **não podem ser lidos de volta** — ele
> vira o seu único registro do que foi configurado. Guarde.

### A conferência

Com os três salvos, a IA roda:

```bash
npm run instalar:conferir
```

Ele confere cada linha — o formato, e se o dono de cada chave aceita ela: o
Supabase. **Nenhum valor aparece**, só se
ele está certo:

```
  .env
    ✔ VITE_SUPABASE_URL       o projeto abcdefghijklmnopqrst
    ✔ VITE_SUPABASE_ANON_KEY  a chave pública, e o Supabase aceitou

  agente-ia/.env.agente.local
    ✖ WEBHOOK_SEGREDO         vazio: o sistema recusaria toda mensagem. Rode npm run instalar:segredo, que gera um
```

| Sinal | Quer dizer |
|:-:|---|
| ✔ | Certo |
| ✖ | Precisa arrumar antes da parte 3 |
| ! | Aviso: não impede, mas leia |
| · | Informação |

> **O erro mais caro que ele pega é a chave secreta no `.env`.** Aquele
> arquivo vira JavaScript no navegador de qualquer visitante do site. A
> conferência chama isso de **PERIGO**, e não deixa passar.

### 👤 O seu e-mail de administrador

Com a conferência sem nenhum ✖, a IA te pergunta duas coisas antes de
começar a parte 3:

- **O seu e-mail.** Ele vai ser o login do **administrador** do sistema — a
  conta que entra em tudo, inclusive na página Administração, e que cria o
  acesso do resto da equipe. Use um e-mail **seu, de verdade**, que você vai
  lembrar: é com ele que você entra daqui para frente.
- **O seu nome**, do jeito que vai aparecer no sistema — no rodapé da barra
  lateral e nos Logs.

> **O sistema não manda e-mail nenhum** — nem confirmação, nem convite. Você
> não precisa abrir a caixa de entrada; o acesso nasce pronto. Mas, pelo mesmo
> motivo, não existe "esqueci a senha" por e-mail: guarde a senha que você
> criar na parte 4.1.

> **Por que agora, e não no fim:** com o e-mail em mãos, a IA faz a parte 3
> inteira de uma vez e termina entregando o seu acesso **junto** com o link.
> Link sem acesso é uma tela de login que não abre.

> **E-mail não é chave.** Este pode ir no chat, sem problema.

**Siga para a parte 3 só quando não houver nenhum ✖ e a IA já tiver o seu
e-mail e o seu nome.**

---

## Parte 3 — 🤖 A vez da IDE

Se a IA já está conduzindo, ela segue daqui sozinha até o fim — o seu e-mail
e o seu nome ela já perguntou no fim da parte 2. Se você abriu uma conversa
nova com ela, **cole esta frase**, trocando `<seu e-mail>` e `<seu nome>`
pelos seus:

```
Instale este sistema seguindo o INSTALACAO.md.

Os três arquivos de chave já estão preenchidos, e o
`npm run instalar:conferir` não acusa nenhum ✖. Faça a parte 3:

1. Leia o CLAUDE.md e o DATABASE.md antes de tocar no banco.
2. Aplique TODAS as migrações de supabase/migrations/, na ordem
   numérica, usando o SUPABASE_ACCESS_TOKEN e o SUPABASE_PROJECT_REF
   que estão em .supabase-token.local.
3. Confira o resultado com as consultas da seção 10 do DATABASE.md
   e me mostre os números.
4. Rode `npm run agente:secrets` para subir o segredo do webhook.
5. Publique a Edge Function: `npm run agente:deploy`.
6. Ligue o follow-up automático: `npm run followup:ligar`.
7. Rode `npm run build` para confirmar que a tela compila.
8. Crie o meu acesso de administrador:
   `npm run instalar:usuario -- <seu e-mail> --nome "<seu nome>"`
9. Só depois que o passo 8 der certo: deixe o sistema rodando com
   `npm run dev` e me passe, juntos, o e-mail, a senha provisória e o link.

No fim, me diga o que deu certo e o que ainda falta eu fazer.
```

### O que ela vai fazer, para você conferir

| Passo | O que é | Como saber que deu certo |
|---|---|---|
| **As 39 migrações** | Criam tabelas, índices, regras de segurança, as funções da agenda, as duas funções de usuário (administrador e atendente) e o registro de atividades. O catálogo de serviços nasce **vazio** | 16 tabelas + 5 views, 32 índices, 44 políticas, 60 funções, 24 triggers — e as duas consultas de segurança da seção 10 voltam **vazias** (se voltar alguma linha, a chave pública do navegador alcança dado da empresa) |
| **Os secrets** | Sobem o segredo do webhook para o servidor | `npm run agente:secrets` termina sem erro |
| **A função** | `whatsapp` (a Letícia) | Publicada no painel do Supabase |
| **O follow-up** | Agenda o relógio que, a cada minuto, procura quem parou de responder | `npm run followup:ligar` termina com "O follow-up está no ar" |
| **O seu acesso** | Liga a regra de senha forte, desliga o cadastro público e cria o seu usuário — o **administrador** —, já confirmado, com uma **senha provisória** | Ela te mostra o e-mail e a senha provisória |
| **O sistema na sua máquina** | `npm run dev` — **só depois** do seu acesso | Ela te passa o link, **`http://localhost:5173`**, junto com o e-mail e a senha provisória |

> **A senha provisória fica escrita na conversa com a IA** — por isso ela é
> provisória. Você troca no primeiro acesso (4.1), e a nova fica só com você.

> **O follow-up já sai ligado da instalação.** Quando alguém para de responder,
> a Letícia volta a falar **duas vezes**: aos 20 minutos e às 24 horas de
> silêncio, sempre **das 9h às 19h** (no fuso da empresa). Se os 20 minutos
> caírem fora desse horário, essa primeira mensagem é pulada.
>
> Ela **não** procura quem já tem horário marcado, quem já é cliente, quem está
> com a conversa assumida pela equipe, nem quem pediu para não receber mais
> mensagem ou se irritou com o contato.
>
> **Ligado não quer dizer falando com clientes.** A Letícia nasce desligada e em
> modo teste, e o follow-up obedece às mesmas travas: só escreve para alguém
> depois que você liga a atendente. Para desligar só o follow-up, é
> `npm run followup:desligar` (seção 8.6 do [`agente-ia/README.md`](agente-ia/README.md)).

> **Por que a regra de senha:** um projeto novo do Supabase aceita senha de
> **seis** caracteres, sem exigência nenhuma, por mais que a tela de
> Configurações mostre uma lista de requisitos. O `instalar:usuario` liga a
> mesma regra que a tela explica — 16 caracteres, com minúscula, maiúscula,
> número e símbolo — antes de criar o usuário. Sem ela, a pessoa preencheria
> todos os itens verdes e o servidor aceitaria qualquer coisa.
>
> **No mesmo pedido, ele desliga o cadastro público**, que num projeto novo
> vem ligado. A chave pública está no navegador de qualquer visitante: com o
> cadastro aberto, qualquer pessoa criaria uma conta e entraria no sistema.
> Desligado, usuário só nasce pelas mãos do administrador, na página
> Usuários (4.6).

> **O link só funciona enquanto o sistema estiver rodando.** Fechou a IDE ou o
> terminal, ele sai do ar — peça à IA para rodar `npm run dev` de novo. Para
> ficar no ar sempre, e com um endereço de internet, é a Vercel (4.4).

> ⚠️ **A função vai com `--no-verify-jwt`, e isso não é descuido.** Quem
> chama a `whatsapp` é a ponte de WhatsApp, que não tem login do Supabase. A
> autenticação é própria (o segredo do webhook), conferida dentro do código.
> Publicar no padrão derruba a função com um erro `401` que **nem chega** no
> nosso código, e o sintoma não aponta para a causa.

> **Se a IA travar nas migrações**, dá para fazer à mão: no painel do Supabase,
> **SQL Editor → New query**, e cole o conteúdo de cada arquivo de
> `supabase/migrations/` na ordem, do `0001` até o último, clicando em **Run**
> a cada um. A ordem importa — cada um depende do anterior.

> **Se o `instalar:usuario` falhar**, dá para fazer pelo painel do Supabase:
>
> - **O usuário:** Authentication → Users → Add user. ⚠️ **Marque
>   `Auto Confirm User`** — sem isso o Supabase exige confirmação por e-mail, e
>   o login responde "e-mail ou senha incorretos", que manda procurar o
>   problema no lugar errado. O perfil na tabela `usuarios` nasce sozinho, por
>   um gatilho do banco: não crie essa linha à mão. O primeiro usuário de um
>   banco novo nasce **administrador**.
> - **A regra de senha:** Authentication → Sign In / Providers → Password.
>   Minimum password length `16`; Password Requirements "Lowercase, uppercase
>   letters, digits and symbols". E, se o seu plano permitir, **Prevent use of
>   leaked passwords** — é o único item que barra `Senha@2026`, que atende a
>   todos os requisitos e está em qualquer lista de senhas vazadas.
> - **O cadastro público:** na mesma tela, desligue **Allow new users to sign
>   up**. Não é opcional: ligado, qualquer um com a chave pública cria conta.

---

## Parte 4 — 👤 Entrar e conectar o WhatsApp

Agora é **pela tela**, no link que a IA te passou — sem comando nenhum. O
único painel de outra empresa é o da Vercel (4.4), e ele é opcional.

### 4.1. Entre, e troque a senha

Entre com o e-mail e a **senha provisória** da parte 3, e troque em
**Configurações → Perfil → Alterar Senha**. A lista ao lado do campo diz o que
a senha nova precisa ter.

**Você é o administrador.** O primeiro usuário do sistema nasce com acesso a
tudo — inclusive à página **Administração** (menu do seu nome, no rodapé da
barra lateral), com as abas Atendente de IA, WhatsApp, Gastos de IA, Usuários e
Logs.

> **Mais gente na equipe?** Cada pessoa tem o seu login, e quem cria é você,
> pela tela — ver 4.6. Não precisa de terminal nem do token da instalação.

### 4.2. Cadastre e conecte o número do WhatsApp

**Só se for usar a Letícia.** No rodapé da barra lateral, clique no seu nome → **WhatsApp** →
**Adicionar número**:

1. **Escolha a ponte** — Evolution ou uazapi, a que você preparou em 1.4.
2. **Preencha:** um nome para o número (*Recepção*, *Comercial*…) e os dados
   do painel da ponte. Quer conferir antes? O botão **Verificar** diz se o
   acesso funciona e com qual WhatsApp aquela instância está.
3. **Clique em Adicionar.** O sistema confere o acesso na ponte antes de
   gravar — dado errado vira frase no pop-up, dizendo o que corrigir.
4. **No cartão do número, clique em Conectar**, digite o número do chip e
   clique em **Gerar**. Sai um **código de 8 dígitos**.
5. **No celular:** WhatsApp → Aparelhos conectados → Conectar um aparelho →
   Conectar com número de telefone → digite o código. (Sem o número, a tela
   mostra um QR para escanear.)

Em alguns segundos o cartão fica verde: **Conectado**.

> **O token só vai, nunca volta.** Depois de gravado, a tela mostra só os
> quatro últimos caracteres — para conferir qual está cadastrado, sem servir
> para usar. Para trocar, edite o número e cole o novo.

> **Conectar não liga a Letícia.** Ela nasce desligada, e em modo teste com a
> lista vazia. Daqui em diante as mensagens aparecem em Conversas, e ninguém
> recebe resposta automática até você ligá-la, na parte 6.

> **Mais de um número?** Repita o *Adicionar número*. Cada conversa fica no
> número em que o cliente escreveu, e a resposta sai por ele. A caixa
> *"A Letícia responde neste número"*, no cartão, deixa um número só para a
> equipe.

### 4.3. Confira o "avisar aqui" — o passo que ninguém adivinha

Conectar resolve metade: o sistema fala com o WhatsApp. A outra metade é a
ponte **avisar o sistema** quando chega mensagem — e ela não descobre o
endereço sozinha.

**Na maioria das vezes, o Adicionar já fez isso**: instância nova, sem aviso
configurado, é apontada para cá na hora. Se o cartão mostrar um aviso âmbar —
*"Conectado, mas nada chega aqui"* —, **clique em Apontar para cá.** O aviso
some quando a ponte confirma o endereço novo.

> ⚠️ **É o passo mais fácil de esquecer, e o sintoma é o pior de todos:**
> WhatsApp pareado, o cartão **verde escrito "Conectado"**, e silêncio
> absoluto. Aconteceu de verdade na estreia da uazapi — e é por isso que o
> aviso existe.

- **Se o aviso diz "outro endereço"**, o botão pergunta antes de apontar:
  aquele endereço pode ser de outro sistema que ainda usa as mensagens desta
  instância (uma automação, um chatbot antigo), e ele para de receber. É por
  isso que o Adicionar não aponta sozinho nesse caso.
- **Sem aviso nenhum e cartão verde** é o normal: já está apontado.

> **O segredo do webhook não passa pela tela.** O botão pede ao servidor, e o
> servidor manda o segredo direto para a ponte — no cabeçalho, na Evolution;
> na URL, na uazapi, que não aceita cabeçalho próprio. O endereço leva também
> o `?n=` do número: é como o sistema sabe por qual número a mensagem chegou.
> Quem precisar fazer à mão encontra os dois pedidos na seção 10.5 do
> [`agente-ia/README.md`](agente-ia/README.md).

### 4.4. As variáveis na Vercel

**Só faça este quando for colocar o site no ar.** Para usar na própria máquina,
o `npm run dev` basta.

A Vercel detecta tudo sozinha (Vite → `npm run build` → `dist`). Uma coisa só
precisa ser feita à mão, em **Settings → Environment Variables**, para todos os
ambientes:

```
VITE_SUPABASE_URL=https://SEU_REF.supabase.co
VITE_SUPABASE_ANON_KEY=sua_anon_key
```

> ⚠️ **Sem elas o build NÃO falha.** O Vite embute `undefined`, o site sobe, e a
> tela fica em branco no primeiro acesso ao banco. Nada no terminal aponta para
> a causa.

> ⚠️ **Variável do Vite entra no bundle na hora do build.** Mudou uma variável?
> **Reimplante** — só salvar no painel não muda o site que já está no ar.

O `vercel.json` já está no repositório e não precisa de nada. Ele existe por um
motivo: sem o rewrite que ele traz, entrar direto em `/agenda` ou dar F5 dentro
da ficha de um contato devolve **404 da Vercel**. Navegar pelo menu continuaria
funcionando — então o defeito só apareceria quando alguém compartilhasse um
link, ou seja, na frente de outra pessoa.

### 4.5. Cadastre a chave da OpenAI

**Não depende da Vercel:** faça já, no sistema que estiver aberto.

1. Menu do seu nome → **Atendente de IA** → aba **Chaves de IA**.
2. No cartão da **OpenAI**, cole a chave (5️⃣) e clique em **Salvar chave**.
   O sistema confere com a OpenAI antes de guardar: chave errada vira uma frase
   no cartão, e não é salva.
3. Certo: o cartão fica verde, com os 4 últimos caracteres da chave. É só isso
   que aparece daqui para frente — a chave inteira não volta para a tela, nem
   para você. Para trocar, cole uma nova.
4. Tem a da Anthropic? Mesmo caminho, no cartão dela.

> **Já pôs o teto de gasto?** Os dois cartões têm o link **Pôr teto de gasto**.
> Se ainda não pôs, ponha agora (parte 1.3).

### 4.6. Crie os usuários da equipe

**Só se mais alguém for usar o sistema.** Menu do seu nome → **Usuários** →
**Adicionar usuário**:

1. Digite o **nome** e o **e-mail** da pessoa, e escolha a **função**:

   | Função | O que ela faz |
   |---|---|
   | **Administrador** | Tudo, como você |
   | **Atendente** | O dia a dia: Dashboard, CRM, Conversas, Agenda, Leads e Clientes. Vê Profissionais e Serviços sem mexer, e em Configurações só a aba Perfil. Não apaga nada e não vê a página Administração (Atendente de IA, WhatsApp, Gastos de IA, Usuários e Logs) |

2. O sistema cria o login e **mostra a senha uma vez só**. Copie e entregue à
   pessoa — ela troca no primeiro acesso, como você fez em 4.1.

> **Nenhum e-mail é enviado.** Nem convite, nem confirmação: o login nasce
> pronto, e a senha não fica guardada em lugar nenhum. Fechou o aviso sem
> copiar, ou a pessoa esqueceu a senha? **Gerar nova senha**, no cartão dela.

> **Quem sai da empresa é desativado, não apagado.** Desativar corta o acesso
> na hora, e o nome dela continua nas mensagens que mandou. Dá para reativar.
> Ninguém muda a própria função nem se desativa — é o que impede a empresa de
> ficar sem administrador.

---

## Parte 5 — 👤 A cara da sua empresa

Agora, dentro do sistema, você faz dele **o da sua empresa**. Quase tudo aqui
é pela tela: nenhum comando, nenhum SQL, nenhuma linha de código. A exceção é a
adaptação ao seu ramo (5.3), que a IA da sua IDE conduz com perguntas.

> ### ⚠️ Faça esta parte inteira ANTES de ligar a Letícia
>
> Ela não inventa nada — ela **lê** o que está aqui. O endereço que ela informa,
> o horário que ela anuncia, os serviços que ela oferece e o preço que ela
> fala saem todos destas telas.
>
> Com a parte 5 pela metade, ela atende sem o nome e sem o endereço da sua
> empresa, anunciando um horário de exemplo, e o cliente não tem como saber.

A ordem abaixo importa: cada passo aparece nos seguintes.

### 5.1. Configurações → Empresa

**menu lateral → Configurações → aba Empresa.**

| Campo | Vira o quê |
|---|---|
| **Nome da empresa** | O nome na barra lateral, e o que a Letícia diz |
| **Endereço**, **bairro**, **cidade/UF**, **CEP** | A resposta de *"onde vocês ficam?"* |
| **Link do Google Maps** | O que ela manda para quem pede como chegar |
| **Instagram** e **site** | Ela cita quando fazem sentido |

**Abaixo dos campos, o card "O que o Agente de IA lê" mostra a prévia do que a
Letícia vai falar.** Não é ilustração — é uma consulta de verdade ao que ela lê. Se a prévia estiver
estranha, o cliente vai ouvir estranho.

> **Campo vazio não vira frase.** Deixar o Instagram em branco faz a linha
> sumir, o que é o certo. Preenchido pela metade é que dá problema.

No fim dessa aba fica a **cor do sistema**: escolha uma das sete (clicar já
mostra o sistema na cor; **Salvar** grava para a equipe toda). A tela de login
abre na cor padrão na primeira vez em cada computador, e passa a abrir na cor
escolhida depois do primeiro acesso.

A **logo** fica na aba **Perfil**, e aparece na barra lateral.

### 5.2. Configurações → Empresa: fuso e horários

**Na mesma aba Empresa, logo abaixo do site: o fuso horário e a grade de
atendimento.**

O fuso vem no card **acima** da grade, e não é detalhe: ele decide em que hora
um agendamento cai. A conferência é uma só — **o campo tem que bater com o
relógio do computador da recepção.**

> ⚠️ **Se discordarem, a Letícia e a recepção discordam exatamente naquelas
> horas.** Com jornada das 8h às 18h, um deslocamento para trás joga a manhã
> inteira para fora do expediente, e ela responde *"não tenho horário"* para
> horário livre.

> ⚠️ **Esta grade é o que a empresa ANUNCIA, não o que a agenda oferece.** Quem
> manda na disponibilidade é a jornada de cada profissional (5.4). Anunciar até
> as 18:00 sem nenhum profissional depois das 17:00 faz a Letícia prometer
> horário que a própria agenda recusa em seguida.

### 5.3. Serviços — **o passo que muda tudo**

**menu lateral → Serviços.**

> ### 🔴 A lista começa vazia
>
> A instalação não traz serviço nenhum: cada negócio tem os seus. **A Letícia
> só oferece o que está nesta lista** — e desde a migração `0022` ela é um
> **vocabulário fechado**: é o único conjunto de nomes que o sistema consegue
> gravar e agendar.
>
> Um serviço que não está cadastrado aqui **não pode ser marcado por
> ninguém** — nem pela Letícia, nem pela API.
>
> ### 👉 Antes de cadastrar à mão: adapte ao seu ramo
>
> Peça à IA da sua IDE, conforme o seu negócio:
>
> | É… | Cole |
> |---|---|
> | **Clínica** — odontológica ou de outra especialidade | *"Leia o ADAPTAR-CLINICAS.md e adapte o sistema para a minha clínica. Me faça as perguntas uma de cada vez."* |
> | **Qualquer outro ramo** | *"Leia o ADAPTAR-OUTROS-NICHOS.md e adapte o sistema para o meu negócio. Me faça as perguntas uma de cada vez."* |
>
> Ela pergunta sobre o seu negócio, cadastra os serviços e ajusta a atendente
> às regras do seu ramo. Clínica odontológica tem **kit pronto**: 20
> tratamentos, a avaliação como porta de entrada e a Letícia de clínica, com as
> regras de saúde.
>
> **Faça antes da parte 6:** publicar a atendente precisa do token do
> Supabase, que a parte 6 revoga. Sem a adaptação, ela atende com o prompt
> genérico, que serve a qualquer ramo — e os serviços você cadastra aqui, à
> mão.

O que fazer, em ordem:

1. **Cadastre o que você oferece**, no botão **Novo Serviço** — ou, se a IA já
   cadastrou na adaptação, confira o que ela pôs. Usou o kit? Então **desligue
   o que a sua clínica não faz** — o liga/desliga fica no próprio card, e o
   serviço some da boca da Letícia na mensagem seguinte.
2. **Revise as descrições**, no botão Editar de cada card. A curta é o que ela
   fala no catálogo; a longa é o que ela responde a *"como funciona?"*.
3. **Confira os preços e as durações.** O preço só é falado quando o
   serviço **não** passa pela porta de entrada — a caixa está no mesmo modal.

> ⚠️ **Os textos longos do kit são rascunho.** Foram escritos para outra
> clínica e **precisam da revisão de um dentista** antes de irem para a boca de
> um paciente.

#### A porta de entrada é opcional

No topo da página, fora da grade de cards, fica a **porta de entrada**: o
atendimento que vem antes dos outros serviços — uma avaliação, um orçamento,
uma consulta inicial. Com ela, quem pede um serviço marcado com **"Passa pela
porta de entrada"** sai com a porta agendada, e o que queria fica anotado
junto.

| O seu negócio… | Faça |
|---|---|
| **começa sempre por um primeiro atendimento** | Cadastre esse serviço, escolha-o no bloco do topo e clique em **Usar como porta de entrada**. Depois, em Editar, ligue a caixa nos serviços que passam por ela |
| **agenda cada serviço direto** | Nada. Sem porta, a Letícia marca tudo direto |

#### Usou o kit de clínica? A avaliação vem sem custo

No kit, a porta de entrada é a Avaliação Odontológica, e **ela vem com o valor
`0` — zero faz a Letícia dizer ao seu paciente, na primeira conversa, que a
avaliação não tem custo.** Se na sua clínica ela é paga ou combinada caso a
caso, mude o valor: o [`ADAPTAR-CLINICAS.md`](ADAPTAR-CLINICAS.md) (A.1) diz o
que preencher em cada caso.

#### ⚠️ Desative, não exclua — depois que o sistema estiver em uso

Enquanto o banco está vazio (agora), **excluir é seguro**.

Depois que a Letícia atender alguém, não é mais: o nome do serviço fica
gravado na ficha de quem se interessou por ele, e o banco recusa salvar uma
ficha que aponte para um serviço que saiu do catálogo. O sintoma é cruel —
*"algum serviço escolhido não está mais no catálogo"* **sem nenhuma caixa
marcada na tela para desmarcar**, e a ficha para de aceitar até correção de
nome e de WhatsApp.

> **Se acontecer, dá para sair sem SQL:** recrie o serviço com o **mesmo
> nome**, abra a ficha, desmarque, salve — e só então apague.

**Desativar não tem esse problema**, e é reversível com um clique. É para isso
que o botão existe.

### 5.4. Profissionais

**menu lateral → Profissionais.** Cadastre os profissionais de verdade.

- **Não existe tela de "criar agenda".** Cadastrar o profissional já cria a
  agenda dele — e a cor escolhida aqui é a cor dos blocos no calendário.
- **A jornada de cada um é o que manda na disponibilidade.** É ela, e não a
  grade de 5.2, que decide o horário que a Letícia oferece.
- **"Serviços que faz" é opcional.** Deixe tudo desmarcado para quem faz
  todos os serviços. Marque só para quem é especialista — a Ana que só faz
  coloração, o João que só corta e faz barba —, e a Letícia passa a oferecer
  cada serviço só na agenda de quem o faz.

### 5.5. Configurações → Perfil

Seu nome e sua foto, que aparecem no rodapé da barra lateral.

---

## Parte 6 — 👤 Conferir e encerrar

### O teste de aceite

| # | Faça | Esperado |
|:-:|---|---|
| 1 | Entrar com o seu usuário, já com a senha trocada (4.1) | Cai no Dashboard |
| 2 | Abrir `/agenda` **digitando na barra de endereço** | Abre (é o teste do rewrite) |
| 3 | Dar F5 dentro da ficha de um contato | Continua na ficha |
| 4 | **menu → Atendente de IA** | Conexão "Conectado", e nenhum aviso âmbar embaixo |

> **Confira também o cadastro público.** No painel do Supabase, em
> **Authentication → Sign In / Providers**, a opção **Allow new users to sign
> up** tem que estar **desligada** — o `instalar:usuario` desliga, e isto só
> confirma. Ligada, qualquer pessoa com a chave pública cria uma conta e entra
> no sistema.

**E o teste da parte 5 — o que diz se o sistema é o da SUA empresa:**

| # | Faça | Esperado |
|:-:|---|---|
| 5 | **Configurações → Empresa**, olhe a prévia abaixo dos campos | As frases falam da sua empresa, não de outra |
| 6 | **Serviços** | Os seus serviços estão lá, e só eles estão ligados |
| 7 | Tem porta de entrada? Abra ela | O valor é o seu (`0` = ela dirá que não tem custo) |
| 8 | **Agenda** | A grade da semana bate com a jornada dos seus profissionais |

**Se você vai usar a Letícia**, faça também o teste de fogo:

1. Na página **Atendente de IA**, confira que o **modo teste** está ligado,
   cadastre o **seu** número e ligue a atendente no interruptor do fim da
   página
2. Mande uma mensagem para o WhatsApp da empresa, do seu celular
3. Ela responde em alguns segundos
4. Abra `/conversas` e leia a conversa do lado da equipe

> ⚠️ **Deixe o modo teste ligado até confiar nela.** Com ele ligado, ela
> responde **só** aos números cadastrados; qualquer outra pessoa que escrever
> fica sem resposta automática, e a equipe atende pela tela Conversas.
> Desligar o modo teste é o ato que a coloca na frente do público — não é um
> passo de instalação, é uma decisão da empresa.

### Encerrar: revogue o que sobrou

Dois tokens desta instalação não servem para mais nada. **Some com os dois:**

**1. O do Supabase — nesta ordem:**

```bash
# 1º  https://supabase.com/dashboard/account/tokens  →  Revoke
# 2º
rm .supabase-token.local
```

> **A ordem importa.** Apagar primeiro não revoga nada: o token continua vivo na
> sua conta, e você acabou de jogar fora a cópia que dizia qual era. (É por isso
> que o passo 1.2 mandou dar um nome reconhecível — é o que te salva se isso
> acontecer.)

**2. O do GitHub**, usado no clone: **github.com → Settings → Developer settings
→ Tokens → Revoke**.

Precisou publicar de novo depois? **Gere outro.** Leva quinze segundos, e é bem
mais barato que manter um token de acesso total vivo por seis meses dentro de um
arquivo esquecido.

> Ao gerar outro token do Supabase, refaça o `.supabase-token.local` com as
> **duas** linhas — o `SUPABASE_PROJECT_REF` não é credencial e não dá acesso a
> nada sozinho, mas o `npm run agente:deploy` precisa dele.

---

## Deu errado?

<details>
<summary><strong>A tela fica em branco ao abrir</strong></summary>

Falta o `.env` ou os valores estão errados — `npm run instalar:conferir` diz
qual dos dois. E **reinicie o `npm run dev`** depois de editar: ele lê o
arquivo só ao subir.
</details>

<details>
<summary><strong>"E-mail ou senha incorretos", mas a senha está certa</strong></summary>

O usuário foi criado pelo painel sem o `Auto Confirm User` (quem nasce pelo
`instalar:usuario` já vem confirmado). No painel, em **Authentication →
Users**, veja se a coluna de confirmação está preenchida.
</details>

<details>
<summary><strong>As telas abrem vazias, mesmo com dados no banco</strong></summary>

Alguma migração não rodou, e as regras de acesso não existem. Confira a
contagem com as consultas da [seção 10 do `DATABASE.md`](DATABASE.md) — é lá
que mora o número esperado.
</details>

<details>
<summary><strong>`npm run agente:deploy` responde 401 Unauthorized</strong></summary>

É o token, não o código. Confira se `.supabase-token.local` existe e se as duas
linhas estão preenchidas — `SUPABASE_ACCESS_TOKEN` e `SUPABASE_PROJECT_REF`.
Se o token já foi revogado (parte 6), gere outro.
</details>

<details>
<summary><strong>O WhatsApp diz "Conectado", mas a Letícia não responde ninguém</strong></summary>

**Quase sempre é o webhook (passo 4.3).** Atender depende de três coisas ao
mesmo tempo, e a tela mostra as três:

1. O agente **ligado** — Atendente de IA
2. O WhatsApp **conectado** — o cartão do número, na página WhatsApp
3. O webhook **apontado para a nossa função** — sem o aviso âmbar no cartão.
   Com o aviso, é o botão **Apontar para cá**

E, com mais de um número, confira a caixa *"A Letícia responde neste número"*
no cartão daquele número: desmarcada, ele é só da equipe.

Se as três estiverem certas, o suspeito seguinte é o **modo teste**: com ele
ligado, ela só responde os números cadastrados.

E confira o `WEBHOOK_SEGREDO`. **Vazio**, a função recusa **todo** webhook com
401, e o sintoma é exatamente este — o `instalar:conferir` acusa, e o botão
Apontar para cá também. **Trocado depois de apontar**, a ponte continua
mandando o antigo, e a tela não tem como perceber: ela compara o endereço, e
o segredo não sai do servidor. Peça à IA para apontar de novo com os pedidos
da seção 10.5 do [`agente-ia/README.md`](agente-ia/README.md).
</details>

<details>
<summary><strong>Ela responde texto, mas some quando mando áudio ou foto</strong></summary>

Falta a chave da OpenAI (Atendente de IA → **Chaves de IA**), ou ela não tem saldo. É a OpenAI que transcreve o
áudio e descreve a foto — **mesmo com um modelo Claude escolhido na tela.**
</details>

<details>
<summary><strong>"Esse horário acabou de ser ocupado" ao agendar</strong></summary>

Não é erro: o banco recusou dois agendamentos se sobrepondo na mesma agenda.
Escolha outro horário ou outro profissional. Repetir a mesma tentativa dá
sempre o mesmo resultado.
</details>

---

## Depois de instalar

| Para | Leia |
|---|---|
| Entender o que cada tela faz | [`README.md`](README.md) |
| Mexer no código | [`CLAUDE.md`](CLAUDE.md) |
| Mexer no banco | [`DATABASE.md`](DATABASE.md) |
| Entender a Letícia por dentro | [`agente-ia/README.md`](agente-ia/README.md) |
| **Adaptar o sistema ao seu ramo** | [`ADAPTAR-CLINICAS.md`](ADAPTAR-CLINICAS.md) · [`ADAPTAR-OUTROS-NICHOS.md`](ADAPTAR-OUTROS-NICHOS.md) |
| Mexer no prompt da atendente | [`agente-ia/GUIA-DO-PROMPT.md`](agente-ia/GUIA-DO-PROMPT.md) |

> **Não pulou a [parte 5](#parte-5--a-cara-da-sua-empresa), pulou?** É a que
> transforma "o sistema instalou" em "o sistema é da minha empresa". Um sistema
> no ar sem os seus serviços funciona perfeitamente — e não consegue marcar
> nada para o seu cliente, sem nada na tela indicando isso.
