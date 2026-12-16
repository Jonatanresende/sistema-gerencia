import { useCallback, useEffect, useState } from 'react'
import {
  Plus, X, Copy, Check, KeyRound, ShieldCheck, UserRound, Ban, RotateCcw, AlertTriangle,
} from 'lucide-react'
import ModalPortal from '../components/ModalPortal'
import ConfirmDeleteModal from '../components/ConfirmDeleteModal'
import {
  listarUsuarios, criarUsuario, mudarFuncao, definirAtivo, gerarNovaSenha,
  type UsuarioDoSistema,
} from '../lib/usuarios'
import { nomeDaFuncao, type Funcao } from '../lib/permissoes'
import { MARCA, MARCA_SUAVE, MARCA_CLARO } from '../lib/marca'
import { useTela, useCelular } from '../lib/tela'

/**
 * A página Usuários: quem entra no sistema, e com qual função (migração 0038).
 *
 * Só administrador — a rota é guardada (`RotaDeAdministrador`), e cada pedido
 * desta página passa pelo `exigirAdmin()` da Edge Function.
 *
 * ── SEM E-MAIL ─────────────────────────────────────────────────────────────
 *
 * O administrador digita o e-mail, o servidor cria o login já confirmado e
 * gera uma senha forte. A página mostra a senha UMA vez, para copiar e
 * entregar à pessoa. Ela não fica guardada em lugar nenhum: fechou o aviso,
 * acabou. Esqueceu? "Gerar nova senha", e o mesmo aviso.
 *
 * ── DESATIVAR, E NÃO APAGAR ────────────────────────────────────────────────
 *
 * Quem saiu da empresa é desativado: não entra mais, perde o acesso na hora,
 * e o histórico continua com o nome dele (as mensagens que mandou). Dá para
 * reativar. Ninguém se desativa nem muda a própria função — com um
 * administrador só, isso trancaria a empresa fora das telas de sistema.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', borderRadius: 9, border: '1px solid #DCE6EA',
  fontSize: 13.5, fontFamily: FONTE, color: '#16232B', outline: 'none', background: '#fff',
  boxSizing: 'border-box',
}

/** O que cada função faz, em uma frase — no pop-up e na lista. */
const DESCRICAO_DA_FUNCAO: Record<Funcao, string> = {
  administrador: 'Tudo: atendente de IA, WhatsApp, usuários, serviços, profissionais e dados da empresa.',
  atendente: 'O dia a dia: Dashboard, CRM, Conversas, Agenda, Leads e Clientes. Não apaga nada e não mexe nas configurações.',
}

function quando(iso: string | null): string {
  if (!iso) return 'Nunca entrou'
  return `Último acesso: ${new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })}`
}

/** Ativos primeiro; dentro de cada grupo, administradores e depois por nome. */
function ordenar(lista: UsuarioDoSistema[]): UsuarioDoSistema[] {
  return [...lista].sort((a, b) =>
    Number(b.ativo) - Number(a.ativo) ||
    Number(b.funcao === 'administrador') - Number(a.funcao === 'administrador') ||
    (a.nome || a.email).localeCompare(b.nome || b.email, 'pt-BR'))
}

