import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Save, Check, Power, Bot, Trash2, Plus, AlertTriangle, Info, CircleCheck,
  ChevronDown, ChevronUp, Lock, CircleAlert, KeyRound, Repeat, MessageCircle, ArrowRight,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import CampoTelefone from '../components/CampoTelefone'
import { formatarParaExibicao } from '../lib/telefones'
import ApagarPessoa from '../components/ApagarPessoa'
import AbaChavesIA from '../components/AbaChavesIA'
import AbaFollowUp from '../components/AbaFollowUp'
import { useTela } from '../lib/tela'
import { useAdministracao } from '../lib/administracao'
import { useNumeros } from '../lib/whatsappNumeros'
import {
  FORNECEDORES, ORDEM_FORNECEDORES, modelosDe, acharModelo, impedimento,
  useChavesIA,
} from '../lib/modelosIA'
import type { ConfiguracoesAgente, ModeloAgente } from '../types'
import { MARCA_SUAVE, MARCA } from '../lib/marca'

/**
 * Aba "Agente de IA" de Configurações.
 *
 * É por aqui que a clínica liga, desliga, escolhe o modelo, controla o modo
 * teste e ajusta o prompt da Letícia — **sem deploy e sem ninguém programar**.
 *
 * O LIGA/DESLIGA SALVA NA HORA, de propósito. Ele é o botão de pânico: se ela
 * falar alguma bobagem com um paciente, ninguém quer descobrir que esqueceu de
 * clicar em "Salvar". O resto da tela tem Salvar normal.
 *
 * O prompt oficial vem de `agente-ia/prompt.md`, embutido na Edge Function. A
 * tela não guarda uma segunda cópia — pede pela rota `/prompt-oficial`. Se ela
 * guardasse, as duas divergiriam no primeiro ajuste.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"
const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"

/**
 * A etiqueta de chave ao lado do nome do fornecedor.
 *
 * Verde e ambar, e nao verde e vermelho: falta de chave nao e defeito do
 * sistema, e um campo que ninguem preencheu ainda.
 */
function Pilula({ ok, nome }: { ok: boolean; nome: string }) {
  return (
    <span style={{
      fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999,
      background: ok ? '#E8F8EF' : '#FFFBEB',
      color: ok ? '#1A7A48' : '#B45309',
      border: `1px solid ${ok ? '#BFE8D0' : '#FDE68A'}`,
      whiteSpace: 'nowrap',
    }}>
      {ok ? `${nome} configurada` : `${nome} não configurada`}
    </span>
  )
}

const cartao: React.CSSProperties = {
  background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA',
  padding: '22px 26px', marginBottom: 16,
}

const titulo: React.CSSProperties = {
  fontSize: 14, fontWeight: 700, color: '#16232B', marginBottom: 6,
}

const legenda: React.CSSProperties = {
  fontSize: 12.5, color: '#6B818C', margin: '0 0 18px', lineHeight: 1.6,
}

/** Divide um card em duas partes — hoje só o da secretária, com Nome e Modelo. */
const subtitulo: React.CSSProperties = {
  fontSize: 13, fontWeight: 700, color: '#16232B', marginBottom: 5,
}

const botao = (fundo: string): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: 6, padding: '8px 18px',
  borderRadius: 9, border: 'none', background: fundo, color: '#fff',
  cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: FONTE,
  transition: 'background 0.2s',
})

/**
 * O Salvar da pagina inteira -- e so ele.
 *
 * Maior que os outros de proposito: e a acao que faz valer tudo o que foi
 * mexido acima, e estava do mesmo tamanho do "Adicionar" de um numero de
 * teste. Botao que fecha a tarefa nao pode ter o peso de botao de campo.
 */
const botaoGrande = (fundo: string): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: 9, padding: '13px 30px',
  borderRadius: 11, border: 'none', background: fundo, color: '#fff',
  cursor: 'pointer', fontSize: 14.5, fontWeight: 700, fontFamily: FONTE,
  transition: 'background 0.2s', whiteSpace: 'nowrap', flexShrink: 0,
})

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px',
      background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10,
      fontSize: 12.5, color: '#92400E', lineHeight: 1.55, marginTop: 14,
    }}>
      <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
      <div>{children}</div>
    </div>
  )
}

/**
 * `['o modelo', 'os números']` vira `o modelo e os números`.
 *
 * Com vírgula até o penúltimo e "e" no último, como se fala. Montar isso com
 * `join(', ')` daria "o modelo, os números", que soa como lista de compras.
 */
