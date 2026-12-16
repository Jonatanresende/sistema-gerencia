/**
 * Uma porta só para três fornecedores de IA.
 *
 * É este arquivo que permite trocar de modelo na aba "Agente de IA" sem tocar
 * em mais nada: o resto do sistema fala em `conversar()` e não sabe — nem
 * precisa saber — se atrás está a OpenAI, a Anthropic ou o OpenRouter.
 *
 * ACRESCENTAR UM MODELO exige três lugares: o tipo `ModeloAgente`
 * (src/types/index.ts), a lista `MODELOS` de `src/lib/modelosIA.ts`, e o
 * `conversar()` daqui. Nada sincroniza isso sozinho.
 */

/**
 * O que o descritor de fotos pode e não pode escrever — o texto mora em
 * `agente-ia/descritor-de-fotos.md`, e o `npm run prompt` o embute aqui.
 *
 * É **conteúdo**, e por isso fica ao lado do prompt, e não neste arquivo: muda
 * de ramo para ramo (o que é "foto do assunto" numa clínica não é numa
 * oficina), e trocar de ramo não deve exigir mexer em código.
 *
 * ⚠️ **A atendente repete isto.** A descrição não é uma anotação interna: ela
 * vira o `conteudo` da mensagem, entra no histórico e é lida como se fosse o
 * que a pessoa disse. Uma avaliação aqui sai pela boca da Letícia — que tem
 * proibição inegociável de avaliar o caso de alguém. Por isso o descritor
 * descreve **o visível**, nunca o que aquilo significa.
 *
 * Se o descritor usar um marcador (o do kit de clínica é `Sem relação com
 * odontologia:`), ele é **contrato com o prompt**, que tem uma resposta
 * própria para esse caso. Os dois arquivos andam em par.
 */
import { DESCRITOR_DE_FOTOS } from './prompt-oficial.ts'
import { rpc } from './db.ts'

// ---------------------------------------------------------------------------
// As chaves — cadastradas na aba "Chaves de IA", guardadas no Vault
// ---------------------------------------------------------------------------
//
// ── DE ONDE VEM A CHAVE ─────────────────────────────────────────────────────
//
//   1. Do Vault (`chave_ia_<fornecedor>`), gravada pela tela. É o caminho
//      normal desde a v2.
//   2. Se não houver no Vault, da secret da Edge Function (`OPENAI_API_KEY`...).
//      É o que a v1 usava, e continua valendo: quem atualiza não recadastra
//      nada, e a primeira chave salva na tela passa a valer no lugar dela.
//
// A chave NUNCA sai daqui para a tela. A rota `/chaves-ia` devolve se existe,
// de onde vem e os 4 últimos caracteres — ver `estadoDasChaves()`.
//
// ⚠️ Nada aqui pode ir para log com a chave dentro. `rpc()` só inclui na
// mensagem de erro o que o banco respondeu, e o banco não ecoa os parâmetros.

/**
 * O catálogo do lado do servidor. Fornecedor novo = uma entrada aqui, outra em
 * `FORNECEDORES` de `src/lib/modelosIA.ts`, e o caminho dele em `conversar()`.
 *
 * `testar` faz a chamada mais barata que existe — listar modelos — só para
 * ver se a chave abre a porta. Não gasta token.
 */
