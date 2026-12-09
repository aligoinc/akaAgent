import { useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, CircleAlert, Image as ImageIcon, X } from 'lucide-react'
import {
  LISTING_SITE_LABELS, formatVnd, resolveListingSiteValues,
  type ListingDraft, type ListingIssue, type ListingSite, type ListingSiteOverrides, type ListingSiteSettings, type ListingSiteSpec
} from '../../../../shared/listingPost'

export interface ListingPreviewSite {
  site: ListingSite
  spec: ListingSiteSpec
  accountName: string
  overrides: ListingSiteOverrides
  settings: ListingSiteSettings
  issues: ListingIssue[]
}

interface Props {
  draft: ListingDraft
  sites: ListingPreviewSite[]
  onClose: () => void
}

const ADDRESS_KEYS = ['address', 'houseNumber', 'street', 'oldWard', 'ward', 'newWard', 'district', 'province']
const MAIN_KEYS = new Set(['title', 'description', 'price', 'priceUnit', 'area', 'areaOther', ...ADDRESS_KEYS])

/** Bản dựng của app: tin sẽ gửi cho từng trang (không phải giao diện thật của trang). */
export function ListingPreviewModal({ draft, sites, onClose }: Props) {
  const [active, setActive] = useState<ListingSite | null>(sites[0]?.site ?? null)
  const current = sites.find(item => item.site === active) ?? sites[0]

  const body = current ? (() => {
    const values = resolveListingSiteValues(draft, current.spec, current.overrides)
    const byKey = new Map(values.map(item => [item.key, item]))
    const show = (key: string) => byKey.get(key)?.display || ''
    const priceUnit = show('priceUnit')
    const priceValue = byKey.get('price')?.value
    const price = typeof priceValue === 'number' ? formatVnd(priceValue) : show('price')
    const priceText = priceUnit === 'Thoả thuận' ? 'Thoả thuận' : [price, priceUnit && priceUnit !== 'VND' ? priceUnit : ''].filter(Boolean).join(' · ')
    const area = show('area') || show('areaOther')
    const address = ADDRESS_KEYS.map(show).filter(Boolean).join(', ')
    const details = values.filter(item => !MAIN_KEYS.has(item.key) && item.display)
    const packageLabel = current.spec.packages.find(item => item.value === current.settings.packageCode)?.label ?? current.settings.packageCode
    const posterLabel = current.spec.posterTypes?.find(item => item.value === current.settings.posterType)?.label
    return (
      <div className="listing-preview-body">
        <div className="listing-preview-photos">
          {draft.photos.length ? draft.photos.map((photo, index) => (
            <div key={photo.id} className={`listing-preview-photo${index === 0 ? ' is-cover' : ''}`}>
              {photo.cloudUrl ? <img src={photo.cloudUrl} alt="" /> : <ImageIcon size={22} />}
            </div>
          )) : <div className="listing-muted">Chưa có ảnh.</div>}
        </div>
        <h3 className="listing-preview-title">{show('title') || <span className="listing-muted">Chưa có tiêu đề</span>}</h3>
        <div className="listing-preview-facts">
          <div><span className="listing-muted">Mức giá</span><strong>{priceText || '—'}</strong></div>
          <div><span className="listing-muted">Diện tích</span><strong>{area || '—'}</strong></div>
        </div>
        <div className="listing-preview-address">{address || <span className="listing-muted">Chưa có địa chỉ</span>}</div>
        {details.length ? (
          <div className="listing-preview-details">
            {details.map(item => <div key={item.key}><span className="listing-muted">{item.label}</span><span>{item.display}</span></div>)}
          </div>
        ) : null}
        <div className="listing-preview-description">{show('description') || <span className="listing-muted">Chưa có mô tả</span>}</div>
        <div className="listing-preview-settings">
          <span>Tài khoản: {current.accountName}</span>
          <span>Gói: {packageLabel}</span>
          {current.spec.days.length ? <span>Số ngày: {current.settings.days ? `${current.settings.days} ngày` : 'ít nhất trang cho phép'}</span> : null}
          {current.spec.paid ? <span>Phí tối đa mỗi tin: {current.settings.maxFeeVnd === null ? 'chưa đặt' : formatVnd(current.settings.maxFeeVnd)}</span> : null}
          {posterLabel ? <span>Bạn là: {posterLabel}</span> : null}
        </div>
        {current.issues.length ? (
          <ul className="listing-issue-list">{current.issues.map(issue => <li key={issue.field + issue.code}>{issue.message}</li>)}</ul>
        ) : null}
      </div>
    )
  })() : <div className="listing-muted listing-preview-body">Chọn tài khoản đăng để xem trước.</div>

  return createPortal(
    <div className="modal-overlay listing-preview-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="listing-preview-modal" role="dialog" aria-label="Xem trước tin đăng">
        <div className="modal-header">
          <span className="modal-title">Xem trước tin đăng</span>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng"><X size={18} /></button>
        </div>
        <div className="listing-preview-tabs">
          {sites.map(item => (
            <button key={item.site} type="button" className={`listing-preview-tab${item.site === current?.site ? ' is-active' : ''}`} onClick={() => setActive(item.site)}>
              {item.issues.length ? <CircleAlert size={13} /> : <CheckCircle2 size={13} />}
              {LISTING_SITE_LABELS[item.site]}
            </button>
          ))}
        </div>
        <div className="listing-preview-note listing-muted">Đây là bản dựng của app, không phải giao diện thật của trang.</div>
        {body}
      </div>
    </div>,
    document.body
  )
}