function iniciais(u: UsuarioDoSistema): string {
  const base = u.nome.trim() || u.email
  return base.split(/[\s@.]+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase() || '?'
}

// ---------------------------------------------------------------------------
// A senha, mostrada uma vez
// ---------------------------------------------------------------------------

function AvisoDaSenha({ titulo, email, senha, onFechar }: {
  titulo: string
  email: string
  senha: string
  onFechar: () => void
}) {
  const celular = useCelular()
  const [copiada, setCopiada] = useState(false)

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(senha)
      setCopiada(true)
      setTimeout(() => setCopiada(false), 2000)
    } catch {
      // Sem permissão de área de transferência: a senha está na tela, à mão.
    }
  }

  return (
    <ModalPortal>
      <div style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: 200,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: celular ? 12 : 24, overflowY: 'auto',
      }}>
        {/* Sem fechar no clique de fora: perder este aviso é perder a senha. */}
        <div style={{
          background: '#fff', borderRadius: 16, border: '1px solid #DCE6EA', width: '100%', maxWidth: 460,
          padding: celular ? '22px 18px 18px' : '28px 28px 24px', boxShadow: '0 8px 48px rgba(0,0,0,0.12)',
          margin: 'auto', fontFamily: FONTE,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: MARCA_SUAVE, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <KeyRound size={20} style={{ color: MARCA }} />
            </div>
            <span style={{ fontSize: 15, fontWeight: 700, color: '#16232B' }}>{titulo}</span>
          </div>

          <p style={{ fontSize: 13, color: '#6B818C', lineHeight: 1.6, margin: '0 0 14px' }}>
            Entregue o e-mail e a senha para a pessoa. Ela pode trocar a senha depois, em
            Configurações → Perfil.
          </p>

          <div style={{ fontSize: 12, color: '#6B818C', marginBottom: 4 }}>E-mail</div>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: '#16232B', marginBottom: 12, overflowWrap: 'anywhere' }}>{email}</div>

          <div style={{ fontSize: 12, color: '#6B818C', marginBottom: 4 }}>Senha</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', flexDirection: celular ? 'column' : 'row' }}>
            <code style={{
              flex: 1, padding: '11px 12px', borderRadius: 9, background: '#F7FAFB', border: '1px solid #DCE6EA',
              fontSize: 15, fontWeight: 700, color: '#16232B', letterSpacing: 0.5, overflowWrap: 'anywhere',
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            }}>
              {senha}
            </code>
            <button onClick={() => { void copiar() }}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px 14px',
                borderRadius: 9, border: 'none', background: copiada ? '#1A7A48' : MARCA, color: '#fff',
                fontSize: 13, fontWeight: 700, fontFamily: FONTE, cursor: 'pointer', flexShrink: 0,
              }}>
              {copiada ? <Check size={15} /> : <Copy size={15} />} {copiada ? 'Copiada' : 'Copiar'}
            </button>
          </div>

          <div style={{
            display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 14, padding: '10px 12px',
            background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 9,
            fontSize: 12.5, color: '#B45309', lineHeight: 1.5,
          }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              <strong>Ela não aparece de novo.</strong> O sistema não guarda a senha. Se perder, use
              "Gerar nova senha".
            </span>
          </div>

          <button onClick={onFechar}
            style={{
              width: '100%', marginTop: 18, padding: '11px', borderRadius: 9, border: '1px solid #DCE6EA',
              background: '#fff', fontSize: 13.5, fontWeight: 700, color: '#16232B', fontFamily: FONTE, cursor: 'pointer',
            }}>
            Já copiei, fechar
          </button>
        </div>
      </div>
    </ModalPortal>
  )
}

// ---------------------------------------------------------------------------
// Adicionar usuário
// ---------------------------------------------------------------------------

