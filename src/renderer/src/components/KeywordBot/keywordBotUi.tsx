import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowLeft, Check, CircleAlert, Info, X } from 'lucide-react'
import { create } from 'zustand'
import { useUiStore } from '../../stores/uiStore'
import { useAuthStore } from '../../stores/authStore'
import { keywordBotPlatformLabel } from '../../../../shared/keywordBot'

export type KwTone = 'green' | 'muted' | 'amber' | 'red' | 'blue'

const initialsOf = (name: string): string =>
  name.trim().split(/\s+/).slice(-2).map(part => part[0] ?? '').join('').toUpperCase() || 'F'

/** Màu nền ổn định theo chuỗi cho avatar chữ (chữ trắng trên nền đậm ở cả hai giao diện). */
function avatarColor(seed: string): string {
  const palette = ['#0f766e', '#8145b5', '#915c00', '#3a5bc7', '#b42328', '#4d6b16', '#60646c']
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return palette[hash % palette.length]
}

export function KwAvatar({ name, size = 28 }: { name: string; size?: number }) {
  const style: CSSProperties = { width: size, height: size, background: avatarColor(name), fontSize: Math.round(size * 0.38) }
  return <span className="kw-avatar" style={style} aria-hidden="true">{initialsOf(name)}</span>
}

/** Tổ chức bật TikTok (tiktok.campaigns): bot có thể có cả tài khoản Facebook lẫn TikTok, ghi nền tảng cạnh tên tài khoản. */
export function useKwShowPlatform(): boolean {
  return useAuthStore(state => state.user?.tiktokEnabled === true)
}

/** Nhãn nền tảng nhỏ cạnh tên tài khoản ("Facebook" / "TikTok"). */
export function KwPlatform({ channel }: { channel: string }) {
  const show = useKwShowPlatform()
  if (!show) return null
  return <span className="kw-platform">{keywordBotPlatformLabel(channel)}</span>
}

export function KwAccountChip({ name, muted, channel }: { name: string; muted?: boolean; channel?: string }) {
  return <span className={`kw-account-chip ${muted ? 'muted' : ''}`}><KwAvatar name={name} size={20} />{name}{channel && <KwPlatform channel={channel} />}</span>
}

export function KwChip({ tone, children }: { tone: KwTone; children: ReactNode }) {
  return <span className={`kw-chip kw-chip-${tone}`}>{children}</span>
}

export function KwNotice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green' | 'muted'; children: ReactNode }) {
  const Icon = tone === 'red' ? CircleAlert : tone === 'green' ? Check : tone === 'muted' ? Info : AlertTriangle
  return <div className={`kw-notice kw-notice-${tone}`} role={tone === 'red' ? 'alert' : undefined}><Icon aria-hidden="true" /><div>{children}</div></div>
}

export function KwToggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="kw-toggle" onClick={() => onChange(!checked)}>
    <span className={`kw-switch ${checked ? 'on' : ''}`} aria-hidden="true"><span /></span>
  </button>
}

export function KwOptionCard({ selected, onSelect, disabled, title, description }: {
  selected: boolean; onSelect: () => void; disabled?: boolean; title: ReactNode; description?: ReactNode
}) {
  return <button type="button" role="radio" aria-checked={selected} disabled={disabled} className={`kw-option ${selected ? 'selected' : ''}`} onClick={onSelect}>
    <span className="kw-radio" aria-hidden="true" />
    <span className="kw-option-copy"><strong>{title}</strong>{description && <small>{description}</small>}</span>
  </button>
}

export function KwLoading({ text = 'Đang tải…' }: { text?: string }) {
  return <div className="kw-state" role="status"><i className="kw-spinner" aria-hidden="true" />{text}</div>
}

export function KwError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="kw-state error" role="alert">
    <CircleAlert aria-hidden="true" /><span>{message}</span>
    {onRetry && <button type="button" className="btn btn-secondary" onClick={onRetry}>Thử lại</button>}
  </div>
}

export function KwHeader({ title, description, onBack, backLabel, children }: {
  title: ReactNode; description?: ReactNode; onBack?: () => void; backLabel?: string; children?: ReactNode
}) {
  return <header className="kw-header">
    {onBack && <button type="button" className="kw-back" onClick={onBack}><ArrowLeft aria-hidden="true" />{backLabel}</button>}
    <div className="kw-header-row">
      <div className="kw-header-copy">
        <h1>{title}</h1>
        {description && <div className="kw-header-desc">{description}</div>}
      </div>
      {children && <div className="kw-row">{children}</div>}
    </div>
  </header>
}

