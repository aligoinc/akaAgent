import { useState, useEffect, useRef, useCallback } from 'react'
import { ArrowLeft, ArrowRight, RefreshCw } from 'lucide-react'
import { useCampaignStore } from '../stores/campaignStore'
import { useShallow } from 'zustand/react/shallow'
import { AutoAccount } from '../../../shared/types'
import { mergeBrowserPreview, type BrowserPreview } from '../../../shared/browserPreview'
import { getAccountPlatformLabel, isZaloWebAccount } from '../utils/accountLabels'
import { LISTING_SITE_HOME_URLS } from '../../../shared/listingPost'

const PLATFORM_URLS: Record<string, string> = {
  facebook: 'https://www.facebook.com',
  zalo: 'https://chat.zalo.me',
  tiktok: 'https://www.tiktok.com',
  shopee: 'https://banhang.shopee.vn',
  instagram: 'https://www.instagram.com',
}
const ALWAYS_BROWSERLESS_PLATFORMS = new Set(['email', 'sms'])
// Tài khoản Website (quét data website): trang không có ô địa chỉ, nên trang đầu là danh sách link tới ba trang để khách đăng nhập batdongsan
// hoặc qua bước kiểm tra của trang (không tải trang nào lúc mở app).
const WEB_ACCOUNT_HOME = 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html lang="vi"><head><meta charset="utf-8">
<title>Tài khoản Website</title><style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;margin:48px auto;padding:0 16px;color:#1f2937}
a{display:block;margin:10px 0;padding:12px 14px;border:1px solid #d1d5db;border-radius:8px;color:#1d4ed8;text-decoration:none}a:hover{background:#eff6ff}
p{color:#4b5563;line-height:1.5}</style></head><body><h2>Tài khoản Website</h2>
<p>Trình duyệt này dùng chung với chiến dịch Tìm data. Đăng nhập batdongsan.com.vn ở đây để lấy được SĐT của Batdongsan.</p>
<a href="https://batdongsan.com.vn/">batdongsan.com.vn</a><a href="https://www.nhatot.com/">nhatot.com</a><a href="https://www.yellowpages.vn/">yellowpages.vn (Trang Vàng)</a>
</body></html>`)

export interface BrowserOpenRequest {
  requestId: number
  accountId: number
  reloadAfterOpen?: boolean
  /** Open this https page in the account tab instead of the platform home page. */
  openUrl?: string
}

function getRequestedOpenUrl(request: BrowserOpenRequest): string | null {
  try {
    const url = new URL(String(request.openUrl || ''))
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

interface BrowserPageProps {
  openRequest?: BrowserOpenRequest | null
  onRequestHandled?: (requestId: number) => void
}

export default function BrowserPage({ openRequest, onRequestHandled }: BrowserPageProps) {
  const { accounts, loadingAccounts, loadAccounts } = useCampaignStore(useShallow(state => ({ accounts: state.accounts, loadingAccounts: state.loadingAccounts, loadAccounts: state.loadAccounts })))
  const [activeAccountId, setActiveAccountId] = useState<number | null>(null)
  const [preparedProxyByAccountId, setPreparedProxyByAccountId] = useState<Map<number, number | null>>(new Map())
  const [accountsLoadAttempted, setAccountsLoadAttempted] = useState(false)
  const [pendingOpenRequest, setPendingOpenRequest] = useState<BrowserOpenRequest | null>(null)
  const [webviewReadyVersion, setWebviewReadyVersion] = useState(0)
  const [navigationStateByAccountId, setNavigationStateByAccountId] = useState<Map<number, {
    canGoBack: boolean
    canGoForward: boolean
  }>>(new Map())
  const [backgroundPreviews, setBackgroundPreviews] = useState<Map<number, BrowserPreview>>(new Map())
  const webviewRefs = useRef<Map<number, Electron.WebviewTag>>(new Map())
  const webviewDomReadyHandlers = useRef<Map<number, EventListener>>(new Map())
  const webviewNavigationHandlers = useRef<Map<number, EventListener>>(new Map())
  const registeredIds = useRef<Set<number>>(new Set())
  const initializationPromises = useRef<Map<number, Promise<boolean>>>(new Map())
  const preparingSessionKeys = useRef<Set<string>>(new Set())

  // Filter out disabled and API-only platforms - they don't get browser tabs/profiles.
  const browserAccounts = accounts.filter(account => (
    account.isActive
    && !ALWAYS_BROWSERLESS_PLATFORMS.has(account.flatformType)
    && (account.flatformType !== 'zalo' || isZaloWebAccount(account))
  ))

  // Load accounts on mount
  useEffect(() => {
    let cancelled = false
    loadAccounts()
      .finally(() => {
        if (!cancelled) setAccountsLoadAttempted(true)
      })
    return () => {
      cancelled = true
    }
  }, [loadAccounts])

  // Auto-select first account
  useEffect(() => {
    if (browserAccounts.length > 0 && activeAccountId === null) {
      setActiveAccountId(browserAccounts[0].id)
    }
  }, [browserAccounts, activeAccountId])

  useEffect(() => {
    if (activeAccountId !== null && !browserAccounts.some(account => account.id === activeAccountId)) {
      setActiveAccountId(browserAccounts[0]?.id ?? null)
    }
  }, [browserAccounts, activeAccountId])

  const markAccountPrepared = useCallback((accountId: number, proxyId: number | null) => {
    setPreparedProxyByAccountId(prev => {
      const next = new Map(prev)
      next.set(accountId, proxyId)
      return next
    })
  }, [])

  const prepareAccountSession = useCallback(async (account: AutoAccount) => {
    const proxyKey = account.proxyId ?? null

    if (!window.electronAPI?.prepareAccountBrowserSession) {
      markAccountPrepared(account.id, proxyKey)
      return
    }

    await window.electronAPI.prepareAccountBrowserSession(account.id)
    markAccountPrepared(account.id, proxyKey)
  }, [markAccountPrepared])

  useEffect(() => {
    let cancelled = false

    browserAccounts.forEach(account => {
      const proxyKey = account.proxyId ?? null
      if (webviewRefs.current.has(account.id)) return
      if (preparedProxyByAccountId.get(account.id) === proxyKey) return

      const prepareKey = `${account.id}:${proxyKey ?? 'none'}`
      if (preparingSessionKeys.current.has(prepareKey)) return
      preparingSessionKeys.current.add(prepareKey)

      prepareAccountSession(account)
        .catch(err => {
          console.error('Failed to prepare browser session:', err)
          if (!cancelled) markAccountPrepared(account.id, proxyKey)
        })
        .finally(() => {
          preparingSessionKeys.current.delete(prepareKey)
        })
    })

    return () => {
      cancelled = true
    }
  }, [browserAccounts, preparedProxyByAccountId, prepareAccountSession, markAccountPrepared])

  // Stage open requests from AccountPanel until the target webview is truly mounted.
  useEffect(() => {
    if (openRequest) {
      setPendingOpenRequest(openRequest)
    }
  }, [openRequest])

  // Background/offscreen campaign runs stream previews here so users can observe
  // without the app forcing focus or relying on minimized webview painting.
  useEffect(() => {
    if (!window.electronAPI?.onCampaignBrowserPreview) return
    return window.electronAPI.onCampaignBrowserPreview((preview) => {
      setBackgroundPreviews(prev => {
        const next = new Map(prev)
        next.set(preview.accountId, mergeBrowserPreview(next.get(preview.accountId), preview))
        return next
      })
    })
  }, [])

  // Unregister webviews for accounts that are no longer browser-capable.
  useEffect(() => {
    const browserAccountIds = new Set(browserAccounts.map(account => account.id))
    Array.from(registeredIds.current).forEach((accountId) => {
      if (!browserAccountIds.has(accountId)) {
        const wv = webviewRefs.current.get(accountId)
        const domReadyHandler = webviewDomReadyHandlers.current.get(accountId)
        const navigationHandler = webviewNavigationHandlers.current.get(accountId)
        if (wv && domReadyHandler) wv.removeEventListener('dom-ready', domReadyHandler)
        if (wv && navigationHandler) {
          wv.removeEventListener('did-navigate', navigationHandler)
          wv.removeEventListener('did-navigate-in-page', navigationHandler)
        }
        webviewRefs.current.delete(accountId)
        webviewDomReadyHandlers.current.delete(accountId)
        webviewNavigationHandlers.current.delete(accountId)
        window.electronAPI?.unregisterWebview(accountId).catch(() => {})
        registeredIds.current.delete(accountId)
      }
    })
  }, [browserAccounts])

  // Cleanup: unregister all webviews on unmount
  useEffect(() => {
    return () => {
      registeredIds.current.forEach((accountId) => {
        const wv = webviewRefs.current.get(accountId)
        const domReadyHandler = webviewDomReadyHandlers.current.get(accountId)
        const navigationHandler = webviewNavigationHandlers.current.get(accountId)
        if (wv && domReadyHandler) wv.removeEventListener('dom-ready', domReadyHandler)
        if (wv && navigationHandler) {
          wv.removeEventListener('did-navigate', navigationHandler)
          wv.removeEventListener('did-navigate-in-page', navigationHandler)
        }
        window.electronAPI?.unregisterWebview(accountId).catch(() => {})
      })
      registeredIds.current.clear()
      initializationPromises.current.clear()
      webviewDomReadyHandlers.current.clear()
      webviewNavigationHandlers.current.clear()
      webviewRefs.current.clear()
    }
  }, [])

  const getInitialUrl = (account: AutoAccount) => {
    // V738: tài khoản theo trang BĐS mở thẳng trang đó để khách tự đăng nhập.
    if (account.flatformType === 'web') return account.webSite ? LISTING_SITE_HOME_URLS[account.webSite] : WEB_ACCOUNT_HOME
    return PLATFORM_URLS[account.flatformType] || 'about:blank'
  }

  const getProfilePartition = (accountId: number) => {
    return `persist:account_${accountId}`
  }

  const markRequestHandled = useCallback((requestId: number) => {
    setPendingOpenRequest(prev => prev?.requestId === requestId ? null : prev)
    onRequestHandled?.(requestId)
  }, [onRequestHandled])

  const registerWebviewNow = useCallback(async (account: AutoAccount, wv: Electron.WebviewTag): Promise<boolean> => {
    try {
      const wcId = (wv as any).getWebContentsId?.()
      if (wcId && window.electronAPI) {
        const wasRegistered = registeredIds.current.has(account.id)
        // Re-register on dom-ready as well. Electron can recreate a crashed
        // renderer behind the same <webview>; main then re-arms Zalo capture.
        await window.electronAPI.registerWebview(account.id, wcId, account.flatformType)
        registeredIds.current.add(account.id)
        if (!wasRegistered) setWebviewReadyVersion(version => version + 1)
        return true
      }
    } catch (err) {
      console.error('Failed to register webview:', err)
    }
    return false
  }, [])

  const initializeWebview = useCallback((account: AutoAccount, wv: Electron.WebviewTag): Promise<boolean> => {
    const existing = initializationPromises.current.get(account.id)
    if (existing) return existing

    let initialization!: Promise<boolean>
    initialization = (async () => {
      const registered = await registerWebviewNow(account, wv)
      if (!registered) return false
      const currentUrl = String((wv as any).getURL?.() || '')
      if (!currentUrl || currentUrl === 'about:blank') {
        await wv.loadURL(getInitialUrl(account))
        // The webview starts at about:blank before its first real URL. Remove
        // that bootstrap entry so Back cannot return to blank and trigger the
        // initialization flow again (which looks like an unexpected reload).
        wv.clearHistory()
        setNavigationStateByAccountId(previous => {
          const next = new Map(previous)
          next.set(account.id, { canGoBack: false, canGoForward: false })
          return next
        })
      }
      return true
    })()
      .catch(err => {
        console.error('Failed to initialize webview:', err)
        return false
      })
      .finally(() => {
        if (initializationPromises.current.get(account.id) === initialization) {
          initializationPromises.current.delete(account.id)
        }
      })
    initializationPromises.current.set(account.id, initialization)
    return initialization
  }, [registerWebviewNow])

  const handleReload = async () => {
    if (!activeAccountId) return
    const account = browserAccounts.find(item => item.id === activeAccountId)
    if (account) {
      try {
        await prepareAccountSession(account)
      } catch (err) {
        console.error('Failed to prepare browser session before reload:', err)
      }
    }
    const wv = webviewRefs.current.get(activeAccountId)
    if (wv) wv.reload()
  }

  const updateNavigationState = useCallback((accountId: number, wv: Electron.WebviewTag) => {
    const nextState = {
      canGoBack: wv.canGoBack(),
      canGoForward: wv.canGoForward()
    }
    setNavigationStateByAccountId(previous => {
      const currentState = previous.get(accountId)
      if (
        currentState?.canGoBack === nextState.canGoBack
        && currentState.canGoForward === nextState.canGoForward
      ) {
        return previous
      }
      const next = new Map(previous)
      next.set(accountId, nextState)
      return next
    })
  }, [])

  const handleGoBack = () => {
    if (!activeAccountId) return
    const wv = webviewRefs.current.get(activeAccountId)
    if (wv?.canGoBack()) wv.goBack()
  }

  const handleGoForward = () => {
    if (!activeAccountId) return
    const wv = webviewRefs.current.get(activeAccountId)
    if (wv?.canGoForward()) wv.goForward()
  }

  const activeBackgroundPreview = activeAccountId ? backgroundPreviews.get(activeAccountId) : null
  const isBrowserSessionPrepared = (account: AutoAccount) => (
    webviewRefs.current.has(account.id) || preparedProxyByAccountId.get(account.id) === (account.proxyId ?? null)
  )
  const preparedBrowserAccounts = browserAccounts.filter(isBrowserSessionPrepared)
  const activeAccount = activeAccountId ? browserAccounts.find(account => account.id === activeAccountId) : null
  const activeAccountPreparing = Boolean(activeAccount && !isBrowserSessionPrepared(activeAccount))
  const activeNavigationState = activeAccountId ? navigationStateByAccountId.get(activeAccountId) : null
  const previewTitle = activeBackgroundPreview?.title || (activeBackgroundPreview?.context === 'contact-scan' ? 'Đang quét data nền' : 'Đang chạy nền')
  const previewDescription = activeBackgroundPreview?.context === 'contact-scan'
    ? 'Quét data đang chạy trong trình duyệt nền.'
    : activeBackgroundPreview?.context === 'web-enrichment'
      ? 'Theo dõi phiên tìm kiếm Google và lướt web của tài khoản. Hình ảnh cập nhật mỗi 2 giây.'
      : 'Automation đang chạy trong trình duyệt nền.'

  useEffect(() => {
    if (!pendingOpenRequest) return

    const account = browserAccounts.find(item => item.id === pendingOpenRequest.accountId)
    if (!account) {
      const knownAccount = accounts.some(item => item.id === pendingOpenRequest.accountId)
      if (knownAccount || (accountsLoadAttempted && !loadingAccounts)) {
        markRequestHandled(pendingOpenRequest.requestId)
      }
      return
    }

    if (activeAccountId !== account.id) {
      setActiveAccountId(account.id)
    }

    if (!isBrowserSessionPrepared(account)) return

    const wv = webviewRefs.current.get(account.id)
    if (!wv) return

    void initializeWebview(account, wv).then(initialized => {
      if (!initialized) return
      const requestedUrl = getRequestedOpenUrl(pendingOpenRequest)
      if (requestedUrl) {
        void wv.loadURL(requestedUrl).catch(err => console.error('Failed to open requested page:', err))
        return
      }
      if (!pendingOpenRequest.reloadAfterOpen) return
      wv.loadURL(getInitialUrl(account))
    })

    markRequestHandled(pendingOpenRequest.requestId)
  }, [
    activeAccountId,
    accounts,
    accountsLoadAttempted,
    browserAccounts,
    loadingAccounts,
    markRequestHandled,
    pendingOpenRequest,
    preparedProxyByAccountId,
    initializeWebview,
    webviewReadyVersion
  ])

  // Register webview with main process when it's ready
  const handleWebviewRef = useCallback((account: AutoAccount, el: any) => {
    if (!el) return
    const wv = el as Electron.WebviewTag
    const existing = webviewRefs.current.get(account.id)
    if (existing === wv) {
      void initializeWebview(account, wv)
      return
    }

    const previousHandler = webviewDomReadyHandlers.current.get(account.id)
    const previousNavigationHandler = webviewNavigationHandlers.current.get(account.id)
    if (existing && previousHandler) {
      existing.removeEventListener('dom-ready', previousHandler)
    }
    if (existing && previousNavigationHandler) {
      existing.removeEventListener('did-navigate', previousNavigationHandler)
      existing.removeEventListener('did-navigate-in-page', previousNavigationHandler)
    }

    webviewRefs.current.set(account.id, wv)
    setWebviewReadyVersion(version => version + 1)

    const onDomReady = () => {
      void initializeWebview(account, wv)
      updateNavigationState(account.id, wv)
    }
    const onNavigation = () => updateNavigationState(account.id, wv)
    webviewDomReadyHandlers.current.set(account.id, onDomReady)
    webviewNavigationHandlers.current.set(account.id, onNavigation)

    void initializeWebview(account, wv)
    wv.addEventListener('dom-ready', onDomReady)
    wv.addEventListener('did-navigate', onNavigation)
    wv.addEventListener('did-navigate-in-page', onNavigation)
  }, [initializeWebview, updateNavigationState])

  return (
    <div className="browser-page">
      {/* Browser tabs */}
      <div className="browser-tabs-bar">
        <div className="browser-tabs">
          {browserAccounts.map(account => (
            <div
              key={account.id}
              className={`browser-tab ${activeAccountId === account.id ? 'active' : ''} ${backgroundPreviews.get(account.id)?.active ? 'is-running' : ''}`}
              onClick={() => setActiveAccountId(account.id)}
            >
              <span className="browser-tab-label" title={`${account.name} — ${getAccountPlatformLabel(account)}`}>
                {account.name}{account.flatformType === 'zalo' ? ' — Zalo (trình duyệt)' : ''}
              </span>
              <span className="browser-tab-platform">{account.flatformType === 'tiktok' ? 'TikTok' : account.flatformType}</span>
              {backgroundPreviews.get(account.id)?.active && <span className="browser-tab-live-dot" />}
            </div>
          ))}
        </div>

        <div className="browser-tab-actions">
          <button
            className="btn-icon"
            onClick={handleGoBack}
            title="Quay lại"
            aria-label="Quay lại trang trước đó"
            disabled={!activeNavigationState?.canGoBack}
          >
            <ArrowLeft size={14} />
          </button>
          <button
            className="btn-icon"
            onClick={handleGoForward}
            title="Tiếp theo"
            aria-label="Đi tới trang tiếp theo"
            disabled={!activeNavigationState?.canGoForward}
          >
            <ArrowRight size={14} />
          </button>
          <button className="btn-icon" onClick={handleReload} title="Tải lại">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* Webview container - all webviews are always rendered, stacked via z-index */}
      <div className="browser-webview-container" style={{ position: 'relative' }}>
        {browserAccounts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-text">Chưa có tài khoản nào hoạt động. Hãy thêm tài khoản ở trang Chiến dịch.</div>
          </div>
        ) : (
          preparedBrowserAccounts.map(account => (
            <webview
              key={account.id}
              ref={(el: any) => handleWebviewRef(account, el)}
              src="about:blank"
              partition={getProfilePartition(account.id)}
              style={{
                position: 'absolute' as const,
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                zIndex: activeAccountId === account.id ? 2 : 1
              }}
              /* @ts-ignore */
              allowpopups="true"
              /* V618: tab Website giữ UA thật của Electron (Cloudflare của batdongsan bắt xác minh mãi với UA giả; cửa sổ chạy ngầm cũng vậy). */
              /* @ts-ignore */
              {...(account.flatformType === 'web' || account.flatformType === 'tiktok' ? {} : { useragent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' })}
            />
          ))
        )}

        {activeAccountPreparing && (
          <div className="empty-state browser-session-loading">
            <div className="empty-state-text">Đang chuẩn bị phiên trình duyệt...</div>
          </div>
        )}

        {activeBackgroundPreview?.active && (
          <div className="browser-background-preview">
            {activeBackgroundPreview.image
              ? <img src={activeBackgroundPreview.image} alt={previewTitle} className="browser-background-preview-image" />
              : <div className="empty-state browser-background-preview-loading" role="status">Đang tải hình ảnh trình duyệt...</div>}
            <div className="browser-background-preview-gradient top" />
            <div className="browser-background-preview-gradient bottom" />
            <div className="browser-background-preview-toolbar">
              <div className="browser-background-preview-status">
                <span className="browser-background-preview-pulse" />
                <span>{previewTitle}</span>
              </div>
              <div className="browser-background-preview-meta">Live preview</div>
            </div>
            <div className="browser-background-preview-footer">
              <span>{previewDescription}</span>
              <span>{new Date(activeBackgroundPreview.timestamp).toLocaleTimeString('vi-VN')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
