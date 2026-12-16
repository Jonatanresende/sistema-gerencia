import { Navigate, Outlet } from 'react-router-dom'
import { useFuncao } from '../lib/permissoes'
import { MARCA_SUAVE, MARCA } from '../lib/marca'

/**
 * A página Administração (as abas Atendente de IA, WhatsApp, Gastos de IA,
 * Usuários e Logs) e os endereços antigos delas — só para administrador
 * (0038). A atendente que digitar o endereço volta para o Dashboard.
 *
 * Isto é a porta da TELA. A do dado é outra: as rotas dessas páginas na Edge
 * Function respondem 403 a quem não é administrador, e as tabelas delas
 * recusam a escrita pelas políticas da 0038.
 *
 * Enquanto a função carrega, a roda — e não a página: abrir a página e
 * expulsar meio segundo depois mostraria à atendente o que ela não deve ver.
 */
export default function RotaDeAdministrador() {
  const funcao = useFuncao()

  if (funcao === null) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <div style={{ width: 28, height: 28, border: `3px solid ${MARCA_SUAVE}`, borderTopColor: MARCA, borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    )
  }

  return funcao === 'administrador' ? <Outlet /> : <Navigate to="/" replace />
}
