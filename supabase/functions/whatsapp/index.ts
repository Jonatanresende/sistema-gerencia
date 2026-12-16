/**
 * O cérebro da Letícia — recebe do WhatsApp, pensa, responde.
 *
 * Documentação: agente-ia/README.md
 *
 * AS ROTAS:
 *   POST /whatsapp?n=<número>      webhook de um número da empresa (WEBHOOK_SEGREDO)
 *   POST /whatsapp/follow-up       o cron manda retomar as conversas frias (WEBHOOK_SEGREDO)
 *   POST /whatsapp/enviar          envio manual do atendente (sessão)
 *   GET  /whatsapp/foto            foto de perfil de um número (sessão)
 *   GET  /whatsapp/numeros         os números da empresa, cada um com o seu estado (sessão;
 *                                  sem servidor, instância e 4 finais para quem não é admin)
 *   GET  /whatsapp/prompt-oficial  o prompt publicado, para a tela comparar (admin)
 *   GET  /whatsapp/chaves-ia       de cada fornecedor de IA: tem chave? de onde? 4 finais (admin)
 *   POST /whatsapp/chaves-ia/salvar    testa no fornecedor e guarda no Vault (admin)
 *   POST /whatsapp/chaves-ia/remover   tira do Vault; a secret, se houver, volta a valer (admin)
 *   POST /whatsapp/numeros/verificar    as credenciais abrem o servidor? não grava (admin)
 *   POST /whatsapp/numeros/adicionar    confere e cadastra um número (admin)
 *   POST /whatsapp/numeros/atualizar    apelido, atendente, credenciais (admin)
 *   POST /whatsapp/numeros/remover      tira o número do sistema (admin)
 *   POST /whatsapp/numeros/conectar     abre pareamento, devolve código ou QR (admin)
 *   POST /whatsapp/numeros/desconectar  encerra a sessão do WhatsApp (admin)
 *   POST /whatsapp/numeros/apontar-webhook  manda a ponte avisar esta função (admin)
 *   POST /whatsapp/apagar-pessoa   apaga TUDO de uma pessoa, mídia inclusive (admin)
 *   GET  /whatsapp/usuarios        os usuários, com e-mail e último acesso (admin)
 *   POST /whatsapp/usuarios/criar      cria já confirmado; devolve a senha UMA vez (admin)
 *   POST /whatsapp/usuarios/funcao     administrador ou atendente (admin)
 *   POST /whatsapp/usuarios/desativar  corta o acesso na hora e bloqueia o login (admin)
 *   POST /whatsapp/usuarios/reativar   o contrário (admin)
 *   POST /whatsapp/usuarios/nova-senha gera outra; devolve UMA vez (admin)
 *
 *   (sessão) = login válido e usuário ativo; (admin) = isso, e administrador.
 *   Ver `exigirSessao()` e `exigirAdmin()`, e a migração 0038.
 *
 * PUBLICADA COM `--no-verify-jwt`, igual à `agenda/`: quem chama é a ponte,
 * que não tem sessão do Supabase. A autenticação é nossa. Reimplantar no padrão
 * derruba o webhook com um 401 que nem chega no nosso código.
 *
 * O WEBHOOK RESPONDE 200 NA HORA e faz o trabalho em segundo plano. A ponte
 * reenvia o que demora — e reenvio vira mensagem duplicada, ou pior, resposta
 * duplicada. Guardar a mensagem é rápido; pensar não.
 */

import {
  rpc, selecionar, inserir, atualizar, subirMidia,
  apagar, listarMidias, apagarMidias,
} from '../_shared/db.ts'
import {
  conversar, transcrever, descreverImagem, type MensagemLLM,
  estadoDasChaves, testarChave, gravarChave, apagarChave, ehFornecedorIA,
} from '../_shared/llm.ts'
import { registrarUso } from '../_shared/gastos.ts'
import { montarPrompt, montarFicha, quando } from '../_shared/prompt.ts'
import { PROMPT_OFICIAL } from '../_shared/prompt-oficial.ts'
import { ferramentasCom, executar, type Contexto } from '../_shared/ferramentas.ts'
import {
  carregarNumeros, numeroDoWebhook, numeroDaConversa, numeroPorId,
  ponteDo, pontePor, provedorExiste, servidorPermitido, type Numero,
} from '../_shared/pontes.ts'
import { avaliarWebhook, semBarraNoFim, type Credenciais } from '../_shared/whatsapp.ts'
import {
  gerarSenha, ehFuncao, listarDoAuth, criarNoAuth, trocarSenhaNoAuth, bloquearNoAuth,
  type Funcao,
} from '../_shared/usuarios.ts'
import type { MensagemRecebida, Ponte } from '../_shared/whatsapp.ts'

const SEGREDO = Deno.env.get('WEBHOOK_SEGREDO') ?? ''
const URL_SUPABASE = Deno.env.get('SUPABASE_URL')!

/** O endereço desta função. */
const NOSSA_URL = `${URL_SUPABASE}/functions/v1/whatsapp`

/**
 * Para onde o webhook de UM número tem que apontar: esta função, com o `n`.
 *
 * O `n` é o que diz quem recebeu — e, portanto, qual ponte lê o corpo e por
 * qual número a resposta sai. Ver o cabeçalho de `_shared/whatsapp.ts`.
 */
function urlDoNumero(id: string): string {
  return `${NOSSA_URL}?n=${id}`
}

/**
 * Quanto esperamos o paciente terminar de escrever.
 *
 * O relógio **reinicia a cada mensagem dele**: quem manda cinco seguidas recebe
 * uma resposta só, doze segundos depois da última — como uma pessoa faria.
 */
const ESPERA_MS = 12_000

/**
 * Quando o "digitando…" acende, contado da última mensagem do paciente.
 *
 * A espera inteira em silêncio era tempo em que a tela dele não dava sinal
 * nenhum de que a mensagem tinha chegado. Acendendo aos oito, os quatro
 * segundos que sobram viram atenção visível em vez de vazio.
 *
 * **Oito, e não zero:** aceso na hora, ele apareceria também nas execuções que
 * vão morrer caladas — a cada mensagem de quem escreve picotado. "Digitando…"
 * que pisca e some sem resposta é pior que tela parada.
 */
const ESPERA_ATE_DIGITANDO_MS = 8_000

/** Teto de idas e voltas com as ferramentas numa mesma resposta. */
const MAX_VOLTAS = 6

/**
 * Quantas mensagens da conversa vão para o modelo.
 *
 * **Cada balão conta uma linha**, e ela responde em 2 ou 3 — então 50 mensagens
 * são umas 16 trocas, não 50. O que passar disso a Letícia não enxerga mais: a
 * memória longa dela é a ficha (`montarFicha`), não esta janela.
 */
const HISTORICO = 50

const FUSO_PADRAO = 'America/Sao_Paulo'

/**
 * Quantos follow-ups uma rodada do cron envia.
 *
 * O cron bate de minuto em minuto, então a fila que sobrar volta na batida
 * seguinte. O teto existe para o dia em que alguém ligar o follow-up num banco
 * com dois mil leads calados: sem ele, seriam dois mil pedidos ao modelo e dois
 * mil disparos de WhatsApp no mesmo minuto — que é o retrato do que faz um
 * número ser bloqueado.
 */
const MAX_FOLLOWUPS = 20

interface Lead {
  id: string
  nome_lead: string | null
  agente_pausado: boolean
  status: string
  procedimento_interesse: string | null
  resumo_conversa: string | null
}

/** As colunas do lead que a ficha do prompt precisa. Uma consulta só. */
const CAMPOS_LEAD =
  'id,nome_lead,agente_pausado,status,procedimento_interesse,resumo_conversa'

interface Mensagem {
  id: string
  autor: string
  tipo: string
  conteudo: string | null
  criada_em: string
}

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

