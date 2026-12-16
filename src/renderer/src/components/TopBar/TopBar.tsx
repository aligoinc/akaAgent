import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUp,
  BarChart3,
  Badge,
  Bot,
  ChevronLeft,
  ChevronRight,
  ContactRound,
  Database,
  FileText,
  FolderOpen,
  Globe,
  Handshake,
  Images,
  Info,
  KeyRound,
  LayoutPanelLeft,
  Layers,
  LogOut,
  Monitor,
  MessageCircle,
  MessageSquare,
  MessageSquareReply,
  Moon,
  PackagePlus,
  RefreshCw,
  SearchX,
  ServerCog,
  ShieldCheck,
  Settings,
  SlidersHorizontal,
  Sun,
  User,
  Users,
  Zap
} from 'lucide-react'
import { useThemeStore } from '../../stores/themeStore'
import { useAuthStore } from '../../stores/authStore'
import { useUiStore } from '../../stores/uiStore'
import { DEVICE_CHANGE_WARNING, deviceChangeMessage } from '../../../../shared/deviceChange'
import { canAccessAdmin } from '../../../../shared/admin'
import { canManageStaff } from '../../../../shared/staffManagement'
import NotificationBell from '../Notifications/NotificationBell'
import { canUsePlatform } from '../../utils/entitlements'
import { AFF_PARTNER_MENU_LABEL } from '../../../../shared/affPartner'
import { UPGRADE_PORTAL_MENU_CAPTION, UPGRADE_PORTAL_MENU_LABEL } from '../../../../shared/upgradePortal'
import { useUpgradePortalStore } from '../../stores/upgradePortalStore'
import { ENGINE_ERROR_REVIEW_MENU_LABEL } from '../../../../shared/engineErrorReview'
import { facebookUnreadMenuLabel, formatFacebookUnreadBadge, messagesPageTitle } from '../../../../shared/facebookMessages'
import { useFacebookMessagesUnreadStore } from '../../stores/facebookMessagesUnreadStore'
import { useKeywordBotStore } from '../../stores/keywordBotStore'
import FacebookMessagesNavTooltip from '../FacebookMessages/FacebookMessagesNavTooltip'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'

const appIconUrl = new URL('../../assets/app-icon.png', import.meta.url).href

export type AppPage = 'campaigns' | 'automations' | 'event-bot' | 'workflow-editor' | 'browsers' | 'fb-messages' | 'keyword-bot' | 'content-templates' | 'reports' | 'chat' | 'crm' | 'admin' | 'staff-management' | 'notifications'

interface TopBarProps {
  activePage: AppPage
  onPageChange: (page: AppPage) => void
  onOpenDataScan: () => void
  onOpenMediaLibrary: () => void
  onOpenProxyManager: () => void
  onOpenDataGroups: () => void
  /** Giao diện mới: mở trang Chiến dịch kèm bảng tài khoản. */
  onOpenAccounts?: () => void
  onOpenAccountInfo: () => void
  onOpenGeneralSettings: () => void
  onOpenChangePassword: () => void
  /** Mục "Đối tác akaBiz": mở trang đối tác của cổng bằng trình duyệt ngoài. */
  onOpenAffPartner: () => void
  onOpenEngineErrorReview: () => void
  /** Mở trang Thông báo; truyền id để mở sẵn chi tiết một thông báo. */
  onOpenNotifications: (notificationId?: number) => void
  currentVersion: string
  availableUpdateVersion?: string
  checkingUpdate: boolean
  onCheckUpdate: () => void
}

interface SidebarNavItem {
  key: string
  label: string
  icon: ReactNode
  active?: boolean
  onClick: () => void
  /** Số đỏ: góc biểu tượng khi menu thu gọn, cuối dòng khi menu mở rộng. */
  badge?: string
  ariaLabel?: string
  /** Ô hiện khi rê chuột (thay cho title của trình duyệt). */
  tooltip?: ReactNode
}

