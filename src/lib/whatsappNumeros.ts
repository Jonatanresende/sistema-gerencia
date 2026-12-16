import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

/**
 * Os números de WhatsApp da empresa: quais são, se estão de pé, e como
 * cadastrar, religar e apontar cada um.
 *
 * ── POR QUE ISTO EXISTE ────────────────────────────────────────────────────
 *
 * Em 01/09 o servidor da ponte com o WhatsApp caiu, e o único sintoma foi
 * **silêncio**: mensagem enviada, nenhuma resposta, e nada de anormal em tela
 * nenhuma. Atender depende do agente ligado E da ponte de pé, e a tela só
 * sabia da primeira. Este arquivo é a segunda — agora para cada número
 * (migração `0031`).
 *
 * ── TUDO QUE ENVOLVE A CREDENCIAL PASSA PELA EDGE FUNCTION ─────────────────
 *
 * O token de um número manda mensagem por aquele WhatsApp. A tela o envia UMA
 * vez, no cadastro, e nunca o lê de volta: a coluna nem está no grant de quem
 * tem login. O que volta são os quatro últimos caracteres.
 */

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/whatsapp`

/**
 * `desconectado` e `indisponivel` parecem a mesma coisa e **não são** — cada um
 * manda a pessoa para um lugar diferente:
 *
 * - `desconectado` — a ponte respondeu, mas a sessão do WhatsApp caiu.
 *   Resolve aqui mesmo, reconectando.
 * - `indisponivel` — a ponte não respondeu. Nenhum botão desta tela adianta:
 *   quem precisa subir é o servidor, no painel da hospedagem.
 *
 * Confundir os dois faz a pessoa clicar em "Reconectar" dez vezes enquanto o
 * problema está em outro lugar.
 */
export type EstadoConexao =
  | 'verificando'
  | 'conectado'
  | 'conectando'
  | 'desconectado'
  | 'indisponivel'
  | 'nao_configurado'

/**
 * A ponte avisa ESTE sistema quando chega mensagem — e com o `n` DESTE número?
 *
 * A TERCEIRA condição para atender, depois do agente ligado e do WhatsApp
 * conectado. Sem ela o cartão diz "Conectado", em verde, e o cliente recebe
 * silêncio. `desconhecido` é o servidor não ter respondido: a tela **cala a
 * boca** em vez de acusar um problema que talvez não exista.
 *
 * ⚠️ A URL do webhook **nunca** vem para cá: ela carrega o segredo dentro.
 */
export type VeredictoWebhook = 'apontado' | 'outro' | 'ausente' | 'desconhecido'

export interface NumeroWhatsapp {
  id: string
  /** Como a equipe chama o número: "Recepção", "Comercial". */
  apelido: string
  /** `evolution` ou `uazapi`. */
  provedor: string
  /** Host da API, sem protocolo. Não é segredo: quem protege é o token. */
  servidor: string | null
  /** Qual das instâncias do servidor é este número. Só na Evolution. */
  instancia: string | null
  /** Os QUATRO últimos caracteres do token. Serve para identificar, não para usar. */
  chaveFinal: string | null
  /** A atendente de IA responde neste número? Desligado = número da equipe. */
  atendenteAtiva: boolean
  /**
   * O mais antigo. Recebe o webhook da v1 (sem `n`) e responde a conversa que
   * ficou sem número — a de antes da 0031, ou a de um número removido.
   */
  padrao: boolean
  estado: EstadoConexao
  /** O número conectado, canônico. Fica guardado quando a sessão cai. */
  numero: string | null
  perfil: string | null
  foto: string | null
  webhook: VeredictoWebhook
}

/**
 * As pontes que dá para escolher no pop-up.
 *
 * ⚠️ Acrescentar um provedor é acrescentar em TRÊS lugares: o `CHECK` de
 * `whatsapp_numeros.provedor` no banco, o `PONTES` de `_shared/pontes.ts`, e
 * esta lista. Nada sincroniza os três.
 */
export const PROVEDORES = ['evolution', 'uazapi'] as const

/**
 * O nome de cada ponte **como se escreve na tela**.
 *
 * Ele precisa aparecer no cartão: quando cai, é ele que diz em qual painel ir
 * olhar. "WhatsApp desconectado", sozinho, não responde essa pergunta.
 */
export const NOME_PROVEDOR: Record<string, string> = {
  evolution: 'Evolution API',
  uazapi: 'uazapi',
}

export function nomeDoProvedor(chave: string): string {
  return NOME_PROVEDOR[chave] ?? chave
}

/** Os estados em que nada entra nem sai. `conectando` não entra: ele é transição. */
const CAIDO: EstadoConexao[] = ['desconectado', 'indisponivel', 'nao_configurado']

export function numeroCaido(n: NumeroWhatsapp): boolean {
  return CAIDO.includes(n.estado)
}

// ---------------------------------------------------------------------------
// Falar com a Edge Function
// ---------------------------------------------------------------------------

/** A resposta crua da função: `ok`, e o resto que a rota mandou. */
type Resposta = { ok: boolean; motivo?: string; [campo: string]: unknown }

async function chamar(caminho: string, corpo?: unknown): Promise<Resposta> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, motivo: 'sem_sessao' }

  try {
    const r = await fetch(`${BASE}${caminho}`, {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
    return (await r.json().catch(() => null)) ?? { ok: false, motivo: 'resposta_invalida' }
  } catch {
    return { ok: false, motivo: 'sem_rede' }
  }
}

/** Igual a `chamar`, mas lança com o `motivo` — para os botões do cartão. */
async function chamarOuLancar(caminho: string, corpo?: unknown): Promise<Resposta> {
  const d = await chamar(caminho, corpo)
  if (!d.ok) throw new Error(d.motivo ?? 'falhou')
  return d
}

/** Os números, cada um com o estado de agora. `null` = não deu para perguntar. */
export async function lerNumeros(): Promise<{ numeros: NumeroWhatsapp[]; segredo: boolean } | null> {
  const d = await chamar('/numeros')
  if (!d.ok || !Array.isArray(d.numeros)) return null
  return { numeros: d.numeros as NumeroWhatsapp[], segredo: d.segredo === true }
}

/** O que o pop-up manda. O token só vai — nunca volta. */
export interface PedidoDeNumero {
  id?: string
  provedor?: string
  servidor?: string
  instancia?: string
  token?: string
  apelido?: string
}

/** A resposta do "Verificar" e do "Adicionar", para o pop-up traduzir. */
export interface ResultadoDaConferencia {
  ok: boolean
  motivo?: string
  /** Evolution, `instancia_inexistente`: as instâncias que existem no servidor. */
  instancias?: string[]
  estado?: EstadoConexao
  numero?: string | null
  perfil?: string | null
}

/** As credenciais abrem o servidor? NÃO grava nada. */
export async function verificarCredenciais(pedido: PedidoDeNumero): Promise<ResultadoDaConferencia> {
  return await chamar('/numeros/verificar', pedido) as ResultadoDaConferencia
}

/** Confere na ponte e cadastra. O webhook é apontado sozinho se estiver vazio. */
export async function adicionarNumero(pedido: PedidoDeNumero): Promise<ResultadoDaConferencia> {
  return await chamar('/numeros/adicionar', pedido) as ResultadoDaConferencia
}

/**
 * Edita. Credencial nova passa pela ponte antes de gravar; token em branco é
 * "manter o atual" — a tela nunca tem o token para mostrar no campo.
 */
export async function atualizarNumero(
  pedido: PedidoDeNumero & { id: string; atendente_ativa?: boolean },
): Promise<ResultadoDaConferencia> {
  return await chamar('/numeros/atualizar', pedido) as ResultadoDaConferencia
}

/** Tira o número do sistema. A ponte não é tocada — ver `rotaRemover`. */
export async function removerNumero(id: string): Promise<void> {
  await chamarOuLancar('/numeros/remover', { id })
}

/**
 * Abre o pareamento.
 *
 * Com o número, volta um **código de 8 dígitos** para digitar no celular — que
 * é melhor num painel de computador do que apontar a câmera para o monitor. O
 * QR volta junto como reserva: nem toda conta aceita o código.
 */
export async function conectar(
  id: string,
  numero?: string,
): Promise<{ codigo: string | null; qr: string | null }> {
  const d = await chamarOuLancar('/numeros/conectar', { id, numero: numero ?? '' })
  return { codigo: (d.codigo as string) ?? null, qr: (d.qr as string) ?? null }
}

/** Encerra a sessão do WhatsApp. A instância continua de pé, pronta para parear. */
export async function desconectar(id: string): Promise<void> {
  await chamarOuLancar('/numeros/desconectar', { id })
}

/**
 * O botão "Apontar para cá": manda a ponte deste número avisar o sistema, com
 * o `n` dele.
 *
 * O segredo do webhook não passa por aqui — sai das secrets da função direto
 * para a ponte. Em erro, lança com o `motivo` do servidor (`sem_segredo`,
 * `ponte_recusou`, `nao_confirmado`…), que a tela traduz em frase.
 */
export async function apontarWebhook(id: string): Promise<void> {
  await chamarOuLancar('/numeros/apontar-webhook', { id })
}

/**
 * O `motivo` do servidor, em frase — cada uma com o que fazer em seguida.
 *
 * Mora aqui, e não no pop-up, porque o cartão e o pop-up recebem os mesmos
 * motivos, e duas traduções da mesma recusa divergem no primeiro ajuste.
 */
export function fraseDoMotivo(motivo: string | undefined, provedor: string, instancias?: string[]): string {
  const ponte = nomeDoProvedor(provedor)
  switch (motivo) {
    case 'servidor_fora':
      return `O servidor não respondeu. O endereço está certo? A ${ponte} está no ar?`
    case 'token_recusado':
      return provedor === 'uazapi'
        ? 'A uazapi recusou este token. É o token da INSTÂNCIA, e não o admin da conta?'
        : 'A Evolution recusou esta chave. Confira a chave da API no painel dela.'
    case 'nao_e_a_api':
      return `O endereço respondeu, mas não como a ${ponte}. É mesmo o endereço do servidor dela?`
    case 'instancia_inexistente':
      return instancias?.length
        ? `A chave vale, mas o servidor não tem essa instância. As que existem: ${instancias.join(', ')}.`
        : 'A chave vale, mas o servidor não tem nenhuma instância. Crie uma no painel da Evolution.'
    case 'ja_cadastrado':
      return 'Este número já está cadastrado aqui. Cadastrar duas vezes responderia cada mensagem duas vezes.'
    // As quatro recusas do endereço. Quem decide é o servidor
    // (`servidorPermitido()`, em `_shared/pontes.ts`); aqui só se explica.
    case 'servidor_invalido':
      return 'Isso não parece um endereço. Copie o endereço inteiro do painel, começando com https://.'
    case 'servidor_sem_https':
      return 'O endereço precisa começar com https://. Sem o "s", o token viajaria aberto pela internet.'
    case 'servidor_interno':
      return 'Este endereço aponta para dentro de uma rede (localhost, IP ou rede interna), e não é aceito. '
        + `Use o endereço público da ${ponte}, com nome — ex.: https://evolution.suaempresa.com.`
    case 'dominio_uazapi':
      return 'O endereço da uazapi termina em uazapi.com ou uazapi.dev — ex.: https://suaconta.uazapi.com. '
        + 'Confira em Dados da instância → Server URL.'
    case 'token_obrigatorio':
      return provedor === 'uazapi'
        ? 'Trocou o endereço? Cole o token da instância de novo — o guardado não vai para um endereço novo.'
        : 'Trocou o endereço? Cole a chave da API de novo — a guardada não vai para um endereço novo.'
    case 'sem_instancia':
      return 'Falta o nome da instância.'
    case 'sem_token':
      return provedor === 'uazapi' ? 'Falta o token da instância.' : 'Falta a chave da API.'
    case 'sem_apelido':
      return 'O nome do número não pode ficar vazio.'
    case 'sem_segredo':
      return 'Falta o segredo do webhook (WEBHOOK_SEGREDO) nas chaves do servidor — sem ele, '
        + 'o sistema recusaria toda mensagem. Peça à IA da sua IDE para preenchê-lo e subir as chaves.'
    case 'nao_configurado':
      return `Faltam dados de acesso à ${ponte} neste número. Edite o número e preencha.`
    case 'ponte_recusou':
      return `A ${ponte} recusou o pedido. Confira no painel dela se a instância existe e se a chave é a certa.`
    case 'nao_confirmado':
      return `A ${ponte} aceitou, mas ainda não confirma o endereço novo. Clique em Verificar daqui a pouco.`
    case 'nao_encontrado':
      return 'Este número não existe mais. Recarregue a página.'
    case 'sem_sessao':
      return 'Sua sessão expirou. Entre de novo.'
    case 'so_administrador':
      return 'Só um administrador pode mexer nos números de WhatsApp.'
    default:
      return 'Não consegui falar com o servidor. Tente de novo.'
  }
}

