import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Send, UserCheck, Undo2, Bot, ExternalLink, MessagesSquare, FileText,
  PanelRightOpen, PanelRightClose, ArrowLeft,
} from 'lucide-react'
import { formatarParaExibicao } from '../lib/telefones'
import { urlDaMidia, hora, diaPorExtenso, nomeDoAutor } from '../lib/conversas'
import { useAgente } from '../lib/agente'
import type { ConversaResumo, MensagemWhatsapp, AutorMensagem } from '../types'
import type { NumeroResumo } from '../lib/whatsappNumeros'
import { MARCA, MARCA_SUAVE } from '../lib/marca'
import { useCelular } from '../lib/tela'
import { useEhAdmin } from '../lib/permissoes'
import {
  listarRespostas, atalhoNoCursor, filtrarRespostas, type RespostaRapida,
} from '../lib/respostasRapidas'
import { ListaDeAtalhos, PainelRespostasRapidas } from './RespostasRapidas'

/**
 * A coluna da direita: a conversa aberta.
 *
 * TRÊS BALÕES QUE NÃO SE PARECEM. Quem lê precisa saber, sem prestar atenção,
 * quem falou — principalmente onde uma pessoa entrou no lugar da IA:
 *
 *   cliente        → esquerda, BRANCO com borda
 *   Atendente IA   → direita, COR DO SISTEMA cheia, texto branco
 *   equipe         → direita, GRAFITE cheio, texto branco
 *
 * As duas cores cheias são as duas cores mais fortes da identidade (a cor do
 * sistema e o `#16232B` do texto), então o contraste é grande sem inventar cor
 * nova. A versão anterior usava branco contra o fundo suave da marca — dois
 * quase-brancos, que de relance viravam a mesma coisa.
 *
 * É também por isso que o seletor de cor (`marca.ts`) não oferece cinza nem
 * preto: com eles, o balão da IA ficaria quase igual ao da equipe.
 *
 * A CAIXA DE TEXTO SÓ ABRE COM A CONVERSA ASSUMIDA. Sem isso, o atendente
 * responderia junto com a IA, e o paciente receberia duas versões da mesma
 * resposta — de duas pessoas que não sabem uma da outra.
 *
 * NO CELULAR, A JANELA É A TELA INTEIRA (ver `Conversas`): ganha a seta de
 * voltar, os botões encolhem para caber o nome, e o Enter quebra a linha em
 * vez de enviar — teclado de celular não tem Shift, e quem envia é o botão,
 * como no próprio WhatsApp.
 *
 * A CAIXA CRESCE COM O TEXTO, até `ALTURA_MAXIMA`; dali em diante, rola. Com
 * altura fixa, uma mensagem longa ficava espiada por duas linhas.
 *
 * RESPOSTAS RÁPIDAS (0040): `/` no começo de uma palavra abre a lista em cima
 * da caixa, e o que vem depois da barra filtra. Setas escolhem, Enter ou Tab
 * coloca o texto NA CAIXA (não envia), Esc fecha.
 */

/** Até onde a caixa de texto cresce, em px. */
const ALTURA_MAXIMA = { celular: 160, computador: 240 }

const FONTE = "'Plus Jakarta Sans', sans-serif"

const ESTILO_BALAO: Record<AutorMensagem, React.CSSProperties> = {
  paciente:  { background: '#FFFFFF', border: '1px solid #DCE6EA', color: '#16232B' },
  agente:    { background: MARCA, border: `1px solid ${MARCA}`, color: '#FFFFFF' },
  atendente: { background: '#16232B', border: '1px solid #16232B', color: '#FFFFFF' },
}

/** Cor não basta: quem enxerga mal, ou lê rápido, se guia pelo ícone. */
const ICONE_AUTOR: Record<AutorMensagem, typeof Bot | null> = {
  paciente: null,
  agente: Bot,
  atendente: UserCheck,
}

