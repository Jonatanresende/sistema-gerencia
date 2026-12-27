import React, { useEffect, useState } from 'react'
import { Save, Check, Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { HorarioComercial } from '../types'
import { useAgente } from '../lib/agente'
import { MARCA } from '../lib/marca'
import { useCelular } from '../lib/tela'

/**
 * Fuso horário e grade de funcionamento — dentro da aba "Empresa" de
 * Configurações, logo abaixo dos dados da empresa.
 *
 * Até a v2 isto era uma aba própria ("Horários de Funcionamento"). Veio para a
 * Empresa porque é cadastro da empresa como o endereço, e porque a prévia "O que
 * o Agente de IA lê", no fim da aba, mostra a linha `Atendimento:` que sai daqui:
 * agora quem muda a grade vê a frase mudar na mesma tela.
 */

const DAY_NAMES = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado']

/**
 * Os fusos do Brasil — quatro, e não os catorze nomes IANA que o país tem.
 *
 * Desde 2019 não há horário de verão, então os catorze desabam em **quatro
 * deslocamentos**. Oferecer `America/Bahia` e `America/Fortaleza` como opções
 * diferentes seria pedir uma escolha que não muda nada, e toda escolha que não
 * muda nada é uma chance a mais de errar.
 *
 * Lista curta e deliberada, como a de países em
 * [`telefones.ts`](../lib/telefones.ts) — e, como a paleta de
 * [`cores.ts`](../lib/cores.ts), **sem `CHECK` no banco**: a coluna aceita
 * qualquer texto, então acrescentar um fuso um dia não vai exigir migração.
 * Quem escreve ali é esta lista.
 */
const FUSOS = [
  { valor: 'America/Noronha', rotulo: 'GMT-2 · Fernando de Noronha' },
  { valor: 'America/Sao_Paulo', rotulo: 'GMT-3 · Brasília, São Paulo, Sul e Nordeste' },
  { valor: 'America/Manaus', rotulo: 'GMT-4 · Amazonas, Mato Grosso, Rondônia, Roraima' },
  { valor: 'America/Rio_Branco', rotulo: 'GMT-5 · Acre' },
]

const FUSO_PADRAO = 'America/Sao_Paulo'

function SaveButton({ onClick, saving, saved }: { onClick: () => void; saving: boolean; saved: boolean }) {
  return (
    <button onClick={onClick} disabled={saving}
      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 18px', borderRadius: 9, border: 'none', background: saved ? '#1A7A48' : MARCA, color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: "'Plus Jakarta Sans', sans-serif", transition: 'background 0.2s' }}>
      {saved ? <Check size={14} /> : <Save size={14} />}
      {saved ? 'Salvo!' : saving ? 'Salvando...' : 'Salvar'}
    </button>
  )
}

interface FaixaHorario {
  hora_inicio: string
  hora_fim: string
}

interface HorarioRow {
  dia_semana: number
  faixas: FaixaHorario[]
  ativo: boolean
  saving: boolean
  saved: boolean
  error: string
}

/**
 * O fuso da empresa — e por que ele fica colado na grade.
 *
 * A grade logo abaixo diz "08:00 às 18:00". De onde? Sem esta resposta ao lado
 * dela, alguém preenche a grade inteira sem nunca se perguntar isso — e a
 * pergunta só aparece quando a secretária marca uma consulta três horas fora.
 *
 * ── ELE NÃO MUDA NADA NESTA TELA ───────────────────────────────────────────
 *
 * As telas rodam no fuso do navegador, que no uso real é o da clínica: a
 * recepção está dentro dela. Este campo existe para o **servidor**, que não tem
 * navegador nenhum para consultar — o `{{DATA_HOJE}}` do prompt, o
 * `paraInstante()` que converte "quinta às 14h" em `timestamptz`, a
 * `agenda_disponibilidade` e a `agenda_marcar`.
 *
 * É por isso que a legenda fala da secretária, e não da Agenda. Errado aqui, o
 * estrago não aparece em tela nenhuma: aparece no horário que o paciente ouviu.
 */
function CartaoFusoHorario() {
  const { rotulo: rotuloAgente } = useAgente()
  const celular = useCelular()
  const [fuso, setFuso] = useState(FUSO_PADRAO)
  const [id, setId] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    supabase.from('configuracoes_clinica').select('id, fuso_horario').limit(1).single()
      .then(({ data }) => {
        if (!data) return
        setId(data.id)
        if (data.fuso_horario) setFuso(data.fuso_horario)
      })
  }, [])

  const salvar = async () => {
    setSalvando(true); setErro('')
    const { error } = id
      ? await supabase.from('configuracoes_clinica').update({ fuso_horario: fuso }).eq('id', id)
      : await supabase.from('configuracoes_clinica').insert({ fuso_horario: fuso })
    setSalvando(false)
    if (error) { setErro('Erro ao salvar. Tente novamente.'); return }
    setSalvo(true)
    setTimeout(() => setSalvo(false), 2000)
  }

  return (
    <div style={{
      background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA',
      padding: celular ? '16px 16px' : '18px 24px', marginBottom: 16,
    }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: '#16232B' }}>Fuso horário da empresa</div>
      <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 4, lineHeight: 1.6 }}>
        Em que fuso os horários abaixo devem ser lidos. Quem usa isso é a {rotuloAgente},
        que marca agendamentos do lado do servidor e não tem como saber onde a empresa fica.
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 14 }}>
        <select
          value={fuso}
          onChange={(e) => { setFuso(e.target.value) }}
          style={{
            padding: '9px 12px', borderRadius: 9, border: '1px solid #DCE6EA',
            fontSize: 13.5, fontFamily: "'Plus Jakarta Sans', sans-serif",
            color: '#16232B', background: '#fff', outline: 'none', cursor: 'pointer',
            // No celular, a linha toda: os 300px mínimos não deixavam o
            // "Salvar" do lado, e o seletor sobrava sem caber direito.
            minWidth: celular ? 0 : 300, flex: celular ? '1 1 100%' : 1, maxWidth: celular ? undefined : 420,
          }}
        >
          {FUSOS.map(({ valor, rotulo }) => (
            <option key={valor} value={valor}>{rotulo}</option>
          ))}
        </select>
        <SaveButton onClick={() => { void salvar() }} saving={salvando} saved={salvo} />
      </div>

      {erro && (
        <div style={{
          background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8,
          padding: '8px 12px', fontSize: 12.5, color: '#DC2626', marginTop: 10,
        }}>{erro}</div>
      )}
    </div>
  )
}

