/**
 * A ponte com o WhatsApp — a porta que Evolution e uazapi implementam.
 *
 * ── POR QUE ESTA PORTA EXISTE ──────────────────────────────────────────────
 *
 * A migração `0017` criou a coluna `provedor_whatsapp` e adiou de propósito a
 * abstração: *"com um provedor só, a interface seria inventada por palpite — e
 * a uazapi de verdade ensina mais em uma hora do que o palpite em um dia"*.
 *
 * A uazapi chegou, e ensinou. Esta interface é desenhada contra as **duas**
 * APIs reais, não contra uma e a imaginação.
 *
 * ── UMA PONTE POR NÚMERO (0031) ────────────────────────────────────────────
 *
 * Até a `0031` existia UMA ponte ativa, com as credenciais nas secrets. Agora
 * cada número de `whatsapp_numeros` tem a sua, e a mesma empresa pode ter um
 * número na Evolution e outro na uazapi. Por isso as pontes deixaram de ser
 * objetos prontos e viraram fábricas: `criarEvolution(credenciais)`,
 * `criarUazapi(credenciais)` — quem monta é `pontePor()`, em `pontes.ts`.
 *
 * O webhook chega sem pedir licença, e por isso cada número aponta para um
 * endereço PRÓPRIO: a URL da função com `?n=<id do número>`. É o `n` que diz
 * quem recebeu e, portanto, qual ponte sabe ler o corpo e por qual número a
 * resposta sai. Sem ele, a mensagem de um número seria respondida pelo outro,
 * para um cliente que nunca escreveu para lá.
 */

/** O que uma ponte precisa para falar com o servidor dela. Vem de `whatsapp_numeros`. */
export interface Credenciais {
  /** Endereço da API, sem barra no fim. */
  servidor: string
  /** Nome da instância na Evolution. Nulo na uazapi, onde a instância É o token. */
  instancia: string | null
  /** A `apikey` da Evolution, ou o token DA INSTÂNCIA na uazapi. */
  token: string
}

/** Tira a barra do fim: `https://x.com/` e `https://x.com` são o mesmo servidor. */
export function semBarraNoFim(url: string): string {
  return (url ?? '').trim().replace(/\/+$/, '')
}

// ---------------------------------------------------------------------------
// O estado da conexão
// ---------------------------------------------------------------------------

/**
 * ── OS CINCO ESTADOS, E POR QUE NENHUM SOBRA ───────────────────────────────
 *
 * - `conectado`       — atendendo.
 * - `conectando`      — pareando agora.
 * - `desconectado`    — a ponte está de pé, a sessão do WhatsApp caiu. Religa
 *                       na própria tela.
 * - `indisponivel`    — o servidor não respondeu. Botão nenhum daqui resolve:
 *                       quem precisa subir é a máquina, no painel da hospedagem.
 * - `nao_configurado` — falta servidor ou token neste número.
 *
 * Os dois últimos parecem o mesmo e não são, e a diferença é o que a pessoa
 * faz em seguida. Sem `nao_configurado`, um token em branco diria "o servidor
 * não respondeu" — mandando procurar defeito numa máquina quando o que faltou
 * foi preencher um campo.
 */
export type Estado =
  | 'conectado'
  | 'conectando'
  | 'desconectado'
  | 'indisponivel'
  | 'nao_configurado'

export interface Conexao {
  estado: Estado
  numero: string | null
  perfil: string | null
  foto: string | null
}

// ---------------------------------------------------------------------------
// O que chega
// ---------------------------------------------------------------------------

/**
 * De onde buscar o áudio ou a foto que o paciente mandou.
 *
 * As duas pontes entregam mídia de jeitos incompatíveis, e a diferença não dá
 * para esconder atrás de um campo só:
 *
 * - a **Evolution** não manda o arquivo no webhook (`webhookBase64: false`),
 *   só a referência — e quer a mensagem inteira de volta num POST para
 *   devolver o base64;
 * - a **uazapi** manda o `messageid`, e quer um POST em `/message/download`
 *   para devolver uma URL sua, já descriptografada.
 *
 * Então isto é uma referência **opaca**: quem monta é a ponte que leu o
 * webhook, e quem entende é a mesma ponte na hora de baixar. O `index.ts`
 * carrega o valor sem nunca olhar dentro.
 *
 * ⚠️ **`via: 'url'` é a exceção, não a regra.** Nenhuma das duas pontes usa
 * ela hoje: a URL que a uazapi põe em `content.URL` é a CDN do WhatsApp, com
 * o arquivo **criptografado** pela `mediaKey` — baixar dali devolve bytes que
 * não são áudio nem imagem. A variante fica porque um servidor configurado
 * para hospedar a mídia preenche o `fileURL` do próprio evento, e aí ela é o
 * caminho curto.
 */
export type Midia =
  | { via: 'url'; url: string }
  | { via: 'evolution'; mensagem: Record<string, unknown> }
  | { via: 'uazapi'; id: string }

