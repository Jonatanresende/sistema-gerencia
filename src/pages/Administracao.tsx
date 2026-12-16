import { useCallback, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Bot, Smartphone, CircleDollarSign, UsersRound, History } from 'lucide-react'
import ConfirmDeleteModal from '../components/ConfirmDeleteModal'
import { AGENTE_PAGINA } from '../lib/agente'
import { useTela, respiroDaPagina } from '../lib/tela'
import { MARCA } from '../lib/marca'
import type { ContextoDaAdministracao } from '../lib/administracao'

const FONTE = "'Plus Jakarta Sans', sans-serif"

/**
 * A página do sistema: tudo o que só o administrador vê, numa página com
 * abas, aberta pelo menu do nome. Cada aba é uma rota (`/administracao/...`):
 * o F5 e o botão voltar ficam na aba, e os endereços antigos (`/whatsapp`,
 * `/atendente-ia`...) redirecionam para cá — ver `App.tsx`.
 *
 * Não muda a segurança: a página inteira fica dentro do `RotaDeAdministrador`,
 * e cada aba continua guardada pelo banco (0038) e pela Edge Function.
 *
 * Cada aba é montada só quando aberta, então só busca os dados dela.
 */
const ABAS = [
  { to: 'atendente-ia', rotulo: AGENTE_PAGINA, Icone: Bot },
  { to: 'whatsapp', rotulo: 'WhatsApp', Icone: Smartphone },
  { to: 'gastos-ia', rotulo: 'Gastos de IA', Icone: CircleDollarSign },
  { to: 'usuarios', rotulo: 'Usuários', Icone: UsersRound },
  { to: 'logs', rotulo: 'Logs', Icone: History },
] as const

export default function Administracao() {
  const tela = useTela()
  const celular = tela === 'celular'
  const navigate = useNavigate()
  const { pathname } = useLocation()

  // Ref, e não estado: a página não redesenha a cada tecla da aba Atendente.
  // Só é lida no clique de outra aba.
  const alterado = useRef(false)
  const marcarAlterado = useCallback((a: boolean) => { alterado.current = a }, [])
  const [destino, setDestino] = useState<string | null>(null)

  return (
    <div style={{ padding: respiroDaPagina(tela), maxWidth: 1000, margin: '0 auto', fontFamily: FONTE }}>

      <div className="fade-in-1" style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: '#16232B', margin: 0 }}>Administração</h1>
        <p style={{ fontSize: 13, color: '#6B818C', marginTop: 4 }}>
          A atendente de IA, os números, os gastos, quem entra no sistema e o que cada um fez.
        </p>
      </div>

      {/* Mesmo desenho das abas de Configurações. No celular a barra rola
          para o lado: cinco abas não cabem em 375. */}
      <div className="fade-in-2" style={{
        display: 'flex', gap: 4, marginBottom: 22, borderBottom: '1px solid #DCE6EA',
        overflowX: 'auto',
      }}>
        {ABAS.map(({ to, rotulo, Icone }) => (
          <NavLink
            key={to}
            to={to}
            onClick={(e) => {
              const aqui = pathname.startsWith(`/administracao/${to}`)
              if (!aqui && alterado.current) { e.preventDefault(); setDestino(to) }
            }}
            style={({ isActive }) => ({
              display: 'flex', alignItems: 'center', gap: 7,
              padding: celular ? '10px 12px' : '10px 18px',
              fontSize: 13.5, whiteSpace: 'nowrap', textDecoration: 'none',
              fontWeight: isActive ? 700 : 500, color: isActive ? MARCA : '#6B818C',
              borderBottom: isActive ? `2px solid ${MARCA}` : '2px solid transparent',
              transition: 'color 0.15s', marginBottom: -1,
            })}
          >
            <Icone size={15} /> {rotulo}
          </NavLink>
        ))}
      </div>

      <div className="fade-in-3">
        <Outlet context={{ marcarAlterado } satisfies ContextoDaAdministracao} />
      </div>

      {destino && (
        <ConfirmDeleteModal
          itemName=""
          title="Alterações não salvas"
          message={<>Você mexeu na {AGENTE_PAGINA} e não salvou. Se sair agora, essas alterações se perdem.</>}
          confirmLabel="Sair sem salvar"
          onClose={() => setDestino(null)}
          onConfirm={() => {
            alterado.current = false
            navigate(`/administracao/${destino}`)
            setDestino(null)
          }}
        />
      )}
    </div>
  )
}
