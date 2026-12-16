import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Zap, X, Plus, Pencil, Trash2 } from 'lucide-react'
import ModalPortal from './ModalPortal'
import ConfirmDeleteModal from './ConfirmDeleteModal'
import {
  arrumarAtalho, problemaNoAtalho, criarResposta, alterarResposta, excluirResposta,
  podeEditar, podeExcluir, TEXTO_MAXIMO, type RespostaRapida,
} from '../lib/respostasRapidas'
import { MARCA, MARCA_SUAVE } from '../lib/marca'
import { useCelular } from '../lib/tela'

/**
 * As respostas rápidas em Conversas (migração 0040). Duas peças:
 *
 *   ListaDeAtalhos          a lista que abre em cima da caixa de texto quando
 *                           a pessoa digita `/`
 *   PainelRespostasRapidas  o painel da direita, para criar, editar e excluir
 *
 * Escolher uma resposta COLOCA o texto na caixa, e não envia: quem atende
 * confere, ajusta o que for daquela conversa, e só então envia.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

const CAMPO: CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 9, border: '1px solid #DCE6EA',
  fontSize: 13, fontFamily: FONTE, color: '#16232B', outline: 'none',
  boxSizing: 'border-box', background: '#fff',
}

/* ──────────────────────────────────────────────
   A lista em cima da caixa de texto
   ────────────────────────────────────────────── */

interface PropsLista {
  respostas: RespostaRapida[]
  /** O que vem depois da barra. */
  busca: string
  /** Quantas a equipe tem, ao todo — para dizer "nenhuma ainda" ou "nenhuma com…". */
  total: number
  carregando: boolean
  ativa: number
  onEscolher: (r: RespostaRapida) => void
  onPassar: (i: number) => void
  onCriar: () => void
  onEditar: () => void
}

