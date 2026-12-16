import { useState, type CSSProperties } from 'react'
import { CalendarRange } from 'lucide-react'
import {
  periodosFixos, endOfDay,
  type DateRange, type PeriodKey,
} from '../lib/periodo'
import { MARCA } from '../lib/marca'
import { useCelular } from '../lib/tela'

/**
 * O filtro de período do Dashboard, de Leads e de Pacientes.
 *
 * ── DE NOVE BOTÕES PARA UMA LISTA E UM BOTÃO ───────────────────────────────
 *
 * Eram nove pílulas numa faixa que quebrava em duas linhas em qualquer tela
 * estreita, empurrando o conteúdo da página para baixo. Nove opções lado a
 * lado também não têm hierarquia: "Hoje" e "Ano passado" pediam o mesmo
 * esforço de leitura, sendo que uma é escolhida todo dia e a outra quase
 * nunca.
 *
 * ── E POR QUE "PERSONALIZADO" FICA FORA DA LISTA ───────────────────────────
 *
 * Porque ele não é um período, é um **modo**. Dentro da lista, escolhê-lo
 * fechava a lista e mostrava a palavra "Personalizado" — que não diz de quando
 * até quando —, obrigando a abrir de novo para ver o que estava valendo. Fora
 * dela, ele acende junto com as duas datas, e as datas são a resposta.
 *
 * Enquanto o modo está ligado, a lista mostra um item apagado em vez de mentir
 * "Este mês" enquanto o recorte é outro. Escolher qualquer período nela desliga
 * o modo — é o caminho de volta, sem um segundo botão para isso.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

interface Props {
  periodo: PeriodKey
  onPeriodo: (novo: PeriodKey) => void
  /** A faixa do modo personalizado. Ignorada enquanto ele está desligado. */
  faixa: DateRange
  onFaixa: (nova: DateRange) => void
}

const hoje = () => new Date().toISOString().split('T')[0]
const paraInput = (d: Date) => d.toISOString().split('T')[0]

export default function FiltroPeriodo({ periodo, onPeriodo, faixa, onFaixa }: Props) {
  const personalizado = periodo === 'custom'
  const celular = useCelular()

  /* A lista tem três meses fechados no meio (Julho, Junho, Maio), e por isso
     depende de que dia é hoje. Ler o relógio direto na renderização é impuro —
     o inicializador do `useState` roda uma vez e resolve. */
  const [opcoes] = useState(() => periodosFixos())

  const campoData: CSSProperties = {
    border: 'none', outline: 'none', fontSize: 13, fontFamily: FONTE,
    color: '#16232B', cursor: 'pointer', background: 'transparent',
    // No celular cada data divide o que sobra da linha (ver a faixa abaixo).
    ...(celular ? { flex: 1, minWidth: 0 } : {}),
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, width: celular ? '100%' : undefined }}>

      {/* No celular a lista estica até o botão: o par ocupa a linha inteira,
          sem um vão sobrando na direita. */}
      <select
        value={personalizado ? '' : periodo}
        onChange={(e) => { onPeriodo(e.target.value as PeriodKey) }}
        style={{
          padding: '9px 12px', borderRadius: 10, border: '1px solid #DCE6EA',
          fontSize: 13.5, fontWeight: 600, fontFamily: FONTE,
          color: personalizado ? '#6B818C' : '#16232B',
          background: '#fff', outline: 'none', cursor: 'pointer', minWidth: celular ? 0 : 172,
          flex: celular ? 1 : undefined,
        }}
      >
        {/* Só existe enquanto o modo personalizado está ligado, e é inerte:
            serve para a lista não afirmar um período que não está valendo. */}
        {personalizado && <option value="" disabled>Período personalizado</option>}
        {opcoes.map(({ chave, rotulo }) => (
          <option key={chave} value={chave}>{rotulo}</option>
        ))}
      </select>

      <button
        onClick={() => { onPeriodo('custom') }}
        aria-pressed={personalizado}
        title="Escolher as datas de início e fim"
        style={{
          display: 'flex', alignItems: 'center', gap: 7,
          padding: '9px 14px', borderRadius: 10,
          border: personalizado ? 'none' : '1px solid #DCE6EA',
          background: personalizado ? MARCA : '#fff',
          color: personalizado ? '#fff' : '#16232B',
          cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: FONTE,
          transition: 'background 0.15s ease, color 0.15s ease',
        }}
      >
        <CalendarRange size={15} /> Personalizado
      </button>

      {/* As duas datas, com a letra de 16px que o celular exige, passavam
          dos 343px da linha — a segunda saía da tela. Lá a faixa ocupa a linha
          toda, e as datas encolhem para caber. */}
      {personalizado && (
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: celular ? 8 : 10,
          background: '#fff', border: '1px solid #DCE6EA', borderRadius: 10,
          padding: celular ? '7px 12px' : '7px 14px', fontSize: 13, fontFamily: FONTE,
          width: celular ? '100%' : undefined, boxSizing: celular ? 'border-box' : undefined,
        }}>
          <span style={{ color: '#6B818C' }}>De</span>
          <input
            type="date"
            max={hoje()}
            value={paraInput(faixa.start)}
            onChange={(e) => { onFaixa({ ...faixa, start: new Date(e.target.value) }) }}
            style={campoData}
          />
          <span style={{ color: '#6B818C' }}>até</span>
          <input
            type="date"
            max={hoje()}
            value={paraInput(faixa.end)}
            onChange={(e) => { onFaixa({ ...faixa, end: endOfDay(new Date(e.target.value)) }) }}
            style={campoData}
          />
        </div>
      )}
    </div>
  )
}
