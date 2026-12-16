/**
 * Os números da empresa — e a ponte de cada um.
 *
 * Fica separado de `whatsapp.ts` porque aquele arquivo define a porta e não
 * pode conhecer as implementações: `evolution.ts` e `uazapi.ts` importam ele,
 * e importá-las de volta fecharia um ciclo.
 *
 * ── QUEM DECIDE É A TABELA ─────────────────────────────────────────────────
 *
 * Até a `0031`, a coluna `provedor_whatsapp` escolhia UMA ponte, e as
 * credenciais vinham das secrets. Agora cada linha de `whatsapp_numeros` é um
 * número, com a sua ponte e as suas credenciais, lida a cada requisição —
 * cadastrar ou trocar um número na tela vale na mensagem seguinte, sem
 * republicar a função.
 *
 * ── POR QUAL NÚMERO A CONVERSA SAI ─────────────────────────────────────────
 *
 * Pelo da última mensagem do cliente (`numeroDaConversa()`). Sem número — a
 * conversa é anterior à `0031`, ou o número foi removido —, pelo número
 * padrão, que é o mais antigo.
 */

import { atualizar, atualizarDevolvendo, inserir, selecionar } from './db.ts'
import { criarEvolution } from './evolution.ts'
import { criarUazapi } from './uazapi.ts'
import { semBarraNoFim, type Credenciais, type Ponte } from './whatsapp.ts'

/**
 * As pontes que existem.
 *
 * ⚠️ Acrescentar um provedor é acrescentar em TRÊS lugares: o `CHECK` de
 * `whatsapp_numeros.provedor` no banco, este `PONTES`, e a lista `PROVEDORES`
 * de `src/lib/whatsappNumeros.ts`. Nada sincroniza os três.
 */
const PONTES: Record<string, (c: Credenciais) => Ponte> = {
  evolution: criarEvolution,
  uazapi: criarUazapi,
}

export function provedorExiste(nome: string): boolean {
  return nome in PONTES
}

// ---------------------------------------------------------------------------
// Para onde o token pode ir
//
// O token de um número manda mensagem pelo WhatsApp da empresa, e quem decide
// o endereço para onde ele viaja é quem preenche o pop-up — qualquer pessoa
// com login. Então o endereço é conferido AQUI, no servidor, antes de o token
// sair: a tela até avisa, mas aviso de tela é conselho, não tranca.
// ---------------------------------------------------------------------------

/**
 * Os domínios da uazapi. Ela é serviço pronto, e todo servidor dela mora num
 * deles: `suaconta.uazapi.com`, `free.uazapi.dev`.
 *
 * ⚠️ Quem usar a uazapi com domínio próprio (revenda, white label) fica
 * recusado — e o lugar de liberar é ESTA lista, e só ela. A Evolution não tem
 * lista: cada um instala onde quer, e para ela valem as outras regras.
 */
const DOMINIOS_UAZAPI = ['uazapi.com', 'uazapi.dev']

/** O host é um destes domínios, ou um subdomínio deles? */
function noDominio(host: string, dominios: string[]): boolean {
  return dominios.some((d) => host === d || host.endsWith(`.${d}`))
}

/**
 * IPv4 que não é internet: loopback, rede privada, link-local (onde moram os
 * metadados das nuvens), CGNAT, "esta rede", multicast e reservados.
 */
function ipv4Interno(ip: string): boolean {
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = p
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
}

/** IPv6 que não é internet: loopback, não especificado, privado, link-local, e IPv4 embutido. */
function ipv6Interno(ip: string): boolean {
  const s = ip.toLowerCase().replace(/^\[|\]$/g, '')
  if (s === '::' || s === '::1') return true
  if (/^f[cd]/.test(s) || /^fe[89ab]/.test(s)) return true
  const embutido = s.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  return embutido ? ipv4Interno(embutido[1]) : false
}

/**
 * O endereço de uma ponte, conferido — ou o motivo da recusa.
 *
 * As regras, e o que cada uma impede:
 *
 * | Regra | O que impede |
 * |---|---|
 * | Só `https://` | O token viajar aberto, legível por quem estiver no caminho |
 * | Sem usuário e senha na URL | `https://uazapi.com@outro.com` — o host de verdade é o depois do `@` |
 * | Sem IP, sem `localhost` e afins | Usar esta função para sondar a rede de dentro do servidor |
 * | uazapi: só `*.uazapi.com` e `*.uazapi.dev` | O token da uazapi ir para qualquer outro lugar |
 * | O nome não pode apontar para IP interno | O mesmo truque do IP, escondido atrás de um domínio |
 *
 * Volta o endereço NORMALIZADO (origem + caminho, sem barra no fim, sem query
 * e sem fragmento): é ele que se grava, e é com ele que se compara se o
 * endereço mudou.
 */