function listar(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? ''
  return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`
}

function Erro({ texto }: { texto: string }) {
  if (!texto) return null
  return (
    <div style={{
      padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA',
      borderRadius: 9, fontSize: 12.5, color: '#DC2626', marginTop: 12,
    }}>{texto}</div>
  )
}

export default function SecretariaIA() {
  // A página fala "o agente", e não o nome configurado (decisão do produto,
  // 27/10/2026): é tela de administração, e o nome aparece no campo "Nome do
  // agente". O `useAgente()` segue valendo nas telas do dia a dia.
  const [cfg, setCfg] = useState<ConfiguracoesAgente | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)
  const [erro, setErro] = useState('')

  // Estado editável
  const [modelo, setModelo] = useState<ModeloAgente>('gpt-6-luna')
  const [modoTeste, setModoTeste] = useState(true)
  const [numeros, setNumeros] = useState<string[]>([])
  const [prompt, setPrompt] = useState<string | null>(null)

  // Só para o card de cima saber se ela tem por onde falar. Os números em si
  // — conectar, apontar, a atendente em cada um — moram na página WhatsApp.
  const { numeros: numerosWhatsapp } = useNumeros()

  // As chaves de IA: o estado completo vai para a aba "Chaves de IA"; o
  // `chavesIA` (tem ou não tem) para o seletor de modelo. `null` = ainda não sei, e
  // enquanto não sei a tela não desliga nada.
  const { estado: estadoChaves, chaves: chavesIA, atualizar: atualizarChaves } = useChavesIA()

  const [aba, setAba] = useState<'atendente' | 'follow-up' | 'chaves'>('atendente')
  const tela = useTela()
  const celular = tela === 'celular'
  // No celular o cartão devolve largura ao conteúdo, como em Configurações.
  const cartaoTela: React.CSSProperties = celular ? { ...cartao, padding: '18px 16px' } : cartao

  const [novoNumero, setNovoNumero] = useState('')
  const [novoValido, setNovoValido] = useState(false)
  const [buscandoOficial, setBuscandoOficial] = useState(false)
  // O prompt é longo e quase nunca é o que a pessoa veio ver. Nasce fechado, e
  // o oficial só é buscado quando ela abre — não em todo carregamento da página.
  const [promptAberto, setPromptAberto] = useState(false)

  useEffect(() => {
    supabase.from('configuracoes_agente').select('*').limit(1).single()
      .then(({ data }) => {
        if (data) {
          const c = data as ConfiguracoesAgente
          setCfg(c)
          setModelo(c.modelo)
          setModoTeste(c.modo_teste)
          setNumeros(c.numeros_teste ?? [])
          setPrompt(c.prompt)
        }
        setCarregando(false)
      })
  }, [])

  /** O botão de pânico: grava na hora, sem passar por "Salvar". */
  async function alternarAtivo() {
    if (!cfg) return
    const novo = !cfg.ativo
    setErro('')
    const { error } = await supabase
      .from('configuracoes_agente').update({ ativo: novo }).eq('id', cfg.id)
    if (error) { setErro('Não consegui mudar o estado do agente. Tente de novo.'); return }
    setCfg({ ...cfg, ativo: novo })
  }

  async function salvar() {
    if (!cfg) return
    setSalvando(true)
    setErro('')
    const { data, error } = await supabase.from('configuracoes_agente')
      .update({
        modelo,
        modo_teste: modoTeste,
        numeros_teste: numeros,
        // `prompt` NÃO entra aqui. A tela só mostra; quem edita é a IA da IDE,
        // pelo `agente-ia/prompt.md`. Gravar daqui reabriria a porta que a
        // decisão de produto fechou — e sem passar pelo Git.
      })
      .eq('id', cfg.id).select().single()
    setSalvando(false)
    if (error) { setErro('Erro ao salvar. Tente novamente.'); return }
    setCfg(data as ConfiguracoesAgente)
    setSalvo(true)
    setTimeout(() => setSalvo(false), 2000)
  }

  /**
   * Abre ou fecha o prompt. Na primeira abertura sem prompt personalizado,
   * busca o oficial — que mora na função publicada, não nesta tela.
   */
  async function alternarPrompt() {
    if (promptAberto) { setPromptAberto(false); return }
    setPromptAberto(true)
    if (prompt === null) await carregarOficial()
  }

  /** Busca o prompt oficial na Edge Function — a tela não guarda cópia. */
  async function carregarOficial() {
    setBuscandoOficial(true)
    setErro('')
    try {
      const { data: sessao } = await supabase.auth.getSession()
      const token = sessao.session?.access_token
      const r = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/whatsapp/prompt-oficial`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
      const dados = await r.json()
      if (!dados?.ok) throw new Error('resposta inválida')
      setPrompt(dados.prompt)
    } catch {
      setErro('Não consegui carregar o prompt oficial. A função está publicada?')
    }
    setBuscandoOficial(false)
  }

  function adicionarNumero() {
    if (!novoValido || !novoNumero) return
    if (numeros.includes(novoNumero)) { setErro('Esse número já está na lista.'); return }
    setNumeros([...numeros, novoNumero])
    setNovoNumero('')
    setNovoValido(false)
    setErro('')
  }

  // ── O que foi mexido e ainda não foi salvo ────────────────────────────────
  //
  // A comparação é contra `cfg`, que é a ÚLTIMA LINHA GRAVADA — e não contra
  // um "sujo/limpo" que alguém precise lembrar de ligar em cada `onChange`.
  // Assim, mexer e voltar ao valor original NÃO conta como alteração, e o
  // `setCfg(data)` do salvar zera tudo sozinho.
  //
  // `prompt` e `nome_agente` ficam de fora: são só leitura. O `ativo` também,
  // porque grava no clique.
  const alteracoes: string[] = []
  if (cfg) {
    if (modelo !== cfg.modelo) alteracoes.push('o modelo')
    if (modoTeste !== cfg.modo_teste) alteracoes.push('o modo de teste')
    if (numeros.join(',') !== (cfg.numeros_teste ?? []).join(',')) {
      alteracoes.push('os números de teste')
    }
  }
  const alterado = alteracoes.length > 0

  // Trocar de aba na Administração desmonta esta página e perde o não salvo:
  // a página pergunta antes (`Administracao.tsx`).
  const { marcarAlterado } = useAdministracao()
  useEffect(() => { marcarAlterado(alterado) }, [alterado, marcarAlterado])
  useEffect(() => () => marcarAlterado(false), [marcarAlterado])

  if (carregando) {
    return <div style={{ padding: 40, textAlign: 'center', color: '#6B818C' }}>Carregando...</div>
  }
  if (!cfg) {
    return (
      <div style={cartaoTela}>
        <div style={titulo}>Configuração não encontrada</div>
        <p style={legenda}>
          A tabela <code style={{ fontFamily: MONO }}>configuracoes_agente</code> está vazia.
          A migração <code style={{ fontFamily: MONO }}>0010</code> foi aplicada?
        </p>
      </div>
    )
  }

  const ativo = cfg.ativo
  const usandoOficial = !cfg.prompt

  /**
   * O que dizer no card de cima.
   *
   * ⚠️ ATENDER DEPENDE DE DUAS COISAS: o agente ligado **e** o WhatsApp
   * conectado. O card antigo só conhecia a primeira, e por isso afirmava "está
   * atendendo" em 01/09 enquanto a ponte estava fora do ar e nenhuma mensagem
   * chegava. Um painel que afirma o que não sabe é pior que um painel vazio.
   *
   * Com vários números (0031), "conectado" quer dizer: algum número em que ela
   * responde está de pé. Número da equipe, com ela desligada, não conta — ele
   * pode estar conectado e ela continuar sem ter por onde falar.
   */
  function situacaoDoAgente() {
    const cinza = { cor: '#6B818C', fundo: '#F2F6F7', borda: '#DCE6EA' }
    const laranja = { cor: '#C2410C', fundo: '#FFF7ED', borda: '#FED7AA' }
    const vermelho = { cor: '#DC2626', fundo: '#FEF2F2', borda: '#FECACA' }
    const verde = { cor: '#1A7A48', fundo: '#E8F8EF', borda: '#A7D8C0' }
    if (!ativo) {
      return {
        ...laranja, etiqueta: 'Desligado', resumo: 'Atendimento automático inativo',
        titulo: 'O agente de IA está desligado.',
        detalhe: 'As mensagens continuam chegando e ficam salvas em Conversas, mas o agente não responde automaticamente.',
      }
    }
    if (!numerosWhatsapp) {
      return {
        ...cinza, etiqueta: 'Ligado', resumo: 'Verificando a conexão com o WhatsApp...',
        titulo: 'O agente de IA está ligado.',
        detalhe: 'Verificando a conexão com o WhatsApp...',
      }
    }
    const dela = numerosWhatsapp.filter((n) => n.atendenteAtiva)
    const dePe = dela.filter((n) => n.estado === 'conectado')
    if (!dela.length) {
      return {
        ...vermelho, etiqueta: 'Sem número', resumo: 'Ligado, mas sem número para atender',
        titulo: 'O agente está ligado, mas não tem número para atender.',
        detalhe: numerosWhatsapp.length
          ? 'Ele está desligado em todos os números. Ligue em pelo menos um, na página WhatsApp.'
          : 'Nenhum número de WhatsApp cadastrado. Cadastre o da empresa na página WhatsApp.',
      }
    }
    if (!dePe.length) {
      return {
        ...vermelho, etiqueta: 'Sem conexão', resumo: 'Ligado, mas o WhatsApp está desconectado',
        titulo: 'O agente está ligado, mas o WhatsApp está desconectado.',
        detalhe: 'Ele não recebe nem responde nada enquanto a conexão estiver fora. Veja na página WhatsApp.',
      }
    }
    const foraDoAr = dela.filter((n) => n.estado !== 'conectado').map((n) => n.apelido)
    const quem = modoTeste
      ? `Respondendo só aos ${numeros.length} número(s) de teste`
      : 'Respondendo a qualquer pessoa que mandar mensagem'
    return {
      ...verde, etiqueta: 'Ligado', resumo: 'Atendimento automático ativo',
      titulo: 'O agente de IA está atendendo.',
      detalhe: foraDoAr.length
        ? `${quem}. Mas ${foraDoAr.join(', ')} ${foraDoAr.length === 1 ? 'está' : 'estão'} fora — veja na página WhatsApp.`
        : `${quem}, por ${dePe.length === 1 ? '1 número' : `${dePe.length} números`}.`,
    }
  }

  const situacao = situacaoDoAgente()

  return (
    <div>

      <p style={{ fontSize: 13, color: '#6B818C', margin: '0 0 14px' }}>Ligar, desligar, escolher o modelo e cadastrar as chaves de IA.</p>

      {/* Três abas — em BOTÕES MENORES, e não no desenho das de cima: isto já
          é uma aba da Administração, e duas barras iguais pareceriam do mesmo
          nível. "Follow-up" tem o
          próprio Salvar (`AbaFollowUp`): grava só as colunas `followup_*`.

          "Chaves de IA" é aba, e não mais um card no fim desta página: é
          coisa que se faz uma vez, na instalação, e quase nunca de novo — e
          não pode ficar no caminho de quem abre a página todo dia para ligar e
          desligar.

          O estado de "Atendente" mora AQUI, e não dentro dela: trocar de aba
          não perde o que foi mexido e não salvo. Por isso a bolinha na aba —
          a barra de Salvar só aparece em "Atendente". */}
      <div style={{
        display: 'inline-flex', gap: 2, padding: 3, marginBottom: 20, maxWidth: '100%',
        background: '#EEF3F5', borderRadius: 10, overflowX: 'auto',
      }}>
        {([
          { chave: 'atendente', rotulo: 'Atendente', Icone: Bot },
          { chave: 'follow-up', rotulo: 'Follow-up', Icone: Repeat },
          { chave: 'chaves', rotulo: 'Chaves de IA', Icone: KeyRound },
        ] as const).map(({ chave, rotulo, Icone }) => (
          <button key={chave} onClick={() => setAba(chave)} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: celular ? '7px 10px' : '7px 14px', border: 'none', borderRadius: 8,
            background: aba === chave ? '#fff' : 'transparent',
            boxShadow: aba === chave ? '0 1px 3px rgba(22,35,43,0.12)' : 'none',
            cursor: 'pointer', fontSize: 12.5, fontFamily: FONTE, whiteSpace: 'nowrap',
            fontWeight: aba === chave ? 700 : 500, color: aba === chave ? MARCA : '#6B818C',
            transition: 'color 0.15s, background 0.15s',
          }}>
            <Icone size={14} /> {rotulo}
            {chave === 'atendente' && alterado && aba !== 'atendente' && (
              <span title="Alterações não salvas" style={{
                width: 7, height: 7, borderRadius: '50%', background: '#D97706',
              }} />
            )}
          </button>
        ))}
      </div>

      {aba === 'follow-up' && <AbaFollowUp />}

      {aba === 'chaves' && (
        <AbaChavesIA estado={estadoChaves} onAtualizar={atualizarChaves} />
      )}

      {aba === 'atendente' && (<>

      {/* ---------------- 1. Controle do agente de IA ----------------

          O STATUS E O BOTÃO JUNTOS, NO TOPO (decisão do produto, 27/10/2026).
          Até aqui o botão morava no fim da página, para não ficar no caminho de
          quem só queria conferir o estado; na prática virava "vá até o fim da
          página" — um passo a mais para a ação mais comum.

          O status continua sabendo mais que "ligado/desligado": ligado com o
          WhatsApp fora do ar ou sem número para atender é dito com todas as
          letras, porque um painel que afirma "atendendo" sem saber é pior que
          um painel vazio (ver `situacaoDoAgente`).

          E o "Importante" muda com o estado: para quem vai ATIVAR, o alcance;
          para quem vai DESATIVAR, o "Assumir a conversa" — o erro caro é
          desligar o atendimento de todos por causa de um cliente. */}
      <div style={{ ...cartaoTela, borderColor: situacao.borda }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 16, borderBottom: '1px solid #EDF2F4' }}>
          <div style={{
            width: 44, height: 44, borderRadius: 12, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: situacao.fundo,
          }}>
            <Bot size={22} color={situacao.cor} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#16232B' }}>Agente de IA</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
              <span style={{
                fontSize: 11.5, fontWeight: 700, padding: '2px 9px', borderRadius: 999,
                background: situacao.fundo, color: situacao.cor, border: `1px solid ${situacao.borda}`,
              }}>{situacao.etiqueta}</span>
              <span style={{ fontSize: 12.5, color: '#6B818C' }}>{situacao.resumo}</span>
            </div>
          </div>
        </div>

        <div style={{ fontSize: 14, fontWeight: 700, color: '#16232B', marginTop: 16 }}>{situacao.titulo}</div>
        <p style={{ ...legenda, margin: '4px 0 0' }}>{situacao.detalhe}</p>

        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700, color: '#16232B' }}>
            <Info size={15} style={{ color: MARCA }} /> Importante
          </div>
          <p style={{ ...legenda, color: '#3A5560', margin: '4px 0 0' }}>
            {ativo ? (
              <>
                Desativar vale para todos os contatos. Para parar só uma conversa, abra{' '}
                <Link to="/conversas" style={{ color: MARCA, fontWeight: 700 }}>Conversas</Link> e
                clique em <strong>Assumir a conversa</strong>.
              </>
            ) : (
              <>
                Ao ativar, o agente poderá responder aos clientes automaticamente. Essa
                configuração vale para todos os contatos, respeitando o modo de teste e as demais
                regras de atendimento.
              </>
            )}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 18 }}>
          <button onClick={alternarAtivo} style={botao(ativo ? '#DC2626' : '#1A7A48')}>
            <Power size={14} />
            {ativo ? 'Desativar agente de IA' : 'Ativar agente de IA'}
          </button>
          <span style={{ fontSize: 12.5, color: '#6B818C' }}>A alteração é imediata.</span>
        </div>

        <Erro texto={erro} />
      </div>

      {/* ---------------- 2. Configurações do agente ----------------

          ⚠️ NOME E INSTRUÇÕES SÃO SÓ LEITURA, POR DECISÃO DO PRODUTO. A coluna
          `nome_agente` é gravável e a tela poderia editá-la; o campo é inerte de
          propósito, para que trocar o nome seja um ato deliberado feito no
          projeto — e não um clique de passagem numa tela que a recepção abre
          todo dia. As instruções (o prompt) idem: quem edita é a IA da IDE, no
          `agente-ia/prompt.md`, que é versionado. Editar por aqui criava uma
          versão que não ia para o Git, sem histórico nenhum. */}
      <div style={cartaoTela}>
        <div style={{ ...titulo, fontSize: 15 }}>Configurações do agente</div>
        <p style={{ ...legenda, marginBottom: 0 }}>
          Personalize a identidade, o modelo de IA e as instruções de atendimento.
        </p>

        <div style={{ height: 1, background: '#EDF2F4', margin: '18px 0' }} />

        <div style={subtitulo}>Nome do agente</div>
        <p style={{ ...legenda, marginBottom: 8 }}>
          Nome usado pelo agente para se apresentar aos clientes.
        </p>
        <input
          value={cfg.nome_agente}
          readOnly
          aria-readonly="true"
          title="Este campo não é editado por aqui."
          style={{
            padding: '9px 12px', borderRadius: 9, border: '1px solid #DCE6EA',
            fontSize: 13.5, fontFamily: FONTE, color: '#16232B',
            background: '#F7FAFB', outline: 'none', minWidth: celular ? 0 : 220,
            width: celular ? '100%' : undefined, boxSizing: 'border-box', cursor: 'default',
          }}
        />
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: '#16232B' }}>
            <Info size={14} style={{ color: MARCA }} /> Como alterar o nome?
          </div>
          <p style={{ ...legenda, margin: '3px 0 0' }}>
            O nome é definido nos arquivos do sistema. Para alterá-lo, utilize sua ferramenta
            de desenvolvimento com IA.
          </p>
        </div>

        <div style={{ height: 1, background: '#EDF2F4', margin: '20px 0' }} />

        <div style={subtitulo}>Modelo de IA</div>
        <p style={legenda}>
          Escolha a inteligência artificial responsável por responder aos clientes.
        </p>

        {/* Lista suspensa, agrupada por empresa (decisão do produto, 27/10/2026).
            Cada empresa é um `optgroup`, e a nota do escolhido aparece logo
            abaixo. Modelo sem chave fica na lista, desligado e marcado: sumir
            com ele deixaria a pergunta "cadê o Claude?" sem resposta. */}
        {(() => {
          const atual = acharModelo(modelo)
          const travadoAtual = atual ? impedimento(atual, chavesIA) : null
          return (
            <div style={{ marginTop: 12 }}>
              <select
                value={modelo}
                onChange={(e) => { setModelo(e.target.value as ModeloAgente) }}
                style={{
                  width: '100%', maxWidth: 420, padding: '10px 12px', borderRadius: 9,
                  border: `1px solid ${travadoAtual ? '#FDE68A' : '#DCE6EA'}`,
                  fontSize: 13.5, fontFamily: FONTE, color: '#16232B',
                  background: '#fff', outline: 'none', cursor: 'pointer',
                }}
              >
                {/* O gravado que saiu da lista precisa de uma opção, senão o
                    `select` mostra o primeiro item como se fosse o escolhido. */}
                {!atual && <option value={modelo}>{modelo} (fora da lista)</option>}
                {ORDEM_FORNECEDORES.map((f) => {
                  const semChave = chavesIA !== null && !chavesIA[f]
                  return (
                    <optgroup key={f} label={`${FORNECEDORES[f].nome}${semChave ? ' — não configurada' : ''}`}>
                      {modelosDe(f).map((m) => {
                        const travado = impedimento(m, chavesIA)
                        return (
                          <option key={m.valor} value={m.valor} disabled={!!travado && m.valor !== modelo}>
                            {m.nome}{travado ? ' (indisponível)' : ''}
                          </option>
                        )
                      })}
                    </optgroup>
                  )
                })}
              </select>

              {atual && (
                <div style={{ marginTop: 10, maxWidth: 420 }}>
                  {/* Enquanto `chavesIA` é nulo não sabemos, e não afirmamos nada:
                      acusar "não configurada" numa falha de rede de meio segundo
                      é o mesmo erro do `webhook: 'desconhecido'`. */}
                  {chavesIA !== null && (
                    <Pilula ok={chavesIA[atual.fornecedor]} nome={FORNECEDORES[atual.fornecedor].nome.split(' (')[0]} />
                  )}
                  <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 6, lineHeight: 1.5 }}>
                    {atual.nota}
                  </div>
                </div>
              )}

              {/* Alguma empresa sem chave: o caminho para a aba que resolve. */}
              {chavesIA !== null && ORDEM_FORNECEDORES.some((f) => !chavesIA[f]) && (
                <div style={{
                  display: 'flex', gap: 5, alignItems: 'flex-start', marginTop: 10,
                  fontSize: 12, color: '#6B818C', lineHeight: 1.45, maxWidth: 420,
                }}>
                  <Lock size={12} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    Para utilizar modelos de outros fornecedores, configure a chave na aba Chaves
                    de IA.{' '}
                    <button
                      onClick={() => setAba('chaves')}
                      style={{
                        background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                        color: MARCA, fontWeight: 700, fontSize: 12, fontFamily: FONTE,
                        textDecoration: 'underline',
                      }}
                    >
                      Abrir Chaves de IA
                    </button>
                  </span>
                </div>
              )}
            </div>
          )
        })()}

        {/* O modelo GRAVADO parou de existir ou perdeu a chave. É o caso caro e
            mudo: a tela mostra o nome dele, tudo parece normal, e o agente não
            responde ninguém. */}
        {(() => {
          const atual = acharModelo(modelo)
          if (!atual) {
            return (
              <Aviso>
                O modelo gravado (<code style={{ fontFamily: MONO }}>{modelo}</code>) não está
                mais na lista. O agente continua tentando usá-lo. Escolha um acima e salve.
              </Aviso>
            )
          }
          const travado = impedimento(atual, chavesIA)
          if (!travado) return null
          return (
            <Aviso>
              <strong>{atual.nome} está em uso, e não pode responder.</strong> {travado} Enquanto
              isso o agente falha em silêncio: a mensagem chega, aparece em Conversas e fica sem
              resposta. Escolha outro modelo acima e salve.{' '}
              <button
                onClick={() => setAba('chaves')}
                style={{
                  background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                  color: '#92400E', fontWeight: 700, fontSize: 12.5, fontFamily: FONTE,
                  textDecoration: 'underline',
                }}
              >
                Abrir Chaves de IA
              </button>
            </Aviso>
          )
        })()}

        <div style={{ height: 1, background: '#EDF2F4', margin: '20px 0' }} />

        {/* Instruções = o prompt. Nasce fechado: são umas duzentas linhas, e
            aberto ele empurrava o resto da página para fora da tela. */}
        <div style={subtitulo}>Instruções do agente</div>
        <p style={{ ...legenda, marginBottom: 10 }}>
          Definem como o agente deve atender, o que pode responder e quais regras seguir.
        </p>

        <div style={{
          display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, marginBottom: 10,
          color: usandoOficial ? '#1A7A48' : '#92400E',
        }}>
          <CircleCheck size={15} style={{ flexShrink: 0 }} />
          {usandoOficial
            ? 'Instruções carregadas do arquivo do sistema.'
            : 'Instruções personalizadas, gravadas no banco (não vêm do arquivo do sistema).'}
        </div>

        <button
          onClick={() => { void alternarPrompt() }}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, padding: 0,
            background: 'none', border: 'none', cursor: 'pointer',
            fontSize: 13, fontWeight: 700, color: MARCA, fontFamily: FONTE,
          }}
        >
          {promptAberto ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          {promptAberto ? 'Ocultar instruções' : 'Visualizar instruções'}
        </button>

        {promptAberto && (
          <div style={{
            marginTop: 12, padding: '14px 16px', borderRadius: 9,
            border: '1px solid #DCE6EA', background: '#F7FAFB',
            fontSize: 12.5, fontFamily: MONO, color: '#16232B',
            lineHeight: 1.65, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            maxHeight: 440, overflowY: 'auto',
          }}>
            {buscandoOficial
              ? 'Carregando as instruções...'
              : prompt ?? 'Não consegui carregar as instruções. A função está publicada?'}
          </div>
        )}

        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#16232B' }}>
            Quer personalizar o atendimento?
          </div>
          <p style={{ ...legenda, margin: '3px 0 0' }}>
            As instruções podem ser alteradas no arquivo do agente utilizando sua ferramenta
            de desenvolvimento com IA.
          </p>
        </div>
      </div>

      {/* ---------------- 3. WhatsApp ----------------
          Até a 0031, aqui morava a conexão inteira. Com vários números ela
          virou página própria — o número é da empresa, não do agente. Fica o
          caminho, num card compacto. */}
      <div style={cartaoTela}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <MessageCircle size={20} style={{ color: MARCA, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ ...titulo, marginBottom: 2 }}>Conexão com WhatsApp</div>
            <p style={legenda}>Gerencie os números de WhatsApp em que o agente pode atender.</p>
          </div>
          <Link to="/administracao/whatsapp" style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px',
            borderRadius: 9, border: '1px solid #DCE6EA', background: '#fff',
            color: '#16232B', fontSize: 13, fontWeight: 600, textDecoration: 'none',
            marginLeft: celular ? 34 : 0,
          }}>
            Configurar WhatsApp <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {/* ---------------- 4. Modo de teste ---------------- */}
      <div style={cartaoTela}>
        <div style={titulo}>Modo de teste</div>
        <p style={{ ...legenda, marginBottom: 14 }}>
          Teste o atendimento com números autorizados antes de liberar para os clientes.
        </p>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', marginBottom: 14 }}>
          <input type="checkbox" checked={modoTeste} onChange={(e) => setModoTeste(e.target.checked)}
            style={{ width: 16, height: 16, accentColor: MARCA, cursor: 'pointer' }} />
          <span style={{ fontSize: 13.5, fontWeight: 600, color: '#16232B' }}>
            {modoTeste ? 'Modo de teste ativado' : 'Ativar modo de teste'}
          </span>
        </label>

        {modoTeste && (
          <>
            {numeros.length === 0 ? (
              <div style={{
                marginBottom: 16, padding: '11px 13px', borderRadius: 10,
                background: '#FFFBEB', border: '1px solid #FDE68A',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700, color: '#92400E' }}>
                  <CircleAlert size={15} /> Nenhum número cadastrado
                </div>
                <div style={{ fontSize: 12.5, color: '#92400E', marginTop: 3, lineHeight: 1.55 }}>
                  Adicione pelo menos um número para testar o agente. Enquanto isso, ele não
                  responderá a ninguém.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                {numeros.map((n) => (
                  <div key={n} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '9px 14px', background: '#F7FAFB', border: '1px solid #DCE6EA',
                    borderRadius: 9,
                  }}>
                    <span style={{ fontFamily: MONO, fontSize: 13, color: '#16232B' }}>
                      {formatarParaExibicao(n)}
                    </span>
                    <button onClick={() => setNumeros(numeros.filter((x) => x !== n))}
                      title="Remover"
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#DC2626', display: 'flex', padding: 4 }}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 240 }}>
                <CampoTelefone
                  valor={novoNumero}
                  onChange={(canonico, valido) => { setNovoNumero(canonico); setNovoValido(valido) }}
                  rotulo="Adicionar número para teste"
                />
              </div>
              <button onClick={adicionarNumero} disabled={!novoValido}
                style={{ ...botao(novoValido ? MARCA : '#B8CBD3'), cursor: novoValido ? 'pointer' : 'not-allowed' }}>
                <Plus size={14} /> Adicionar
              </button>
            </div>
            <p style={{ ...legenda, fontSize: 12, marginTop: 10 }}>
              Somente os números cadastrados recebem respostas durante o teste.
            </p>
          </>
        )}

        {!modoTeste && (
          <Aviso>
            <strong>Sem o modo de teste, o agente responde a qualquer pessoa</strong> que mandar
            mensagem para o WhatsApp da empresa.
          </Aviso>
        )}
      </div>

      {/* ---------------- 5. Excluir contato e histórico ----------------
          Por último, de propósito: nada aqui passa por "Salvar", e ninguém
          deve topar com isso a caminho de outra coisa. */}
      <ApagarPessoa />

      {/* ---------------- Salvar ----------------

          NO FIM DE TUDO, E GRUDADO NO RODAPÉ ENQUANTO HOUVER PENDÊNCIA.

          Ele morava no meio da página, do tamanho do "Adicionar" de um número
          de teste: quem trocasse o modelo lá em cima e não rolasse até ele
          saía da página achando que tinha trocado. Nada dizia o contrário —
          a tela já mostrava o valor novo, porque o estado local muda na hora.

          `position: sticky` com `bottom`, e não `fixed`: fixo precisaria saber
          onde a barra lateral termina (e ela encolhe), e viveria dentro do
          `ModalPortal` pelo problema do `transform`. Sticky fica na coluna do
          conteúdo sozinho, e como é o ÚLTIMO elemento, ele desgruda no fim da
          rolagem em vez de dar salto.

          E ele não é um card: é uma barra, com sombra. A forma diferente é o
          que diz "isto é da página inteira" — senão, colado embaixo de
          "Apagar uma pessoa", pareceria salvar aquilo. */}
      <div style={{
        position: alterado ? 'sticky' : 'static',
        bottom: celular ? 10 : 16, zIndex: 5,
        display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
        padding: celular ? '14px' : '16px 20px', borderRadius: 14,
        background: alterado ? MARCA_SUAVE : '#fff',
        border: `1px solid ${alterado ? MARCA : '#DCE6EA'}`,
        boxShadow: alterado ? '0 6px 20px rgba(22, 35, 43, 0.13)' : 'none',
        transition: 'background 0.2s, border-color 0.2s, box-shadow 0.2s',
      }}>
        <button
          onClick={salvar}
          disabled={salvando || !alterado}
          style={{
            ...botaoGrande(salvo ? '#1A7A48' : alterado ? MARCA : '#B8CBD3'),
            cursor: salvando || !alterado ? 'default' : 'pointer',
          }}
        >
          {salvo ? <Check size={17} /> : <Save size={17} />}
          {salvo ? 'Salvo!' : salvando ? 'Salvando...' : 'Salvar'}
        </button>

        <div style={{ minWidth: 0, flex: 1 }}>
          {alterado ? (
            <>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 7,
                fontSize: 13.5, fontWeight: 700, color: MARCA,
              }}>
                <CircleAlert size={15} style={{ flexShrink: 0 }} />
                Você mudou {listar(alteracoes)}, e ainda não salvou.
              </div>
              <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 3, lineHeight: 1.55 }}>
                Enquanto não clicar em Salvar, o agente continua atendendo do jeito
                antigo. Sair da página agora perde a alteração.
              </div>
            </>
          ) : (
            <>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 7,
                fontSize: 13.5, fontWeight: 700, color: '#16232B',
              }}>
                <Check size={15} color="#1A7A48" style={{ flexShrink: 0 }} />
                Tudo salvo.
              </div>
              <div style={{ fontSize: 12.5, color: '#6B818C', marginTop: 3, lineHeight: 1.55 }}>
                Este botão vale para o modelo, o modo de teste e os números. Ativar, desativar
                e excluir um contato valem no clique, sem passar por aqui.
              </div>
            </>
          )}
          <Erro texto={erro} />
        </div>
      </div>
      </>)}
    </div>
  )
}
