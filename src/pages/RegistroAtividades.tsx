import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Download } from 'lucide-react'
import FiltroPeriodo from '../components/FiltroPeriodo'
import { getPeriodRange, type PeriodKey, type DateRange } from '../lib/periodo'
import {
  lerRegistro, exportarRegistroCSV, AREAS, nomeDaArea, rotuloDoCampo, formatarValor,
  type Atividade, type Detalhe, type FiltroDoRegistro,
} from '../lib/registro'
import { listarUsuarios, type UsuarioDoSistema } from '../lib/usuarios'
import { MARCA } from '../lib/marca'
import { useTela } from '../lib/tela'

/**
 * Registro de atividades: quem fez o quê no sistema (migração 0039).
 *
 * Só administrador — a rota é guardada (`RotaDeAdministrador`), e a política
 * da tabela só deixa o administrador ler.
 *
 * ── O CARTÃO ───────────────────────────────────────────────────────────────
 *
 * Desenho pedido pelo produto (print de referência): **quem** + verbo + **em
 * quem**, o verbo em vermelho quando tira ou destrói (apagou, cancelou,
 * desativou, removeu); a data embaixo; e "Ver detalhes", que abre o antes →
 * depois de cada campo. Ação sem detalhe fica sem o botão.
 *
 * ── AOS POUCOS ─────────────────────────────────────────────────────────────
 *
 * Trinta de cada vez, e a próxima leva chega sozinha quando o fim da lista
 * aparece na tela. Seis meses de registro não cabem numa leitura só, e nem
 * precisam: quase sempre se procura o que aconteceu ontem.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"
const PAGINA = 30

function dataEHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

/** Uma linha de "Ver detalhes": o antes riscado, o depois em negrito. */
function LinhaDeDetalhe({ d, area }: { d: Detalhe; area: string }) {
  const temAntes = d.antes !== null && d.antes !== undefined
  const temDepois = d.depois !== null && d.depois !== undefined
  return (
    <div style={{ fontSize: 12.5, color: '#16232B', lineHeight: 1.55 }}>
      <span style={{ color: '#6B818C' }}>{rotuloDoCampo(d.campo, area)}: </span>
      {temAntes && (
        <span style={{ color: '#9AABB3', textDecoration: temDepois ? 'line-through' : undefined, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {formatarValor(d.campo, d.antes)}
        </span>
      )}
      {temAntes && temDepois && <span style={{ color: '#9AABB3' }}> → </span>}
      {temDepois && (
        <strong style={{ fontWeight: 700, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{formatarValor(d.campo, d.depois)}</strong>
      )}
      {temAntes && !temDepois && <span style={{ color: '#9AABB3' }}> (removido)</span>}
    </div>
  )
}

function CartaoDeAtividade({ a, aberto, onAlternar }: { a: Atividade; aberto: boolean; onAlternar: () => void }) {
  const temDetalhes = !!a.detalhes?.length
  return (
    <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA', padding: '16px 20px' }}>
      <div style={{ fontSize: 14, color: '#16232B', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
        <strong style={{ fontWeight: 700 }}>{a.usuario_nome || 'Usuário'}</strong>{' '}
        <span style={{ color: a.destrutiva ? '#DC2626' : '#3A5560' }}>{a.verbo}</span>
        {a.alvo_nome && <> <strong style={{ fontWeight: 700 }}>{a.alvo_nome}</strong></>}
      </div>
      <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 4 }}>
        {dataEHora(a.criado_em)} · {nomeDaArea(a.area)}
      </div>

      {temDetalhes && (
        <>
          <button onClick={onAlternar}
            style={{
              display: 'flex', alignItems: 'center', gap: 5, marginTop: 10, padding: 0,
              background: 'none', border: 'none', cursor: 'pointer',
              fontSize: 13, fontWeight: 600, color: MARCA, fontFamily: FONTE,
            }}>
            {aberto ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {aberto ? 'Esconder detalhes' : 'Ver detalhes'}
          </button>
          {aberto && (
            <div style={{
              marginTop: 10, padding: '10px 12px', background: '#F7FAFB', borderRadius: 9,
              border: '1px solid #EDF2F4', display: 'flex', flexDirection: 'column', gap: 4,
            }}>
              {a.detalhes!.map((d, i) => <LinhaDeDetalhe key={i} d={d} area={a.area} />)}
            </div>
          )}
        </>
      )}
    </div>
  )
}

interface Lista {
  /** De qual filtro é esta lista — trocar o filtro invalida o que está aqui. */
  chave: string
  itens: Atividade[]
  acabou: boolean
  erro: string
}

export default function RegistroAtividades() {
  const tela = useTela()
  const celular = tela === 'celular'

  const [periodo, setPeriodo] = useState<PeriodKey>('last7')
  const [faixa, setFaixa] = useState<DateRange>(() => ({ start: new Date(), end: new Date() }))
  const [usuarioId, setUsuarioId] = useState('')
  const [area, setArea] = useState('')
  const [usuarios, setUsuarios] = useState<UsuarioDoSistema[]>([])

  const chave = JSON.stringify([periodo, faixa.start.getTime(), faixa.end.getTime(), usuarioId, area])
  const [lista, setLista] = useState<Lista>({ chave: '', itens: [], acabou: false, erro: '' })
  const [abertos, setAbertos] = useState<Set<number>>(() => new Set())
  const [exportando, setExportando] = useState(false)
  const [erroExportar, setErroExportar] = useState('')
  const lendoMais = useRef(false)
  const fimDaLista = useRef<HTMLDivElement | null>(null)

  const filtroAtual = useCallback((): FiltroDoRegistro => {
    const r = getPeriodRange(periodo, faixa)
    return { inicio: r.start, fim: r.end, usuarioId, area }
  }, [periodo, faixa, usuarioId, area])

  // Inclui os desativados: o registro de quem saiu continua sendo dele.
  useEffect(() => {
    void listarUsuarios().then(setUsuarios).catch(() => setUsuarios([]))
  }, [])

  // A primeira leva de cada filtro.
  useEffect(() => {
    let vivo = true
    const desteFiltro = chave
    lerRegistro(filtroAtual(), 0, PAGINA)
      .then((itens) => { if (vivo) setLista({ chave: desteFiltro, itens, acabou: itens.length < PAGINA, erro: '' }) })
      .catch(() => {
        if (vivo) setLista({ chave: desteFiltro, itens: [], acabou: true, erro: 'Não consegui ler o registro agora. Recarregue a página.' })
      })
    return () => { vivo = false }
  }, [chave, filtroAtual])

  const daVez = lista.chave === chave
  const carregando = !daVez

  // As próximas, quando o fim da lista aparece na tela.
  useEffect(() => {
    const alvo = fimDaLista.current
    if (!alvo || !daVez || lista.acabou) return
    const observador = new IntersectionObserver((entradas) => {
      if (!entradas.some((e) => e.isIntersecting) || lendoMais.current) return
      lendoMais.current = true
      lerRegistro(filtroAtual(), lista.itens.length, PAGINA)
        .then((mais) => {
          setLista((atual) => atual.chave !== chave ? atual : {
            ...atual, itens: [...atual.itens, ...mais], acabou: mais.length < PAGINA,
          })
        })
        .catch(() => setLista((atual) => ({ ...atual, acabou: true, erro: 'Não consegui ler o resto do registro.' })))
        .finally(() => { lendoMais.current = false })
    }, { rootMargin: '200px' })
    observador.observe(alvo)
    return () => { observador.disconnect() }
  }, [daVez, lista.acabou, lista.itens.length, chave, filtroAtual])

  const alternar = (id: number) => {
    setAbertos((atual) => {
      const novo = new Set(atual)
      if (novo.has(id)) novo.delete(id); else novo.add(id)
      return novo
    })
  }

  const exportar = async () => {
    setExportando(true); setErroExportar('')
    try {
      await exportarRegistroCSV(filtroAtual())
    } catch {
      setErroExportar('Não consegui gerar o arquivo. Tente de novo.')
    }
    setExportando(false)
  }

  const seletor: React.CSSProperties = {
    padding: '9px 12px', borderRadius: 10, border: '1px solid #DCE6EA', background: '#fff',
    fontSize: 13.5, fontWeight: 600, fontFamily: FONTE, color: '#16232B', outline: 'none', cursor: 'pointer',
    width: celular ? '100%' : undefined,
  }

  return (
    <div style={{ fontFamily: FONTE }}>

      <div style={{ marginBottom: 20 }}>
        <p style={{ fontSize: 13, color: '#6B818C', margin: 0, lineHeight: 1.6, maxWidth: 640 }}>
          Quem fez o quê no sistema. Ninguém apaga nem edita este registro, e ele guarda os últimos
          6 meses — para guardar mais, exporte.
        </p>
      </div>

      {/* Filtros: período, usuário, tipo — e o CSV do que estiver filtrado. */}
      <div className="fade-in-2" style={{ marginBottom: 16 }}>
        <FiltroPeriodo periodo={periodo} onPeriodo={setPeriodo} faixa={faixa} onFaixa={setFaixa} />
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
          <select value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} style={seletor}>
            <option value="">Todos os usuários</option>
            {usuarios.map((u) => (
              <option key={u.id} value={u.id}>{(u.nome.trim() || u.email) + (u.ativo ? '' : ' (desativado)')}</option>
            ))}
          </select>
          <select value={area} onChange={(e) => setArea(e.target.value)} style={seletor}>
            <option value="">Todos os tipos</option>
            {AREAS.map((a) => <option key={a.id} value={a.id}>{a.rotulo}</option>)}
          </select>
          <button onClick={() => { void exportar() }} disabled={exportando}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '9px 14px',
              borderRadius: 10, border: '1px solid #DCE6EA', background: '#fff', cursor: exportando ? 'wait' : 'pointer',
              fontSize: 13.5, fontWeight: 600, color: '#16232B', fontFamily: FONTE,
              marginLeft: celular ? undefined : 'auto', width: celular ? '100%' : undefined,
            }}>
            <Download size={15} /> {exportando ? 'Gerando...' : 'Exportar CSV'}
          </button>
        </div>
        {erroExportar && (
          <div style={{ marginTop: 10, background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 9, padding: '9px 12px', fontSize: 12.5, color: '#DC2626' }}>{erroExportar}</div>
        )}
      </div>

      {daVez && lista.erro && (
        <div style={{ marginBottom: 14, background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 11, padding: '11px 14px', fontSize: 12.5, color: '#DC2626' }}>
          {lista.erro}
        </div>
      )}

      <div className="fade-in-3" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {carregando && <div style={{ fontSize: 13, color: '#6B818C', padding: '20px 0' }}>Carregando o registro...</div>}

        {daVez && !lista.erro && lista.itens.length === 0 && (
          <div style={{ background: '#fff', border: '1px dashed #C9D6DC', borderRadius: 14, padding: '28px 20px', textAlign: 'center' }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: '#16232B' }}>Nada neste período</div>
            <p style={{ fontSize: 12.5, color: '#6B818C', margin: '6px auto 0', maxWidth: 420, lineHeight: 1.6 }}>
              Nenhuma atividade com estes filtros. Tente um período maior ou "Todos os usuários".
            </p>
          </div>
        )}

        {daVez && lista.itens.map((a) => (
          <CartaoDeAtividade key={a.id} a={a} aberto={abertos.has(a.id)} onAlternar={() => alternar(a.id)} />
        ))}

        {/* O sinal de "chegou no fim": quando aparece, vem a próxima leva. */}
        {daVez && !lista.acabou && (
          <div ref={fimDaLista} style={{ fontSize: 12.5, color: '#9AABB3', textAlign: 'center', padding: '14px 0' }}>
            Carregando mais...
          </div>
        )}
        {daVez && lista.acabou && lista.itens.length > 0 && (
          <div style={{ fontSize: 12, color: '#9AABB3', textAlign: 'center', padding: '10px 0' }}>
            Fim do período.
          </div>
        )}
      </div>
    </div>
  )
}
