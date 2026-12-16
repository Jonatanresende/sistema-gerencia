-- =============================================================================
-- 0033 — LIMITE DA FOTO DE PERFIL E DA LOGO: 2 MB, SÓ JPG, PNG E WEBP
--
-- O limite já existia, mas só na tela (`validateImageFile`, em
-- Configuracoes.tsx). Os buckets `avatars` e `logos` nasceram na 0001 sem
-- `file_size_limit` e sem `allowed_mime_types` — então quem tem login e chama o
-- Storage por fora da tela sobe arquivo de qualquer tamanho e de qualquer tipo.
-- Num bucket PÚBLICO: fica servindo na internet e gastando o espaço do plano.
--
-- Validação de navegador é conselho. Quem recusa agora é o próprio bucket, e a
-- tela continua avisando antes — as duas com a mesma regra.
--
-- ── POR QUE SEM SVG ─────────────────────────────────────────────────────────
--
-- SVG é texto, e pode levar `<script>`. Num bucket público, quem abrisse o link
-- direto do arquivo rodaria o script no domínio do Supabase do projeto. Foto e
-- logo não precisam de SVG: PNG resolve as duas.
--
-- ⚠️ Não mexe em arquivo nenhum que já está lá. Uma logo SVG enviada antes
-- desta migração continua aparecendo; só não dá mais para enviar outra.
--
-- `midias-whatsapp` fica de fora: quem grava ali é a Edge Function, com áudio
-- e foto do cliente, e o limite dela é outro assunto.
--
-- Documentação: DATABASE.md seção 7
-- =============================================================================

update storage.buckets
   set file_size_limit    = 2097152,  -- 2 MB, o mesmo MAX_FILE_SIZE da tela
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id in ('avatars', 'logos');


-- =============================================================================
-- CONFERÊNCIA
-- =============================================================================

-- Os dois com limite? (esperado: 2 linhas, 2097152 e {image/jpeg,image/png,image/webp})
--   select id, file_size_limit, allowed_mime_types from storage.buckets
--   where id in ('avatars', 'logos');

-- E `midias-whatsapp` continua como estava? (esperado: limite e tipos nulos)
--   select id, file_size_limit, allowed_mime_types from storage.buckets
--   where id = 'midias-whatsapp';
