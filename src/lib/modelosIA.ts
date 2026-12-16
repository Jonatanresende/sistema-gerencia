import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { ModeloAgente } from '../types'

/**
 * O catálogo de modelos que a Secretária de IA oferece — e quais deles a
 * clínica **pode mesmo** usar hoje.
 *
 * ── POR QUE ISTO NÃO É UMA LISTA NO COMPONENTE ─────────────────────────────
 *
 * Porque a lista sozinha mente. Ela dizia "Claude Opus 5" como se fosse uma
 * opção, e a `ANTHROPIC_API_KEY` nunca foi preenchida: escolher aquilo
 * derrubava a secretária em silêncio — o erro só aparecia no log da função,
 * que ninguém abre. O aviso amarelo embaixo do card contava isso, mas contava
 * DEPOIS de a pessoa já ter clicado, e como advertência, não como impedimento.
 *
 * Agora o modelo sem chave aparece **desligado**, com o motivo escrito nele.
 * Mesmo princípio do painel da conexão: dizer o que se sabe, e não deixar
 * clicar no que não funciona.
 *
 * ── AS CHAVES SÃO DE SERVIDOR, E A TELA SÓ MANDA ───────────────────────────
 *
 * A aba "Chaves de IA" cadastra a chave, e ela vai para o Vault do Supabase,
 * fora do alcance do navegador — e é onde ela tem que ficar. A tela MANDA a
 * chave uma vez e nunca a recebe de volta: a Edge Function responde se existe,
 * de onde vem (tela ou secret antiga) e os 4 últimos caracteres. Nada além
 * disso atravessa. Ver a migração 0035 e `_shared/llm.ts`.
 *
 * ⚠️ **ACRESCENTAR UM MODELO exige três lugares**: o tipo `ModeloAgente`
 * (`src/types/index.ts`), a lista daqui, e o `conversar()` de
 * `supabase/functions/_shared/llm.ts`. Nada sincroniza isso sozinho.
 */

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/whatsapp`

export type FornecedorIA = 'openai' | 'anthropic' | 'openrouter'

export interface ModeloIA {
  valor: ModeloAgente
  nome: string
  fornecedor: FornecedorIA
  /** Uma linha sobre custo e capacidade. É o que decide a escolha. */
  nota: string
  /**
   * Impedimento que **não é** a falta de chave — a conta tem a chave, mas
   * aquele modelo específico continua fora do alcance.
   *
   * Hoje nenhum usa. Foi criado para o `gpt-5`, quando a OpenAI passou a
   * exigir verificação da organização para os modelos daquela leva: o modelo
   * fica na lista, desligado e com o motivo, em vez de sumir — some da lista, e
   * a pergunta "cadê ele?" não tem resposta em lugar nenhum do sistema.
   */
  bloqueio?: string
}

export interface Fornecedor {
  nome: string
  /** A secret antiga, que continua valendo de reserva. */
  secret: string
  /** O começo de toda chave dele. Só para o exemplo do campo. */
  comeca: string
  /** O que a chave libera, numa linha. */
  libera: string
  /** Onde se cria a chave. */
  ondePegar: string
  /** Onde se põe o teto de gasto mensal. */
  ondeLimitar: string
}

/**
 * O catálogo de fornecedores. Fornecedor novo = uma entrada aqui, outra em
 * `FORNECEDORES_IA` de `supabase/functions/_shared/llm.ts`, e o caminho dele em
 * `conversar()`. A aba "Chaves de IA" monta um cartão para cada um, sozinha.
 */
export const FORNECEDORES: Record<FornecedorIA, Fornecedor> = {
  openai: {
    nome: 'OpenAI',
    secret: 'OPENAI_API_KEY',
    comeca: 'sk-',
    libera: 'Os modelos GPT. E é ela que ouve os áudios e descreve as fotos — mesmo com um Claude escolhido.',
    ondePegar: 'https://platform.openai.com/api-keys',
    ondeLimitar: 'https://platform.openai.com/settings/organization/limits',
  },
  anthropic: {
    nome: 'Anthropic (Claude)',
    secret: 'ANTHROPIC_API_KEY',
    comeca: 'sk-ant-',
    libera: 'Os modelos Claude. Opcional: sem ela, eles só aparecem desligados.',
    ondePegar: 'https://platform.claude.com/settings/keys',
    ondeLimitar: 'https://platform.claude.com/settings/limits',
  },
  openrouter: {
    nome: 'OpenRouter',
    secret: 'OPENROUTER_API_KEY',
    comeca: 'sk-or-',
    libera: 'Uma chave só para modelos de várias empresas. Sem a chave da OpenAI, é por ela que as fotos são descritas.',
    ondePegar: 'https://openrouter.ai/settings/keys',
    // O teto do OpenRouter é por chave: o "Credit limit" de cada uma, na mesma
    // página em que ela é criada.
    ondeLimitar: 'https://openrouter.ai/settings/keys',
  },
}

/**
 * A lista curta, e curta de propósito.
 *
 * A conta da clínica enxerga mais de cem modelos da OpenAI. Oferecer todos
 * seria transformar uma decisão de duas variáveis — quanto custa, quão bem
 * conversa — numa lista de rolagem. Aqui estão os degraus que mudam alguma
 * coisa: Luna (rápido e barato), Terra (meio-termo) e Sol (o mais capaz), nas
 * gerações 6 e 5.6. Ficam de fora as versões "Pro", que pensam mais e demoram
 * demais para WhatsApp, e o GPT-6 Astra (US$ 10 / 50 por milhão de tokens).
 *
 * Saíram em 27/10/2026: a geração 4.1 (vai ser descontinuada) e a 5 / 5.1 /
 * 5.4 mini / 5.5 (os novos fazem o mesmo por menos). A migração 0032 passou
 * quem estava neles para o equivalente.
 *
 * ⚠️ **Os da OpenAI foram testados contra a conta de verdade** (27/10/2026),
 * com ferramenta e tudo, antes de entrarem aqui. Modelo que existe na
 * documentação e não responde nesta conta é um card que promete e falha.
 *
 * ⚠️ **Os Claude ainda não.** A `ANTHROPIC_API_KEY` nunca foi preenchida: os
 * nomes foram conferidos na documentação da Anthropic (27/10/2026), e o
 * `llm.ts` segue o que ela manda para os 5.5 (teto com folga para o
 * pensamento, pensamento devolvido com o resultado da ferramenta). Falta a
 * chamada de verdade — quem tiver a chave, rode antes de confiar.
 */
export const MODELOS: ModeloIA[] = [
  {
    valor: 'gpt-6-luna', nome: 'GPT-6 Luna', fornecedor: 'openai',
    nota: 'O mais barato, e o padrão. Rápido para conversa do dia a dia.',
  },
  {
    valor: 'gpt-6.1-terra', nome: 'GPT-6.1 Terra', fornecedor: 'openai',
    nota: 'Meio-termo da geração mais nova. Bom para conversas mais difíceis.',
  },
  {
    valor: 'gpt-6.1-sol', nome: 'GPT-6.1 Sol', fornecedor: 'openai',
    nota: 'O mais capaz da OpenAI aqui. Mais caro e um pouco mais lento.',
  },
  {
    valor: 'gpt-5.6-luna', nome: 'GPT-5.6 Luna', fornecedor: 'openai',
    nota: 'Geração anterior do Luna. Rápido, e o dobro do preço do GPT-6 Luna.',
  },
  {
    valor: 'gpt-5.6-terra', nome: 'GPT-5.6 Terra', fornecedor: 'openai',
    nota: 'Geração anterior do Terra. Custa mais que o GPT-6.1 Terra.',
  },
  {
    valor: 'gpt-5.6-sol', nome: 'GPT-5.6 Sol', fornecedor: 'openai',
    nota: 'Geração anterior do Sol. O mais caro da lista da OpenAI.',
  },
  {
    valor: 'claude-haiku-5-5', nome: 'Claude Haiku 5.5', fornecedor: 'anthropic',
    nota: 'O mais barato da Anthropic. Rápido.',
  },
  {
    valor: 'claude-sonnet-5-5', nome: 'Claude Sonnet 5.5', fornecedor: 'anthropic',
    nota: 'Equilíbrio entre custo e conversa. Escreve bem em português.',
  },
  {
    valor: 'claude-opus-5-5', nome: 'Claude Opus 5.5', fornecedor: 'anthropic',
    nota: 'O mais capaz da Anthropic. Mais caro.',
  },
  {
    valor: 'claude-sonnet-5', nome: 'Claude Sonnet 5', fornecedor: 'anthropic',
    nota: 'Geração anterior do Sonnet. Mesmo preço do Sonnet 5.5.',
  },
  {
    valor: 'claude-opus-5', nome: 'Claude Opus 5', fornecedor: 'anthropic',
    nota: 'Geração anterior do Opus. Custa mais que o Opus 5.5.',
  },

  // ── Pelo OpenRouter ────────────────────────────────────────────────────────
  // Os mesmos GPT e Claude de cima, pela chave do OpenRouter (por isso o
  // " · OpenRouter" no nome: com a lista fechada, só o nome aparece), e seis de
  // outras empresas, escolhidos pelo Afonso em 27/10/2026. Preço por milhão de
  // tokens, entrada / saída, na mesma data.
  {
    valor: 'openai/gpt-6-luna', nome: 'GPT-6 Luna · OpenRouter', fornecedor: 'openrouter',
    nota: 'O GPT-6 Luna pela chave do OpenRouter. US$ 0,10 / 0,50.',
  },
  {
    valor: 'openai/gpt-6.1-terra', nome: 'GPT-6.1 Terra · OpenRouter', fornecedor: 'openrouter',
    nota: 'O GPT-6.1 Terra pela chave do OpenRouter. US$ 1 / 5.',
  },
  {
    valor: 'openai/gpt-6.1-sol', nome: 'GPT-6.1 Sol · OpenRouter', fornecedor: 'openrouter',
    nota: 'O GPT-6.1 Sol pela chave do OpenRouter. US$ 2 / 10.',
  },
  {
    valor: 'openai/gpt-5.6-luna', nome: 'GPT-5.6 Luna · OpenRouter', fornecedor: 'openrouter',
    nota: 'O GPT-5.6 Luna pela chave do OpenRouter. US$ 0,20 / 1,20.',
  },
  {
    valor: 'openai/gpt-5.6-terra', nome: 'GPT-5.6 Terra · OpenRouter', fornecedor: 'openrouter',
    nota: 'O GPT-5.6 Terra pela chave do OpenRouter. US$ 2 / 12.',
  },
  {
    valor: 'openai/gpt-5.6-sol', nome: 'GPT-5.6 Sol · OpenRouter', fornecedor: 'openrouter',
    nota: 'O GPT-5.6 Sol pela chave do OpenRouter. US$ 4 / 20.',
  },
  {
    valor: 'anthropic/claude-haiku-5.5', nome: 'Claude Haiku 5.5 · OpenRouter', fornecedor: 'openrouter',
    nota: 'O Claude Haiku 5.5 pela chave do OpenRouter. US$ 0,10 / 0,50.',
  },
  {
    valor: 'anthropic/claude-sonnet-5.5', nome: 'Claude Sonnet 5.5 · OpenRouter', fornecedor: 'openrouter',
    nota: 'O Claude Sonnet 5.5 pela chave do OpenRouter. US$ 2 / 10.',
  },
  {
    valor: 'anthropic/claude-opus-5.5', nome: 'Claude Opus 5.5 · OpenRouter', fornecedor: 'openrouter',
    nota: 'O Claude Opus 5.5 pela chave do OpenRouter. US$ 4 / 20.',
  },
  {
    valor: 'anthropic/claude-sonnet-5', nome: 'Claude Sonnet 5 · OpenRouter', fornecedor: 'openrouter',
    nota: 'O Claude Sonnet 5 pela chave do OpenRouter. US$ 2 / 10.',
  },
  {
    valor: 'anthropic/claude-opus-5', nome: 'Claude Opus 5 · OpenRouter', fornecedor: 'openrouter',
    nota: 'O Claude Opus 5 pela chave do OpenRouter. US$ 5 / 25.',
  },
  {
    valor: 'deepseek/deepseek-v4.1-flash', nome: 'DeepSeek V4.1 Flash', fornecedor: 'openrouter',
    nota: 'Barato e rápido: respondeu em 2 segundos no teste. US$ 0,14 / 0,42.',
  },
  {
    valor: 'qwen/qwen3.8-flash', nome: 'Qwen 3.8 Flash', fornecedor: 'openrouter',
    nota: 'Barato, mas levou uns 10 segundos numa resposta com agenda. US$ 0,15 / 0,47.',
  },
  {
    valor: 'google/gemini-3.8-flash', nome: 'Gemini 3.8 Flash', fornecedor: 'openrouter',
    nota: 'O rápido do Google. US$ 0,83 / 4,13.',
  },
  {
    valor: 'deepseek/deepseek-v4-pro', nome: 'DeepSeek V4 Pro', fornecedor: 'openrouter',
    nota: 'Lento: levou cerca de 1 minuto numa resposta com agenda no teste. US$ 0,88 / 1,75.',
  },
  {
    valor: 'mistralai/mistral-large-4-0', nome: 'Mistral Large 4', fornecedor: 'openrouter',
    nota: 'O maior da Mistral, empresa europeia. US$ 1,36 / 4,18.',
  },
  {
    valor: 'x-ai/grok-4.7', nome: 'Grok 4.7', fornecedor: 'openrouter',
    nota: 'O modelo da xAI. US$ 2 / 6.',
  },
]

/** A ordem em que os blocos aparecem na tela. */
export const ORDEM_FORNECEDORES: FornecedorIA[] = ['openai', 'anthropic', 'openrouter']

export function modelosDe(fornecedor: FornecedorIA): ModeloIA[] {
  return MODELOS.filter((m) => m.fornecedor === fornecedor)
}

export function acharModelo(valor: string): ModeloIA | undefined {
  return MODELOS.find((m) => m.valor === valor)
}

// ---------------------------------------------------------------------------
// Quais chaves existem no servidor
// ---------------------------------------------------------------------------

/** Tem chave? Para o seletor de modelo. */
export type ChavesIA = Record<FornecedorIA, boolean>

/** O que a tela sabe de uma chave. Nunca a chave. */
export interface EstadoChave {
  tem: boolean
  /** `tela` = cadastrada na aba, no Vault. `secret` = a antiga, do terminal. */
  origem: 'tela' | 'secret' | null
  /** Os 4 últimos caracteres. `null` quando a função é da v1 e não manda. */
  final: string | null
  atualizadaEm: string | null
}

export type EstadoChaves = Record<FornecedorIA, EstadoChave>

const NENHUMA: EstadoChave = { tem: false, origem: null, final: null, atualizadaEm: null }

/**
 * A resposta da rota, nos dois formatos: o novo (`chaves`), e o da função da
 * v1, que só dizia sim ou não. Enquanto a função não for republicada, a tela
 * nova continua funcionando — só sem os 4 caracteres.
 */
function lerResposta(d: Record<string, unknown>): EstadoChaves {
  const novo = d.chaves as Partial<EstadoChaves> | undefined
  const estado = {} as EstadoChaves
  for (const f of Object.keys(FORNECEDORES) as FornecedorIA[]) {
    estado[f] = novo?.[f]
      ? { ...NENHUMA, ...novo[f] }
      : { ...NENHUMA, tem: !!d[f], origem: d[f] ? 'secret' : null }
  }
  return estado
}

export function temChave(estado: EstadoChaves | null): ChavesIA | null {
  if (!estado) return null
  return Object.fromEntries(
    Object.entries(estado).map(([f, e]) => [f, e.tem]),
  ) as ChavesIA
}

async function pedir(
  caminho: string,
  corpo?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, motivo: 'sem_sessao' }

  const r = await fetch(`${BASE}${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  })
  return await r.json()
}