export async function servidorPermitido(
  provedor: string,
  bruto: string,
): Promise<{ servidor: string } | { motivo: string }> {
  let url: URL
  try {
    url = new URL(String(bruto ?? '').trim())
  } catch {
    return { motivo: 'servidor_invalido' }
  }

  if (url.protocol !== 'https:') return { motivo: 'servidor_sem_https' }
  if (url.username || url.password) return { motivo: 'servidor_invalido' }

  // O `URL` já normaliza o host: minúsculas, e IP escrito de jeito esquisito
  // (`2130706433`, `0x7f.1`) vira o IP de verdade (`127.0.0.1`).
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host || !host.includes('.')) return { motivo: 'servidor_interno' }
  if (host === 'localhost' || /\.(localhost|local|internal|lan|home|intranet)$/.test(host)) {
    return { motivo: 'servidor_interno' }
  }
  // IP direto, interno ou não: ponte de verdade tem nome, porque `https` exige
  // certificado, e certificado é emitido para nome.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('[')) {
    return { motivo: 'servidor_interno' }
  }

  if (provedor === 'uazapi' && !noDominio(host, DOMINIOS_UAZAPI)) {
    return { motivo: 'dominio_uazapi' }
  }

  // O nome aponta para dentro? É o mesmo truque do IP, só que escondido atrás
  // de um domínio que a pessoa controla.
  //
  // ⚠️ Melhor esforço: se o runtime não deixar consultar o DNS, a regra cai
  // calada e sobram as de cima. Não derruba o cadastro de quem está certo por
  // uma ferramenta que faltou.
  try {
    const [v4, v6] = await Promise.all([
      Deno.resolveDns(host, 'A').catch(() => [] as string[]),
      Deno.resolveDns(host, 'AAAA').catch(() => [] as string[]),
    ])
    if (v4.some(ipv4Interno) || v6.some(ipv6Interno)) return { motivo: 'servidor_interno' }
  } catch {
    // Sem `Deno.resolveDns` neste runtime.
  }

  const caminho = url.pathname.replace(/\/+$/, '')
  return { servidor: `${url.origin}${caminho}` }
}

/** Uma linha de `whatsapp_numeros`, com a credencial — só a função a vê. */
export interface Numero {
  id: string
  apelido: string
  provedor: string
  servidor: string
  instancia: string | null
  token: string
  token_final: string | null
  numero: string | null
  atendente_ativa: boolean
  criado_em: string
}

const CAMPOS_NUMERO =
  'id,apelido,provedor,servidor,instancia,token,token_final,numero,atendente_ativa,criado_em'

/**
 * A ponte de um provedor, com estas credenciais.
 *
 * Provedor desconhecido cai na Evolution: o `CHECK` do banco já recusa
 * qualquer outro, então isto só dispara se alguém acrescentar um valor lá e
 * esquecer de acrescentar aqui — e a Evolution tentando é melhor que a função
 * inteira quebrando.
 */
export function pontePor(provedor: string, credenciais: Credenciais): Ponte {
  return (PONTES[provedor] ?? criarEvolution)(credenciais)
}

/** A ponte de um número cadastrado. */
export function ponteDo(numero: Numero): Ponte {
  return pontePor(numero.provedor, numero)
}

/**
 * Todos os números, do mais antigo ao mais novo.
 *
 * O mais antigo é o PADRÃO: recebe o webhook antigo, sem `n`, e responde a
 * conversa que não tem número. A ordem é a do cadastro, e por isso não muda
 * sozinha.
 *
 * Antes de ler, traz o número da v1 (`importarDaV1`) — uma vez na vida da
 * instalação, e de graça nas outras: é uma coluna lida.
 */
export async function carregarNumeros(): Promise<Numero[]> {
  await importarDaV1()
  return await selecionar<Numero>(
    `whatsapp_numeros?select=${CAMPOS_NUMERO}&order=criado_em.asc`,
  )
}

/** Um número pelo id. `null` se não existe — inclusive se o id nem é um uuid. */
export async function numeroPorId(id: string): Promise<Numero | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const linhas = await selecionar<Numero>(
    `whatsapp_numeros?select=${CAMPOS_NUMERO}&id=eq.${id}&limit=1`,
  )
  return linhas[0] ?? null
}

/**
 * Quem recebeu este webhook.
 *
 * Com `n`, é o número dele — e `n` de número que não existe mais é `null`: a
 * mensagem é descartada com motivo no log, porque responder por um número
 * qualquer seria responder por quem o cliente não procurou.
 *
 * Sem `n`, é o webhook da v1, apontado antes da `0031`: vai para o padrão.
 */
export async function numeroDoWebhook(n: string | null): Promise<Numero | null> {
  if (n) return await numeroPorId(n)
  const todos = await carregarNumeros()
  return todos[0] ?? null
}

