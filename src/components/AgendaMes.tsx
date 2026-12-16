import {
  gradeDoMes, inicioDaConsulta, mesmoDia, NOMES_DIAS_CURTOS, procedimentoComInteresse,
} from '../lib/agenda'
import { COR_SEM_PROFISSIONAL, fundoSuave } from '../lib/cores'
import type { ConsultaAgenda, Profissional } from '../types'
import { MARCA } from '../lib/marca'

/* ──────────────────────────────────────────────
   Visão mensal — grade de semanas inteiras.

   Aqui não cabe horário desenhado em escala: cada dia vira uma pilha de
   pílulas coloridas pela agenda de origem. Serve para enxergar carga e vazios
   do mês; o detalhe fica na visão semanal.

   COMPACTO (celular): a coluna tem uns 50px, e uma pílula com hora e nome
   viraria "09…". O dia mostra um ponto por agendamento, na cor da agenda, e o
   dia inteiro é o alvo do toque — ponto de 6px não se acerta com o dedo. A
   pergunta do mês ("onde está cheio, onde está vazio?") continua respondida.
────────────────────────────────────────────── */

/** Quantas consultas cabem num dia antes do "+N". */
const MAXIMO_POR_DIA = 3

/** No compacto, os pontos: duas fileiras de quatro. */
const MAXIMO_DE_PONTOS = 8

interface Props {
  referencia: Date
  consultas: ConsultaAgenda[]
  profissionaisPorId: Map<string, Profissional>
  onClickConsulta: (c: ConsultaAgenda) => void
  onClickDia: (dia: Date) => void
  /** Celular: pontos em vez de pílulas. */
  compacto?: boolean
}

