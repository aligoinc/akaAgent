/** Mảnh giao diện dùng chung của form Đăng tin BĐS và Copy từ nguồn (bản thiết kế KhGgd5QFKRNuL7Lrf7HHWP). */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Check } from 'lucide-react'

/** Thẻ có số thứ tự: "1 Loại tài khoản", "2 Chọn tài khoản"… */
export function ListingStep({ n, stepKey, title, badge, aside, children }: {
  n: number
  /** Khoá mục cho panel trái (mặc định là số thứ tự). */
  stepKey?: string
  title: string
  /** Nhãn nhỏ cạnh tiêu đề, ví dụ "aka điền, bạn sửa hoặc tự nhập được". */
  badge?: string
  /** Câu nhỏ ở góc phải tiêu đề. */
  aside?: string
  children: ReactNode
}) {
  return (
    <section className="listing-section listing-step" data-step={stepKey ?? String(n)}>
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

/** Một mục của panel trái: số (hoặc dấu tích khi xong), tên, "đã xong / tổng" và chấm từng ô như form thêm chiến dịch. */
export interface ListingStepperItem {
  key: string
  /** Số hiện ở vòng tròn; không có thì hiện dấu chấm. */
  n?: number
  title: string
  fields: Array<{ label: string; done: boolean }>
  /** Mục chỉ để xem (ví dụ "Tin lấy về"): không đếm "đã xong / tổng", không đánh dấu xong. */
  info?: boolean
}

/** Panel trái của form Đăng tin BĐS / Copy từ nguồn (giống form thêm chiến dịch): bấm mục thì cuộn tới phần đó. */
export function ListingStepper({ items, scrollRef }: { items: ListingStepperItem[]; scrollRef: RefObject<HTMLElement | null> }) {
  const [active, setActive] = useState<string | null>(items[0]?.key ?? null)
  const keys = items.map(item => item.key).join('|')
  // Bấm một mục thì giữ mục đó sáng trong lúc cuộn tới (cuộn êm phát nhiều lần sự kiện cuộn).
  const lockUntil = useRef(0)
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const update = () => {
      if (performance.now() < lockUntil.current) return
      const rect = box.getBoundingClientRect()
      const sections = Array.from(box.querySelectorAll<HTMLElement>('[data-step]'))
      // Cuộn hết cỡ: mục cuối còn thấy trên màn là mục đang xem (mục cuối ngắn không lên được tới đầu khung).
      const atBottom = box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 4
      let current: string | null = null
      for (const section of sections) {
        const top = section.getBoundingClientRect().top
        if (atBottom ? top < rect.bottom - 40 : top <= rect.top + 24) current = section.dataset.step ?? null
      }
      setActive(current ?? sections[0]?.dataset.step ?? null)
    }
    update()
    box.addEventListener('scroll', update, { passive: true })
    return () => box.removeEventListener('scroll', update)
  }, [scrollRef, keys])
  const jump = (key: string) => {
    const box = scrollRef.current
    const section = box?.querySelector<HTMLElement>(`[data-step="${key}"]`)
    if (!box || !section) return
    lockUntil.current = performance.now() + 900
    box.scrollTo({ top: box.scrollTop + section.getBoundingClientRect().top - box.getBoundingClientRect().top - 12, behavior: 'smooth' })
    setActive(key)
  }
  return (
    <nav className="stepper-sidebar listing-stepper" aria-label="Các mục của form">
      {items.map(item => {
        const done = item.fields.filter(field => field.done).length
        const complete = !item.info && item.fields.length > 0 && done === item.fields.length
        return (
          <div key={item.key} role="button" tabIndex={0} aria-current={active === item.key ? 'step' : undefined}
            className={`stepper-step${active === item.key ? ' active' : ''}${complete ? ' complete' : ''}`}
            onClick={() => jump(item.key)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); jump(item.key) } }}>
            <div className="stepper-step-header">
              <div className={`stepper-number${complete ? ' complete' : ''}`}>{complete ? <Check size={14} /> : item.n ?? '•'}</div>
              <span className="stepper-step-title">{item.title}</span>
              {item.fields.length && !item.info ? <span className="stepper-step-count">{done} / {item.fields.length}</span> : null}
            </div>
            {item.fields.length ? (
              <div className="stepper-step-fields">
                {item.fields.map((field, index) => (
                  <div key={`${field.label}-${index}`} className="stepper-field-item">
                    <div className={`stepper-field-dot${field.done ? ' complete' : ''}`} />
                    <span className="stepper-field-label">{field.label}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )
      })}
    </nav>
  )
}