/**
 * A ponte chama de servidor para servidor e não liga para CORS. A TELA
 * chama do navegador — e sem estes cabeçalhos o preflight barra antes de a
 * requisição existir, com um erro que não aparece no log da função.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-segredo',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const url = new URL(req.url)
  const rota = url.pathname.replace(/^\/whatsapp/, '').replace(/\/+$/, '')

  try {
    if (req.method === 'POST' && rota === '/follow-up') return await rotaFollowUp(req)
    if (req.method === 'POST' && rota === '/enviar') return await rotaEnviar(req)
    if (req.method === 'GET' && rota === '/prompt-oficial') return await rotaPromptOficial(req)
    if (req.method === 'GET' && rota === '/foto') return await rotaFoto(req)
    if (req.method === 'GET' && rota === '/chaves-ia') return await rotaChavesIA(req)
    if (req.method === 'POST' && rota === '/chaves-ia/salvar') return await rotaSalvarChaveIA(req)
    if (req.method === 'POST' && rota === '/chaves-ia/remover') return await rotaRemoverChaveIA(req)
    if (req.method === 'GET' && rota === '/numeros') return await rotaNumeros(req)
    if (req.method === 'POST' && rota === '/numeros/verificar') return await rotaVerificar(req)
    if (req.method === 'POST' && rota === '/numeros/adicionar') return await rotaAdicionar(req)
    if (req.method === 'POST' && rota === '/numeros/atualizar') return await rotaAtualizar(req)
    if (req.method === 'POST' && rota === '/numeros/remover') return await rotaRemover(req)
    if (req.method === 'POST' && rota === '/numeros/conectar') return await rotaConectar(req)
    if (req.method === 'POST' && rota === '/numeros/desconectar') return await rotaDesconectar(req)
    if (req.method === 'POST' && rota === '/numeros/apontar-webhook') return await rotaApontarWebhook(req)
    if (req.method === 'POST' && rota === '/apagar-pessoa') return await rotaApagarPessoa(req)
    if (req.method === 'GET' && rota === '/usuarios') return await rotaUsuarios(req)
    if (req.method === 'POST' && rota === '/usuarios/criar') return await rotaCriarUsuario(req)
    if (req.method === 'POST' && rota === '/usuarios/funcao') return await rotaFuncaoDoUsuario(req)
    if (req.method === 'POST' && rota === '/usuarios/desativar') return await rotaAtivoDoUsuario(req, false)
    if (req.method === 'POST' && rota === '/usuarios/reativar') return await rotaAtivoDoUsuario(req, true)
    if (req.method === 'POST' && rota === '/usuarios/nova-senha') return await rotaNovaSenha(req)
    if (req.method === 'POST' && (rota === '' || rota === '/')) return await rotaWebhook(req)
    return json({ ok: false, motivo: 'rota_desconhecida' }, 404)
  } catch (e) {
    console.error('erro na entrada:', e)
    return json({ ok: false, motivo: 'erro_interno' }, 500)
  }
})

// ---------------------------------------------------------------------------
// Webhook de um número (Evolution ou uazapi — ver `_shared/whatsapp.ts`)
// ---------------------------------------------------------------------------

async function rotaWebhook(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const enviado = req.headers.get('x-webhook-segredo') ?? url.searchParams.get('segredo') ?? ''
  if (!SEGREDO || enviado !== SEGREDO) {
    return json({ ok: false, motivo: 'nao_autorizado' }, 401)
  }

  const corpo = await req.json().catch(() => null)
  if (!corpo) return json({ ok: true, ignorado: 'corpo_invalido' })

  // Quem recebeu é o número do `n` — e quem lê o corpo é a ponte DELE. Sem
  // `n`, é o webhook da v1, e vai para o número padrão. Com um `n` que não
  // existe mais (o número foi removido da tela, mas a instância continua
  // apontada para cá), a mensagem é descartada: responder por um número
  // qualquer seria responder por quem o cliente não procurou.
  const n = url.searchParams.get('n')
  const numero = await numeroDoWebhook(n)
  if (!numero) {
    console.log(`webhook ignorado: número desconhecido (n=${n ?? 'nenhum'})`)
    return json({ ok: true, ignorado: 'numero_desconhecido' })
  }

  const ponte = ponteDo(numero)
  const lido = ponte.lerWebhook(corpo)

  if (lido.tipo === 'ignorar') {
    // Com motivo, sempre. A ferida recorrente deste projeto é o silêncio:
    // mensagem enviada, nenhuma resposta, nada no banco, nada no log.
    console.log(`webhook ignorado (${ponte.nome}, ${numero.apelido}): ${lido.motivo}`)
    return json({ ok: true, ignorado: lido.motivo })
  }

  const recebida = lido.mensagem
  const lead = await acharOuCriarLead(recebida.whatsapp)

  const criadas = await inserir<{ id: string }>('mensagens_whatsapp', {
    lead_id: lead.id,
    numero_id: numero.id,
    autor: 'paciente',
    tipo: recebida.tipo,
    conteudo: recebida.texto,
    id_externo: recebida.idExterno,
    lida: false,
  }, true)

  // Vazio = `id_externo` repetido: a ponte reenviou. Já tratamos.
  if (!criadas.length) return json({ ok: true, ignorado: 'duplicada' })

  const mensagemId = criadas[0].id

  // A partir daqui é demorado — o webhook não espera.
  emSegundoPlano(processar(ponte, numero, lead, mensagemId, recebida))

  return json({ ok: true })
}

// ---------------------------------------------------------------------------
// O trabalho pesado
// ---------------------------------------------------------------------------

async function processar(
  ponte: Ponte,
  numero: Numero,
  lead: Lead,
  mensagemId: string,
  recebida: MensagemRecebida,
): Promise<void> {
  const whatsapp = recebida.whatsapp

  // ---- Mídia: baixar, guardar e virar texto -------------------------------
  //
  // As duas mídias que a Letícia entende terminam no mesmo lugar: uma linha de
  // texto no `conteudo` da mensagem. O áudio pelo Whisper, a foto pelo
  // descritor. Nada de imagem viaja daqui para a frente.
  if (recebida.midia) {
    const midia = await ponte.baixarMidia(recebida.midia)
    if (midia) {
      const bytes = Uint8Array.from(atob(midia.base64), (c) => c.charCodeAt(0))
      const extensao = (midia.tipoMime.split('/')[1] ?? 'bin').split(';')[0]
      const caminho = `${lead.id}/${mensagemId}.${extensao}`

      try {
        await subirMidia(caminho, bytes, midia.tipoMime)
        await atualizar('mensagens_whatsapp', `id=eq.${mensagemId}`, { midia_url: caminho })
      } catch (e) {
        console.error('storage:', e)
      }

      if (recebida.tipo === 'audio') {
        const texto = await transcrever(bytes, midia.tipoMime)
        await atualizar('mensagens_whatsapp', `id=eq.${mensagemId}`, {
          conteudo: texto ?? '[áudio que não consegui entender]',
        })
      } else if (recebida.tipo === 'imagem') {
        // O gasto vai em segundo plano: gravar nunca atrasa nem derruba a resposta.
        const descricao = await descreverImagem(midia.base64, midia.tipoMime, (uso) => {
          emSegundoPlano(registrarUso(uso, 'foto', lead.id, numero.id))
        })
        await atualizar('mensagens_whatsapp', `id=eq.${mensagemId}`, {
          conteudo: descricao ?? 'não consegui abrir esta foto',
        })
      }
    } else {
      // O DOWNLOAD FALHOU, E ISSO PRECISA VIRAR TEXTO.
      //
      // Sem esta linha o `conteudo` fica nulo, e o histórico mostra só
      // "[foto enviada]" — uma foto que, para o modelo, existe e não diz
      // nada. Foi o que aconteceu na estreia da uazapi: ela agradeceu a foto,
      // disse "imagino que isso esteja te incomodando" e recusou o
      // diagnóstico de uma imagem que nunca chegou até ela.
      //
      // Falha de mídia tem que chegar ao modelo como falha. Ele sabe pedir de
      // novo; o que ele não sabe é adivinhar que está cego.
      //
      // ⚠️ As frases são **contrato com o `prompt.md`**, que tem uma resposta
      // própria para cada uma. Mudar o texto aqui sem mudar lá devolve o
      // sintoma: ela volta a improvisar sobre o que não recebeu.
      console.error(`midia nao baixada: ${recebida.tipo} de ${whatsapp}`)
      const aviso = recebida.tipo === 'audio'
        ? '[áudio que não consegui abrir]'
        : recebida.tipo === 'imagem'
        ? 'não consegui abrir esta foto'
        : null
      if (aviso) {
        await atualizar('mensagens_whatsapp', `id=eq.${mensagemId}`, { conteudo: aviso })
      }
    }
  }

  // ---- O número da equipe -----------------------------------------------
  //
  // Com a atendente desligada neste número, a mensagem já está guardada (e a
  // mídia, transcrita, que serve à equipe do mesmo jeito), e o trabalho dela
  // acaba aqui — antes da espera, para nem acender o "digitando…".
  if (!numero.atendente_ativa) return

  // ---- A espera, em duas etapas ------------------------------------------
  //
  // Quem manda mensagem picotada acorda uma execução por mensagem, e todas
  // dormem. Ao acordar, cada uma pergunta se chegou coisa mais nova: se chegou,
  // some calada, e a mais nova responde por todas. É o que evita três respostas
  // para "oi", "tudo bem?", "queria saber do clareamento".
  //
  // O horário é lido UMA vez, antes de dormir: as duas conferências comparam
  // contra o mesmo marco, e é uma consulta a menos.
  const chegouEm = await criadaEm(mensagemId)

  await new Promise((r) => setTimeout(r, ESPERA_ATE_DIGITANDO_MS))
  if (await chegouMaisNova(lead.id, mensagemId, chegouEm)) return

  // Oito segundos calado: daqui em diante é provável que seja esta execução a
  // responder, e o "digitando…" acende. Cosmético de propósito — `digitando`
  // engole o próprio erro, e a resposta sai igual se a presença não aparecer.
  const resto = ESPERA_MS - ESPERA_ATE_DIGITANDO_MS
  await ponte.digitando(whatsapp, resto)
  await new Promise((r) => setTimeout(r, resto))

  // A segunda conferência não é zelo: quem escreveu no meio do "digitando…"
  // tem execução própria, que responderá por todas. Sem ela, seriam duas.
  if (await chegouMaisNova(lead.id, mensagemId, chegouEm)) return

  // ---- As duas travas ----------------------------------------------------
  const atual = await selecionar<Lead>(
    `crm_clinica?select=${CAMPOS_LEAD}&id=eq.${lead.id}&limit=1`,
  )
  if (atual[0]?.agente_pausado) return

  const podeResponder = await rpc<boolean | null>('agente_deve_responder', {
    p_whatsapp: whatsapp,
  })
  if (podeResponder !== true) return

  // ---- Pensar ------------------------------------------------------------
  const cfg = await selecionar<{ modelo: string; prompt: string | null; nome_agente: string }>(
    'configuracoes_agente?select=modelo,prompt,nome_agente&limit=1',
  )
  const clinica = await selecionar<{ fuso_horario: string | null }>(
    'configuracoes_clinica?select=fuso_horario&limit=1',
  )
  const fuso = clinica[0]?.fuso_horario || FUSO_PADRAO

  // A ficha sai do lead RECÉM-LIDO (`atual`), não do que chegou no começo da
  // execução: nos 8 segundos de espera a Letícia pode ter gravado o nome.
  const ficha = await montarFicha(lead.id, atual[0] ?? lead, fuso)
  const sistema = await montarPrompt(cfg[0]?.prompt, ficha, cfg[0]?.nome_agente)
  const mensagens = await montarHistorico(lead.id)
  const ctx: Contexto = { leadId: lead.id, whatsapp, fuso }

  // O CATÁLOGO ENTRA NO SCHEMA DAS FERRAMENTAS, e não só no texto do prompt.
  //
  // Assim o modelo não consegue escrever "lente pro dente": o `enum` do JSON
  // Schema restringe a saída aos nomes cadastrados. É o que faz "qual o
  // procedimento mais procurado?" ter resposta.
  //
  // Lido a cada mensagem, e de propósito: uma lista fixa envelheceria no dia em
  // que a clínica cadastrasse mais um, e o sintoma seria a Letícia não
  // conseguir marcar algo que está na tela dela.
  const catalogo = await selecionar<{ nome: string }>(
    'servicos_clinica?select=nome&ativo=is.true&order=nome',
  )
  const ferramentas = ferramentasCom(catalogo.map((s) => s.nome))

  let resposta = ''
  // O último texto que veio JUNTO com uma ferramenta. Visto em 27/10/2026 com
  // o Claude Haiku 5.5: ele escreveu a resposta inteira na mesma volta do
  // `atualizar_ficha`, e a volta seguinte saiu com 1 token — já tinha dito
  // tudo. Volta final sem texto, sem isto, é a pessoa sem resposta nenhuma.
  let textoDeAntes = ''
  for (let volta = 0; volta < MAX_VOLTAS; volta++) {
    const r = await conversar({
      modelo: cfg[0]?.modelo ?? 'gpt-6-luna',
      sistema,
      mensagens,
      ferramentas,
    })
    // Uma linha por chamada, e não por mensagem: cada volta com ferramenta
    // reenvia o prompt inteiro, e é isso que pesa na conta (ver `gastos.ts`).
    emSegundoPlano(registrarUso(r.uso, 'resposta', lead.id, numero.id))

    if (!r.chamadas.length) {
      resposta = r.texto.trim() ? r.texto : textoDeAntes
      break
    }
    if (r.texto.trim()) textoDeAntes = r.texto

    mensagens.push({
      papel: 'assistant', conteudo: r.texto, chamadas: r.chamadas,
      blocosAnthropic: r.blocosAnthropic,
      raciocinioOpenRouter: r.raciocinioOpenRouter,
    })
    for (const c of r.chamadas) {
      const saida = await executar(c.nome, c.argumentos, ctx)
      mensagens.push({
        papel: 'ferramenta',
        chamadaId: c.id,
        conteudo: JSON.stringify(saida),
      })
    }
  }

  if (!resposta.trim()) return

  // ---- Falar -------------------------------------------------------------
  // O prompt pede 2 ou 3 mensagens curtas separadas por linha em branco. Aqui
  // elas viram mensagens de verdade — uma pessoa não manda um bloco só.
  const partes = resposta.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).slice(0, 4)

  for (const parte of partes) {
    // Uns 45 caracteres por segundo, entre 1,2s e 5s. Resposta instantânea é a
    // coisa que mais denuncia que não tem gente do outro lado.
    const pausa = Math.min(5000, Math.max(1200, parte.length * 22))
    await ponte.digitando(whatsapp, pausa)
    await new Promise((r) => setTimeout(r, pausa))

    let idExterno: string | null = null
    try {
      idExterno = await ponte.enviarTexto(whatsapp, parte)
    } catch (e) {
      console.error('envio:', e)
      break
    }

    await inserir('mensagens_whatsapp', {
      lead_id: lead.id,
      numero_id: numero.id,
      autor: 'agente',
      tipo: 'texto',
      conteudo: parte,
      id_externo: idExterno,
      lida: true,
    }, true)
  }

  // O lead saiu de "chegou" para "está conversando". Só avança daí — quem
  // passou de `conversando` já foi movido por outra coisa (agendou, cancelou),
  // e voltar seria mentir para o Kanban.
  try {
    await atualizar(
      'crm_clinica',
      `id=eq.${lead.id}&status=eq.iniciou_conversa`,
      { status: 'conversando' },
    )
  } catch (e) {
    console.error('status:', e)
  }
}

// ---------------------------------------------------------------------------
// Follow-up: voltar a falar quando a conversa esfria
//
// Esta é a única rota em que a agente fala sem ninguém ter escrito. Quem a
// acorda é o `pg_cron`, de minuto em minuto, pela `disparar_followups()`
// (migração 0030) — e ele só bate na porta quando há fila.
//
// ⚠️ A POLÍTICA NÃO MORA AQUI. Quem decide quem recebe, de qual etapa e sob
// quais travas é a `followups_pendentes()`, no banco. Esta rota executa a
// lista que vier — é o que permite mudar a regra sem republicar a função.
// ---------------------------------------------------------------------------

interface Pendente {
  lead_id: string
  whatsapp: string
  nome: string | null
  etapa: number
  minutos_calado: number
}

async function rotaFollowUp(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const enviado = req.headers.get('x-webhook-segredo') ?? url.searchParams.get('segredo') ?? ''
  if (!SEGREDO || enviado !== SEGREDO) {
    return json({ ok: false, motivo: 'nao_autorizado' }, 401)
  }

  const fila = (await rpc<Pendente[]>('followups_pendentes', {})).slice(0, MAX_FOLLOWUPS)
  if (!fila.length) return json({ ok: true, enviados: 0 })

  // A RESERVA É SÍNCRONA, E ISSO NÃO É DETALHE.
  //
  // O cron bate a cada minuto; gerar o texto e enviar leva segundos. Se a
  // reserva ficasse no trabalho de fundo, a batida seguinte leria a mesma fila
  // e a pessoa receberia o mesmo toque duas vezes. Gravando a linha antes de
  // responder 200, a segunda batida já não enxerga ninguém.
  const reservados: { pendente: Pendente; reservaId: string }[] = []
  for (const pendente of fila) {
    try {
      const linhas = await inserir<{ id: string }>('agente_followups', {
        lead_id: pendente.lead_id,
        etapa: pendente.etapa,
      })
      if (linhas.length) reservados.push({ pendente, reservaId: linhas[0].id })
    } catch (e) {
      console.error('reservar follow-up:', e)
    }
  }

  const trabalho = (async () => {
    for (const { pendente, reservaId } of reservados) {
      try {
        await mandarFollowUp(pendente, reservaId)
      } catch (e) {
        // A reserva sai junto: sem isso, um erro de rede tiraria a pessoa da
        // fila para sempre sem que ela tivesse recebido nada.
        console.error(`follow-up etapa ${pendente.etapa} de ${pendente.lead_id}:`, e)
        await apagar('agente_followups', `id=eq.${reservaId}`).catch(() => {})
      }
    }
  })()
  emSegundoPlano(trabalho)

  return json({ ok: true, enviados: reservados.length })
}

/** "12 minutos", "3 horas", "2 dias" — como a instrução conta o silêncio. */
function silencio(minutos: number): string {
  if (minutos < 90) return `${minutos} minutos`
  const horas = Math.round(minutos / 60)
  if (horas < 36) return `${horas} horas`
  return `${Math.round(horas / 24)} dias`
}