// ---------------------------------------------------------------------------
// Para Conversas: só o nome de cada número
// ---------------------------------------------------------------------------

/**
 * As colunas que quem tem login pode ler em `whatsapp_numeros`.
 *
 * ⚠️ **`select('*')` falha** nesta tabela: o `token` não está no grant de
 * `authenticated` (0031), e o Postgres recusa a consulta inteira em vez de
 * devolver as outras colunas. Liste sempre.
 */
const COLUNAS_DA_TELA = 'id, apelido, provedor, numero, atendente_ativa, criado_em'

export interface NumeroResumo {
  id: string
  apelido: string
  provedor: string
  numero: string | null
  atendente_ativa: boolean
}

/**
 * O nome de cada número, direto do banco, sem perguntar à ponte.
 *
 * É o que Conversas precisa para a etiqueta e o filtro — e perguntar o estado
 * a cada ponte só para escrever "Recepção" ao lado de uma conversa seria
 * pagar oito segundos de prazo por uma palavra.
 */
export async function listarNomesDosNumeros(): Promise<NumeroResumo[]> {
  const { data } = await supabase
    .from('whatsapp_numeros')
    .select(COLUNAS_DA_TELA)
    .order('criado_em', { ascending: true })
  return (data ?? []) as NumeroResumo[]
}

