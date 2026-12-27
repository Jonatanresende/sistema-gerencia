# Plano: prospecção a partir dos dados abertos de CNPJ

## Objetivo e escopo

Preparar uma lista revisável de empresas a partir dos arquivos públicos do Cadastro Nacional da Pessoa Jurídica, com filtros por CNAE, município/UF, situação cadastral ativa e e-mail preenchido. Esta primeira entrega cobre somente:

1. a estrutura de banco para prospects e configuração da futura prospecção;
2. a importação local dos arquivos da Receita Federal para o Supabase;
3. uma amostra de qualidade dos e-mails antes de qualquer automação de contato.

Não haverá envio de e-mail ou WhatsApp nesta etapa. O módulo de pesquisa manual pelo Google Maps continua separado e não será usado como fonte nem como complemento dos dados importados.

## Decisões alinhadas ao projeto

- Usar Node.js e JavaScript ESM, como os scripts existentes em `scripts/*.mjs`; não criar serviço Python nem processar os arquivos na Edge Function.
- Ler CSV em fluxo com parser de campos entre aspas, sem dependência externa.
- Importar arquivos grandes em fluxo, sem carregar o CSV inteiro na memória. Os arquivos da Receita são separados por `;`, não têm cabeçalho e devem ser lidos como Latin-1.
- Manter os filtros CNAE e município configuráveis na execução, em vez de fixar uma oferta, cidade ou ramo ainda não definidos.
- Usar CNPJ como texto, preservando zeros à esquerda e aceitando o formato alfanumérico.
- Usar a chave `service_role` somente no processo local de importação. Ela não pode entrar no código do navegador, em arquivo versionado ou no `.env` com prefixo `VITE_`. Configuração local deve seguir o padrão de arquivos ignorados pelo Git (`*.local`) e nunca imprimir o segredo.
- Registrar a origem e a referência temporal dos dados importados. Dados públicos podem estar desatualizados; e-mail preenchido não significa e-mail válido nem autorização para contato.

## Etapa 1 — Banco de dados

Criar uma nova migração após a `0042`, sem alterar migrações antigas. Atualizar a lista e a documentação de banco conforme o padrão do repositório.

### `prospects`

Campos implementados:

- `id` UUID;
- `cnpj` texto único, normalizado sem pontuação;
- `nome` guarda o nome fantasia do estabelecimento; quando ausente, o importador usa o CNPJ como rótulo. A razão social não é importada nesta etapa;
- `cnae_principal` texto e, se necessário, lista de CNAEs secundários;
- `uf`, código do município da Receita e nome do município resolvido pelo arquivo `Municipios`;
- `email` apenas como dado cadastral, sem uso para disparo nesta fase;
- `status` com estados explícitos para revisão, por exemplo `importado`, `aprovado`, `rejeitado` e `contato_iniciado` (o último fica reservado para futura fase);
- `nao_contatar` booleano, padrão falso, preservado em reimportações;
- origem (`Receita Federal`), referência/data do arquivo de origem e timestamps.

Adicionar índices para CNPJ e para consultas da lista por status/município/CNAE. Ativar RLS; leitura e edição da tela devem seguir as regras de usuário ativo e administrador já usadas no projeto. A importação com `service_role` ignora RLS, então a chave precisa ficar restrita ao script local.

### `prospeccao_envios`

Preparar tabela de histórico futuro, com `prospect_id`, etapa, estado, timestamps e identificador/erro do provedor quando existir. Criar `unique (prospect_id, etapa)` para idempotência. A tabela não habilita envio por si só.

### `prospeccao_config`

Preparar configuração única da prospecção: `ligado` falso por padrão, `modo_teste` verdadeiro, limite diário e início/fim da janela de horário. Não ligar cron nem criar remetente nesta entrega.

## Etapa 2 — Importador local Node.js

Criar `scripts/importar-cnpj.mjs` e um comando de pacote, por exemplo `npm run cnpj:importar -- ...`.

### Entradas

- Caminho local dos arquivos descompactados `Estabelecimentos` e `Municipios`. `Empresas` não é necessário enquanto a razão social não for usada;
- CNAEs, UF e municípios permitidos (código da Receita ou nome resolvido pelo arquivo `Municipios`).
- Arquivo local de configuração do Supabase, ignorado pelo Git, separado dos valores expostos ao Vite.

O script deve validar os argumentos e a presença dos arquivos antes de iniciar; oferecer uma forma de prévia/contagem sem gravação; e não revelar chaves em mensagens de erro.

### Processamento

1. Ler `Estabelecimentos` em stream com `createReadStream(..., { encoding: 'latin1' })`, separador `;` e parser que respeita campos entre aspas, sem cabeçalho.
2. Mapear as posições publicadas no leiaute oficial e ignorar linhas com menos de 28 campos. Revisar o mapeamento se a Receita alterar a ordem dos arquivos.
3. Filtrar situação cadastral ativa (`02`), CNAE, UF, município e e-mail não vazio.
4. Resolver códigos de município usando `Municipios` (código da Receita; não substituir pelo código IBGE).
5. Usar o nome fantasia do próprio estabelecimento. Se a razão social se tornar necessária, planejar separadamente o cruzamento com `Empresas` sem manter os grandes arquivos inteiros em memória.
6. Normalizar CNPJ como texto, e-mail (trim e lowercase) e campos vazios; rejeitar linhas malformadas com contadores, sem despejar dados pessoais em logs.
7. Gravar lotes de aproximadamente 500 usando `supabase-js` e `upsert` com conflito em `cnpj`. O payload de importação não deve conter `nao_contatar`, estado de aprovação nem anotações manuais, para preservar decisões e trabalho da equipe em reexecuções.
8. Informar resumo agregado: linhas lidas, ativas, filtradas, sem e-mail, inválidas, elegíveis, inseridas/atualizadas e falhas. Não registrar conteúdo de linhas em log.

## Qualidade e critérios de aceite

Antes de expandir a importação, rodar sobre uma amostra pequena e revisar manualmente:

- formato do e-mail e proporção de endereços sintaticamente inválidos;
- duplicidade por CNPJ e casos com múltiplos estabelecimentos;
- correspondência entre código e nome do município;
- CNAE, situação cadastral e UF conferidos contra linhas de origem;
- proporção de e-mails ausentes e sinais de endereços genéricos ou desatualizados;
- reexecução da mesma amostra sem duplicar CNPJ nem apagar `nao_contatar`, aprovação ou dados editados pela equipe.

Implementação inicial: a migração, o importador em modo prévia/gravação e a documentação local foram criados. Antes da primeira gravação, rode uma amostra real de tamanho pequeno e revise e-mails e municípios; esse passo depende dos arquivos e dos filtros da empresa.

## Fora do escopo desta primeira entrega

- envio automático de e-mail, sequência de etapas, cron, Resend/Brevo/SES e configuração DNS;
- links de descadastro e resposta por WhatsApp;
- alteração do webhook da atendente de IA;
- automação de contato com números telefônicos;
- tela de prospecção e ações de aprovação/pausa (planejar depois de validar importação e qualidade dos dados).

## Dependências antes de executar

Para converter este plano em implementação sem inventar critérios comerciais, definir: oferta, CNAEs desejados, cidades/UF, tamanho da amostra inicial e onde os arquivos descompactados ficarão na máquina. Esses parâmetros podem ser passados ao importador; não precisam ser embutidos no código.