/**
 * A instrução que transforma a agente de quem responde em quem retoma.
 *
 * ELA VAI NO FIM DO PROMPT, e não no `prompt.md`. Duas razões: o `prompt.md`
 * tem contrato conferido (`npm run prompt` valida seções e marcadores), e este
 * texto só existe em uma das duas situações em que ela fala. Prompt que
 * descreve uma situação que não está acontecendo é ruído em toda mensagem.
 */
function instrucaoDeFollowUp(etapa: number, minutos: number, oQueAconteceu: string[]): string {
  const comum = [
    '',
    '',
    '# AGORA: VOCÊ ESTÁ RETOMANDO A CONVERSA',
    '',
    `A pessoa parou de responder faz ${silencio(minutos)}. A última mensagem da`,
    'conversa foi SUA. Ninguém pediu nada agora: quem está te acordando é o',
    'relógio do sistema.',
    '',
    'Escreva UMA mensagem curta, de no máximo 25 palavras, que:',
    '',
    '-   Retoma de onde a conversa parou, citando o que ELA falou. Se você não',
    '    tem nada concreto para citar, faça uma pergunta simples sobre o que ela',
    '    procurava.',
    '-   Não repete, com outras palavras, o que você já disse na última mensagem.',
    '-   Termina com uma pergunta fácil de responder.',
    '',
    'Nunca cobre, nunca pressione, e nunca peça desculpa por estar escrevendo.',
    'Nunca diga que ficou esperando, que a mensagem é automática, nem use as',
    'palavras "follow-up", "sistema", "lembrete" ou "retomando".',
    'Não ofereça serviço que ela não pediu, e não invente horário.',
    '',
    'Responda só com o texto da mensagem. Não use ferramenta nenhuma, e não',
    'escreva duas mensagens: uma só.',
  ]

  const fecho = etapa === 1
    ? [
        '',
        'É o primeiro toque, poucos minutos depois. O tom é o de quem continua na',
        'mesma conversa, não o de quem volta depois de um tempo.',
      ]
    : [
        '',
        'Já passou um dia, e esta é a ÚLTIMA vez que você escreve por conta',
        'própria: se ela não responder, ninguém volta a procurá-la. Deixe a porta',
        'aberta sem despedida dramática, e sem dizer que é a última tentativa.',
      ]

  return [...comum, ...oQueAconteceu, ...fecho].join('\n')
}

/**
 * O que aconteceu com o agendamento desta pessoa — e o que fazer com isso.
 *
 * ⚠️ CANCELAR NÃO É DIZER "NÃO QUERO MAIS". Sem esta explicação, o modelo lê
 * "cancelado" no histórico e escreve um follow-up genérico, do tipo "posso
 * ajudar em algo?" — desperdiçando a única informação que torna esse toque o
 * mais valioso de todos: a pessoa quis, escolheu dia e hora, e desmarcou. Quem
 * cancela é quem está mais perto de remarcar.
 *
 * Fica só no follow-up, e não na ficha (`montarFicha`), de propósito: as frases
 * da ficha são contrato com o `prompt.md` e são cobradas em toda mensagem de
 * toda conversa. Aqui a informação só é lida quando ela vai, de fato, retomar.
 */
async function oQueAconteceuComOAgendamento(leadId: string, fuso: string): Promise<string[]> {
  const consultas = await selecionar<{ procedimento: string; data_consulta: string; status: string }>(
    `consultas?select=procedimento,data_consulta,status&lead_id=eq.${leadId}` +
    `&order=data_consulta.desc&limit=1`,
  )
  const ultima = consultas[0]
  if (!ultima) return []

  if (ultima.status === 'cancelada') {
    return [
      '',
      `Ela chegou a marcar ${ultima.procedimento} para ${quando(ultima.data_consulta, fuso)}`,
      'e depois cancelou.',
      '',
      '**Cancelar não é dizer "não quero mais".** Ela quis, escolheu dia e hora,',
      'e desmarcou — quase sempre porque o horário deixou de servir. Trate como',
      'alguém que ainda quer resolver: retome pelo assunto dela e abra espaço',
      'para um horário novo. Nunca pergunte por que cancelou, nunca peça',
      'explicação, e não trate o cancelamento como um problema.',
    ]
  }

  if (ultima.status === 'faltou') {
    return [
      '',
      `Ela tinha ${ultima.procedimento} marcado para ${quando(ultima.data_consulta, fuso)}`,
      'e não apareceu.',
      '',
      'Não cobre a falta, não diga que ela faltou e não peça explicação. Fale',
      'como quem quer remarcar, e nada mais.',
    ]
  }

  return []
}