const FORNECEDORES_IA = {
  openai: {
    secret: 'OPENAI_API_KEY',
    testar: (chave: string) => fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${chave}` },
    }),
  },
  anthropic: {
    secret: 'ANTHROPIC_API_KEY',
    testar: (chave: string) => fetch('https://api.anthropic.com/v1/models?limit=1', {
      headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01' },
    }),
  },
  openrouter: {
    secret: 'OPENROUTER_API_KEY',
    // A lista de modelos do OpenRouter é pública e responde a qualquer um; a
    // `/key` é que exige a chave (e devolve 401 se ela não vale).
    testar: (chave: string) => fetch('https://openrouter.ai/api/v1/key', {
      headers: { Authorization: `Bearer ${chave}` },
    }),
  },
} as const

export type FornecedorIA = keyof typeof FORNECEDORES_IA

export function ehFornecedorIA(nome: string): nome is FornecedorIA {
  return Object.hasOwn(FORNECEDORES_IA, nome)
}

interface ChaveEncontrada {
  chave: string
  origem: 'tela' | 'secret'
  /** Só da tela: quando foi salva. */
  atualizadaEm: string | null
}

/**
 * Uma consulta ao banco por fornecedor por minuto, e não uma por mensagem.
 *
 * Trocar a chave na tela limpa a memória DESTA instância na hora
 * (`esquecerChaves()`); as outras instâncias da função, se houver, pegam a
 * nova em até um minuto. A tela avisa isso.
 */
const LEMBRAR_POR_MS = 60_000
const memoria = new Map<FornecedorIA, { valor: ChaveEncontrada | null; ate: number }>()

export function esquecerChaves(): void {
  memoria.clear()
}

async function acharChave(fornecedor: FornecedorIA): Promise<ChaveEncontrada | null> {
  const lembrada = memoria.get(fornecedor)
  if (lembrada && lembrada.ate > Date.now()) return lembrada.valor

  let valor: ChaveEncontrada | null = null
  try {
    const [linha] = await rpc<{ chave: string | null; atualizada_em: string | null }[]>(
      'chave_ia_ler', { p_fornecedor: fornecedor },
    )
    if (linha?.chave) {
      valor = { chave: linha.chave, origem: 'tela', atualizadaEm: linha.atualizada_em }
    }
  } catch (e) {
    // Sem a 0035 a função não existe. Cai para a secret, e a atendente segue.
    console.error('chave_ia_ler:', String(e).slice(0, 200))
  }

  if (!valor) {
    const daSecret = Deno.env.get(FORNECEDORES_IA[fornecedor].secret) ?? ''
    if (daSecret) valor = { chave: daSecret, origem: 'secret', atualizadaEm: null }
  }

  memoria.set(fornecedor, { valor, ate: Date.now() + LEMBRAR_POR_MS })
  return valor
}

async function chaveDe(fornecedor: FornecedorIA): Promise<string> {
  return (await acharChave(fornecedor))?.chave ?? ''
}

export interface EstadoDaChave {
  tem: boolean
  origem: 'tela' | 'secret' | null
  /** Os 4 últimos caracteres. Basta para conferir com o painel do fornecedor. */
  final: string | null
  atualizadaEm: string | null
}

/**
 * O que a tela pode saber de cada chave: se existe, de onde vem, os 4 últimos
 * caracteres. Nunca a chave.
 */
export async function estadoDasChaves(): Promise<Record<FornecedorIA, EstadoDaChave>> {
  const nomes = Object.keys(FORNECEDORES_IA) as FornecedorIA[]
  const achadas = await Promise.all(nomes.map(acharChave))
  return Object.fromEntries(nomes.map((f, i) => {
    const a = achadas[i]
    return [f, {
      tem: !!a,
      origem: a?.origem ?? null,
      final: a ? a.chave.slice(-4) : null,
      atualizadaEm: a?.atualizadaEm ?? null,
    }]
  })) as Record<FornecedorIA, EstadoDaChave>
}

/**
 * A chave abre a porta do fornecedor? Antes de gravar — chave errada não é
 * salva, vira frase no cartão.
 */
export async function testarChave(
  fornecedor: FornecedorIA,
  chave: string,
): Promise<'ok' | 'recusada' | 'sem_resposta'> {
  try {
    const r = await FORNECEDORES_IA[fornecedor].testar(chave)
    await r.body?.cancel()
    if (r.ok) return 'ok'
    // 401/403: a chave não vale. Qualquer outra coisa é o fornecedor com
    // problema — e aí não dá para afirmar que a chave está errada.
    return r.status === 401 || r.status === 403 ? 'recusada' : 'sem_resposta'
  } catch {
    return 'sem_resposta'
  }
}

/** Grava no Vault (cria ou troca). Quem chama já testou. */
export async function gravarChave(fornecedor: FornecedorIA, chave: string): Promise<void> {
  await rpc('chave_ia_gravar', { p_fornecedor: fornecedor, p_chave: chave })
  esquecerChaves()
}

/** Tira do Vault. Se houver secret, ela volta a valer. */
export async function apagarChave(fornecedor: FornecedorIA): Promise<void> {
  await rpc('chave_ia_apagar', { p_fornecedor: fornecedor })
  esquecerChaves()
}

// ---------------------------------------------------------------------------
// O vocabulário comum
// ---------------------------------------------------------------------------

export interface ParteTexto {
  tipo: 'texto'
  texto: string
}

export interface ParteImagem {
  tipo: 'imagem'
  tipoMime: string
  base64: string
}

export type Parte = ParteTexto | ParteImagem

export interface ChamadaFerramenta {
  id: string
  nome: string
  argumentos: Record<string, unknown>
}

export interface MensagemLLM {
  papel: 'user' | 'assistant' | 'ferramenta'
  /** Texto simples, ou partes quando houver imagem. */
  conteudo: string | Parte[]
  /** Só em `assistant`: o que ele pediu para executar. */
  chamadas?: ChamadaFerramenta[]
  /** Só em `ferramenta`: a qual chamada este resultado responde. */
  chamadaId?: string
  /** Só em `assistant` vindo do Claude — ver `RespostaLLM.blocosAnthropic`. */
  blocosAnthropic?: unknown[]
  /** Só em `assistant` vindo do OpenRouter — ver `RespostaLLM.raciocinioOpenRouter`. */
  raciocinioOpenRouter?: unknown[]
}

export interface DefinicaoFerramenta {
  nome: string
  descricao: string
  /** JSON Schema dos argumentos. */
  parametros: Record<string, unknown>
}

export interface RespostaLLM {
  texto: string
  chamadas: ChamadaFerramenta[]
  /**
   * Só do Claude: a resposta como veio, com os blocos de pensamento.
   *
   * Quem pede uma ferramenta devolve isto INTACTO na volta seguinte, junto com
   * o resultado. Os Claude 5.5 pensam por padrão, e a documentação da
   * Anthropic manda reenviar o pensamento com o `tool_result` — remontar a
   * mensagem só com texto e `tool_use` jogaria ele fora.
   */
  blocosAnthropic?: unknown[]
  /**
   * Só do OpenRouter: o `reasoning_details` da resposta, a mesma regra do
   * `blocosAnthropic` em outra embalagem. Claude, Gemini, DeepSeek e Grok
   * devolvem o raciocínio aqui, e ele volta INTACTO com o resultado da
   * ferramenta, pela mesma razão do pensamento do Claude no caminho direto.
   */
  raciocinioOpenRouter?: unknown[]
  /** Quanto esta chamada gastou. Ver `UsoLLM`. Ausente se o fornecedor não disse. */
  uso?: UsoLLM
}

/**
 * Os tokens de UMA chamada ao modelo, já separados como cada um é cobrado
 * (gasto de tokens, migração 0036).
 *
 * As três entradas são disjuntas: somá-las dá o total de entrada. Cada
 * fornecedor conta de um jeito — a OpenAI põe o cache DENTRO do
 * `input_tokens`, a Anthropic FORA —, e é aqui que os dois viram a mesma
 * régua. O raciocínio (OpenAI) e o pensamento (Claude) já vêm dentro de
 * `saida`: são saída cobrada que o cliente nunca lê.
 */
export interface UsoLLM {
  modelo: string
  /** Entrada a preço cheio. */
  entrada: number
  /** Entrada lida do cache, com desconto. */
  entradaCache: number
  /** Entrada gravada no cache (só Anthropic), com acréscimo. */
  escritaCache: number
  saida: number
  /** Custo que o próprio fornecedor informou, quando informa (OpenRouter, 4b). */
  custoInformado?: number
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function usoOpenAI(modelo: string, usage: Record<string, unknown> | undefined): UsoLLM | undefined {
  if (!usage) return undefined
  const detalhes = usage.input_tokens_details as Record<string, unknown> | undefined
  const cache = num(detalhes?.cached_tokens)
  return {
    modelo,
    entrada: Math.max(0, num(usage.input_tokens) - cache),
    entradaCache: cache,
    escritaCache: 0,
    saida: num(usage.output_tokens),
  }
}

function usoAnthropic(modelo: string, usage: Record<string, unknown> | undefined): UsoLLM | undefined {
  if (!usage) return undefined
  return {
    modelo,
    entrada: num(usage.input_tokens),
    entradaCache: num(usage.cache_read_input_tokens),
    escritaCache: num(usage.cache_creation_input_tokens),
    saida: num(usage.output_tokens),
  }
}

/**
 * O OpenRouter conta como a OpenAI (cache DENTRO de `prompt_tokens`) e ainda
 * separa a escrita no cache, quando o modelo por trás é um Claude. E diz quanto
 * cobrou: `cost`, em dólar, que vale mais que qualquer tabela nossa.
 */
function usoOpenRouter(modelo: string, usage: Record<string, unknown> | undefined): UsoLLM | undefined {
  if (!usage) return undefined
  const detalhes = usage.prompt_tokens_details as Record<string, unknown> | undefined
  const cache = num(detalhes?.cached_tokens)
  const escrita = num(detalhes?.cache_write_tokens)
  return {
    modelo,
    entrada: Math.max(0, num(usage.prompt_tokens) - cache - escrita),
    entradaCache: cache,
    escritaCache: escrita,
    saida: num(usage.completion_tokens),
    custoInformado: typeof usage.cost === 'number' ? usage.cost : undefined,
  }
}

export interface PedidoLLM {
  modelo: string
  sistema: string
  mensagens: MensagemLLM[]
  ferramentas: DefinicaoFerramenta[]
  maxTokens?: number
}

export function ehAnthropic(modelo: string): boolean {
  return modelo.startsWith('claude-')
}

/**
 * Modelo do OpenRouter: o nome tem a empresa na frente (`openai/gpt-6-luna`,
 * `anthropic/claude-sonnet-5.5`). Os diretos nunca têm barra — e é por isso
 * que o mesmo GPT-6 Luna pode estar na lista duas vezes, uma por chave.
 */
export function ehOpenRouter(modelo: string): boolean {
  return modelo.includes('/')
}

/**
 * Quanto a resposta pode ocupar.
 *
 * ⚠️ **O raciocínio conta neste teto**, e ele vem ANTES do texto — nos modelos
 * da OpenAI e nos Claude 5.5, que pensam por padrão. Um teto curto é gasto
 * pensando, e o paciente recebe uma resposta vazia — que na prática é silêncio,
 * o pior defeito que esta função tem.
 *
 * Medido em 27/10/2026 com o prompt oficial: o `gpt-6-luna` pensou até 150
 * tokens numa mensagem com agenda. Longe do teto, mas o teto só cobra o que for
 * gerado, então folga aqui é grátis. O Claude tinha 1024 até a mesma data; subiu
 * para o mesmo valor quando os 5.5 entraram.
 */
const TETO_RESPOSTA = 2048

/** Despacha para o fornecedor certo. */
export function conversar(pedido: PedidoLLM): Promise<RespostaLLM> {
  if (ehOpenRouter(pedido.modelo)) return viaOpenRouter(pedido)
  return ehAnthropic(pedido.modelo) ? viaAnthropic(pedido) : viaOpenAI(pedido)
}

// ---------------------------------------------------------------------------
// OpenAI — /v1/responses
// ---------------------------------------------------------------------------
//
// ── POR QUE A /v1/responses, E NÃO A /v1/chat/completions ──────────────────
//
// Testado em 27/10/2026 com a conta de verdade: na `chat/completions`, TODOS os
// modelos das gerações 5.6 e 6 recusam ferramenta junto com raciocínio — um
// 400 seco, "Function tools with reasoning_effort are not supported". Dá para
// contornar com `reasoning_effort: 'none'`, mas o `gpt-6.1-sol` já não aceita
// o `'none'`, e é para esse lado que a OpenAI está indo. Na `responses` os seis
// da lista funcionam com ferramenta e raciocínio.
//
// `store: false`: a conversa já mora no nosso banco e vai inteira a cada
// chamada. Guardar uma cópia na OpenAI não ajudaria em nada.

/** Mesma preguiça para todos: WhatsApp quer resposta rápida, não tratado. */
const ESFORCO_OPENAI = 'low'

/**
 * O pedido de raciocínio — ou nada, para a geração 4.
 *
 * ⚠️ A geração 4.1 saiu da lista, mas ainda pode estar GRAVADA: a função nova
 * publicada antes da `0032` (aconteceu no `nucleo_v2`, em 27/10/2026), ou um
 * banco em que ninguém rodou a migração. E o `gpt-4.1` recusa o `reasoning`
 * com um 400 — que aqui é silêncio no WhatsApp. Sem ele, o modelo antigo
 * continua respondendo até alguém trocar na tela.
 */
function raciocinio(modelo: string): Record<string, unknown> {
  return modelo.startsWith('gpt-4') ? {} : { reasoning: { effort: ESFORCO_OPENAI } }
}

function conteudoOpenAI(conteudo: string | Parte[]): unknown {
  if (typeof conteudo === 'string') return conteudo
  return conteudo.map((p) =>
    p.tipo === 'texto'
      ? { type: 'input_text', text: p.texto }
      : { type: 'input_image', image_url: `data:${p.tipoMime};base64,${p.base64}` }
  )
}

async function chamarOpenAI(
  chave: string,
  corpo: Record<string, unknown>,
): Promise<{ saida: Record<string, unknown>[]; usage?: Record<string, unknown> }> {
  const r = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${chave}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...corpo, store: false }),
  })
  if (!r.ok) throw new Error(`openai: ${r.status} ${await r.text()}`)

  const dados = await r.json()
  // Bateu no teto. O que veio pode estar cortado ou vazio — o log é a única
  // pista de por que ela "respondeu nada".
  if (dados?.status === 'incomplete') {
    console.error('openai: resposta incompleta', JSON.stringify(dados.incomplete_details))
  }
  return { saida: dados?.output ?? [], usage: dados?.usage }
}

/** O texto de uma resposta: os blocos `output_text` das mensagens, juntos. */
function textoOpenAI(saida: Record<string, unknown>[]): string {
  return saida
    .filter((s) => s.type === 'message')
    .flatMap((s) => (s.content as Record<string, unknown>[] | undefined) ?? [])
    .filter((c) => c.type === 'output_text')
    .map((c) => c.text as string)
    .join('\n')
    .trim()
}

async function viaOpenAI(pedido: PedidoLLM): Promise<RespostaLLM> {
  const chave = await chaveDe('openai')
  if (!chave) throw new Error('sem chave da OpenAI')

  const entrada: Record<string, unknown>[] = []

  for (const m of pedido.mensagens) {
    if (m.papel === 'ferramenta') {
      entrada.push({
        type: 'function_call_output',
        call_id: m.chamadaId,
        output: typeof m.conteudo === 'string' ? m.conteudo : JSON.stringify(m.conteudo),
      })
    } else if (m.papel === 'assistant') {
      if (typeof m.conteudo === 'string' && m.conteudo) {
        entrada.push({ role: 'assistant', content: m.conteudo })
      }
      for (const c of m.chamadas ?? []) {
        entrada.push({
          type: 'function_call',
          call_id: c.id,
          name: c.nome,
          arguments: JSON.stringify(c.argumentos),
        })
      }
    } else {
      entrada.push({ role: 'user', content: conteudoOpenAI(m.conteudo) })
    }
  }

  const corpo: Record<string, unknown> = {
    model: pedido.modelo,
    instructions: pedido.sistema,
    input: entrada,
    // ⚠️ `max_output_tokens`. Os nomes antigos (`max_tokens`,
    // `max_completion_tokens`) são da `chat/completions`, e aqui não existem.
    max_output_tokens: pedido.maxTokens ?? TETO_RESPOSTA,
    ...raciocinio(pedido.modelo),
  }
  if (pedido.ferramentas.length) {
    corpo.tools = pedido.ferramentas.map((f) => ({
      type: 'function',
      name: f.nome,
      description: f.descricao,
      parameters: f.parametros,
      // ⚠️ Na `responses` o padrão é `strict: true`, que exige TODO campo em
      // `required`. As nossas ferramentas têm campos opcionais (`hora`,
      // `profissional`) — com o padrão, a OpenAI recusa a chamada inteira.
      strict: false,
    }))
  }

  const { saida, usage } = await chamarOpenAI(chave, corpo)

  return {
    uso: usoOpenAI(pedido.modelo, usage),
    texto: textoOpenAI(saida),
    chamadas: saida
      .filter((s) => s.type === 'function_call')
      .map((s) => ({
        // O `call_id`, e não o `id`: é ele que o `function_call_output` cita.
        id: s.call_id as string,
        nome: s.name as string,
        // SEMPRE com JSON.parse: o escape do argumento varia por modelo, e
        // comparar string crua quebra em acento e em barra.
        argumentos: comoObjeto(s.arguments as string),
      })),
  }
}

// ---------------------------------------------------------------------------
// Anthropic — /v1/messages
// ---------------------------------------------------------------------------

function conteudoAnthropic(conteudo: string | Parte[]): unknown {
  if (typeof conteudo === 'string') return conteudo
  return conteudo.map((p) =>
    p.tipo === 'texto'
      ? { type: 'text', text: p.texto }
      : {
          type: 'image',
          source: { type: 'base64', media_type: p.tipoMime, data: p.base64 },
        }
  )
}

async function viaAnthropic(pedido: PedidoLLM): Promise<RespostaLLM> {
  const chave = await chaveDe('anthropic')
  if (!chave) throw new Error('sem chave da Anthropic')

  const mensagens: Record<string, unknown>[] = []

  for (const m of pedido.mensagens) {
    if (m.papel === 'ferramenta') {
      mensagens.push({
        role: 'user',
        content: [{
          type: 'tool_result',
          tool_use_id: m.chamadaId,
          content: typeof m.conteudo === 'string' ? m.conteudo : JSON.stringify(m.conteudo),
        }],
      })
    } else if (m.papel === 'assistant') {
      // Volta da ferramenta, dentro da mesma mensagem: a resposta vai como
      // veio, com o pensamento. Ver `RespostaLLM.blocosAnthropic`.
      if (m.blocosAnthropic?.length) {
        mensagens.push({ role: 'assistant', content: m.blocosAnthropic })
        continue
      }
      // Histórico vindo do banco: só texto, e o pensamento antigo não volta.
      const blocos: Record<string, unknown>[] = []
      if (typeof m.conteudo === 'string' && m.conteudo) {
        blocos.push({ type: 'text', text: m.conteudo })
      }
      for (const c of m.chamadas ?? []) {
        blocos.push({ type: 'tool_use', id: c.id, name: c.nome, input: c.argumentos })
      }
      if (blocos.length) mensagens.push({ role: 'assistant', content: blocos })
    } else {
      mensagens.push({ role: 'user', content: conteudoAnthropic(m.conteudo) })
    }
  }

  const corpo: Record<string, unknown> = {
    model: pedido.modelo,
    // Aqui é `max_tokens` mesmo: a Anthropic nunca renomeou o campo.
    max_tokens: pedido.maxTokens ?? TETO_RESPOSTA,
    // O prompt do sistema é grande e estável: os dados da clínica, os
    // procedimentos e os dentistas se repetem em toda mensagem. Em cache, o
    // trecho custa por volta de 10% a partir da segunda chamada.
    system: [{ type: 'text', text: pedido.sistema, cache_control: { type: 'ephemeral' } }],
    messages: mensagens,
    // Conversa de WhatsApp é curta e o paciente está esperando. Esforço baixo
    // responde mais rápido e mais barato, sem perda visível aqui.
    output_config: { effort: 'low' },
  }
  if (pedido.ferramentas.length) {
    corpo.tools = pedido.ferramentas.map((f) => ({
      name: f.nome,
      description: f.descricao,
      input_schema: f.parametros,
    }))
  }

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': chave,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(corpo),
  })
  if (!r.ok) throw new Error(`anthropic: ${r.status} ${await r.text()}`)

  const dados = await r.json()
  const blocos: Record<string, unknown>[] = dados?.content ?? []
  // `max_tokens`: o pensamento gastou o teto antes do texto. `refusal`: o
  // filtro de segurança da Anthropic recusou. Nos dois a resposta vem vazia, e
  // o log é a única pista de por que ela "respondeu nada".
  if (dados?.stop_reason === 'max_tokens' || dados?.stop_reason === 'refusal') {
    console.error('anthropic: parou por', dados.stop_reason)
  }

  return {
    uso: usoAnthropic(pedido.modelo, dados?.usage),
    blocosAnthropic: blocos,
    texto: blocos
      .filter((b) => b.type === 'text')
      .map((b) => (b as { text: string }).text)
      .join('\n')
      .trim(),
    chamadas: blocos
      .filter((b) => b.type === 'tool_use')
      .map((b) => {
        const t = b as { id: string; name: string; input: Record<string, unknown> }
        return { id: t.id, nome: t.name, argumentos: t.input ?? {} }
      }),
  }
}

// ---------------------------------------------------------------------------
// OpenRouter — /api/v1/chat/completions
// ---------------------------------------------------------------------------
//
// Uma chave só, e modelos de várias empresas atrás dela. O formato é o da
// `chat/completions` da OpenAI, e o OpenRouter traduz para cada fornecedor —
// inclusive os GPT 5.6 e 6, que na `chat/completions` da própria OpenAI recusam
// ferramenta junto com raciocínio (ver a seção da OpenAI): por aqui funcionam.
// Testado em 27/10/2026 com a conta de verdade, ferramenta e volta.
//
// ⚠️ **O OpenRouter reserva o teto antes de responder.** Sem crédito para
// `max_tokens` inteiro no modelo escolhido, ele devolve 402 e nem tenta — com
// conta zerada, a atendente fica muda. O log diz `openrouter: 402`.

function conteudoOpenRouter(conteudo: string | Parte[]): unknown {
  if (typeof conteudo === 'string') return conteudo
  return conteudo.map((p) =>
    p.tipo === 'texto'
      ? { type: 'text', text: p.texto }
      : { type: 'image_url', image_url: { url: `data:${p.tipoMime};base64,${p.base64}` } }
  )
}

async function chamarOpenRouter(
  chave: string,
  corpo: Record<string, unknown>,
): Promise<{ mensagem: Record<string, unknown>; usage?: Record<string, unknown> }> {
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${chave}`,
      'Content-Type': 'application/json',
    },
    // `usage.include`: o custo e o detalhe do cache vêm na própria resposta.
    body: JSON.stringify({ ...corpo, usage: { include: true } }),
  })
  if (!r.ok) throw new Error(`openrouter: ${r.status} ${await r.text()}`)

  const dados = await r.json()
  const escolha = dados?.choices?.[0]
  // Bateu no teto: o raciocínio pode ter comido a resposta. Mesmo aviso dos
  // outros dois caminhos.
  if (escolha?.finish_reason === 'length') {
    console.error('openrouter: parou no teto', String(corpo.model))
  }
  return { mensagem: escolha?.message ?? {}, usage: dados?.usage }
}

