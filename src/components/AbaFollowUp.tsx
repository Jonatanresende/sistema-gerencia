import React, { useEffect, useState } from 'react'
import {
  Save, Check, Clock, MessageCircle, MessageCircleMore, AlertTriangle, Info, Power,
  ShieldCheck, CalendarCheck, Hand, BellOff, MessagesSquare, Settings, CalendarX,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { MARCA, MARCA_SUAVE } from '../lib/marca'
import { useCelular } from '../lib/tela'

/**
 * Aba "Follow-up" da página Atendente de IA: quando o Agente de IA volta a
 * falar com quem parou de responder, e em que horário.
 *
 * ── ONDE A REGRA MORA ───────────────────────────────────────────────────────
 *
 * Os quatro números são colunas de `configuracoes_agente` (migração 0030), e
 * quem os lê é a `followups_pendentes()` (0037), no banco, a cada batida do
 * cron. Mudou aqui, vale na batida seguinte — em até um minuto, sem publicar
 * nada. A IA não lê estes números: ela só escreve o texto, e recebe pronto o
 * tempo real de silêncio daquela pessoa (`instrucaoDeFollowUp`).
 *
 * ── OS LIMITES SÃO DA TELA, E MAIS APERTADOS QUE OS DO BANCO ────────────────
 *
 * O `CHECK` do banco só barra o absurdo (1 a 1440 minutos, 1 a 720 horas,
 * início antes do fim). Os daqui barram o que vira spam ou não faz sentido:
 * "ainda está aí?" a cada minuto, ou mensagem às 3 da manhã. Quem precisar de
 * outro valor muda por SQL, como antes de existir esta tela.
 *
 * ── "AGENTE DE IA", E NÃO O NOME DELA ───────────────────────────────────────
 *
 * Decisão do produto (27/10/2026): esta aba fala "o Agente de IA", e não o
 * nome configurado (`useAgente()`). É texto de configuração, lido por quem
 * administra o sistema, e não por quem conversa com ela.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

const LIMITES = {
  etapa1Min: 10, etapa1Max: 180,     // minutos
  etapa2Min: 12, etapa2Max: 72,      // horas
  janelaMin: '07:00', janelaMax: '21:00',
}

interface ConfigFollowUp {
  id: string
  ativo: boolean
  modo_teste: boolean
  followup_ativo: boolean
  followup_1_minutos: number
  followup_2_horas: number
  followup_inicio: string
  followup_fim: string
}

/**
 * Os campos que passam pelo Salvar. O `followup_ativo` NÃO está aqui: ele é o
 * disjuntor, e grava na hora do clique (ver `alternarDisjuntor`).
 */
type CamposFollowUp = Pick<ConfigFollowUp,
  'followup_1_minutos' | 'followup_2_horas' | 'followup_inicio' | 'followup_fim'>

/**
 * O que foi mexido e ainda não foi salvo — fora do componente, de propósito.
 *
 * Trocar de aba desmonta esta aba, e o estado do React iria junto: quem mexe
 * nos campos, olha a aba Atendente e volta encontraria tudo desfeito, sem
 * aviso. Guardado no módulo, o rascunho sobrevive à troca de aba (não ao F5,
 * e nem precisa). Só os campos desta aba: `ativo` e `modo_teste` vêm sempre
 * frescos do banco.
 */
let rascunho: { id: string; campos: CamposFollowUp } | null = null

const cartao: React.CSSProperties = {
  background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA',
  padding: '22px 26px', marginBottom: 16,
}

const titulo: React.CSSProperties = {
  fontSize: 14, fontWeight: 700, color: '#16232B', marginBottom: 6,
}

const legenda: React.CSSProperties = {
  fontSize: 12.5, color: '#6B818C', margin: 0, lineHeight: 1.6,
}

const campo: React.CSSProperties = {
  padding: '9px 12px', borderRadius: 9, border: '1px solid #DCE6EA',
  fontSize: 13.5, fontFamily: FONTE, color: '#16232B', background: '#fff',
  outline: 'none', boxSizing: 'border-box',
}

/** '09:00:00' → '09:00'. O banco devolve com segundos; o `<input type="time">` não quer. */
const hhmm = (t: string) => t.slice(0, 5)

/** O que impede salvar, em frase. `null` = pode salvar. */
function problema(c: ConfigFollowUp): string | null {
  const { etapa1Min, etapa1Max, etapa2Min, etapa2Max, janelaMin, janelaMax } = LIMITES
  if (!Number.isInteger(c.followup_1_minutos) || c.followup_1_minutos < etapa1Min || c.followup_1_minutos > etapa1Max) {
    return `A 1ª mensagem precisa ficar entre ${etapa1Min} minutos e ${etapa1Max / 60} horas.`
  }
  if (!Number.isInteger(c.followup_2_horas) || c.followup_2_horas < etapa2Min || c.followup_2_horas > etapa2Max) {
    return `A 2ª mensagem precisa ficar entre ${etapa2Min} e ${etapa2Max} horas.`
  }
  if (c.followup_1_minutos >= c.followup_2_horas * 60) {
    return 'A 1ª mensagem precisa sair antes da 2ª.'
  }
  const ini = hhmm(c.followup_inicio)
  const fim = hhmm(c.followup_fim)
  if (ini < janelaMin || fim > janelaMax) {
    return `O horário precisa ficar entre ${janelaMin.slice(0, 2)}h e ${janelaMax.slice(0, 2)}h.`
  }
  if (ini >= fim) return 'O horário de início precisa ser antes do fim.'
  return null
}

function CardEtapa({ icone, titulo: t, estilo, children }: {
  icone: React.ReactNode; titulo: string; estilo?: React.CSSProperties; children: React.ReactNode
}) {
  return (
    <div style={{ border: '1px solid #DCE6EA', borderRadius: 12, padding: '16px 18px', background: '#fff', ...estilo }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ display: 'flex', color: MARCA }}>{icone}</span>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: '#16232B' }}>{t}</span>
      </div>
      {children}
    </div>
  )
}

