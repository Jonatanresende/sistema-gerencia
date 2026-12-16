import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ServerCrash, PlugZap, Unplug } from 'lucide-react'
import {
  useNumeros, nomeDoProvedor, numeroCaido, ESPERA_ANTES_DE_AVISAR,
} from '../lib/whatsappNumeros'
import { useCelular } from '../lib/tela'
import { useEhAdmin } from '../lib/permissoes'

/**
 * A faixa vermelha do topo do sistema, quando o WhatsApp cai.
 *
 * ── POR QUE ELA EXISTE ─────────────────────────────────────────────────────
 *
 * Em 01/09/2026 a ponte com o WhatsApp caiu e o único sintoma foi **silêncio**.
 * Mensagem enviada, nenhuma resposta, e nada de anormal em tela nenhuma. A
 * página da Secretária continuava dizendo "está atendendo", porque só conhecia
 * o nosso liga/desliga.
 *
 * ── POR QUE NO TOPO DO SISTEMA, E NÃO SÓ EM CONVERSAS ──────────────────────
 *
 * Ela morava dentro de Conversas — a aposta era que a recepção passa o dia ali.
 * A aposta não é ruim, mas é uma aposta: quem estiver na Agenda, no CRM ou no
 * Dashboard não via nada. Como casca do sistema, ela alcança quem quer que
 * esteja logado, na tela em que estiver.
 *
 * ── E POR QUE ELA DEMORA ───────────────────────────────────────────────────
 *
 * Um minuto de queda contínua (`ESPERA_ANTES_DE_AVISAR`) antes de aparecer — o
 * mesmo intervalo da verificação, ou seja, duas leituras ruins seguidas. A
 * ponte pisca, e uma faixa que aparece a cada piscada é uma faixa que a equipe
 * aprende a ignorar; mas esperar demais é deixar a clínica sem saber que o
 * WhatsApp parou, com paciente escrevendo para o vazio.
 *
 * **Silenciosa quando está tudo bem**, e silenciosa enquanto verifica: piscar
 * "caiu" a cada carregamento de página, antes da primeira resposta, seria
 * alarme falso todo dia. Mesmo princípio do `AvisoBaixaConsulta`.
 *
 * ── COM VÁRIOS NÚMEROS (0031) ──────────────────────────────────────────────
 *
 * A faixa acende se QUALQUER número cair, e diz qual. Um só caído já é
 * cliente escrevendo para o vazio — o fato de outro número estar de pé não
 * consola quem escreveu para o que caiu.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

export default function AvisoWhatsAppCaiu() {
  const { numeros, caidaDesde, verificadoEm } = useNumeros()
  // No celular a faixa alinha com a margem da página (16px), e não com os 20
  // do computador — senão o texto começa num lugar e a página em outro.
  const celular = useCelular()
  // A página WhatsApp é só do administrador (0038). A atendente vê a faixa
  // igual — ela precisa saber que o número caiu —, mas no lugar do link, quem
  // chamar.
  const admin = useEhAdmin()

  // `conectando` (alguém está pareando agora) não acende a faixa, e antes da
  // primeira resposta não há lista: piscar "caiu" a cada carregamento de
  // página seria alarme falso todo dia.
  const caidos = (numeros ?? []).filter(numeroCaido)
  const caido = caidos.length > 0

  // ── O prazo ───────────────────────────────────────────────────────────────
  //
  // `agora` não é "agora": é o instante em que o relógio do prazo tocou. Nasce
  // em zero, então `agora - caidaDesde` é negativo e nada aparece; quando o
  // tempo vence, o setTimeout grava o instante e a conta vira verdadeira.
  //
  // Guardar o INSTANTE, e não um "já venceu" booleano, é o que dispensa
  // desligar a faixa na mão: a queda seguinte tem um `caidaDesde` mais novo
  // que este `agora`, e a conta volta a ser falsa sozinha. Sem isso, a segunda
  // queda apareceria na hora, sem esperar o minuto.
  const [agora, setAgora] = useState(0)

  useEffect(() => {
    if (caidaDesde === null) return
    const falta = ESPERA_ANTES_DE_AVISAR - (Date.now() - caidaDesde)
    if (falta <= 0) return
    // Relógio próprio: sem ele a faixa nasceria na consulta seguinte ao
    // vencimento — até um minuto atrasada, por uma diferença de milissegundos.
    const id = setTimeout(() => { setAgora(Date.now()) }, falta)
    return () => { clearTimeout(id) }
  }, [caidaDesde])

  // Dois relógios, e vale o que estiver mais adiantado.
  //
  // O `setTimeout` é o pontual: acende a faixa no minuto exato. Mas ele é um
  // disparo só — se por qualquer motivo não vier (aba suspensa pelo navegador,
  // efeito remontado, temporizador estrangulado em segundo plano), a faixa
  // ficaria escondida para sempre com a conexão caída.
  //
  // O `verificadoEm` é o teimoso: muda a cada consulta, uma por minuto, e
  // sozinho já garante que a faixa apareça — no máximo uma consulta depois da
  // hora. Um cobre a falha do outro.
  const marcoDoPrazo = Math.max(agora, verificadoEm?.getTime() ?? 0)
  const venceuOPrazo =
    caidaDesde !== null && marcoDoPrazo - caidaDesde >= ESPERA_ANTES_DE_AVISAR

  if (!caido || !venceuOPrazo) return null

  // Um caído: a frase fala dele. Mais de um: a frase lista, e os cartões da
  // página WhatsApp dizem o que fazer com cada um.
  const primeiro = caidos[0]
  const provedor = nomeDoProvedor(primeiro.provedor)
  const quem = caidos.length === 1
    ? `O WhatsApp "${primeiro.apelido}" está desconectado`
    : `${caidos.length} números de WhatsApp estão desconectados: ${caidos.map((n) => n.apelido).join(', ')}`

  const { Icone, frase } =
    caidos.length > 1
      ? {
          Icone: PlugZap,
          frase: 'Nenhuma mensagem entra nem sai por eles enquanto isso.',
        }
      : primeiro.estado === 'indisponivel'
        ? {
            Icone: ServerCrash,
            frase: `O servidor da ${provedor} não está respondendo. Nenhuma mensagem entra nem sai por este número, e nenhum botão do sistema resolve — quem precisa subir é ele.`,
          }
        : primeiro.estado === 'nao_configurado'
          ? {
              Icone: Unplug,
              frase: 'Faltam os dados de acesso deste número. Nada entra nem sai por ele enquanto isso.',
            }
          : {
              Icone: PlugZap,
              frase: 'A sessão caiu. Nenhuma mensagem entra nem sai por este número até religar — dá para fazer isso pelo próprio sistema.',
            }

  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 10, flexShrink: 0,
      background: '#FEF2F2', borderBottom: '1px solid #FECACA',
      padding: celular ? '10px 16px' : '11px 20px', fontFamily: FONTE,
    }}>
      <Icone size={16} color="#DC2626" style={{ flexShrink: 0, marginTop: 1 }} />

      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#B91C1C' }}>
          {quem}
        </div>
        <div style={{ fontSize: 12, color: '#B91C1C', opacity: 0.9, lineHeight: 1.55, marginTop: 2 }}>
          {frase}{' '}
          {admin ? (
            <Link to="/administracao/whatsapp" style={{ color: '#B91C1C', fontWeight: 700 }}>
              Ver os números
            </Link>
          ) : (
            <strong>Avise um administrador.</strong>
          )}
        </div>
      </div>
    </div>
  )
}
