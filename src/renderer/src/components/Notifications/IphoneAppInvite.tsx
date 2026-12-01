import { useEffect, useState } from 'react'
import { Smartphone, X } from 'lucide-react'
import type { NotificationSettings } from '../../../../shared/types'

/**
 * Lời mời cài app iPhone (Trợ lý aka chủ động, docs/AKA_ASSISTANT_PROACTIVE_PLAN.md, Q10): trên trang Thông báo, khi nhân viên
 * chưa có iPhone nào nhận thông báo. Mã QR là ảnh tĩnh trỏ tới App Store (sinh một lần, không thư viện lúc chạy). Đọc cài đặt
 * thông báo một lần khi mở trang; tắt thì 30 ngày sau mới hiện lại (nhớ trên máy này).
 */
export const AKA_IOS_APP_STORE_URL = 'https://apps.apple.com/vn/app/akabiz-agent/id6814697156'
const qrUrl = new URL('../../assets/aka-ios-appstore-qr.svg', import.meta.url).href
const HIDE_DAYS = 30
const storageKey = (scope: string) => `aka.iphoneAppInvite.hiddenAt:${scope}`

export function shouldShowIphoneInvite(settings: Pick<NotificationSettings, 'channels'> | null): boolean {
  if (!settings) return false
  return !settings.channels.push.devices.some(device => device.enabled && device.hasToken)
}

function hiddenRecently(scope: string, now = Date.now()): boolean {
  try {
    const at = Number(window.localStorage.getItem(storageKey(scope)))
    return Number.isFinite(at) && at > 0 && now - at < HIDE_DAYS * 86_400_000
  } catch {
    return false
  }
}

export default function IphoneAppInvite({ scope }: { scope: string }) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    let alive = true
    setShow(false)
    if (!scope || hiddenRecently(scope)) return
    void Promise.resolve()
      .then(() => window.electronAPI.notificationCenter.getSettings())
      .then(result => { if (alive && result.ok) setShow(shouldShowIphoneInvite(result.data)) }, () => undefined)
    return () => { alive = false }
  }, [scope])
  if (!show) return null
  const hide = () => {
    try { window.localStorage.setItem(storageKey(scope), String(Date.now())) } catch { /* bỏ qua */ }
    setShow(false)
  }
  return (
    <section className="nc-card nc-ios-invite" aria-label="Cài app akaBiz Agent trên iPhone">
      <img src={qrUrl} width={76} height={76} alt="Mã QR tải app akaBiz Agent trên App Store" />
      <div className="nc-ios-invite-text">
        <strong><Smartphone size={15} aria-hidden="true" /> Cài app iPhone để Trợ lý aka báo ngay khi có việc cần bạn xử lý</strong>
        <p>Chiến dịch bị dừng, tài khoản mất đăng nhập, chiến dịch hết data: iPhone báo ngay kèm nút xử lý. Quét mã bằng camera iPhone để tải app akaBiz Agent.</p>
        {/* Cửa sổ app chuyển link target="_blank" sang trình duyệt của máy (setWindowOpenHandler). */}
        <a className="btn btn-secondary btn-sm" href={AKA_IOS_APP_STORE_URL} target="_blank" rel="noopener noreferrer">Mở App Store</a>
      </div>
      <button type="button" className="btn-icon nc-ios-invite-close" title="Ẩn" aria-label="Ẩn lời mời cài app" onClick={hide}><X size={14} /></button>
    </section>
  )
}
