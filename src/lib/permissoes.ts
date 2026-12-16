import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'

/**
 * A FUNÇÃO de quem está logado: administrador ou atendente (migração 0038).
 *
 * ⚠️ ISTO É SÓ A TELA. Esconder um botão daqui não protege nada: a atendente
 * tem login, e com ele fala com o banco por fora da tela. Quem recusa de
 * verdade são as políticas da 0038 e o `exigirAdmin()` da Edge Function.
 * Aqui a função serve para a tela não oferecer o que o servidor vai recusar.
 *
 * | O que | Atendente |
 * |---|---|
 * | Dashboard, CRM, Conversas, Agenda, Leads, Clientes | usa |
 * | Ficha | edita; nome só quando vazio; WhatsApp não; não apaga a pessoa |
 * | Profissionais e Serviços | só vê |
 * | Configurações | só a aba Perfil, sem a logo |
 * | Atendente de IA, WhatsApp, Gastos de IA, Usuários | não vê |
 *
 * ── ENQUANTO NÃO SE SABE ───────────────────────────────────────────────────
 *
 * `null` até o banco responder. Quem usa decide o que mostrar nesse meio
 * segundo — e a escolha segura é a da atendente: um botão de administrador que
 * aparece e some é pior do que um que demora a aparecer.
 *
 * Mesma receita de `agente.ts`: `useSyncExternalStore`, e o `Layout` carrega
 * uma vez por sessão.
 */

export type Funcao = 'administrador' | 'atendente'

let funcao: Funcao | null = null
const ouvintes = new Set<() => void>()

function inscrever(aviso: () => void): () => void {
  ouvintes.add(aviso)
  return () => { ouvintes.delete(aviso) }
}

function definir(nova: Funcao | null): void {
  if (nova === funcao) return
  funcao = nova
  ouvintes.forEach((f) => { f() })
}

/**
 * Lê a função no banco. O `Layout` chama ao abrir a sessão. Não precisa de
 * recarga depois: ninguém muda a própria função (a Edge Function recusa), e a
 * função de OUTRA pessoa vale para ela no próximo carregamento da tela dela.
 *
 * Sem a coluna (banco sem a 0038), todo mundo é administrador — a regra da
 * v1, e a mesma que a Edge Function aplica no mesmo caso.
 */
export async function carregarFuncao(): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) { definir(null); return }
  const { data, error } = await supabase
    .from('usuarios')
    .select('funcao')
    .eq('id', user.id)
    .maybeSingle()
  if (error?.code === '42703') { definir('administrador'); return }
  definir(data?.funcao === 'administrador' ? 'administrador' : data ? 'atendente' : null)
}

/**
 * Ao sair. Sem isto, quem entrasse em seguida no mesmo navegador herdaria,
 * no meio segundo da leitura, a função de quem saiu.
 */
export function esquecerFuncao(): void {
  definir(null)
}

/** `null` enquanto carrega. */
export function useFuncao(): Funcao | null {
  return useSyncExternalStore(inscrever, () => funcao)
}

/** `false` enquanto carrega — ver "enquanto não se sabe", acima. */
export function useEhAdmin(): boolean {
  return useFuncao() === 'administrador'
}

/** Para rótulos: "Administrador", "Atendente". */
export function nomeDaFuncao(f: Funcao | null | undefined): string {
  return f === 'administrador' ? 'Administrador' : f === 'atendente' ? 'Atendente' : ''
}
