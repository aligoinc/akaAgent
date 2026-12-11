import { ExternalLink, Smartphone, X } from 'lucide-react'
import { IOS_APP_PROMO_COPY } from '../../../../shared/iosAppPromo'
import { useIosAppPromo } from '../IosAppPromo/useIosAppPromo'

/**
 * Lời mời cài app iPhone trên trang Thông báo (Trợ lý aka chủ động, docs/AKA_ASSISTANT_PROACTIVE_PLAN.md, Q10): khi nhân viên
 * chưa có iPhone nào nhận thông báo. Lời và trạng thái dùng chung với thẻ cạnh nút Trợ lý aka (`src/shared/iosAppPromo.ts`):
 * "Mở App Store" thì thôi hẳn ở cả hai chỗ, "Để sau" / đóng thì 30 ngày sau mới hiện lại. Mã QR là ảnh tĩnh trỏ tới App Store.
 */
const qrUrl = new URL('../../assets/aka-ios-appstore-qr.svg', import.meta.url).href

export default function IphoneAppInvite({ scope }: { scope: string }) {
  const promo = useIosAppPromo(scope)
  if (!promo.cardVisible) return null
  return (
    <section className="nc-card nc-ios-invite" aria-label={IOS_APP_PROMO_COPY.title}>
      <img src={qrUrl} width={76} height={76} alt={IOS_APP_PROMO_COPY.qrAlt} />
      <div className="nc-ios-invite-text">
        <strong><Smartphone size={15} aria-hidden="true" /> {IOS_APP_PROMO_COPY.title}</strong>
        <p>{IOS_APP_PROMO_COPY.body} {IOS_APP_PROMO_COPY.qrHint}</p>
        <div className="nc-ios-invite-actions">
          {/* Cửa sổ app chuyển link target="_blank" sang trình duyệt của máy (setWindowOpenHandler). */}
          <a className="btn btn-secondary btn-sm" href={promo.storeUrl} target="_blank" rel="noopener noreferrer" onClick={promo.markStoreOpened}>
            <ExternalLink size={13} aria-hidden="true" /> {IOS_APP_PROMO_COPY.openStore}
          </a>
          <button type="button" className="btn btn-ghost btn-sm" onClick={promo.dismiss}>{IOS_APP_PROMO_COPY.later}</button>
        </div>
      </div>
      <button type="button" className="btn-icon nc-ios-invite-close" title={IOS_APP_PROMO_COPY.close} aria-label={IOS_APP_PROMO_COPY.close}
        onClick={promo.dismiss}><X size={14} /></button>
    </section>
  )
}