async function viaOpenRouter(pedido: PedidoLLM): Promise<RespostaLLM> {
  const chave = await chaveDe('openrouter')
  if (!chave) throw new Error('sem chave do OpenRouter')

  // O prompt do sistema em cache, como no caminho direto da Anthropic. Só os
  // Claude pedem a marcação; a OpenAI e o Gemini fazem cache sozinhos.
  const sistema = pedido.modelo.startsWith('anthropic/')
    ? [{ type: 'text', text: pedido.sistema, cache_control: { type: 'ephemeral' } }]
    : pedido.sistema
  const mensagens: Record<string, unknown>[] = [{ role: 'system', content: sistema }]

  for (const m of pedido.mensagens) {
    if (m.papel === 'ferramenta') {
      mensagens.push({
        role: 'tool',
        tool_call_id: m.chamadaId,
        content: typeof m.conteudo === 'string' ? m.conteudo : JSON.stringify(m.conteudo),
      })
    } else if (m.papel === 'assistant') {
      const chamadas = m.chamadas ?? []
      const texto = typeof m.conteudo === 'string' ? m.conteudo : ''
      if (!texto && !chamadas.length) continue
      mensagens.push({
        role: 'assistant',
        content: texto || null,
        ...(chamadas.length ? {
          tool_calls: chamadas.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.nome, arguments: JSON.stringify(c.argumentos) },
          })),
        } : {}),
        // Volta da ferramenta: o raciocínio vai como veio. Histórico do banco
        // não tem, e não precisa.
        ...(m.raciocinioOpenRouter?.length ? { reasoning_details: m.raciocinioOpenRouter } : {}),
      })
    } else {
      mensagens.push({ role: 'user', content: conteudoOpenRouter(m.conteudo) })
    }
  }

  const corpo: Record<string, unknown> = {
    model: pedido.modelo,
    messages: mensagens,
    max_tokens: pedido.maxTokens ?? TETO_RESPOSTA,
    // A régua única do OpenRouter para "pense pouco". Quem não raciocina ignora.
    reasoning: { effort: 'low' },
  }
  if (pedido.ferramentas.length) {
    corpo.tools = pedido.ferramentas.map((f) => ({
      type: 'function',
      function: { name: f.nome, description: f.descricao, parameters: f.parametros },
    }))
  }

  const { mensagem, usage } = await chamarOpenRouter(chave, corpo)
  const chamadas = (mensagem.tool_calls as Record<string, unknown>[] | undefined) ?? []
  const raciocinio = mensagem.reasoning_details as unknown[] | undefined

  return {
    uso: usoOpenRouter(pedido.modelo, usage),
    texto: typeof mensagem.content === 'string' ? mensagem.content.trim() : '',
    raciocinioOpenRouter: raciocinio?.length ? raciocinio : undefined,
    chamadas: chamadas.map((c) => {
      const f = c.function as { name: string; arguments: string }
      return { id: c.id as string, nome: f.name, argumentos: comoObjeto(f.arguments) }
    }),
  }
}