function EscolhaDeFuncao({ valor, onChange }: { valor: Funcao; onChange: (f: Funcao) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {(['atendente', 'administrador'] as Funcao[]).map((f) => {
        const marcada = valor === f
        const Icone = f === 'administrador' ? ShieldCheck : UserRound
        return (
          <button key={f} type="button" onClick={() => onChange(f)}
            style={{
              display: 'flex', gap: 10, alignItems: 'flex-start', textAlign: 'left', padding: '11px 12px',
              borderRadius: 10, cursor: 'pointer', fontFamily: FONTE,
              border: `1.5px solid ${marcada ? MARCA : '#DCE6EA'}`, background: marcada ? MARCA_SUAVE : '#fff',
            }}>
            <Icone size={17} style={{ color: marcada ? MARCA : '#6B818C', flexShrink: 0, marginTop: 1 }} />
            <span>
              <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, color: '#16232B' }}>{nomeDaFuncao(f)}</span>
              <span style={{ display: 'block', fontSize: 12, color: '#6B818C', lineHeight: 1.5, marginTop: 2 }}>{DESCRICAO_DA_FUNCAO[f]}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function ModalNovoUsuario({ onFechar, onCriado }: {
  onFechar: () => void
  onCriado: (email: string, senha: string) => void
}) {
  const celular = useCelular()
  const [email, setEmail] = useState('')
  const [nome, setNome] = useState('')
  const [funcao, setFuncao] = useState<Funcao>('atendente')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  const criar = async () => {
    const limpo = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpo)) { setErro('Informe um e-mail válido.'); return }
    if (!nome.trim()) { setErro('Informe o nome da pessoa.'); return }
    setSalvando(true); setErro('')
    try {
      const senha = await criarUsuario(limpo, nome.trim(), funcao)
      onCriado(limpo, senha)
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <ModalPortal>
      <div
        style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: 200,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: celular ? 12 : 24, overflowY: 'auto',
        }}
        onClick={(e) => { if (e.target === e.currentTarget && !salvando) onFechar() }}
      >
        <div style={{
          background: '#fff', borderRadius: 16, border: '1px solid #DCE6EA', width: '100%', maxWidth: 460,
          padding: celular ? '22px 18px 18px' : '26px 26px 22px', boxShadow: '0 8px 48px rgba(0,0,0,0.12)',
          margin: 'auto', fontFamily: FONTE,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
            <span style={{ fontSize: 16, fontWeight: 800, color: '#16232B' }}>Adicionar usuário</span>
            <button onClick={onFechar} disabled={salvando}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: celular ? 9 : 4, margin: celular ? -5 : 0 }}>
              <X size={18} color="#6B818C" />
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: '#16232B', display: 'block', marginBottom: 6 }}>Nome</label>
              <input value={nome} onChange={(e) => { setNome(e.target.value); setErro('') }} placeholder="Maria Souza" style={inputStyle} autoFocus
                onFocus={(e) => (e.target.style.borderColor = MARCA)} onBlur={(e) => (e.target.style.borderColor = '#DCE6EA')} />
            </div>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: '#16232B', display: 'block', marginBottom: 6 }}>E-mail</label>
              <input value={email} onChange={(e) => { setEmail(e.target.value); setErro('') }} placeholder="maria@empresa.com.br" type="email" style={inputStyle}
                onFocus={(e) => (e.target.style.borderColor = MARCA)} onBlur={(e) => (e.target.style.borderColor = '#DCE6EA')} />
              <div style={{ fontSize: 11.5, color: '#6B818C', marginTop: 5, lineHeight: 1.5 }}>
                É o que ela digita para entrar. Nenhum e-mail é enviado: a senha aparece aqui, depois de criar.
              </div>
            </div>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: '#16232B', display: 'block', marginBottom: 6 }}>Função</label>
              <EscolhaDeFuncao valor={funcao} onChange={setFuncao} />
            </div>
          </div>

          {erro && (
            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: '#DC2626', marginTop: 14 }}>{erro}</div>
          )}

          <div style={{ display: 'flex', flexDirection: celular ? 'column-reverse' : 'row', gap: 10, marginTop: 18 }}>
            <button onClick={onFechar} disabled={salvando}
              style={{ flex: celular ? 'none' : 1, padding: celular ? 12 : 10, borderRadius: 9, border: '1px solid #DCE6EA', background: '#fff', cursor: 'pointer', fontSize: 13.5, fontWeight: 600, color: '#6B818C', fontFamily: FONTE }}>
              Cancelar
            </button>
            <button onClick={() => { void criar() }} disabled={salvando}
              style={{ flex: celular ? 'none' : 2, padding: celular ? 12 : 10, borderRadius: 9, border: 'none', background: salvando ? MARCA_CLARO : MARCA, cursor: salvando ? 'not-allowed' : 'pointer', fontSize: 13.5, fontWeight: 700, color: '#fff', fontFamily: FONTE }}>
              {salvando ? 'Criando...' : 'Criar e gerar a senha'}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  )
}

// ---------------------------------------------------------------------------
// Confirmação simples (função, nova senha)
// ---------------------------------------------------------------------------