/** Nhóm mục của menu giao diện mới (theo việc khách làm); mục không có quyền thì không nằm trong danh sách nên nhóm tự ngắn lại. */
const NAV_GROUPS: Array<{ label: string; keys: string[] }> = [
  { label: 'Hằng ngày', keys: ['campaigns', 'fb-messages', 'reports', 'chat', 'crm'] },
  { label: 'Data', keys: ['data-scan', 'data-groups'] },
  { label: 'Nội dung', keys: ['content-templates', 'media'] },
  { label: 'Tự động', keys: ['automations', 'event-bot', 'keyword-bot'] },
  { label: 'Thiết bị', keys: ['accounts', 'browsers', 'proxy'] },
  { label: 'Quản trị', keys: ['workflow-editor', 'admin'] }
]

/** Ô rê chuột của mục menu là position: fixed (danh sách mục lăn được nên ô absolute bị cắt): đặt toạ độ theo mục lúc rê chuột / chọn. */
function placeNavTooltip(event: { currentTarget: HTMLElement }) {
  const rect = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty('--app-sidebar-tip-left', `${Math.round(rect.right + 10)}px`)
  event.currentTarget.style.setProperty('--app-sidebar-tip-top', `${Math.round(rect.top - 8)}px`)
}

function UpdateBadgeIcon() {
  return (
    <span className="app-sidebar-update-icon" aria-hidden="true">
      <Badge size={17} />
      <ArrowUp size={9} strokeWidth={3} />
    </span>
  )
}