/* ──────────────────────────────────────────────
   A mídia — o bucket é privado, então tudo aqui
   passa por URL assinada, buscada na montagem.
────────────────────────────────────────────── */
function Midia({ mensagem }: { mensagem: MensagemWhatsapp }) {
  const [url, setUrl] = useState<string | null>(null)
  const [falhou, setFalhou] = useState(false)

  useEffect(() => {
    let vivo = true
    if (!mensagem.midia_url) return
    urlDaMidia(mensagem.midia_url)
      .then((u) => { if (vivo) { setUrl(u); setFalhou(!u) } })
      .catch(() => { if (vivo) setFalhou(true) })
    return () => { vivo = false }
  }, [mensagem.midia_url])

  if (falhou) {
    return <div style={{ fontSize: 11.5, opacity: 0.75 }}>Não consegui abrir o arquivo.</div>
  }
  if (!url) {
    return <div style={{ fontSize: 11.5, opacity: 0.75 }}>Carregando…</div>
  }

  if (mensagem.tipo === 'imagem') {
    return (
      <a href={url} target="_blank" rel="noreferrer">
        <img src={url} alt="Foto enviada pelo cliente"
          style={{ maxWidth: 'min(260px, 100%)', maxHeight: 300, borderRadius: 9, display: 'block' }} />
      </a>
    )
  }

  if (mensagem.tipo === 'audio') {
    return <audio controls src={url} style={{ maxWidth: 'min(260px, 100%)', display: 'block' }} />
  }

  return (
    <a href={url} target="_blank" rel="noreferrer"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'inherit' }}>
      <FileText size={14} /> Abrir arquivo
    </a>
  )
}

/* ──────────────────────────────────────────────
   Um balão
────────────────────────────────────────────── */
function Balao({ mensagem, mostrarAutor, celular }: {
  mensagem: MensagemWhatsapp; mostrarAutor: boolean; celular: boolean
}) {
  const doPaciente = mensagem.autor === 'paciente'
  const temMidia = !!mensagem.midia_url && mensagem.tipo !== 'texto'
  const Icone = ICONE_AUTOR[mensagem.autor]

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: doPaciente ? 'flex-start' : 'flex-end', marginBottom: 8,
    }}>
      {mostrarAutor && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 4,
          fontSize: 10, fontWeight: 700, color: '#6B818C', margin: '4px 4px 3px',
        }}>
          {Icone && <Icone size={10} />}
          {nomeDoAutor(mensagem.autor)}
        </div>
      )}

      <div style={{
        ...ESTILO_BALAO[mensagem.autor],
        // 68% de 375px deixaria uma palavra por linha.
        maxWidth: celular ? '85%' : '68%', padding: '9px 12px 7px', borderRadius: 12,
        borderBottomLeftRadius: doPaciente ? 3 : 12,
        borderBottomRightRadius: doPaciente ? 12 : 3,
        fontSize: 13.5, lineHeight: 1.55, wordBreak: 'break-word',
      }}>
        {temMidia && (
          <div style={{ marginBottom: mensagem.conteudo ? 7 : 2 }}>
            <Midia mensagem={mensagem} />
          </div>
        )}

        {mensagem.conteudo && (
          <div style={{ whiteSpace: 'pre-wrap' }}>
            {mensagem.tipo === 'audio' && (
              <span style={{ fontSize: 10.5, opacity: 0.7, display: 'block', marginBottom: 2 }}>
                transcrição
              </span>
            )}
            {mensagem.conteudo}
          </div>
        )}

        <div style={{
          // No balão cheio o texto é branco, e 0.6 já some no azul.
          fontSize: 9.5, opacity: doPaciente ? 0.55 : 0.78, marginTop: 4,
          textAlign: doPaciente ? 'left' : 'right',
        }}>
          {hora(mensagem.criada_em)}
        </div>
      </div>
    </div>
  )
}