/**
 * Pergunta à Edge Function o estado das chaves de IA.
 *
 * Nunca lança: falha de rede vira `null`, e `null` significa **não sei** — que
 * é diferente de "não tem". A tela não desliga nada enquanto não souber, pelo
 * mesmo motivo do `webhook: 'desconhecido'`: acusar o que não se sabe é pior
 * que ficar calado.
 */
export async function lerEstadoChaves(): Promise<EstadoChaves | null> {
  try {
    const d = await pedir('/chaves-ia')
    return d?.ok ? lerResposta(d) : null
  } catch {
    return null
  }
}

/** O motivo da rota, em frase para o cartão. */
function frase(motivo: unknown, fornecedor: FornecedorIA): string {
  const nome = FORNECEDORES[fornecedor].nome
  switch (motivo) {
    case 'formato':
      return 'Isso não parece uma chave. Copie de novo, inteira e sem espaços.'
    case 'chave_recusada':
      return `A ${nome} recusou esta chave. Confira se copiou inteira e se ela não foi apagada no painel dela.`
    case 'sem_resposta':
      return `A ${nome} não respondeu agora, então a chave não foi salva. Tente de novo em instantes.`
    case 'sem_cofre':
      return 'O banco ainda não tem onde guardar a chave: falta rodar a migração 0035.'
    case 'sem_sessao':
      return 'Sua sessão expirou. Entre de novo e repita.'
    case 'so_administrador':
      return 'Só um administrador pode mexer nas chaves de IA.'
    default:
      return 'Não consegui falar com o servidor. A função whatsapp está publicada?'
  }
}

