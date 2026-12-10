import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, ImagePlus, Image as ImageIcon, X } from 'lucide-react'
import MediaLibraryModal from '../Media/MediaLibraryModal'
import type { CampaignMediaSnapshot } from '../../../../shared/types'
import type { ListingPhoto } from '../../../../shared/listingPost'
import { newListingId } from './listingFormModel'

/** Trần ảnh của form (Batdongsan nhận tối đa 24; Nhà Tốt không ghi trần). */
export const LISTING_FORM_MAX_PHOTOS = 30

interface Props {
  photos: ListingPhoto[]
  /** Yêu cầu số ảnh của các trang đã chọn, ví dụ "Batdongsan 3–24 ảnh · Nhà Tốt ít nhất 3 ảnh". */
  requirement: string
  issue?: string | null
  disabled?: boolean
  onChange: (photos: ListingPhoto[]) => void
}

export function ListingPhotos({ photos, requirement, issue, disabled, onChange }: Props) {
  const [libraryOpen, setLibraryOpen] = useState(false)
  // Kéo ảnh để đổi thứ tự (ảnh đầu là ảnh bìa); nút mũi tên vẫn dùng được.
  const dragFrom = useRef<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const moveTo = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= photos.length || to >= photos.length) return
    const next = [...photos]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    onChange(next)
  }
  const move = (index: number, delta: number) => {
    const next = [...photos]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }
  const add = (items: CampaignMediaSnapshot[]) => {
    const known = new Set(photos.map(photo => photo.cloudUrl || photo.localPath))
    const added: ListingPhoto[] = []
    for (const item of items) {
      const key = item.cloudUrl || item.localPath
      if (!key || known.has(key)) continue
      known.add(key)
      added.push({ id: newListingId(), name: item.name, cloudUrl: item.cloudUrl ?? null, localPath: item.localPath ?? null,
        mimeType: item.mimeType ?? null, sizeBytes: item.sizeBytes ?? null, source: { kind: 'user' } })
    }
    onChange([...photos, ...added].slice(0, LISTING_FORM_MAX_PHOTOS))
    setLibraryOpen(false)
  }

  return (
    <div className={`listing-photos${issue ? ' has-error' : ''}`}>
      <div className="listing-photos-head">
        <span className="listing-photos-title">
          Ảnh đăng ({photos.length})<span className="listing-muted"> · ảnh 1 làm ảnh bìa{!disabled && photos.length > 1 ? ' · kéo để đổi thứ tự' : ''}</span>
        </span>
        {requirement ? <span className="listing-muted">{requirement}</span> : null}
      </div>
      <div className="listing-photos-grid">
        {photos.map((photo, index) => (
          <div key={photo.id} className={`listing-photo${dropAt === index ? ' is-drop' : ''}`} title={photo.name}
            draggable={!disabled}
            onDragStart={event => { dragFrom.current = index; event.dataTransfer.effectAllowed = 'move' }}
            onDragOver={event => { if (dragFrom.current === null) return; event.preventDefault(); if (dropAt !== index) setDropAt(index) }}
            onDragLeave={() => { if (dropAt === index) setDropAt(null) }}
            onDrop={event => { event.preventDefault(); if (dragFrom.current !== null) moveTo(dragFrom.current, index); dragFrom.current = null; setDropAt(null) }}
            onDragEnd={() => { dragFrom.current = null; setDropAt(null) }}>
            {photo.cloudUrl ? <img src={photo.cloudUrl} alt="" loading="lazy" /> : <div className="listing-photo-empty"><ImageIcon size={20} /></div>}
            {index === 0 ? <span className="listing-photo-badge">Ảnh bìa</span> : null}
            {photo.source.kind === 'ai' ? <span className="listing-photo-source">aka · {photo.source.ref}</span> : null}
            {!disabled ? (
              <div className="listing-photo-actions">
                <button type="button" className="btn-icon" title="Đưa lên trước" disabled={index === 0} onClick={() => move(index, -1)}><ChevronLeft size={14} /></button>
                <button type="button" className="btn-icon" title="Đưa ra sau" disabled={index === photos.length - 1} onClick={() => move(index, 1)}><ChevronRight size={14} /></button>
                <button type="button" className="btn-icon" title="Bỏ ảnh" onClick={() => onChange(photos.filter(item => item.id !== photo.id))}><X size={14} /></button>
              </div>
            ) : null}
          </div>
        ))}
        {!disabled && photos.length < LISTING_FORM_MAX_PHOTOS ? (
          <button type="button" className="listing-photo listing-photo-add" onClick={() => setLibraryOpen(true)}>
            <ImagePlus size={20} />
            <span>Thêm ảnh</span>
          </button>
        ) : null}
      </div>
      {issue ? <div className="listing-field-error">{issue}</div> : null}
      {libraryOpen && createPortal(
        <MediaLibraryModal pickerMode="image" maxSelect={LISTING_FORM_MAX_PHOTOS - photos.length} onConfirm={add} onClose={() => setLibraryOpen(false)} />,
        document.body)}
    </div>
  )
}
