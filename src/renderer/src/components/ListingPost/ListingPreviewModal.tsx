import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, CheckCircle2, CircleAlert, Image as ImageIcon, X } from 'lucide-react'
import {
  LISTING_SITE_LABELS, formatVnd, resolveListingSiteValues,
  type ListingDraft, type ListingFieldKey, type ListingIssue, type ListingSite, type ListingSiteOverrides, type ListingSiteSettings, type ListingSiteSpec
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
  /** Lịch đăng của form nhập tin (Copy từ nguồn không có). */
  schedule?: { mode: 'now' | 'at'; at: string }
  onClose: () => void
}

const ADDRESS_KEYS = ['address', 'houseNumber', 'street', 'oldWard', 'ward', 'newWard', 'district', 'province']
const MAIN_KEYS = new Set(['title', 'description', 'price', 'priceUnit', 'area', 'areaOther', ...ADDRESS_KEYS])
const ADDRESS_FIELDS: ListingFieldKey[] = ['province', 'district', 'ward', 'oldWard', 'street', 'houseNumber']

/** Mục của bảng "Kiểm tra trước khi lưu": mỗi mục khớp các lỗi của trang thuộc mục đó. */
const CHECKS: Array<{ label: string; match: (issue: ListingIssue) => boolean }> = [
  { label: 'Ảnh', match: issue => issue.field === 'photos' },
  { label: 'Tiêu đề', match: issue => issue.listingField === 'title' || issue.field === 'title' },
  { label: 'Mô tả', match: issue => issue.listingField === 'description' || issue.field === 'description' },
  { label: 'Giá', match: issue => issue.listingField === 'price' || issue.listingField === 'priceUnit' },
  { label: 'Diện tích', match: issue => issue.listingField === 'area' },
  { label: 'Địa chỉ', match: issue => (!!issue.listingField && ADDRESS_FIELDS.includes(issue.listingField)) || ADDRESS_KEYS.includes(issue.field) },
  { label: 'Cài đặt đăng', match: issue => issue.field.startsWith('settings.') }
]

function formatSchedule(schedule: Props['schedule']): string | null {
  if (!schedule) return null
  if (schedule.mode === 'now') return 'Ngay khi lưu'
  const date = new Date(schedule.at)
  return Number.isNaN(date.getTime()) ? 'Hẹn giờ' : date.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** Bản dựng của app: tin sẽ gửi cho từng trang (không phải giao diện thật của trang). */
export function ListingPreviewModal({ draft, sites, schedule, onClose }: Props) {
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
    const title = show('title')
    const titleField = current.spec.fields.find(field => field.from === 'title')
    const photos = draft.photos
    const photoRule = current.spec.photos.max ? `${current.spec.photos.min}–${current.spec.photos.max} ảnh` : `ít nhất ${current.spec.photos.min} ảnh`
    const matched = new Set<ListingIssue>()
    const checks = CHECKS.map(check => {
      const issues = current.issues.filter(check.match)
      issues.forEach(issue => matched.add(issue))
      return { label: check.label, issues }
    }).filter(check => check.label !== 'Cài đặt đăng' || check.issues.length)
    const otherIssues = current.issues.filter(issue => !matched.has(issue))
    const when = formatSchedule(schedule)
    return (
      <div className="listing-preview-body">
        <div className="listing-preview-main">
          <div className="listing-preview-gallery">
            {photos.length ? photos.slice(0, 3).map((photo, index) => (
              <div key={photo.id} className={`listing-preview-photo${index === 0 ? ' is-cover' : ''}`}>
                {photo.cloudUrl ? <img src={photo.cloudUrl} alt="" /> : <ImageIcon size={22} />}
                {index === 2 && photos.length > 3 ? <span className="listing-preview-more">+{photos.length - 3} ảnh</span> : null}
              </div>
            )) : <div className="listing-muted">Chưa có ảnh.</div>}
          </div>
          <div className="listing-muted">{photos.length} ảnh · {LISTING_SITE_LABELS[current.site]} cần {photoRule}</div>
          <h3 className="listing-preview-title">{title || <span className="listing-muted">Chưa có tiêu đề</span>}</h3>
          {title ? (
            <div className="listing-muted">Tiêu đề {title.length}{titleField?.max ? ` / ${titleField.max}` : ''} ký tự</div>
          ) : null}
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
          <div className="listing-preview-section-title">Mô tả</div>
          <div className="listing-preview-description">{show('description') || <span className="listing-muted">Chưa có mô tả</span>}</div>
        </div>
        <aside className="listing-preview-side">
          <div className="listing-preview-card">
            <div className="listing-preview-card-title">Kiểm tra trước khi lưu</div>
            {checks.map(check => (
              <div key={check.label} className="listing-preview-check" data-ok={!check.issues.length}>
                {check.issues.length ? <CircleAlert size={14} /> : <CheckCircle2 size={14} />}
                <span>
                  <strong>{check.label}</strong>
                  {check.issues.map(issue => <span key={issue.field + issue.code} className="listing-preview-check-text">{issue.message}</span>)}
                </span>
              </div>
            ))}
            {otherIssues.map(issue => (
              <div key={issue.field + issue.code} className="listing-preview-check" data-ok="false">
                <CircleAlert size={14} />
                <span className="listing-preview-check-text">{issue.message}</span>
              </div>
            ))}
          </div>
          <div className="listing-preview-card">
            <div className="listing-preview-card-title">Sẽ đăng thế nào</div>
            <dl className="listing-preview-settings">
              <dt>Tài khoản</dt><dd>{current.accountName}</dd>
              <dt>Gói đăng</dt><dd>{packageLabel}</dd>
              {current.spec.days.length ? <><dt>Số ngày</dt><dd>{current.settings.days ? `${current.settings.days} ngày` : 'Ít nhất trang cho phép'}</dd></> : null}
              {current.spec.paid ? <><dt>Phí tối đa mỗi tin</dt><dd>{current.settings.maxFeeVnd === null ? 'Chưa đặt' : formatVnd(current.settings.maxFeeVnd)}</dd></> : null}
              {posterLabel ? <><dt>Bạn là</dt><dd>{posterLabel}</dd></> : null}
              {when ? <><dt>Lịch</dt><dd>{when}</dd></> : null}
            </dl>
          </div>
        </aside>
      </div>
    )
  })() : <div className="listing-muted listing-preview-body">Chọn tài khoản đăng để xem trước.</div>

  return createPortal(
    <div className="modal-overlay listing-preview-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="listing-preview-modal" role="dialog" aria-label="Xem trước tin đăng">
        <div className="modal-header listing-post-head">
          <div className="listing-post-head-text">
            <span className="modal-title">Xem trước tin đăng</span>
            <span className="listing-muted">Đây là bản dựng của app, không phải giao diện thật của trang.</span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}><ArrowLeft size={14} /> Quay lại form</button>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng"><X size={18} /></button>
        </div>
        <div className="listing-preview-tabs" role="tablist">
          {sites.map(item => (
            <button key={item.site} type="button" role="tab" aria-selected={item.site === current?.site}
              className={`listing-preview-tab${item.site === current?.site ? ' is-active' : ''}`} onClick={() => setActive(item.site)}>
              {LISTING_SITE_LABELS[item.site]}
              <span className={`listing-chip ${item.issues.length ? 'is-warning' : 'is-success'}`}>
                {item.issues.length ? `Còn thiếu ${item.issues.length}` : 'Đủ thông tin'}
              </span>
            </button>
          ))}
        </div>
        {body}
      </div>
    </div>,
    document.body
  )
}