// ---------------------------------------------------------------------------
// O acompanhamento, com atualização automática
// ---------------------------------------------------------------------------

/**
 * De quanto em quanto tempo a tela pergunta se as pontes estão de pé.
 *
 * **Um minuto, e o mesmo para as telas que olham.** Foram 30s numa e 60s na
 * outra, sem que nada justificasse a diferença — e dois números para a mesma
 * pergunta são a garantia de que um dia alguém mude só um.
 *
 * Cada verificação são duas chamadas a cada ponte (estado + webhook). O preço
 * de esticar é a queda demorar até um minuto para aparecer na tela; para uma
 * queda que importa, um minuto não é nada.
 */
export const INTERVALO_PADRAO = 60_000

/**
 * Quanto tempo um número precisa ficar caído antes de virar aviso na tela.
 *
 * **Um minuto — e ele é o piso, não um número escolhido no meio da faixa.**
 * ⚠️ O prazo **não pode ser menor que `INTERVALO_PADRAO`**: abaixo da cadência
 * ele não espera nada, porque a primeira leitura ruim já o estouraria. Igual à
 * cadência, são **duas leituras ruins seguidas** antes de a faixa nascer.
 *
 * A ponte pisca — o servidor reinicia, a rede oscila —, e faixa que aparece à
 * toa é faixa que ninguém lê no dia em que ela importa. Mas enquanto a faixa
 * espera, ninguém na empresa sabe que o WhatsApp parou. Piscada que dura um
 * minuto inteiro é rara; queda de verdade que dura quatro, não.
 */
