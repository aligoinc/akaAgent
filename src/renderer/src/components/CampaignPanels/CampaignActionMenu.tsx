import { forwardRef, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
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
}

/** Menu thao tác của một chiến dịch: nút "Hành động" (giao diện cũ), nút "…" và bấm chuột phải (giao diện mới) dùng chung. */
const CampaignActionMenu = forwardRef<HTMLDivElement, CampaignActionMenuProps>(function CampaignActionMenu({ groups, style }, ref) {
  const shown = groups
    .map(group => ({ ...group, items: group.items.filter((item): item is CampaignMenuItem => !!item) }))
    .filter(group => group.items.length > 0)
  return createPortal(
    <div ref={ref} className="campaign-action-menu" style={style} role="menu" onClick={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()}>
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