async function mandarFollowUp(pendente: Pendente, reservaId: string): Promise<void> {
  // ELA RESPONDEU NO MEIO DO CAMINHO?
  //
  // Entre a reserva e o envio passam segundos — o suficiente para a pessoa
  // escrever. Sem esta conferência, ela receberia um "ainda está aí?" logo
  // depois de ter falado, que é a cara de um robô que não lê. É a mesma
  // pergunta que `chegouMaisNova` faz na espera do webhook, pelo mesmo motivo.
  //
  // A reserva sai junto: o registro é do que FOI enviado, e nada foi. E o
  // ciclo se rearma sozinho, porque a mensagem nova empurra `ultima_do_lead`
  // para frente.
  const ultimas = await selecionar<{ autor: string }>(
    `mensagens_whatsapp?select=autor&lead_id=eq.${pendente.lead_id}` +
    `&order=criada_em.desc&limit=1`,
  )
  if (ultimas[0]?.autor === 'paciente') {
    await apagar('agente_followups', `id=eq.${reservaId}`)
    console.log(`follow-up cancelado: ${pendente.lead_id} respondeu antes do envio`)
    return
  }

  const leads = await selecionar<Lead>(
    `crm_clinica?select=${CAMPOS_LEAD}&id=eq.${pendente.lead_id}&limit=1`,
  )
  const lead = leads[0]
  if (!lead) throw new Error('lead sumiu entre a fila e o envio')

  const cfg = await selecionar<{ modelo: string; prompt: string | null; nome_agente: string }>(
    'configuracoes_agente?select=modelo,prompt,nome_agente&limit=1',
  )
  const clinica = await selecionar<{ fuso_horario: string | null }>(
    'configuracoes_clinica?select=fuso_horario&limit=1',
  )
  const fuso = clinica[0]?.fuso_horario || FUSO_PADRAO

  const ficha = await montarFicha(lead.id, lead, fuso)
  const sistema = (await montarPrompt(cfg[0]?.prompt, ficha, cfg[0]?.nome_agente)) +
    instrucaoDeFollowUp(
      pendente.etapa,
      pendente.minutos_calado,
      await oQueAconteceuComOAgendamento(lead.id, fuso),
    )

  // SEM FERRAMENTA NENHUMA, de propósito. Um follow-up não marca, não cancela e
  // não grava ficha: ele só chama de volta. Com as ferramentas na mesa, o
  // modelo tenta "adiantar" o agendamento de quem nunca confirmou nada.
  const r = await conversar({
    modelo: cfg[0]?.modelo ?? 'gpt-6-luna',
    sistema,
    mensagens: await montarHistorico(lead.id),
    ferramentas: [],
  })
  // O gasto vai antes de qualquer coisa que possa falhar: a chamada já foi
  // cobrada, saia a mensagem ou não. O número é o da conversa, o mesmo do envio.
  const usoFollowUp = r.uso
  emSegundoPlano(
    numeroDaConversa(lead.id)
      .catch(() => null)
      .then((n) => registrarUso(usoFollowUp, 'follow_up', lead.id, n?.id ?? null)),
  )

  // A agente é instruída a mandar uma só; se vier mais, vale a primeira.
  const texto = r.texto.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)[0] ?? ''
  if (!texto) throw new Error('o modelo devolveu texto vazio')

  // Pelo número da conversa — o da última mensagem dela. A `followups_pendentes`
  // já tirou da fila quem conversa por um número com a atendente desligada.
  const numero = await numeroDaConversa(lead.id)
  if (!numero) throw new Error('nenhum número de WhatsApp cadastrado')
  const ponte = ponteDo(numero)

  const pausa = Math.min(5000, Math.max(1200, texto.length * 22))
  await ponte.digitando(pendente.whatsapp, pausa)
  await new Promise((espere) => setTimeout(espere, pausa))

  const idExterno = await ponte.enviarTexto(pendente.whatsapp, texto)

  await inserir('mensagens_whatsapp', {
    lead_id: lead.id,
    numero_id: numero.id,
    autor: 'agente',
    tipo: 'texto',
    conteudo: texto,
    id_externo: idExterno,
    lida: true,
  }, true)

  // O texto fica gravado na reserva: é como se lê depois se a mensagem que o
  // modelo escreveu naquele momento ficou boa.
  await atualizar('agente_followups', `id=eq.${reservaId}`, { texto })

  // ---- O Kanban -----------------------------------------------------------
  //
  // As colunas "Follow-up 1" e "Follow-up 2" existem desde a migração 0001 e
  // nunca receberam ninguém: não havia o que movesse um lead para lá. Agora há.
  //
  // ⚠️ SÓ AVANÇA DE ONDE FAZ SENTIDO, e o filtro é a parte importante desta
  // linha. Quem está em `consulta_realizada` ou `paciente_recorrente` aparece
  // na tela Clientes (ver README, "Status do funil"): mover essa pessoa para
  // `follow_up_1_feito` a arrancaria de Clientes e a jogaria em Leads, semanas
  // depois de ela ter virado cliente.
  //
  // `consulta_cancelada` ENTRA na lista. Quem cancelou continua sendo lead — o
  // cancelamento não é uma saída do funil, é um passo dentro dele —, e ver o
  // card em "Follow-up" é como a equipe descobre que aquele cancelamento já foi
  // perseguido. O cancelamento em si não se perde: fica no agendamento, na
  // conversa e em `agente_followups`.
  const deOnde = pendente.etapa === 1
    ? 'iniciou_conversa,conversando,consulta_cancelada'
    : 'iniciou_conversa,conversando,consulta_cancelada,follow_up_1_feito'

  try {
    await atualizar(
      'crm_clinica',
      `id=eq.${lead.id}&status=in.(${deOnde})`,
      { status: `follow_up_${pendente.etapa}_feito` },
    )
  } catch (e) {
    console.error('status do follow-up:', e)
  }

  console.log(`follow-up etapa ${pendente.etapa} enviado para ${lead.id}`)
}

// ---------------------------------------------------------------------------
// O prompt oficial, para a aba "Agente de IA" mostrar e deixar editar
//
// Ele mora embutido na função (gerado de agente-ia/prompt.md), e a tela não
// enxerga o repositório. Sem esta rota, o botão "carregar o oficial" teria que
// guardar uma segunda cópia do texto no front — e as duas divergiriam.
// ---------------------------------------------------------------------------

async function rotaPromptOficial(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario
  return json({ ok: true, prompt: PROMPT_OFICIAL })
}

/**
 * A foto de perfil de um número, para a tela Conversas.
 *
 * PRECISA PASSAR PELA FUNÇÃO. A chave da ponte é de servidor: pedir a foto
 * direto do navegador exigiria mandar a chave para o bundle, e quem tem essa
 * chave manda mensagem por aquele WhatsApp.
 *
 * Responde 200 com `url: null` quando não há foto — a maioria dos casos, porque
 * muita gente esconde a foto. Isso não é erro, e a tela mostra a inicial.
 */
async function rotaFoto(req: Request): Promise<Response> {
  const usuario = await exigirSessao(req)
  if (usuario instanceof Response) return usuario

  const numero = (new URL(req.url).searchParams.get('whatsapp') ?? '').replace(/\D/g, '')
  if (!numero) return json({ ok: false, motivo: 'sem_numero' }, 400)

  // Por qualquer número cadastrado: a foto é da pessoa, e todo número a vê
  // igual. O primeiro que devolver serve.
  for (const n of await carregarNumeros()) {
    const url = await ponteDo(n).fotoDoPerfil(numero)
    if (url) return json({ ok: true, url })
  }
  return json({ ok: true, url: null })
}

// ---------------------------------------------------------------------------
// As chaves de IA — para a aba "Chaves de IA" e o seletor de modelo
//
// A chave é de servidor: quem a tem gasta na conta de IA da empresa. Por isso
// a tela nunca a lê de volta. Ela MANDA a chave uma vez, em `/chaves-ia/salvar`,
// e daqui ela vai para o fornecedor (o teste) e para o Vault. O que volta é a
// identificação: se existe, de onde vem e os 4 últimos caracteres.
//
// Nada é gravado sem o fornecedor aceitar antes. Chave errada vira frase no
// cartão.
//
// ⚠️ O corpo destes pedidos tem a chave dentro: nenhum `console` aqui recebe o
// pedido, nem o erro de quem o leu.
// ---------------------------------------------------------------------------

/** Chave de API não tem espaço e não tem 2 mil caracteres. Barra colagem errada. */
function formatoDeChave(chave: string): boolean {
  return chave.length >= 20 && chave.length <= 500 && !/\s/.test(chave)
}

/**
 * O estado de cada chave.
 *
 * Os campos soltos (`openai: true`) são da tela da v1, que só sabia ler
 * sim ou não. Ficam enquanto alguém puder estar com a página antiga aberta.
 */
async function respostaDasChaves(): Promise<Response> {
  const chaves = await estadoDasChaves()
  return json({
    ok: true,
    chaves,
    openai: chaves.openai.tem,
    anthropic: chaves.anthropic.tem,
  })
}

/**
 * Quais fornecedores têm chave, e de onde ela vem.
 *
 * Sem esta rota o seletor mentia: oferecia os Claude como opção, e a
 * `ANTHROPIC_API_KEY` nunca foi preenchida. Escolher derrubava a secretária
 * em silêncio — o erro só aparecia no log da função.
 */
async function rotaChavesIA(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  return await respostaDasChaves()
}

/** Testa no fornecedor e, se ele aceitar, grava no Vault. */
async function rotaSalvarChaveIA(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const pedido = await req.json().catch(() => ({})) as { fornecedor?: string; chave?: string }
  const fornecedor = String(pedido.fornecedor ?? '')
  const chave = String(pedido.chave ?? '').trim()
  if (!ehFornecedorIA(fornecedor)) return json({ ok: false, motivo: 'fornecedor_invalido' }, 400)
  if (!formatoDeChave(chave)) return json({ ok: false, motivo: 'formato' }, 400)

  const teste = await testarChave(fornecedor, chave)
  // Fornecedor fora do ar NÃO grava: não dá para afirmar que a chave vale, e
  // gravar uma chave que não se conferiu é o que esta rota existe para evitar.
  if (teste !== 'ok') return json({ ok: false, motivo: teste === 'recusada' ? 'chave_recusada' : 'sem_resposta' })

  try {
    await gravarChave(fornecedor, chave)
  } catch {
    // Sem a migração 0035 as funções do Vault não existem.
    return json({ ok: false, motivo: 'sem_cofre' }, 500)
  }
  await registrar(usuario, 'atendente_ia', 'chave_salva', 'salvou a chave de IA da', NOME_DO_FORNECEDOR[fornecedor] ?? fornecedor, {
    detalhes: [{ campo: 'chave_final', depois: `…${chave.slice(-4)}` }],
  })
  return await respostaDasChaves()
}