export function ListaDeAtalhos({
  respostas, busca, total, carregando, ativa, onEscolher, onPassar, onCriar, onEditar,
}: PropsLista) {
  const lista = useRef<HTMLDivElement | null>(null)

  // A escolhida pelas setas fica sempre à vista.
  useEffect(() => {
    lista.current?.querySelector<HTMLElement>(`[data-indice="${ativa}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [ativa])

  const vazia = carregando ? 'Carregando as respostas…'
    : total === 0 ? 'Nenhuma resposta rápida ainda.'
    : `Nenhuma resposta com /${busca}.`

  return (
    <div
      // Sem isto, o clique tira o foco da caixa de texto antes de chegar ao
      // botão, e a lista fecha no meio do caminho.
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'absolute', left: 0, right: 0, bottom: 'calc(100% + 8px)', zIndex: 20,
        background: '#fff', border: '1px solid #DCE6EA', borderRadius: 12,
        boxShadow: '0 8px 28px rgba(22,35,43,0.12)', overflow: 'hidden',
      }}>
      <div ref={lista} style={{ maxHeight: 260, overflowY: 'auto' }}>
        {respostas.length === 0 ? (
          <div style={{ padding: '14px 16px', fontSize: 12.5, color: '#6B818C' }}>{vazia}</div>
        ) : respostas.map((r, i) => (
          <button key={r.id} data-indice={i}
            onClick={() => onEscolher(r)}
            onMouseEnter={() => onPassar(i)}
            style={{
              display: 'block', width: '100%', textAlign: 'left', padding: '9px 16px',
              border: 'none', borderBottom: '1px solid #F2F6F7',
              background: i === ativa ? MARCA_SUAVE : '#fff',
              cursor: 'pointer', fontFamily: FONTE,
            }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: MARCA }}>/{r.atalho}</div>
            <div style={{
              fontSize: 12.5, color: '#16232B', marginTop: 2,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {r.texto}
            </div>
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', borderTop: '1px solid #EDF2F4', background: '#F7FAFB' }}>
        <button onClick={onCriar} style={botaoDoRodape(true)}>
          <Plus size={14} /> Criar resposta
        </button>
        <button onClick={onEditar} style={{ ...botaoDoRodape(false), borderLeft: '1px solid #EDF2F4' }}>
          <Pencil size={13} /> Editar respostas
        </button>
      </div>
    </div>
  )
}

function botaoDoRodape(marca: boolean): CSSProperties {
  return {
    flex: 1, display: 'flex', alignItems: 'center', justifyContent: marca ? 'flex-start' : 'center',
    gap: 7, padding: '11px 16px', border: 'none', background: 'none', cursor: 'pointer',
    fontSize: 12.5, fontWeight: 600, fontFamily: FONTE, color: marca ? MARCA : '#16232B',
  }
}

/* ──────────────────────────────────────────────
   O formulário — o mesmo para criar e editar
   ────────────────────────────────────────────── */

interface PropsFormulario {
  atalhoInicial?: string
  textoInicial?: string
  rotulo: string
  salvandoRotulo: string
  onSalvar: (atalho: string, texto: string) => Promise<void>
  onCancelar?: () => void
  /** Limpa os campos depois de salvar — o de criar, que fica aberto para a próxima. */
  limparAoSalvar?: boolean
  focar?: boolean
}

function Formulario({
  atalhoInicial = '', textoInicial = '', rotulo, salvandoRotulo,
  onSalvar, onCancelar, limparAoSalvar, focar,
}: PropsFormulario) {
  const [atalho, setAtalho] = useState(atalhoInicial)
  const [texto, setTexto] = useState(textoInicial)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const campoAtalho = useRef<HTMLInputElement | null>(null)
  const campoTexto = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (!focar) return
    // Com o atalho já vindo da conversa, o que falta é o texto.
    if (atalhoInicial) campoTexto.current?.focus()
    else campoAtalho.current?.focus()
  }, [focar, atalhoInicial])

  const limpo = arrumarAtalho(atalho)
  const pronto = !!limpo && !!texto.trim() && !salvando

  async function salvar() {
    const problema = problemaNoAtalho(limpo)
    if (problema) { setErro(problema); return }
    if (!texto.trim()) { setErro('Escreva o texto da resposta.'); return }
    setSalvando(true)
    setErro('')
    try {
      await onSalvar(limpo, texto.trim())
      if (limparAoSalvar) { setAtalho(''); setTexto('') }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui salvar.')
    }
    setSalvando(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: '#6B818C' }}>/</span>
        <input ref={campoAtalho} value={atalho}
          onChange={(e) => { setAtalho(e.target.value.replace(/\s/g, '')); setErro('') }}
          placeholder="atalho (ex.: pix)"
          maxLength={31}
          style={CAMPO}
          onFocus={(e) => (e.target.style.borderColor = MARCA)}
          onBlur={(e) => (e.target.style.borderColor = '#DCE6EA')}
        />
      </div>
      <textarea ref={campoTexto} value={texto}
        onChange={(e) => { setTexto(e.target.value); setErro('') }}
        placeholder="O texto que o atalho coloca na conversa…"
        maxLength={TEXTO_MAXIMO}
        rows={4}
        style={{ ...CAMPO, resize: 'vertical', minHeight: 84, lineHeight: 1.5 }}
        onFocus={(e) => (e.target.style.borderColor = MARCA)}
        onBlur={(e) => (e.target.style.borderColor = '#DCE6EA')}
      />
      {erro && <div style={{ fontSize: 12, color: '#DC2626' }}>{erro}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        {onCancelar && (
          <button onClick={onCancelar} disabled={salvando}
            style={{
              padding: '8px 14px', borderRadius: 9, border: '1px solid #DCE6EA', background: '#fff',
              cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: '#16232B', fontFamily: FONTE,
            }}>
            Cancelar
          </button>
        )}
        <button onClick={salvar} disabled={!pronto}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, padding: '8px 15px', borderRadius: 9,
            border: 'none', background: pronto ? MARCA : '#B6C6CD', color: '#fff',
            cursor: pronto ? 'pointer' : 'not-allowed', fontSize: 12.5, fontWeight: 600, fontFamily: FONTE,
          }}>
          {salvando ? salvandoRotulo : rotulo}
        </button>
      </div>
    </div>
  )
}

/* ──────────────────────────────────────────────
   O painel da direita
   ────────────────────────────────────────────── */

interface PropsPainel {
  respostas: RespostaRapida[]
  usuarioId: string | null
  ehAdmin: boolean
  /** O atalho digitado na conversa, quando o painel abre por "Criar resposta". */
  atalhoInicial: string
  onMudou: () => void | Promise<void>
  onFechar: () => void
}

export function PainelRespostasRapidas({
  respostas, usuarioId, ehAdmin, atalhoInicial, onMudou, onFechar,
}: PropsPainel) {
  const celular = useCelular()
  const [editando, setEditando] = useState<string | null>(null)
  const [excluir, setExcluir] = useState<RespostaRapida | null>(null)
  const [excluindo, setExcluindo] = useState(false)
  const [erroExcluir, setErroExcluir] = useState('')

  // Esc fecha — menos com a confirmação aberta, que é por cima e tem o próprio X.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !excluir) onFechar() }
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('keydown', esc) }
  }, [excluir, onFechar])

  async function confirmarExclusao() {
    if (!excluir) return
    setExcluindo(true)
    setErroExcluir('')
    try {
      await excluirResposta(excluir.id)
      setExcluir(null)
      await onMudou()
    } catch (e) {
      setErroExcluir(e instanceof Error ? e.message : 'Não consegui excluir.')
    }
    setExcluindo(false)
  }

  const minhas = respostas.filter((r) => podeEditar(r, usuarioId)).length

  return (
    <ModalPortal>
      <div onClick={onFechar}
        style={{ position: 'fixed', inset: 0, background: 'rgba(22,35,43,0.35)', zIndex: 60 }} />
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 61,
        width: celular ? '100%' : 440, background: '#fff', display: 'flex', flexDirection: 'column',
        boxShadow: '-8px 0 24px rgba(22,35,43,0.12)', fontFamily: FONTE,
      }}>

        {/* Cabeçalho */}
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 10, padding: '18px 20px 16px',
          borderBottom: '1px solid #EDF2F4', flexShrink: 0,
        }}>
          <Zap size={18} color={MARCA} style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#16232B' }}>Respostas rápidas</div>
            <div style={{ fontSize: 12, color: '#6B818C', lineHeight: 1.55, marginTop: 3 }}>
              As de toda a equipe. Você edita e exclui as que criou
              {ehAdmin ? '; como administrador, também exclui as dos outros.' : '.'}
            </div>
          </div>
          <button onClick={onFechar} title="Fechar"
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: celular ? 9 : 4,
              margin: celular ? -5 : 0, borderRadius: 6, flexShrink: 0, display: 'flex',
            }}>
            <X size={18} color="#6B818C" />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 20px 24px' }}>

          {/* Criar */}
          <Formulario
            atalhoInicial={atalhoInicial}
            rotulo="Criar resposta"
            salvandoRotulo="Criando…"
            limparAoSalvar
            focar
            onSalvar={async (atalho, texto) => { await criarResposta(atalho, texto); await onMudou() }}
          />

          {/* A lista */}
          <div style={{
            margin: '22px 0 10px', fontSize: 11, fontWeight: 700, color: '#6B818C',
            textTransform: 'uppercase', letterSpacing: 0.5,
          }}>
            {respostas.length === 0 ? 'Nenhuma ainda'
              : `${respostas.length} ${respostas.length === 1 ? 'resposta' : 'respostas'}`
                + (minhas ? ` · ${minhas} ${minhas === 1 ? 'sua' : 'suas'}` : '')}
          </div>

          {respostas.length === 0 && (
            <div style={{ fontSize: 12.5, color: '#6B818C', lineHeight: 1.6 }}>
              Crie a primeira aqui em cima. Depois, na conversa, digite <strong>/</strong> e
              escolha a resposta: o texto vai para a caixa, e você confere antes de enviar.
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {respostas.map((r) => {
              const sua = podeEditar(r, usuarioId)
              const apaga = podeExcluir(r, usuarioId, ehAdmin)
              const autor = sua ? 'você' : r.autor?.nome?.trim() || 'usuário excluído'

              if (editando === r.id) {
                return (
                  <div key={r.id} style={{ border: `1px solid ${MARCA}`, borderRadius: 11, padding: 12 }}>
                    <Formulario
                      atalhoInicial={r.atalho}
                      textoInicial={r.texto}
                      rotulo="Salvar"
                      salvandoRotulo="Salvando…"
                      onCancelar={() => setEditando(null)}
                      onSalvar={async (atalho, texto) => {
                        await alterarResposta(r.id, atalho, texto)
                        setEditando(null)
                        await onMudou()
                      }}
                    />
                  </div>
                )
              }

              return (
                <div key={r.id} style={{ border: '1px solid #DCE6EA', borderRadius: 11, padding: '11px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: MARCA }}>/{r.atalho}</span>
                    <span style={{ flex: 1, fontSize: 11, color: '#6B818C' }}>por {autor}</span>
                    {sua && (
                      <button onClick={() => setEditando(r.id)} title="Editar" style={ICONE}>
                        <Pencil size={14} />
                      </button>
                    )}
                    {apaga && (
                      <button onClick={() => { setErroExcluir(''); setExcluir(r) }} title="Excluir"
                        style={{ ...ICONE, color: '#DC2626' }}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <div style={{
                    fontSize: 12.5, color: '#16232B', lineHeight: 1.55, marginTop: 5,
                    whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  }}>
                    {r.texto}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {excluir && (
        <ConfirmDeleteModal
          itemName={`/${excluir.atalho}`}
          title="Excluir resposta rápida"
          message={podeEditar(excluir, usuarioId) ? undefined : (
            <>
              A resposta <strong style={{ color: '#16232B' }}>/{excluir.atalho}</strong> foi criada
              por {excluir.autor?.nome?.trim() || 'um usuário que já foi excluído'}. Ela sai da
              lista da equipe toda. Essa ação não pode ser desfeita.
            </>
          )}
          loading={excluindo}
          error={erroExcluir}
          onConfirm={confirmarExclusao}
          onClose={() => setExcluir(null)}
        />
      )}
    </ModalPortal>
  )
}

const ICONE: CSSProperties = {
  display: 'flex', padding: 6, borderRadius: 7, border: 'none', background: 'none',
  cursor: 'pointer', color: '#6B818C', flexShrink: 0,
}
