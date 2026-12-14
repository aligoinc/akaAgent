import { useRef, useState, type ReactNode } from 'react'
import {
  LISTING_FIELDS, formatVnd, type ListingFieldKey, type ListingFieldState, type ListingParseResult
} from '../../../../shared/listingPost'

/** Giá trị để sửa trong ô (không kèm đơn vị; tiền ghi kiểu "8,5 tỷ" để đọc lại được). */
export function listingInputText(key: ListingFieldKey, state: ListingFieldState | undefined): string {
  if (!state) return ''
  const def = LISTING_FIELDS[key]
  if (def.kind === 'money' && typeof state.value === 'number') return formatVnd(state.value)
  if (def.kind === 'number') return String(state.value).replace('.', ',')
  return String(state.value)
}

export function listingSourceText(state: ListingFieldState | undefined): string {
  if (!state) return ''
  if (state.source.kind === 'user') return 'Bạn nhập'
  if (state.source.kind === 'answer') return 'Bạn trả lời aka'
  return state.source.ref && state.source.ref !== 'aka viết' ? `aka điền · ${state.source.ref}` : 'aka viết'
}

const PARSE_ERRORS: Record<'invalid' | 'out_of_range', string> = {
  invalid: 'Không đọc được giá trị này.',
  out_of_range: 'Giá trị ngoài khoảng cho phép.'
}

interface Props {
  fieldKey: ListingFieldKey
  state: ListingFieldState | undefined
  /** Một trang đã chọn bắt buộc ô này. */
  required?: boolean
  /** Có mục aka cần bạn xem trên ô này. */
  needsReview?: boolean
  /** Lỗi bộ kiểm của trang trên ô này. */
  issue?: string | null
  /** Trang cần ô này mà ô còn trống, ví dụ "Batdongsan, Nhà Tốt". */
  missingSites?: string
  /** Câu hỏi aka đang chờ bạn xác nhận trên ô này. */
  reviewNote?: string | null
  disabled?: boolean
  placeholder?: string
  label?: string
  counter?: ReactNode
  actions?: ReactNode
  wide?: boolean
  onCommit: (raw: string) => ListingParseResult
}

export function ListingFieldInput({
  fieldKey, state, required, needsReview, issue, missingSites, reviewNote, disabled, placeholder, label, counter, actions, wide, onCommit
}: Props) {
  const def = LISTING_FIELDS[fieldKey]
  const [text, setText] = useState(() => listingInputText(fieldKey, state))
  const [error, setError] = useState<string | null>(null)
  const focused = useRef(false)
  const current = listingInputText(fieldKey, state)

  // Giá trị đổi từ bên ngoài (aka điền, Hoàn tác, mở nháp): cập nhật ngay trong lần vẽ này; ô đang gõ thì giữ chữ khách gõ.
  const [synced, setSynced] = useState(current)
  if (synced !== current) {
    setSynced(current)
    if (!focused.current) {
      setText(current)
      setError(null)
    }
  }

  const commit = (raw: string) => {
    if (raw.trim() === current.trim()) {
      setError(null)
      return
    }
    const result = onCommit(raw)
    if (result.ok) setError(null)
    else if (result.reason === 'empty') setError(null)
    else setError(PARSE_ERRORS[result.reason])
  }

  const missing = required && !state
  const className = [
    'listing-field',
    wide || def.kind === 'longtext' ? 'is-wide' : '',
    needsReview ? 'is-review' : missing ? 'is-missing' : '',
    error || issue ? 'has-error' : ''
  ].filter(Boolean).join(' ')
  const source = listingSourceText(state)

  return (
    <div className={className} data-field={fieldKey}>
      <div className="listing-field-label">
        <span>{label ?? def.label}{required ? <span className="listing-field-required"> *</span> : null}</span>
        {counter}
      </div>
      {def.kind === 'enum' ? (
        <select
          className="listing-input"
          value={state ? String(state.value) : ''}
          disabled={disabled}
          onChange={event => {
            const result = onCommit(event.target.value)
            setError(result.ok || result.reason === 'empty' ? null : PARSE_ERRORS[result.reason])
          }}
        >
          <option value="">Chưa chọn</option>
          {Object.entries(def.options || {}).map(([value, optionLabel]) => <option key={value} value={value}>{optionLabel}</option>)}
        </select>
      ) : def.kind === 'longtext' ? (
        <textarea
          className="listing-input listing-textarea"
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          rows={7}
          onFocus={() => { focused.current = true }}
          onChange={event => setText(event.target.value)}
          onBlur={event => { focused.current = false; commit(event.target.value) }}
        />
      ) : (
        <div className="listing-input-wrap">
          <input
            className="listing-input"
            value={text}
            disabled={disabled}
            placeholder={placeholder ?? (def.kind === 'money' ? 'Ví dụ: 8,5 tỷ' : undefined)}
            inputMode={def.kind === 'number' ? 'decimal' : undefined}
            onFocus={() => { focused.current = true }}
            onChange={event => setText(event.target.value)}
            onBlur={event => { focused.current = false; commit(event.target.value) }}
            onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }}
          />
          {def.unit && def.kind === 'number' ? <span className="listing-input-unit">{def.unit}</span> : null}
        </div>
      )}
      <div className="listing-field-meta">
        {error ? <span className="listing-field-error">{error}</span>
          : issue ? <span className="listing-field-error">{issue}</span>
          : needsReview ? <span className="listing-field-note is-warning" title={reviewNote || undefined}>Cần xác nhận · xem ở khung aka</span>
          : source ? <span className="listing-field-source" title={state?.source.quote || undefined}>{source}</span>
          : missing ? <span className="listing-field-note is-warning">Còn thiếu{missingSites ? ` · ${missingSites} cần` : ''}</span>
          : null}
        {actions}
      </div>
    </div>
  )
}
