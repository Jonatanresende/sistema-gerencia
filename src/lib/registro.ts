import { supabase } from './supabase'
import { formatarParaExibicao } from './telefones'
import { ROTULO_LEAD, ROTULO_CONSULTA } from './statusLead'
import { CORES_DO_SISTEMA } from './marca'
import { nomeDaFuncao } from './permissoes'
import type { LeadStatus, ConsultaStatus } from '../types'

/**
 * O registro de atividades (migração 0039): leitura e formato.
 *
 * Quem ESCREVE é o banco (triggers) e a Edge Function — a tela só lê, e só o
 * administrador lê (política `registro_atividades_le`). Daqui sai o texto de
 * cada cartão e do CSV.
 *
 * Cada linha guarda os valores CRUS (`detalhes: [{ campo, antes, depois }]`),
 * e a frase é montada aqui: um rótulo por campo, um formato por tipo de valor.
 * Campo que este arquivo não conhece aparece com o nome dele e o valor como
 * veio — feio, mas nunca some.
 */

export interface Detalhe {
  campo: string
  antes: unknown
  depois: unknown
}

export interface Atividade {
  id: number
  criado_em: string
  usuario_id: string | null
  usuario_nome: string
  area: string
  acao: string
  verbo: string
  destrutiva: boolean
  alvo_nome: string | null
  lead_id: string | null
  detalhes: Detalhe[] | null
}

/** O filtro "tipo", na ordem em que aparece. */
export const AREAS: { id: string; rotulo: string }[] = [
  { id: 'leads', rotulo: 'Leads e Clientes' },
  { id: 'agenda', rotulo: 'Agenda' },
  { id: 'profissionais', rotulo: 'Profissionais' },
  { id: 'servicos', rotulo: 'Serviços' },
  { id: 'configuracoes', rotulo: 'Configurações' },
  { id: 'atendente_ia', rotulo: 'Atendente de IA' },
  { id: 'whatsapp', rotulo: 'WhatsApp' },
  { id: 'tags', rotulo: 'Tags' },
  { id: 'prospeccao', rotulo: 'Prospecção' },
  { id: 'respostas_rapidas', rotulo: 'Respostas rápidas' },
  { id: 'usuarios', rotulo: 'Usuários' },
  { id: 'acesso', rotulo: 'Entradas no sistema' },
]

export function nomeDaArea(id: string): string {
  return AREAS.find((a) => a.id === id)?.rotulo ?? id
}

// ---------------------------------------------------------------------------
// Os detalhes, em português
// ---------------------------------------------------------------------------

const ROTULOS: Record<string, string> = {
  // Leads
  nome_lead: 'Nome', whatsapp_lead: 'WhatsApp', status: 'Etapa',
  procedimentos_interesse: 'Serviços de interesse', data_nascimento: 'Nascimento',
  valor_pago_acumulado: 'Valor pago', anotacoes: 'Anotações', nao_perturbe: 'Não perturbe',
  // Agenda
  data_consulta: 'Data e hora', procedimento: 'Serviço', profissional: 'Profissional',
  duracao_minutos: 'Duração', valor_pago: 'Valor', observacoes: 'Observações',
  motivo_cancelamento: 'Motivo do cancelamento',
  // Profissionais e serviços
  nome: 'Nome', sobrenome: 'Sobrenome', cor: 'Cor', servico: 'Serviço',
  descricao: 'Descrição', descricao_longa: 'Texto detalhado', preco_a_partir_de: 'A partir de',
  exige_avaliacao: 'Passa pela porta de entrada', e_avaliacao: 'É a porta de entrada',
  // Empresa
  nome_clinica: 'Nome da empresa', endereco: 'Endereço', bairro: 'Bairro', cidade: 'Cidade',
  estado: 'Estado', cep: 'CEP', google_maps_url: 'Google Maps', instagram_url: 'Instagram',
  site_url: 'Site', fuso_horario: 'Fuso horário', cor_sistema: 'Cor do sistema',
  // Atendente de IA
  modelo: 'Modelo', nome_agente: 'Nome da atendente', numeros_teste: 'Números de teste',
  followup_1_minutos: '1ª mensagem (minutos)', followup_2_horas: '2ª mensagem (horas)',
  followup_inicio: 'Início do horário', followup_fim: 'Fim do horário', chave_final: 'Chave',
  // WhatsApp
  provedor: 'API', servidor: 'Servidor', instancia: 'Instância', apelido: 'Apelido',
  atendente_ativa: 'Atendente de IA neste número', token: 'Token',
  // Respostas rápidas
  atalho: 'Atalho', texto: 'Texto',
  // Tags
  pessoas_com_a_tag: 'Pessoas com a tag',
  place_id: 'Identificador do Maps',
  proxima_acao: 'Próxima ação',
  // Usuários e acesso
  email: 'E-mail', funcao: 'Função', aparelho: 'Aparelho', ip: 'IP',
}

export function rotuloDoCampo(campo: string, area: string): string {
  if (campo === 'status' && area === 'agenda') return 'Situação'
  return ROTULOS[campo] ?? campo
}