/**
 * Por qual número falar com esta pessoa: o da última mensagem DELA que ainda
 * tem número.
 *
 * "Dela", e não da última da conversa: se a recepção respondeu pelo número
 * errado uma vez, a conversa não muda de número por isso — quem escolhe por
 * onde conversar é o cliente.
 *
 * "Que ainda tem número": a mensagem de um número removido fica com o
 * `numero_id` nulo, e a conversa volta para o último número que ela usou e
 * que continua cadastrado. Sem nenhum, o padrão.
 *
 * ⚠️ A `followups_pendentes()` (0031) repete esta regra em SQL, para saber se
 * a atendente está ligada no número da conversa. Mudou aqui, mude lá.
 */
export async function numeroDaConversa(leadId: string): Promise<Numero | null> {
  const ultimas = await selecionar<{ numero_id: string | null }>(
    `mensagens_whatsapp?select=numero_id&lead_id=eq.${leadId}&autor=eq.paciente` +
    `&numero_id=not.is.null&order=criada_em.desc&limit=1`,
  )
  const id = ultimas[0]?.numero_id
  if (id) {
    const numero = await numeroPorId(id)
    if (numero) return numero
  }
  const todos = await carregarNumeros()
  return todos[0] ?? null
}

// ---------------------------------------------------------------------------
// A passagem da v1
//
// Quem já tinha o sistema instalado tem UM número, com as credenciais nas
// secrets da função — e conversas inteiras sem `numero_id`. A migração não
// pode trazer isso: o banco não lê secrets. Então quem traz é a função, na
// primeira vez que alguém precisa da lista.
// ---------------------------------------------------------------------------

/**
 * As credenciais da v1, da ponte que estava ATIVA (`provedor_whatsapp`).
 *
 * Só a ativa: as duas podiam conviver preenchidas nas secrets, mas só uma
 * atendia — trazer a outra criaria um número que nunca recebeu mensagem
 * nenhuma, apontado para lugar nenhum.
 */
function credenciaisDaV1(provedor: string): Credenciais | null {
  const env = (nome: string) => (Deno.env.get(nome) ?? '').trim()

  if (provedor === 'uazapi') {
    const servidor = semBarraNoFim(env('UAZAPI_API_URL'))
    const token = env('UAZAPI_TOKEN')
    return servidor && token ? { servidor, instancia: null, token } : null
  }

  const servidor = semBarraNoFim(env('EVOLUTION_API_URL'))
  const token = env('EVOLUTION_API_KEY')
  const instancia = env('EVOLUTION_INSTANCIA')
  return servidor && token && instancia ? { servidor, instancia, token } : null
}

/**
 * Traz o número da v1 para `whatsapp_numeros`, uma vez só.
 *
 * ── A TRAVA ────────────────────────────────────────────────────────────────
 *
 * `whatsapp_importado_em` nasce nulo, e quem o preenche primeiro ganha: o
 * PATCH filtra por `is.null` e devolve a linha só a quem de fato mudou. Duas
 * execuções ao mesmo tempo — o webhook e a tela abrindo — não criam dois
 * números, porque só uma recebe a linha de volta.
 *
 * A trava fecha também quando NÃO há o que trazer (instalação nova, sem
 * secrets). Sem isso, a primeira pessoa a preencher as secrets de propósito,
 * meses depois, ganharia um número fantasma na tela. E fecha antes da
 * importação, e não depois: se a importação falhar no meio, o pior caso é o
 * número não aparecer — e ele se cadastra pela tela. O contrário seria tentar
 * de novo a cada mensagem, para sempre.
 */
async function importarDaV1(): Promise<void> {
  const cfg = await selecionar<{
    id: string
    provedor_whatsapp: string | null
    whatsapp_importado_em: string | null
  }>('configuracoes_agente?select=id,provedor_whatsapp,whatsapp_importado_em&limit=1')

  const linha = cfg[0]
  if (!linha || linha.whatsapp_importado_em) return

  const ganhou = await atualizarDevolvendo(
    'configuracoes_agente',
    `id=eq.${linha.id}&whatsapp_importado_em=is.null`,
    { whatsapp_importado_em: new Date().toISOString() },
  )
  if (!ganhou.length) return

  const provedor = linha.provedor_whatsapp ?? 'evolution'
  const credenciais = credenciaisDaV1(provedor)
  if (!credenciais) return

  try {
    const [criado] = await inserir<{ id: string }>('whatsapp_numeros', {
      apelido: 'WhatsApp da empresa',
      provedor,
      ...credenciais,
    })

    // As conversas antigas passam a ser deste número. Sem isto, elas ficariam
    // sem número — o que funciona (a resposta sai pelo padrão, que é este),
    // mas some do filtro por número em Conversas.
    if (criado) {
      await atualizar('mensagens_whatsapp', 'numero_id=is.null', { numero_id: criado.id })
    }
    console.log(`v1: número ${provedor} trazido das secrets para whatsapp_numeros`)
  } catch (e) {
    console.error('importar o número da v1:', e)
  }
}
