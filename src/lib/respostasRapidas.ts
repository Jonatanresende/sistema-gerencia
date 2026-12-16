import { supabase } from './supabase'

/**
 * As respostas rápidas da equipe (migração 0040) — o "/atalho" de Conversas.
 *
 * | O que   | Quem                               |
 * |---------|------------------------------------|
 * | usar    | todo mundo                         |
 * | criar   | todo mundo                         |
 * | editar  | só quem criou                      |
 * | excluir | quem criou, ou um administrador    |
 *
 * ⚠️ ISTO É SÓ A TELA, como em `permissoes.ts`: quem recusa de verdade são as
 * políticas da 0040. `podeEditar` e `podeExcluir` existem para a tela não
 * oferecer um botão que o banco vai recusar.
 */

export interface RespostaRapida {
  id: string
  atalho: string
  texto: string
  criado_por: string | null
  /** Quem criou, para a lista. `null` quando o usuário foi excluído. */
  autor: { nome: string | null } | null
}

/** O mesmo formato do `check` da 0040: letras (com acento), números, - e _. */
const FORMATO = /^[\p{L}\p{N}_-]{1,30}$/u

/** Como o banco guarda: sem a barra, sem espaço nas pontas, em minúsculas. */
export function arrumarAtalho(bruto: string): string {
  return bruto.trim().replace(/^\/+/, '').toLowerCase()
}

/** O motivo para recusar o atalho, ou `''` se ele serve. */
export function problemaNoAtalho(atalho: string): string {
  if (!atalho) return 'Escolha um atalho.'
  if (atalho.length > 30) return 'O atalho tem no máximo 30 caracteres.'
  if (!FORMATO.test(atalho)) return 'O atalho não pode ter espaço: use só letras, números, - e _.'
  return ''
}

export const TEXTO_MAXIMO = 4000

export async function listarRespostas(): Promise<RespostaRapida[]> {
  const { data, error } = await supabase
    .from('respostas_rapidas')
    .select('id, atalho, texto, criado_por, autor:usuarios(nome)')
    .order('atalho')
  if (error) throw error
  return (data ?? []) as unknown as RespostaRapida[]
}

/** Erro do banco → frase para a tela. */
function explicar(error: { code?: string }): Error {
  if (error.code === '23505') return new Error('Já existe uma resposta com este atalho.')
  if (error.code === '23514') return new Error('Confira o atalho e o texto: algum deles não está no formato.')
  if (error.code === '42501') return new Error('Você só pode mexer nas respostas que você criou.')
  return new Error('Não consegui salvar. Tente de novo.')
}

/** `criado_por` não vai daqui: o banco põe quem está logado. */
export async function criarResposta(atalho: string, texto: string): Promise<void> {
  const { error } = await supabase.from('respostas_rapidas').insert({ atalho, texto })
  if (error) throw explicar(error)
}

export async function alterarResposta(id: string, atalho: string, texto: string): Promise<void> {
  // O `select` é o que denuncia a recusa: uma alteração barrada pela política
  // não dá erro, só não acha a linha.
  const { data, error } = await supabase
    .from('respostas_rapidas')
    .update({ atalho, texto })
    .eq('id', id)
    .select('id')
  if (error) throw explicar(error)
  if (!data?.length) throw explicar({ code: '42501' })
}

export async function excluirResposta(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('respostas_rapidas')
    .delete()
    .eq('id', id)
    .select('id')
  if (error) throw explicar(error)
  if (!data?.length) throw new Error('Não consegui excluir: ela não é sua, ou já foi excluída.')
}

export function podeEditar(r: RespostaRapida, usuarioId: string | null): boolean {
  return !!usuarioId && r.criado_por === usuarioId
}

export function podeExcluir(r: RespostaRapida, usuarioId: string | null, ehAdmin: boolean): boolean {
  return ehAdmin || podeEditar(r, usuarioId)
}

/**
 * O atalho que está sendo digitado, se houver: a "palavra" que termina no
 * cursor e começa com `/`, no começo do texto ou depois de um espaço — assim
 * um link (`https://…`) não abre a lista.
 *
 * Devolve onde ela começa (para trocar pelo texto da resposta) e o que vem
 * depois da barra (para filtrar a lista).
 */
export function atalhoNoCursor(texto: string, cursor: number): { inicio: number; busca: string } | null {
  const m = /(^|\s)\/([^\s/]*)$/u.exec(texto.slice(0, cursor))
  if (!m) return null
  return { inicio: m.index + m[1].length, busca: m[2].toLowerCase() }
}

/** O atalho começa com a busca primeiro; depois, o que contém a busca no atalho ou no texto. */
export function filtrarRespostas(lista: RespostaRapida[], busca: string): RespostaRapida[] {
  if (!busca) return lista
  const b = busca.toLowerCase()
  const comeca = lista.filter((r) => r.atalho.startsWith(b))
  const contem = lista.filter((r) => !r.atalho.startsWith(b)
    && (r.atalho.includes(b) || r.texto.toLowerCase().includes(b)))
  return [...comeca, ...contem]
}