// ---------------------------------------------------------------------------
// Transcrição de áudio — sempre pela OpenAI
// ---------------------------------------------------------------------------

/**
 * O modelo que olha a foto — fixo, e não o que a clínica escolheu na tela.
 *
 * Mesma razão do Whisper: descrever a imagem é **pré-processamento**, não
 * conversa. Ele precisa funcionar quando a clínica escolhe um Claude, e
 * precisa funcionar igual em todos os modelos — senão a mesma foto vira uma
 * descrição diferente a cada troca de seletor, e ninguém entende por quê.
 *
 * O `gpt-6-luna` enxerga, é o mais barato da lista e é o padrão do sistema.
 * Entrou no lugar do `gpt-4.1-mini` em 27/10/2026 (a geração 4.1 vai ser
 * descontinuada): descreveu a mesma imagem com a mesma objetividade, por um
 * quarto do preço.
 */
const MODELO_VISAO = 'gpt-6-luna'

/**
 * O mesmo modelo, pelo OpenRouter — para quem só tem a chave dele. Os olhos
 * continuam os mesmos: a troca é de porta, não de modelo.
 */
const MODELO_VISAO_OPENROUTER = 'openai/gpt-6-luna'

/**
 * Descreve a foto do paciente, para a secretária poder responder sobre ela.
 *
 * ── POR QUE DESCREVER, E NÃO MANDAR A IMAGEM ───────────────────────────────
 *
 * A imagem ia anexada à mensagem, direto para o modelo da conversa. Funcionava
 * na hora e falhava depois, por três motivos:
 *
 * 1. **Não sobrava memória.** Só a mensagem ATUAL levava a foto — reenviar a
 *    cada volta multiplicaria o custo. Duas mensagens depois, o histórico
 *    dizia `[foto enviada]` e mais nada: ela esquecia o que tinha visto.
 * 2. **Dependia do modelo.** Trocar o seletor trocava os olhos dela.
 * 3. **Não aparecia na tela.** A recepção, em Conversas, via um balão de foto
 *    sem uma linha do que a IA entendeu dali.
 *
 * Descrita, a foto vira texto — e texto é permanente, é igual em todo modelo,
 * e é lido tanto pela Letícia quanto por quem abre a conversa. É o mesmo
 * caminho do áudio, e agora os dois têm uma forma só.
 *
 * `null` quando não deu: quem chama grava o aviso de falha, e o prompt manda
 * pedir a foto de novo em vez de fingir que viu.
 *
 * `aoUsar` recebe o gasto da chamada (migração 0036). É callback, e não parte
 * do retorno, para não mudar a assinatura de quem já chama.
 *
 * Sem chave da OpenAI, vai pelo OpenRouter, sozinho (decisão de 27/10/2026):
 * quem só cadastrou o OpenRouter não perde as fotos.
 */
