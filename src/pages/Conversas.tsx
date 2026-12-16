import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import ListaConversas from '../components/ListaConversas'
import JanelaConversa from '../components/JanelaConversa'
import PainelLead from '../components/PainelLead'
import ModalPortal from '../components/ModalPortal'
import {
  listarConversas, carregarMensagens, enviarMensagem,
  assumirConversa, devolverConversa, marcarComoLidas,
} from '../lib/conversas'
import { listarNomesDosNumeros, type NumeroResumo } from '../lib/whatsappNumeros'
import { listarTagsDasPessoas, recarregarTags, type TagsPorPessoa } from '../lib/tags'
import { useTela } from '../lib/tela'
import type { ConversaResumo, MensagemWhatsapp } from '../types'

/**
 * A tela Conversas — o WhatsApp da clínica dentro do sistema.
 *
 * ⚠️ REALTIME ASSINA A TABELA, NUNCA A VIEW. A lista vem de `conversas_lista`,
 * mas a assinatura é em `mensagens_whatsapp` e `crm_clinica_dados`: o Postgres
 * só replica tabela. Assinar a view não dá erro — simplesmente nunca dispara.
 *
 * Chega evento, a lista é RELIDA em vez de remendada com o payload. O payload
 * traz a linha da tabela; a lista precisa da última mensagem, do contador de
 * não lidas e do nome de quem assumiu, que são calculados na view.
 *
 * ── NO CELULAR, UMA COLUNA DE CADA VEZ ─────────────────────────────────────
 *
 * Lista, conversa e ficha são três colunas — 330 + o resto + 300. No celular
 * cabe uma: sem conversa escolhida, a lista; com uma escolhida, a conversa,
 * com a seta de voltar. É o desenho do próprio WhatsApp, que é o que a equipe
 * já sabe usar.
 *
 * O painel "Sobre a pessoa" vira camada POR CIMA da conversa no celular e no
 * tablet: no tablet as três colunas até cabem, mas a conversa fica espremida
 * entre duas. Por cima, ele nasce fechado em toda conversa — quem abre é
 * porque quer olhar, e fecha para voltar a responder. A preferência guardada
 * (`conversas.painel`) é só a do computador, onde ele fica ao lado.
 */
