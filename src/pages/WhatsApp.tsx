import { useState } from 'react'
import { RefreshCw, Plus, Check } from 'lucide-react'
import CartaoNumeroWhatsApp from '../components/CartaoNumeroWhatsApp'
import NumeroWhatsAppModal from '../components/NumeroWhatsAppModal'
import { useNumeros, cadenciaEmPalavras, type NumeroWhatsapp } from '../lib/whatsappNumeros'
import { useAgente } from '../lib/agente'
import { MARCA } from '../lib/marca'
import { useTela } from '../lib/tela'

/**
 * A página WhatsApp: os números da empresa, conectados pela tela.
 *
 * ── POR QUE UMA PÁGINA, E NÃO MAIS UMA SEÇÃO DA ATENDENTE DE IA ────────────
 *
 * Com um número só, a conexão era "por onde a atendente fala", e morava na
 * página dela. Com vários (migração `0031`), o número deixou de ser da
 * atendente: tem número em que ela nem responde, o da equipe. É da empresa.
 *
 * Mora no menu do nome, logo depois da Atendente de IA, e não na barra
 * lateral: conectar número é ajuste do sistema, feito de vez em quando, e não
 * o dia a dia da recepção. Quem precisa chegar aqui com pressa — porque um
 * número caiu — chega pela faixa vermelha do topo, que tem o link.
 *
 * ── O QUE A PÁGINA NÃO FAZ ─────────────────────────────────────────────────
 *
 * Criar instância na ponte. Este sistema conversa com a instância que existe:
 * criar exigiria o token admin da conta, que é a chave de todos os números
 * daquela conta — risco grande demais para morar numa tela que qualquer login
 * abre. A instância se cria no painel da ponte; aqui se cola o acesso a ela.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

export default function WhatsApp() {
  const { nome: nomeAgente } = useAgente()
  const tela = useTela()
  const celular = tela === 'celular'
  const {
    numeros, segredo, falhou, recarregar, verificando, verificadoEm, intervaloMs,
  } = useNumeros()

  // `undefined` = fechado; `null` = cadastro; um número = edição.
  const [modal, setModal] = useState<NumeroWhatsapp | null | undefined>(undefined)

  const cadencia = cadenciaEmPalavras(intervaloMs)

  /** A linha do rodapé: quando foi a última vez, e de quanto em quanto tempo. */
  function fraseDaVerificacao(): string {
    if (verificando && !verificadoEm) return 'Verificando...'
    if (!verificadoEm) return `A tela pergunta ${cadencia}.`
    const hora = verificadoEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    return `Verificado às ${hora}. A tela pergunta de novo ${cadencia}.`
  }

  return (
    <div style={{ fontFamily: FONTE }}>

      {/* O ícone gira enquanto a consulta acontece. Bloco local, como as media
          queries do resto da base: o `index.css` guarda o que é da aplicação
          inteira, e girar um botão não é. */}
      <style>{`
        @keyframes girarIcone { to { transform: rotate(360deg) } }
        .girando { animation: girarIcone 0.9s linear infinite }
        @media (prefers-reduced-motion: reduce) { .girando { animation: none } }
      `}</style>

      <div style={{ marginBottom: 22 }}>
        <p style={{ fontSize: 13, color: '#6B818C', margin: 0, lineHeight: 1.6, maxWidth: 620 }}>
          Os números da empresa. A conversa fica no número em que começou, e a resposta sai
          sempre por ele — da {nomeAgente} ou da equipe.
        </p>

        {/* No celular os dois botões dividem a linha, cada um com metade —
            lado a lado no canto esquerdo, sobrava um vão à direita e o
            "Adicionar número" parecia um botão qualquer. */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          <button
            onClick={() => { void recarregar() }}
            disabled={verificando}
            style={{
              display: 'flex', alignItems: 'center', gap: 7, padding: '10px 16px',
              flex: celular ? 1 : undefined, justifyContent: celular ? 'center' : undefined,
              borderRadius: 10, border: '1px solid #DCE6EA', background: '#fff',
              fontSize: 13.5, fontWeight: 700, color: '#16232B', fontFamily: FONTE,
              cursor: verificando ? 'wait' : 'pointer',
            }}>
            <RefreshCw size={15} className={verificando ? 'girando' : undefined} />
            {verificando ? 'Verificando...' : 'Verificar'}
          </button>
          <button
            onClick={() => setModal(null)}
            style={{
              display: 'flex', alignItems: 'center', gap: 7, padding: '10px 16px',
              flex: celular ? 1 : undefined, justifyContent: celular ? 'center' : undefined,
              borderRadius: 10, border: 'none', background: MARCA,
              fontSize: 13.5, fontWeight: 700, color: '#fff', fontFamily: FONTE, cursor: 'pointer',
            }}>
            <Plus size={16} /> Adicionar número
          </button>
        </div>
      </div>

      {falhou && (
        <div style={{
          marginBottom: 16, background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 11,
          padding: '11px 14px', fontSize: 12.5, color: '#DC2626', lineHeight: 1.55,
        }}>
          Não consegui consultar os números agora. {numeros ? 'O que aparece abaixo é da última consulta que deu certo.' : ''}
        </div>
      )}

      <div className="fade-in-2" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {numeros === null && !falhou && (
          <div style={{ fontSize: 13, color: '#6B818C', padding: '20px 0' }}>Carregando os números...</div>
        )}

        {numeros?.length === 0 && (
          <div style={{
            background: '#fff', border: '1px dashed #C9D6DC', borderRadius: 14,
            padding: celular ? '24px 16px' : '28px 24px', textAlign: 'center',
          }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#16232B' }}>Nenhum número ainda</div>
            <p style={{ fontSize: 12.5, color: '#6B818C', lineHeight: 1.6, margin: '6px auto 16px', maxWidth: 440 }}>
              Sem um número conectado, nada chega na {nomeAgente} — nem para ela responder, nem para a
              equipe ver. Tenha em mãos o endereço e o token da instância, do painel da Evolution ou da uazapi.
            </p>
            <button
              onClick={() => setModal(null)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 16px',
                borderRadius: 10, border: 'none', background: MARCA,
                fontSize: 13.5, fontWeight: 700, color: '#fff', fontFamily: FONTE, cursor: 'pointer',
              }}>
              <Plus size={16} /> Adicionar número
            </button>
          </div>
        )}

        {numeros?.map((n) => (
          <CartaoNumeroWhatsApp
            key={n.id}
            numero={n}
            segredo={segredo}
            recarregar={recarregar}
            onEditar={(numero) => setModal(numero)}
          />
        ))}
      </div>

      {/* A última verificação. É ela que prova que a pergunta foi feita de novo:
          entre um clique e outro o estado quase nunca muda. */}
      {!!numeros?.length && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6,
          fontSize: 11.5, color: '#9AABB3', marginTop: 12,
          // Quebrando em duas linhas no celular, o texto fica encostado à
          // direita, junto do ícone, como no computador.
          textAlign: celular ? 'right' : undefined,
        }}>
          <Check size={12} />
          {fraseDaVerificacao()}
        </div>
      )}

      {modal !== undefined && (
        <NumeroWhatsAppModal
          numero={modal ?? undefined}
          onFechar={() => setModal(undefined)}
          onSalvo={() => { setModal(undefined); void recarregar() }}
        />
      )}
    </div>
  )
}
