import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'

/**
 * As tags da equipe (migração 0041) — e quais pessoas têm cada uma.
 *
 * | O que                          | Quem                  |
 * |--------------------------------|-----------------------|
 * | ver, criar, pôr e tirar        | todo mundo            |
 * | renomear e excluir             | só o administrador    |
 *
 * ⚠️ ISTO É SÓ A TELA, como em `permissoes.ts`: quem recusa de verdade são as
 * políticas da 0041.
 *
 * ── A LISTA DE TAGS É UMA SÓ, PARA A TELA INTEIRA ──────────────────────────
 *
 * Conversas, a ficha, Leads e Clientes mostram as mesmas tags, e uma tag
 * criada no painel da direita tem que aparecer no filtro da lista ao lado na
 * mesma hora. Mesma receita de `permissoes.ts`: `useSyncExternalStore`, lida
 * na primeira tela que pedir, e relida por `recarregarTags()`.
 */

export interface Tag {
  id: string
  nome: string
  /** Índice em `CORES_DE_TAG`. Quem escolhe é o banco (a menos usada). */
  cor: number
  criado_por: string | null
}

/**
 * As 8 cores, na ordem que o banco usa. Fora delas ficam as cores que a lista
 * de Conversas já usa para outra coisa: o verde de "Agendado", o vermelho de
 * "Cancelado" e o amarelo de "Assumida". A tag é sempre redonda (as etiquetas
 * automáticas são quadradas), para não se confundir com elas.
 */
export const CORES_DE_TAG: { fundo: string; borda: string; texto: string }[] = [
  { fundo: '#EEF2FF', borda: '#C7D2FE', texto: '#4338CA' }, // anil
  { fundo: '#FDF2F8', borda: '#FBCFE8', texto: '#BE185D' }, // rosa
  { fundo: '#F0F9FF', borda: '#BAE6FD', texto: '#0369A1' }, // azul-céu
  { fundo: '#FFF7ED', borda: '#FED7AA', texto: '#C2410C' }, // laranja
  { fundo: '#F5F3FF', borda: '#DDD6FE', texto: '#6D28D9' }, // violeta
  { fundo: '#F0FDFA', borda: '#99F6E4', texto: '#0F766E' }, // verde-água
  { fundo: '#F7FEE7', borda: '#D9F99D', texto: '#4D7C0F' }, // lima
  { fundo: '#F5F5F4', borda: '#D6D3D1', texto: '#57534E' }, // pedra
]

export function corDaTag(tag: Pick<Tag, 'cor'>) {
  return CORES_DE_TAG[tag.cor] ?? CORES_DE_TAG[0]
}

export const NOME_MAXIMO = 30

/** Como o banco guarda: sem espaço nas pontas, e espaços repetidos viram um. */
export function arrumarNome(bruto: string): string {
  return bruto.trim().replace(/\s+/g, ' ')
}

/** Mesma comparação do índice único do banco (`lower(nome)`). */
export function mesmoNome(a: string, b: string): boolean {
  return arrumarNome(a).toLowerCase() === arrumarNome(b).toLowerCase()
}

// ---------------------------------------------------------------------------
// A lista da equipe
// ---------------------------------------------------------------------------

let tags: Tag[] = []
let carregada = false
const ouvintes = new Set<() => void>()

function inscrever(aviso: () => void): () => void {
  ouvintes.add(aviso)
  if (!carregada) { carregada = true; void recarregarTags() }
  return () => { ouvintes.delete(aviso) }
}

/** Relê do banco e avisa toda tela que mostra tag. */
export async function recarregarTags(): Promise<void> {
  const { data, error } = await supabase
    .from('tags')
    .select('id, nome, cor, criado_por')
    .order('nome')
  if (error) return
  tags = (data ?? []) as Tag[]
  ouvintes.forEach((f) => { f() })
}

/** Ao sair: quem entrar em seguida no mesmo navegador lê de novo. */
export function esquecerTags(): void {
  tags = []
  carregada = false
  ouvintes.forEach((f) => { f() })
}

/** As tags da equipe, em ordem alfabética. */
export function useTags(): Tag[] {
  return useSyncExternalStore(inscrever, () => tags)
}

// ---------------------------------------------------------------------------
// Quem tem cada tag
// ---------------------------------------------------------------------------

/** lead → ids das tags dele. */
export type TagsPorPessoa = Map<string, string[]>

