import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { CheckCircle2, FileText, Image as ImageIcon, Loader2, Paperclip, Send, Sparkles, Undo2, Upload, X } from 'lucide-react'
import { LISTING_REVIEW_LABELS, type ListingReviewItem } from '../../../../shared/listingPost'
import type { ListingChatEntry } from './listingFormModel'
import { newListingId } from './listingFormModel'
import { LISTING_IMAGE_TYPES, isListingAttachmentSupported, type ListingAiAttachment } from './useListingAi'

interface Props {
  chat: ListingChatEntry[]
  items: ListingReviewItem[]
  busy: boolean
  stage: string
  disabled?: boolean
  keepLabel: string
  /** Mọi trang đã đủ thông tin, không còn mục cần xem: tên các trang (hiện thẻ "Đủ thông tin"). */
  doneSites?: string[] | null
  onSend: (text: string, attachments: ListingAiAttachment[]) => void
  onAnswer: (item: ListingReviewItem, option: string) => void
  onKeep: (item: ListingReviewItem) => void
  onDismiss: (item: ListingReviewItem) => void
  onUndo: (turn: number) => void
}

const ACCEPT = [...LISTING_IMAGE_TYPES, '.xlsx', '.xls', '.csv', '.txt'].join(',')

export function ListingAiPanel({ chat, items, busy, stage, disabled, keepLabel, doneSites, onSend, onAnswer, onKeep, onDismiss, onUndo }: Props) {
  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<ListingAiAttachment[]>([])
  const [rejected, setRejected] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [chat.length, busy])

  const addFiles = (files: File[]) => {
    const names = new Set(attachments.map(item => item.name))
    const next: ListingAiAttachment[] = []
    const bad: string[] = []
    let pasted = attachments.filter(item => item.name.startsWith('anh-dan-')).length
    for (const file of files) {
      if (!isListingAttachmentSupported(file)) { bad.push(file.name || 'tệp'); continue }
      const image = LISTING_IMAGE_TYPES.includes(file.type)
      let name = file.name && file.name !== 'image.png' ? file.name : `anh-dan-${++pasted}.${file.type.split('/')[1] || 'png'}`
      // Tên trùng trong một lượt: thêm số để ảnh AI chọn khớp đúng tệp khi tải lên.
      for (let n = 2; names.has(name); n++) name = name.replace(/(\.[^.]+)?$/, `-${n}$1`)
      names.add(name)
      next.push({ id: newListingId(), kind: image ? 'image' : 'file', name, file })
    }
    setRejected(bad.length ? `Chưa đọc được: ${bad.join(', ')}. aka nhận ảnh (PNG, JPEG, WebP), Excel, CSV, TXT.` : null)
    if (next.length) setAttachments(prev => [...prev, ...next])
  }

  const send = () => {
    if (busy || disabled || (!text.trim() && !attachments.length)) return
    onSend(text.trim(), attachments)
    setText('')
    setAttachments([])
    setRejected(null)
  }

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files || [])
    if (files.length) {
      event.preventDefault()
      addFiles(files)
    }
  }
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    if (!disabled) addFiles(Array.from(event.dataTransfer.files || []))
  }

  // Lượt aka gần nhất chưa hoàn tác (nút "Hoàn tác lượt cuối" ở đầu khung).
  const lastTurn = [...chat].reverse().find(entry => entry.role === 'aka' && entry.turn && !entry.undone)?.turn ?? null
  // Ảnh / tệp bạn đã gửi cho aka (chỉ tên; nội dung không lưu vào nháp).
  const sent = chat.filter(entry => entry.role === 'user' && !entry.undone).flatMap(entry => entry.attachments || [])

  return (
    <div
      className={`listing-ai${dragging ? ' is-dragging' : ''}`}
      onDragOver={event => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); if (!disabled) setDragging(true) }}
      onDragLeave={event => { if (event.currentTarget === event.target) setDragging(false) }}
      onDrop={onDrop}
    >
      <div className="listing-ai-head">
        <Sparkles size={16} />
        <div className="listing-ai-head-text">
          <div className="listing-ai-title">aka nhập liệu</div>
          <div className="listing-muted">Gửi chữ, ảnh hoặc tệp; aka điền vào form. Bạn vẫn sửa được mọi ô.</div>
        </div>
        {lastTurn && !disabled ? (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onUndo(lastTurn)}><Undo2 size={13} /> Hoàn tác lượt cuối</button>
        ) : null}
      </div>

      {sent.length ? (
        <div className="listing-ai-sent">
          <div className="listing-ai-sent-title">Dữ liệu bạn đã gửi</div>
          {sent.map((name, index) => (
            <div key={`${name}-${index}`} className="listing-ai-sent-item">
              {/\.(png|jpe?g|webp|gif)$/i.test(name) ? <ImageIcon size={13} /> : <FileText size={13} />}
              <span>{name}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="listing-ai-log" ref={logRef}>
        {!chat.length ? (
          <div className="listing-ai-empty">
            <Upload size={22} />
            <p>Dán nội dung hoặc link tin, kéo thả ảnh nhà, ảnh chụp tin nhắn / sổ, hoặc tệp Excel vào đây.</p>
            {!disabled ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileInput.current?.click()}><Paperclip size={14} /> Chọn ảnh hoặc tệp</button>
            ) : null}
            <p className="listing-muted">Ảnh, tệp và trang của link gửi cho aka sẽ được AI đọc.</p>
          </div>
        ) : chat.map(entry => (
          <div key={entry.id} className={`listing-ai-msg is-${entry.role}${entry.error ? ' is-error' : ''}${entry.undone ? ' is-undone' : ''}`}>
            {entry.text ? <div className="listing-ai-msg-text">{entry.text}</div> : null}
            {entry.attachments?.length ? (
              <div className="listing-ai-msg-files">{entry.attachments.map(name => <span key={name} className="listing-chip">{name}</span>)}</div>
            ) : null}
            {entry.role === 'aka' && entry.turn && !entry.undone && !disabled ? (
              <button type="button" className="listing-link" onClick={() => onUndo(entry.turn!)}><Undo2 size={12} /> Hoàn tác lượt này</button>
            ) : null}
            {entry.undone ? <div className="listing-muted">Đã hoàn tác.</div> : null}
          </div>
        ))}
        {busy ? <div className="listing-ai-msg is-aka is-busy"><Loader2 size={14} className="spin" /> {stage || 'aka đang làm…'}</div> : null}
      </div>

      {items.length ? (
        <div className="listing-ai-items">
          <div className="listing-ai-items-title">Còn {items.length} mục cần bạn xem</div>
          {items.map(item => (
            <div key={item.id} className={`listing-ai-item${item.blocking ? ' is-blocking' : ''}`}>
              <div className="listing-ai-item-head">
                <span className={`listing-chip ${item.blocking ? 'is-warning' : ''}`}>{LISTING_REVIEW_LABELS[item.kind]}</span>
                {!item.blocking && !disabled ? (
                  <button type="button" className="btn-icon" title="Bỏ qua" onClick={() => onDismiss(item)}><X size={13} /></button>
                ) : null}
              </div>
              <div className="listing-ai-item-question">{item.question}</div>
              {!disabled ? (
                <div className="listing-ai-item-options">
                  {item.options.map(option => (
                    <button key={option} type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onAnswer(item, option)}>{option}</button>
                  ))}
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onKeep(item)}>{keepLabel}</button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : doneSites?.length && !busy ? (
        <div className="listing-ai-done">
          <div className="listing-ai-done-title"><CheckCircle2 size={15} /> Đủ thông tin để lưu</div>
          {doneSites.map(name => <div key={name} className="listing-ai-done-site"><CheckCircle2 size={12} /> {name}</div>)}
        </div>
      ) : null}

      {!disabled ? (
        <div className="listing-ai-composer">
          {attachments.length ? (
            <div className="listing-ai-attachments">
              {attachments.map(item => (
                <span key={item.id} className="listing-chip">
                  {item.kind === 'image' ? <ImageIcon size={12} /> : <FileText size={12} />}
                  {item.name}
                  <button type="button" className="btn-icon" title="Bỏ" onClick={() => setAttachments(prev => prev.filter(other => other.id !== item.id))}><X size={11} /></button>
                </span>
              ))}
            </div>
          ) : null}
          {rejected ? <div className="listing-field-error">{rejected}</div> : null}
          <div className="listing-ai-composer-box">
            <textarea
              className="listing-input listing-ai-input"
              rows={3}
              value={text}
              placeholder="Nhắn cho aka, dán nội dung hoặc link tin, ví dụ: đổi giá thành 8,9 tỷ"
              onChange={event => setText(event.target.value)}
              onPaste={onPaste}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  send()
                }
              }}
            />
            <div className="listing-ai-composer-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileInput.current?.click()}><Paperclip size={14} /> Ảnh / tệp</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || (!text.trim() && !attachments.length)} onClick={send}>
                <Send size={14} /> Gửi
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <input ref={fileInput} type="file" hidden multiple accept={ACCEPT}
        onChange={event => { addFiles(Array.from(event.target.files || [])); event.target.value = '' }} />
    </div>
  )
}