export interface MensagemRecebida {
  /** Canônico: só dígitos, com DDI. É a chave de `whatsapp_lead`. */
  whatsapp: string
  /** O id da mensagem no WhatsApp. Vira `id_externo`, que é único. */
  idExterno: string | null
  /** `texto` | `audio` | `imagem` | `video` | `documento` */
  tipo: string
  texto: string | null
  /** `null` quando não há o que baixar — inclusive em vídeo e documento. */
  midia: Midia | null
}

/**
 * O resultado de ler um webhook. Descartar é um resultado legítimo, **com
 * motivo** — e o motivo vai para o log.
 *
 * Isto não é preciosismo. A ferida recorrente deste projeto é o silêncio:
 * mensagem enviada, nenhuma resposta, nada no banco, nada no log. Um webhook
 * ignorado sem explicação é a mesma ferida esperando para reabrir.
 */
export type Recebimento =
  | { tipo: 'mensagem'; mensagem: MensagemRecebida }
  | { tipo: 'ignorar'; motivo: string }

// ---------------------------------------------------------------------------
// A conferência das credenciais
// ---------------------------------------------------------------------------

/**
 * - `servidor_fora`         — ninguém respondeu no endereço.
 * - `token_recusado`        — respondeu, e recusou o token (401/403).
 * - `nao_e_a_api`           — respondeu outra coisa. Endereço de outro serviço?
 * - `instancia_inexistente` — Evolution: o token vale, a instância não existe.
 *                             `instancias` traz as que existem — os nomes não
 *                             são segredo, é o que se escolhe ao criá-las.
 */
export type Conferencia =
  | { ok: true }
  | {
      ok: false
      motivo: 'servidor_fora' | 'token_recusado' | 'nao_e_a_api' | 'instancia_inexistente'
      instancias?: string[]
    }

/** O status de um GET com prazo. `0` = não respondeu. Mesma régua do `instalar.mjs`. */
export async function sondar(
  url: string,
  cabecalhos: Record<string, string>,
): Promise<{ status: number; corpo: unknown }> {
  try {
    // Sem seguir redirecionamento: a sondagem leva a credencial no cabeçalho.
    const r = await fetch(url, {
      headers: cabecalhos, redirect: 'error', signal: AbortSignal.timeout(8_000),
    })
    return { status: r.status, corpo: await r.json().catch(() => null) }
  } catch {
    return { status: 0, corpo: null }
  }
}

// ---------------------------------------------------------------------------
// A porta
// ---------------------------------------------------------------------------

export interface Ponte {
  /** `evolution` ou `uazapi`. É o valor da coluna `whatsapp_numeros.provedor`. */
  readonly nome: string

  /** As credenciais estão preenchidas? Sem elas, nada abaixo funciona. */
  configurada(): boolean

  /**
   * As credenciais abrem o servidor? É o botão "Verificar" do pop-up, e o que
   * a função confere antes de gravar um número.
   *
   * Existe à parte do `estadoDaConexao()` porque aquele junta tudo em
   * `indisponivel` — servidor fora e token recusado viram a mesma coisa, e
   * para quem está preenchendo o formulário são conselhos opostos: um manda
   * conferir o endereço, o outro manda copiar o token de novo.
   */
  conferir(): Promise<Conferencia>

  /**
   * Lê o que chegou no webhook.
   *
   * ⚠️ **Nunca aproveite o nome do perfil**, que as duas pontes mandam (a
   * Evolution em `pushName`, a uazapi em `senderName`). O perfil é o apelido
   * que a pessoa escolheu, não quem vai sentar na cadeira. O caso inteiro está
   * em `acharOuCriarLead`, no `whatsapp/index.ts`.
   */
  lerWebhook(corpo: Record<string, unknown>): Recebimento

  /** "digitando…" no topo da conversa. Cosmético: falhar não pode travar o envio. */
  digitando(numero: string, ms: number): Promise<void>

  /** Manda texto. Devolve o id da mensagem, que vira `id_externo`. */
  enviarTexto(numero: string, texto: string): Promise<string | null>

  /** Busca o arquivo pela referência que o `lerWebhook` desta mesma ponte montou. */
  baixarMidia(midia: Midia): Promise<{ base64: string; tipoMime: string } | null>

  /** A foto do perfil, para a tela. `null` é normal — muita gente esconde. */
  fotoDoPerfil(numero: string): Promise<string | null>

  estadoDaConexao(): Promise<Conexao>

  /** Começa o pareamento. Código de 8 dígitos quando há número; QR sempre que der. */
  iniciarConexao(numero?: string): Promise<{ codigo: string | null; qr: string | null } | null>

  desconectar(): Promise<boolean>

  /**
   * A configuração de webhook da ponte, para saber se ela avisa ESTA função.
   *
   * ⚠️ A URL volta **inteira, com o segredo dentro** quando ele viaja na query.
   * Ela nunca pode chegar na tela: só o veredito de `avaliarWebhook()` sai
   * daqui. Mostrar "webhook: https://…?segredo=abc" entregaria o segredo a
   * qualquer pessoa com login — o mesmo erro que os 4 dígitos da chave evitam.
   */
  webhook(): Promise<WebhookLido | null>