/** Tira a chave do Vault. Se houver secret, ela volta a valer. */
async function rotaRemoverChaveIA(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const pedido = await req.json().catch(() => ({})) as { fornecedor?: string }
  const fornecedor = String(pedido.fornecedor ?? '')
  if (!ehFornecedorIA(fornecedor)) return json({ ok: false, motivo: 'fornecedor_invalido' }, 400)

  try {
    await apagarChave(fornecedor)
  } catch {
    return json({ ok: false, motivo: 'sem_cofre' }, 500)
  }
  await registrar(usuario, 'atendente_ia', 'chave_removida', 'removeu a chave de IA da', NOME_DO_FORNECEDOR[fornecedor] ?? fornecedor, {
    destrutiva: true,
  })
  return await respostaDasChaves()
}

// ---------------------------------------------------------------------------
// Os números da empresa — para a página WhatsApp
//
// O token de um número é de servidor: quem o tem manda mensagem pelo WhatsApp
// da empresa. Por isso a tela nunca o lê de volta. Ela MANDA o token uma vez,
// aqui, e daqui ele só vai para a ponte e para a tabela trancada
// (`whatsapp_numeros`, 0031). O que volta é a identificação: servidor,
// instância e os quatro últimos caracteres.
//
// E nada é gravado sem a ponte aceitar antes. Credencial errada vira frase
// no pop-up, não um cartão vermelho na página.
// ---------------------------------------------------------------------------

/** Até onde vai o apelido. É etiqueta de lista, não descrição. */
const APELIDO_MAX = 40

/** `https://api.exemplo.com` → `api.exemplo.com`. O endereço não é segredo. */
function hostDe(servidor: string): string {
  return servidor.replace(/^https?:\/\//i, '')
}

/**
 * O que a tela recebe de um número: o cadastro, o estado na ponte e o
 * veredito do webhook. Nunca o token, nunca a URL do webhook (ela carrega o
 * segredo dentro).
 */
async function retratoDo(numero: Numero, padrao: boolean) {
  const ponte = ponteDo(numero)

  // Em paralelo: são dois pedidos lentos quando algo está errado, e em série a
  // tela esperaria o dobro justo na hora em que precisa avisar.
  const [estado, config] = await Promise.all([ponte.estadoDaConexao(), ponte.webhook()])

  // O número conectado fica guardado: quando a sessão cai, a ponte para de
  // dizer qual era, e o cartão e a etiqueta de Conversas continuam sabendo.
  if (estado.numero && estado.numero !== numero.numero) {
    await atualizar('whatsapp_numeros', `id=eq.${numero.id}`, { numero: estado.numero })
      .catch((e) => console.error('guardar o número conectado:', e))
  }

  return {
    id: numero.id,
    apelido: numero.apelido,
    provedor: numero.provedor,
    servidor: hostDe(numero.servidor),
    instancia: numero.instancia,
    chaveFinal: numero.token_final,
    atendenteAtiva: numero.atendente_ativa,
    padrao,
    estado: estado.estado,
    numero: estado.numero ?? numero.numero,
    perfil: estado.perfil,
    foto: estado.foto,
    webhook: avaliarWebhook(config, urlDoNumero(numero.id), padrao),
  }
}

/**
 * Os números e o estado de cada um.
 *
 * A ÚNICA rota de números que a atendente alcança (0038): a faixa vermelha do
 * topo (`AvisoWhatsAppCaiu`) roda para todo mundo, e é por aqui que ela sabe
 * que um número caiu. Para quem não é administrador, saem o servidor, a
 * instância e os 4 finais do token — ela precisa saber QUE caiu, não ONDE
 * ele mora.
 */
async function rotaNumeros(req: Request): Promise<Response> {
  const usuario = await exigirSessao(req)
  if (usuario instanceof Response) return usuario

  const numeros = await carregarNumeros()

  // Todos ao mesmo tempo: com um servidor fora do ar, em série, cada número
  // depois dele esperaria os oito segundos do prazo.
  const retratos = await Promise.all(numeros.map((n, i) => retratoDo(n, i === 0)))
  const lista = usuario.funcao === 'administrador'
    ? retratos
    : retratos.map((r) => ({ ...r, servidor: '', instancia: null, chaveFinal: null }))

  // `segredo` diz SE existe, nunca o valor: sem ele, apontar o webhook
  // trocaria "nada chega" por "tudo chega e é recusado".
  return json({ ok: true, numeros: lista, segredo: Boolean(SEGREDO) })
}

/** O que o pop-up manda. Tudo opcional aqui; quem cobra é `lerPedido()`. */
interface PedidoDeNumero {
  id?: string
  provedor?: string
  servidor?: string
  instancia?: string
  token?: string
  apelido?: string
  atendente_ativa?: boolean
}

/**
 * Credenciais completas a partir do pedido — e, na edição, do que já está
 * cadastrado.
 *
 * **Token em branco na edição é "manter o atual"**: a tela nunca tem o token
 * para mostrar no campo, então campo vazio não pode significar "apagar".
 *
 * ⚠️ **Mas só no MESMO endereço.** Trocar o servidor e deixar o token em
 * branco mandaria o token guardado para o endereço novo no primeiro
 * "Verificar" — e qualquer pessoa com login, que nunca vê o token, poderia
 * apontar o número para um servidor dela e recebê-lo. Endereço novo exige
 * token digitado de novo: o token guardado só viaja para onde já ia.
 *
 * O endereço passa por `servidorPermitido()` sempre, inclusive na edição sem
 * troca: é barato, e um endereço gravado antes de uma regra nova também tem
 * que obedecer a ela.
 */
async function lerPedido(
  pedido: PedidoDeNumero,
  atual?: Numero,
): Promise<{ provedor: string; credenciais: Credenciais } | { motivo: string }> {
  const provedor = atual?.provedor ?? String(pedido.provedor ?? '')
  if (!provedorExiste(provedor)) return { motivo: 'provedor_invalido' }

  const servidorPedido = String(pedido.servidor ?? '').trim()
  const conferido = await servidorPermitido(provedor, servidorPedido || atual?.servidor || '')
  if ('motivo' in conferido) return conferido
  const servidor = conferido.servidor

  // A uazapi não tem nome de instância: lá, a instância É o token.
  const instancia = provedor === 'evolution'
    ? String(pedido.instancia ?? '').trim() || atual?.instancia?.trim() || ''
    : null
  if (provedor === 'evolution' && !instancia) return { motivo: 'sem_instancia' }

  const tokenNovo = String(pedido.token ?? '').trim()
  const mudouDeEndereco = !!atual && semBarraNoFim(atual.servidor) !== servidor
  if (!tokenNovo && mudouDeEndereco) return { motivo: 'token_obrigatorio' }

  const token = tokenNovo || atual?.token || ''
  if (!token) return { motivo: 'sem_token' }

  return { provedor, credenciais: { servidor, instancia, token } }
}

/** O mesmo número cadastrado duas vezes responderia cada mensagem duas vezes. */
async function jaCadastrado(
  provedor: string,
  c: Credenciais,
  exceto?: string,
): Promise<boolean> {
  const filtro = provedor === 'evolution'
    ? `instancia=eq.${encodeURIComponent(c.instancia ?? '')}`
    : `token=eq.${encodeURIComponent(c.token)}`
  const linhas = await selecionar<{ id: string }>(
    `whatsapp_numeros?select=id&servidor=eq.${encodeURIComponent(c.servidor)}&${filtro}` +
    (exceto ? `&id=neq.${exceto}` : ''),
  )
  return linhas.length > 0
}

/**
 * O botão "Verificar" do pop-up: as credenciais abrem o servidor? NÃO grava.
 *
 * Quando abrem, volta junto o estado — "conectado como Fulano", ou "ainda sem
 * número" —, que é como a pessoa confere que colou o token da instância certa
 * antes de cadastrar.
 */
async function rotaVerificar(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const pedido = await req.json().catch(() => ({})) as PedidoDeNumero
  const atual = pedido.id ? await numeroPorId(pedido.id) ?? undefined : undefined
  const lido = await lerPedido(pedido, atual)
  if ('motivo' in lido) return json({ ok: false, motivo: lido.motivo }, 400)

  const ponte = pontePor(lido.provedor, lido.credenciais)
  const conferencia = await ponte.conferir()
  if (!conferencia.ok) return json(conferencia)

  const estado = await ponte.estadoDaConexao()
  return json({ ok: true, estado: estado.estado, numero: estado.numero, perfil: estado.perfil })
}

/**
 * Cadastra um número — depois de a ponte aceitar as credenciais.
 *
 * E aponta o webhook sozinho quando ele está **ausente**: instância nova, que
 * ninguém usa, não tem o que perder. Apontado para OUTRO lugar, não: pode ser
 * uma automação que ainda vive dessas mensagens, e quem decide é a pessoa,
 * pelo "Apontar para cá" do cartão.
 */
async function rotaAdicionar(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const pedido = await req.json().catch(() => ({})) as PedidoDeNumero
  const lido = await lerPedido(pedido)
  if ('motivo' in lido) return json({ ok: false, motivo: lido.motivo }, 400)

  if (await jaCadastrado(lido.provedor, lido.credenciais)) {
    return json({ ok: false, motivo: 'ja_cadastrado' }, 409)
  }

  const ponte = pontePor(lido.provedor, lido.credenciais)
  const conferencia = await ponte.conferir()
  if (!conferencia.ok) return json(conferencia)

  const apelido = String(pedido.apelido ?? '').trim().slice(0, APELIDO_MAX) || 'WhatsApp'
  const [criado] = await inserir<Numero>('whatsapp_numeros', {
    apelido,
    provedor: lido.provedor,
    ...lido.credenciais,
  })

  let webhook = avaliarWebhook(await ponte.webhook(), urlDoNumero(criado.id))
  if (webhook === 'ausente' && SEGREDO) {
    await ponte.apontarWebhook(urlDoNumero(criado.id), SEGREDO)
    webhook = avaliarWebhook(await ponte.webhook(), urlDoNumero(criado.id))
  }

  console.log(`número cadastrado: ${criado.id} (${lido.provedor}) por ${usuario.id}`)
  await registrar(usuario, 'whatsapp', 'numero_adicionado', 'adicionou o número', apelido, {
    detalhes: [{ campo: 'provedor', depois: lido.provedor }, { campo: 'servidor', depois: hostDe(lido.credenciais.servidor) }],
  })
  return json({ ok: true, id: criado.id, webhook })
}

/**
 * Edita um número: apelido, a atendente ligada ou não, e as credenciais.
 *
 * Credencial nova passa pela ponte antes de gravar, igual ao cadastro. O
 * provedor não muda: trocar de ponte é outro número, com outro webhook — é
 * remover e adicionar.
 */
async function rotaAtualizar(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const pedido = await req.json().catch(() => ({})) as PedidoDeNumero
  const atual = await numeroPorId(String(pedido.id ?? ''))
  if (!atual) return json({ ok: false, motivo: 'nao_encontrado' }, 404)

  const campos: Record<string, unknown> = {}

  if (pedido.apelido !== undefined) {
    const apelido = String(pedido.apelido).trim().slice(0, APELIDO_MAX)
    if (!apelido) return json({ ok: false, motivo: 'sem_apelido' }, 400)
    campos.apelido = apelido
  }

  if (pedido.atendente_ativa !== undefined) {
    campos.atendente_ativa = pedido.atendente_ativa === true
  }

  const mexeuNaCredencial = [pedido.servidor, pedido.instancia, pedido.token]
    .some((v) => String(v ?? '').trim() !== '')
  if (mexeuNaCredencial) {
    const lido = await lerPedido(pedido, atual)
    if ('motivo' in lido) return json({ ok: false, motivo: lido.motivo }, 400)
    if (await jaCadastrado(lido.provedor, lido.credenciais, atual.id)) {
      return json({ ok: false, motivo: 'ja_cadastrado' }, 409)
    }
    const conferencia = await pontePor(lido.provedor, lido.credenciais).conferir()
    if (!conferencia.ok) return json(conferencia)
    Object.assign(campos, lido.credenciais)
  }

  if (!Object.keys(campos).length) return json({ ok: true })
  await atualizar('whatsapp_numeros', `id=eq.${atual.id}`, campos)

  // O que mudou, para o registro. O token só como "trocado": nunca o valor.
  const detalhes: Detalhe[] = []
  if (campos.apelido !== undefined && campos.apelido !== atual.apelido) {
    detalhes.push({ campo: 'apelido', antes: atual.apelido, depois: campos.apelido })
  }
  if (campos.atendente_ativa !== undefined && campos.atendente_ativa !== atual.atendente_ativa) {
    detalhes.push({ campo: 'atendente_ativa', antes: atual.atendente_ativa, depois: campos.atendente_ativa })
  }
  if (campos.servidor !== undefined && semBarraNoFim(String(campos.servidor)) !== semBarraNoFim(atual.servidor)) {
    detalhes.push({ campo: 'servidor', antes: hostDe(atual.servidor), depois: hostDe(String(campos.servidor)) })
  }
  if (campos.instancia !== undefined && campos.instancia !== atual.instancia) {
    detalhes.push({ campo: 'instancia', antes: atual.instancia, depois: campos.instancia })
  }
  if (campos.token !== undefined && campos.token !== atual.token) {
    detalhes.push({ campo: 'token', depois: 'trocado' })
  }
  if (detalhes.length) {
    await registrar(usuario, 'whatsapp', 'numero_alterado', 'alterou o número', String(campos.apelido ?? atual.apelido), { detalhes })
  }
  return json({ ok: true })
}

/**
 * Tira o número do sistema.
 *
 * As conversas ficam (`on delete set null`, 0031): a próxima resposta delas
 * sai pelo último outro número que o cliente usou, ou pelo padrão — a regra
 * de `numeroDaConversa()`. A ponte NÃO é tocada — a sessão continua de pé e o
 * webhook continua apontado para cá, e o que chegar por ele é descartado com
 * `numero_desconhecido` no log. Desconectar é outro botão, e de propósito:
 * remover daqui não pode derrubar o WhatsApp de um celular que talvez ainda
 * esteja em uso em outro lugar.
 */
async function rotaRemover(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const corpo = await req.json().catch(() => ({})) as { id?: string }
  const numero = await numeroPorId(String(corpo.id ?? ''))
  if (!numero) return json({ ok: false, motivo: 'nao_encontrado' }, 404)

  await apagar('whatsapp_numeros', `id=eq.${numero.id}`)
  console.log(`número removido: ${numero.id} (${numero.apelido}) por ${usuario.id}`)
  await registrar(usuario, 'whatsapp', 'numero_removido', 'removeu o número', numero.apelido, { destrutiva: true })
  return json({ ok: true })
}

/** O número de um pedido com `{ id }`, ou a resposta de erro pronta. */
async function numeroDoPedido(
  req: Request,
): Promise<{ numero: Numero; corpo: Record<string, unknown>; usuario: Pessoa } | Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const corpo = await req.json().catch(() => ({})) as Record<string, unknown>
  const numero = await numeroPorId(String(corpo.id ?? ''))
  if (!numero) return json({ ok: false, motivo: 'nao_encontrado' }, 404)
  return { numero, corpo, usuario }
}