export default function TopBar({
  activePage,
  onPageChange,
  onOpenDataScan,
  onOpenMediaLibrary,
  onOpenProxyManager,
  onOpenDataGroups,
  onOpenAccounts,
  onOpenAccountInfo,
  onOpenGeneralSettings,
  onOpenChangePassword,
  onOpenAffPartner,
  onOpenEngineErrorReview,
  onOpenNotifications,
  currentVersion,
  availableUpdateVersion,
  checkingUpdate,
  onCheckUpdate
}: TopBarProps) {
  const { theme, toggleTheme } = useThemeStore()
  const { user, logout, resetDeviceLock, resettingDevice } = useAuthStore()
  const layout = useUiLayoutStore(state => state.layout)
  const setLayout = useUiLayoutStore(state => state.setLayout)
  const menuCollapsed = useUiLayoutStore(state => state.menuCollapsed)
  const setMenuCollapsed = useUiLayoutStore(state => state.setMenuCollapsed)
  const isNewLayout = layout === 'new'
  const [classicExpanded, setClassicExpanded] = useState(false)
  const sidebarExpanded = isNewLayout ? !menuCollapsed : classicExpanded
  const toggleSidebar = () => { if (isNewLayout) setMenuCollapsed(!menuCollapsed); else setClassicExpanded(expanded => !expanded) }
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const accountMenuRef = useRef<HTMLDivElement>(null)
  const isAdminAkabiz = !!user?.isAdminAkabiz
  const canOpenWorkflowEditor = isAdminAkabiz
  const canOpenChat = user?.chatWebEnabledAtLogin === true
  const canOpenCrm = user?.organizationId === 1
  const canOpenAdmin = canAccessAdmin(user)
  const hasFacebook = canUsePlatform('facebook', user?.entitlements)
  const hasTiktok = user?.tiktokEnabled === true
  // Trang Tin nhắn: tên theo gói (anh chốt 15/12/2026): chỉ Facebook / chỉ TikTok / cả hai = "Tin nhắn".
  const canOpenFacebookMessages = hasFacebook || hasTiktok
  const messagesTitle = messagesPageTitle({ facebook: hasFacebook, tiktok: hasTiktok })
  // Bộ chạy bot từ khoá báo tính năng được mở (V692; TikTok V782) thì mới có mục này.
  const canOpenKeywordBot = useKeywordBotStore(state => state.states?.enabled === true) && (hasFacebook || hasTiktok)
  // Bot sự kiện chỉ gửi tin Zalo: hiện khi có gói Zalo (công tắc event_bot do trang Web kiểm).
  const canOpenEventBot = canUsePlatform('zalo', user?.entitlements)
  const facebookUnread = useFacebookMessagesUnreadStore(state => state.summary)
  const updateButtonLabel = checkingUpdate
    ? 'Đang kiểm tra'
    : availableUpdateVersion
      ? `Có phiên bản mới ${availableUpdateVersion}`
      : 'Cập nhật'

  useEffect(() => {
    if (!accountMenuOpen) return

    const handleMouseDown = (event: MouseEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) {
        setAccountMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false)
    }

    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [accountMenuOpen])

  const navItems = useMemo<SidebarNavItem[]>(() => {
    const items: SidebarNavItem[] = [
      {
        key: 'campaigns',
        label: 'Chiến dịch',
        icon: <Layers size={18} />,
        active: activePage === 'campaigns',
        onClick: () => onPageChange('campaigns')
      },
      {
        key: 'browsers',
        label: 'Trình duyệt',
        icon: <Globe size={18} />,
        active: activePage === 'browsers',
        onClick: () => onPageChange('browsers')
      },
      ...(canOpenFacebookMessages ? [{
        key: 'fb-messages',
        label: messagesTitle,
        icon: <MessageCircle size={18} />,
        active: activePage === 'fb-messages',
        onClick: () => onPageChange('fb-messages'),
        badge: facebookUnread && facebookUnread.total > 0 ? formatFacebookUnreadBadge(facebookUnread.total) : undefined,
        ariaLabel: facebookUnreadMenuLabel(facebookUnread?.total ?? 0, messagesTitle),
        // Đang ở trang Tin nhắn thì cột trái của trang đã có số từng tài khoản: không hiện ô.
        tooltip: facebookUnread && facebookUnread.accounts.length > 0 && activePage !== 'fb-messages'
          ? <FacebookMessagesNavTooltip id="app-sidebar-fb-messages-tooltip" title={messagesTitle} summary={facebookUnread} />
          : undefined
      }] : []),
      {
        key: 'data-scan',
        label: 'Quét data',
        icon: <Database size={18} />,
        onClick: onOpenDataScan
      },
      {
        key: 'data-groups',
        label: 'Nhóm data',
        icon: <FolderOpen size={18} />,
        onClick: onOpenDataGroups
      },
      {
        key: 'automations',
        label: 'Tự động hóa',
        icon: <Zap size={18} />,
        active: activePage === 'automations',
        onClick: () => onPageChange('automations')
      },
      ...(canOpenEventBot ? [{
        key: 'event-bot',
        label: 'Bot sự kiện',
        icon: <Bot size={18} />,
        active: activePage === 'event-bot',
        onClick: () => onPageChange('event-bot')
      }] : []),
      ...(canOpenKeywordBot ? [{
        key: 'keyword-bot',
        label: 'Bot từ khoá',
        icon: <MessageSquareReply size={18} />,
        active: activePage === 'keyword-bot',
        onClick: () => onPageChange('keyword-bot')
      }] : []),
      {
        key: 'content-templates',
        label: 'Mẫu nội dung',
        icon: <FileText size={18} />,
        active: activePage === 'content-templates',
        onClick: () => onPageChange('content-templates')
      },
      {
        key: 'media',
        label: 'Media',
        icon: <Images size={18} />,
        onClick: onOpenMediaLibrary
      },
      {
        key: 'proxy',
        label: 'Proxy',
        icon: <ServerCog size={18} />,
        onClick: onOpenProxyManager
      },
      {
        key: 'reports',
        label: 'Báo cáo',
        icon: <BarChart3 size={18} />,
        active: activePage === 'reports',
        onClick: () => onPageChange('reports')
      }
    ]

    const afterBrowserIndex = canOpenFacebookMessages ? 3 : 2
    if (canOpenChat) {
      items.splice(afterBrowserIndex, 0, {
        key: 'chat', label: 'akaChat', icon: <MessageSquare size={18} />,
        active: activePage === 'chat', onClick: () => onPageChange('chat')
      })
    }

    if (canOpenCrm) {
      items.splice(canOpenChat ? afterBrowserIndex + 1 : afterBrowserIndex, 0, {
        key: 'crm', label: 'CRM', icon: <ContactRound size={18} />,
        active: activePage === 'crm', onClick: () => onPageChange('crm')
      })
    }

    if (canOpenWorkflowEditor) {
      items.push({
        key: 'workflow-editor',
        label: 'Cài đặt Workflow',
        icon: <Settings size={18} />,
        active: activePage === 'workflow-editor',
        onClick: () => onPageChange('workflow-editor')
      })
    }

    if (canOpenAdmin) {
      items.push({ key: 'admin', label: 'Admin akaBiz', icon: <ShieldCheck size={18} />,
        active: activePage === 'admin', onClick: () => onPageChange('admin') })
    }
    return items
  }, [
    activePage,
    canOpenAdmin,
    canOpenFacebookMessages,
    canOpenKeywordBot,
    canOpenEventBot,
    facebookUnread,
    messagesTitle,
    canOpenWorkflowEditor,
    canOpenChat,
    canOpenCrm,
    onOpenDataGroups,
    onOpenDataScan,
    onOpenMediaLibrary,
    onOpenProxyManager,
    onPageChange
  ])

  const closeAccountMenu = () => setAccountMenuOpen(false)

  const navGroups = useMemo<Array<{ label: string; items: SidebarNavItem[] }>>(() => {
    if (!isNewLayout) return [{ label: '', items: navItems }]
    const byKey = new Map(navItems.map(item => [item.key, item]))
    if (onOpenAccounts) byKey.set('accounts', { key: 'accounts', label: 'Tài khoản', icon: <Users size={18} />, onClick: onOpenAccounts })
    const groups = NAV_GROUPS.map(group => ({ label: group.label, items: group.keys.flatMap(key => { const item = byKey.get(key); byKey.delete(key); return item ? [item] : [] }) }))
    // Mục mới chưa xếp nhóm vẫn phải hiện.
    if (byKey.size > 0) groups.push({ label: 'Khác', items: [...byKey.values()] })
    return groups.filter(group => group.items.length > 0)
  }, [isNewLayout, navItems, onOpenAccounts])

  const switchLayout = () => {
    closeAccountMenu()
    if (document.querySelector('.modal-overlay')) {
      useUiStore.getState().showAlert('Đóng form hoặc hộp thoại đang mở rồi đổi giao diện.', 'info')
      return
    }
    setLayout(isNewLayout ? 'classic' : 'new')
  }

  const handleLogout = () => {
    closeAccountMenu()
    useUiStore.getState().showConfirm(
      'Đăng xuất khỏi tài khoản?',
      async () => {
        await logout()
      },
      { title: 'Đăng xuất', confirmText: 'Đăng xuất', variant: 'primary' }
    )
  }

  const handleToggleTheme = () => {
    toggleTheme()
  }

  const handleResetDeviceLock = () => {
    if (resettingDevice) return
    closeAccountMenu()
    useUiStore.getState().showConfirm(
      DEVICE_CHANGE_WARNING,
      async () => {
        try {
          const result = await resetDeviceLock()
          useUiStore.getState().showAlert(deviceChangeMessage(result, 'account_menu'), result.success ? 'success' : 'error')
        } catch (err: any) {
          useUiStore.getState().showAlert(err?.message || 'Đổi máy tính thất bại', 'error')
        }
      },
      { title: 'Đổi máy tính', confirmText: 'Xác nhận đổi máy', cancelText: 'Huỷ', variant: 'primary' }
    )
  }

  const handleOpenGeneralSettings = () => {
    closeAccountMenu()
    onOpenGeneralSettings()
  }

  const handleOpenAccountInfo = () => {
    closeAccountMenu()
    onOpenAccountInfo()
  }

  const handleOpenChangePassword = () => {
    closeAccountMenu()
    onOpenChangePassword()
  }

  const handleCheckUpdate = () => {
    if (checkingUpdate) return
    onCheckUpdate()
  }

  return (
    <aside className={`app-sidebar ${sidebarExpanded ? 'is-expanded' : 'is-collapsed'}${isNewLayout ? ' is-new' : ''}`}>
      <div className="app-sidebar-header">
        <div className="app-sidebar-brand" title="akaBiz">
          <span className="app-sidebar-logo">
            <img src={appIconUrl} alt="" />
          </span>
          <span className="app-sidebar-label app-sidebar-brand-name">akaBiz</span>
        </div>
        <button
          type="button"
          className="app-sidebar-toggle"
          onClick={toggleSidebar}
          title={sidebarExpanded ? 'Thu gọn menu' : 'Mở rộng menu'}
          aria-label={sidebarExpanded ? 'Thu gọn menu' : 'Mở rộng menu'}
          aria-expanded={sidebarExpanded}
        >
          {sidebarExpanded ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
        </button>
      </div>

      <NotificationBell
        active={activePage === 'notifications'}
        onOpenAll={() => onOpenNotifications()}
        onOpenNotification={notificationId => onOpenNotifications(notificationId)}
      />

      <nav className="app-sidebar-nav" aria-label="Điều hướng chính">
        {navGroups.map(group => [
          isNewLayout && <div key={`group:${group.label}`} className="app-sidebar-group" aria-hidden="true"><span>{group.label}</span></div>,
          ...group.items.map(item => {
          const button = (
            <button
              key={item.key}
              type="button"
              className={`app-sidebar-nav-item ${item.active ? 'active' : ''}`}
              onClick={item.onClick}
              title={item.tooltip ? undefined : item.label}
              aria-label={item.ariaLabel}
              aria-describedby={item.tooltip ? `app-sidebar-${item.key}-tooltip` : undefined}
              aria-current={item.active ? 'page' : undefined}
            >
              <span className="app-sidebar-item-icon">
                {item.icon}
                {item.badge && <span className="app-sidebar-icon-badge" aria-hidden="true">{item.badge}</span>}
              </span>
              <span className="app-sidebar-label">{item.label}</span>
              {item.badge && <span className="app-sidebar-item-badge" aria-hidden="true">{item.badge}</span>}
            </button>
          )
          if (!item.tooltip) return button
          return (
            <div key={item.key} className="app-sidebar-nav-entry" onMouseEnter={placeNavTooltip} onFocus={placeNavTooltip}>
              {button}
              {item.tooltip}
            </div>
          )
        })])}
      </nav>

      <div className="app-sidebar-footer" ref={accountMenuRef}>
        {isNewLayout && (
          <button type="button" className="app-sidebar-nav-item" onClick={handleOpenGeneralSettings} title="Cài đặt">
            <span className="app-sidebar-item-icon"><SlidersHorizontal size={18} /></span>
            <span className="app-sidebar-label">Cài đặt</span>
          </button>
        )}
        <button
          type="button"
          className={`app-sidebar-account-button ${accountMenuOpen ? 'active' : ''}`}
          onClick={() => setAccountMenuOpen(open => !open)}
          title={user?.name || 'Tài khoản'}
          aria-label="Mở menu tài khoản"
          aria-haspopup="menu"
          aria-expanded={accountMenuOpen}
        >
          <span className="app-sidebar-user-avatar">
            <User size={18} />
          </span>
          <span className="app-sidebar-label app-sidebar-account-copy">
            <strong>{user?.name || 'Tài khoản'}</strong>
            <span>{isNewLayout ? `bản ${currentVersion || '...'}` : user?.organizationName || 'akaBiz'}</span>
          </span>
          {isNewLayout && availableUpdateVersion && <span className="app-update-available-dot" title={updateButtonLabel} />}
          <ChevronRight size={15} className="app-sidebar-account-chevron" />
        </button>

        {accountMenuOpen && (
          <div className="app-sidebar-account-flyout" role="menu">
            <div className="app-sidebar-flyout-header">
              <span className="app-sidebar-flyout-avatar">
                <User size={18} />
              </span>
              <div className="app-sidebar-flyout-user">
                <strong>{user?.name || 'Tài khoản'}</strong>
                <span>{user?.organizationName || 'akaBiz'} · v{currentVersion || '...'}</span>
              </div>
            </div>

            <div className="app-sidebar-flyout-section">
              <button type="button" className="app-sidebar-flyout-item" onClick={handleOpenAccountInfo} role="menuitem">
                <Info size={16} />
                <span>Thông tin tài khoản</span>
              </button>
              {/* Mọi tài khoản đều thấy, không theo công tắc nào; bấm mới gọi DB (xin vé mở cổng). */}
              {user && <button
                type="button"
                className="app-sidebar-flyout-item app-sidebar-flyout-item-captioned"
                role="menuitem"
                onClick={() => { setAccountMenuOpen(false); useUpgradePortalStore.getState().open({ from: 'menu' }) }}
              >
                <PackagePlus size={16} />
                <span className="app-sidebar-flyout-item-text">
                  <span>{UPGRADE_PORTAL_MENU_LABEL}</span>
                  <small>{UPGRADE_PORTAL_MENU_CAPTION}</small>
                </span>
              </button>}
              <button
                type="button"
                className={`app-sidebar-flyout-item ${availableUpdateVersion ? 'has-update' : ''}`}
                onClick={handleCheckUpdate}
                disabled={checkingUpdate}
                role="menuitem"
              >
                {checkingUpdate ? <RefreshCw size={16} className="animate-spin" /> : <UpdateBadgeIcon />}
                <span>{updateButtonLabel}</span>
                {availableUpdateVersion && !checkingUpdate
                  ? <span className="app-update-available-dot" aria-hidden="true" />
                  : null}
              </button>
              <button type="button" className="app-sidebar-flyout-item" onClick={handleOpenGeneralSettings} role="menuitem">
                <SlidersHorizontal size={16} />
                <span>Cài đặt</span>
              </button>
              {canManageStaff(user) && <button type="button" className="app-sidebar-flyout-item" role="menuitem" onClick={() => { setAccountMenuOpen(false); onPageChange('staff-management') }}>
                <Users size={18} /><span>Quản lý nhân viên</span>
              </button>}
              {/* Tính năng cơ bản: mọi tài khoản đều thấy, không theo công tắc nào. */}
              {user && <button type="button" className="app-sidebar-flyout-item" role="menuitem" onClick={() => { setAccountMenuOpen(false); onOpenAffPartner() }}>
                <Handshake size={16} /><span>{AFF_PARTNER_MENU_LABEL}</span>
              </button>}
              {/* Chỉ admin akaBiz: ca lỗi của bộ kiểm lỗi chiến dịch (V588). */}
              {isAdminAkabiz && <button type="button" className="app-sidebar-flyout-item" role="menuitem" onClick={() => { setAccountMenuOpen(false); onOpenEngineErrorReview() }}>
                <SearchX size={16} /><span>{ENGINE_ERROR_REVIEW_MENU_LABEL}</span>
              </button>}
              <button type="button" className="app-sidebar-flyout-item" onClick={switchLayout} role="menuitem">
                <LayoutPanelLeft size={16} />
                <span>{isNewLayout ? 'Dùng giao diện cũ' : 'Dùng giao diện mới'}</span>
              </button>
              <button type="button" className="app-sidebar-flyout-item" onClick={handleOpenChangePassword} role="menuitem">
                <KeyRound size={16} />
                <span>Đổi mật khẩu</span>
              </button>
              <button type="button" className="app-sidebar-flyout-item" onClick={handleResetDeviceLock} disabled={resettingDevice} role="menuitem">
                <Monitor size={16} />
                <span>Đổi máy tính</span>
              </button>
              <button
                type="button"
                className="app-sidebar-flyout-item app-sidebar-theme-toggle-item"
                onClick={handleToggleTheme}
                role="menuitemcheckbox"
                aria-checked={theme === 'dark'}
              >
                {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
                <span>Giao diện sáng/tối</span>
                <span className={`app-sidebar-theme-switch ${theme === 'dark' ? 'on' : ''}`}>
                  <span className="app-sidebar-theme-switch-thumb" />
                </span>
              </button>
            </div>

            <div className="app-sidebar-flyout-section">
              <button
                type="button"
                className="app-sidebar-flyout-item app-sidebar-flyout-danger"
                onClick={handleLogout}
                role="menuitem"
              >
                <LogOut size={16} />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
