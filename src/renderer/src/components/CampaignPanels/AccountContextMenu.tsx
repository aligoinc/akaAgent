import { AppAccessToggle } from '../AppAccessToggle'
import { useAuthStore } from '../../stores/authStore'
import { useCampaignStore } from '../../stores/campaignStore'
import { useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import {
  Globe, RefreshCw, Shield, ShieldCheck, Play, Pause,
  Unlock, Ban, Edit3, Trash2, ListFilter,
  Info, FolderCog, QrCode, LogOut, ServerCog, Smartphone
} from 'lucide-react'
import { AutoAccount } from '../../../../shared/types'
import { isZaloServerAccount, isZaloWebAccount } from '../../utils/accountLabels'

const PLATFORM_URLS: Record<string, string> = {
  facebook: 'https://www.facebook.com',
  zalo: 'https://chat.zalo.me',
  tiktok: 'https://www.tiktok.com',
  shopee: 'https://banhang.shopee.vn',
  instagram: 'https://www.instagram.com',
}
const BROWSERLESS_PLATFORMS = new Set(['zalo', 'email', 'sms'])

interface AccountContextMenuProps {
  account: AutoAccount
  position: { x: number; y: number }
  onClose: () => void
  onViewBrowser: (accountId: number) => void
  onReloadPage: (account: AutoAccount) => void
  onCheckLogin: (account: AutoAccount) => void
  onOpenFacebookBusinessVerify: (account: AutoAccount) => void
  onFacebookRestore: (account: AutoAccount) => void
  onFacebookCredentials: (account: AutoAccount) => void
  onZaloLogin: (account: AutoAccount) => void
  onCheckZaloSession: (account: AutoAccount) => void
  onLogoutZalo: (account: AutoAccount) => void
  onResetSmsMobileDevice: (account: AutoAccount) => void
  onResume: (account: AutoAccount) => void
  onPause: (account: AutoAccount) => void
  onEnable: (account: AutoAccount) => void
  onDisable: (account: AutoAccount) => void
  onViewInfo: (account: AutoAccount) => void
  onEdit: (account: AutoAccount) => void
  onChangeGroup: (account: AutoAccount) => void
  onDelete: (account: AutoAccount) => void
  onRandomToggle: (account: AutoAccount) => void
  onRandomConfig: (account: AutoAccount) => void
  onRandomPlan: (account: AutoAccount) => void
  onWebEnrichment: (account: AutoAccount) => void
  onFilterCampaigns: (accountId: number) => void
}

export default function AccountContextMenu({
  account,
  position,
  onClose,
  onViewBrowser,
  onReloadPage,
  onCheckLogin,
  onOpenFacebookBusinessVerify,
  onFacebookRestore,
  onFacebookCredentials,
  onZaloLogin,
  onCheckZaloSession,
  onLogoutZalo,
  onResetSmsMobileDevice,
  onResume,
  onPause,
  onEnable,
  onDisable,
  onViewInfo,
  onEdit,
  onChangeGroup,
  onDelete,
  onFilterCampaigns, onRandomToggle, onRandomConfig, onRandomPlan, onWebEnrichment
}: AccountContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const access = useAuthStore(state => state.user?.appAccess)

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [onClose])

  // Measure before paint, without the opening animation's transform.
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const updatePosition = () => {
      const margin = 8
      const titlebarHeight = parseFloat(getComputedStyle(menu).getPropertyValue('--titlebar-height')) || 0
      const minTop = titlebarHeight + margin
      const maxLeft = window.innerWidth - menu.offsetWidth - margin
      const maxTop = window.innerHeight - menu.offsetHeight - margin
      const left = position.x > maxLeft ? position.x - menu.offsetWidth : position.x
      const top = position.y > maxTop ? position.y - menu.offsetHeight : position.y
      menu.style.left = `${Math.max(margin, Math.min(left, maxLeft))}px`
      menu.style.top = `${Math.max(minTop, Math.min(top, maxTop))}px`
    }
    menu.scrollTop = 0
    updatePosition()
    const observer = new ResizeObserver(updatePosition)
    observer.observe(menu)
    window.addEventListener('resize', updatePosition)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updatePosition)
    }
  }, [position.x, position.y])

  const handleAction = useCallback((action: () => void) => {
    action()
    onClose()
  }, [onClose])

  const isPaused = account.status === 'tạm dừng'
  const isDisabled = !account.isActive
  const isZalo = account.flatformType === 'zalo'
  const isZaloShowWeb = isZaloWebAccount(account)
  const isZaloServer = isZaloServerAccount(account)
  const isSmsAccount = account.flatformType === 'sms'
  const isBrowserless = BROWSERLESS_PLATFORMS.has(account.flatformType)
    && !(account.flatformType === 'zalo' && isZaloShowWeb)

  return (
    <div
      ref={menuRef}
      className="context-menu account-context-menu animate-fadeIn"
      style={{ left: position.x, top: position.y }}
    >
      <div className="context-menu-group">
        {access?.separateAccess && account.flatformType === 'zalo' && !account.isZaloShowWeb && <AppAccessToggle
        targetType="account" targetId={account.id} app="akaChat" enabled={account.isAkachatEnabled === true}
        quota={access.accountQuotas.akaChat} button onChanged={async () => { await useCampaignStore.getState().loadAccounts(); onClose() }} />}
      <button
          className="context-menu-item"
          onClick={() => handleAction(() => onViewInfo(account))}
        >
          <Info size={14} />
          <span>Thông tin tài khoản</span>
        </button>
      </div>

      {/* Browser Group */}
      <div className="context-menu-group">
        {!isDisabled && !isBrowserless && (
          <>
            <button
              className="context-menu-item"
              onClick={() => handleAction(() => onViewBrowser(account.id))}
            >
              <Globe size={14} />
              <span>Hiển thị & xem trang web</span>
            </button>
            <button
              className="context-menu-item"
              onClick={() => handleAction(() => onReloadPage(account))}
            >
              <RefreshCw size={14} />
              <span>Load lại trang web</span>
            </button>
          </>
        )}
        {!isDisabled && (account.flatformType === 'facebook' || account.flatformType === 'tiktok' || (account.flatformType === 'web' && !!account.webSite)) && (
          <button
            className="context-menu-item"
            onClick={() => handleAction(() => onCheckLogin(account))}
          >
            <Shield size={14} />
            <span>Kiểm tra đăng nhập</span>
          </button>
        )}
        {!isDisabled && account.flatformType === 'facebook' && account.loginStatus === 'đã đăng nhập' && (
          <button
            className="context-menu-item"
            onClick={() => handleAction(() => onOpenFacebookBusinessVerify(account))}
          >
            <ShieldCheck size={14} />
            <span>Kiểm tra nhập mã xác minh Fanpage</span>
          </button>
        )}
        {account.flatformType === 'facebook' && <>
          {!isDisabled && account.facebookLoginManaged && <button className="context-menu-item" onClick={() => handleAction(() => onFacebookRestore(account))}>
            <RefreshCw size={14}/><span>Đăng nhập lại tự động</span>
          </button>}
          <button className="context-menu-item" onClick={() => handleAction(() => onFacebookCredentials(account))}>
            <Shield size={14}/><span>Thông tin đăng nhập 2FA</span>
          </button>
        </>}
        {!isDisabled && isZalo && (
          <>
            <button
              className="context-menu-item"
              onClick={() => handleAction(() => onZaloLogin(account))}
            >
              {isZaloShowWeb ? <Globe size={14} /> : isZaloServer ? <ServerCog size={14} /> : <QrCode size={14} />}
              <span>{isZaloShowWeb
                ? 'Mở Zalo Web để đăng nhập'
                : isZaloServer
                  ? (account.hasZaloSession ? 'Đăng nhập lại Zalo trên server' : 'Đăng nhập Zalo trên server')
                  : (account.hasZaloSession ? 'Đăng nhập lại Zalo' : 'Đăng nhập Zalo QR')}</span>
            </button>
            <button
              className="context-menu-item"
              onClick={() => handleAction(() => onCheckZaloSession(account))}
            >
              <Shield size={14} />
              <span>{isZaloServer ? 'Kiểm tra đăng nhập Zalo trên server' : 'Kiểm tra đăng nhập Zalo'}</span>
            </button>
            {(isZaloShowWeb ? account.loginStatus === 'đã đăng nhập' : account.hasZaloSession) && (
              <button
                className="context-menu-item accent-warning"
                onClick={() => handleAction(() => onLogoutZalo(account))}
              >
                <LogOut size={14} />
                <span>Đăng xuất Zalo</span>
              </button>
            )}
          </>
        )}
      </div>

      {isSmsAccount && (
        <div className="context-menu-group">
          <button
            className="context-menu-item"
            onClick={() => handleAction(() => onResetSmsMobileDevice(account))}
          >
            <Smartphone size={14} />
            <span>Đổi điện thoại</span>
          </button>
        </div>
      )}

      {/* Status Group */}
      {!isDisabled && !isSmsAccount && (
        <div className="context-menu-group">
          {isPaused ? (
            <button
              className="context-menu-item accent-success"
              onClick={() => handleAction(() => onResume(account))}
            >
              <Play size={14} />
              <span>TIẾP TỤC hoạt động</span>
            </button>
          ) : (
            <button
              className="context-menu-item accent-warning"
              onClick={() => handleAction(() => onPause(account))}
            >
              <Pause size={14} />
              <span>TẠM DỪNG hoạt động</span>
            </button>
          )}
        </div>
      )}

      {/* Enable/Disable Group */}
      <div className="context-menu-group">
        {isDisabled ? (
          <button
            className="context-menu-item accent-success"
            onClick={() => handleAction(() => onEnable(account))}
          >
            <Unlock size={14} />
            <span>MỞ lại tài khoản</span>
          </button>
        ) : (
          <button
            className="context-menu-item accent-error"
            onClick={() => handleAction(() => onDisable(account))}
          >
            <Ban size={14} />
            <span>VÔ HIỆU HOÁ tài khoản</span>
          </button>
        )}
      </div>

      {/* Edit/Delete Group */}
      <div className="context-menu-group">
        <button
          className="context-menu-item"
          onClick={() => handleAction(() => onEdit(account))}
        >
          <Edit3 size={14} />
          <span>Sửa tài khoản</span>
        </button>
        <button
          className="context-menu-item"
          onClick={() => handleAction(() => onChangeGroup(account))}
        >
          <FolderCog size={14} />
          <span>{account.accountGroupId ? 'Đổi nhóm tài khoản' : 'Thêm vào nhóm'}</span>
        </button>
        <button
          className="context-menu-item accent-error"
          onClick={() => handleAction(() => onDelete(account))}
        >
          <Trash2 size={14} />
          <span>Xoá tài khoản</span>
        </button>
      </div>

      {account.flatformType === 'facebook' && <div className="context-menu-group">
        <button className="context-menu-item" onClick={() => handleAction(() => onRandomToggle(account))}>{account.facebookRandomRunEnabled ? <Pause size={14}/> : <Play size={14}/>}<span>{account.facebookRandomRunEnabled ? 'Dừng chạy ngẫu nhiên' : 'Chạy ngẫu nhiên'}</span></button>
        <button className="context-menu-item" onClick={() => handleAction(() => onRandomConfig(account))}><FolderCog size={14}/><span>Cài đặt chạy ngẫu nhiên</span></button>
        <button className="context-menu-item" onClick={() => handleAction(() => onRandomPlan(account))}><Info size={14}/><span>Xem tiến trình chạy ngẫu nhiên</span></button>
      </div>}

      {/* Campaign Group */}
      {account.flatformType === 'facebook' && <div className="context-menu-group">
        <button className="context-menu-item" onClick={() => handleAction(() => onWebEnrichment(account))}>
          <Globe size={14}/><span>Làm giàu lịch sử Web</span>
        </button>
      </div>}
      <div className="context-menu-group">
        <button
          className="context-menu-item"
          onClick={() => handleAction(() => onFilterCampaigns(account.id))}
        >
          <ListFilter size={14} />
          <span>Hiển thị chiến dịch</span>
        </button>
      </div>
    </div>
  )
}