export async function descreverImagem(
  base64: string,
  tipoMime: string,
  aoUsar?: (uso: UsoLLM) => void,
): Promise<string | null> {
  const chave = await chaveDe('openai')
  if (!chave) return await descreverPeloOpenRouter(base64, tipoMime, aoUsar)

  try {
    const { saida, usage } = await chamarOpenAI(chave, {
      model: MODELO_VISAO,
      instructions: DESCRITOR_DE_FOTOS,
      // Folga para o raciocínio, que conta no teto — ver `TETO_RESPOSTA`. A
      // descrição em si são duas frases.
      max_output_tokens: 600,
      ...raciocinio(MODELO_VISAO),
      input: [{
        role: 'user',
        content: conteudoOpenAI([
          { tipo: 'texto', texto: 'Descreva esta foto.' },
          { tipo: 'imagem', tipoMime, base64 },
        ]),
      }],
    })
    const uso = usoOpenAI(MODELO_VISAO, usage)
    if (uso && aoUsar) aoUsar(uso)
    return textoOpenAI(saida) || null
  } catch (e) {
    console.error('visao:', e)
    return null
  }
}

async function descreverPeloOpenRouter(
  base64: string,
  tipoMime: string,
  aoUsar?: (uso: UsoLLM) => void,
): Promise<string | null> {
  const chave = await chaveDe('openrouter')
  if (!chave) return null

  try {
    const { mensagem, usage } = await chamarOpenRouter(chave, {
      model: MODELO_VISAO_OPENROUTER,
      max_tokens: 600,
      reasoning: { effort: 'low' },
      messages: [
        { role: 'system', content: DESCRITOR_DE_FOTOS },
        {
          role: 'user',
          content: conteudoOpenRouter([
            { tipo: 'texto', texto: 'Descreva esta foto.' },
            { tipo: 'imagem', tipoMime, base64 },
          ]),
        },
      ],
    })
    const uso = usoOpenRouter(MODELO_VISAO_OPENROUTER, usage)
    if (uso && aoUsar) aoUsar(uso)
    return typeof mensagem.content === 'string' ? mensagem.content.trim() || null : null
  } catch (e) {
    console.error('visao (openrouter):', e)
    return null
  }
}

