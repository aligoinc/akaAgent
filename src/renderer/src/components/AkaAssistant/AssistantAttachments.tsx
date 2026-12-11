import { useState } from 'react'
import { AlertCircle, FileSpreadsheet, FileText, Film, Loader2, Music, RotateCcw, X } from 'lucide-react'
import { aiAssistantFileSizeLabel, type AiAssistantAttachmentKind } from './contract'
import type { AssistantAttachments, AssistantTrayItem } from './useAssistantAttachments'

function KindIcon({ kind }: { kind: AiAssistantAttachmentKind }) {
  const Icon = kind === 'spreadsheet' ? FileSpreadsheet : kind === 'video' ? Film : kind === 'audio' ? Music : FileText
  return <Icon size={20} aria-hidden="true" />
}
const kindLabel = (kind: AiAssistantAttachmentKind) =>
  kind === 'image' ? 'Ảnh' : kind === 'spreadsheet' ? 'Bảng tính' : kind === 'video' ? 'Video' : kind === 'audio' ? 'Âm thanh' : 'Văn bản'

/** Dòng trạng thái của một tệp trong khay: khách luôn biết tệp đang ở bước nào. */
function trayStatus(item: AssistantTrayItem): string {
  switch (item.phase) {
    case 'preparing': return item.kind === 'image' ? 'Đang chuẩn bị ảnh…' : 'Đang chuẩn bị tệp…'
    case 'uploading': return 'Đang tải lên…'
    case 'finishing': return 'Đang hoàn tất…'
    case 'error': return item.error ?? 'Chưa tải được tệp lên.'
    // Không ai đọc ảnh hay tệp lúc tải lên: trợ lý mở bản gốc khi làm việc.
    default: return item.kind === 'image' ? 'Đã sẵn sàng. Trợ lý sẽ xem ảnh khi làm việc.' : 'Đã sẵn sàng. Trợ lý sẽ mở tệp khi làm việc.'
  }
}

/** Khay ảnh và tệp nằm ngay trên ô nhập: mỗi tệp một thẻ có ảnh thu nhỏ, tên, trạng thái và nút bỏ. */
export function AssistantAttachmentTray({ attachments }: { attachments: AssistantAttachments }) {
  if (!attachments.items.length && !attachments.notice) return null
  return <div className="assistant-tray" aria-label="Ảnh và tệp gửi kèm">
    {!!attachments.items.length && <ul className="assistant-tray-list">
      {attachments.items.map(item => {
        const working = item.phase === 'preparing' || item.phase === 'uploading' || item.phase === 'finishing'
        return <li key={item.key} className={`assistant-tray-item is-${item.phase}`}>
          <span className="assistant-tray-thumb" aria-hidden="true">
            {item.previewUrl ? <img src={item.previewUrl} alt="" /> : <KindIcon kind={item.kind} />}
            {working && <span className="assistant-tray-busy"><Loader2 size={16} className="assistant-spin" /></span>}
          </span>
          <span className="assistant-tray-body">
            <span className="assistant-tray-name" title={item.name}>{item.name}</span>
            <span className="assistant-tray-status" role={item.phase === 'error' ? 'alert' : 'status'}>
              {item.phase === 'error' && <AlertCircle size={12} aria-hidden="true" />}{trayStatus(item)}
            </span>
            {item.phase === 'uploading' && <span className="assistant-tray-bar is-indeterminate" aria-hidden="true"><span /></span>}
          </span>
          {item.phase === 'error' && <button type="button" className="assistant-tray-action" onClick={() => attachments.retry(item.key)} aria-label={`Tải lại ${item.name}`}>
            <RotateCcw size={14} aria-hidden="true" /><span>Thử lại</span>
          </button>}
          <button type="button" className="assistant-tray-remove" onClick={() => attachments.remove(item.key)} aria-label={`Bỏ ${item.name}`}><X size={14} aria-hidden="true" /></button>
        </li>
      })}
    </ul>}
    {attachments.notice && <p className="assistant-inline-error" role="alert">{attachments.notice}</p>}
  </div>
}

/** Một tệp đã gửi kèm tin, như bong bóng tin cần để vẽ (tệp đã ghi trên máy chủ, hoặc tệp của tin đang gửi). */
export interface AssistantAttachmentView {
  id: number
  kind: AiAssistantAttachmentKind
  name: string
  sizeBytes: number
  /** Link của tệp trong kho; `null` khi tin còn đang gửi. */
  url: string | null
  /** Ảnh hiện trong bong bóng: link trong kho, hoặc ảnh xem trước tại chỗ của tin đang gửi. */
  imageSrc: string | null
}

function Thumb({ file }: { file: AssistantAttachmentView }) {
  const [broken, setBroken] = useState(false)
  if (broken || !file.imageSrc) {
    return <span className="assistant-file-chip"><FileText size={18} aria-hidden="true" /><span className="assistant-file-name">{file.name}</span></span>
  }
  const image = <img src={file.imageSrc} alt={file.name} loading="lazy" decoding="async" onError={() => setBroken(true)} />
  return file.url
    ? <a className="assistant-file-thumb" href={file.url} target="_blank" rel="noopener noreferrer" aria-label={`Mở ảnh ${file.name}`}>{image}</a>
    : <span className="assistant-file-thumb">{image}</span>
}

function FileChip({ file }: { file: AssistantAttachmentView }) {
  const body = <>
    <KindIcon kind={file.kind} />
    <span className="assistant-file-text">
      <span className="assistant-file-name" title={file.name}>{file.name}</span>
      <span className="assistant-file-meta">{kindLabel(file.kind)}{file.sizeBytes > 0 ? ` · ${aiAssistantFileSizeLabel(file.sizeBytes)}` : ''}</span>
    </span>
  </>
  return file.url
    ? <a className="assistant-file-chip" href={file.url} target="_blank" rel="noopener noreferrer" aria-label={`Mở tệp ${file.name}`}>{body}</a>
    : <span className="assistant-file-chip">{body}</span>
}

/**
 * Ảnh và tệp của một tin đã gửi, nằm ngay trên chữ của tin: ảnh là ô thu nhỏ, tệp khác là thẻ tên, loại, cỡ. Không có dòng "trợ lý
 * đã đọc": không ai đọc ảnh hay tệp lúc gửi, trợ lý mở bản gốc khi làm việc.
 */
export function AssistantMessageAttachments({ files, failed = false }: { files: readonly AssistantAttachmentView[]; failed?: boolean }) {
  if (!files.length) return null
  const images = files.filter(file => file.kind === 'image')
  const others = files.filter(file => file.kind !== 'image')
  return <div className={`assistant-files${failed ? ' is-failed' : ''}`}>
    {!!images.length && <div className={`assistant-file-thumbs${images.length === 1 ? ' is-single' : ''}`}>{images.map(file => <Thumb key={file.id} file={file} />)}</div>}
    {!!others.length && <div className="assistant-file-chips">{others.map(file => <FileChip key={file.id} file={file} />)}</div>}
  </div>
}
