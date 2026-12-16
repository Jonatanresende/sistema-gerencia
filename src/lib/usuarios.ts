import { supabase } from './supabase'
import type { Funcao } from './permissoes'

/**
 * Os usuários do sistema, para a página Usuários (migração 0038).
 *
 * Tudo passa pela Edge Function (`/whatsapp/usuarios/*`), e não pelo banco
 * direto: o e-mail, a senha e o bloqueio moram no Auth do Supabase, que só a
 * `service_role` alcança. E a função e o "ativo" a tela nem conseguiria gravar
 * — a 0038 tirou essas colunas do que quem tem login altera.
 *
 * ── A SENHA ────────────────────────────────────────────────────────────────
 *
 * Quem gera é o servidor, e ela volta UMA vez, na resposta de criar ou de
 * "gerar nova senha". Não fica em estado global, nem em `localStorage`, nem
 * em log: a página mostra, o administrador copia, e ao fechar o aviso ela
 * some. Nenhum e-mail sai — decisão do produto.
 */

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/whatsapp`

export interface UsuarioDoSistema {
  id: string
  nome: string
  email: string
  funcao: Funcao
  ativo: boolean
  foto: string | null
  criadoEm: string | null
  ultimoAcesso: string | null
  /** É quem está olhando a página — não muda a própria função nem se desativa. */
  voce: boolean
}

type Resposta = { ok: boolean; motivo?: string; [k: string]: unknown }

async function chamar(caminho: string, corpo?: unknown): Promise<Resposta> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, motivo: 'sem_sessao' }

  try {
    const r = await fetch(`${BASE}${caminho}`, {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
    return (await r.json().catch(() => null)) ?? { ok: false, motivo: 'resposta_invalida' }
  } catch {
    return { ok: false, motivo: 'sem_rede' }
  }
}

/** O motivo do servidor, em frase para a tela. */
export function fraseDoMotivo(motivo?: string): string {
  switch (motivo) {
    case 'email_invalido':
      return 'Esse e-mail não parece certo. Confira e tente de novo.'
    case 'email_existe':
      return 'Já existe um usuário com esse e-mail. Se ele estiver desativado, reative na lista.'
    case 'ultimo_administrador':
      return 'O sistema precisa de pelo menos um administrador ativo. Promova outra pessoa antes.'
    case 'voce_mesmo':
      return 'Você não pode mudar a sua própria função nem se desativar. Peça a outro administrador.'
    case 'so_administrador':
      return 'Só um administrador pode mexer nos usuários.'
    case 'nao_encontrado':
      return 'Esse usuário não existe mais. Recarregue a página.'
    case 'sem_sessao':
      return 'Sua sessão expirou. Entre de novo.'
    case 'auth_recusou':
      return 'O Supabase recusou o pedido agora. Tente de novo em instantes.'
    default:
      return 'Não consegui falar com o servidor. A função whatsapp está publicada?'
  }
}

export async function listarUsuarios(): Promise<UsuarioDoSistema[]> {
  const d = await chamar('/usuarios')
  if (!d.ok || !Array.isArray(d.usuarios)) throw new Error(fraseDoMotivo(d.motivo))
  return d.usuarios as UsuarioDoSistema[]
}

/** Cria e devolve a senha gerada — a única vez que ela aparece. */
export async function criarUsuario(email: string, nome: string, funcao: Funcao): Promise<string> {
  const d = await chamar('/usuarios/criar', { email, nome, funcao })
  if (!d.ok || typeof d.senha !== 'string') throw new Error(fraseDoMotivo(d.motivo))
  return d.senha
}

export async function mudarFuncao(id: string, funcao: Funcao): Promise<void> {
  const d = await chamar('/usuarios/funcao', { id, funcao })
  if (!d.ok) throw new Error(fraseDoMotivo(d.motivo))
}

export async function definirAtivo(id: string, ativo: boolean): Promise<void> {
  const d = await chamar(ativo ? '/usuarios/reativar' : '/usuarios/desativar', { id })
  if (!d.ok) throw new Error(fraseDoMotivo(d.motivo))
}

/** Gera outra senha e a devolve — de novo, a única vez que ela aparece. */
export async function gerarNovaSenha(id: string): Promise<string> {
  const d = await chamar('/usuarios/nova-senha', { id })
  if (!d.ok || typeof d.senha !== 'string') throw new Error(fraseDoMotivo(d.motivo))
  return d.senha
}