/**
 * O botão "Apontar para cá": manda a ponte DESTE número avisar esta função,
 * com o `n` dele.
 *
 * O segredo sai das secrets e vai direto para a ponte — a tela nunca o vê, a
 * mesma razão de `/numeros` devolver o veredito e não a URL.
 */
async function rotaApontarWebhook(req: Request): Promise<Response> {
  const pedido = await numeroDoPedido(req)
  if (pedido instanceof Response) return pedido
  const { numero } = pedido

  const ponte = ponteDo(numero)
  if (!ponte.configurada()) return json({ ok: false, motivo: 'nao_configurado' }, 400)

  // Sem segredo, `rotaWebhook` recusa TODA mensagem com 401. Apontar assim
  // trocaria "nada chega" por "tudo chega e é recusado" — que parece conserto
  // na tela e continua sendo silêncio no WhatsApp.
  if (!SEGREDO) return json({ ok: false, motivo: 'sem_segredo' }, 400)

  const destino = urlDoNumero(numero.id)
  const aceitou = await ponte.apontarWebhook(destino, SEGREDO)

  // Quem diz se deu certo é a leitura de volta, não o 200 da escrita: é a
  // mesma pergunta que o cartão faz a cada minuto, e as duas respostas não
  // podem discordar.
  const webhook = avaliarWebhook(await ponte.webhook(), destino)
  if (webhook === 'apontado') {
    await registrar(pedido.usuario, 'whatsapp', 'webhook_apontado', 'apontou para o sistema o número', numero.apelido)
    return json({ ok: true, webhook })
  }

  console.error(`apontar webhook (${numero.apelido}): aceitou=${aceitou}, leitura=${webhook}`)
  return json({ ok: false, motivo: aceitou ? 'nao_confirmado' : 'ponte_recusou', webhook }, 502)
}

async function rotaConectar(req: Request): Promise<Response> {
  const pedido = await numeroDoPedido(req)
  if (pedido instanceof Response) return pedido

  const ponte = ponteDo(pedido.numero)
  if (!ponte.configurada()) return json({ ok: false, motivo: 'nao_configurado' }, 400)

  const r = await ponte.iniciarConexao(String(pedido.corpo.numero ?? ''))
  if (!r) return json({ ok: false, motivo: 'servidor_fora' }, 502)
  await registrar(pedido.usuario, 'whatsapp', 'numero_conectando', 'iniciou a conexão do número', pedido.numero.apelido)
  return json({ ok: true, ...r })
}

async function rotaDesconectar(req: Request): Promise<Response> {
  const pedido = await numeroDoPedido(req)
  if (pedido instanceof Response) return pedido

  const ponte = ponteDo(pedido.numero)
  if (!ponte.configurada()) return json({ ok: false, motivo: 'nao_configurado' }, 400)

  if (!await ponte.desconectar()) return json({ ok: false, motivo: 'servidor_fora' }, 502)
  await registrar(pedido.usuario, 'whatsapp', 'numero_desconectado', 'desconectou o número', pedido.numero.apelido, {
    destrutiva: true,
  })
  return json({ ok: true })
}

// ---------------------------------------------------------------------------
// Apagar uma pessoa inteira
// ---------------------------------------------------------------------------

/**
 * Apaga TUDO de uma pessoa: ficha, conversa, consultas e arquivos.
 *
 * ⚠️ NÃO TEM VOLTA, e não tem lixeira. É o direito ao esquecimento da LGPD, e
 * também a saída para número errado e para lixo de teste.
 *
 * ── POR QUE ISTO NÃO PODE MORAR NO NAVEGADOR ───────────────────────────────
 *
 * A ficha e a conversa até dá: `crm_clinica_dados` tem `ON DELETE CASCADE` para
 * `mensagens_whatsapp` e `consultas`, e a tela poderia apagar a linha e pronto.
 *
 * **Os arquivos, não.** O Postgres recusa `delete from storage.objects`, porque
 * apagar o registro deixaria o arquivo órfão no backend. A Storage API exige a
 * `service_role key`, que só existe aqui dentro.
 *
 * ── A ORDEM IMPORTA ────────────────────────────────────────────────────────
 *
 * Mídia primeiro, ficha depois. O caminho do arquivo é `{lead_id}/...`, então
 * apagar a ficha antes tiraria de nós a única forma de saber quais arquivos
 * eram dela — e eles ficariam no bucket para sempre, sem ninguém que soubesse
 * a quem pertenciam.
 */