export const ESPERA_ANTES_DE_AVISAR = 60_000

/**
 * Onde o começo da queda fica guardado entre carregamentos da página.
 *
 * ⚠️ **SEM ISTO O AVISO QUASE NUNCA APARECE**, e o motivo é o comportamento
 * mais natural do mundo: a pessoa vê que caiu, dá F5 para conferir, e o relógio
 * volta ao zero — junto com a espera inteira, toda vez.
 *
 * `localStorage` porque a informação é **desta máquina e deste navegador**: é o
 * relógio de quem está olhando, não um dado da empresa. Falha em silêncio no
 * modo privado — e aí o relógio vale só enquanto a aba estiver aberta.
 *
 * UM relógio para todos os números: a faixa diz "tem número caído", e o
 * cartão de cada um diz qual. Um relógio por número faria a faixa piscar a
 * cada número que cai e volta enquanto outro continua fora.
 */
const CHAVE_QUEDA = 'nucleo:whatsapp-caiu-em'

function lerQuedaGuardada(): number | null {
  try {
    const valor = Number(localStorage.getItem(CHAVE_QUEDA))
    return Number.isFinite(valor) && valor > 0 ? valor : null
  } catch {
    return null
  }
}

function guardarQueda(instante: number | null): void {
  try {
    if (instante === null) localStorage.removeItem(CHAVE_QUEDA)
    else localStorage.setItem(CHAVE_QUEDA, String(instante))
  } catch {
    // Modo privado, ou storage cheio. O relógio passa a valer só nesta aba.
  }
}

