import { createContext, useContext, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react'

/**
 * Thay `react-router-dom` cho phần giao diện chép từ Web. Đường dẫn vẫn là đường của Web (`/campaigns?campaign=1`…); App dịch
 * sang màn của Desktop (`openAssistantPath` trong AkaAssistantHost). Đường Desktop không có thì mở trang Web trong trình duyệt.
 */
export type AssistantNavigate = (path: string, options?: { replace?: boolean }) => void

const NavigationContext = createContext<AssistantNavigate>(() => undefined)

export function AssistantNavigationProvider({ navigate, children }: { navigate: AssistantNavigate; children: ReactNode }) {
  return <NavigationContext.Provider value={navigate}>{children}</NavigationContext.Provider>
}

export function useNavigate(): AssistantNavigate {
  return useContext(NavigationContext)
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string; children?: ReactNode }

export function Link({ to, onClick, children, ...rest }: LinkProps) {
  const navigate = useNavigate()
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented) return
    event.preventDefault()
    navigate(to)
  }
  return <a href="#" {...rest} onClick={open}>{children}</a>
}
