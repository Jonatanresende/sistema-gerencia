# Importar prospects do CNPJ

O importador roda localmente em Node.js. Ele lê os CSVs grandes em fluxo e, por
padrão, só gera uma prévia agregada. Não usa o Google Maps nem envia e-mails ou
mensagens.

## Preparar

1. Baixe os dados abertos atuais do CNPJ no portal da Receita Federal e
   descompacte localmente os arquivos `Estabelecimentos` e `Municipios`.
2. Copie `.cnpj-import.example` para `.cnpj-import.local`. Preencha a URL do
   projeto Supabase e a chave `service_role` localmente. O `.gitignore` ignora
   `*.local`; não cole essa chave no chat, no terminal como argumento ou em
   variável `VITE_`.
3. Aplique `supabase/migrations/0043_prospeccao_cnpj.sql` no Supabase depois das
   migrações anteriores.
4. Confira o leiaute vigente dos arquivos: Estabelecimentos é separado por
   `;`, sem cabeçalho e Latin-1; o arquivo Municipios traz código e descrição.

## Prévia

Use pelo menos um filtro CNAE ou município. CNAE aceita códigos exatos de 7
dígitos; município aceita o código da Receita ou o nome encontrado em
`Municipios`. Para nome que exista em mais de uma UF, informe também `--uf`.

```powershell
npm run cnpj:importar -- --estabelecimentos "D:\dados\Estabelecimentos.csv" --municipios "D:\dados\Municipios.csv" --referencia 2026-12 --cnae 9602501 --uf CE --municipio 1389 --limite 100
```

`--referencia` identifica o mês dos dados baixados (`AAAA-MM`). `--limite`
para após encontrar essa quantidade de linhas elegíveis; é útil para uma
amostra pequena. A prévia não imprime CNPJ, nome ou e-mail.

## Gravar

Depois de revisar a amostra e confirmar filtros e município, repita o comando
com `--gravar`. Lotes de até 500 são enviados por upsert com conflito no CNPJ.
O payload não altera `nao_contatar`, status, responsável nem anotações em linhas
já existentes.

O `nome` importado é o nome fantasia do estabelecimento, ou o próprio CNPJ
quando está vazio. O importador não cruza `Empresas`, porque isso exigiria uma
estratégia de junção para outro CSV grande; a razão social pode ser acrescentada
numa etapa posterior, se a tela comercial realmente precisar dela.

## Leiaute usado

O importador usa o layout publicado pela Receita: CNPJ em três campos iniciais,
nome fantasia no campo 5, situação cadastral no 6, CNAE principal no 12,
CNAEs secundários no 13, UF no 20, município no 21 e e-mail no 28 (posições
humanas, começando em 1). Só situação `02` (ativa) é elegível. E-mails vazios
ou com formato obviamente inválido são contados e ignorados. O formato não
confirma se o endereço existe ou se está atualizado.

Fonte do leiaute: [metadados oficiais dos dados abertos CNPJ da Receita
Federal](https://www.gov.br/receitafederal/dados/cnpj-metadados.pdf).