export default function Conversas() {
  const [params, setParams] = useSearchParams()
  const tela = useTela()
  const celular = tela === 'celular'
  const painelAoLado = tela === 'computador'

  const [conversas, setConversas] = useState<ConversaResumo[]>([])
  const [selecionada, setSelecionada] = useState<string | null>(params.get('lead'))
  const [mensagens, setMensagens] = useState<MensagemWhatsapp[]>([])

  const [carregandoLista, setCarregandoLista] = useState(true)
  const [carregandoConversa, setCarregandoConversa] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [usuarioId, setUsuarioId] = useState<string | null>(null)

  // Os números da empresa, só o nome de cada um — para a etiqueta e o filtro
  // (0031). Lidos uma vez: número novo é coisa rara, e aparece no próximo F5.
  const [numerosDaEmpresa, setNumerosDaEmpresa] = useState<NumeroResumo[]>([])
  useEffect(() => { listarNomesDosNumeros().then(setNumerosDaEmpresa) }, [])

  // Quem tem cada tag (0041) — para o cartão e o filtro da lista. Relido quando
  // alguém, daqui ou de outra tela, põe ou tira uma (Realtime, mais abaixo).
  const [tagsPorPessoa, setTagsPorPessoa] = useState<TagsPorPessoa>(new Map())
  const recarregarTagsDasPessoas = useCallback(() =>
    listarTagsDasPessoas().then(setTagsPorPessoa).catch(() => { /* a lista segue sem tags */ }),
  [])
  useEffect(() => { recarregarTagsDasPessoas() }, [recarregarTagsDasPessoas])

  // Aberto ou fechado é preferência de quem usa, e sobrevive ao F5. Se falhar
  // (navegador anônimo, site data bloqueado), abre — que é o padrão útil.
  const [painelAberto, setPainelAberto] = useState(() => {
    try { return localStorage.getItem('conversas.painel') !== 'fechado' } catch { return true }
  })

  // O painel por cima (celular e tablet) não mexe na preferência do computador.
  const [painelPorCima, setPainelPorCima] = useState(false)

  function alternarPainel() {
    if (!painelAoLado) { setPainelPorCima((antes) => !antes); return }
    setPainelAberto((antes) => {
      const agora = !antes
      try { localStorage.setItem('conversas.painel', agora ? 'aberto' : 'fechado') } catch { /* segue */ }
      return agora
    })
  }

  const painelVisivel = painelAoLado ? painelAberto : painelPorCima

  useEffect(() => {
    if (!painelPorCima) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPainelPorCima(false) }
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('keydown', esc) }
  }, [painelPorCima])

  // O callback do Realtime é criado uma vez e enxergaria para sempre o valor
  // inicial de `selecionada`. O ref é o que o mantém em dia.
  const abertaRef = useRef<string | null>(selecionada)
  useEffect(() => { abertaRef.current = selecionada }, [selecionada])

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUsuarioId(data.user?.id ?? null))
  }, [])

  // Escritas em `.then()`, e não com `await`, porque estas duas rodam dentro de
  // efeito: o React avisa que `setState` no corpo do efeito encadeia render em
  // cima de render. Dentro do callback não encadeia — é o mesmo padrão do CRM.
  const recarregarLista = useCallback(() =>
    listarConversas()
      .then((c) => { setConversas(c); setCarregandoLista(false) })
      .catch(() => { setErro('Não consegui carregar as conversas.'); setCarregandoLista(false) }),
  [])

  const recarregarMensagens = useCallback((leadId: string) =>
    carregarMensagens(leadId)
      .then((m) => { setMensagens(m); setCarregandoConversa(false) })
      .catch(() => { setErro('Não consegui carregar esta conversa.'); setCarregandoConversa(false) }),
  [])

  useEffect(() => { recarregarLista() }, [recarregarLista])

  // Abrir uma conversa: carrega e zera as não lidas.
  useEffect(() => {
    if (!selecionada) return
    recarregarMensagens(selecionada)
    marcarComoLidas(selecionada).then(recarregarLista)
  }, [selecionada, recarregarMensagens, recarregarLista])

  // Realtime.
  useEffect(() => {
    const canal = supabase
      .channel('conversas')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mensagens_whatsapp' },
        (payload) => {
          const linha = (payload.new ?? payload.old) as { lead_id?: string } | null
          recarregarLista()
          if (linha?.lead_id && linha.lead_id === abertaRef.current) {
            recarregarMensagens(linha.lead_id)
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'crm_clinica_dados' },
        () => recarregarLista(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lead_tags' },
        () => recarregarTagsDasPessoas(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tags' },
        () => { void recarregarTags() },
      )
      .subscribe()

    return () => { supabase.removeChannel(canal) }
  }, [recarregarLista, recarregarMensagens, recarregarTagsDasPessoas])

  const aberta = conversas.find((c) => c.lead_id === selecionada) ?? null

  function selecionar(leadId: string) {
    if (leadId === selecionada) return
    // Limpar aqui, e não no efeito: trocar de conversa mostraria por um
    // instante as mensagens da anterior debaixo do nome da nova.
    setMensagens([])
    setCarregandoConversa(true)
    setErro('')
    setPainelPorCima(false)
    setSelecionada(leadId)
    setParams({ lead: leadId }, { replace: true })
  }

  /** A seta do celular: volta para a lista. */
  function voltarParaLista() {
    setSelecionada(null)
    setMensagens([])
    setErro('')
    setPainelPorCima(false)
    setParams({}, { replace: true })
  }

  async function aoEnviar(texto: string) {
    if (!selecionada) return
    setEnviando(true)
    setErro('')
    try {
      await enviarMensagem(selecionada, texto)
      await recarregarMensagens(selecionada)
      await recarregarLista()
    } catch {
      setErro('A mensagem não saiu. Confira se a Evolution está conectada e tente de novo.')
    }
    setEnviando(false)
  }

  async function aoAssumir() {
    if (!selecionada || !usuarioId) return
    setErro('')
    try {
      await assumirConversa(selecionada, usuarioId)
      await recarregarLista()
    } catch {
      setErro('Não consegui assumir a conversa.')
    }
  }

  async function aoDevolver() {
    if (!selecionada) return
    setErro('')
    try {
      await devolverConversa(selecionada)
      await recarregarLista()
    } catch {
      setErro('Não consegui devolver a conversa.')
    }
  }

  // No celular, a conversa só toma a tela quando ela existe na lista. Um
  // `?lead=` de quem não está nela (link antigo, conversa de outro número
  // filtrado) mostraria a janela vazia, sem cabeçalho e sem seta de voltar.
  const mostrarLista = !celular || !aberta
  const mostrarJanela = !celular || !!aberta

  return (
    // Coluna: a faixa de aviso ocupa a largura inteira, e as três colunas da
    // tela ficam na linha de baixo. `minHeight: 0` no meio é o que deixa elas
    // rolarem por dentro em vez de esticar a página.
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#fff' }}>
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      {mostrarLista && (
        <ListaConversas
          conversas={conversas}
          selecionada={selecionada}
          onSelecionar={selecionar}
          carregando={carregandoLista}
          numeros={numerosDaEmpresa}
          tagsPorPessoa={tagsPorPessoa}
        />
      )}
      {mostrarJanela && (
        <JanelaConversa
          conversa={aberta}
          mensagens={mensagens}
          carregando={carregandoConversa}
          enviando={enviando}
          erro={erro}
          onEnviar={aoEnviar}
          onAssumir={aoAssumir}
          onDevolver={aoDevolver}
          painelAberto={painelVisivel}
          onAlternarPainel={alternarPainel}
          numeros={numerosDaEmpresa}
          onVoltar={celular ? voltarParaLista : undefined}
          usuarioId={usuarioId}
        />
      )}
      {painelAoLado && painelAberto && aberta && (
        // A `key` força a remontagem ao trocar de conversa: sem ela, o painel
        // reaproveitaria o estado anterior e mostraria a foto de quem já saiu.
        <PainelLead key={aberta.lead_id} leadId={aberta.lead_id} onFechar={alternarPainel}
          onTagsMudaram={recarregarTagsDasPessoas} />
      )}
      </div>

      {!painelAoLado && painelPorCima && aberta && (
        <ModalPortal>
          <div
            onClick={() => setPainelPorCima(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(22,35,43,0.35)', zIndex: 60 }}
          />
          <div style={{
            position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 61,
            width: celular ? '100%' : 340, display: 'flex',
            boxShadow: '-8px 0 24px rgba(22,35,43,0.12)',
          }}>
            <PainelLead key={aberta.lead_id} leadId={aberta.lead_id} onFechar={() => setPainelPorCima(false)} largura="100%"
              onTagsMudaram={recarregarTagsDasPessoas} />
          </div>
        </ModalPortal>
      )}
    </div>
  )
}
