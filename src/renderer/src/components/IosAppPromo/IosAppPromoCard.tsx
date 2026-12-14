import { useEffect, useRef } from 'react'
import { ExternalLink, Smartphone, X } from 'lucide-react'
import { IOS_APP_PROMO_COPY } from '../../../../shared/iosAppPromo'
import './iosAppPromo.css'

const qrUrl = new URL('../../assets/aka-ios-appstore-qr.svg', import.meta.url).href

/**
 * Thẻ "akaBiz đã có trên iPhone" cạnh nút Trợ lý aka (Desktop, như Web). Mã QR tĩnh trỏ trang App Store của app.
 * "Mở App Store": mở trang App Store bằng trình duyệt của máy (cửa sổ app chuyển link target="_blank" ra ngoài) và thôi hẳn;
 * "Để sau" hoặc đóng: 30 ngày sau mới hiện lại.
 */
export function IosAppPromoCard({ storeUrl, onOpenStore, onLater, autoFocus = false }: {
  storeUrl: string
  onOpenStore(): void
  onLater(): void
  /** Mở từ menu: đưa con trỏ vào thẻ. Thẻ tự hiện thì không lấy con trỏ của khách. */
  autoFocus?: boolean
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true })
  }, [autoFocus])
  return (
    <aside ref={ref} className="ios-app-promo-card" role="dialog" aria-labelledby="ios-app-promo-title"
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onLater() } }}>
      <button type="button" className="ios-app-promo-close" onClick={onLater} aria-label={IOS_APP_PROMO_COPY.close} title={IOS_APP_PROMO_COPY.close}>
        <X size={16} />
      </button>
      <div className="ios-app-promo-head">
        <span className="ios-app-promo-icon" aria-hidden="true"><Smartphone size={18} /></span>
        <h3 id="ios-app-promo-title">{IOS_APP_PROMO_COPY.title}</h3>
      </div>
      <p className="ios-app-promo-body">{IOS_APP_PROMO_COPY.body}</p>
      <div className="ios-app-promo-qr">
        <img src={qrUrl} width={112} height={112} alt={IOS_APP_PROMO_COPY.qrAlt} />
        <p>{IOS_APP_PROMO_COPY.qrHint}</p>
      </div>
      <div className="ios-app-promo-actions">
        <a className="btn btn-primary btn-sm" href={storeUrl} target="_blank" rel="noopener noreferrer" onClick={onOpenStore}>
          <ExternalLink size={14} aria-hidden="true" /> {IOS_APP_PROMO_COPY.openStore}
        </a>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onLater}>{IOS_APP_PROMO_COPY.later}</button>
      </div>
    </aside>
  )
}