  /**
   * Aponta o webhook da ponte para `url`, com o segredo no lugar que ela
   * aceita — cabeçalho na Evolution, query na uazapi. `false` = recusou ou não
   * respondeu.
   *
   * ⚠️ A `url` já chega com `?n=<id do número>`. Quem acrescenta o segredo na
   * query tem que JUNTAR, não concatenar outro `?`.
   *
   * Era o passo 4.3 da instalação, feito à mão com um POST e um JSON: o único
   * que exigia saber programar. **Quem confirma que deu certo é a leitura de
   * volta (`webhook()`), não o 200 da escrita** — a rota faz as duas.
   *
   * ⚠️ Substitui o destino que estiver lá. Se outro sistema recebia as
   * mensagens desta instância, deixa de receber — e a tela avisa antes.
   */
  apontarWebhook(url: string, segredo: string): Promise<boolean>

}

/** Só dígitos. `5511987654321@s.whatsapp.net` e `5511987654321:41@s...` viram o mesmo. */
export function soDigitos(jid: string): string {
  return (jid ?? '').split('@')[0].split(':')[0].replace(/\D/g, '')
}

/** A resposta de quem não respondeu. As duas pontes caem aqui do mesmo jeito. */
export function foraDoAr(estado: Estado = 'indisponivel'): Conexao {
  return { estado, numero: null, perfil: null, foto: null }
}

// ---------------------------------------------------------------------------
// O webhook está apontado para cá?
//
// ── A TERCEIRA CONDIÇÃO ────────────────────────────────────────────────────
//
// Atender depende de três coisas: o agente ligado, o WhatsApp conectado e o
// webhook apontado para esta função. O card da Secretária aprendeu a segunda
// depois de 01/09 — antes disso afirmou "está atendendo" por horas com a ponte
// fora do ar.
//
// A terceira era o mesmo buraco. Com a sessão de pé e o webhook desligado, o
// card diz **"Conectado"**, em verde, e o paciente recebe silêncio: nada chega
// no banco, nada aparece em Conversas, a Letícia nunca fica sabendo. Painel que
// afirma o que não sabe é pior que painel vazio.
// ---------------------------------------------------------------------------

/** O que a ponte respondeu sobre o webhook dela. `null` = não deu para perguntar. */
export interface WebhookLido {
  url: string | null
  ativo: boolean
}

/**
 * - `apontado`     — está avisando esta função. **Nada aparece na tela.**
 * - `outro`        — tem webhook, mas para outro lugar. Para nós é igual a nenhum,
 *                    e é o caso mais provável de quem já usava a instância.
 * - `ausente`      — desligado ou sem URL.
 * - `desconhecido` — não deu para perguntar. A tela **cala a boca**: acusar um
 *                    problema que talvez não exista é o erro que estamos
 *                    tentando não repetir, ao contrário.
 */
export type VeredictoWebhook = 'apontado' | 'outro' | 'ausente' | 'desconhecido'

/**
 * A comparação mora aqui, e não dentro de cada ponte, para haver **uma** regra.
 *
 * Compara origem, caminho e o `n` — o número a que o endereço pertence. O
 * resto da query fica de fora: o segredo viaja nela em quem não aceita
 * cabeçalho customizado (é o caso da uazapi).
 *
 * ── O `n` IMPORTA ──────────────────────────────────────────────────────────
 *
 * Com vários números, "aponta para esta função" não basta: a instância da
 * recepção apontada com o `n` do comercial entrega as mensagens como se
 * fossem do comercial, e a resposta sai pelo número errado. Isso é `outro`.
 *
 * `semNumeroServe` é a exceção da v1: o webhook antigo não tinha `n`, e quem
 * o recebe é o número padrão (`numeroDoWebhook()`, em `pontes.ts`). Para ESSE
 * número, o endereço sem `n` continua sendo apontado — o aluno que atualizou
 * não precisa reapontar nada para continuar atendendo.
 */
export function avaliarWebhook(
  lido: WebhookLido | null,
  nossaUrl: string,
  semNumeroServe = false,
): VeredictoWebhook {
  if (!lido) return 'desconhecido'
  if (!lido.ativo || !lido.url) return 'ausente'
  try {
    const dele = new URL(lido.url)
    const nosso = new URL(nossaUrl)
    const caminho = (u: URL) => u.pathname.replace(/\/+$/, '')
    if (dele.origin !== nosso.origin || caminho(dele) !== caminho(nosso)) return 'outro'

    const numeroDele = dele.searchParams.get('n')
    if (numeroDele === nosso.searchParams.get('n')) return 'apontado'
    return !numeroDele && semNumeroServe ? 'apontado' : 'outro'
  } catch {
    // URL que nem parseia não está apontada para nós.
    return 'outro'
  }
}
