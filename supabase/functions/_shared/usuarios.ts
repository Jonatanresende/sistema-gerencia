/**
 * Os usuários do sistema — para a página Usuários (migração 0038).
 *
 * Quem tem login e QUAL a função dele mora em dois lugares: o Auth do Supabase
 * (e-mail, senha, bloqueio, último acesso) e a tabela `usuarios` (nome, foto,
 * função, ativo). A tela não alcança o primeiro — a API de administração do
 * Auth exige a `service_role key` —, então tudo passa por aqui.
 *
 * ── NENHUM E-MAIL SAI DAQUI ────────────────────────────────────────────────
 *
 * Decisão do produto: o Supabase não envia nada. O usuário nasce confirmado
 * (`email_confirm: true`), com uma senha que ESTE arquivo gera, e a tela
 * mostra a senha uma vez só ao administrador, que a entrega à pessoa. Nada
 * guarda a senha: nem o banco, nem log.
 *
 * ⚠️ Nenhum `console` aqui recebe a senha, o corpo do pedido ou a resposta do
 * Auth inteira.
 */

const URL_BASE = Deno.env.get('SUPABASE_URL')!
const CHAVE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const CABECALHOS = {
  apikey: CHAVE,
  Authorization: `Bearer ${CHAVE}`,
  'Content-Type': 'application/json',
}

export type Funcao = 'administrador' | 'atendente'

export function ehFuncao(valor: unknown): valor is Funcao {
  return valor === 'administrador' || valor === 'atendente'
}

// ---------------------------------------------------------------------------
// A senha
// ---------------------------------------------------------------------------

/**
 * Tamanho da senha gerada. A regra do Auth pede 16 ou mais (0038); 20 sobra
 * folga sem virar parágrafo para digitar.
 */
const TAMANHO_DA_SENHA = 20

/**
 * Os quatro grupos — sem os que se confundem lendo numa tela e digitando em
 * outra (l, I, 1, O, 0). Os símbolos são do conjunto que o Supabase aceita.
 * Mesma escolha do `senhaProvisoria()` de `scripts/instalar.mjs`.
 */
const GRUPOS = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%&*?+=']

/** Um índice de 0 a `teto - 1`, sem viés (descarta o resto que pesaria a conta). */
function sortear(teto: number): number {
  const limite = Math.floor(0x100000000 / teto) * teto
  const caixa = new Uint32Array(1)
  do crypto.getRandomValues(caixa)
  while (caixa[0] >= limite)
  return caixa[0] % teto
}

/** Uma de cada grupo garantida, o resto de qualquer grupo, e embaralhada. */
export function gerarSenha(): string {
  const todos = GRUPOS.join('')
  const letras = GRUPOS.map((g) => g[sortear(g.length)])
  while (letras.length < TAMANHO_DA_SENHA) letras.push(todos[sortear(todos.length)])
  for (let i = letras.length - 1; i > 0; i--) {
    const j = sortear(i + 1)
    ;[letras[i], letras[j]] = [letras[j], letras[i]]
  }
  return letras.join('')
}

// ---------------------------------------------------------------------------
// A API de administração do Auth
// ---------------------------------------------------------------------------

interface UsuarioDoAuth {
  id: string
  email?: string
  created_at?: string
  last_sign_in_at?: string | null
}

async function auth(caminho: string, init: RequestInit = {}): Promise<{ status: number; corpo: unknown }> {
  const r = await fetch(`${URL_BASE}/auth/v1/admin${caminho}`, {
    ...init,
    headers: CABECALHOS,
    signal: AbortSignal.timeout(10_000),
  })
  const texto = await r.text()
  let corpo: unknown = null
  try { corpo = texto ? JSON.parse(texto) : null } catch { /* corpo não-JSON */ }
  return { status: r.status, corpo }
}

/** Todos os logins do projeto. Empresa de hora marcada não passa de 1000. */
export async function listarDoAuth(): Promise<UsuarioDoAuth[]> {
  const r = await auth('/users?page=1&per_page=1000')
  if (r.status !== 200) throw new Error(`auth listar: ${r.status}`)
  return ((r.corpo as { users?: UsuarioDoAuth[] })?.users ?? [])
}

/**
 * Cria o login já confirmado. `email_existe` quando o e-mail já tem conta —
 * inclusive uma desativada, que se reativa em vez de recriar.
 */
export async function criarNoAuth(
  email: string,
  senha: string,
  nome: string,
): Promise<{ id: string } | { motivo: 'email_existe' | 'auth_recusou' }> {
  const r = await auth('/users', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password: senha,
      email_confirm: true,
      // O `handle_new_user` (0001, 0038) lê daqui o nome do perfil.
      user_metadata: nome ? { nome } : {},
    }),
  })
  if (r.status === 200 || r.status === 201) return { id: (r.corpo as UsuarioDoAuth).id }
  const erro = JSON.stringify(r.corpo ?? '')
  if (r.status === 422 && /already|exists|registered/i.test(erro)) return { motivo: 'email_existe' }
  console.error(`auth criar: ${r.status}`)
  return { motivo: 'auth_recusou' }
}

/** Troca a senha de alguém. As sessões abertas dele continuam até sair. */
export async function trocarSenhaNoAuth(id: string, senha: string): Promise<boolean> {
  const r = await auth(`/users/${id}`, { method: 'PUT', body: JSON.stringify({ password: senha }) })
  if (r.status !== 200) console.error(`auth senha: ${r.status}`)
  return r.status === 200
}

/**
 * Bloqueia ou libera o login no Auth.
 *
 * Bloqueado, a pessoa não entra e o login aberto não se renova. O que corta o
 * acesso NA HORA é o `ativo = false` da tabela — as políticas da 0038
 * perguntam por ele —, e não o bloqueio: o crachá de uma sessão aberta vale
 * até uma hora, e o bloqueio não o recolhe.
 */
export async function bloquearNoAuth(id: string, bloquear: boolean): Promise<boolean> {
  const r = await auth(`/users/${id}`, {
    method: 'PUT',
    // ~100 anos: o Auth não tem "para sempre", e `none` é o que libera.
    body: JSON.stringify({ ban_duration: bloquear ? '876000h' : 'none' }),
  })
  if (r.status !== 200) console.error(`auth bloqueio: ${r.status}`)
  return r.status === 200
}