async function rotaApagarPessoa(req: Request): Promise<Response> {
  const usuario = await exigirAdmin(req)
  if (usuario instanceof Response) return usuario

  const corpo = await req.json().catch(() => ({})) as { lead_id?: string }
  const leadId = String(corpo.lead_id ?? '').trim()
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) {
    return json({ ok: false, motivo: 'lead_invalido' }, 400)
  }

  // Confere que existe ANTES de apagar, para responder "não achei" em vez de
  // "apaguei" quando o id não é de ninguém.
  const pessoa = await selecionar<{ id: string; nome_lead: string | null }>(
    `crm_clinica_dados?select=id,nome_lead&id=eq.${leadId}&limit=1`,
  )
  if (!pessoa.length) return json({ ok: false, motivo: 'nao_encontrada' }, 404)

  // 1) Os arquivos, enquanto ainda sabemos de quem são.
  let midias = 0
  try {
    midias = await apagarMidias(await listarMidias(leadId))
  } catch (e) {
    // Falhar aqui e seguir apagando a ficha deixaria arquivo órfão para sempre.
    console.error('apagar midias:', e)
    return json({ ok: false, motivo: 'falha_na_midia' }, 500)
  }

  // 2) O registro de atividades esquece quem ela era (0039): as linhas ficam
  //    — quem fez o quê, e quando —, sem o nome e sem os detalhes. Antes da
  //    ficha, para o "pessoa apagada" valer também se a ficha falhar depois.
  //    Sem a 0039, segue: não há registro para esquecer.
  try {
    await rpc('registro_anonimizar_lead', { p_lead: leadId })
  } catch (e) {
    console.error('anonimizar o registro:', String(e).slice(0, 200))
  }

  // 3) A ficha. O CASCADE leva mensagens e consultas junto.
  await apagar('crm_clinica_dados', `id=eq.${leadId}`)

  console.log(`pessoa apagada: ${leadId} por ${usuario.id} (${midias} arquivo(s))`)
  await registrar(usuario, 'leads', 'pessoa_apagada', 'apagou', 'pessoa apagada', { destrutiva: true })
  return json({ ok: true, midias })
}

// ---------------------------------------------------------------------------
// Quem pediu — e se pode (0038)
//
// A função sobe com `--no-verify-jwt` e escreve com a `service_role`, que passa
// por cima do RLS. Então a regra de quem pode o quê, que no navegador é das
// políticas do banco, AQUI é destas duas funções: toda rota da tela começa
// por uma delas.
//
//   exigirSessao   login válido e usuário ativo — foto, números (só leitura),
//                  envio manual: o que a atendente usa no dia a dia
//   exigirAdmin    isso, e administrador — o resto
// ---------------------------------------------------------------------------

