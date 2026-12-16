import React, { useState } from 'react'
import { KeyRound, ShieldCheck, ExternalLink, Trash2, Check, CircleCheck } from 'lucide-react'
import ConfirmDeleteModal from './ConfirmDeleteModal'
import { useCelular } from '../lib/tela'
import {
  FORNECEDORES, ORDEM_FORNECEDORES, salvarChaveIA, removerChaveIA,
  type EstadoChave, type EstadoChaves, type FornecedorIA,
} from '../lib/modelosIA'
import { MARCA } from '../lib/marca'

/**
 * Aba "Chaves de IA" da página da Atendente de IA.
 *
 * Um cartão por fornecedor do catálogo (`FORNECEDORES`): o estado da chave, os
 * 4 últimos caracteres, um campo para cadastrar ou trocar, e os links de onde
 * pegar a chave e onde pôr o teto de gasto.
 *
 * ── A CHAVE SÓ VAI, NUNCA VOLTA ─────────────────────────────────────────────
 *
 * O campo manda a chave uma vez para a Edge Function, que testa no fornecedor e
 * guarda no Vault (migração 0035). Depois de salvar, o campo é limpo: a chave
 * não fica nem no estado desta tela. O que volta do servidor é se existe, de
 * onde vem e os 4 últimos caracteres — o bastante para conferir com o painel
 * do fornecedor, e nada que sirva para gastar na conta de ninguém.
 *
 * Por isso não existe "mostrar a chave": para trocar, cola-se uma nova.
 */

const FONTE = "'Plus Jakarta Sans', sans-serif"
const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"

/**
 * Para que serve cada chave, nas palavras da tela (texto do Afonso, 27/10/2026).
 *
 * Mora aqui, e não no `libera` de `modelosIA.ts`, porque é copy desta aba: o
 * catálogo segue com a frase técnica, e fornecedor sem entrada aqui (o
 * OpenRouter, quando entrar) cai no `libera` dele.
 *
 * A OpenAI é **necessária** mesmo com um Claude respondendo: é ela que ouve os
 * áudios e descreve as fotos. A Anthropic é **opcional** — e dizer isso com
 * todas as letras é o que impede alguém de achar que precisa das duas.
 */
const DESCRICAO: Partial<Record<FornecedorIA, string>> = {
  openai: 'Necessária para usar os modelos GPT e permitir que a atendente interprete áudios e imagens.',
  anthropic: 'Opcional. Cadastre uma chave para habilitar os modelos Claude na sua atendente de IA.',
  openrouter: 'Opcional. Uma chave só para modelos de várias empresas: GPT, Claude, Gemini, DeepSeek, Qwen, Mistral e Grok. Sem a chave da OpenAI, é ela que interpreta as imagens.',
}

function dataCurta(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/**
 * Verde: na tela. Azul: a antiga, do terminal — vale, mas não se troca daqui.
 * Laranja: não configurada. "Não configurada", e não "Sem chave": para a
 * Anthropic, que é opcional, "sem chave" soava como pendência.
 */
function Etiqueta({ estado }: { estado: EstadoChave | null }) {
  const [texto, fundo, cor, borda] = !estado
    ? ['Conferindo…', '#F7FAFB', '#6B818C', '#DCE6EA']
    : estado.origem === 'tela'
      ? ['Chave cadastrada', '#E8F8EF', '#1A7A48', '#BFE8D0']
      : estado.origem === 'secret'
        ? ['Chave antiga, do terminal', '#EFF6FF', '#1D4ED8', '#BFDBFE']
        : ['Não configurada', '#FFF7ED', '#C2410C', '#FED7AA']
  return (
    <span style={{
      fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999,
      background: fundo, color: cor, border: `1px solid ${borda}`, whiteSpace: 'nowrap',
    }}>{texto}</span>
  )
}

function Link({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5,
      color: MARCA, fontWeight: 600, textDecoration: 'none',
    }}>
      {children} <ExternalLink size={12} />
    </a>
  )
}

interface CartaoProps {
  fornecedor: FornecedorIA
  estado: EstadoChave | null
  onAtualizar: (novo: EstadoChaves) => void
}