/**
 * `onSalvo` avisa a aba Empresa que um dia da grade foi gravado, para ela reler
 * a prévia — a linha `Atendimento:` sai desta grade.
 */
export default function HorariosFuncionamento({ onSalvo }: { onSalvo?: () => void }) {
  const { rotulo: rotuloAgente } = useAgente()
  const celular = useCelular()
  // No celular o interruptor cresce um pouco: 22px de altura é alvo pequeno
  // para o dedo, e é o que mais se toca nesta grade.
  const trilho = celular ? { largura: 46, altura: 26 } : { largura: 40, altura: 22 }
  const bolinha = trilho.altura - 6
  const [rows, setRows] = useState<HorarioRow[]>(
    Array.from({ length: 7 }, (_, i) => ({
      dia_semana: i, faixas: [{ hora_inicio: '08:00', hora_fim: '18:00' }], ativo: i >= 1 && i <= 5, saving: false, saved: false, error: '',
    }))
  )

  useEffect(() => {
    supabase.from('horario_comercial').select('*').then(({ data }) => {
      if (!data || data.length === 0) return
      setRows((prev) => prev.map((r) => {
        const doDia = (data as HorarioComercial[]).filter((d) => d.dia_semana === r.dia_semana)
        if (!doDia.length) return r
        return {
          ...r,
          ativo: doDia.some((d) => d.ativo),
          faixas: doDia.map((d) => ({ hora_inicio: d.hora_inicio.slice(0, 5), hora_fim: d.hora_fim.slice(0, 5) })),
        }
      }))
    })
  }, [])

  const update = <K extends keyof HorarioRow>(dia: number, field: K, value: HorarioRow[K]) =>
    setRows((prev) => prev.map((r) => r.dia_semana === dia ? { ...r, [field]: value } : r))

  const updateFaixa = (dia: number, indice: number, campo: keyof FaixaHorario, valor: string) =>
    setRows((prev) => prev.map((r) => r.dia_semana === dia
      ? { ...r, faixas: r.faixas.map((f, i) => i === indice ? { ...f, [campo]: valor } : f) }
      : r))

  const alternarDia = (row: HorarioRow) => {
    const ativo = !row.ativo
    update(row.dia_semana, 'ativo', ativo)
    if (ativo && row.faixas.length === 0) {
      update(row.dia_semana, 'faixas', [{ hora_inicio: '', hora_fim: '' }])
    }
  }

  const adicionarFaixa = (row: HorarioRow) => {
    update(row.dia_semana, 'ativo', true)
    update(row.dia_semana, 'faixas', [...row.faixas, { hora_inicio: '', hora_fim: '' }])
  }

  const handleSave = async (row: HorarioRow) => {
    update(row.dia_semana, 'saving', true)
    update(row.dia_semana, 'error', '')
    const ordenadas = [...row.faixas].sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio))
    const invalida = ordenadas.some((f) => !f.hora_inicio || !f.hora_fim || f.hora_fim <= f.hora_inicio)
    const sobreposta = ordenadas.some((f, i) => i > 0 && f.hora_inicio < ordenadas[i - 1].hora_fim)
    if ((row.ativo && !ordenadas.length) || invalida || sobreposta) {
      update(row.dia_semana, 'saving', false)
      update(row.dia_semana, 'error', 'Confira as faixas: preencha os horários, deixe o fim depois do início e não sobreponha intervalos.')
      return
    }
    const { error } = await supabase.rpc('horario_comercial_salvar', {
      p_dia_semana: row.dia_semana,
      p_ativo: row.ativo,
      p_faixas: ordenadas,
    })
    if (error) { update(row.dia_semana, 'saving', false); update(row.dia_semana, 'error', 'Erro ao salvar. Tente novamente.'); return }
    update(row.dia_semana, 'saving', false)
    update(row.dia_semana, 'saved', true)
    setTimeout(() => update(row.dia_semana, 'saved', false), 2000)
    onSalvo?.()
  }

  const timeInput: React.CSSProperties = {
    padding: '7px 10px', borderRadius: 8, border: '1px solid #DCE6EA', fontSize: 13.5,
    fontFamily: "'Plus Jakarta Sans', sans-serif", color: '#16232B', outline: 'none', background: '#fff',
  }

  return (
    <>
      {/* Antes da grade, de propósito: ela diz "08:00 às 18:00", e o fuso
          que responde "de onde". */}
      <CartaoFusoHorario />

      <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA', overflow: 'hidden', marginBottom: 16 }}>
      <div style={{ padding: celular ? '16px 16px' : '18px 24px', borderBottom: '1px solid #EDF2F4' }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#16232B' }}>Horários de Funcionamento</div>
        <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 4, lineHeight: 1.6 }}>
          O horário que a empresa anuncia. É daqui que sai a frase de atendimento que a
          {' '}{rotuloAgente} fala ao cliente. Quem manda na agenda de cada profissional é a
          jornada dele, em Profissionais.
        </div>
      </div>
      {rows.map((row, idx) => (
        <React.Fragment key={row.dia_semana}>
          <div style={{ display: 'flex', alignItems: celular ? 'stretch' : 'center', gap: celular ? 10 : 16, padding: celular ? '12px 16px' : '14px 24px', borderBottom: (idx < 6 && !row.error) ? '1px solid #EDF2F4' : 'none', flexWrap: 'wrap', background: row.ativo ? '#fff' : '#F7FAFB', transition: 'background 0.15s' }}>
            {/* Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: celular ? undefined : 160, flex: celular ? 1 : undefined }}>
              <button onClick={() => alternarDia(row)}
                style={{ width: trilho.largura, height: trilho.altura, borderRadius: trilho.altura / 2, background: row.ativo ? MARCA : '#DCE6EA', border: 'none', cursor: 'pointer', position: 'relative', transition: 'background 0.2s', flexShrink: 0 }}>
                <div style={{ width: bolinha, height: bolinha, borderRadius: '50%', background: '#fff', position: 'absolute', top: 3, left: row.ativo ? trilho.largura - bolinha - 3 : 3, transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
              </button>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: row.ativo ? '#16232B' : '#6B818C' }}>{DAY_NAMES[row.dia_semana]}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, flex: celular ? '1 1 100%' : 1 }}>
              {row.faixas.map((faixa, faixaIdx) => (
                <div key={faixaIdx} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="time" value={faixa.hora_inicio} disabled={!row.ativo}
                    onChange={(e) => updateFaixa(row.dia_semana, faixaIdx, 'hora_inicio', e.target.value)}
                    style={{ ...timeInput, ...(celular ? { flex: 1, minWidth: 0 } : {}), opacity: row.ativo ? 1 : 0.4, cursor: row.ativo ? 'pointer' : 'not-allowed' }}
                    onFocus={(e) => row.ativo && (e.target.style.borderColor = MARCA)} onBlur={(e) => (e.target.style.borderColor = '#DCE6EA')} />
                  <span style={{ color: '#6B818C', fontSize: 13 }}>até</span>
                  <input type="time" value={faixa.hora_fim} disabled={!row.ativo}
                    onChange={(e) => updateFaixa(row.dia_semana, faixaIdx, 'hora_fim', e.target.value)}
                    style={{ ...timeInput, ...(celular ? { flex: 1, minWidth: 0 } : {}), opacity: row.ativo ? 1 : 0.4, cursor: row.ativo ? 'pointer' : 'not-allowed' }}
                    onFocus={(e) => row.ativo && (e.target.style.borderColor = MARCA)} onBlur={(e) => (e.target.style.borderColor = '#DCE6EA')} />
                  <button onClick={() => {
                    const faixas = row.faixas.filter((_, i) => i !== faixaIdx)
                    update(row.dia_semana, 'faixas', faixas)
                    if (!faixas.length) update(row.dia_semana, 'ativo', false)
                  }} title="Remover faixa" aria-label="Remover faixa" style={{ border: 'none', background: 'transparent', color: '#6B818C', cursor: 'pointer', padding: 4, display: 'flex' }}>
                    <X size={15} />
                  </button>
                </div>
              ))}
              <button onClick={() => adicionarFaixa(row)} style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 4, border: 'none', background: 'transparent', color: MARCA, padding: '3px 0', cursor: 'pointer', fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 12.5, fontWeight: 600 }}>
                <Plus size={14} /> Adicionar faixa
              </button>
            </div>

            {/* Save button */}
            <SaveButton onClick={() => handleSave(row)} saving={row.saving} saved={row.saved} />
          </div>
          {row.error && (
            <div style={{ padding: celular ? '4px 16px 12px' : '4px 24px 12px', fontSize: 12.5, color: '#DC2626', borderBottom: idx < 6 ? '1px solid #EDF2F4' : 'none' }}>{row.error}</div>
          )}
        </React.Fragment>
      ))}
      </div>
    </>
  )
}
