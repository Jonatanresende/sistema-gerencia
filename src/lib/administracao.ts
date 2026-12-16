import { useOutletContext } from 'react-router-dom'

/** O que a página Administração (`pages/Administracao.tsx`) entrega às abas. */
export interface ContextoDaAdministracao {
  /** A aba avisa se tem alteração não salva: trocar de aba a desmontaria. */
  marcarAlterado: (alterado: boolean) => void
}

export function useAdministracao() {
  return useOutletContext<ContextoDaAdministracao>()
}