/** Thanh lưu dính dưới cùng: câu chữ như Chat Web. */
export function KwSaveBar({ dirty, saving, blockedReason, dirtyNote, error, onDiscard, onSave }: {
  dirty: boolean; saving: boolean; blockedReason?: string | null; dirtyNote?: ReactNode; error?: string | null; onDiscard: () => void; onSave: () => void
}) {
  const discard = async (): Promise<void> => {
    const confirmed = await kwConfirm({
      title: 'Bỏ thay đổi chưa lưu?',
      body: 'Biểu mẫu sẽ trở về bản đã lưu gần nhất. Việc này không hoàn tác được.',
      confirmText: 'Bỏ thay đổi', cancelText: 'Tiếp tục sửa', danger: true
    })
    if (confirmed) onDiscard()
  }
  return <footer className={`kw-savebar ${dirty ? 'dirty' : ''}`}>
    {error && <KwNotice tone="red">{error}</KwNotice>}
    <div className="kw-row">
      <p className="kw-savebar-status" role="status">
        {saving ? 'Đang lưu…' : dirty
          ? <><strong>Có thay đổi chưa lưu.</strong> {blockedReason ? <span className="kw-savebar-blocked">{blockedReason}</span> : dirtyNote ?? 'Chưa có gì được áp dụng cho tới khi bạn lưu.'}</>
          : 'Chưa có thay đổi.'}
      </p>
      <button type="button" className="btn btn-secondary" disabled={!dirty || saving} onClick={() => void discard()}>Bỏ thay đổi</button>
      <button type="button" className="btn btn-primary" disabled={!dirty || saving || Boolean(blockedReason)} onClick={onSave}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
    </div>
  </footer>
}

export function KwDialog({ title, description, onClose, footer, size = 'md', children }: {
  title: ReactNode; description?: ReactNode; onClose: () => void; footer?: ReactNode; size?: 'md' | 'lg'; children: ReactNode
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    boxRef.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      // Hộp xác nhận của app đang mở phía trên thì phím Esc là của hộp đó.
      if (event.key === 'Escape' && !useUiStore.getState().confirm.isOpen && !useUiStore.getState().alert.isOpen) closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [])
  return createPortal(<div className="kw-dialog-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={boxRef} className={`kw-dialog kw-dialog-${size}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1}>
      <div className="kw-dialog-head">
        <div className="kw-grow"><h2>{title}</h2>{description && <p className="kw-small">{description}</p>}</div>
        <button type="button" className="btn-icon" aria-label="Đóng" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="kw-dialog-body">{children}</div>
      {footer && <div className="kw-dialog-foot">{footer}</div>}
    </div>
  </div>, document.body)
}

/** Hộp xác nhận chung của app. Đóng bằng dấu X thì không trả lời (như huỷ). */
export function kwConfirm(options: { title: string; body: string; confirmText: string; cancelText?: string; danger?: boolean }): Promise<boolean> {
  return new Promise(resolve => {
    useUiStore.getState().showConfirm(options.body, () => resolve(true), {
      title: options.title,
      confirmText: options.confirmText,
      cancelText: options.cancelText ?? 'Huỷ',
      variant: options.danger ? 'danger' : 'primary',
      onCancel: () => resolve(false)
    })
  })
}

export const kwConfirmLeave = (where: string): Promise<boolean> => kwConfirm({
  title: 'Rời đi khi chưa lưu?', body: `Thay đổi chưa lưu ở ${where} sẽ bị bỏ.`, confirmText: 'Bỏ thay đổi và rời đi', cancelText: 'Ở lại', danger: true
})

interface KwToastState { id: number; text: string; tone: 'ok' | 'error' | null }
const useKwToastStore = create<KwToastState>(() => ({ id: 0, text: '', tone: null }))

export const kwToast = (text: string): void => useKwToastStore.setState(state => ({ id: state.id + 1, text, tone: 'ok' }))
export const kwToastError = (text: string): void => useKwToastStore.setState(state => ({ id: state.id + 1, text, tone: 'error' }))

/** Thông báo ngắn ở góc trang, tự ẩn. */
export function KwToastHost() {
  const { id, text, tone } = useKwToastStore()
  useEffect(() => {
    if (!tone) return
    const timer = window.setTimeout(() => useKwToastStore.setState({ tone: null }), tone === 'error' ? 8000 : 4000)
    return () => window.clearTimeout(timer)
  }, [id, tone])
  if (!tone) return null
  return <div className={`kw-toast ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    {tone === 'error' ? <CircleAlert aria-hidden="true" /> : <Check aria-hidden="true" />}<span>{text}</span>
    <button type="button" className="btn-icon" aria-label="Đóng thông báo" onClick={() => useKwToastStore.setState({ tone: null })}><X size={14} aria-hidden="true" /></button>
  </div>
}

/** Chèn chuỗi vào vị trí con trỏ; trả nội dung mới và vị trí con trỏ sau chèn. */
export function insertAtCursor(element: HTMLTextAreaElement | null, current: string, token: string): { value: string; caret: number } {
  const start = element?.selectionStart ?? current.length
  const end = element?.selectionEnd ?? current.length
  const before = current.slice(0, start)
  const after = current.slice(end)
  const spacer = before && !/\s$/.test(before) ? ' ' : ''
  return { value: `${before}${spacer}${token}${after}`, caret: before.length + spacer.length + token.length }
}