/* ──────────────────────────────────────────────
   A janela
────────────────────────────────────────────── */
interface Props {
  conversa: ConversaResumo | null
  mensagens: MensagemWhatsapp[]
  carregando: boolean
  enviando: boolean
  erro: string
  onEnviar: (texto: string) => void
  onAssumir: () => void
  onDevolver: () => void
  painelAberto: boolean
  onAlternarPainel: () => void
  /** Os números da empresa. Com mais de um, o cabeçalho diz por qual a conversa vai. */
  numeros: NumeroResumo[]
  /** Só no celular, onde a conversa toma o lugar da lista. */
  onVoltar?: () => void
  /** Quem está logado — para saber quais respostas rápidas são suas. */
  usuarioId: string | null
}

export default function JanelaConversa({
  conversa, mensagens, carregando, enviando, erro, onEnviar, onAssumir, onDevolver,
  painelAberto, onAlternarPainel, numeros, onVoltar, usuarioId,
}: Props) {
  const { nome: nomeAgente, porExtenso: agentePorExtenso } = useAgente()
  const celular = useCelular()
  const ehAdmin = useEhAdmin()
  const lateral = celular ? 12 : 20
  const [texto, setTexto] = useState('')
  const fim = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' })
  }, [mensagens, conversa?.lead_id])

  // ── A caixa de texto e as respostas rápidas ──────────────────────────────
  const caixa = useRef<HTMLTextAreaElement | null>(null)
  const composicao = useRef<HTMLDivElement | null>(null)
  const [cursor, setCursor] = useState(0)
  const [respostas, setRespostas] = useState<RespostaRapida[]>([])
  const [carregandoRespostas, setCarregandoRespostas] = useState(true)
  const [ativa, setAtiva] = useState(0)
  /** Onde começa o atalho que a pessoa fechou com Esc — a lista não reabre nele. */
  const [dispensada, setDispensada] = useState<number | null>(null)
  /** `null` = painel fechado; texto = o atalho que já vem preenchido em "Criar". */
  const [painelRespostas, setPainelRespostas] = useState<string | null>(null)

  const recarregarRespostas = useCallback(() =>
    listarRespostas()
      .then((r) => { setRespostas(r); setCarregandoRespostas(false) })
      .catch(() => { setCarregandoRespostas(false) }),
  [])

  useEffect(() => { recarregarRespostas() }, [recarregarRespostas])

  const assumida = !!conversa?.agente_pausado
  const atalho = assumida ? atalhoNoCursor(texto, cursor) : null
  const listaAberta = !!atalho && dispensada !== atalho.inicio && painelRespostas === null
  const filtradas = atalho ? filtrarRespostas(respostas, atalho.busca) : []
  const ativaSegura = Math.min(ativa, Math.max(filtradas.length - 1, 0))

  // Cresce com o texto. `auto` primeiro, senão ela nunca encolhe de volta; o
  // +2 é a borda, que o `scrollHeight` não conta.
  useLayoutEffect(() => {
    const el = caixa.current
    if (!el) return
    const maxima = celular ? ALTURA_MAXIMA.celular : ALTURA_MAXIMA.computador
    el.style.height = 'auto'
    const altura = el.scrollHeight + 2
    el.style.height = `${Math.min(altura, maxima)}px`
    el.style.overflowY = altura > maxima ? 'auto' : 'hidden'
  }, [texto, assumida, celular])

  // Clicar fora da caixa e da lista fecha a lista.
  const inicioDoAtalho = atalho?.inicio ?? null
  useEffect(() => {
    if (!listaAberta || inicioDoAtalho === null) return
    const fora = (e: PointerEvent) => {
      if (!composicao.current?.contains(e.target as Node)) setDispensada(inicioDoAtalho)
    }
    document.addEventListener('pointerdown', fora)
    return () => { document.removeEventListener('pointerdown', fora) }
  }, [listaAberta, inicioDoAtalho])

  if (!conversa) {
    return (
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', gap: 10, padding: 40, textAlign: 'center',
      }}>
        <MessagesSquare size={30} color="#B6C6CD" />
        <div style={{ fontSize: 14, fontWeight: 700, color: '#16232B' }}>
          Escolha uma conversa
        </div>
        <div style={{ fontSize: 12.5, color: '#6B818C', maxWidth: 320, lineHeight: 1.6 }}>
          Aqui você lê o que a {agentePorExtenso} respondeu e, quando precisar, assume a
          conversa para falar você mesmo.
        </div>
      </div>
    )
  }

  const nome = conversa.nome_lead?.trim() || formatarParaExibicao(conversa.whatsapp_lead) || 'Sem nome'

  function enviar() {
    const limpo = texto.trim()
    if (!limpo || enviando) return
    onEnviar(limpo)
    setTexto('')
    setCursor(0)
  }

  function aoDigitar(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const valor = e.target.value
    const pos = e.target.selectionStart ?? valor.length
    const antes = atalhoNoCursor(texto, cursor)
    const agora = atalhoNoCursor(valor, pos)
    // A lista acabou de abrir: relê, para trazer o que outra pessoa criou.
    if (agora && !antes) recarregarRespostas()
    if (agora?.busca !== antes?.busca) setAtiva(0)
    if (!agora) setDispensada(null)
    setTexto(valor)
    setCursor(pos)
  }

  /** Troca o `/atalho` digitado pelo texto da resposta, e devolve o foco. */
  function escolher(r: RespostaRapida) {
    if (!atalho) return
    const novo = texto.slice(0, atalho.inicio) + r.texto + texto.slice(cursor)
    const pos = atalho.inicio + r.texto.length
    setTexto(novo)
    setCursor(pos)
    setAtiva(0)
    requestAnimationFrame(() => {
      caixa.current?.focus()
      caixa.current?.setSelectionRange(pos, pos)
    })
  }

  function aoTeclar(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (listaAberta && atalho) {
      const n = filtradas.length
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); setAtiva((ativaSegura + 1) % n); return }
      if (e.key === 'ArrowUp' && n) { e.preventDefault(); setAtiva((ativaSegura - 1 + n) % n); return }
      if (((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') && n) {
        e.preventDefault()
        escolher(filtradas[ativaSegura])
        return
      }
      if (e.key === 'Escape') { e.preventDefault(); setDispensada(atalho.inicio); return }
    }
    if (!celular && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar() }
  }

  function abrirPainel(criar: boolean) {
    // Em "Criar", o que foi digitado depois da barra já vem como atalho — se
    // ainda não existir um igual.
    const busca = atalho?.busca ?? ''
    setPainelRespostas(criar && busca && !respostas.some((r) => r.atalho === busca) ? busca : '')
  }

  function fecharPainel() {
    setPainelRespostas(null)
    requestAnimationFrame(() => caixa.current?.focus())
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, height: '100%' }}>

      {/* Cabeçalho */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: celular ? 8 : 12, padding: `${celular ? 10 : 13}px ${lateral}px`,
        borderBottom: '1px solid #DCE6EA', background: '#fff', flexShrink: 0,
      }}>
        {onVoltar && (
          <button onClick={onVoltar} title="Voltar para as conversas"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 36, height: 36, margin: '0 -2px 0 -6px', borderRadius: 9,
              border: 'none', background: 'none', cursor: 'pointer', color: '#16232B', flexShrink: 0,
            }}>
            <ArrowLeft size={20} />
          </button>
        )}

        <div style={{
          width: celular ? 34 : 38, height: celular ? 34 : 38, borderRadius: '50%', background: MARCA_SUAVE, color: MARCA,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 14, fontWeight: 700, flexShrink: 0,
        }}>
          {nome.charAt(0).toUpperCase()}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              fontSize: 14, fontWeight: 700, color: '#16232B',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {nome}
            </span>
            <Link to={`/leads/${conversa.lead_id}`}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11,
                color: MARCA, textDecoration: 'none', fontWeight: 600, flexShrink: 0,
              }}>
              ficha <ExternalLink size={10} />
            </Link>
          </div>
          <div style={{
            fontSize: 11.5, color: '#6B818C',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {formatarParaExibicao(conversa.whatsapp_lead)}
            {/* Por qual número a resposta vai sair. Com um número só, dizer
                isso é ruído; com dois, é a diferença entre a recepção e o
                comercial responderem pela pessoa errada. */}
            {numeros.length > 1 && conversa.numero_id && (
              <> · pelo número <strong style={{ fontWeight: 600 }}>
                {numeros.find((n) => n.id === conversa.numero_id)?.apelido ?? 'removido'}
              </strong></>
            )}
          </div>
        </div>

        {/* No celular os botões encolhem para "Devolver" e "Assumir": com o
            texto inteiro, sobrava espaço só para a inicial do nome. */}
        {assumida ? (
          <button onClick={onDevolver}
            title={`Devolver para a ${nomeAgente}`}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: celular ? '7px 10px' : '7px 13px',
              borderRadius: 9, border: '1px solid #DCE6EA', background: '#fff',
              cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: '#16232B',
              fontFamily: FONTE, flexShrink: 0,
            }}>
            <Undo2 size={13} /> {celular ? 'Devolver' : `Devolver para a ${nomeAgente}`}
          </button>
        ) : (
          <button onClick={onAssumir}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: celular ? '7px 10px' : '7px 13px',
              borderRadius: 9, border: 'none', background: MARCA, color: '#fff',
              cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
              fontFamily: FONTE, flexShrink: 0,
            }}>
            <UserCheck size={13} /> {celular ? 'Assumir' : 'Assumir conversa'}
          </button>
        )}

        <button onClick={onAlternarPainel}
          title={painelAberto ? 'Esconder os dados da pessoa' : 'Ver os dados da pessoa'}
          style={{
            display: 'flex', alignItems: 'center', padding: 8, borderRadius: 9,
            border: '1px solid #DCE6EA', background: painelAberto ? MARCA_SUAVE : '#fff',
            cursor: 'pointer', color: painelAberto ? MARCA : '#6B818C', flexShrink: 0,
          }}>
          {painelAberto ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
        </button>
      </div>

      {/* Quem está atendendo */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 7, padding: `7px ${lateral}px`,
        background: assumida ? '#FFFBEB' : '#F7FAFB',
        borderBottom: `1px solid ${assumida ? '#FDE68A' : '#EDF2F4'}`,
        fontSize: 11.5, color: assumida ? '#92400E' : '#6B818C', flexShrink: 0,
      }}>
        {assumida ? <UserCheck size={12} style={{ flexShrink: 0 }} /> : <Bot size={12} style={{ flexShrink: 0 }} />}
        {assumida
          ? <span>
              <strong>Você está atendendo.</strong> A {nomeAgente} não responde nesta
              conversa{conversa.assumido_por_nome ? ` — assumida por ${conversa.assumido_por_nome}` : ''}.
            </span>
          : <span><strong>A {agentePorExtenso} está atendendo.</strong> Assuma a conversa para responder você mesmo.</span>}
      </div>

      {/* Mensagens */}
      <div style={{ flex: 1, overflowY: 'auto', padding: `16px ${lateral}px`, background: '#F2F6F7' }}>
        {carregando && mensagens.length === 0 && (
          <div style={{ textAlign: 'center', fontSize: 12.5, color: '#6B818C', padding: 20 }}>
            Carregando a conversa…
          </div>
        )}

        {mensagens.map((m, i) => {
          const anterior = mensagens[i - 1]
          const dia = diaPorExtenso(m.criada_em)
          const novoDia = !anterior || diaPorExtenso(anterior.criada_em) !== dia

          return (
            <div key={m.id}>
              {novoDia && (
                <div style={{ textAlign: 'center', margin: '14px 0 12px' }}>
                  <span style={{
                    background: '#DCE6EA', color: '#16232B', fontSize: 10.5, fontWeight: 600,
                    padding: '3px 11px', borderRadius: 20,
                  }}>
                    {dia}
                  </span>
                </div>
              )}
              <Balao mensagem={m} mostrarAutor={!anterior || anterior.autor !== m.autor} celular={celular} />
            </div>
          )
        })}
        <div ref={fim} />
      </div>

      {/* Caixa de resposta */}
      <div style={{ borderTop: '1px solid #DCE6EA', background: '#fff', padding: `${celular ? 10 : 12}px ${lateral}px`, flexShrink: 0 }}>
        {erro && (
          <div style={{
            marginBottom: 9, padding: '8px 12px', background: '#FEF2F2',
            border: '1px solid #FECACA', borderRadius: 8, fontSize: 12, color: '#DC2626',
          }}>
            {erro}
          </div>
        )}

        {assumida ? (
          <div ref={composicao} style={{ position: 'relative', display: 'flex', gap: 9, alignItems: 'flex-end' }}>
            {listaAberta && atalho && (
              <ListaDeAtalhos
                respostas={filtradas}
                busca={atalho.busca}
                total={respostas.length}
                carregando={carregandoRespostas}
                ativa={ativaSegura}
                onEscolher={escolher}
                onPassar={setAtiva}
                onCriar={() => abrirPainel(true)}
                onEditar={() => abrirPainel(false)}
              />
            )}
            <textarea
              ref={caixa}
              value={texto}
              onChange={aoDigitar}
              onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
              onKeyDown={aoTeclar}
              rows={1}
              placeholder={celular
                ? 'Escreva a resposta… ( / respostas rápidas)'
                : 'Escreva a resposta… (/ abre as respostas rápidas, Enter envia, Shift+Enter quebra a linha)'}
              style={{
                flex: 1, minWidth: 0, padding: '10px 13px', borderRadius: 10, border: '1px solid #DCE6EA',
                fontSize: 13.5, fontFamily: FONTE, color: '#16232B', outline: 'none',
                resize: 'none', minHeight: 40, lineHeight: 1.5, overflowY: 'hidden',
                boxSizing: 'border-box', background: '#fff',
              }}
              onFocus={(e) => (e.target.style.borderColor = MARCA)}
              onBlur={(e) => (e.target.style.borderColor = '#DCE6EA')}
            />
            <button
              onClick={enviar}
              disabled={enviando || !texto.trim()}
              title="Enviar"
              style={{
                display: 'flex', alignItems: 'center', gap: 6, padding: celular ? '10px 13px' : '10px 17px',
                borderRadius: 10, border: 'none',
                background: enviando || !texto.trim() ? '#B6C6CD' : MARCA,
                color: '#fff', cursor: enviando || !texto.trim() ? 'not-allowed' : 'pointer',
                fontSize: 13, fontWeight: 600, fontFamily: FONTE, flexShrink: 0,
              }}>
              <Send size={14} /> {celular ? null : enviando ? 'Enviando…' : 'Enviar'}
            </button>
          </div>
        ) : (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 14, flexWrap: 'wrap',
          }}>
            <span style={{ fontSize: 12.5, color: '#6B818C', lineHeight: 1.55 }}>
              Para escrever para esta pessoa, <strong>assuma a conversa</strong> — assim
              a {nomeAgente} para de responder e vocês dois não falam ao mesmo tempo.
            </span>
            <button onClick={onAssumir}
              style={{
                display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px',
                borderRadius: 10, border: 'none', background: MARCA, color: '#fff',
                cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: FONTE,
              }}>
              <UserCheck size={14} /> Assumir conversa
            </button>
          </div>
        )}
      </div>

      {painelRespostas !== null && (
        <PainelRespostasRapidas
          respostas={respostas}
          usuarioId={usuarioId}
          ehAdmin={ehAdmin}
          atalhoInicial={painelRespostas}
          onMudou={recarregarRespostas}
          onFechar={fecharPainel}
        />
      )}
    </div>
  )
}
