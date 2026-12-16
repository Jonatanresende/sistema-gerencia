import React, { useEffect, useRef, useState } from 'react'
import {
  Smartphone, LogOut, ServerCrash, Check, Unplug, Plug, Pencil, Trash2, Bot,
} from 'lucide-react'
import CampoTelefone from './CampoTelefone'
import ConfirmDeleteModal from './ConfirmDeleteModal'
import {
  conectar, desconectar, apontarWebhook, atualizarNumero, removerNumero,
  nomeDoProvedor, fraseDoMotivo, type NumeroWhatsapp,
} from '../lib/whatsappNumeros'
import { formatarParaExibicao } from '../lib/telefones'
import { useAgente } from '../lib/agente'
import { MARCA, MARCA_SUAVE } from '../lib/marca'
import { useCelular } from '../lib/tela'

/**
 * O cartão de UM número, na página WhatsApp.
 *
 * Era a seção "Conexão do WhatsApp" da Atendente de IA, quando a empresa
 * tinha um número só (até a migração `0031`). O que ela sabia fazer continua
 * aqui, por número: dizer o estado, religar, desconectar e apontar o webhook.
 * O que é novo: o nome do número, a atendente ligada ou não nele, editar e
 * remover.
 *
 * **O nome do fornecedor é dado, não é título.** O cartão se chama pelo
 * apelido ("Recepção"), que é como a equipe pensa no número. Mas a ponte
 * aparece no rodapé, e precisa aparecer: quando cai, é ela que diz em qual
 * painel ir olhar.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"
const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"

/** Cada estado com sua cor, sua frase e — o que mais importa — sua saída. */
const VISUAL: Record<string, { cor: string; fundo: string; borda: string; rotulo: string }> = {
  verificando: { cor: '#6B818C', fundo: '#F2F6F7', borda: '#DCE6EA', rotulo: 'Verificando...' },
  conectado: { cor: '#1A7A48', fundo: '#E8F8EF', borda: '#B7E7CB', rotulo: 'Conectado' },
  conectando: { cor: '#D97706', fundo: '#FFFBEB', borda: '#FDE68A', rotulo: 'Conectando...' },
  desconectado: { cor: '#DC2626', fundo: '#FEF2F2', borda: '#FECACA', rotulo: 'Desconectado' },
  indisponivel: { cor: '#DC2626', fundo: '#FEF2F2', borda: '#FECACA', rotulo: 'Servidor fora do ar' },
  nao_configurado: { cor: '#D97706', fundo: '#FFFBEB', borda: '#FDE68A', rotulo: 'Sem dados de acesso' },
}

const botaoBase: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, borderRadius: 9,
  fontSize: 12.5, fontWeight: 700, fontFamily: FONTE, padding: '8px 13px',
}

const botaoClaro: React.CSSProperties = {
  ...botaoBase, border: '1px solid #DCE6EA', background: '#fff',
  color: '#16232B', cursor: 'pointer',
}

interface Props {
  numero: NumeroWhatsapp
  /** O `WEBHOOK_SEGREDO` existe nas secrets? Sem ele, apontar não adianta. */
  segredo: boolean
  /** Resolve quando a consulta terminou — inclusive se pegou carona numa em voo. */
  recarregar: () => Promise<void>
  onEditar: (numero: NumeroWhatsapp) => void
}

