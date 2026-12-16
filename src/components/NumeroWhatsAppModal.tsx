import React, { useState } from 'react'
import { Plus, Pencil, X, Eye, EyeOff, CheckCircle2, ArrowLeft } from 'lucide-react'
import ModalPortal from './ModalPortal'
import {
  PROVEDORES, nomeDoProvedor, fraseDoMotivo, verificarCredenciais,
  adicionarNumero, atualizarNumero, type NumeroWhatsapp, type PedidoDeNumero,
} from '../lib/whatsappNumeros'
import { formatarParaExibicao } from '../lib/telefones'
import { MARCA, MARCA_SUAVE } from '../lib/marca'
import { useCelular } from '../lib/tela'

/**
 * O pop-up de "Adicionar número" — e de editar um que já existe.
 *
 * ── PRIMEIRO A PONTE, DEPOIS OS CAMPOS ─────────────────────────────────────
 *
 * Cada ponte pede coisas diferentes: a uazapi, endereço e token da instância;
 * a Evolution, endereço, chave e o nome da instância. Um formulário com os
 * quatro campos e "preencha só os da sua" é o formulário que volta com a
 * chave da Evolution no campo da uazapi. Então a escolha vem antes, e só os
 * campos dela aparecem.
 *
 * ── O TOKEN SÓ VAI ─────────────────────────────────────────────────────────
 *
 * Na edição, o campo do token nasce VAZIO, e vazio quer dizer "manter o
 * atual": a tela nunca tem o token para mostrar (ver `whatsappNumeros.ts`).
 * O olho no campo serve para conferir o que se acabou de colar, não para ver
 * o que está guardado.
 *
 * ── "VERIFICAR" NÃO É OBRIGATÓRIO ──────────────────────────────────────────
 *
 * O "Adicionar" confere na ponte de qualquer jeito, antes de gravar. O
 * "Verificar" existe para quem quer saber ANTES — e é o único que mostra com
 * qual WhatsApp aquele token está conectado, que é como se descobre que o
 * token colado é o da instância errada.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

const rotulo: React.CSSProperties = {
  fontSize: 12.5, fontWeight: 700, color: '#16232B', display: 'block', marginBottom: 5,
}

const ajuda: React.CSSProperties = {
  fontSize: 11.5, color: '#6B818C', lineHeight: 1.55, marginTop: 6,
}

const campo: React.CSSProperties = {
  width: '100%', padding: '10px 12px', borderRadius: 9, border: '1px solid #DCE6EA',
  fontSize: 13.5, fontFamily: FONTE, color: '#16232B', outline: 'none',
  background: '#fff', boxSizing: 'border-box',
}

const botao: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  borderRadius: 10, fontSize: 13.5, fontWeight: 700, fontFamily: FONTE,
  padding: '10px 18px', cursor: 'pointer',
}

/** O que cada ponte pede, em palavras de quem está com o painel dela aberto. */
const TEXTOS: Record<string, {
  descricao: string
  servidor: string
  token: string
  tokenAjuda: string
}> = {
  evolution: {
    descricao: 'Servidor próprio ou contratado. Pede o endereço, a chave da API e o nome da instância.',
    servidor: 'O endereço onde a sua Evolution roda. Ex.: https://evolution.suaempresa.com',
    token: 'Chave da API',
    tokenAjuda: 'A chave de autenticação da sua Evolution. Vai direto para o servidor, numa tabela que a tela não lê.',
  },
  uazapi: {
    descricao: 'Serviço pronto, com teste grátis. Pede o endereço e o token da instância.',
    servidor: 'No painel da uazapi, em Dados da instância → Server URL.',
    token: 'Token da instância',
    tokenAjuda: 'É o da instância, não o token admin da conta. Vai direto para o servidor, numa tabela que a tela não lê.',
  },
}

interface Props {
  /** Sem número, é cadastro; com número, é edição. */
  numero?: NumeroWhatsapp
  onFechar: () => void
  /** Depois de gravar. Quem abriu recarrega a lista. */
  onSalvo: () => void
}