const REAIS = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** "Mozilla/5.0 (iPhone…) … Safari/…" → "Safari no iPhone". */
function aparelho(ua: string): string {
  const sistema = /iPhone|iPad/.test(ua) ? (ua.includes('iPad') ? 'iPad' : 'iPhone')
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac'
    : /Linux/.test(ua) ? 'Linux'
    : ''
  const navegador = /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : ''
  if (navegador && sistema) return `${navegador} no ${sistema}`
  return navegador || sistema || ua || '—'
}

export function formatarValor(campo: string, valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '—'
  if (typeof valor === 'boolean') return valor ? 'Sim' : 'Não'
  if (Array.isArray(valor)) return valor.length ? valor.join(', ') : '—'
  const texto = String(valor)

  switch (campo) {
    case 'status': {
      const etapaProspeccao: Record<string, string> = {
        nova: 'Nova', pesquisar: 'Pesquisar', pronto_contato: 'Pronta para contato',
        contatado: 'Contatada', negociacao: 'Em negociação', convertida: 'Convertida para CRM',
        sem_interesse: 'Sem interesse',
      }
      return ROTULO_LEAD[texto as LeadStatus] ?? ROTULO_CONSULTA[texto as ConsultaStatus] ?? etapaProspeccao[texto] ?? texto
    }
    case 'whatsapp_lead':
      return formatarParaExibicao(texto)
    case 'data_consulta':
      return new Date(texto).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    case 'data_nascimento': {
      const [a, m, d] = texto.slice(0, 10).split('-')
      return d ? `${d}/${m}/${a}` : texto
    }
    case 'valor_pago':
    case 'valor_pago_acumulado':
    case 'preco_a_partir_de':
      return Number.isFinite(Number(texto)) ? REAIS.format(Number(texto)) : texto
    case 'duracao_minutos':
      return `${texto} min`
    case 'followup_inicio':
    case 'followup_fim':
      return texto.slice(0, 5)
    case 'funcao':
      return nomeDaFuncao(texto as 'administrador' | 'atendente') || texto
    case 'cor_sistema':
      return CORES_DO_SISTEMA.find((c) => c.id === texto)?.nome ?? texto
    case 'provedor':
      return texto === 'uazapi' ? 'uazapi' : texto === 'evolution' ? 'Evolution' : texto
    case 'aparelho':
      return aparelho(texto)
    default:
      return texto
  }
}

/** "Etapa: Conversando → Agendou" — uma linha de detalhe, para o CSV. */
export function detalheEmTexto(d: Detalhe, area: string): string {
  const rotulo = rotuloDoCampo(d.campo, area)
  const temAntes = d.antes !== null && d.antes !== undefined
  const temDepois = d.depois !== null && d.depois !== undefined
  if (temAntes && temDepois) return `${rotulo}: ${formatarValor(d.campo, d.antes)} → ${formatarValor(d.campo, d.depois)}`
  if (temAntes) return `${rotulo}: ${formatarValor(d.campo, d.antes)} (removido)`
  return `${rotulo}: ${formatarValor(d.campo, d.depois)}`
}

// ---------------------------------------------------------------------------
// A leitura
// ---------------------------------------------------------------------------

export interface FiltroDoRegistro {
  inicio: Date
  fim: Date
  usuarioId: string
  area: string
}

/** Uma página do registro, do mais novo para o mais antigo. */
export async function lerRegistro(filtro: FiltroDoRegistro, desde: number, quantos: number): Promise<Atividade[]> {
  let q = supabase
    .from('registro_atividades')
    .select('*')
    .gte('criado_em', filtro.inicio.toISOString())
    .lte('criado_em', filtro.fim.toISOString())
    .order('criado_em', { ascending: false })
    .order('id', { ascending: false })
    .range(desde, desde + quantos - 1)
  if (filtro.usuarioId) q = q.eq('usuario_id', filtro.usuarioId)
  if (filtro.area) q = q.eq('area', filtro.area)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as Atividade[]
}

/**
 * O CSV do filtro inteiro, para guardar ou entregar numa auditoria — o
 * registro se apaga sozinho depois de 6 meses.
 *
 * De mil em mil, porque o PostgREST corta cada resposta em mil linhas
 * (`max_rows`). O teto de 50 mil é só para o navegador não travar.
 */
export async function exportarRegistroCSV(filtro: FiltroDoRegistro): Promise<number> {
  const todas: Atividade[] = []
  for (let desde = 0; desde < 50_000; desde += 1000) {
    const pagina = await lerRegistro(filtro, desde, 1000)
    todas.push(...pagina)
    if (pagina.length < 1000) break
  }

  const linhas = [
    ['Data e hora', 'Quem', 'O que fez', 'Em quem / no quê', 'Tipo', 'Detalhes'],
    ...todas.map((a) => [
      new Date(a.criado_em).toLocaleString('pt-BR'),
      a.usuario_nome || '—',
      a.verbo,
      a.alvo_nome ?? '',
      nomeDaArea(a.area),
      (a.detalhes ?? []).map((d) => detalheEmTexto(d, a.area)).join(' | '),
    ]),
  ]
  const csv = linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url
  a.download = `registro_de_atividades_${new Date().toISOString().split('T')[0]}.csv`
  a.click(); URL.revokeObjectURL(url)
  return todas.length
}
