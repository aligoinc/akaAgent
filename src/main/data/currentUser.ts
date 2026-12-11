import { AsyncLocalStorage } from 'node:async_hooks'
import { AuthUser } from '../../shared/types'
import { desktopSession, isTrustedServerSupabaseConfigured } from './supabaseClient'

let _currentUser: AuthUser | null = null
const currentUserStorage = new AsyncLocalStorage<AuthUser>()

/**
 * Login credentials are process-only runtime state. They must never be added
 * to AuthUser because that object is returned to the renderer.
 */
export interface ProcessAuthCredentials {
  username: string
  password: string
}

let _currentUserCredentials: ProcessAuthCredentials | null = null

const sessionChangeListeners = new Set<() => void>()
export function onCurrentUserSessionChanged(listener: () => void): () => void {
  sessionChangeListeners.add(listener)
  return () => sessionChangeListeners.delete(listener)
}
function notifySessionChanged(): void {
  for (const listener of sessionChangeListeners) listener()
}

export function setCurrentUser(user: AuthUser | null): void {
  if (!isTrustedServerSupabaseConfigured() && (!user || !desktopSession.matches(user.staffId, user.organizationId))) {
    desktopSession.clear()
  }
  if (user && _currentUser && user.staffId === _currentUser.staffId &&
    user.organizationId === _currentUser.organizationId && user.chatWebEnabledAtLogin === undefined) {
    // Repository refreshes may return a new AuthUser without desktop-only fields.
    user.chatWebEnabledAtLogin = _currentUser.chatWebEnabledAtLogin
    user.chatWebSessionId = _currentUser.chatWebSessionId
  }
  if (user && _currentUser && user.staffId === _currentUser.staffId && user.organizationId === _currentUser.organizationId &&
    user.webScanEnabled === undefined) {
    // Vòng kiểm phiên dựng lại AuthUser từ gói: cờ quét data website chốt lúc đăng nhập giữ nguyên.
    user.webScanEnabled = _currentUser.webScanEnabled
    user.webScanLimits = _currentUser.webScanLimits
    user.webPostEnabled = _currentUser.webPostEnabled
    user.webPostLimits = _currentUser.webPostLimits
    user.webPostAutoPost = _currentUser.webPostAutoPost
    user.tiktokEnabled = _currentUser.tiktokEnabled
    user.tiktokLimits = _currentUser.tiktokLimits
  }
  if (
    !user ||
    (_currentUser && (
      _currentUser.staffId !== user.staffId ||
      _currentUser.organizationId !== user.organizationId
    ))
  ) {
    _currentUserCredentials = null
    notifySessionChanged()
  }
  _currentUser = user
}

export function getCurrentUser(): AuthUser | null {
  return currentUserStorage.getStore() ?? _currentUser
}

export function requireCurrentUser(): AuthUser {
  const currentUser = getCurrentUser()
  if (!currentUser) {
    throw new Error('Chưa đăng nhập. Vui lòng đăng nhập trước khi thao tác dữ liệu.')
  }
  return currentUser
}

export function setCurrentUserCredentials(credentials: ProcessAuthCredentials | null): void {
  notifySessionChanged()
  if (!credentials) {
    _currentUserCredentials = null
    return
  }
  const username = String(credentials.username || '').trim()
  const password = String(credentials.password || '')
  _currentUserCredentials = username && password ? { username, password } : null
}

export function getCurrentUserCredentials(): ProcessAuthCredentials | null {
  return _currentUserCredentials
}

export function requireCurrentUserCredentials(): ProcessAuthCredentials {
  const credentials = getCurrentUserCredentials()
  if (!credentials) {
    throw new Error('Phiên xác thực tự động hóa không còn hợp lệ. Vui lòng đăng nhập lại.')
  }
  return credentials
}

/**
 * Run an operation with an isolated current user. AsyncLocalStorage keeps the
 * user across awaited work while desktop callers can continue using the
 * process-wide setCurrentUser/getCurrentUser fallback.
 */
export function runWithCurrentUser<T>(user: AuthUser, operation: () => T): T {
  return currentUserStorage.run(user, operation)
}

export function isZaloServerUser(
  user: Pick<AuthUser, 'isZaloServer'> | null | undefined
): boolean {
  return user?.isZaloServer === true
}

export function isZaloShowWebUser(
  user: Pick<AuthUser, 'isZaloShowWeb'> | null | undefined
): boolean {
  return user?.isZaloShowWeb === true
}

export function isCurrentUserZaloShowWeb(): boolean {
  return isZaloShowWebUser(getCurrentUser())
}

export function isCurrentUserZaloServerEnabled(): boolean {
  return isZaloServerUser(getCurrentUser())
}
