import { useEffect, useState } from 'react'
import { CheckCircle2, CircleAlert, Loader2, Pencil, RefreshCw, RotateCcw } from 'lucide-react'
import {
  LISTING_SITE_LABELS, formatVnd, listingSiteNumber, listingWhenMatches, parseVietnameseMoney, resolveListingSiteValues,
  type ListingDraft, type ListingIssue, type ListingSite, type ListingSiteField, type ListingSiteOverrides,
  type ListingSiteSettings, type ListingSiteSpec
} from '../../../../shared/listingPost'
import { listingPrecheckNote } from '../../../../shared/listingPostPrecheck'
import type { ListingPrecheckState } from './useListingPrecheck'

/** Lựa chọn của ô trang đang hợp với tin gốc (theo điều kiện `when`), bỏ trùng. */
function siteFieldOptions(draft: ListingDraft, field: ListingSiteField): string[] {
  const out: string[] = []
  for (const option of field.options || []) {
    if (!listingWhenMatches(draft, option.when)) continue
    if (!out.includes(option.value)) out.push(option.value)
  }
  return out
}

/**
 * Ô khách phải điền cho riêng trang này (ô chỉ trang có, hoặc trang không có lựa chọn cho giá trị của tin): hiện ô nhập / ô chọn ngay ở dòng,
 * không cần bấm "Sửa riêng". Chọn là lưu; ô chữ / số lưu khi rời ô hoặc Enter.
 */
function InlineSiteInput({ field, options, label, listId, onCommit }: {
  field: ListingSiteField
  options: string[]
  label: string
  listId: string
  onCommit: (value: string | number) => void
}) {
  const [text, setText] = useState('')
  useEffect(() => { setText('') }, [field.key])
  if (field.type === 'select' && !field.allowCustom) {
    return (
      <select className="listing-input listing-site-inline" aria-label={label} value=""
        onChange={event => { if (event.target.value) onCommit(event.target.value) }}>
        <option value="">Chọn {label.toLowerCase()}</option>
        {options.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    )
  }
  const commit = () => {
    const value = text.trim()
    if (!value) return
    onCommit(field.type === 'number' ? (Number(value.replace(',', '.')) || value) : value)
  }
  return (
    <input className="listing-input listing-site-inline" aria-label={label} value={text} inputMode={field.type === 'number' ? 'decimal' : undefined}
      placeholder={field.type === 'number' ? 'Nhập số' : 'Nhập'} list={options.length && field.allowCustom ? listId : undefined}
      onChange={event => setText(event.target.value)} onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }} />
  )
}

interface Props {
  site: ListingSite
  spec: ListingSiteSpec
  draft: ListingDraft
  accountName: string
  overrides: ListingSiteOverrides
  settings: ListingSiteSettings
  issues: ListingIssue[]
  disabled?: boolean
  /** Kết quả kiểm trên trang lúc soạn tin (không có khi chỉ xem). */
  precheck?: ListingPrecheckState
  /** Tin cùng tiêu đề tài khoản đã đăng / đang chờ đăng lên trang (chỉ báo). */
  historyNote?: string | null
  onRecheck?: () => void
  onOverride: (key: string, value: string | number | null) => void
  onSettings: (patch: Partial<ListingSiteSettings>) => void
}