/** Uma situação em que o follow-up não sai: ícone, nome curto e uma frase. */
function Situacao({ icone, titulo: t, texto, ultima = false }: {
  icone: React.ReactNode; titulo: string; texto: string; ultima?: boolean
}) {
  return (
    <div style={{
      display: 'flex', gap: 12, alignItems: 'flex-start', padding: '13px 0',
      borderBottom: ultima ? 'none' : '1px solid #EDF2F4',
    }}>
      <span style={{ display: 'flex', color: '#6B818C', marginTop: 1, flexShrink: 0 }}>{icone}</span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: '#16232B' }}>{t}</div>
        <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 2, lineHeight: 1.55 }}>{texto}</div>
      </div>
    </div>
  )
}

export default function AbaFollowUp() {
  const celular = useCelular()
  const [salvo, setSalvo] = useState<ConfigFollowUp | null>(null)
  const [cfg, setCfg] = useState<ConfigFollowUp | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [ok, setOk] = useState(false)
  const [erro, setErro] = useState('')
  const [alternando, setAlternando] = useState(false)
  const [erroDisjuntor, setErroDisjuntor] = useState('')

  useEffect(() => {
    let vivo = true
    supabase.from('configuracoes_agente')
      .select('id, ativo, modo_teste, followup_ativo, followup_1_minutos, followup_2_horas, followup_inicio, followup_fim')
      .limit(1).single()
      .then(({ data, error }) => {
        if (!vivo) return
        if (error || !data) { setErro('Não consegui carregar a configuração do follow-up.'); setCarregando(false); return }
        const c = { ...(data as ConfigFollowUp), followup_inicio: hhmm(data.followup_inicio), followup_fim: hhmm(data.followup_fim) }
        setSalvo(c)
        setCfg(rascunho && rascunho.id === c.id ? { ...c, ...rascunho.campos } : c)
        setCarregando(false)
      })
    return () => { vivo = false }
  }, [])

  // No celular o cartão perde respiro lateral, como nas outras abas da página.
  const cartaoTela: React.CSSProperties = celular ? { ...cartao, padding: '18px 16px' } : cartao

  if (carregando) return <div style={{ padding: 40, textAlign: 'center', color: '#6B818C' }}>Carregando...</div>
  if (!cfg || !salvo) return <div style={{ ...cartaoTela, color: '#DC2626', fontSize: 13 }}>{erro}</div>

  const mudar = <K extends keyof CamposFollowUp>(chave: K, valor: CamposFollowUp[K]) => {
    const novo = { ...cfg, [chave]: valor }
    setCfg(novo); setErro(''); setOk(false)
    rascunho = {
      id: novo.id,
      campos: {
        followup_1_minutos: novo.followup_1_minutos,
        followup_2_horas: novo.followup_2_horas,
        followup_inicio: novo.followup_inicio,
        followup_fim: novo.followup_fim,
      },
    }
  }

  const alterado = (['followup_1_minutos', 'followup_2_horas', 'followup_inicio', 'followup_fim'] as const)
    .some((k) => cfg[k] !== salvo[k])
  const impedimento = problema(cfg)

  /**
   * O disjuntor: grava NA HORA, sem passar pelo Salvar.
   *
   * Mesmo motivo do "Ligar / Desligar" da aba Atendente: quem quer parar os
   * follow-ups quer parar agora, e não descobrir depois que esqueceu de
   * salvar. Grava só `followup_ativo` — o rascunho dos prazos fica intacto.
   */
  const alternarDisjuntor = async () => {
    const novo = !salvo.followup_ativo
    setAlternando(true); setErroDisjuntor('')
    const { error } = await supabase.from('configuracoes_agente')
      .update({ followup_ativo: novo }).eq('id', cfg.id)
    setAlternando(false)
    if (error) { setErroDisjuntor('Não consegui mudar o follow-up. Tente novamente.'); return }
    setSalvo({ ...salvo, followup_ativo: novo })
    setCfg({ ...cfg, followup_ativo: novo })
  }

  const salvar = async () => {
    if (impedimento) { setErro(impedimento); return }
    setSalvando(true); setErro('')
    const { error } = await supabase.from('configuracoes_agente').update({
      followup_1_minutos: cfg.followup_1_minutos,
      followup_2_horas: cfg.followup_2_horas,
      followup_inicio: cfg.followup_inicio,
      followup_fim: cfg.followup_fim,
    }).eq('id', cfg.id)
    setSalvando(false)
    if (error) { setErro('Erro ao salvar. Tente novamente.'); return }
    rascunho = null
    // `ok` fica até a próxima mudança: é ele que mostra o "vale em até 1
    // minuto", que só faz sentido como confirmação de quem acabou de salvar.
    // O disjuntor vem de `salvo`, e não do `cfg`: os dois andam juntos, mas
    // quem manda nele é o clique, não o Salvar.
    setSalvo({ ...cfg, followup_ativo: salvo.followup_ativo }); setOk(true)
  }

  return (
    <>
      {/* ---------------- 1. Ligado ou não ---------------- */}
      <div style={cartaoTela}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={titulo}>Follow-up automático</div>
            <p style={legenda}>
              O Agente de IA envia mensagens automáticas para retomar conversas quando o
              cliente para de responder.
            </p>
          </div>
          <span style={{
            fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, flexShrink: 0,
            background: cfg.followup_ativo ? '#E8F8EF' : '#F7FAFB',
            color: cfg.followup_ativo ? '#1A7A48' : '#6B818C',
            border: `1px solid ${cfg.followup_ativo ? '#BFE8D0' : '#DCE6EA'}`,
          }}>
            {cfg.followup_ativo ? 'Ativado' : 'Desativado'}
          </span>
        </div>

        {/* ---- O disjuntor ----
            Vem ativado da instalação. Desativar vale na hora: a próxima
            verificação do relógio (em até 1 minuto) já não acha ninguém. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 16 }}>
          <button type="button" onClick={() => { void alternarDisjuntor() }} disabled={alternando}
            style={{
              display: 'flex', alignItems: 'center', gap: 7, padding: '9px 18px', borderRadius: 9,
              border: cfg.followup_ativo ? '1px solid #FECACA' : 'none',
              background: cfg.followup_ativo ? '#FEF2F2' : MARCA,
              color: cfg.followup_ativo ? '#DC2626' : '#fff',
              cursor: alternando ? 'default' : 'pointer',
              fontSize: 13, fontWeight: 600, fontFamily: FONTE,
            }}>
            <Power size={14} />
            {alternando
              ? (cfg.followup_ativo ? 'Desativando...' : 'Ativando...')
              : (cfg.followup_ativo ? 'Desativar follow-up' : 'Ativar follow-up')}
          </button>
          {!cfg.followup_ativo && !alternando && (
            <span style={{ fontSize: 12.5, color: '#6B818C' }}>
              Nenhum follow-up é enviado enquanto estiver desativado.
            </span>
          )}
        </div>
        {erroDisjuntor && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: '#DC2626', marginTop: 10 }}>{erroDisjuntor}</div>
        )}

        {/* As duas travas que valem por cima desta tela. São configurações
            diferentes, e a pessoa precisa ver a dependência: sem isto,
            "liguei e não saiu nada" vira chamado. */}
        {cfg.followup_ativo && !cfg.ativo && (
          <div style={{ marginTop: 16, padding: '12px 14px', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700, color: '#92400E' }}>
              <AlertTriangle size={15} /> Atenção
            </div>
            <div style={{ fontSize: 12.5, color: '#92400E', marginTop: 4, lineHeight: 1.55 }}>
              O Agente de IA está desligado. Ative-o na aba Atendente para que os
              follow-ups sejam enviados.
            </div>
          </div>
        )}
        {cfg.followup_ativo && cfg.ativo && cfg.modo_teste && (
          <div style={{ marginTop: 16, padding: '12px 14px', background: MARCA_SUAVE, border: '1px solid #CFE2E9', borderRadius: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700, color: MARCA }}>
              <Info size={15} /> Modo teste ligado
            </div>
            <div style={{ fontSize: 12.5, color: MARCA, marginTop: 4, lineHeight: 1.55 }}>
              Só os números da lista de teste recebem follow-up.
            </div>
          </div>
        )}
      </div>

      {/* ---------------- 2. Quando enviar ----------------
          A regra do horário mora só no card de horário. Repetir "fora do
          horário…" em cada card fazia a pessoa ler a mesma coisa três vezes. */}
      <div style={cartaoTela}>
        <div style={titulo}>Quando enviar as mensagens</div>
        <p style={{ ...legenda, marginBottom: 16 }}>
          Defina quanto tempo o Agente de IA deve esperar antes de tentar retomar uma conversa.
        </p>

        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: celular ? '1fr' : '1fr 1fr' }}>
          <CardEtapa icone={<MessageCircle size={16} />} titulo="1ª mensagem">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="number" inputMode="numeric" min={LIMITES.etapa1Min} max={LIMITES.etapa1Max}
                value={cfg.followup_1_minutos}
                onChange={(e) => mudar('followup_1_minutos', Number(e.target.value))}
                style={{ ...campo, width: 80 }} />
              <span style={{ fontSize: 13, color: '#6B818C' }}>minutos sem resposta</span>
            </div>
            <p style={{ ...legenda, fontSize: 12, marginTop: 10 }}>
              Primeira tentativa de retomar a conversa.
            </p>
          </CardEtapa>

          <CardEtapa icone={<MessageCircleMore size={16} />} titulo="2ª mensagem">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="number" inputMode="numeric" min={LIMITES.etapa2Min} max={LIMITES.etapa2Max}
                value={cfg.followup_2_horas}
                onChange={(e) => mudar('followup_2_horas', Number(e.target.value))}
                style={{ ...campo, width: 80 }} />
              <span style={{ fontSize: 13, color: '#6B818C' }}>horas sem resposta</span>
            </div>
            <p style={{ ...legenda, fontSize: 12, marginTop: 10 }}>
              Última tentativa, caso o cliente não responda.
            </p>
          </CardEtapa>

          <CardEtapa icone={<Clock size={16} />} titulo="Horário de envio" estilo={{ gridColumn: '1 / -1' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <input type="time" value={cfg.followup_inicio}
                onChange={(e) => mudar('followup_inicio', e.target.value)} style={campo} />
              <span style={{ fontSize: 13, color: '#6B818C' }}>até</span>
              <input type="time" value={cfg.followup_fim}
                onChange={(e) => mudar('followup_fim', e.target.value)} style={campo} />
            </div>
            <p style={{ ...legenda, fontSize: 12, marginTop: 10 }}>
              As mensagens só são enviadas dentro desse horário. Se a 1ª mensagem vencer
              fora dele, ela não é enviada.
            </p>
          </CardEtapa>
        </div>

        <div style={{ marginTop: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 700, color: '#16232B' }}>
            <Info size={15} style={{ color: MARCA }} /> Como funciona
          </div>
          <p style={{ ...legenda, color: '#16232B', marginTop: 4 }}>
            Se o cliente responder, o follow-up é interrompido. Caso a conversa pare
            novamente, a contagem recomeça.
          </p>
        </div>

        {erro && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: '#DC2626', marginTop: 14 }}>{erro}</div>
        )}

        <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button onClick={() => { void salvar() }} disabled={salvando || !alterado}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '8px 18px', borderRadius: 9, border: 'none',
              background: ok ? '#1A7A48' : (!alterado ? '#DCE6EA' : MARCA),
              color: !alterado && !ok ? '#6B818C' : '#fff',
              cursor: salvando || !alterado ? 'default' : 'pointer',
              fontSize: 13, fontWeight: 600, fontFamily: FONTE, transition: 'background 0.2s',
            }}>
            {ok ? <Check size={14} /> : <Save size={14} />}
            {ok ? 'Salvo!' : salvando ? 'Salvando...' : 'Salvar'}
          </button>
          {/* O rascunho sobrevive à troca de aba, mas não vale nada antes do
              Salvar — e isso precisa estar escrito ao lado do botão. */}
          {alterado && !salvando && (
            <span style={{ fontSize: 12, color: '#B45309' }}>
              Alterações não salvas. Só passam a valer depois de Salvar.
            </span>
          )}
          {ok && !alterado && (
            <span style={{ fontSize: 12, color: '#1A7A48' }}>
              Alterações salvas. Passam a valer em até 1 minuto.
            </span>
          )}
        </div>
      </div>

      {/* ---------------- 3. Quando não é enviado ----------------
          As travas da `followups_pendentes()`, agrupadas em português. Não se
          editam: são o que separa follow-up de spam. */}
      <div style={cartaoTela}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <ShieldCheck size={16} style={{ color: MARCA }} />
          <div style={{ ...titulo, marginBottom: 0 }}>Quando o follow-up não é enviado</div>
        </div>
        <p style={{ ...legenda, marginBottom: 4 }}>
          Para evitar mensagens desnecessárias, o Agente de IA não envia follow-ups nas
          seguintes situações:
        </p>

        <Situacao icone={<CalendarCheck size={16} />} titulo="Agendamentos e clientes"
          texto="Quando a pessoa já tem horário marcado ou já foi atendida." />
        <Situacao icone={<Hand size={16} />} titulo="Atendimento humano"
          texto="Quando a conversa está pausada ou foi assumida pela equipe." />
        <Situacao icone={<BellOff size={16} />} titulo="Cliente não quer continuar"
          texto="Quando pede para parar, demonstra insatisfação ou informa que já resolveu sua necessidade." />
        <Situacao icone={<MessagesSquare size={16} />} titulo="Aguardando resposta do Agente de IA"
          texto="Quando a última mensagem foi enviada pelo cliente." />
        <Situacao icone={<Settings size={16} />} titulo="Atendimento desligado ou em teste"
          texto="Quando o Agente de IA está desligado para aquele número ou o contato não participa do modo de teste."
          ultima />

        <div style={{ marginTop: 6, paddingTop: 14, borderTop: '1px solid #EDF2F4' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, color: '#16232B' }}>
            <CalendarX size={16} style={{ color: MARCA }} /> E se o cliente cancelar um horário?
          </div>
          <p style={{ ...legenda, color: '#16232B', marginTop: 4 }}>
            A primeira mensagem é ignorada. Após o prazo da segunda, o Agente de IA envia um
            convite para reagendar.
          </p>
        </div>
      </div>
    </>
  )
}
