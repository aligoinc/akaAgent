/** Nút "Đăng tin BĐS" trên trang Chiến dịch: chọn nhập tin (form đăng tin) hoặc Copy từ nguồn (lấy tin mỗi ngày từ trang của khách). */
import { useEffect, useRef, useState } from 'react'
import { Building2, ChevronDown, ClipboardCopy, PenLine } from 'lucide-react'

export function ListingEntryMenu({ onManual, onSource }: { onManual: () => void; onSource: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open])
  return (
    <div className="listing-entry-menu" ref={ref}>
      <button className="btn btn-secondary btn-sm" onClick={() => setOpen(value => !value)} title="Đăng tin BĐS" aria-haspopup="menu" aria-expanded={open}>
        <Building2 size={14} /><span>Đăng tin BĐS</span><ChevronDown size={12} />
      </button>
      {open ? (
        <div className="listing-entry-menu-list" role="menu">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onManual() }}>
            <PenLine size={14} /><span><strong>Nhập tin</strong><small>Nhập một tin, aka điền giúp và đăng lên nhiều trang.</small></span>
          </button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onSource() }}>
            <ClipboardCopy size={14} /><span><strong>Copy từ nguồn</strong><small>Dán link trang tin của bạn, mỗi ngày aka lấy tin mới đăng.</small></span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