function CartaoChave({ fornecedor, estado, onAtualizar }: CartaoProps) {
  const celular = useCelular()
  const info = FORNECEDORES[fornecedor]
  const [chave, setChave] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [salvou, setSalvou] = useState(false)
  const [confirmarRemocao, setConfirmarRemocao] = useState(false)
  const [removendo, setRemovendo] = useState(false)
  const [erroRemocao, setErroRemocao] = useState('')

  async function salvar() {
    if (!chave.trim() || salvando) return
    setSalvando(true)
    setErro('')
    setSalvou(false)
    const r = await salvarChaveIA(fornecedor, chave)
    setSalvando(false)
    // Certo ou errado, o campo esvazia só no certo: no erro a pessoa quer
    // corrigir o que colou, e não colar de novo do zero.
    if (!r.ok) { setErro(r.mensagem); return }
    setChave('')
    setSalvou(true)
    onAtualizar(r.estado)
  }

  async function remover() {
    setRemovendo(true)
    setErroRemocao('')
    const r = await removerChaveIA(fornecedor)
    setRemovendo(false)
    if (!r.ok) { setErroRemocao(r.mensagem); return }
    setConfirmarRemocao(false)
    setSalvou(false)
    onAtualizar(r.estado)
  }

  const temNaTela = estado?.origem === 'tela'
  // "Anthropic (Claude)" → "Anthropic", para caber na frase do campo.
  const nomeCurto = info.nome.split(' (')[0]

  return (
    <div style={{
      background: '#fff', borderRadius: 14, border: '1px solid #DCE6EA',
      padding: celular ? '18px 16px' : '22px 26px', marginBottom: 16,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <KeyRound size={17} color={MARCA} />
        <span style={{ fontSize: 14, fontWeight: 700, color: '#16232B' }}>{info.nome}</span>
        <Etiqueta estado={estado} />
      </div>
      <p style={{ fontSize: 12.5, color: '#6B818C', margin: '6px 0 0', lineHeight: 1.6 }}>
        {DESCRICAO[fornecedor] ?? info.libera}
      </p>

      {/* A identificação da chave que está valendo. */}
      {estado?.tem && (
        <div style={{ marginTop: 14, fontSize: 12.5, color: '#3D5560', lineHeight: 1.6 }}>
          {estado.final && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#16232B' }}>
              <CircleCheck size={15} style={{ color: '#1A7A48', flexShrink: 0 }} />
              <span>Chave terminada em <code style={{ fontFamily: MONO, fontWeight: 700 }}>…{estado.final}</code></span>
            </div>
          )}
          <div style={{ color: '#6B818C', marginTop: 2, paddingLeft: estado.final ? 22 : 0 }}>
            {temNaTela
              ? <>Cadastrada{estado.atualizadaEm ? ` em ${dataCurta(estado.atualizadaEm)}` : ''}</>
              : <>Vem da secret <code style={{ fontFamily: MONO }}>{info.secret}</code>, posta pelo terminal na instalação. Cadastrar uma aqui passa a valer no lugar dela.</>}
          </div>
        </div>
      )}

      {/* O campo. `password` para a chave não ficar à vista de quem passa
          atrás da cadeira, e sem preenchimento automático: o navegador não
          deve oferecer guardar isto como se fosse senha de site. */}
      <div style={{ marginTop: 16 }}>
        <label style={{ fontSize: 13, fontWeight: 700, color: '#16232B' }}>
          {estado?.tem ? 'Substituir chave' : 'Cadastrar chave de API'}
        </label>
        <input
          type="password"
          value={chave}
          onChange={(e) => { setChave(e.target.value); setErro(''); setSalvou(false) }}
          onKeyDown={(e) => { if (e.key === 'Enter') void salvar() }}
          placeholder={estado?.tem ? 'Cole sua nova chave de API' : `Cole sua chave de API da ${nomeCurto}`}
          autoComplete="new-password"
          spellCheck={false}
          name={`chave-${fornecedor}`}
          style={{
            display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 8,
            padding: '10px 12px', borderRadius: 9,
            border: `1px solid ${erro ? '#FECACA' : '#DCE6EA'}`, fontFamily: MONO,
            fontSize: 13, color: '#16232B', outline: 'none', background: '#fff',
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
          <button
            onClick={() => { void salvar() }}
            disabled={!chave.trim() || salvando}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              width: celular ? '100%' : 'auto',
              padding: '9px 18px', borderRadius: 9, border: 'none',
              background: !chave.trim() || salvando ? '#B7C7CE' : MARCA, color: '#fff',
              cursor: !chave.trim() || salvando ? 'not-allowed' : 'pointer',
              fontSize: 13, fontWeight: 600, fontFamily: FONTE, whiteSpace: 'nowrap',
            }}
          >
            {salvando ? `Conferindo com a ${nomeCurto}…` : 'Salvar chave'}
          </button>
        </div>

        {erro && (
          <div style={{
            padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA',
            borderRadius: 9, fontSize: 12.5, color: '#DC2626', marginTop: 10, lineHeight: 1.5,
          }}>{erro}</div>
        )}
        {salvou && (
          <div style={{
            display: 'flex', gap: 6, alignItems: 'center', marginTop: 10,
            fontSize: 12.5, color: '#1A7A48',
          }}>
            <Check size={14} /> A {info.nome} aceitou a chave, e ela está guardada. Vale em até 1 minuto.
          </div>
        )}
      </div>

      <div style={{
        display: 'flex', alignItems: 'center', gap: celular ? 12 : 18, flexWrap: 'wrap',
        marginTop: 16, paddingTop: 14, borderTop: '1px solid #EDF2F4',
      }}>
        <Link href={info.ondePegar}>Obter chave</Link>
        <Link href={info.ondeLimitar}>Limitar gastos</Link>
        {/* Só a chave cadastrada pela tela sai pela tela; a da secret, não. */}
        {temNaTela && (
          <button
            onClick={() => { setErroRemocao(''); setConfirmarRemocao(true) }}
            style={{
              marginLeft: celular ? 0 : 'auto', display: 'inline-flex', alignItems: 'center',
              gap: 5, background: 'none', border: 'none', cursor: 'pointer', padding: 0,
              fontSize: 12.5, color: '#DC2626', fontWeight: 600, fontFamily: FONTE,
            }}
          >
            <Trash2 size={13} /> Remover chave
          </button>
        )}
      </div>

      {confirmarRemocao && (
        <ConfirmDeleteModal
          itemName={info.nome}
          title="Remover a chave?"
          message={
            <>
              A chave da <strong>{info.nome}</strong> sai do sistema. Se houver a chave antiga
              do terminal (<code style={{ fontFamily: MONO }}>{info.secret}</code>), ela volta a
              valer; se não houver, os modelos da {info.nome} param de responder.
            </>
          }
          confirmLabel="Remover"
          loadingLabel="Removendo..."
          loading={removendo}
          error={erroRemocao}
          onConfirm={() => { void remover() }}
          onClose={() => setConfirmarRemocao(false)}
        />
      )}
    </div>
  )
}

interface Props {
  estado: EstadoChaves | null
  onAtualizar: (novo: EstadoChaves) => void
}

export default function AbaChavesIA({ estado, onAtualizar }: Props) {
  const celular = useCelular()

  return (
    <div>
      {/* O que acontece com a chave, dito uma vez, no topo. É a pergunta que
          quem cola uma chave de pagamento numa tela faz primeiro.

          Só segurança, de propósito: a recomendação de teto de gasto saiu
          daqui e mora no link "Limitar gastos" de cada cartão, que é onde a
          pessoa age. Misturadas, uma diluía a outra. */}
      <div style={{
        display: 'flex', gap: 12, alignItems: 'flex-start',
        padding: celular ? '14px 14px' : '16px 20px', marginBottom: 16,
        background: '#F7FAFB', border: '1px solid #DCE6EA', borderRadius: 14,
      }}>
        <ShieldCheck size={20} style={{ color: '#1A7A48', flexShrink: 0, marginTop: 1 }} />
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: '#16232B' }}>Suas chaves estão protegidas</div>
          <div style={{ fontSize: 12.5, color: '#3D5560', lineHeight: 1.6, marginTop: 3 }}>
            As chaves são armazenadas de forma criptografada e não podem ser visualizadas
            após o cadastro. Para substituí-las, basta cadastrar uma nova.
          </div>
        </div>
      </div>

      {ORDEM_FORNECEDORES.map((f) => (
        <CartaoChave
          key={f}
          fornecedor={f}
          estado={estado ? estado[f] : null}
          onAtualizar={onAtualizar}
        />
      ))}
    </div>
  )
}