function ModalConfirmar({ titulo, texto, rotulo, ocupado, erro, onConfirmar, onFechar }: {
  titulo: string
  texto: React.ReactNode
  rotulo: string
  ocupado: boolean
  erro: string
  onConfirmar: () => void
  onFechar: () => void
}) {
  const celular = useCelular()
  return (
    <ModalPortal>
      <div
        style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: 200,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: celular ? 12 : 24, overflowY: 'auto',
        }}
        onClick={(e) => { if (e.target === e.currentTarget && !ocupado) onFechar() }}
      >
        <div style={{
          background: '#fff', borderRadius: 16, border: '1px solid #DCE6EA', width: '100%', maxWidth: 420,
          padding: celular ? '22px 18px 18px' : '26px 26px 22px', boxShadow: '0 8px 48px rgba(0,0,0,0.12)',
          margin: 'auto', fontFamily: FONTE,
        }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#16232B', marginBottom: 10 }}>{titulo}</div>
          <p style={{ fontSize: 13.5, color: '#6B818C', lineHeight: 1.6, margin: '0 0 18px' }}>{texto}</p>
          {erro && (
            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: '#DC2626', marginBottom: 14 }}>{erro}</div>
          )}
          <div style={{ display: 'flex', flexDirection: celular ? 'column-reverse' : 'row', gap: 10 }}>
            <button onClick={onFechar} disabled={ocupado}
              style={{ flex: celular ? 'none' : 1, padding: celular ? 12 : 10, borderRadius: 9, border: '1px solid #DCE6EA', background: '#fff', cursor: 'pointer', fontSize: 13.5, fontWeight: 600, color: '#6B818C', fontFamily: FONTE }}>
              Cancelar
            </button>
            <button onClick={onConfirmar} disabled={ocupado}
              style={{ flex: celular ? 'none' : 2, padding: celular ? 12 : 10, borderRadius: 9, border: 'none', background: ocupado ? MARCA_CLARO : MARCA, cursor: ocupado ? 'not-allowed' : 'pointer', fontSize: 13.5, fontWeight: 700, color: '#fff', fontFamily: FONTE }}>
              {ocupado ? 'Aguarde...' : rotulo}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  )
}

// ---------------------------------------------------------------------------
// A página
// ---------------------------------------------------------------------------

/** O que está aberto por cima da lista. Um de cada vez. */
type Aberto =
  | { tipo: 'novo' }
  | { tipo: 'senha'; titulo: string; email: string; senha: string }
  | { tipo: 'funcao'; usuario: UsuarioDoSistema; para: Funcao }
  | { tipo: 'nova-senha'; usuario: UsuarioDoSistema }
  | { tipo: 'desativar'; usuario: UsuarioDoSistema }

