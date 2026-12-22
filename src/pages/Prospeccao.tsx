import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowUpRight, BriefcaseBusiness, Check, ChevronDown, ExternalLink, MapPin, Plus, Search, Trash2 } from 'lucide-react'
import CampoTelefone from '../components/CampoTelefone'
import ModalPortal from '../components/ModalPortal'
import { useCelular } from '../lib/tela'
import {
  adicionarProspeccao, atualizarProspeccao, buscarEstabelecimentos, converterParaLead,
  ETAPAS_PROSPECCAO, listarProspeccoes, removerProspeccao,
  type EtapaProspeccao, type ProspeccaoMaps, type ResultadoMaps,
} from '../lib/prospeccao'
import { MARCA, MARCA_SUAVE } from '../lib/marca'

const FONTE = "'Plus Jakarta Sans', sans-serif"
const BORDA = '#DCE6EA'
const TEXTO = '#16232B'
const SUAVE = '#6B818C'

function dataLocal(valor: string | null): string {
  if (!valor) return ''
  const data = new Date(valor)
  if (Number.isNaN(data.getTime())) return ''
  data.setMinutes(data.getMinutes() - data.getTimezoneOffset())
  return data.toISOString().slice(0, 16)
}

export default function Prospeccao() {
  const celular = useCelular()
  const [consulta, setConsulta] = useState('')
  const [resultados, setResultados] = useState<ResultadoMaps[]>([])
  const [lista, setLista] = useState<ProspeccaoMaps[]>([])
  const [referencias, setReferencias] = useState<Record<string, string>>({})
  const [rascunhos, setRascunhos] = useState<Record<string, { anotacoes: string; proximaAcao: string }>>({})
  const [buscando, setBuscando] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [filtroEtapa, setFiltroEtapa] = useState<EtapaProspeccao | 'todas'>('todas')
  const [converter, setConverter] = useState<ProspeccaoMaps | null>(null)
  const [nomeLead, setNomeLead] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [whatsappValido, setWhatsappValido] = useState(false)
  const [convertendo, setConvertendo] = useState(false)

  async function carregar() {
    const dados = await listarProspeccoes()
    setLista(dados)
    setRascunhos((atual) => {
      const novos = { ...atual }
      for (const item of dados) {
        if (!novos[item.id]) novos[item.id] = { anotacoes: item.anotacoes ?? '', proximaAcao: dataLocal(item.proxima_acao) }
      }
      return novos
    })
  }

  useEffect(() => {
    let vivo = true
    listarProspeccoes()
      .then((dados) => { if (vivo) setLista(dados) })
      .catch(() => { if (vivo) setErro('Não foi possível carregar a lista de prospecção.') })
      .finally(() => { if (vivo) setCarregando(false) })
    return () => { vivo = false }
  }, [])

  const idsSalvos = useMemo(() => new Set(lista.map((item) => item.place_id)), [lista])
  const visiveis = useMemo(
    () => filtroEtapa === 'todas' ? lista : lista.filter((item) => item.status === filtroEtapa),
    [lista, filtroEtapa],
  )

  async function pesquisar(event: FormEvent) {
    event.preventDefault()
    if (consulta.trim().length < 3) return
    setBuscando(true)
    setErro('')
    setAviso('')
    setResultados([])
    try {
      const encontrados = await buscarEstabelecimentos(consulta.trim())
      setResultados(encontrados)
      if (!encontrados.length) setAviso('Nenhum resultado encontrado. Tente outra atividade ou região.')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível buscar no Google Maps.')
    } finally {
      setBuscando(false)
    }
  }

  async function adicionar(resultado: ResultadoMaps) {
    setSalvando(resultado.placeId)
    setErro('')
    setAviso('')
    try {
      await adicionarProspeccao(resultado.placeId, referencias[resultado.placeId] ?? '')
      setAviso('Adicionado à lista. O banco guardou o identificador do lugar e o acompanhamento da equipe.')
      await carregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível adicionar à lista.')
    } finally {
      setSalvando(null)
    }
  }

  async function mudarEtapa(item: ProspeccaoMaps, status: EtapaProspeccao) {
    setSalvando(item.id)
    setErro('')
    try {
      await atualizarProspeccao(item.id, { status })
      setLista((anterior) => anterior.map((p) => p.id === item.id ? { ...p, status } : p))
    } catch {
      setErro('Não foi possível atualizar a etapa. Tente novamente.')
    } finally {
      setSalvando(null)
    }
  }

  async function salvarAcompanhamento(item: ProspeccaoMaps) {
    const rascunho = rascunhos[item.id] ?? { anotacoes: item.anotacoes, proximaAcao: dataLocal(item.proxima_acao) }
    setSalvando(item.id)
    setErro('')
    setAviso('')
    try {
      await atualizarProspeccao(item.id, {
        referencia: referencias[item.id] ?? item.referencia,
        anotacoes: rascunho.anotacoes,
        proxima_acao: rascunho.proximaAcao ? new Date(rascunho.proximaAcao).toISOString() : null,
      })
      setLista((anterior) => anterior.map((p) => p.id === item.id
        ? { ...p, referencia: referencias[item.id] ?? p.referencia, anotacoes: rascunho.anotacoes, proxima_acao: rascunho.proximaAcao ? new Date(rascunho.proximaAcao).toISOString() : null }
        : p))
      setAviso('Acompanhamento salvo.')
    } catch {
      setErro('Não foi possível salvar o acompanhamento.')
    } finally {
      setSalvando(null)
    }
  }

  async function excluir(item: ProspeccaoMaps) {
    if (!window.confirm('Remover este registro da lista de prospecção?')) return
    setSalvando(item.id)
    setErro('')
    try {
      await removerProspeccao(item.id)
      setLista((anterior) => anterior.filter((p) => p.id !== item.id))
    } catch {
      setErro('Não foi possível remover o registro.')
    } finally {
      setSalvando(null)
    }
  }

  async function converterParaCRM(event: FormEvent) {
    event.preventDefault()
    if (!converter || !nomeLead.trim() || !whatsappValido) return
    setConvertendo(true)
    setErro('')
    try {
      await converterParaLead(converter.id, nomeLead, whatsapp)
      await carregar()
      setConverter(null)
      setNomeLead('')
      setWhatsapp('')
      setWhatsappValido(false)
      setAviso('Lead criado no CRM. Nome e WhatsApp foram informados pela equipe, não importados do Google Maps.')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível converter para o CRM.')
    } finally {
      setConvertendo(false)
    }
  }

  const caixaMensagem = (texto: string, tom: 'erro' | 'ok') => texto ? (
    <div role="status" style={{ margin: '0 0 14px', padding: '11px 14px', borderRadius: 9, border: `1px solid ${tom === 'erro' ? '#FECACA' : '#BFE8D0'}`, background: tom === 'erro' ? '#FEF2F2' : '#E8F8EF', color: tom === 'erro' ? '#B91C1C' : '#166534', fontSize: 13, lineHeight: 1.5 }}>
      {texto}
    </div>
  ) : null

  return (
    <div style={{ minHeight: '100%', padding: celular ? '22px 16px 32px' : '30px 34px 40px', boxSizing: 'border-box' }}>
      <header style={{ marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 42, height: 42, borderRadius: 12, background: MARCA_SUAVE, display: 'grid', placeItems: 'center', color: MARCA }}><MapPin size={21} /></div>
          <div>
            <h1 style={{ margin: 0, color: TEXTO, fontSize: 22, lineHeight: 1.3 }}>Prospecção</h1>
            <p style={{ margin: '3px 0 0', color: SUAVE, fontSize: 13 }}>Encontre estabelecimentos e organize o acompanhamento comercial.</p>
          </div>
        </div>
      </header>

      {caixaMensagem(erro, 'erro')}
      {caixaMensagem(aviso, 'ok')}

      <section style={{ background: '#fff', border: `1px solid ${BORDA}`, borderRadius: 14, padding: celular ? 16 : 22, marginBottom: 22 }}>
        <h2 style={{ margin: '0 0 5px', fontSize: 15, color: TEXTO }}>Buscar no Google Maps</h2>
        <p style={{ margin: '0 0 14px', fontSize: 12.5, color: SUAVE }}>Pesquise por atividade e região. Exemplo: “oficinas mecânicas em Fortaleza, CE”.</p>
        <form onSubmit={pesquisar} style={{ display: 'flex', gap: 9, flexDirection: celular ? 'column' : 'row' }}>
          <input value={consulta} onChange={(e) => setConsulta(e.target.value)} maxLength={120} placeholder="Tipo de negócio e cidade" aria-label="Tipo de negócio e cidade" style={{ flex: 1, minWidth: 0, border: `1px solid ${BORDA}`, borderRadius: 9, padding: '11px 13px', font: `13.5px ${FONTE}`, outlineColor: MARCA }} />
          <button type="submit" disabled={buscando || consulta.trim().length < 3} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, background: MARCA, color: '#fff', border: 0, borderRadius: 9, padding: celular ? '12px 16px' : '0 18px', font: `600 13px ${FONTE}`, cursor: buscando ? 'wait' : 'pointer', opacity: buscando || consulta.trim().length < 3 ? 0.65 : 1 }}>
            <Search size={16} />{buscando ? 'Buscando…' : 'Buscar'}
          </button>
        </form>

        {resultados.length > 0 && (
          <div style={{ marginTop: 18, border: '1px solid #DADCE0', borderRadius: 10, background: '#fff', overflow: 'hidden' }}>
            <div style={{ padding: '10px 13px', borderBottom: '1px solid #E8EAED', color: '#5E5E5E', font: '400 12px Roboto, Arial, sans-serif' }} translate="no">Google Maps · resultados de busca</div>
            {resultados.map((r) => {
              const salvo = idsSalvos.has(r.placeId)
              return (
                <article key={r.placeId} style={{ padding: '13px 14px', borderBottom: '1px solid #EDF0F2', display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ color: TEXTO, fontSize: 14, fontWeight: 700 }}>{r.nome}</div>
                      {r.endereco && <div style={{ marginTop: 4, color: SUAVE, fontSize: 12.5 }}>{r.endereco}</div>}
                    </div>
                    <a href={r.mapsUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: MARCA, textDecoration: 'none', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>Abrir <ExternalLink size={13} /></a>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexDirection: celular ? 'column' : 'row', alignItems: celular ? 'stretch' : 'center' }}>
                    <input value={referencias[r.placeId] ?? ''} onChange={(e) => setReferencias((a) => ({ ...a, [r.placeId]: e.target.value }))} maxLength={160} placeholder="Referência interna própria (opcional)" aria-label="Referência interna própria" style={{ flex: 1, minWidth: 0, border: `1px solid ${BORDA}`, borderRadius: 8, padding: '8px 10px', font: `12px ${FONTE}` }} />
                    <button type="button" disabled={salvo || salvando === r.placeId} onClick={() => void adicionar(r)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, border: `1px solid ${salvo ? '#BFE8D0' : BORDA}`, borderRadius: 8, background: salvo ? '#E8F8EF' : '#fff', color: salvo ? '#166534' : TEXTO, padding: '8px 11px', font: `600 12px ${FONTE}`, cursor: salvo ? 'default' : 'pointer' }}>
                      {salvo ? <Check size={14} /> : <Plus size={14} />}{salvo ? 'Na lista' : salvando === r.placeId ? 'Salvando…' : 'Acompanhar'}
                    </button>
                  </div>
                </article>
              )
            })}
            <div style={{ padding: '10px 13px', color: '#5E5E5E', font: '400 12px Roboto, Arial, sans-serif', lineHeight: 1.5 }}>
              <span translate="no">Google Maps</span>. Os resultados são classificados principalmente por relevância, distância e destaque. <a href="https://support.google.com/local-listings/answer/7091" target="_blank" rel="noreferrer" style={{ color: MARCA }}>Saiba mais</a>.
            </div>
          </div>
        )}
      </section>

      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, color: TEXTO, fontSize: 16 }}>Lista de acompanhamento</h2>
            <p style={{ margin: '4px 0 0', color: SUAVE, fontSize: 12.5 }}>{lista.length} {lista.length === 1 ? 'registro' : 'registros'}</p>
          </div>
          <label style={{ display: 'flex', gap: 7, alignItems: 'center', color: SUAVE, fontSize: 12.5 }}>
            Etapa
            <span style={{ position: 'relative' }}>
              <select value={filtroEtapa} onChange={(e) => setFiltroEtapa(e.target.value as EtapaProspeccao | 'todas')} style={{ appearance: 'none', border: `1px solid ${BORDA}`, borderRadius: 8, padding: '8px 30px 8px 10px', color: TEXTO, font: `12px ${FONTE}`, background: '#fff' }}>
                <option value="todas">Todas</option>
                {ETAPAS_PROSPECCAO.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </select><ChevronDown size={13} style={{ position: 'absolute', right: 9, top: 10, pointerEvents: 'none', color: SUAVE }} />
            </span>
          </label>
        </div>

        {carregando ? (
          <div style={{ padding: 28, textAlign: 'center', color: SUAVE, background: '#fff', border: `1px solid ${BORDA}`, borderRadius: 12 }}>Carregando a lista…</div>
        ) : visiveis.length === 0 ? (
          <div style={{ padding: celular ? 24 : 36, textAlign: 'center', color: SUAVE, background: '#fff', border: `1px solid ${BORDA}`, borderRadius: 12 }}>
            <BriefcaseBusiness size={24} style={{ color: '#9AAAB2', marginBottom: 8 }} />
            <div style={{ color: TEXTO, fontSize: 13, fontWeight: 600 }}>{lista.length ? 'Nenhum registro nesta etapa.' : 'Sua lista ainda está vazia.'}</div>
            <div style={{ marginTop: 5, fontSize: 12.5 }}>{lista.length ? 'Escolha outra etapa no filtro.' : 'Faça uma busca acima e escolha os estabelecimentos que deseja acompanhar.'}</div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: celular ? '1fr' : 'repeat(auto-fill, minmax(330px, 1fr))', gap: 12 }}>
            {visiveis.map((item) => {
              const etapa = ETAPAS_PROSPECCAO.find((e) => e.id === item.status) ?? ETAPAS_PROSPECCAO[0]
              const rascunho = rascunhos[item.id] ?? { anotacoes: item.anotacoes, proximaAcao: dataLocal(item.proxima_acao) }
              const linkMaps = `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(item.place_id)}`
              return (
                <article key={item.id} style={{ background: '#fff', border: `1px solid ${BORDA}`, borderRadius: 12, padding: 15, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <label style={{ display: 'block', color: SUAVE, fontSize: 11.5, marginBottom: 5 }}>Referência interna</label>
                      <input value={referencias[item.id] ?? item.referencia ?? ''} onChange={(e) => setReferencias((a) => ({ ...a, [item.id]: e.target.value }))} maxLength={160} placeholder="Identifique por uma referência sua" style={{ width: '100%', boxSizing: 'border-box', border: `1px solid ${BORDA}`, borderRadius: 7, padding: '8px 9px', font: `600 13px ${FONTE}`, color: TEXTO }} />
                    </div>
                    <button type="button" title="Remover da lista" onClick={() => void excluir(item)} style={{ border: 'none', background: 'transparent', color: '#9AAAB2', padding: 6, cursor: 'pointer' }}><Trash2 size={16} /></button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 11 }}>
                    <span style={{ color: etapa.cor, background: etapa.fundo, borderRadius: 999, padding: '4px 9px', fontSize: 11, fontWeight: 700 }}>{etapa.nome}</span>
                    <a href={linkMaps} target="_blank" rel="noreferrer" style={{ color: MARCA, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600 }}><span translate="no">Google Maps</span><ArrowUpRight size={14} /></a>
                  </div>
                  <label style={{ display: 'block', color: SUAVE, fontSize: 11.5, marginBottom: 5 }}>Etapa</label>
                  <select value={item.status} disabled={salvando === item.id} onChange={(e) => void mudarEtapa(item, e.target.value as EtapaProspeccao)} style={{ width: '100%', border: `1px solid ${BORDA}`, borderRadius: 8, padding: '8px 9px', color: TEXTO, background: '#fff', font: `12px ${FONTE}`, marginBottom: 10 }}>
                    {ETAPAS_PROSPECCAO.filter((e) => e.id !== 'convertida' || Boolean(item.lead_id)).map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                  </select>
                  <label style={{ display: 'block', color: SUAVE, fontSize: 11.5, marginBottom: 5 }}>Próxima ação</label>
                  <input type="datetime-local" value={rascunho.proximaAcao} onChange={(e) => setRascunhos((a) => ({ ...a, [item.id]: { ...rascunho, proximaAcao: e.target.value } }))} style={{ width: '100%', boxSizing: 'border-box', border: `1px solid ${BORDA}`, borderRadius: 8, padding: '8px 9px', color: TEXTO, font: `12px ${FONTE}`, marginBottom: 10 }} />
                  <label style={{ display: 'block', color: SUAVE, fontSize: 11.5, marginBottom: 5 }}>Anotações da equipe</label>
                  <textarea value={rascunho.anotacoes} onChange={(e) => setRascunhos((a) => ({ ...a, [item.id]: { ...rascunho, anotacoes: e.target.value } }))} maxLength={5000} rows={3} placeholder="Registre contexto e próximos passos" style={{ width: '100%', boxSizing: 'border-box', border: `1px solid ${BORDA}`, borderRadius: 8, padding: '9px 10px', color: TEXTO, font: `12px/1.5 ${FONTE}`, resize: 'vertical' }} />
                  <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                    <button type="button" disabled={salvando === item.id} onClick={() => void salvarAcompanhamento(item)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 0, borderRadius: 8, background: MARCA, color: '#fff', padding: '8px 11px', font: `600 12px ${FONTE}`, cursor: 'pointer' }}>{salvando === item.id ? 'Salvando…' : <><Check size={14} /> Salvar acompanhamento</>}</button>
                    {item.status === 'negociacao' && !item.lead_id && <button type="button" onClick={() => { setConverter(item); setNomeLead(referencias[item.id] ?? item.referencia ?? '') }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: `1px solid ${BORDA}`, borderRadius: 8, background: '#fff', color: TEXTO, padding: '8px 11px', font: `600 12px ${FONTE}`, cursor: 'pointer' }}><ArrowUpRight size={14} /> Converter em lead</button>}
                    {item.lead_id && <a href={`/leads/${item.lead_id}`} style={{ color: MARCA, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600 }}>Abrir lead <ArrowUpRight size={14} /></a>}
                  </div>
                  <div style={{ marginTop: 10, fontSize: 10.5, color: '#8A9AA2' }}>Adicionado em {new Date(item.created_at).toLocaleDateString('pt-BR')}</div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {converter && (
        <ModalPortal>
          <div onMouseDown={(e) => { if (e.target === e.currentTarget) setConverter(null) }} style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(15, 23, 42, 0.34)', display: 'grid', placeItems: 'center', padding: 16, overflowY: 'auto' }}>
            <form onSubmit={(e) => void converterParaCRM(e)} style={{ background: '#fff', border: `1px solid ${BORDA}`, borderRadius: 14, padding: celular ? 18 : 24, width: '100%', maxWidth: 460, boxSizing: 'border-box', margin: 'auto' }}>
              <h2 style={{ margin: '0 0 7px', color: TEXTO, fontSize: 17 }}>Converter em lead do CRM</h2>
              <p style={{ margin: '0 0 17px', color: SUAVE, fontSize: 12.5, lineHeight: 1.55 }}>Informe os dados obtidos diretamente pela equipe. O sistema não copia nome ou telefone do Google Maps para o CRM.</p>
              <label style={{ display: 'block', color: TEXTO, fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Nome da empresa ou contato *</label>
              <input value={nomeLead} onChange={(e) => setNomeLead(e.target.value)} required maxLength={160} style={{ width: '100%', boxSizing: 'border-box', border: `1px solid ${BORDA}`, borderRadius: 8, padding: '10px 11px', font: `13px ${FONTE}`, marginBottom: 14 }} />
              <CampoTelefone valor={whatsapp} onChange={(valor, valido) => { setWhatsapp(valor); setWhatsappValido(valido) }} rotulo="WhatsApp de contato" obrigatorio />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9, marginTop: 20 }}>
                <button type="button" disabled={convertendo} onClick={() => setConverter(null)} style={{ border: `1px solid ${BORDA}`, borderRadius: 8, padding: '9px 13px', background: '#fff', color: TEXTO, font: `600 12.5px ${FONTE}`, cursor: 'pointer' }}>Cancelar</button>
                <button type="submit" disabled={convertendo || !nomeLead.trim() || !whatsappValido} style={{ border: 0, borderRadius: 8, padding: '9px 13px', background: MARCA, color: '#fff', font: `600 12.5px ${FONTE}`, cursor: 'pointer', opacity: convertendo || !nomeLead.trim() || !whatsappValido ? 0.6 : 1 }}>{convertendo ? 'Convertendo…' : 'Criar lead'}</button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      <div style={{ marginTop: 20, color: SUAVE, fontSize: 11.5, lineHeight: 1.55 }}>
        A lista salva o identificador do lugar e as notas da equipe. Resultados e endereços aparecem somente durante a consulta ao Google Maps.
      </div>
    </div>
  )
}