export default function CartaoNumeroWhatsApp({ numero: n, segredo, recarregar, onEditar }: Props) {
  const { nome: nomeAgente } = useAgente()
  const celular = useCelular()
  const [telefone, setTelefone] = useState('')
  const [valido, setValido] = useState(false)
  const [pareando, setPareando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [codigo, setCodigo] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [confirmandoDesconexao, setConfirmandoDesconexao] = useState(false)
  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false)
  const [erro, setErro] = useState('')
  const [apontando, setApontando] = useState(false)
  const [confirmandoTroca, setConfirmandoTroca] = useState(false)
  const [trocandoAtendente, setTrocandoAtendente] = useState(false)

  // O "deu certo" de sempre da base: estado curto, limpo por setTimeout.
  const [apontou, setApontou] = useState(false)
  const relogioApontou = useRef<number | null>(null)
  useEffect(() => () => {
    if (relogioApontou.current) clearTimeout(relogioApontou.current)
  }, [])

  const v = VISUAL[n.estado] ?? VISUAL.verificando
  const foraDoAr = n.estado === 'indisponivel'
  const ponte = nomeDoProvedor(n.provedor)

  async function gerarPareamento() {
    setOcupado(true)
    setErro('')
    setCodigo(null)
    setQr(null)
    try {
      const r = await conectar(n.id, valido ? telefone : undefined)
      setCodigo(r.codigo)
      setQr(r.qr)
      if (!r.codigo && !r.qr) setErro('A ponte respondeu, mas não devolveu código nem QR.')
    } catch {
      setErro('Não consegui abrir o pareamento. O servidor pode estar fora do ar.')
    }
    setOcupado(false)
    void recarregar()
  }

  async function confirmarDesconexao() {
    setOcupado(true)
    setErro('')
    try {
      await desconectar(n.id)
      setPareando(false)
      setCodigo(null)
      setQr(null)
    } catch {
      setErro('Não consegui desconectar.')
    }
    setConfirmandoDesconexao(false)
    setOcupado(false)
    void recarregar()
  }

  async function confirmarRemocao() {
    setOcupado(true)
    setErro('')
    try {
      await removerNumero(n.id)
      setConfirmandoRemocao(false)
      await recarregar()
    } catch (e) {
      setErro(fraseDoMotivo(e instanceof Error ? e.message : '', n.provedor))
      setConfirmandoRemocao(false)
    }
    setOcupado(false)
  }

  /**
   * A atendente neste número: grava na hora, sem "Salvar".
   *
   * É a mesma lógica do liga/desliga da Atendente de IA — botão de pânico de
   * um número só. Quem desliga a IA no número da equipe quer que valha na
   * mensagem seguinte, não depois de achar um botão.
   */
  async function alternarAtendente() {
    setTrocandoAtendente(true)
    setErro('')
    const r = await atualizarNumero({ id: n.id, atendente_ativa: !n.atendenteAtiva })
    if (!r.ok) setErro(fraseDoMotivo(r.motivo, n.provedor))
    await recarregar()
    setTrocandoAtendente(false)
  }

  /**
   * O botão "Apontar para cá".
   *
   * Com `outro`, o primeiro clique só pergunta: o endereço de lá pode ser de
   * outro sistema que ainda vive dessas mensagens — uma automação, um chatbot
   * antigo —, e apontar para cá tira o aviso dele. Com `ausente` não há o que
   * perder, e o clique já resolve.
   */
  async function apontarParaCa() {
    if (n.webhook === 'outro' && !confirmandoTroca) {
      setConfirmandoTroca(true)
      return
    }
    setApontando(true)
    setErro('')
    try {
      await apontarWebhook(n.id)
      setApontou(true)
      if (relogioApontou.current) clearTimeout(relogioApontou.current)
      relogioApontou.current = window.setTimeout(() => { setApontou(false) }, 4000)
    } catch (e) {
      setErro(fraseDoMotivo(e instanceof Error ? e.message : '', n.provedor))
    }
    setConfirmandoTroca(false)
    // O aviso some pela leitura nova, e não por um "deu certo" local: é o
    // mesmo veredito que o cartão confere a cada minuto.
    await recarregar()
    setApontando(false)
  }

  /** A frase embaixo do estado. Cada uma aponta para uma saída diferente. */
  function explicacao(): string | null {
    if (n.estado === 'conectado') return null
    if (foraDoAr) {
      return `O servidor da ${ponte} não respondeu. Botão daqui não resolve — quem precisa subir é ele.`
    }
    if (n.estado === 'desconectado') {
      return 'A ponte está de pé, mas a sessão do WhatsApp caiu. Dá para religar aqui mesmo.'
    }
    if (n.estado === 'nao_configurado') {
      // Não é o servidor que caiu: é dado que falta. Mandar procurar defeito
      // numa máquina quando o que faltou foi preencher um campo é o tipo de
      // conselho errado que custa uma tarde.
      return 'Faltam dados de acesso neste número. Nada entra nem sai enquanto isso — edite e preencha.'
    }
    if (n.estado === 'conectando') return 'Pareando agora. Termine no celular.'
    return null
  }

  const frase = explicacao()

  // O selo do estado. No computador fica na ponta direita da linha do nome;
  // no celular desce para baixo do número (ver lá embaixo).
  const selo = (
    <span style={{
      display: celular ? 'inline-flex' : 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
      fontSize: 12, fontWeight: 700, color: v.cor, background: v.fundo,
      border: `1px solid ${v.borda}`, borderRadius: 99, padding: '5px 12px',
      marginTop: celular ? 8 : undefined,
    }}>
      {foraDoAr && <ServerCrash size={13} />}
      {v.rotulo}
    </span>
  )

  return (
    <div style={{
      background: '#fff', border: '1px solid #DCE6EA', borderRadius: 14,
      padding: celular ? '16px 14px' : '20px 22px', fontFamily: FONTE,
    }}>

      {/* ---------------- Quem é ---------------- */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        {n.foto ? (
          <img src={n.foto} alt="" style={{
            width: 48, height: 48, borderRadius: '50%', objectFit: 'cover', flexShrink: 0,
          }} />
        ) : (
          <div style={{
            width: 48, height: 48, borderRadius: '50%', background: MARCA_SUAVE, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Smartphone size={20} style={{ color: MARCA }} />
          </div>
        )}

        {/* No celular o bloco do nome não exige 180px: exigindo, o selo não
            cabia ao lado e caía sozinho para baixo da foto, solto. */}
        <div style={{ flex: 1, minWidth: celular ? 0 : 180 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 15.5, fontWeight: 700, color: '#16232B' }}>{n.apelido}</span>
            <button
              onClick={() => onEditar(n)}
              title="Editar nome e dados de acesso"
              style={{ background: 'none', border: 'none', padding: celular ? 8 : 2, margin: celular ? -6 : undefined, cursor: 'pointer', color: '#6B818C', display: 'flex' }}>
              <Pencil size={14} />
            </button>
          </div>
          {/* O número vem INTEIRO, ao contrário do token no rodapé — e a
              diferença é o que cada um faz na mão errada. O token manda
              mensagem por aquele WhatsApp; o número é o que a empresa
              distribui em cartão e no Instagram. */}
          <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 2 }}>
            {n.numero ? formatarParaExibicao(n.numero) : 'Nenhum número conectado ainda'}
            {n.perfil ? ` · ${n.perfil}` : ''}
          </div>
          {celular && selo}
        </div>

        {!celular && selo}
      </div>

      {frase && (
        <div style={{
          marginTop: 14, background: v.fundo, border: `1px solid ${v.borda}`,
          borderRadius: 11, padding: '10px 14px', fontSize: 12.5, color: v.cor, lineHeight: 1.55,
        }}>
          {frase}
        </div>
      )}

      {/* ---------------- O webhook: a terceira condição ----------------

          Só aparece quando há problema. `desconhecido` não mostra nada: não
          deu para perguntar, e acusar o que não se sabe é o erro que estamos
          evitando, ao contrário.

          E nunca dizemos PARA ONDE ele aponta, só SE aponta: a URL carrega o
          `WEBHOOK_SEGREDO` dentro dela.                                      */}
      {(n.webhook === 'ausente' || n.webhook === 'outro') && (
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 14, flexWrap: 'wrap',
          background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 11,
          padding: '12px 14px',
        }}>
          <Unplug size={17} color="#D97706" style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#B45309' }}>
              {n.estado === 'conectado'
                ? 'Conectado, mas nada chega aqui'
                : `A ${ponte} não avisa este sistema`}
            </div>
            <div style={{ fontSize: 12, color: '#B45309', lineHeight: 1.6, marginTop: 3 }}>
              {n.webhook === 'outro'
                ? <>Este número está avisando <strong>outro endereço</strong>, e não este sistema.</>
                : <>Este número <strong>não está configurado para avisar</strong> este sistema quando chega mensagem.</>}
              {' '}Mensagem que o cliente mandar fica no WhatsApp e não aparece em
              Conversas — a {nomeAgente} nem fica sabendo.
            </div>

            {!segredo && (
              <div style={{ fontSize: 12, color: '#B45309', lineHeight: 1.6, marginTop: 6 }}>
                {fraseDoMotivo('sem_segredo', n.provedor)}
              </div>
            )}

            {confirmandoTroca ? (
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 12, color: '#B45309', lineHeight: 1.6 }}>
                  <strong>Apontar para cá tira o aviso de lá.</strong> Se outro sistema recebia
                  estas mensagens — uma automação, um chatbot antigo —, ele para de receber.
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <button
                    onClick={() => { void apontarParaCa() }}
                    disabled={apontando}
                    style={{
                      ...botaoBase, border: 'none', background: MARCA, color: '#fff',
                      cursor: apontando ? 'wait' : 'pointer',
                    }}>
                    <Plug size={13} /> {apontando ? 'Apontando...' : 'Apontar mesmo assim'}
                  </button>
                  <button
                    onClick={() => setConfirmandoTroca(false)}
                    disabled={apontando}
                    style={{ ...botaoClaro, color: '#6B818C', fontWeight: 600 }}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => { void apontarParaCa() }}
                disabled={apontando || !segredo}
                style={{
                  ...botaoBase, marginTop: 10, border: 'none', background: MARCA,
                  color: '#fff', cursor: apontando ? 'wait' : segredo ? 'pointer' : 'not-allowed',
                  opacity: segredo ? 1 : 0.5,
                }}>
                <Plug size={13} /> {apontando ? 'Apontando...' : 'Apontar para cá'}
              </button>
            )}
          </div>
        </div>
      )}

      {apontou && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6, marginTop: 10,
          fontSize: 12, fontWeight: 600, color: '#1A7A48',
        }}>
          <Check size={13} color="#1A7A48" />
          Pronto: este número passa a avisar o sistema a cada mensagem.
        </div>
      )}

      {/* ---------------- Ações ---------------- */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 16,
      }}>
        {n.estado === 'conectado' && (
          <button
            onClick={() => setConfirmandoDesconexao(true)}
            disabled={ocupado}
            style={{ ...botaoClaro, cursor: ocupado ? 'wait' : 'pointer' }}>
            <LogOut size={13} /> Desconectar
          </button>
        )}

        {(n.estado === 'desconectado' || n.estado === 'conectando') && !pareando && (
          <button
            onClick={() => setPareando(true)}
            style={{ ...botaoBase, border: 'none', background: MARCA, color: '#fff', cursor: 'pointer' }}>
            <Smartphone size={13} /> Conectar
          </button>
        )}

        {/* A atendente neste número. Caixa, e não interruptor grande: é ajuste
            de um número, e o interruptor que cala a atendente para a empresa
            inteira continua sendo o da página Atendente de IA. */}
        {/* No celular a caixa vai para a primeira linha, sozinha, e os botões
            ficam juntos embaixo — no meio deles, a frase longa quebrava a
            fileira em três pedaços. O respiro em cima e embaixo é alvo de toque. */}
        <label style={{
          display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: '#16232B',
          cursor: trocandoAtendente ? 'wait' : 'pointer',
          ...(celular ? { order: -1, flex: '1 1 100%', padding: '6px 0' } : {}),
        }}>
          <input
            type="checkbox"
            checked={n.atendenteAtiva}
            disabled={trocandoAtendente}
            onChange={() => { void alternarAtendente() }}
            style={{ width: 15, height: 15, accentColor: MARCA, cursor: 'inherit' }}
          />
          <Bot size={14} style={{ color: n.atendenteAtiva ? MARCA : '#6B818C' }} />
          A {nomeAgente} responde neste número
        </label>

        <button
          onClick={() => setConfirmandoRemocao(true)}
          disabled={ocupado}
          style={{
            ...botaoBase, marginLeft: 'auto', border: '1px solid #FECACA',
            background: '#fff', color: '#DC2626', cursor: ocupado ? 'wait' : 'pointer',
          }}>
          <Trash2 size={13} /> Remover
        </button>
      </div>

      {!n.atendenteAtiva && (
        <div style={{ fontSize: 11.5, color: '#6B818C', lineHeight: 1.55, marginTop: 8 }}>
          As mensagens deste número entram em Conversas, mas só a equipe responde. A {nomeAgente}
          {' '}também não faz follow-up por ele.
        </div>
      )}

      {/* ---------------- Pareamento ---------------- */}
      {pareando && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid #EDF2F4' }}>
          <p style={{ fontSize: 12.5, color: '#16232B', lineHeight: 1.6, margin: '0 0 12px' }}>
            Informe o número do WhatsApp para receber um <strong>código de 8
            dígitos</strong>, que você digita no celular. Sem o número, sai um QR para escanear.
          </p>

          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            {/* No celular, campo e botão em linhas próprias, os dois largos. */}
            <div style={{ flex: celular ? '1 1 100%' : 1, minWidth: celular ? 0 : 220 }}>
              <CampoTelefone
                valor={telefone}
                onChange={(canonico, ok) => { setTelefone(canonico); setValido(ok) }}
                rotulo="Número do WhatsApp"
                obrigatorio={false}
              />
            </div>
            <button
              onClick={gerarPareamento}
              disabled={ocupado}
              style={{
                ...botaoBase, padding: celular ? '11px 14px' : '9px 14px', border: 'none',
                flex: celular ? 1 : undefined, justifyContent: celular ? 'center' : undefined,
                background: MARCA, color: '#fff',
                cursor: ocupado ? 'wait' : 'pointer',
              }}>
              {ocupado ? 'Gerando...' : 'Gerar'}
            </button>
          </div>

          {codigo && (
            <div style={{
              marginTop: 14, background: MARCA_SUAVE, border: '1px solid #C5DDE6',
              borderRadius: 11, padding: '14px 16px', textAlign: 'center',
            }}>
              <div style={{ fontSize: 11.5, color: '#6B818C', marginBottom: 6 }}>
                No celular: WhatsApp → Aparelhos conectados → Conectar com número
              </div>
              <div style={{ fontFamily: MONO, fontSize: 26, fontWeight: 700, color: '#16232B', letterSpacing: 3 }}>
                {codigo}
              </div>
            </div>
          )}

          {!codigo && qr && (
            <div style={{ marginTop: 14, textAlign: 'center' }}>
              <img
                src={qr.startsWith('data:') ? qr : `data:image/png;base64,${qr}`}
                alt="QR code para conectar o WhatsApp"
                // No celular o QR cresce até a largura do cartão (teto de
                // 260px) e fica sempre quadrado: `height` fixo com `maxWidth`
                // achataria a imagem numa tela mais estreita que ela — e QR
                // achatado não lê.
                style={celular
                  ? { width: '100%', maxWidth: 260, height: 'auto', aspectRatio: '1', borderRadius: 11, border: '1px solid #DCE6EA' }
                  : { width: 220, height: 220, maxWidth: '100%', borderRadius: 11, border: '1px solid #DCE6EA' }}
              />
            </div>
          )}

          <button
            onClick={() => { setPareando(false); setCodigo(null); setQr(null); setErro('') }}
            style={{
              ...botaoClaro, marginTop: 12, padding: celular ? '10px 14px' : '7px 12px',
              color: '#6B818C', fontWeight: 600, fontSize: 12,
            }}>
            Fechar
          </button>
        </div>
      )}

      {erro && (
        <div style={{
          marginTop: 12, background: '#FEF2F2', border: '1px solid #FECACA',
          borderRadius: 9, padding: '9px 12px', fontSize: 12.5, color: '#DC2626',
        }}>{erro}</div>
      )}

      {/* ---------------- Como está configurado ----------------
          Referência para quando dá problema, não coisa de olhar todo dia — por
          isso cinza e miúdo, no pé. Cada pedaço responde uma pergunta: em qual
          painel entrar, qual instância é esta, e se o token é o que se pensa. */}
      <div style={{
        fontSize: 11.5, color: '#9AABB3', marginTop: 14, paddingTop: 12,
        borderTop: '1px solid #EDF2F4', display: 'flex', flexWrap: 'wrap', gap: '4px 12px',
      }}>
        <span>{ponte}</span>
        {n.servidor && <span style={{ fontFamily: MONO, wordBreak: 'break-all' }}>{n.servidor}</span>}
        {n.instancia && <span>instância <span style={{ fontFamily: MONO }}>{n.instancia}</span></span>}
        {n.chaveFinal && (
          <span title="Os quatro últimos caracteres. Serve para conferir qual token está cadastrado.">
            token <span style={{ fontFamily: MONO }}>····{n.chaveFinal}</span>
          </span>
        )}
        {n.padrao && (
          <span title="O mais antigo. Responde as conversas que ficaram sem número.">número padrão</span>
        )}
      </div>

      {confirmandoDesconexao && (
        <ConfirmDeleteModal
          itemName={n.apelido}
          title="Desconectar este WhatsApp?"
          message={
            <>Este número para de receber e de responder <strong>na hora</strong>, e a equipe
            deixa de ver mensagens novas dele. Para voltar, é preciso parear o celular de novo.</>
          }
          confirmLabel="Desconectar"
          loadingLabel="Desconectando..."
          loading={ocupado}
          onConfirm={confirmarDesconexao}
          onClose={() => setConfirmandoDesconexao(false)}
        />
      )}

      {confirmandoRemocao && (
        <ConfirmDeleteModal
          itemName={n.apelido}
          title="Remover este número do sistema?"
          message={
            <>As conversas dele ficam, e passam a ser respondidas por outro número da empresa. O
            WhatsApp <strong>não é desconectado</strong> no celular — mas o que chegar por ele
            deixa de aparecer aqui.</>
          }
          confirmLabel="Remover"
          loadingLabel="Removendo..."
          loading={ocupado}
          onConfirm={confirmarRemocao}
          onClose={() => setConfirmandoRemocao(false)}
        />
      )}
    </div>
  )
}
