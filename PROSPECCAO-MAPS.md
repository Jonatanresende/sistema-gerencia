# Prospecção pelo Google Maps

## Fluxo

1. Pesquise atividade e região na página **Prospecção**.
2. Revise os resultados atuais e abra o lugar no Google Maps quando quiser.
3. Adicione os escolhidos à lista, escrevendo uma referência interna própria.
4. Organize etapa, próxima ação e notas da equipe.
5. Quando houver contato real, informe manualmente nome e WhatsApp para criar
   ou associar o lead no CRM.

O banco guarda apenas `place_id`, referência interna, etapa, notas, próxima
ação, responsável e o vínculo com o lead. O resultado do Google é exibido em
memória durante a busca. O conversor para o CRM não recebe campos da Places API.

## Configuração da Places API

É necessário um projeto Google Cloud com cobrança configurada e a **Places API
(New)** ativada. Crie uma chave restrita à Places API (New). A chave fica no
servidor, na Edge Function; não a coloque no `.env` do Vite nem envie pelo chat.

1. Copie `.google-maps.example` para `.google-maps.local`.
2. Preencha `GOOGLE_PLACES_API_KEY` no arquivo local.
3. Com `.supabase-token.local` ainda disponível, rode:

   ```bash
   npm run maps:secrets
   npm run maps:deploy
   ```

O primeiro comando guarda a chave como secret `GOOGLE_PLACES_API_KEY` no
Supabase. O segundo publica a função `prospeccao-maps`. O `.google-maps.local`
é ignorado pelo Git. Depois de revogar o token de instalação, será preciso
criar outro token temporário para atualizar secrets ou publicar a função.

A busca chama Text Search (New), com até 20 resultados e máscara de campos
explícita: identificador, nome, endereço e link do Google Maps. Os campos
solicitados influenciam o preço; confira a tabela atual e configure cotas por
método no Google Cloud antes de usar em produção:
[uso e cobrança](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing).
Alertas de orçamento notificam; cotas são o controle que limita chamadas.

## Regras do Google Maps

- A interface mostra a atribuição **Google Maps** perto dos resultados e o link
  de cada resultado para a página correspondente no Maps.
- Não copie nome, endereço, telefone, site, avaliações ou outros dados do Maps
  para os campos internos. O campo **Referência interna** é preenchido pela
  equipe e não pela integração.
- O identificador `place_id` pode ser guardado e usado para consultar o lugar
  novamente. A equipe deve obter nome e WhatsApp diretamente no contato ou em
  outra fonte cujo uso e armazenamento sejam permitidos.
- A aplicação que usa Places API precisa disponibilizar publicamente Termos de
  Uso e Política de Privacidade que incorporem os termos e a política do Google.
  Este repositório ainda não tem esses documentos públicos. Antes de publicar o
  módulo para uso real, a empresa deve fornecer os links públicos próprios para
  incluí-los na aplicação.

Referências oficiais: [políticas e atribuições da Places API](https://developers.google.com/maps/documentation/places/web-service/policies),
[Place IDs](https://developers.google.com/maps/documentation/places/web-service/place-id),
[Text Search (New)](https://developers.google.com/maps/documentation/places/web-service/text-search).