export default function NumeroWhatsAppModal({ numero, onFechar, onSalvo }: Props) {
  const editando = !!numero
  const celular = useCelular()
  const [provedor, setProvedor] = useState<string | null>(numero?.provedor ?? null)
  const [apelido, setApelido] = useState(numero?.apelido ?? '')
  const [servidor, setServidor] = useState('')
  const [instancia, setInstancia] = useState('')
  const [token, setToken] = useState('')
  const [tokenVisivel, setTokenVisivel] = useState(false)

  const [verificando, setVerificando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [confirmado, setConfirmado] = useState<string | null>(null)

  const evolution = provedor === 'evolution'
  const textos = provedor ? TEXTOS[provedor] : null

  // No cadastro, tudo é obrigatório. Na edição, campo vazio é "manter".
  //
  // A exceção: endereço novo pede token novo. O guardado nunca viaja para um
  // endereço diferente do que já tinha — o servidor recusa com
  // `token_obrigatorio`, e a tela avisa antes, para ninguém descobrir no clique.
  const faltaTokenNoEnderecoNovo = editando && servidor.trim() !== '' && token.trim() === ''
  const completo = editando
    ? apelido.trim() !== '' && !faltaTokenNoEnderecoNovo
    : !!provedor && apelido.trim() !== '' && servidor.trim() !== '' && token.trim() !== ''
      && (!evolution || instancia.trim() !== '')

  /** Mexeu num campo: o "acesso confirmado" de antes já não vale. */
  function mexeu<T>(definir: (v: T) => void) {
    return (v: T) => { definir(v); setConfirmado(null); setErro('') }
  }

  function pedido(): PedidoDeNumero {
    return {
      id: numero?.id,
      provedor: provedor ?? undefined,
      apelido: apelido.trim(),
      servidor: servidor.trim() || undefined,
      instancia: evolution ? instancia.trim() || undefined : undefined,
      token: token.trim() || undefined,
    }
  }

  async function verificar() {
    if (!provedor) return
    setVerificando(true)
    setErro('')
    setConfirmado(null)
    const r = await verificarCredenciais(pedido())
    if (r.ok) {
      const quem = r.estado === 'conectado' && r.numero
        ? `conectado como ${formatarParaExibicao(r.numero)}${r.perfil ? ` (${r.perfil})` : ''}`
        : 'nenhum WhatsApp conectado ainda — você conecta depois, pelo cartão'
      setConfirmado(`Acesso confirmado: ${quem}.`)
    } else {
      setErro(fraseDoMotivo(r.motivo, provedor, r.instancias))
    }
    setVerificando(false)
  }

  async function salvar() {
    if (!provedor || !completo) return
    setSalvando(true)
    setErro('')
    const r = numero
      ? await atualizarNumero({ ...pedido(), id: numero.id })
      : await adicionarNumero(pedido())
    setSalvando(false)
    if (!r.ok) {
      setErro(fraseDoMotivo(r.motivo, provedor, r.instancias))
      return
    }
    onSalvo()
  }

  const foco = (e: React.FocusEvent<HTMLInputElement>) => { e.target.style.borderColor = MARCA }
  const desfoco = (e: React.FocusEvent<HTMLInputElement>) => { e.target.style.borderColor = '#DCE6EA' }

  return (
    <ModalPortal>
      <div
        // No celular quem rola é o fundo, e não a caixa: `90vh` no navegador
        // do celular conta a tela sem as barras dele, e o rodapé com os
        // botões ficava atrás da barra de baixo. Mesmo arranjo do
        // NovoAgendamentoModal.
        style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: 200,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: celular ? 12 : 16,
          overflowY: celular ? 'auto' : undefined,
        }}
        onClick={(e) => { if (e.target === e.currentTarget && !salvando) onFechar() }}
      >
        <div style={{
          background: '#fff', borderRadius: 16, border: '1px solid #DCE6EA',
          width: '100%', maxWidth: 560,
          maxHeight: celular ? undefined : '90vh', overflowY: celular ? undefined : 'auto',
          margin: celular ? 'auto' : undefined,
          padding: celular ? '20px 18px 18px' : '24px 26px 22px', boxShadow: '0 8px 48px rgba(0,0,0,0.12)',
          fontFamily: FONTE, boxSizing: 'border-box',
        }}>

          {/* Cabeçalho */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{
                width: 40, height: 40, borderRadius: 10, background: MARCA_SUAVE,
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                {editando ? <Pencil size={18} style={{ color: MARCA }} /> : <Plus size={20} style={{ color: MARCA }} />}
              </div>
              <div>
                <div style={{ fontSize: 15.5, fontWeight: 700, color: '#16232B' }}>
                  {editando ? 'Editar número' : 'Adicionar número'}
                </div>
                {provedor && (
                  <div style={{ fontSize: 12, color: '#6B818C' }}>{nomeDoProvedor(provedor)}</div>
                )}
              </div>
            </div>
            <button onClick={onFechar} disabled={salvando}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B818C', display: 'flex', padding: celular ? 9 : 4, margin: celular ? -5 : undefined }}>
              <X size={18} />
            </button>
          </div>

          {/* ---------------- Passo 1: qual ponte ---------------- */}
          {!provedor && (
            <div>
              <div style={{ ...rotulo, marginBottom: 10 }}>Qual API este número usa?</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                {PROVEDORES.map((p) => (
                  <button
                    key={p}
                    onClick={() => setProvedor(p)}
                    style={{
                      textAlign: 'left', background: '#fff', border: '1px solid #DCE6EA',
                      borderRadius: 12, padding: '14px 16px', cursor: 'pointer', fontFamily: FONTE,
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = MARCA }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#DCE6EA' }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#16232B' }}>{nomeDoProvedor(p)}</div>
                    <div style={{ fontSize: 12, color: '#6B818C', lineHeight: 1.5, marginTop: 4 }}>
                      {TEXTOS[p].descricao}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ---------------- Passo 2: os dados dela ---------------- */}
          {provedor && textos && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

              {!editando && (
                <button
                  onClick={() => { setProvedor(null); setConfirmado(null); setErro('') }}
                  style={{
                    alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 5,
                    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                    fontSize: 12, fontWeight: 600, color: '#6B818C', fontFamily: FONTE,
                  }}>
                  <ArrowLeft size={13} /> Trocar de API
                </button>
              )}

              <div>
                <label style={rotulo}>Nome do número *</label>
                <input
                  value={apelido}
                  onChange={(e) => mexeu(setApelido)(e.target.value)}
                  placeholder="Ex.: Recepção, Comercial, Marcela"
                  maxLength={40}
                  style={campo} onFocus={foco} onBlur={desfoco}
                />
                <div style={ajuda}>Como a equipe chama este número. Aparece no cartão e em Conversas.</div>
              </div>

              <div>
                <label style={rotulo}>Endereço do servidor{editando ? '' : ' *'}</label>
                <input
                  value={servidor}
                  onChange={(e) => mexeu(setServidor)(e.target.value)}
                  placeholder={editando && numero?.servidor
                    ? `Deixe vazio para manter ${numero.servidor}`
                    : 'https://...'}
                  autoComplete="off" spellCheck={false}
                  style={campo} onFocus={foco} onBlur={desfoco}
                />
                <div style={ajuda}>{textos.servidor}</div>
              </div>

              {evolution && (
                <div>
                  <label style={rotulo}>Nome da instância{editando ? '' : ' *'}</label>
                  <input
                    value={instancia}
                    onChange={(e) => mexeu(setInstancia)(e.target.value)}
                    placeholder={editando && numero?.instancia
                      ? `Deixe vazio para manter ${numero.instancia}`
                      : 'O nome que você deu ao criar a instância'}
                    autoComplete="off" spellCheck={false}
                    style={campo} onFocus={foco} onBlur={desfoco}
                  />
                </div>
              )}

              <div>
                <label style={rotulo}>{textos.token}{editando ? '' : ' *'}</label>
                {/* No celular o campo leva a linha e o "Verificar" desce, largo:
                    os dois juntos passavam dos 310px e quebravam de qualquer
                    jeito, com o botão pequeno sobrando no canto. */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', flex: celular ? '1 1 100%' : 1, minWidth: 200 }}>
                    <input
                      type={tokenVisivel ? 'text' : 'password'}
                      value={token}
                      onChange={(e) => mexeu(setToken)(e.target.value)}
                      placeholder={editando && numero?.chaveFinal
                        ? `Deixe vazio para manter o que termina em ${numero.chaveFinal}`
                        : `O ${textos.token.toLowerCase()}, do painel da ${nomeDoProvedor(provedor)}`}
                      autoComplete="new-password" spellCheck={false}
                      style={{ ...campo, paddingRight: 40 }} onFocus={foco} onBlur={desfoco}
                    />
                    <button
                      type="button"
                      onClick={() => setTokenVisivel((v) => !v)}
                      title={tokenVisivel ? 'Esconder' : 'Mostrar o que foi digitado'}
                      style={{
                        position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                        background: 'none', border: 'none', cursor: 'pointer', color: '#6B818C',
                        display: 'flex', padding: 4,
                      }}>
                      {tokenVisivel ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <button
                    onClick={() => { void verificar() }}
                    disabled={verificando || salvando || faltaTokenNoEnderecoNovo}
                    style={{
                      ...botao, border: '1px solid #DCE6EA', background: '#fff', color: '#16232B',
                      cursor: verificando ? 'wait' : 'pointer', flex: celular ? 1 : undefined,
                    }}>
                    {verificando ? 'Verificando...' : 'Verificar'}
                  </button>
                </div>
                {faltaTokenNoEnderecoNovo ? (
                  <div style={{ ...ajuda, color: '#B45309', fontWeight: 600 }}>
                    {fraseDoMotivo('token_obrigatorio', provedor)}
                  </div>
                ) : (
                  <div style={ajuda}>{textos.tokenAjuda}</div>
                )}
              </div>

              {confirmado && (
                <div style={{
                  display: 'flex', alignItems: 'flex-start', gap: 8,
                  background: '#E8F8EF', border: '1px solid #B7E7CB', borderRadius: 10,
                  padding: '10px 12px', fontSize: 12.5, color: '#1A7A48', lineHeight: 1.5,
                }}>
                  <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  {confirmado}
                </div>
              )}

              {erro && (
                <div style={{
                  background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10,
                  padding: '10px 12px', fontSize: 12.5, color: '#DC2626', lineHeight: 1.5,
                }}>{erro}</div>
              )}

              {!editando && (
                <div style={{ ...ajuda, marginTop: -6 }}>
                  Ao adicionar, o sistema confere o acesso e já pede à {nomeDoProvedor(provedor)} para
                  avisar aqui a cada mensagem. Depois, é só conectar o celular pelo cartão do número.
                </div>
              )}

              {/* Rodapé — no celular, um botão por linha e o principal em cima:
                  "Conferindo e adicionando..." não cabe ao lado do Cancelar. */}
              <div style={{ display: 'flex', flexDirection: celular ? 'column-reverse' : 'row', justifyContent: 'flex-end', gap: 10, flexWrap: celular ? 'nowrap' : 'wrap', marginTop: 4 }}>
                <button
                  onClick={onFechar}
                  disabled={salvando}
                  style={{ ...botao, border: '1px solid #DCE6EA', background: '#fff', color: '#16232B' }}>
                  Cancelar
                </button>
                <button
                  onClick={() => { void salvar() }}
                  disabled={!completo || salvando}
                  style={{
                    ...botao, border: 'none',
                    background: completo ? MARCA : '#DCE6EA',
                    color: completo ? '#fff' : '#6B818C',
                    cursor: !completo ? 'not-allowed' : salvando ? 'wait' : 'pointer',
                  }}>
                  {salvando
                    ? (editando ? 'Salvando...' : 'Conferindo e adicionando...')
                    : (editando ? 'Salvar' : 'Adicionar')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  )
}