export default function AgendaMes({
  referencia, consultas, profissionaisPorId, onClickConsulta, onClickDia, compacto = false,
}: Props) {
  const dias = gradeDoMes(referencia)
  const hoje = new Date()
  const semanas = Math.ceil(dias.length / 7)

  return (
    <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA', overflow: 'hidden' }}>

      {/* Cabeçalho */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', borderBottom: '1px solid #DCE6EA' }}>
        {NOMES_DIAS_CURTOS.map((nome) => (
          <div key={nome} style={{ padding: compacto ? '8px 0' : '10px 8px', textAlign: 'center', fontSize: compacto ? 10.5 : 11.5, fontWeight: 600, color: '#6B818C', textTransform: 'uppercase', letterSpacing: 0.3 }}>
            {nome}
          </div>
        ))}
      </div>

      {/* Grade */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gridTemplateRows: `repeat(${semanas}, minmax(${compacto ? 58 : 104}px, auto))` }}>
        {dias.map((dia, idx) => {
          const doMes = dia.getMonth() === referencia.getMonth()
          const ehHoje = mesmoDia(dia, hoje)
          const doDia = consultas
            .filter((c) => mesmoDia(inicioDaConsulta(c), dia))
            .sort((a, b) => inicioDaConsulta(a).getTime() - inicioDaConsulta(b).getTime())
          const visiveis = doDia.slice(0, MAXIMO_POR_DIA)
          const restantes = doDia.length - visiveis.length

          if (compacto) {
            const pontos = doDia.slice(0, MAXIMO_DE_PONTOS)
            return (
              <button key={dia.toISOString()}
                onClick={() => onClickDia(dia)}
                aria-label={`${dia.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}: ${doDia.length} agendamento(s)`}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                  border: 'none', padding: '6px 2px',
                  borderRight: (idx + 1) % 7 === 0 ? 'none' : '1px solid #EDF2F4',
                  borderBottom: idx < dias.length - 7 ? '1px solid #EDF2F4' : 'none',
                  background: doMes ? '#fff' : '#F7FAFB', cursor: 'pointer', minWidth: 0,
                  fontFamily: "'Plus Jakarta Sans', sans-serif",
                }}>
                <span style={{
                  fontSize: 12.5, fontWeight: ehHoje ? 700 : 600,
                  color: ehHoje ? '#fff' : doMes ? '#16232B' : '#B9C8CE',
                  background: ehHoje ? MARCA : 'transparent',
                  minWidth: 22, height: 22, lineHeight: '22px', textAlign: 'center', borderRadius: '50%',
                }}>
                  {dia.getDate()}
                </span>
                <span style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 3, maxWidth: 34 }}>
                  {pontos.map((c) => {
                    const prof = c.profissional_id ? profissionaisPorId.get(c.profissional_id) : undefined
                    const cor = prof?.cor ?? COR_SEM_PROFISSIONAL.hex
                    const naoAconteceu = c.status === 'cancelada' || c.status === 'faltou'
                    return (
                      <span key={c.id} style={{
                        width: 6, height: 6, borderRadius: '50%', boxSizing: 'border-box',
                        background: naoAconteceu ? 'transparent' : cor, border: `1px solid ${cor}`,
                      }} />
                    )
                  })}
                </span>
              </button>
            )
          }

          return (
            <div key={dia.toISOString()}
              onClick={(e) => { if (e.target === e.currentTarget) onClickDia(dia) }}
              style={{
                borderRight: (idx + 1) % 7 === 0 ? 'none' : '1px solid #EDF2F4',
                borderBottom: idx < dias.length - 7 ? '1px solid #EDF2F4' : 'none',
                padding: '7px 8px 8px',
                background: doMes ? '#fff' : '#F7FAFB',
                cursor: 'pointer',
                minWidth: 0,
              }}>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 5, pointerEvents: 'none' }}>
                <span style={{
                  fontSize: 12.5, fontWeight: ehHoje ? 700 : 600,
                  color: ehHoje ? '#fff' : doMes ? '#16232B' : '#B9C8CE',
                  background: ehHoje ? MARCA : 'transparent',
                  minWidth: 22, height: 22, lineHeight: '22px', textAlign: 'center', borderRadius: '50%',
                }}>
                  {dia.getDate()}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {visiveis.map((c) => {
                  const prof = c.profissional_id ? profissionaisPorId.get(c.profissional_id) : undefined
                  const cor = prof?.cor ?? COR_SEM_PROFISSIONAL.hex
                  // Falta e cancelamento se desenham igual: as duas dizem "não aconteceu".
                  // A diferença entre elas é dado, e vive no status da consulta — não no
                  // bloco do calendário, onde viraria mais uma cor para decorar.
                  const naoAconteceu = c.status === 'cancelada' || c.status === 'faltou'
                  return (
                    <button key={c.id}
                      onClick={(e) => { e.stopPropagation(); onClickConsulta(c) }}
                      title={`${c.lead?.nome_lead ?? 'Sem nome'} · ${procedimentoComInteresse(c)}`}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 5, width: '100%',
                        background: naoAconteceu ? 'transparent' : fundoSuave(cor),
                        border: 'none', borderRadius: 5, padding: '3px 6px', cursor: 'pointer',
                        fontFamily: "'Plus Jakarta Sans', sans-serif", textAlign: 'left',
                        opacity: naoAconteceu ? 0.55 : 1, minWidth: 0,
                      }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: cor, flexShrink: 0 }} />
                      <span style={{
                        fontSize: 11, fontWeight: 600, color: '#16232B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        textDecoration: naoAconteceu ? 'line-through' : 'none',
                      }}>
                        {inicioDaConsulta(c).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}{' '}
                        {c.lead?.nome_lead ?? 'Sem nome'}
                      </span>
                    </button>
                  )
                })}

                {restantes > 0 && (
                  <button onClick={(e) => { e.stopPropagation(); onClickDia(dia) }}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 10.5, fontWeight: 600, color: '#6B818C', textAlign: 'left', padding: '1px 6px', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
                    +{restantes} mais
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
