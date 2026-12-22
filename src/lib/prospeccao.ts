import { supabase } from './supabase'

export type EtapaProspeccao =
  | 'nova'
  | 'pesquisar'
  | 'pronto_contato'
  | 'contatado'
  | 'negociacao'
  | 'convertida'
  | 'sem_interesse'

export interface ProspeccaoMaps {
  id: string
  place_id: string
  referencia: string
  status: EtapaProspeccao
  anotacoes: string
  proxima_acao: string | null
  lead_id: string | null
  criado_por: string | null
  responsavel_id: string | null
  created_at: string
  updated_at: string
}

export interface ResultadoMaps {
  placeId: string
  nome: string
  endereco: string
  mapsUrl: string
}

export const ETAPAS_PROSPECCAO: { id: EtapaProspeccao; nome: string; cor: string; fundo: string }[] = [
  { id: 'nova', nome: 'Nova', cor: '#475569', fundo: '#F1F5F9' },
  { id: 'pesquisar', nome: 'Pesquisar', cor: '#0369A1', fundo: '#E0F2FE' },
  { id: 'pronto_contato', nome: 'Pronta para contato', cor: '#6D28D9', fundo: '#F3E8FF' },
  { id: 'contatado', nome: 'Contatada', cor: '#B45309', fundo: '#FEF3C7' },
  { id: 'negociacao', nome: 'Em negociação', cor: '#047857', fundo: '#D1FAE5' },
  { id: 'convertida', nome: 'Convertida para CRM', cor: '#166534', fundo: '#DCFCE7' },
  { id: 'sem_interesse', nome: 'Sem interesse', cor: '#64748B', fundo: '#E2E8F0' },
]

export async function listarProspeccoes(): Promise<ProspeccaoMaps[]> {
  const { data, error } = await supabase
    .from('prospeccoes_maps')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(300)
  if (error) throw error
  return (data ?? []) as ProspeccaoMaps[]
}

export async function buscarEstabelecimentos(consulta: string): Promise<ResultadoMaps[]> {
  const { data, error } = await supabase.functions.invoke('prospeccao-maps', {
    body: { consulta },
  })

  if (error) {
    const resposta = (error as { context?: Response }).context
    const corpo = resposta instanceof Response
      ? await resposta.clone().json().catch(() => null) as { motivo?: string } | null
      : null
    throw new Error(mensagemDaBusca(corpo?.motivo))
  }

  if (!data?.ok) throw new Error(mensagemDaBusca(data?.motivo))
  return (data.lugares ?? []) as ResultadoMaps[]
}

function mensagemDaBusca(motivo?: string): string {
  switch (motivo) {
    case 'integracao_nao_configurada':
      return 'A chave da Places API ainda não foi configurada no Supabase.'
    case 'limite_google':
      return 'O limite de buscas do Google foi atingido. Tente mais tarde.'
    case 'sem_sessao':
      return 'Sua sessão expirou. Entre novamente no sistema.'
    case 'usuario_inativo':
      return 'Este usuário está desativado.'
    default:
      return 'Não foi possível buscar agora. Confira a configuração e tente novamente.'
  }
}

export async function adicionarProspeccao(placeId: string, referencia: string): Promise<void> {
  const { error } = await supabase.from('prospeccoes_maps').insert({
    place_id: placeId,
    referencia: referencia.trim(),
  })
  if (error?.code === '23505') throw new Error('Este estabelecimento já está na lista de prospecção.')
  if (error) throw error
}

export async function atualizarProspeccao(
  id: string,
  campos: Partial<Pick<ProspeccaoMaps, 'referencia' | 'status' | 'anotacoes' | 'proxima_acao'>>,
): Promise<void> {
  const { error } = await supabase.from('prospeccoes_maps').update(campos).eq('id', id)
  if (error) throw error
}

export async function removerProspeccao(id: string): Promise<void> {
  const { error } = await supabase.from('prospeccoes_maps').delete().eq('id', id)
  if (error) throw error
}

export async function converterParaLead(
  id: string,
  nome: string,
  whatsapp: string,
): Promise<string> {
  const { data, error } = await supabase.rpc('prospeccoes_maps_converter', {
    p_prospeccao_id: id,
    p_nome: nome.trim(),
    p_whatsapp: whatsapp,
  })
  if (error) {
    if (error.code === '23505') throw new Error('Este WhatsApp já está associado a outro lead.')
    if (error.code === '22023') throw new Error('Confira o nome e o WhatsApp informados.')
    throw error
  }
  return data as string
}