export default function Usuarios() {
  const tela = useTela()
  const celular = tela === 'celular'
  const [usuarios, setUsuarios] = useState<UsuarioDoSistema[] | null>(null)
  const [erroLista, setErroLista] = useState('')
  const [aberto, setAberto] = useState<Aberto | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erroAcao, setErroAcao] = useState('')
  /** Erro de uma ação feita direto do cartão (reativar), sem pop-up. */
  const [erroCartao, setErroCartao] = useState<{ id: string; texto: string } | null>(null)

  const recarregar = useCallback(async () => {
    try {
      setUsuarios(ordenar(await listarUsuarios()))
      setErroLista('')
    } catch (e) {
      setErroLista((e as Error).message)
    }
  }, [])

  useEffect(() => {
    let vivo = true
    listarUsuarios()
      .then((lista) => { if (vivo) setUsuarios(ordenar(lista)) })
      .catch((e: Error) => { if (vivo) setErroLista(e.message) })
    return () => { vivo = false }
  }, [])

  const fechar = () => { setAberto(null); setErroAcao(''); setOcupado(false) }

  /** Roda uma ação de pop-up: trava o botão, mostra o erro no próprio pop-up. */
  const executar = async (acao: () => Promise<void>) => {
    setOcupado(true); setErroAcao('')
    try {
      await acao()
    } catch (e) {
      setErroAcao((e as Error).message)
      setOcupado(false)
    }
  }

  const reativar = async (u: UsuarioDoSistema) => {
    setErroCartao(null)
    try {
      await definirAtivo(u.id, true)
      await recarregar()
    } catch (e) {
      setErroCartao({ id: u.id, texto: (e as Error).message })
    }
  }

  const botaoSecundario: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 6, padding: celular ? '10px 12px' : '7px 11px',
    borderRadius: 8, border: '1px solid #DCE6EA', background: '#fff', cursor: 'pointer',
    fontSize: 12.5, fontWeight: 600, color: '#16232B', fontFamily: FONTE,
  }

  return (
    <div style={{ fontFamily: FONTE }}>

      <div style={{ marginBottom: 22 }}>
        <p style={{ fontSize: 13, color: '#6B818C', margin: 0, lineHeight: 1.6, maxWidth: 640 }}>
          Quem entra no sistema, e o que cada um pode fazer. O <strong>administrador</strong> pode tudo.
          A <strong>atendente</strong> cuida do dia a dia, sem apagar nada e sem mexer nas configurações.
        </p>
        <button onClick={() => setAberto({ tipo: 'novo' })}
          style={{
            display: 'flex', alignItems: 'center', gap: 7, padding: '10px 16px', marginTop: 14,
            width: celular ? '100%' : undefined, justifyContent: celular ? 'center' : undefined,
            borderRadius: 10, border: 'none', background: MARCA,
            fontSize: 13.5, fontWeight: 700, color: '#fff', fontFamily: FONTE, cursor: 'pointer',
          }}>
          <Plus size={16} /> Adicionar usuário
        </button>
      </div>

      {erroLista && (
        <div style={{ marginBottom: 16, background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 11, padding: '11px 14px', fontSize: 12.5, color: '#DC2626', lineHeight: 1.55 }}>
          {erroLista}
        </div>
      )}

      <div className="fade-in-2" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {usuarios === null && !erroLista && (
          <div style={{ fontSize: 13, color: '#6B818C', padding: '20px 0' }}>Carregando os usuários...</div>
        )}

        {usuarios?.map((u) => (
          <div key={u.id} style={{
            background: '#fff', borderRadius: 13, border: '1px solid #DCE6EA',
            padding: celular ? '14px 14px 12px' : '16px 20px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, opacity: u.ativo ? 1 : 0.55 }}>
              {u.foto ? (
                <img src={u.foto} alt="" style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
              ) : (
                <div style={{ width: 40, height: 40, borderRadius: '50%', background: MARCA_SUAVE, color: MARCA, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13.5, fontWeight: 700, flexShrink: 0 }}>
                  {iniciais(u)}
                </div>
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 14.5, fontWeight: 700, color: '#16232B' }}>{u.nome.trim() || u.email}</span>
                  <span style={{
                    borderRadius: 20, fontSize: 11, fontWeight: 700, padding: '2px 9px',
                    background: u.funcao === 'administrador' ? MARCA_SUAVE : '#F2F6F7',
                    color: u.funcao === 'administrador' ? MARCA : '#6B818C',
                  }}>
                    {nomeDaFuncao(u.funcao)}
                  </span>
                  {u.voce && (
                    <span style={{ borderRadius: 20, fontSize: 11, fontWeight: 700, padding: '2px 9px', background: '#E8F8EF', color: '#1A7A48' }}>Você</span>
                  )}
                  {!u.ativo && (
                    <span style={{ borderRadius: 20, fontSize: 11, fontWeight: 700, padding: '2px 9px', background: '#FEF2F2', color: '#DC2626' }}>Desativado</span>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 3, overflowWrap: 'anywhere' }}>{u.email}</div>
                <div style={{ fontSize: 11.5, color: '#9AABB3', marginTop: 2 }}>{quando(u.ultimoAcesso)}</div>
              </div>
            </div>

            {/* As ações. Quem está olhando não mexe em si mesmo — ver o
                cabeçalho; o servidor recusa do mesmo jeito. */}
            {!u.voce && (
              <div style={{
                display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, paddingTop: 12,
                borderTop: '1px solid #EDF2F4',
              }}>
                {u.ativo ? (
                  <>
                    <button style={botaoSecundario}
                      onClick={() => setAberto({ tipo: 'funcao', usuario: u, para: u.funcao === 'administrador' ? 'atendente' : 'administrador' })}>
                      {u.funcao === 'administrador'
                        ? <><UserRound size={14} color="#6B818C" /> Tornar atendente</>
                        : <><ShieldCheck size={14} color="#6B818C" /> Tornar administrador</>}
                    </button>
                    <button style={botaoSecundario} onClick={() => setAberto({ tipo: 'nova-senha', usuario: u })}>
                      <KeyRound size={14} color="#6B818C" /> Gerar nova senha
                    </button>
                    <button style={{ ...botaoSecundario, color: '#DC2626', marginLeft: celular ? undefined : 'auto' }}
                      onClick={() => setAberto({ tipo: 'desativar', usuario: u })}>
                      <Ban size={14} /> Desativar
                    </button>
                  </>
                ) : (
                  <button style={botaoSecundario} onClick={() => { void reativar(u) }}>
                    <RotateCcw size={14} color="#6B818C" /> Reativar
                  </button>
                )}
              </div>
            )}

            {erroCartao?.id === u.id && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: '#DC2626', marginTop: 10 }}>
                {erroCartao.texto}
              </div>
            )}
          </div>
        ))}
      </div>

      {aberto?.tipo === 'novo' && (
        <ModalNovoUsuario
          onFechar={fechar}
          onCriado={(email, senha) => {
            setAberto({ tipo: 'senha', titulo: 'Usuário criado', email, senha })
            void recarregar()
          }}
        />
      )}

      {aberto?.tipo === 'senha' && (
        <AvisoDaSenha titulo={aberto.titulo} email={aberto.email} senha={aberto.senha} onFechar={fechar} />
      )}

      {aberto?.tipo === 'funcao' && (
        <ModalConfirmar
          titulo={aberto.para === 'administrador' ? 'Tornar administrador?' : 'Tornar atendente?'}
          texto={<>
            <strong style={{ color: '#16232B' }}>{aberto.usuario.nome.trim() || aberto.usuario.email}</strong>{' '}
            passa a ser {nomeDaFuncao(aberto.para).toLowerCase()}. {DESCRICAO_DA_FUNCAO[aberto.para]}
          </>}
          rotulo={aberto.para === 'administrador' ? 'Tornar administrador' : 'Tornar atendente'}
          ocupado={ocupado}
          erro={erroAcao}
          onFechar={fechar}
          onConfirmar={() => {
            const { usuario, para } = aberto
            void executar(async () => {
              await mudarFuncao(usuario.id, para)
              fechar()
              await recarregar()
            })
          }}
        />
      )}

      {aberto?.tipo === 'nova-senha' && (
        <ModalConfirmar
          titulo="Gerar nova senha?"
          texto={<>
            A senha atual de{' '}
            <strong style={{ color: '#16232B' }}>{aberto.usuario.nome.trim() || aberto.usuario.email}</strong>{' '}
            deixa de valer, e a nova aparece na tela para você entregar a ela.
          </>}
          rotulo="Gerar nova senha"
          ocupado={ocupado}
          erro={erroAcao}
          onFechar={fechar}
          onConfirmar={() => {
            const { usuario } = aberto
            void executar(async () => {
              const senha = await gerarNovaSenha(usuario.id)
              setOcupado(false)
              setAberto({ tipo: 'senha', titulo: 'Nova senha gerada', email: usuario.email, senha })
            })
          }}
        />
      )}

      {aberto?.tipo === 'desativar' && (
        <ConfirmDeleteModal
          itemName={aberto.usuario.nome.trim() || aberto.usuario.email}
          title="Desativar usuário?"
          message={<>
            <strong style={{ color: '#16232B' }}>{aberto.usuario.nome.trim() || aberto.usuario.email}</strong>{' '}
            perde o acesso agora e não consegue mais entrar. O histórico continua com o nome dela,
            e dá para reativar depois.
          </>}
          confirmLabel="Desativar"
          loadingLabel="Desativando..."
          loading={ocupado}
          error={erroAcao}
          onClose={fechar}
          onConfirm={() => {
            const { usuario } = aberto
            void executar(async () => {
              await definirAtivo(usuario.id, false)
              fechar()
              await recarregar()
            })
          }}
        />
      )}
    </div>
  )
}
