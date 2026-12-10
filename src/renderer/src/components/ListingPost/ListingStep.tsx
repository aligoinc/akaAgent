/** Mảnh giao diện dùng chung của form Đăng tin BĐS và Copy từ nguồn (bản thiết kế KhGgd5QFKRNuL7Lrf7HHWP). */
import type { ReactNode } from 'react'

/** Thẻ có số thứ tự: "1 Loại tài khoản", "2 Chọn tài khoản"… */
export function ListingStep({ n, title, badge, aside, children }: {
  n: number
  title: string
  /** Nhãn nhỏ cạnh tiêu đề, ví dụ "aka điền, bạn sửa hoặc tự nhập được". */
  badge?: string
  /** Câu nhỏ ở góc phải tiêu đề. */
  aside?: string
  children: ReactNode
}) {
  return (
    <section className="listing-section listing-step" data-step={n}>
      <div className="listing-step-head">
        <span className="listing-step-number">{n}</span>
        <h3 className="listing-section-title">{title}</h3>
        {badge ? <span className="listing-step-badge">{badge}</span> : null}
        {aside ? <span className="listing-muted listing-step-aside">{aside}</span> : null}
      </div>
      {children}
    </section>
  )
}

/** Nút chuyển "Nhập tin | Copy từ nguồn" ở đầu form (chỉ khi thêm mới). */
export function ListingModeSwitch({ active, disabled, onManual, onSource }: {
  active: 'manual' | 'source'
  disabled?: boolean
  onManual: () => void
  onSource: () => void
}) {
  return (
    <div className="listing-mode-switch" role="tablist" aria-label="Cách thêm tin">
      <button type="button" role="tab" aria-selected={active === 'manual'} className={active === 'manual' ? 'is-active' : ''}
        disabled={disabled} onClick={() => { if (active !== 'manual') onManual() }}>Nhập tin</button>
      <button type="button" role="tab" aria-selected={active === 'source'} className={active === 'source' ? 'is-active' : ''}
        disabled={disabled} onClick={() => { if (active !== 'source') onSource() }}>Copy từ nguồn</button>
    </div>
  )
}

/** Trạng thái đăng nhập trang của tài khoản Website (cột "Đã đăng nhập" / "Chưa đăng nhập"). */
export function listingLoginText(loginStatus: string | null | undefined): { text: string; ok: boolean } | null {
  const value = String(loginStatus ?? '').trim()
  if (!value) return null
  if (value === 'đã đăng nhập') return { text: 'Đã đăng nhập', ok: true }
  return { text: value.charAt(0).toUpperCase() + value.slice(1), ok: false }
}