export type ResultadoChave =
  | { ok: true; estado: EstadoChaves }
  | { ok: false; mensagem: string }

/**
 * Manda a chave para o servidor, que testa no fornecedor e guarda no Vault.
 * É a única vez que ela atravessa — e só neste sentido.
 */
export async function salvarChaveIA(fornecedor: FornecedorIA, chave: string): Promise<ResultadoChave> {
  try {
    const d = await pedir('/chaves-ia/salvar', { fornecedor, chave: chave.trim() })
    return d?.ok ? { ok: true, estado: lerResposta(d) } : { ok: false, mensagem: frase(d?.motivo, fornecedor) }
  } catch {
    return { ok: false, mensagem: frase(null, fornecedor) }
  }
}

export async function removerChaveIA(fornecedor: FornecedorIA): Promise<ResultadoChave> {
  try {
    const d = await pedir('/chaves-ia/remover', { fornecedor })
    return d?.ok ? { ok: true, estado: lerResposta(d) } : { ok: false, mensagem: frase(d?.motivo, fornecedor) }
  } catch {
    return { ok: false, mensagem: frase(null, fornecedor) }
  }
}

/**
 * As chaves, uma vez por montagem da tela — e de novo quando a aba "Chaves de
 * IA" salva ou remove uma (`atualizar`), para o seletor de modelo ligar ou
 * desligar os cards na mesma hora.
 *
 * Sem intervalo, ao contrário do `useConexao`: chave de IA não cai sozinha.
 * Perguntar a cada minuto seria gastar requisição para confirmar o que não
 * mudou.
 */