/**
 * Todas as marcações, para as listas (Conversas, Leads, Clientes). Em páginas
 * de 1.000: é o teto de uma leitura do Supabase, e uma clínica com 600
 * pessoas e 3 tags cada já passa dele.
 *
 * ⚠️ RELÊ A LISTA DE TAGS JUNTO. Ela só se atualiza sozinha em Conversas (pelo
 * Realtime); sem isto, a tag que uma colega criou e pôs em alguém viria nas
 * marcações, mas não na lista — e a etiqueta sumiria até o F5.
 */
export async function listarTagsDasPessoas(): Promise<TagsPorPessoa> {
  void recarregarTags()
  const mapa: TagsPorPessoa = new Map()
  const PAGINA = 1000
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await supabase
      .from('lead_tags')
      .select('lead_id, tag_id')
      .order('lead_id')
      .order('tag_id')
      .range(de, de + PAGINA - 1)
    if (error) throw error
    for (const l of data ?? []) {
      const lista = mapa.get(l.lead_id)
      if (lista) lista.push(l.tag_id)
      else mapa.set(l.lead_id, [l.tag_id])
    }
    if (!data || data.length < PAGINA) break
  }
  return mapa
}

/** Também relê a lista de tags — pelo mesmo motivo de `listarTagsDasPessoas`. */
export async function tagsDaPessoa(leadId: string): Promise<string[]> {
  void recarregarTags()
  const { data, error } = await supabase.from('lead_tags').select('tag_id').eq('lead_id', leadId)
  if (error) throw error
  return (data ?? []).map((l) => l.tag_id as string)
}

/** Os ids viram tags, em ordem alfabética; id de tag que já sumiu fica de fora. */
export function resolverTags(ids: string[] | undefined, todas: Tag[]): Tag[] {
  if (!ids?.length) return []
  return todas.filter((t) => ids.includes(t.id))
}

// ---------------------------------------------------------------------------
// Escrever
// ---------------------------------------------------------------------------

function explicar(error: { code?: string }): Error {
  if (error.code === '23505') return new Error('Já existe uma tag com este nome.')
  if (error.code === '23514') return new Error(`O nome da tag vai de 1 a ${NOME_MAXIMO} caracteres.`)
  if (error.code === '42501') return new Error('Só um administrador renomeia ou exclui tags.')
  return new Error('Não consegui salvar. Tente de novo.')
}

/** Cria e devolve a tag. `criado_por` e `cor` não vão daqui: o banco põe. */
export async function criarTag(nome: string): Promise<Tag> {
  const { data, error } = await supabase
    .from('tags')
    .insert({ nome: arrumarNome(nome) })
    .select('id, nome, cor, criado_por')
    .single()
  if (error) throw explicar(error)
  await recarregarTags()
  return data as Tag
}

export async function renomearTag(id: string, nome: string): Promise<void> {
  // O `select` denuncia a recusa: a política barra em silêncio, sem erro.
  const { data, error } = await supabase
    .from('tags').update({ nome: arrumarNome(nome) }).eq('id', id).select('id')
  if (error) throw explicar(error)
  if (!data?.length) throw explicar({ code: '42501' })
  await recarregarTags()
}

export async function excluirTag(id: string): Promise<void> {
  const { data, error } = await supabase.from('tags').delete().eq('id', id).select('id')
  if (error) throw explicar(error)
  if (!data?.length) throw explicar({ code: '42501' })
  await recarregarTags()
}

/** Quantas pessoas têm a tag — para a confirmação de excluir. */
export async function contarPessoasComTag(id: string): Promise<number> {
  const { count, error } = await supabase
    .from('lead_tags').select('lead_id', { count: 'exact', head: true }).eq('tag_id', id)
  if (error) throw error
  return count ?? 0
}

export async function porTag(leadId: string, tagId: string): Promise<void> {
  const { error } = await supabase.from('lead_tags').insert({ lead_id: leadId, tag_id: tagId })
  // Já tinha (duas abas, ou a colega pôs antes): o resultado é o pedido.
  if (error && error.code !== '23505') throw explicar(error)
}

export async function tirarTag(leadId: string, tagId: string): Promise<void> {
  const { error } = await supabase.from('lead_tags').delete().eq('lead_id', leadId).eq('tag_id', tagId)
  if (error) throw explicar(error)
}