/** Confere o login. Só diz QUEM é; se pode, é com `quemPediu()`. */
async function usuarioDaSessao(req: Request): Promise<{ id: string } | null> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const r = await fetch(`${URL_SUPABASE}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    },
  })
  if (!r.ok) return null
  return await r.json()
}

interface Pessoa {
  id: string
  funcao: Funcao
  nome: string
}

/**
 * Login válido E usuário ativo. `null` = nenhum dos dois.
 *
 * Desativar alguém corta o acesso NA HORA por causa desta leitura: o crachá
 * (JWT) de uma sessão aberta vale até uma hora, e o Auth não o recolhe.
 *
 * ⚠️ Sem a 0038 a coluna `funcao` não existe, e a consulta volta 400 com o
 * código 42703. Aí vale a regra da v1 — todo mundo administrador —, para a
 * ordem "função publicada antes da migração" não trancar a empresa inteira
 * fora das telas. Qualquer OUTRO erro tranca: na dúvida, ninguém passa.
 */
async function quemPediu(req: Request): Promise<Pessoa | null> {
  const sessao = await usuarioDaSessao(req)
  if (!sessao?.id) return null
  try {
    const linhas = await selecionar<Pessoa & { ativo: boolean }>(
      `usuarios?select=id,funcao,nome,ativo&id=eq.${sessao.id}&limit=1`,
    )
    const u = linhas[0]
    return u?.ativo ? { id: u.id, funcao: u.funcao, nome: u.nome } : null
  } catch (e) {
    if (/42703/.test(String(e))) return { id: sessao.id, funcao: 'administrador', nome: '' }
    console.error('quem pediu:', e)
    return null
  }
}

async function exigirSessao(req: Request): Promise<Pessoa | Response> {
  return await quemPediu(req) ?? json({ ok: false, motivo: 'sem_sessao' }, 401)
}

async function exigirAdmin(req: Request): Promise<Pessoa | Response> {
  const pessoa = await quemPediu(req)
  if (!pessoa) return json({ ok: false, motivo: 'sem_sessao' }, 401)
  if (pessoa.funcao !== 'administrador') return json({ ok: false, motivo: 'so_administrador' }, 403)
  return pessoa
}

// ---------------------------------------------------------------------------
// O registro de atividades (0039)
//
// O que acontece nas tabelas, o banco registra sozinho (triggers). O que só
// acontece AQUI — chaves de IA, números, usuários, apagar pessoa — esta
// função registra, com quem pediu: a `service_role` não tem autor, e o
// trigger não saberia quem foi.
//
// ⚠️ NUNCA DERRUBA A AÇÃO. Registrar é depois de fazer: se falhar (banco sem
// a 0039, por exemplo), a ação já aconteceu e a resposta segue igual.
// ⚠️ Segredo não entra: chave só com os 4 finais; senha e token, nunca.
// ---------------------------------------------------------------------------

interface Detalhe {
  campo: string
  antes?: unknown
  depois?: unknown
}

async function registrar(
  quem: Pessoa,
  area: string,
  acao: string,
  verbo: string,
  alvo: string | null,
  opcoes: { destrutiva?: boolean; detalhes?: Detalhe[]; leadId?: string } = {},
): Promise<void> {
  try {
    await rpc('registro_gravar', {
      p_usuario: quem.id,
      p_area: area,
      p_acao: acao,
      p_verbo: verbo,
      p_destrutiva: opcoes.destrutiva ?? false,
      p_alvo: alvo,
      p_lead: opcoes.leadId ?? null,
      p_detalhes: opcoes.detalhes?.map((d) => ({ campo: d.campo, antes: d.antes ?? null, depois: d.depois ?? null })) ?? null,
    })
  } catch (e) {
    console.error(`registro (${acao}):`, String(e).slice(0, 200))
  }
}

/** Como o fornecedor aparece no registro. */
const NOME_DO_FORNECEDOR: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  openrouter: 'OpenRouter',
}

// ---------------------------------------------------------------------------
// Os usuários — para a página Usuários (0038)
//
// Tudo só administrador. A senha nasce aqui (`gerarSenha`), volta UMA vez na
// resposta e não é guardada em lugar nenhum. Nenhum e-mail sai: o usuário
// nasce confirmado.
//
// Ninguém muda a própria função nem se desativa: com um administrador só, isso
// trancaria a empresa fora das telas de sistema — e com mais de um, é o outro
// que faz. O trigger `usuarios_sempre_um_admin` (0038) cobre o resto.
// ---------------------------------------------------------------------------

/** E-mail com cara de e-mail. Quem confere de verdade é o Auth. */
const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const NOME_MAX = 80

async function rotaUsuarios(req: Request): Promise<Response> {
  const admin = await exigirAdmin(req)
  if (admin instanceof Response) return admin

  const [doAuth, perfis] = await Promise.all([
    listarDoAuth(),
    selecionar<{ id: string; nome: string; funcao: Funcao; ativo: boolean; avatar_url: string | null }>(
      'usuarios?select=id,nome,funcao,ativo,avatar_url',
    ),
  ])
  const porId = new Map(doAuth.map((u) => [u.id, u]))

  const usuarios = perfis.map((p) => ({
    id: p.id,
    nome: p.nome,
    email: porId.get(p.id)?.email ?? '',
    funcao: p.funcao,
    ativo: p.ativo,
    foto: p.avatar_url,
    criadoEm: porId.get(p.id)?.created_at ?? null,
    ultimoAcesso: porId.get(p.id)?.last_sign_in_at ?? null,
    voce: p.id === admin.id,
  }))
  return json({ ok: true, usuarios })
}

async function rotaCriarUsuario(req: Request): Promise<Response> {
  const admin = await exigirAdmin(req)
  if (admin instanceof Response) return admin

  const corpo = await req.json().catch(() => ({})) as { email?: string; nome?: string; funcao?: string }
  const email = String(corpo.email ?? '').trim().toLowerCase()
  const nome = String(corpo.nome ?? '').trim().slice(0, NOME_MAX)
  const funcao = corpo.funcao ?? 'atendente'
  if (!FORMATO_EMAIL.test(email)) return json({ ok: false, motivo: 'email_invalido' }, 400)
  if (!ehFuncao(funcao)) return json({ ok: false, motivo: 'funcao_invalida' }, 400)

  const senha = gerarSenha()
  const criado = await criarNoAuth(email, senha, nome)
  if ('motivo' in criado) {
    return json({ ok: false, motivo: criado.motivo }, criado.motivo === 'email_existe' ? 409 : 502)
  }

  // O `handle_new_user` criou a linha como atendente (já existe administrador).
  if (funcao === 'administrador') {
    await atualizar('usuarios', `id=eq.${criado.id}`, { funcao })
  }

  console.log(`usuário criado: ${criado.id} (${funcao}) por ${admin.id}`)
  await registrar(admin, 'usuarios', 'usuario_criado', 'criou o usuário', nome || email, {
    detalhes: [{ campo: 'email', depois: email }, { campo: 'funcao', depois: funcao }],
  })
  return json({ ok: true, id: criado.id, senha })
}

/** O usuário de um pedido `{ id }`, que não seja quem pediu. */
async function alvoDoPedido(
  admin: Pessoa,
  corpo: Record<string, unknown>,
): Promise<{ id: string; funcao: Funcao; ativo: boolean; nome: string } | Response> {
  const id = String(corpo.id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, motivo: 'usuario_invalido' }, 400)
  if (id === admin.id) return json({ ok: false, motivo: 'voce_mesmo' }, 400)
  const linhas = await selecionar<{ id: string; funcao: Funcao; ativo: boolean; nome: string }>(
    `usuarios?select=id,funcao,ativo,nome&id=eq.${id}&limit=1`,
  )
  return linhas[0] ?? json({ ok: false, motivo: 'nao_encontrado' }, 404)
}

/** O trigger da 0038 recusou: era o último administrador ativo. */
function foiOUltimoAdmin(e: unknown): boolean {
  return /ultimo_administrador/.test(String(e))
}

async function rotaFuncaoDoUsuario(req: Request): Promise<Response> {
  const admin = await exigirAdmin(req)
  if (admin instanceof Response) return admin

  const corpo = await req.json().catch(() => ({})) as Record<string, unknown>
  const alvo = await alvoDoPedido(admin, corpo)
  if (alvo instanceof Response) return alvo
  if (!ehFuncao(corpo.funcao)) return json({ ok: false, motivo: 'funcao_invalida' }, 400)

  try {
    await atualizar('usuarios', `id=eq.${alvo.id}`, { funcao: corpo.funcao })
  } catch (e) {
    if (foiOUltimoAdmin(e)) return json({ ok: false, motivo: 'ultimo_administrador' }, 409)
    throw e
  }
  console.log(`função de ${alvo.id}: ${alvo.funcao} → ${corpo.funcao}, por ${admin.id}`)
  if (alvo.funcao !== corpo.funcao) {
    await registrar(admin, 'usuarios', 'funcao',
      corpo.funcao === 'administrador' ? 'tornou administrador o usuário' : 'tornou atendente o usuário',
      alvo.nome || 'usuário sem nome',
      { detalhes: [{ campo: 'funcao', antes: alvo.funcao, depois: corpo.funcao }] })
  }
  return json({ ok: true })
}

/**
 * Desativa ou reativa.
 *
 * Desativar: a tabela primeiro — é ela que corta o acesso na hora, e o
 * trigger pode recusar (último administrador) —, o bloqueio do Auth depois.
 * Se o Auth falhar, a tabela volta, para os dois não discordarem.
 *
 * Reativar: o contrário — libera o Auth, e só então a tabela.
 */
async function rotaAtivoDoUsuario(req: Request, ativo: boolean): Promise<Response> {
  const admin = await exigirAdmin(req)
  if (admin instanceof Response) return admin

  const corpo = await req.json().catch(() => ({})) as Record<string, unknown>
  const alvo = await alvoDoPedido(admin, corpo)
  if (alvo instanceof Response) return alvo

  if (!ativo) {
    try {
      await atualizar('usuarios', `id=eq.${alvo.id}`, { ativo: false })
    } catch (e) {
      if (foiOUltimoAdmin(e)) return json({ ok: false, motivo: 'ultimo_administrador' }, 409)
      throw e
    }
    if (!await bloquearNoAuth(alvo.id, true)) {
      await atualizar('usuarios', `id=eq.${alvo.id}`, { ativo: true })
      return json({ ok: false, motivo: 'auth_recusou' }, 502)
    }
  } else {
    if (!await bloquearNoAuth(alvo.id, false)) return json({ ok: false, motivo: 'auth_recusou' }, 502)
    await atualizar('usuarios', `id=eq.${alvo.id}`, { ativo: true })
  }

  console.log(`usuário ${alvo.id} ${ativo ? 'reativado' : 'desativado'} por ${admin.id}`)
  await registrar(admin, 'usuarios',
    ativo ? 'usuario_reativado' : 'usuario_desativado',
    ativo ? 'reativou o usuário' : 'desativou o usuário',
    alvo.nome || 'usuário sem nome',
    { destrutiva: !ativo })
  return json({ ok: true })
}

/** "Esqueci a senha": uma nova, gerada aqui, mostrada uma vez. */
async function rotaNovaSenha(req: Request): Promise<Response> {
  const admin = await exigirAdmin(req)
  if (admin instanceof Response) return admin

  const corpo = await req.json().catch(() => ({})) as Record<string, unknown>
  const alvo = await alvoDoPedido(admin, corpo)
  if (alvo instanceof Response) return alvo

  const senha = gerarSenha()
  if (!await trocarSenhaNoAuth(alvo.id, senha)) return json({ ok: false, motivo: 'auth_recusou' }, 502)

  console.log(`senha nova para ${alvo.id}, por ${admin.id}`)
  await registrar(admin, 'usuarios', 'senha_gerada', 'gerou uma nova senha para', alvo.nome || 'usuário sem nome')
  return json({ ok: true, senha })
}

// ---------------------------------------------------------------------------
// Envio manual, pelo atendente que assumiu a conversa
// ---------------------------------------------------------------------------

async function rotaEnviar(req: Request): Promise<Response> {
  const usuario = await exigirSessao(req)
  if (usuario instanceof Response) return usuario

  const corpo = await req.json().catch(() => ({}))
  const leadId = String(corpo.lead_id ?? '')
  const texto = String(corpo.texto ?? '').trim()
  if (!leadId || !texto) return json({ ok: false, motivo: 'dados_invalidos' }, 400)

  const leads = await selecionar<{ whatsapp_lead: string | null }>(
    `crm_clinica?select=whatsapp_lead&id=eq.${leadId}&limit=1`,
  )
  const whatsapp = leads[0]?.whatsapp_lead
  if (!whatsapp) return json({ ok: false, motivo: 'lead_sem_whatsapp' }, 400)

  // Pelo número da conversa — o da última mensagem do cliente. É a regra de
  // `numeroDaConversa()`, a mesma da atendente e do follow-up: a equipe não
  // escolhe o número a cada mensagem, quem escolheu foi o cliente.
  const numero = await numeroDaConversa(leadId)
  if (!numero) return json({ ok: false, motivo: 'sem_numero' }, 400)

  const idExterno = await ponteDo(numero).enviarTexto(whatsapp, texto)

  await inserir('mensagens_whatsapp', {
    lead_id: leadId,
    numero_id: numero.id,
    autor: 'atendente',
    tipo: 'texto',
    conteudo: texto,
    id_externo: idExterno,
    enviada_por: usuario?.id ?? null,
    lida: true,
  }, true)

  return json({ ok: true })
}

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

/**
 * Continua trabalhando depois de responder.
 *
 * A ponte reenvia o que demora, e reenvio vira mensagem duplicada — por isso o
 * webhook responde 200 na hora e pensa depois. O `waitUntil` é o que mantém a
 * execução viva no runtime do Supabase; fora dele (um `deno run` local) o
 * `catch` evita que a promessa solta derrube o processo.
 */
function emSegundoPlano(trabalho: Promise<unknown>): void {
  const runtime = (globalThis as {
    EdgeRuntime?: { waitUntil(p: Promise<unknown>): void }
  }).EdgeRuntime

  if (typeof runtime?.waitUntil === 'function') {
    runtime.waitUntil(trabalho)
  } else {
    trabalho.catch((e) => console.error('segundo plano:', e))
  }
}

/**
 * Chegou mensagem do PACIENTE depois desta?
 *
 * `autor=eq.paciente` importa: a resposta da própria Letícia também entra em
 * `mensagens_whatsapp`, e sem o filtro ela veria a si mesma como "mensagem mais
 * nova" e calaria a execução seguinte.
 */
async function chegouMaisNova(
  leadId: string,
  mensagemId: string,
  desde: string,
): Promise<boolean> {
  const posteriores = await selecionar<{ id: string }>(
    `mensagens_whatsapp?select=id&lead_id=eq.${leadId}&autor=eq.paciente` +
    `&id=neq.${mensagemId}&criada_em=gt.${encodeURIComponent(desde)}&limit=1`,
  )
  return posteriores.length > 0
}

async function criadaEm(mensagemId: string): Promise<string> {
  const linhas = await selecionar<{ criada_em: string }>(
    `mensagens_whatsapp?select=criada_em&id=eq.${mensagemId}&limit=1`,
  )
  return linhas[0]?.criada_em ?? new Date(0).toISOString()
}

/**
 * O lead nasce SEM NOME, sempre.
 *
 * As duas pontes mandam o nome do perfil do WhatsApp em todo webhook — a
 * Evolution em `pushName`, a uazapi em `senderName` —, e é tentador
 * aproveitar. **Não aproveite.** O perfil é o apelido que
 * a pessoa escolheu, não quem vai sentar na cadeira: o telefone é do marido e
 * quem se consulta é a esposa, o perfil é "Casa da Sogra", duas pessoas dividem
 * o mesmo número.
 *
 * E o estrago não era só o nome errado no CRM: a ficha chegava preenchida, a
 * Letícia lia "já sei o nome" e **nunca perguntava** — então o palpite nunca
 * era corrigido por ninguém.
 *
 * O nome vem da conversa, pela ferramenta `atualizar_ficha`. Só de lá. Até ela
 * perguntar, as telas mostram o número formatado, que é verdade.
 */
async function acharOuCriarLead(whatsapp: string): Promise<Lead> {
  const achados = await selecionar<Lead>(
    `crm_clinica?select=${CAMPOS_LEAD}&whatsapp_lead=eq.${whatsapp}&limit=1`,
  )
  if (achados.length) return achados[0]

  const criados = await inserir<Lead>('crm_clinica', {
    whatsapp_lead: whatsapp,
    nome_lead: null,
    status: 'iniciou_conversa',
  }, true)
  if (criados.length) return criados[0]

  // Corrida: outra execução criou entre o select e o insert.
  const denovo = await selecionar<Lead>(
    `crm_clinica?select=${CAMPOS_LEAD}&whatsapp_lead=eq.${whatsapp}&limit=1`,
  )
  return denovo[0]
}

/**
 * A conversa como o modelo vê — **texto puro, do começo ao fim**.
 *
 * A foto já chegou aqui descrita em uma linha (ver `descreverImagem`), e o
 * áudio transcrito. Não há mais anexo de imagem: a descrição de uma foto de
 * três semanas atrás continua no histórico igual à de agora, e a conversa
 * inteira custa o mesmo em qualquer modelo.
 */
async function montarHistorico(leadId: string): Promise<MensagemLLM[]> {
  const linhas = await selecionar<Mensagem>(
    `mensagens_whatsapp?select=id,autor,tipo,conteudo,criada_em&lead_id=eq.${leadId}` +
    `&order=criada_em.desc&limit=${HISTORICO}`,
  )
  linhas.reverse()

  const saida: MensagemLLM[] = []
  linhas.forEach((l) => {
    const rotulo = l.tipo === 'audio'
      ? (l.conteudo ?? '[áudio]')
      : l.tipo === 'imagem'
      ? (l.conteudo ? `[foto enviada] ${l.conteudo}` : '[foto enviada]')
      : l.tipo === 'video'
      ? '[vídeo enviado]'
      : l.tipo === 'documento'
      ? '[documento enviado]'
      : (l.conteudo ?? '')

    if (!rotulo.trim()) return

    if (l.autor === 'paciente') {
      saida.push({ papel: 'user', conteudo: rotulo })
    } else {
      // O que o atendente humano escreveu entra como fala da própria Letícia:
      // para o paciente foi a mesma pessoa, e ela precisa saber o que "disse".
      saida.push({ papel: 'assistant', conteudo: rotulo })
    }
  })

  return saida.length ? saida : [{ papel: 'user', conteudo: 'oi' }]
}

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}
