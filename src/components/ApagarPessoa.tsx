import { useEffect, useState } from 'react'
import { Trash2, TriangleAlert, Check } from 'lucide-react'
import CampoTelefone from './CampoTelefone'
import ConfirmDeleteModal from './ConfirmDeleteModal'
import { preverExclusao, apagarPessoa, resumoDoEstrago, type Previsao } from '../lib/apagarPessoa'
import { formatarParaExibicao } from '../lib/telefones'
import { useCelular } from '../lib/tela'

/**
 * "Apagar uma pessoa" — a zona de perigo da página Secretária de IA.
 *
 * Digite o número, o sistema mostra **quem é e o que exatamente será
 * destruído**, e só então libera o botão.
 *
 * ── A CONTAGEM É A PARTE IMPORTANTE ────────────────────────────────────────
 *
 * Botão irreversível que só pergunta "tem certeza?" vira clique automático na
 * terceira vez. Com "68 mensagens · 3 consultas (1 já realizada)" escrito na
 * frente, a pessoa lê antes de clicar — e é o "1 já realizada" que faz alguém
 * parar a tempo.
 *
 * ── POR QUE AQUI, E NÃO EM CONTATOS ────────────────────────────────────────
 *
 * Isto não é manutenção de cadastro: é destruição de histórico clínico. Mora na
 * área de sistema, no menu do usuário, longe de quem passa o dia na Agenda —
 * mesma divisão de navegação do resto do projeto.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

export default function ApagarPessoa() {
  const celular = useCelular()
  const [numero, setNumero] = useState('')
  const [valido, setValido] = useState(false)
  const [previsao, setPrevisao] = useState<Previsao | null>(null)
  const [procurou, setProcurou] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [apagando, setApagando] = useState(false)
  const [feito, setFeito] = useState('')
  const [erro, setErro] = useState('')

  // Número válido digitado, busca na hora. Toda escrita de estado acontece
  // dentro do `.then` de propósito: escrever durante o efeito é o que o
  // `react-hooks/set-state-in-effect` (com razão) reclama.
  useEffect(() => {
    let vivo = true
    const consulta = valido ? preverExclusao(numero) : Promise.resolve(null)
    consulta
      .then((p) => { if (vivo) { setPrevisao(p); setProcurou(valido) } })
      .catch(() => { if (vivo) { setPrevisao(null); setProcurou(false) } })
    return () => { vivo = false }
  }, [numero, valido])

  async function confirmar() {
    if (!previsao) return
    setApagando(true)
    setErro('')
    try {
      const midias = await apagarPessoa(previsao.pessoa.id)
      const nome = previsao.pessoa.nome_lead?.trim() || formatarParaExibicao(numero)
      setFeito(`Contato ${nome} excluído. ${resumoDoEstrago(previsao, midias)}.`)
      setConfirmando(false)
      setPrevisao(null)
      setProcurou(false)
      setNumero('')
      setValido(false)
    } catch (e) {
      setErro(e instanceof Error && e.message === 'falha_na_midia'
        ? 'Não consegui apagar os arquivos, então não apaguei nada. Tente de novo.'
        : 'Não consegui apagar. Tente de novo.')
      setConfirmando(false)
    }
    setApagando(false)
  }

  const nome = previsao?.pessoa.nome_lead?.trim() || 'Sem nome'

  return (
    <div style={{
      background: '#fff', border: '1px solid #FECACA', borderRadius: 14,
      padding: celular ? '16px' : '20px 22px', marginBottom: 18, fontFamily: FONTE,
    }}>

      {/* "Excluir contato e histórico", e não "Apagar uma pessoa" (decisão do
          produto, 27/10/2026): soava estranho numa plataforma profissional. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Trash2 size={16} color="#DC2626" />
        <div style={{ fontSize: 15, fontWeight: 700, color: '#16232B' }}>Excluir contato e histórico</div>
      </div>
      <p style={{ fontSize: 12.5, color: '#6B818C', lineHeight: 1.6, margin: '6px 0 16px' }}>
        Remova permanentemente um contato e todos os dados vinculados a ele, incluindo
        conversas, agendamentos e arquivos.
      </p>

      <div style={{ maxWidth: 380 }}>
        <CampoTelefone
          valor={numero}
          onChange={(canonico, ok) => {
            setNumero(canonico); setValido(ok); setFeito(''); setErro('')
          }}
          rotulo="WhatsApp do contato"
          obrigatorio={false}
          marcador={false}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, fontSize: 12, color: '#B91C1C' }}>
        <TriangleAlert size={13} style={{ flexShrink: 0 }} /> Esta ação não pode ser desfeita.
      </div>

      {/* ---- Quem é, e o que some com ela ---- */}
      {procurou && previsao && (
        <div style={{
          marginTop: 14, background: '#FEF2F2', border: '1px solid #FECACA',
          borderRadius: 11, padding: '13px 15px',
          display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
        }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: '#16232B' }}>{nome}</div>
            <div style={{ fontSize: 12, color: '#B91C1C', marginTop: 3 }}>
              {resumoDoEstrago(previsao)}
            </div>
          </div>
          {/* No celular o botão desce para baixo da contagem e ocupa a linha,
              em vez de sobrar pequeno na esquerda depois da quebra. */}
          <button
            onClick={() => setConfirmando(true)}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              flex: celular ? '1 1 100%' : undefined,
              padding: celular ? '10px 13px' : '8px 13px', borderRadius: 9, border: 'none',
              background: '#DC2626', color: '#fff',
              fontSize: 12.5, fontWeight: 700, fontFamily: FONTE, cursor: 'pointer',
            }}>
            <Trash2 size={13} /> Excluir tudo
          </button>
        </div>
      )}

      {procurou && !previsao && (
        <div style={{
          marginTop: 14, fontSize: 12.5, color: '#6B818C',
          background: '#F7FAFB', border: '1px solid #DCE6EA',
          borderRadius: 9, padding: '10px 13px',
        }}>
          Nenhum contato com este número. Nada a excluir.
        </div>
      )}

      {feito && (
        <div style={{
          marginTop: 14, display: 'flex', alignItems: 'flex-start', gap: 8,
          background: '#E8F8EF', border: '1px solid #B7E7CB',
          borderRadius: 9, padding: '10px 13px', fontSize: 12.5, color: '#1A7A48',
        }}>
          <Check size={14} style={{ flexShrink: 0, marginTop: 1 }} /> {feito}
        </div>
      )}

      {erro && (
        <div style={{
          marginTop: 14, background: '#FEF2F2', border: '1px solid #FECACA',
          borderRadius: 9, padding: '10px 13px', fontSize: 12.5, color: '#DC2626',
        }}>{erro}</div>
      )}

      {confirmando && previsao && (
        <ConfirmDeleteModal
          itemName={nome}
          title="Excluir este contato?"
          message={
            <>
              Tudo de <strong>{nome}</strong> ({formatarParaExibicao(numero)}) será excluído:{' '}
              <strong>{resumoDoEstrago(previsao)}</strong>, além dos arquivos enviados.
              {previsao.realizadas > 0 && (
                <><br /><br />⚠️ Há <strong>atendimento já realizado</strong> no histórico dela.
                Isso é registro de atendimento, e some junto.</>
              )}
              <br /><br />Não tem lixeira. Isso não pode ser desfeito.
            </>
          }
          confirmLabel="Excluir tudo"
          loadingLabel="Excluindo..."
          loading={apagando}
          error={erro}
          onConfirm={confirmar}
          onClose={() => setConfirmando(false)}
        />
      )}
    </div>
  )
}