export function ListingSiteCard({ site, spec, draft, accountName, overrides, settings, issues, disabled, precheck, historyNote, onRecheck, onOverride, onSettings }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [feeText, setFeeText] = useState(settings.maxFeeVnd === null ? '' : formatVnd(settings.maxFeeVnd))
  const [feeError, setFeeError] = useState<string | null>(null)
  const values = resolveListingSiteValues(draft, spec, overrides)
  const fieldsByKey = new Map(spec.fields.map(field => [field.key, field]))
  const issueByKey = new Map<string, string>()
  for (const issue of issues) if (!issueByKey.has(issue.field)) issueByKey.set(issue.field, issue.message)
  const rows = values.filter(item => {
    const field = fieldsByKey.get(item.key)
    return item.origin !== 'none' || field?.required || issueByKey.has(item.key) || item.unmapped
  })
  const name = LISTING_SITE_LABELS[site]
  // Địa chỉ của tin không có trong danh sách của trang: cho chọn ngay trong danh sách trang trả về.
  const siteList = precheck?.result?.status === 'address_not_found' && precheck.result.options.length ? precheck.result : null
  const precheckNote = precheck ? listingPrecheckNote(site, precheck) : null
  // Đã kiểm mà trang báo hết lượt đăng: không phải "kiểm xong" (khách có thể mua thêm lượt rồi kiểm lại).
  const precheckOk = precheck?.result?.status === 'ok' && !precheck.result.quota
  const canRecheck = !!precheck?.key && !precheck.checking && !!precheck.result && !precheckOk
  const rowKeys = new Set(rows.map(item => item.key))
  const otherIssues = issues.filter(issue => !rowKeys.has(issue.field))

  const startEdit = (key: string, display: string) => {
    setEditing(key)
    setEditText(display)
  }
  const finishEdit = (field: ListingSiteField) => {
    const text = editText.trim()
    setEditing(null)
    if (!text) return
    // Số theo cách viết của người Việt ("1.200" = 1200, giá "8,5 tỷ"); không đọc được thì giữ chữ để bộ kiểm báo.
    onOverride(field.key, field.type === 'number' ? (listingSiteNumber(field, text) ?? text) : text)
  }

  return (
    <div className="listing-site-card">
      <div className="listing-site-card-head">
        <div>
          <div className="listing-site-card-title">{name}</div>
          <div className="listing-site-card-account">Tài khoản: {accountName}</div>
        </div>
        {issues.length ? (
          <span className="listing-chip is-warning"><CircleAlert size={13} /> Chưa đủ: {issues.length} mục</span>
        ) : (
          <span className="listing-chip is-success"><CheckCircle2 size={13} /> Đủ thông tin</span>
        )}
      </div>

      {precheckNote ? (
        <div className={`listing-site-precheck${precheckOk ? ' is-ok' : ''}`}>
          {precheck?.checking ? <Loader2 size={13} className="spin" /> : precheckOk ? <CheckCircle2 size={13} /> : <CircleAlert size={13} />}
          <span>{precheckNote}</span>
        </div>
      ) : null}
      {historyNote ? (
        <div className="listing-site-precheck">
          <CircleAlert size={13} />
          <span>{historyNote}</span>
        </div>
      ) : null}
      {canRecheck && onRecheck && !disabled ? (
        <div className="listing-site-precheck-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRecheck}><RefreshCw size={13} /> Kiểm tra lại</button>
        </div>
      ) : null}

      <div className="listing-site-values">
        {rows.map(item => {
          const field = fieldsByKey.get(item.key)!
          const issue = issueByKey.get(item.key)
          const isEditing = editing === item.key
          const options = field.type === 'select' ? siteFieldOptions(draft, field) : []
          // Ô chỉ trang có / trang không có lựa chọn cho giá trị của tin: khách điền ngay ở đây.
          const listed = siteList && siteList.field === item.key ? siteList.options : null
          const inline = !disabled && !isEditing && (!!listed || (item.origin !== 'override' && (field.from === null || !!item.unmapped)))
          return (
            <div key={item.key} className={`listing-site-row${issue ? ' has-error' : ''}`}>
              <div className="listing-site-row-label">{item.label}{field.required ? <span className="listing-field-required"> *</span> : null}</div>
              <div className="listing-site-row-value">
                {isEditing ? (
                  field.type === 'select' && !field.allowCustom ? (
                    <select className="listing-input" autoFocus value={editText} onChange={event => setEditText(event.target.value)} onBlur={() => finishEdit(field)}>
                      <option value="">Chưa chọn</option>
                      {options.map(option => <option key={option} value={option}>{option}</option>)}
                    </select>
                  ) : field.type === 'longtext' ? (
                    <textarea className="listing-input listing-textarea" autoFocus rows={6} value={editText}
                      onChange={event => setEditText(event.target.value)} onBlur={() => finishEdit(field)} />
                  ) : (
                    <input className="listing-input" autoFocus value={editText} list={options.length ? `listing-opt-${site}-${item.key}` : undefined}
                      onChange={event => setEditText(event.target.value)} onBlur={() => finishEdit(field)}
                      onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }} />
                  )
                ) : inline ? (
                  <>
                    {(item.unmapped || listed) && item.display ? <span className="listing-muted">{item.display}</span> : null}
                    <InlineSiteInput field={listed ? { ...field, type: 'select', allowCustom: false } : field} options={listed || options} label={item.label}
                      listId={`listing-opt-${site}-${item.key}`} onCommit={value => onOverride(field.key, value)} />
                  </>
                ) : (
                  <span className={item.display ? (field.type === 'longtext' ? 'listing-site-longtext' : '') : 'listing-muted'}>
                    {item.display || 'Chưa có'}
                  </span>
                )}
                {options.length && field.allowCustom ? (
                  <datalist id={`listing-opt-${site}-${item.key}`}>{options.map(option => <option key={option} value={option} />)}</datalist>
                ) : null}
                {issue ? <div className="listing-field-error">{issue}</div> : null}
              </div>
              <div className="listing-site-row-actions">
                {item.origin === 'override' ? <span className="listing-chip is-accent">Sửa riêng</span> : null}
                {!disabled && !isEditing && !inline ? (
                  item.origin === 'override' ? (
                    <button type="button" className="btn-icon" title="Đưa về giá trị chung" onClick={() => onOverride(item.key, null)}>
                      <RotateCcw size={14} />
                    </button>
                  ) : (
                    <button type="button" className="btn-icon" title={`Sửa riêng cho ${name}`} onClick={() => startEdit(item.key, item.display)}>
                      <Pencil size={14} />
                    </button>
                  )
                ) : null}
              </div>
            </div>
          )
        })}
      </div>

      {otherIssues.length ? (
        <ul className="listing-issue-list">
          {otherIssues.map(issue => <li key={issue.field + issue.code}>{issue.message}</li>)}
        </ul>
      ) : null}

      <div className="listing-site-settings">
        <div className="listing-site-settings-title">Cài đặt đăng</div>
        <div className="listing-site-settings-grid">
          <label className="listing-field">
            <span className="listing-field-label">Gói đăng</span>
            <select className="listing-input" value={settings.packageCode} disabled={disabled}
              onChange={event => onSettings({ packageCode: event.target.value })}>
              {spec.packages.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          {spec.days.length ? (
            <label className="listing-field">
              <span className="listing-field-label">Số ngày đăng</span>
              <select className="listing-input" value={settings.days === null ? '' : String(settings.days)} disabled={disabled}
                onChange={event => onSettings({ days: event.target.value ? Number(event.target.value) : null })}>
                <option value="">Ít nhất trang cho phép</option>
                {spec.days.map(day => <option key={day} value={day}>{day} ngày</option>)}
              </select>
            </label>
          ) : null}
          {spec.posterTypes?.length ? (
            <label className="listing-field">
              <span className="listing-field-label"><span>Bạn là<span className="listing-field-required"> *</span></span></span>
              <select className="listing-input" value={settings.posterType || ''} disabled={disabled}
                onChange={event => onSettings({ posterType: event.target.value || null })}>
                <option value="">Chưa chọn</option>
                {spec.posterTypes.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          ) : null}
          {spec.paid ? (
            <label className="listing-field">
              <span className="listing-field-label"><span>Phí tối đa mỗi tin<span className="listing-field-required"> *</span></span></span>
              <input className="listing-input" value={feeText} disabled={disabled} placeholder="Ví dụ: 50 nghìn"
                onChange={event => setFeeText(event.target.value)}
                onBlur={() => {
                  const text = feeText.trim()
                  if (!text) { setFeeError(null); onSettings({ maxFeeVnd: null }); return }
                  const value = /^0+$/.test(text) ? 0 : parseVietnameseMoney(text)
                  if (value === null) { setFeeError('Không đọc được số tiền này.'); return }
                  setFeeError(null)
                  setFeeText(value === 0 ? '0' : formatVnd(value))
                  onSettings({ maxFeeVnd: value })
                }} />
              <span className="listing-field-meta">
                {feeError ? <span className="listing-field-error">{feeError}</span> : <span className="listing-muted">App không tự nạp tiền vào tài khoản trang.</span>}
              </span>
            </label>
          ) : null}
        </div>
      </div>
    </div>
  )
}
