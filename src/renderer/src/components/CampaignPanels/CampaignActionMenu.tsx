import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface CampaignMenuItem {
  key: string
  label: string
  icon: ReactNode
  onSelect: (event: ReactMouseEvent<HTMLButtonElement>) => void
  disabled?: boolean
  title?: string
  danger?: boolean
}

export interface CampaignMenuGroup {
  key: string
  /** Dòng chữ nhỏ đầu nhóm (vd "Tài khoản Zalo Hoa"). */
  heading?: string
  items: Array<CampaignMenuItem | null | false | undefined>
}

interface CampaignActionMenuProps {
  groups: CampaignMenuGroup[]
  style: CSSProperties
  /** Đóng menu (phím Tab); Esc và bấm ra ngoài do nơi mở menu tự xử lý. */
  onClose?: () => void
  /** Mở bằng bàn phím (Enter / Space trên nút): chọn sẵn mục đầu. Mở bằng chuột thì chưa chọn mục nào, mũi tên vẫn dùng được. */
  openedByKeyboard?: boolean
}

/** Bấm nút bằng bàn phím (Enter / Space) sinh sự kiện click có `detail` 0; bấm chuột thì từ 1. */
export const isKeyboardClick = (event: { detail: number }): boolean => event.detail === 0

const enabledItems = (menu: HTMLElement | null): HTMLButtonElement[] =>
  menu ? [...menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')] : []

/**
 * Menu thao tác của một chiến dịch: nút "Hành động" (giao diện cũ), nút "…" và bấm chuột phải (giao diện mới) dùng chung;
 * cả menu mũi tên của nút Tạo chiến dịch. Dùng được bằng bàn phím như menu của hệ điều hành: mở là chọn sẵn mục đầu,
 * mũi tên lên / xuống, Home / End chuyển mục, Tab đóng; đóng thì trả con trỏ về nút đã mở menu.
 */
const CampaignActionMenu = forwardRef<HTMLDivElement, CampaignActionMenuProps>(function CampaignActionMenu({ groups, style, onClose, openedByKeyboard = false }, ref) {
  const menuRef = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => menuRef.current as HTMLDivElement)
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    const first = openedByKeyboard ? enabledItems(menuRef.current)[0] : undefined
    ;(first || menuRef.current)?.focus({ preventScroll: true })
    return () => {
      // Menu đóng mà con trỏ còn trong menu (hoặc rơi về trang): trả về nút đã mở. Mục vừa chọn mở hộp thoại thì hộp thoại
      // lấy con trỏ sau đó; bấm ra chỗ khác thì trình duyệt tự chuyển con trỏ tới chỗ được bấm.
      const active = document.activeElement
      const lost = !active || active === document.body || !active.isConnected || !!menuRef.current?.contains(active)
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      event.preventDefault()
      onClose?.()
      return
    }
    const moves: Record<string, (index: number, count: number) => number> = {
      ArrowDown: (index, count) => (index + 1) % count,
      ArrowUp: (index, count) => (index - 1 + count) % count,
      Home: () => 0,
      End: (_, count) => count - 1
    }
    const move = moves[event.key]
    if (!move) return
    const items = enabledItems(menuRef.current)
    if (!items.length) return
    event.preventDefault()
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = current < 0 ? (event.key === 'ArrowUp' || event.key === 'End' ? items.length - 1 : 0) : move(current, items.length)
    items[next].focus()
  }
  const shown = groups
    .map(group => ({ ...group, items: group.items.filter((item): item is CampaignMenuItem => !!item) }))
    .filter(group => group.items.length > 0)
  return createPortal(
    <div ref={menuRef} className="campaign-action-menu" style={style} role="menu" tabIndex={-1} onClick={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()} onKeyDown={handleKeyDown}>
      {shown.map((group, index) => (
        <div key={group.key} role="group" aria-label={group.heading}>
          {index > 0 && <div className="campaign-action-menu-separator" />}
          {group.heading && <div className="campaign-action-menu-heading" title={group.heading}>{group.heading}</div>}
          {group.items.map(item => (
            <button key={item.key} type="button" role="menuitem" className={`campaign-action-menu-item${item.danger ? ' danger' : ''}`}
              data-menu-key={item.key} disabled={item.disabled} title={item.title} onClick={item.onSelect}>
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>,
    document.body
  )
})

export default CampaignActionMenu
