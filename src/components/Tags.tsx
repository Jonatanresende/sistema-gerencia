import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Plus, X, Tag as IconeTag, Settings2, Pencil, Trash2, Check } from 'lucide-react'
import ModalPortal from './ModalPortal'
import ConfirmDeleteModal from './ConfirmDeleteModal'
import {
  useTags, corDaTag, tagsDaPessoa, resolverTags, porTag, tirarTag, criarTag,
  renomearTag, excluirTag, contarPessoasComTag, arrumarNome, mesmoNome, NOME_MAXIMO,
  type Tag,
} from '../lib/tags'
import { useEhAdmin } from '../lib/permissoes'
import { MARCA, MARCA_SUAVE } from '../lib/marca'
import { useCelular } from '../lib/tela'

/**
 * As tags na tela (migração 0041). As peças:
 *
 *   EtiquetaTag      a etiqueta redonda e colorida — com ✕ quando se pode tirar
 *   TagsDaPessoa     as tags de um lead + o "+ Tag" (painel de Conversas, ficha)
 *   FiltroDeTags     a lista suspensa "Todas as tags" (Conversas, Leads, Clientes)
 *   PainelDeTags     renomear e excluir — só o administrador chega nele
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

/* ──────────────────────────────────────────────
   A etiqueta
   ────────────────────────────────────────────── */

export function EtiquetaTag({ tag, onTirar, pequena }: {
  tag: Tag
  onTirar?: () => void
  /** A dos cartões de lista: menor, para caber ao lado das outras. */
  pequena?: boolean
}) {
  const cor = corDaTag(tag)
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%',
      background: cor.fundo, border: `1px solid ${cor.borda}`, color: cor.texto,
      borderRadius: 20, padding: pequena ? '1px 7px' : onTirar ? '3px 5px 3px 10px' : '3px 10px',
      fontSize: pequena ? 10 : 11.5, fontWeight: 600, lineHeight: 1.4, fontFamily: FONTE,
    }}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tag.nome}</span>
      {onTirar && (
        <button onClick={onTirar} title={`Tirar a tag ${tag.nome}`}
          style={{
            display: 'flex', alignItems: 'center', background: 'none', border: 'none',
            padding: 1, borderRadius: 10, cursor: 'pointer', color: cor.texto, flexShrink: 0,
          }}>
          <X size={12} />
        </button>
      )}
    </span>
  )
}

/* ──────────────────────────────────────────────
   As tags de uma pessoa
   ────────────────────────────────────────────── */

export function TagsDaPessoa({ leadId, onMudou }: {
  leadId: string
  /** Para a lista ao lado (Conversas) atualizar o cartão na hora. */
  onMudou?: () => void
}) {
  const todas = useTags()
  const ehAdmin = useEhAdmin()
  const [ids, setIds] = useState<string[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [escolhendo, setEscolhendo] = useState(false)
  const [gerenciando, setGerenciando] = useState(false)

  useEffect(() => {
    let vivo = true
    tagsDaPessoa(leadId)
      .then((t) => { if (vivo) { setIds(t); setCarregando(false) } })
      .catch(() => { if (vivo) { setErro('Não consegui carregar as tags.'); setCarregando(false) } })
    return () => { vivo = false }
  }, [leadId])

  const minhas = resolverTags(ids, todas)

  async function por(tag: Tag) {
    setErro('')
    setIds((antes) => antes.includes(tag.id) ? antes : [...antes, tag.id])
    try {
      await porTag(leadId, tag.id)
      onMudou?.()
    } catch (e) {
      setIds((antes) => antes.filter((i) => i !== tag.id))
      setErro(e instanceof Error ? e.message : 'Não consegui pôr a tag.')
    }
  }

  async function tirar(tag: Tag) {
    setErro('')
    setIds((antes) => antes.filter((i) => i !== tag.id))
    try {
      await tirarTag(leadId, tag.id)
      onMudou?.()
    } catch (e) {
      setIds((antes) => antes.includes(tag.id) ? antes : [...antes, tag.id])
      setErro(e instanceof Error ? e.message : 'Não consegui tirar a tag.')
    }
  }

  // A lista de escolha se prende ao bloco, e não ao "+ Tag": no painel de 300px
  // de Conversas, com tags na mesma linha, presa ao botão ela sairia pela
  // direita.
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {minhas.map((t) => <EtiquetaTag key={t.id} tag={t} onTirar={() => { void tirar(t) }} />)}

        <button onClick={() => setEscolhendo((a) => !a)} disabled={carregando}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px',
            borderRadius: 20, border: `1px dashed ${escolhendo ? MARCA : '#B6C6CD'}`,
            background: escolhendo ? MARCA_SUAVE : '#fff', color: escolhendo ? MARCA : '#6B818C',
            cursor: carregando ? 'default' : 'pointer', fontSize: 11.5, fontWeight: 600,
            fontFamily: FONTE, lineHeight: 1.4,
          }}>
          <Plus size={12} /> Tag
        </button>
      </div>

      {escolhendo && (
        <SeletorDeTags
          todas={todas}
          jaTem={ids}
          ehAdmin={ehAdmin}
          onEscolher={(t) => { void por(t) }}
          onCriada={(t) => { void por(t) }}
          onGerenciar={() => { setEscolhendo(false); setGerenciando(true) }}
          onFechar={() => setEscolhendo(false)}
        />
      )}

      {!carregando && minhas.length === 0 && !escolhendo && (
        <div style={{ fontSize: 11.5, color: '#9AAEB6', marginTop: 6 }}>Nenhuma tag ainda.</div>
      )}
      {erro && <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 6 }}>{erro}</div>}

      {gerenciando && <PainelDeTags onFechar={() => setGerenciando(false)} onMudou={onMudou} />}
    </div>
  )
}