export function useChavesIA(): {
  estado: EstadoChaves | null
  chaves: ChavesIA | null
  atualizar: (novo: EstadoChaves) => void
} {
  const [estado, setEstado] = useState<EstadoChaves | null>(null)

  useEffect(() => {
    let vivo = true
    void lerEstadoChaves().then((e) => { if (vivo) setEstado(e) })
    return () => { vivo = false }
  }, [])

  return { estado, chaves: temChave(estado), atualizar: setEstado }
}

/**
 * Este modelo pode ser escolhido agora? E se não, por quê?
 *
 * A ordem importa: **a falta de chave vence o bloqueio do modelo**. Sem chave,
 * nenhum daquele fornecedor funciona, e dizer "verifique a organização" para
 * quem nem chave tem manda a pessoa resolver o segundo problema antes do
 * primeiro.
 */
export function impedimento(modelo: ModeloIA, chaves: ChavesIA | null): string | null {
  // Enquanto não sabemos, nada é impedido. Desligar por desconfiança trancaria
  // a tela inteira numa falha de rede de meio segundo.
  if (chaves && !chaves[modelo.fornecedor]) {
    return `Falta a chave da ${FORNECEDORES[modelo.fornecedor].nome}. Cadastre na aba Chaves de IA.`
  }
  return modelo.bloqueio ?? null
}
