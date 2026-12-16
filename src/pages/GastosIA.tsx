import React, { useEffect, useState } from 'react'
import { CircleDollarSign, Info, X, MessageCircle, Repeat, Image as ImageIcon, AlertTriangle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import FiltroPeriodo from '../components/FiltroPeriodo'
import { getPeriodRange, type PeriodKey, type DateRange } from '../lib/periodo'
import { listarNomesDosNumeros, type NumeroResumo } from '../lib/whatsappNumeros'
import { formatarParaExibicao } from '../lib/telefones'
import { useTela } from '../lib/tela'
import { MARCA, MARCA_SUAVE } from '../lib/marca'

/**
 * Página "Gastos de IA": quanto a IA custou, em tokens e em dólar.
 *
 * Tudo vem somado do banco, pela `gastos_ia_resumo()` (migração 0036). A tela
 * não soma linhas: um mês movimentado passa de mil chamadas, e o PostgREST
 * corta a leitura em mil — a conta sairia pela metade, sem aviso.
 *
 * ── O QUE O NÚMERO É, E O QUE NÃO É ─────────────────────────────────────────
 *
 * É o preço de TABELA de cada chamada, gravado na hora (`_shared/gastos.ts`).
 * Não é a fatura: o desconto do cache é estimado, e o áudio (cobrado por
 * minuto) não entra. A página diz as duas coisas, em vez de deixar o número
 * parecer mais exato do que é.
 *
 * No menu do nome, e não na barra lateral (decisão do produto, 27/10/2026): é
 * informação de quem administra, que se confere de vez em quando.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

interface Linha { custo: number | null; chamadas: number }
interface Resumo {
  total: { custo: number; chamadas: number; entrada: number; cache: number; saida: number; sem_preco: number }
  por_modelo: (Linha & { modelo: string; fornecedor: string; tokens: number })[]
  por_tipo: (Linha & { tipo: 'resposta' | 'follow_up' | 'foto' })[]
  por_numero: (Linha & { numero_id: string | null; apelido: string | null })[]
  por_conversa: (Linha & { lead_id: string; nome: string | null; whatsapp: string | null })[]
  por_dia: { dia: string; custo: number | null }[]
}

const TIPOS: Record<string, { rotulo: string; icone: React.ElementType }> = {
  resposta: { rotulo: 'Resposta do agente', icone: MessageCircle },
  follow_up: { rotulo: 'Follow-up', icone: Repeat },
  foto: { rotulo: 'Descrição de foto', icone: ImageIcon },
}

/** Dólar com casas o bastante para não virar "US$ 0,00" numa conta de centavos. */
function usd(v: number | null | undefined): string {
  const n = Number(v ?? 0)
  const casas = n === 0 ? 2 : n < 0.01 ? 4 : n < 1 ? 3 : 2
  return `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}`
}

/** 25580 → "25,6 mil"; 1.200.000 → "1,2 mi". */
function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  if (n >= 1_000) return `${(n / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return n.toLocaleString('pt-BR')
}

const cartao: React.CSSProperties = {
  background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA',
  padding: '20px 22px', marginBottom: 16,
}

const tituloCard: React.CSSProperties = { fontSize: 14, fontWeight: 700, color: '#16232B', marginBottom: 12 }

/** Uma linha com barra proporcional — o desenho de todas as listas da página. */
function Barra({ rotulo, detalhe, valor, maximo, onClick, ativo = false }: {
  rotulo: React.ReactNode; detalhe?: string; valor: number | null; maximo: number
  onClick?: () => void; ativo?: boolean
}) {
  const pct = maximo > 0 ? Math.max(2, (Number(valor ?? 0) / maximo) * 100) : 0
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} style={{
      display: 'block', width: '100%', textAlign: 'left', padding: '8px 0', background: 'none',
      border: 'none', cursor: onClick ? 'pointer' : 'default', fontFamily: FONTE,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
        <span style={{ color: ativo ? MARCA : '#16232B', fontWeight: ativo ? 700 : 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {rotulo}
        </span>
        <span style={{ fontWeight: 700, color: '#16232B', whiteSpace: 'nowrap' }}>
          {valor === null ? 'sem preço' : usd(valor)}
        </span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: '#EDF2F4', marginTop: 6, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: MARCA, borderRadius: 3 }} />
      </div>
      {detalhe && <div style={{ fontSize: 11.5, color: '#6B818C', marginTop: 4 }}>{detalhe}</div>}
    </Tag>
  )
}

function Vazio({ texto }: { texto: string }) {
  return <div style={{ fontSize: 12.5, color: '#6B818C', padding: '6px 0' }}>{texto}</div>
}

export default function GastosIA() {
  const tela = useTela()
  const celular = tela === 'celular'

  const [periodo, setPeriodo] = useState<PeriodKey>('this_month')
  const [faixa, setFaixa] = useState<DateRange>(() => ({ start: new Date(), end: new Date() }))
  const [numeroId, setNumeroId] = useState<string>('')
  const [conversa, setConversa] = useState<{ id: string; nome: string } | null>(null)
  const [numeros, setNumeros] = useState<NumeroResumo[]>([])

  const [resumo, setResumo] = useState<Resumo | null>(null)
  const [carregando, setCarregando] = useState(true)
  // Painel que não sabe tem que dizer que não sabe: erro do banco não vira zero.
  const [falhou, setFalhou] = useState(false)

  useEffect(() => {
    void listarNomesDosNumeros().then(setNumeros).catch(() => setNumeros([]))
  }, [])

  useEffect(() => {
    let vivo = true
    const range = getPeriodRange(periodo, faixa)
    void supabase.rpc('gastos_ia_resumo', {
      p_inicio: range.start.toISOString(),
      p_fim: range.end.toISOString(),
      p_lead: conversa?.id ?? null,
      p_numero: numeroId || null,
    }).then(({ data, error }) => {
      if (!vivo) return
      setFalhou(!!error)
      setResumo(error ? null : (data as Resumo))
      setCarregando(false)
    })
    return () => { vivo = false }
  }, [periodo, faixa, numeroId, conversa])

  const t = resumo?.total
  const maxTipo = Math.max(0, ...(resumo?.por_tipo ?? []).map((x) => Number(x.custo ?? 0)))
  const maxModelo = Math.max(0, ...(resumo?.por_modelo ?? []).map((x) => Number(x.custo ?? 0)))
  const maxNumero = Math.max(0, ...(resumo?.por_numero ?? []).map((x) => Number(x.custo ?? 0)))
  const maxConversa = Math.max(0, ...(resumo?.por_conversa ?? []).map((x) => Number(x.custo ?? 0)))
  const maxDia = Math.max(0, ...(resumo?.por_dia ?? []).map((x) => Number(x.custo ?? 0)))
  const cartaoTela = celular ? { ...cartao, padding: '16px' } : cartao

  const seletor: React.CSSProperties = {
    padding: '8px 12px', borderRadius: 9, border: '1px solid #DCE6EA', background: '#fff',
    fontSize: 13, fontFamily: FONTE, color: '#16232B', outline: 'none', cursor: 'pointer',
    width: celular ? '100%' : undefined,
  }

  return (
    <div>
      <p style={{ fontSize: 13, color: '#6B818C', margin: '0 0 16px' }}>
        Quanto o agente de IA gastou, em tokens e em dólar.
      </p>

      {/* ---- Filtros: período, número e conversa ---- */}
      <div style={{ marginBottom: 16 }}>
        <FiltroPeriodo periodo={periodo} onPeriodo={setPeriodo} faixa={faixa} onFaixa={setFaixa} />
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
          <select value={numeroId} onChange={(e) => setNumeroId(e.target.value)} style={seletor}>
            <option value="">Todos os números</option>
            {numeros.map((n) => <option key={n.id} value={n.id}>{n.apelido}</option>)}
          </select>
          {/* A conversa se escolhe clicando na lista "Conversas que mais
              gastaram", abaixo. Escolhida, vira esta etiqueta. */}
          {conversa && (
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px',
              borderRadius: 999, background: MARCA_SUAVE, color: MARCA, fontSize: 12.5, fontWeight: 600,
            }}>
              Conversa: {conversa.nome}
              <button onClick={() => setConversa(null)} title="Ver todas as conversas"
                style={{ display: 'flex', background: 'none', border: 'none', cursor: 'pointer', color: MARCA, padding: 0 }}>
                <X size={14} />
              </button>
            </span>
          )}
        </div>
      </div>

      {/* O que o número é e o que não é, dito antes de qualquer número. */}
      <div style={{
        display: 'flex', gap: 9, alignItems: 'flex-start', marginBottom: 16, padding: '11px 14px',
        background: '#F7FAFB', border: '1px solid #DCE6EA', borderRadius: 10,
        fontSize: 12.5, color: '#3A5560', lineHeight: 1.55,
      }}>
        <Info size={15} style={{ color: MARCA, flexShrink: 0, marginTop: 2 }} />
        <span>
          Valores estimados pelo preço de tabela de cada modelo, em dólar. O total não inclui a
          transcrição de áudio, que é cobrada por minuto. A fatura oficial fica no painel de
          cada fornecedor.
        </span>
      </div>

      {falhou && (
        <div style={{
          display: 'flex', gap: 9, alignItems: 'flex-start', marginBottom: 16, padding: '11px 14px',
          background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, fontSize: 12.5, color: '#B91C1C',
        }}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>Não consegui carregar os gastos. A migração 0036 foi aplicada?</span>
        </div>
      )}

      {carregando && <div style={{ padding: 40, textAlign: 'center', color: '#6B818C' }}>Carregando...</div>}

      {!carregando && resumo && t && (
        <>
          {/* ---- Os números do topo ---- */}
          <div style={{ display: 'grid', gap: 12, marginBottom: 16, gridTemplateColumns: celular ? '1fr 1fr' : 'repeat(4, 1fr)' }}>
            {[
              { rotulo: 'Total gasto', valor: usd(t.custo), destaque: true },
              { rotulo: 'Chamadas à IA', valor: t.chamadas.toLocaleString('pt-BR') },
              { rotulo: 'Custo médio por chamada', valor: t.chamadas ? usd(t.custo / t.chamadas) : usd(0) },
              { rotulo: 'Tokens', valor: tokens(t.entrada + t.cache + t.saida), detalhe: `${tokens(t.entrada)} entrada · ${tokens(t.cache)} cache · ${tokens(t.saida)} saída` },
            ].map((c) => (
              <div key={c.rotulo} style={{ ...cartaoTela, marginBottom: 0, padding: celular ? '14px' : '16px 18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#6B818C' }}>
                  {c.destaque && <CircleDollarSign size={14} style={{ color: MARCA }} />} {c.rotulo}
                </div>
                <div style={{ fontSize: c.destaque ? 22 : 19, fontWeight: 800, color: c.destaque ? MARCA : '#16232B', marginTop: 4 }}>
                  {c.valor}
                </div>
                {c.detalhe && <div style={{ fontSize: 11, color: '#6B818C', marginTop: 3 }}>{c.detalhe}</div>}
              </div>
            ))}
          </div>

          {t.sem_preco > 0 && (
            <div style={{ fontSize: 12, color: '#B45309', marginBottom: 16 }}>
              {t.sem_preco} chamada(s) usaram um modelo sem preço na tabela e não entram no total.
            </div>
          )}

          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: celular ? '1fr' : '1fr 1fr' }}>
            {/* ---- Por tipo ---- */}
            <div style={{ ...cartaoTela, marginBottom: 0 }}>
              <div style={tituloCard}>Tipo de gasto</div>
              {resumo.por_tipo.length === 0 && <Vazio texto="Nenhum gasto no período." />}
              {resumo.por_tipo.map((x) => {
                const tipo = TIPOS[x.tipo]
                const Icone = tipo?.icone ?? MessageCircle
                return (
                  <Barra key={x.tipo} valor={x.custo} maximo={maxTipo}
                    rotulo={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icone size={13} style={{ color: '#6B818C' }} /> {tipo?.rotulo ?? x.tipo}</span>}
                    detalhe={`${x.chamadas.toLocaleString('pt-BR')} chamada(s)`} />
                )
              })}
            </div>

            {/* ---- Modelos que mais gastam ---- */}
            <div style={{ ...cartaoTela, marginBottom: 0 }}>
              <div style={tituloCard}>Modelos que mais gastam</div>
              {resumo.por_modelo.length === 0 && <Vazio texto="Nenhum gasto no período." />}
              {resumo.por_modelo.map((x) => (
                <Barra key={x.modelo} rotulo={x.modelo} valor={x.custo} maximo={maxModelo}
                  detalhe={`${x.chamadas.toLocaleString('pt-BR')} chamada(s) · ${tokens(Number(x.tokens))} tokens`} />
              ))}
            </div>

            {/* ---- Por número ---- */}
            <div style={{ ...cartaoTela, marginBottom: 0 }}>
              <div style={tituloCard}>Por número de WhatsApp</div>
              {resumo.por_numero.length === 0 && <Vazio texto="Nenhum gasto no período." />}
              {resumo.por_numero.map((x) => (
                <Barra key={x.numero_id ?? 'sem'} rotulo={x.apelido ?? 'Sem número (removido ou não identificado)'}
                  valor={x.custo} maximo={maxNumero} detalhe={`${x.chamadas.toLocaleString('pt-BR')} chamada(s)`} />
              ))}
            </div>

            {/* ---- Conversas que mais gastaram ---- clicar filtra a página. */}
            <div style={{ ...cartaoTela, marginBottom: 0 }}>
              <div style={tituloCard}>Conversas que mais gastaram</div>
              {resumo.por_conversa.length === 0 && <Vazio texto="Nenhuma conversa com gasto no período." />}
              {resumo.por_conversa.map((x) => {
                const nome = x.nome?.trim() || (x.whatsapp ? formatarParaExibicao(x.whatsapp) : 'Sem nome')
                return (
                  <Barra key={x.lead_id} rotulo={nome} valor={x.custo} maximo={maxConversa}
                    ativo={conversa?.id === x.lead_id}
                    onClick={() => setConversa(conversa?.id === x.lead_id ? null : { id: x.lead_id, nome })}
                    detalhe={`${x.chamadas.toLocaleString('pt-BR')} chamada(s)`} />
                )
              })}
              {resumo.por_conversa.length > 0 && !conversa && (
                <div style={{ fontSize: 11.5, color: '#6B818C', marginTop: 6 }}>
                  Clique numa conversa para ver só o gasto dela.
                </div>
              )}
            </div>
          </div>

          {/* ---- Por dia ---- */}
          <div style={{ ...cartaoTela, marginTop: 16 }}>
            <div style={tituloCard}>Gasto por dia</div>
            {resumo.por_dia.length === 0 ? <Vazio texto="Nenhum gasto no período." /> : (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 120, overflowX: 'auto' }}>
                {resumo.por_dia.map((d) => {
                  const h = maxDia > 0 ? Math.max(3, (Number(d.custo ?? 0) / maxDia) * 110) : 3
                  const [, m, dd] = d.dia.split('-')
                  return (
                    <div key={d.dia} title={`${dd}/${m}: ${usd(d.custo)}`}
                      style={{ flex: '1 0 14px', maxWidth: 40, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                      <div style={{ width: '100%', height: h, background: MARCA, borderRadius: '4px 4px 0 0' }} />
                      <span style={{ fontSize: 9.5, color: '#6B818C' }}>{dd}/{m}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