/* ──────────────────────────────────────────────
   O "+ Tag": buscar, escolher ou criar
   ────────────────────────────────────────────── */

function SeletorDeTags({ todas, jaTem, ehAdmin, onEscolher, onCriada, onGerenciar, onFechar }: {
  todas: Tag[]
  jaTem: string[]
  ehAdmin: boolean
  onEscolher: (t: Tag) => void
  onCriada: (t: Tag) => void
  onGerenciar: () => void
  onFechar: () => void
}) {
  const [busca, setBusca] = useState('')
  const [ativa, setAtiva] = useState(0)
  const [criando, setCriando] = useState(false)
  const [erro, setErro] = useState('')
  const caixa = useRef<HTMLDivElement | null>(null)

  // Clicar fora ou Esc fecha. "Fora" é fora do bloco — que tem o "+ Tag": sem
  // isso, clicar nele para fechar fecharia aqui e reabriria no clique.
  useEffect(() => {
    const fora = (e: PointerEvent) => {
      if (!caixa.current?.parentElement?.contains(e.target as Node)) onFechar()
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar() }
    document.addEventListener('pointerdown', fora)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', fora)
      document.removeEventListener('keydown', esc)
    }
  }, [onFechar])

  const termo = arrumarNome(busca).toLowerCase()
  const disponiveis = todas.filter((t) => !jaTem.includes(t.id) && t.nome.toLowerCase().includes(termo))
  const existe = todas.some((t) => mesmoNome(t.nome, busca))
  const podeCriar = !!termo && !existe
  // As opções, na ordem em que as setas andam: as tags, e "Criar" por último.
  const total = disponiveis.length + (podeCriar ? 1 : 0)
  const ativaSegura = Math.min(ativa, Math.max(total - 1, 0))

  // Ref, e não só o estado: dois Enter seguidos chegariam antes de o estado
  // virar, e o segundo bateria no nome que o primeiro acabou de criar.
  const criandoAgora = useRef(false)

  async function criar() {
    if (criandoAgora.current) return
    const nome = arrumarNome(busca)
    if (nome.length > NOME_MAXIMO) { setErro(`O nome vai até ${NOME_MAXIMO} caracteres.`); return }
    criandoAgora.current = true
    setCriando(true)
    setErro('')
    try {
      const t = await criarTag(nome)
      setBusca('')
      onCriada(t)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui criar a tag.')
    }
    criandoAgora.current = false
    setCriando(false)
  }

  function escolher(i: number) {
    if (i < disponiveis.length) { onEscolher(disponiveis[i]); setBusca(''); setAtiva(0) }
    else if (podeCriar) void criar()
  }

  return (
    <div ref={caixa} style={{
      position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 30, width: 250, maxWidth: '100%',
      background: '#fff', border: '1px solid #DCE6EA', borderRadius: 12,
      boxShadow: '0 8px 28px rgba(22,35,43,0.14)', overflow: 'hidden', fontFamily: FONTE,
    }}>
      <div style={{ padding: 8, borderBottom: '1px solid #EDF2F4' }}>
        <input autoFocus value={busca}
          onChange={(e) => { setBusca(e.target.value); setAtiva(0); setErro('') }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && total) { e.preventDefault(); setAtiva((ativaSegura + 1) % total) }
            if (e.key === 'ArrowUp' && total) { e.preventDefault(); setAtiva((ativaSegura - 1 + total) % total) }
            if (e.key === 'Enter' && total) { e.preventDefault(); escolher(ativaSegura) }
          }}
          maxLength={NOME_MAXIMO + 5}
          placeholder="Buscar ou criar tag"
          style={{
            width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid #DCE6EA',
            fontSize: 12.5, fontFamily: FONTE, color: '#16232B', outline: 'none', boxSizing: 'border-box',
          }}
        />
      </div>

      <div style={{ maxHeight: 220, overflowY: 'auto', padding: '4px 0' }}>
        {disponiveis.map((t, i) => (
          <button key={t.id} onClick={() => escolher(i)} onMouseEnter={() => setAtiva(i)}
            style={{ ...OPCAO, background: i === ativaSegura ? '#F2F6F7' : '#fff' }}>
            <span style={{
              width: 9, height: 9, borderRadius: '50%', flexShrink: 0,
              background: corDaTag(t).texto,
            }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.nome}</span>
          </button>
        ))}

        {podeCriar && (
          <button onClick={() => escolher(disponiveis.length)} disabled={criando}
            onMouseEnter={() => setAtiva(disponiveis.length)}
            style={{
              ...OPCAO, color: MARCA, fontWeight: 600,
              background: ativaSegura === disponiveis.length ? MARCA_SUAVE : '#fff',
            }}>
            <Plus size={13} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {criando ? 'Criando…' : `Criar "${arrumarNome(busca)}"`}
            </span>
          </button>
        )}

        {total === 0 && (
          <div style={{ padding: '8px 12px', fontSize: 12, color: '#6B818C', lineHeight: 1.5 }}>
            {todas.length === 0
              ? 'A equipe ainda não tem tags. Escreva um nome para criar a primeira.'
              : termo ? 'Esta pessoa já tem essa tag.' : 'Esta pessoa já tem todas as tags.'}
          </div>
        )}
      </div>

      {erro && <div style={{ padding: '0 12px 8px', fontSize: 11.5, color: '#DC2626' }}>{erro}</div>}

      <div style={{
        borderTop: '1px solid #EDF2F4', background: '#F7FAFB', padding: '8px 12px',
        fontSize: 11, color: '#6B818C', lineHeight: 1.5,
      }}>
        {ehAdmin ? (
          <button onClick={onGerenciar}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none',
              padding: 0, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#16232B', fontFamily: FONTE,
            }}>
            <Settings2 size={13} /> Gerenciar tags
          </button>
        ) : (
          <>A tag criada fica para a equipe toda. Só o administrador renomeia ou exclui.</>
        )}
      </div>
    </div>
  )
}

