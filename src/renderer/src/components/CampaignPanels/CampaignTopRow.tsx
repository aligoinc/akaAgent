import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ClipboardCopy, FileText, PenLine, Plus, RefreshCw, Search, Settings2, Sparkles, Zap } from 'lucide-react'
import CampaignActionMenu, { isKeyboardClick } from './CampaignActionMenu'
import { useCommandPaletteStore } from '../../stores/commandPaletteStore'

interface CampaignTopRowProps {
  /** Nút "Tạo chiến dịch" và Ctrl N: mở form đầy đủ (anh yêu cầu 16/12/2026). */
  onCreate: () => void
  /** Tạo nhanh: cách phụ trong menu mũi tên. */
  onCreateQuick: () => void
  onCreateAgent: () => void
  onReload: () => void
  reloading: boolean
  onManageActions?: () => void
  /** Hai cách đăng tin BĐS, nằm trong menu mũi tên của nút Tạo chiến dịch (chỉ tổ chức được mở). */
  listing?: { onManual: () => void; onSource: () => void }
}

export const PALETTE_KEY_LABEL = window.electronAPI?.platform === 'darwin' ? '⌘ K' : 'Ctrl K'
export const CREATE_KEY_LABEL = window.electronAPI?.platform === 'darwin' ? '⌘N' : 'Ctrl N'

/** Hàng đầu trang Chiến dịch (giao diện mới): ô tìm / gõ việc + nút Tạo chiến dịch. */
export default function CampaignTopRow({ onCreate, onCreateQuick, onCreateAgent, onReload, reloading, onManageActions, listing }: CampaignTopRowProps) {
  const showPalette = useCommandPaletteStore(state => state.show)
  const [menu, setMenu] = useState<{ top: number; left: number; keyboard: boolean } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const caretRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menu) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key !== 'Escape' : menuRef.current?.contains(event.target as Node) || caretRef.current?.contains(event.target as Node)) return
      setMenu(null)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  const pick = (run: () => void) => () => { setMenu(null); run() }
  return (
    <div className="campaign-top-row">
      <button type="button" className="campaign-search-button" onClick={() => showPalette()} aria-keyshortcuts="Control+K Meta+K">
        <Search size={15} aria-hidden="true" />
        <span>Tìm chiến dịch, tài khoản, màn hình hoặc gõ việc muốn làm</span>
        <kbd>{PALETTE_KEY_LABEL}</kbd>
      </button>
      {onManageActions && <button type="button" className="btn btn-secondary btn-icon campaign-top-icon" onClick={onManageActions} title="Quản lý Hành động" aria-label="Quản lý Hành động"><Settings2 size={15} /></button>}
      <button type="button" className="btn btn-secondary btn-icon campaign-top-icon" onClick={onReload} disabled={reloading} title="Tải lại danh sách" aria-label="Tải lại danh sách">
        <RefreshCw size={15} className={reloading ? 'spin' : ''} />
      </button>
      <div className="campaign-create-group">
        <button type="button" className="btn btn-primary campaign-create-main" onClick={onCreate} title={`Tạo chiến dịch (${CREATE_KEY_LABEL})`}><Plus size={16} aria-hidden="true" /> Tạo chiến dịch</button>
        <button type="button" ref={caretRef} className="btn btn-primary campaign-create-more" aria-label="Cách tạo khác" title="Cách tạo khác" aria-haspopup="menu" aria-expanded={!!menu}
          onClick={event => {
            if (menu) { setMenu(null); return }
            const rect = event.currentTarget.getBoundingClientRect()
            setMenu({ top: rect.bottom + 6, left: Math.max(8, rect.right - 260), keyboard: isKeyboardClick(event) })
          }}><ChevronDown size={14} aria-hidden="true" /></button>
      </div>
      {menu && <CampaignActionMenu ref={menuRef} onClose={() => setMenu(null)} openedByKeyboard={menu.keyboard} style={{ top: menu.top, left: menu.left, width: 260, maxHeight: `calc(100vh - ${Math.round(menu.top) + 8}px)`, overflowY: 'auto' }} groups={[{ key: 'create', items: [
        { key: 'full', label: 'Mở form đầy đủ', icon: <FileText size={14} />, onSelect: pick(onCreate) },
        { key: 'quick', label: 'Tạo nhanh', icon: <Zap size={14} />, onSelect: pick(onCreateQuick) },
        { key: 'agent', label: 'Thêm bằng Agent', icon: <Sparkles size={14} />, onSelect: pick(onCreateAgent) }
      ] }, ...(listing ? [{ key: 'listing', heading: 'Đăng tin BĐS', items: [
        { key: 'listing-manual', label: 'Nhập tin', title: 'Nhập một tin, aka điền giúp và đăng lên nhiều trang.', icon: <PenLine size={14} />, onSelect: pick(listing.onManual) },
        { key: 'listing-source', label: 'Copy từ nguồn', title: 'Dán link trang tin của bạn, mỗi ngày aka lấy tin mới.', icon: <ClipboardCopy size={14} />, onSelect: pick(listing.onSource) }
      ] }] : [])]} />}
    </div>
  )
}