/**
 * `a cada 1 minuto`, para a frase embaixo do botão.
 *
 * Sai do intervalo de verdade porque a versão digitada à mão já mentiu: a tela
 * dizia "30 segundos" enquanto o valor era outro. Número que aparece em dois
 * lugares só fica certo por acaso.
 */
export function cadenciaEmPalavras(ms: number): string {
  const segundos = Math.round(ms / 1000)
  if (segundos < 60) return `a cada ${segundos} segundos`
  const minutos = Math.round(segundos / 60)
  return minutos === 1 ? 'a cada 1 minuto' : `a cada ${minutos} minutos`
}

/**
 * Acompanha os números, com atualização automática.
 *
 * **Só consulta com a aba visível.** Cada verificação é uma chamada a cada
 * ponte; manter isso rodando em aba esquecida é gastar à toa. Ao voltar para a
 * aba, consulta na hora — quem volta quer o estado de agora.
 *
 * ── QUEM CHEGA NO MEIO ESPERA; NÃO É DESCARTADO ────────────────────────────
 *
 * Uma verificação de cada vez, porque servidor fora demora até o timeout e sem
 * trava as consultas se empilhariam justo quando ele está lento. Mas a trava
 * **devolve a que está em voo** em vez de sair calada: era assim que o clique
 * no "Verificar" sumia sem deixar rastro.
 *
 * ── E SE A PRÓPRIA FUNÇÃO NÃO RESPONDER ────────────────────────────────────
 *
 * `numeros` fica com a última lista boa, e `falhou` acende. Apagar a lista
 * por uma leitura que não voltou faria os cartões sumirem e reaparecerem a
 * cada oscilação de rede — e a pessoa achar que perdeu os números.
 */
export function useNumeros(intervaloMs = INTERVALO_PADRAO) {
  const [numeros, setNumeros] = useState<NumeroWhatsapp[] | null>(null)
  const [segredo, setSegredo] = useState(true)
  const [falhou, setFalhou] = useState(false)
  const [verificando, setVerificando] = useState(false)
  const [verificadoEm, setVerificadoEm] = useState<Date | null>(null)
  const [caidaDesde, setCaidaDesde] = useState<number | null>(null)
  const emVoo = useRef<Promise<void> | null>(null)

  const recarregar = useCallback((): Promise<void> => {
    if (emVoo.current) return emVoo.current

    const tarefa = (async () => {
      setVerificando(true)
      try {
        const lido = await lerNumeros()
        // O horário é de quando perguntamos, não de quando deu certo — é a
        // informação que a pessoa quer ao clicar de novo.
        setVerificadoEm(new Date())
        if (!lido) {
          setFalhou(true)
          return
        }
        setFalhou(false)
        setNumeros(lido.numeros)
        setSegredo(lido.segredo)

        // A contagem da queda mora aqui, e não em quem exibe o aviso, porque é
        // aqui que a leitura chega. Uma queda que continua é a MESMA queda:
        // `??` só marca se ainda não havia marca — remarcar a cada leitura
        // ruim adiaria o aviso para sempre.
        const algumCaido = lido.numeros.some(numeroCaido)
        setCaidaDesde((atual) => {
          if (!algumCaido) {
            guardarQueda(null)
            return null
          }
          // O que está na memória vale mais que o guardado (é desta sessão), e
          // o guardado vale mais que agora (senão o F5 zeraria o relógio).
          const marco = atual ?? lerQuedaGuardada() ?? Date.now()
          guardarQueda(marco)
          return marco
        })
      } finally {
        setVerificando(false)
      }
    })().finally(() => { emVoo.current = null })

    emVoo.current = tarefa
    return tarefa
  }, [])

  useEffect(() => {
    let vivo = true
    const consultar = () => { if (vivo && !document.hidden) void recarregar() }

    consultar()
    const id = setInterval(consultar, intervaloMs)
    document.addEventListener('visibilitychange', consultar)

    return () => {
      vivo = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', consultar)
    }
  }, [recarregar, intervaloMs])

  return { numeros, segredo, falhou, recarregar, verificando, verificadoEm, intervaloMs, caidaDesde }
}
