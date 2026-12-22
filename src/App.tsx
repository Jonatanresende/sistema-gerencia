import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import CRM from './pages/CRM'
import Conversas from './pages/Conversas'
import WhatsApp from './pages/WhatsApp'
import Agenda from './pages/Agenda'
import Profissionais from './pages/Profissionais'
import Leads from './pages/Leads'
import Clientes from './pages/Clientes'
import LeadDetail from './pages/LeadDetail'
import Configuracoes from './pages/Configuracoes'
import Procedimentos from './pages/Procedimentos'
import SecretariaIA from './pages/SecretariaIA'
import GastosIA from './pages/GastosIA'
import Usuarios from './pages/Usuarios'
import RegistroAtividades from './pages/RegistroAtividades'
import Prospeccao from './pages/Prospeccao'
import Administracao from './pages/Administracao'
import RotaDeAdministrador from './components/RotaDeAdministrador'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/crm" element={<CRM />} />
            <Route path="/prospeccao" element={<Prospeccao />} />
            <Route path="/conversas" element={<Conversas />} />
            <Route path="/agenda" element={<Agenda />} />
            <Route path="/profissionais" element={<Profissionais />} />
            <Route path="/servicos" element={<Procedimentos />} />
            <Route element={<RotaDeAdministrador />}>
              <Route path="/administracao" element={<Administracao />}>
                <Route index element={<Navigate to="atendente-ia" replace />} />
                <Route path="atendente-ia" element={<SecretariaIA />} />
                <Route path="whatsapp" element={<WhatsApp />} />
                <Route path="gastos-ia" element={<GastosIA />} />
                <Route path="usuarios" element={<Usuarios />} />
                <Route path="logs" element={<RegistroAtividades />} />
              </Route>
              {/* Os endereços de antes da página Administração: favoritos e
                  links antigos caem na aba certa. */}
              <Route path="/atendente-ia" element={<Navigate to="/administracao/atendente-ia" replace />} />
              <Route path="/whatsapp" element={<Navigate to="/administracao/whatsapp" replace />} />
              <Route path="/gastos-ia" element={<Navigate to="/administracao/gastos-ia" replace />} />
              <Route path="/usuarios" element={<Navigate to="/administracao/usuarios" replace />} />
              <Route path="/registro" element={<Navigate to="/administracao/logs" replace />} />
            </Route>
            <Route path="/leads" element={<Leads />} />
            <Route path="/clientes" element={<Clientes />} />
            <Route path="/leads/:id" element={<LeadDetail />} />
            <Route path="/configuracoes" element={<Configuracoes />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