const OPCAO: CSSProperties = {
  width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px',
  border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 12.5, color: '#16232B',
  fontFamily: FONTE,
}

/* ──────────────────────────────────────────────
   O filtro das listas
   ────────────────────────────────────────────── */

export function FiltroDeTags({ valor, onMudar, estilo }: {
  /** O id da tag escolhida, ou `''` para todas. */
  valor: string
  onMudar: (id: string) => void
  estilo?: CSSProperties
}) {
  const todas = useTags()
  // Sem tag nenhuma na equipe, o filtro só ocuparia espaço.
  if (todas.length === 0) return null
  return (
    <select value={valor} onChange={(e) => onMudar(e.target.value)}
      style={{
        padding: '7px 10px', borderRadius: 9, border: `1px solid ${valor ? MARCA : '#DCE6EA'}`,
        fontSize: 12, fontFamily: FONTE, color: valor ? MARCA : '#16232B',
        fontWeight: valor ? 600 : 400, background: '#fff', outline: 'none', cursor: 'pointer',
        ...estilo,
      }}>
      <option value="">Todas as tags</option>
      {todas.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
    </select>
  )
}

/* ──────────────────────────────────────────────
   Gerenciar — só o administrador
   ────────────────────────────────────────────── */

export function PainelDeTags({ onFechar, onMudou }: { onFechar: () => void; onMudou?: () => void }) {
  const celular = useCelular()
  const todas = useTags()
  const [editando, setEditando] = useState<string | null>(null)
  const [nome, setNome] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [excluir, setExcluir] = useState<{ tag: Tag; pessoas: number | null } | null>(null)
  const [excluindo, setExcluindo] = useState(false)
  const [erroExcluir, setErroExcluir] = useState('')

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !excluir) onFechar() }
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('keydown', esc) }
  }, [excluir, onFechar])

  async function salvarNome(t: Tag) {
    if (!arrumarNome(nome)) { setErro('Escreva um nome.'); return }
    setSalvando(true)
    setErro('')
    try {
      await renomearTag(t.id, nome)
      setEditando(null)
      onMudou?.()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui renomear.')
    }
    setSalvando(false)
  }

  function pedirExclusao(t: Tag) {
    setErroExcluir('')
    setExcluir({ tag: t, pessoas: null })
    contarPessoasComTag(t.id)
      .then((n) => setExcluir((a) => (a && a.tag.id === t.id ? { ...a, pessoas: n } : a)))
      .catch(() => { /* a frase sai sem o número */ })
  }

  async function confirmarExclusao() {
    if (!excluir) return
    setExcluindo(true)
    setErroExcluir('')
    try {
      await excluirTag(excluir.tag.id)
      setExcluir(null)
      onMudou?.()
    } catch (e) {
      setErroExcluir(e instanceof Error ? e.message : 'Não consegui excluir.')
    }
    setExcluindo(false)
  }

  const pessoas = excluir?.pessoas
  const quantas = pessoas === null || pessoas === undefined ? null
    : pessoas === 0 ? 'Nenhuma pessoa tem esta tag.'
    : pessoas === 1 ? 'Ela sai de 1 pessoa que a tem.'
    : `Ela sai das ${pessoas} pessoas que a têm.`

  return (
    <ModalPortal>
      <div onClick={onFechar}
        style={{ position: 'fixed', inset: 0, background: 'rgba(22,35,43,0.35)', zIndex: 60 }} />
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 61,
        width: celular ? '100%' : 400, background: '#fff', display: 'flex', flexDirection: 'column',
        boxShadow: '-8px 0 24px rgba(22,35,43,0.12)', fontFamily: FONTE,
      }}>
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 10, padding: '18px 20px 16px',
          borderBottom: '1px solid #EDF2F4', flexShrink: 0,
        }}>
          <IconeTag size={18} color={MARCA} style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#16232B' }}>Tags da equipe</div>
            <div style={{ fontSize: 12, color: '#6B818C', lineHeight: 1.55, marginTop: 3 }}>
              Qualquer pessoa da equipe cria e usa. Renomear e excluir é só aqui, do administrador.
              A cor é o sistema que escolhe.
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

        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 20px 24px' }}>
          {todas.length === 0 && (
            <div style={{ fontSize: 12.5, color: '#6B818C', lineHeight: 1.6 }}>
              Nenhuma tag ainda. Elas se criam no "+ Tag" de uma conversa ou da ficha.
            </div>
          )}

          {todas.map((t) => (
            <div key={t.id} style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0',
              borderBottom: '1px solid #F2F6F7',
            }}>
              {editando === t.id ? (
                <>
                  <input autoFocus value={nome} maxLength={NOME_MAXIMO + 5}
                    onChange={(e) => { setNome(e.target.value); setErro('') }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void salvarNome(t)
                      if (e.key === 'Escape') { e.stopPropagation(); setEditando(null) }
                    }}
                    style={{
                      flex: 1, minWidth: 0, padding: '6px 10px', borderRadius: 8, border: `1px solid ${MARCA}`,
                      fontSize: 12.5, fontFamily: FONTE, color: '#16232B', outline: 'none',
                    }}
                  />
                  <button onClick={() => { void salvarNome(t) }} disabled={salvando} title="Salvar"
                    style={{ ...ICONE, color: MARCA }}>
                    <Check size={15} />
                  </button>
                  <button onClick={() => setEditando(null)} title="Cancelar" style={ICONE}>
                    <X size={15} />
                  </button>
                </>
              ) : (
                <>
                  <div style={{ flex: 1, minWidth: 0 }}><EtiquetaTag tag={t} /></div>
                  <button onClick={() => { setEditando(t.id); setNome(t.nome); setErro('') }}
                    title="Renomear" style={ICONE}>
                    <Pencil size={14} />
                  </button>
                  <button onClick={() => pedirExclusao(t)} title="Excluir"
                    style={{ ...ICONE, color: '#DC2626' }}>
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </div>
          ))}
          {erro && <div style={{ fontSize: 12, color: '#DC2626', marginTop: 8 }}>{erro}</div>}
        </div>
      </div>

      {excluir && (
        <ConfirmDeleteModal
          itemName={excluir.tag.nome}
          title="Excluir tag"
          message={
            <>
              A tag <strong style={{ color: '#16232B' }}>{excluir.tag.nome}</strong> some da lista da
              equipe. {quantas ?? 'Ela sai de todas as pessoas que a têm.'} Essa ação não pode ser
              desfeita.
            </>
          }
          loading={excluindo}
          error={erroExcluir}
          onConfirm={() => { void confirmarExclusao() }}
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
