/**
 * O gasto de tokens: quanto cada chamada ao modelo custou, gravado numa linha
 * de `agente_uso_ia` (migração 0036) e lido pela página Gastos de IA.
 *
 * ── UMA LINHA POR CHAMADA, E NÃO POR MENSAGEM ──────────────────────────────
 *
 * Uma resposta com ferramenta faz de 2 a 4 chamadas ao `conversar()` — cada uma
 * com o prompt inteiro de novo. Somar por mensagem esconderia exatamente o que
 * encarece a conta.
 *
 * ── O CUSTO É CALCULADO NA HORA DE GRAVAR ──────────────────────────────────
 *
 * Com a tabela de preço daqui, do dia. Um preço que mude amanhã não reescreve o
 * que já foi gasto — o histórico fica com o preço de quando aconteceu.
 *
 * ── GRAVAR NUNCA DERRUBA A RESPOSTA ─────────────────────────────────────────
 *
 * `registrarUso` engole o próprio erro. Se o banco recusar, o cliente recebe a
 * resposta do mesmo jeito; o que se perde é uma linha de estatística. E o log
 * de erro não leva conteúdo nenhum da conversa: só o tipo e o modelo.
 */

import { inserir } from './db.ts'
import type { UsoLLM } from './llm.ts'

/** De onde veio a chamada. É o "tipo de gasto" da página. */
export type TipoGasto = 'resposta' | 'follow_up' | 'foto'

/**
 * Preço de tabela, em dólar por MILHÃO de tokens (outubro de 2026, a mesma
 * tabela da seção 9 do `agente-ia/README.md`).
 *
 * ⚠️ **O cache é estimativa.** As tabelas públicas dão entrada e saída; o
 * desconto do cache segue a regra que os dois fornecedores praticam: leitura a
 * 10% da entrada, e escrita (só Anthropic) a 125%. Confira no painel do
 * fornecedor — e, mudando lá, mude aqui e na seção 9.
 *
 * Modelo fora desta tabela grava os tokens com `custo_usd` nulo: a página conta
 * esses à parte, em vez de inventar um preço.
 *
 * ⚠️ **ACRESCENTAR UM MODELO** à lista de `src/lib/modelosIA.ts` pede a linha
 * dele aqui também — menos os do OpenRouter (`empresa/modelo`): ele informa o
 * custo de cada chamada (`custo_informado_usd`), e a página usa esse.
 */
const PRECOS: Record<string, { entrada: number; saida: number }> = {
  'gpt-6-luna':        { entrada: 0.10, saida: 0.50 },
  'gpt-6.1-terra':     { entrada: 1.00, saida: 5.00 },
  'gpt-6.1-sol':       { entrada: 2.00, saida: 10.00 },
  'gpt-5.6-luna':      { entrada: 0.20, saida: 1.20 },
  'gpt-5.6-terra':     { entrada: 2.00, saida: 12.00 },
  'gpt-5.6-sol':       { entrada: 4.00, saida: 20.00 },
  'claude-haiku-5-5':  { entrada: 0.10, saida: 0.50 },
  'claude-sonnet-5-5': { entrada: 2.00, saida: 10.00 },
  'claude-opus-5-5':   { entrada: 4.00, saida: 20.00 },
  'claude-sonnet-5':   { entrada: 2.00, saida: 10.00 },
  'claude-opus-5':     { entrada: 5.00, saida: 25.00 },
}

const LEITURA_CACHE = 0.10
const ESCRITA_CACHE = 1.25

/** Custo em dólar, ou `null` se o modelo não tem preço na tabela. */
export function custoUsd(uso: UsoLLM): number | null {
  const p = PRECOS[uso.modelo]
  if (!p) return null
  const entrada =
    uso.entrada * p.entrada +
    uso.entradaCache * p.entrada * LEITURA_CACHE +
    uso.escritaCache * p.entrada * ESCRITA_CACHE
  return (entrada + uso.saida * p.saida) / 1_000_000
}

function fornecedorDe(modelo: string): string {
  // Modelo do OpenRouter tem a empresa na frente (`openai/gpt-6-luna`).
  if (modelo.includes('/')) return 'openrouter'
  return modelo.startsWith('claude-') ? 'anthropic' : 'openai'
}

/**
 * Grava o gasto de uma chamada. Nunca lança.
 *
 * `leadId` e `numeroId` são os filtros da página (conversa e número de
 * WhatsApp). Nulos são aceitos: a foto de um número que sumiu ainda custou.
 */
export async function registrarUso(
  uso: UsoLLM | undefined,
  tipo: TipoGasto,
  leadId: string | null,
  numeroId: string | null,
): Promise<void> {
  if (!uso) return
  try {
    await inserir('agente_uso_ia', {
      tipo,
      modelo: uso.modelo,
      fornecedor: fornecedorDe(uso.modelo),
      lead_id: leadId,
      numero_id: numeroId,
      tokens_entrada: uso.entrada,
      tokens_cache: uso.entradaCache,
      tokens_escrita_cache: uso.escritaCache,
      tokens_saida: uso.saida,
      custo_usd: custoUsd(uso),
      custo_informado_usd: uso.custoInformado ?? null,
    })
  } catch {
    // Sem a mensagem do erro de propósito: ela pode ecoar o corpo enviado.
    console.error(`gasto: nao gravei (${tipo}, ${uso.modelo})`)
  }
}