/**
 * A extensão que o Whisper vai ler no nome do arquivo.
 *
 * As duas pontes entregam formatos diferentes: a Evolution passa o
 * `audio/ogg; codecs=opus` original do WhatsApp, a uazapi devolve o mesmo
 * áudio já convertido em `audio/mpeg`. A regra antiga chamava os dois de
 * `audio.ogg`.
 *
 * ⚠️ **Isto é precaução, e não o conserto de um bug observado.** Testado em
 * 01/09/2026 com um mp3 de verdade da uazapi, o Whisper transcreveu certo
 * mesmo com o nome errado — ele farejou o conteúdo. Mas o nome é o que a
 * documentação dele manda usar para decidir o formato, e depender do faro de
 * um serviço de terceiro é apostar num comportamento que ninguém prometeu.
 *
 * O `ogg` é o padrão porque é o formato em que o WhatsApp grava.
 */
function extensaoDeAudio(tipoMime: string): string {
  const t = tipoMime.toLowerCase()
  if (t.includes('mpeg') || t.includes('mp3')) return 'mp3'
  if (t.includes('m4a') || t.includes('mp4') || t.includes('aac')) return 'm4a'
  if (t.includes('wav')) return 'wav'
  if (t.includes('webm')) return 'webm'
  if (t.includes('flac')) return 'flac'
  return 'ogg'
}

/**
 * Transcreve o áudio do paciente.
 *
 * Usa a chave da OpenAI **mesmo quando o modelo de conversa é o Claude**:
 * nenhum dos dois aceita áudio cru na API de mensagens, então a transcrição é
 * um passo separado de qualquer jeito.
 */
export async function transcrever(bytes: Uint8Array, tipoMime: string): Promise<string | null> {
  const chave = await chaveDe('openai')
  if (!chave) return null

  const extensao = extensaoDeAudio(tipoMime)

  const formulario = new FormData()
  formulario.append('file', new Blob([bytes], { type: tipoMime }), `audio.${extensao}`)
  formulario.append('model', 'whisper-1')
  formulario.append('language', 'pt')

  try {
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}` },
      body: formulario,
    })
    if (!r.ok) return null
    const dados = await r.json()
    const texto = (dados?.text ?? '').trim()
    return texto || null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------

function comoObjeto(bruto: string): Record<string, unknown> {
  try {
    const v = JSON.parse(bruto || '{}')
    return v && typeof v === 'object' ? v as Record<string, unknown> : {}
  } catch {
    return {}
  }
}
