import { useSyncExternalStore } from 'react'

/**
 * Em que tamanho de tela o sistema está: celular, tablet ou computador.
 *
 * ── POR QUE UM HOOK, E NÃO MEDIA QUERY ─────────────────────────────────────
 *
 * O visual da base é inline (`style={{ }}`, ver "Estilização" no CLAUDE.md),
 * e estilo inline não aceita `@media`. Reescrever mil e tantos estilos em
 * classes para ganhar media query seria refazer o sistema; o que a v2 quer é
 * o mesmo sistema, cabendo no celular. Então cada tela pergunta o tamanho
 * aqui e escolhe o valor: `padding: celular ? 16 : '32px 36px'`.
 *
 * Os blocos `<style>` com `@media` continuam valendo onde já existem (o
 * Login), e são o caminho certo para o que é só CSS, sem lógica. O hook é
 * para quando a tela muda de ESTRUTURA — gaveta em vez de barra, cartão em
 * vez de tabela.
 *
 * ── AS DUAS FRONTEIRAS ─────────────────────────────────────────────────────
 *
 * - **Abaixo de 768px é celular.** Cabe uma coluna, e a barra lateral vira a
 *   gaveta do botão ☰.
 * - **De 768 a 1023 é tablet.** Cabe a barra, recolhida, e o conteúdo ao lado;
 *   não cabem duas colunas de gráfico com folga.
 * - **De 1024 para cima, computador** — o sistema como sempre foi.
 *
 * Os números são os mesmos do Tailwind (`md`, `lg`), que está instalado: se um
 * dia alguém usar as classes dele, as fronteiras batem.
 */

export type Tela = 'celular' | 'tablet' | 'computador'

const CONSULTA_CELULAR = '(max-width: 767px)'
const CONSULTA_TABLET = '(min-width: 768px) and (max-width: 1023px)'

function lerTela(): Tela {
  if (typeof window === 'undefined' || !window.matchMedia) return 'computador'
  if (window.matchMedia(CONSULTA_CELULAR).matches) return 'celular'
  if (window.matchMedia(CONSULTA_TABLET).matches) return 'tablet'
  return 'computador'
}

/**
 * Avisa o React quando a tela cruza uma fronteira — e SÓ quando cruza.
 *
 * `matchMedia` em vez de `resize`: o `resize` dispara a cada pixel de uma
 * janela sendo arrastada, e cada disparo re-renderizaria a página inteira
 * para chegar na mesma resposta.
 */
function assinar(avisar: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const consultas = [CONSULTA_CELULAR, CONSULTA_TABLET].map((q) => window.matchMedia(q))
  consultas.forEach((c) => c.addEventListener('change', avisar))
  return () => consultas.forEach((c) => c.removeEventListener('change', avisar))
}

export function useTela(): Tela {
  return useSyncExternalStore(assinar, lerTela, () => 'computador')
}

/** Atalho: a pergunta que quase toda tela faz. */
export function useCelular(): boolean {
  return useTela() === 'celular'
}

/**
 * O respiro das bordas da página, em cada tamanho.
 *
 * Era `'32px 36px'` escrito à mão em cada página. No celular isso come um
 * quinto da largura em margem — 72px de 375. Um valor só, aqui, para todas as
 * páginas mudarem juntas.
 */
export function respiroDaPagina(tela: Tela): string {
  if (tela === 'celular') return '20px 16px'
  if (tela === 'tablet') return '28px 24px'
  return '32px 36px'
}
