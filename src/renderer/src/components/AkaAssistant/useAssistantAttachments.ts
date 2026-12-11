import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError, aiAssistantAttachmentType, aiAssistantErrorMessage, newAiAssistantRequestId,
  type AiAssistantAttachmentDraft, type AiAssistantAttachmentKind, type AiAssistantAttachmentSource, type AiAssistantOutgoingAttachment
} from './contract'
import { controlApi } from './assistantApi'
import { AssistantFileProblem, isAssistantImageFile, prepareAssistantFile, uploadAssistantFile, type PreparedAssistantFile } from './assistantAttachmentFiles'

/**
 * Một ảnh hoặc tệp trong khay của ô soạn tin.
 *  preparing  đang thu nhỏ ảnh / kiểm loại và cỡ của tệp
 *  uploading  đang tải thẳng lên kho (có tiến độ)
 *  finishing  đã lên kho, máy chủ đang kiểm tệp (vé, cỡ, chữ ký)
 *  ready      gửi được. Không có gì được đọc trước, kể cả ảnh: trợ lý mở bản gốc khi làm việc
 *  error      chưa tải được; thử lại hoặc bỏ
 */
export interface AssistantTrayItem {
  key: string
  name: string
  kind: AiAssistantAttachmentKind
  sizeBytes: number
  /** Ảnh xem trước tại chỗ (chỉ với ảnh). */
  previewUrl: string | null
  phase: 'preparing' | 'uploading' | 'finishing' | 'ready' | 'error'
  progress: number
  id: number | null
  error: string | null
}

const codeOf = (error: unknown) => error instanceof ApiError ? error.code ?? (error.status === 0 ? 'network_error' : null) : null
function messageOf(error: unknown): string {
  if (error instanceof AssistantFileProblem) return error.message
  const code = codeOf(error)
  if (code) return aiAssistantErrorMessage(code)
  return 'Chưa tải được tệp lên. Kiểm tra mạng rồi thử lại nhé.'
}
const isSendable = (item: AssistantTrayItem) => item.id !== null && item.phase === 'ready'

/**
 * Khay ảnh và tệp của ô soạn tin Trợ lý aka. Mỗi tệp đi riêng: chuẩn bị trên máy → xin vé → tải thẳng lên kho → báo đã tải xong
 * (máy chủ kiểm tệp rồi lưu; không ai đọc nội dung ở bước này). Khách gõ tin trong lúc tệp đang tải; bấm Gửi được khi mọi tệp đã
 * lên kho và được kiểm xong.
 * `maxPerMessage` = 0 thì không nhận tệp (máy chủ chưa hỗ trợ hoặc đang tắt).
 */
export function useAssistantAttachments(maxPerMessage: number) {
  const [items, setItems] = useState<AssistantTrayItem[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const aborts = useRef(new Map<string, AbortController>())
  const prepared = useRef(new Map<string, PreparedAssistantFile>())
  const sources = useRef(new Map<string, { file: File; source: AiAssistantAttachmentSource }>())
  // Ảnh xem trước của tệp đã gửi: bong bóng tin đang gửi còn dùng, chỉ thu hồi khi rời trang.
  const handedOff = useRef<string[]>([])

  const commit = (next: AssistantTrayItem[]) => { itemsRef.current = next; setItems(next) }
  const patch = useCallback((key: string, change: Partial<AssistantTrayItem>) => {
    if (!itemsRef.current.some(item => item.key === key)) return
    commit(itemsRef.current.map(item => item.key === key ? { ...item, ...change } : item))
  }, [])
  const applyDraft = useCallback((key: string, draft: AiAssistantAttachmentDraft) => {
    // Máy chủ còn báo "chờ tải lên" nghĩa là bước báo tải xong chưa thành: coi là lỗi để khách bấm thử lại.
    if (draft.status === 'chờ tải lên') patch(key, { id: draft.id, phase: 'error', error: 'Chưa tải được tệp lên. Bạn thử lại nhé.' })
    else patch(key, { id: draft.id, phase: 'ready', error: null })
  }, [patch])

  const run = useCallback(async (key: string) => {
    const origin = sources.current.get(key)
    if (!origin) return
    aborts.current.get(key)?.abort()
    const controller = new AbortController()
    aborts.current.set(key, controller)
    const live = () => !controller.signal.aborted
    try {
      let file = prepared.current.get(key)
      if (!file) {
        patch(key, { phase: 'preparing', error: null, progress: 0 })
        file = await prepareAssistantFile(origin.file)
        if (!live()) return
        prepared.current.set(key, file)
        patch(key, { name: file.name, sizeBytes: file.blob.size })
      }
      patch(key, { phase: 'uploading', error: null, progress: 0 })
      const registered = await controlApi.aiAssistant.registerAttachments({ files: [{
        clientKey: key, name: file.name, sizeBytes: file.blob.size, source: origin.source,
        ...(file.width && file.height ? { width: file.width, height: file.height } : {})
      }] }, controller.signal)
      if (!live()) return
      const ticket = registered.items[0]
      if (!ticket) throw new ApiError('Chưa tải được tệp lên.', 502, 'ai_assistant_attachment_upload_failed')
      patch(key, { id: ticket.attachment.id })
      // Không có vé: tệp này đã tải xong từ lần gọi trước (gửi lại cùng khóa), dùng luôn.
      if (!ticket.upload) { patch(key, { id: ticket.attachment.id, phase: 'ready', error: null }); return }
      await uploadAssistantFile(ticket.upload, file.blob, fraction => { if (live()) patch(key, { progress: fraction }) }, controller.signal)
      if (!live()) return
      patch(key, { phase: 'finishing', progress: 1 })
      const draft = await controlApi.aiAssistant.completeAttachment(ticket.attachment.id, { receipt: ticket.upload.receipt }, controller.signal)
      if (live()) applyDraft(key, draft)
    } catch (error) {
      if (!live()) return
      patch(key, { phase: 'error', error: messageOf(error) })
    } finally {
      if (aborts.current.get(key) === controller) aborts.current.delete(key)
    }
  }, [applyDraft, patch])

  const add = useCallback((files: readonly File[], source: AiAssistantAttachmentSource = 'picker') => {
    if (maxPerMessage <= 0 || !files.length) return
    const room = Math.max(0, maxPerMessage - itemsRef.current.length)
    const notes: string[] = []
    if (files.length > room) notes.push(`Mỗi tin gửi kèm tối đa ${maxPerMessage} ảnh và tệp.`)
    const created: AssistantTrayItem[] = []
    for (const file of files.slice(0, room)) {
      const image = isAssistantImageFile(file)
      const type = aiAssistantAttachmentType(file.name)
      if (!image && !type) { notes.push(`“${file.name}”: ${aiAssistantErrorMessage('ai_assistant_attachment_type')}`); continue }
      const key = newAiAssistantRequestId()
      sources.current.set(key, { file, source })
      created.push({
        key, name: file.name || 'Ảnh', kind: image ? 'image' : type!.kind, sizeBytes: file.size, previewUrl: image ? URL.createObjectURL(file) : null,
        phase: 'preparing', progress: 0, id: null, error: null
      })
    }
    setNotice(notes.length ? notes.join(' ') : null)
    if (!created.length) return
    commit([...itemsRef.current, ...created])
    for (const item of created) void run(item.key)
  }, [maxPerMessage, run])

  const forget = (key: string) => {
    aborts.current.get(key)?.abort()
    aborts.current.delete(key)
    prepared.current.delete(key)
    sources.current.delete(key)
  }

  const remove = useCallback((key: string) => {
    const target = itemsRef.current.find(item => item.key === key)
    if (!target) return
    forget(key)
    if (target.previewUrl) URL.revokeObjectURL(target.previewUrl)
    // Tệp đã có dòng trên máy chủ: báo bỏ để máy chủ xóa khỏi kho. Lỗi thì thôi, máy chủ tự dọn tệp chưa gửi sau 24 giờ.
    if (target.id !== null) void controlApi.aiAssistant.removeAttachment(target.id).catch(() => undefined)
    commit(itemsRef.current.filter(item => item.key !== key))
    setNotice(null)
  }, [])

  /** Tải lại một tệp lỗi (từ bước đang dở). */
  const retry = useCallback((key: string) => {
    if (itemsRef.current.some(item => item.key === key && item.phase === 'error')) void run(key)
  }, [run])

  /**
   * Lấy các tệp để gửi kèm tin và dọn khay. Trả null khi còn tệp chưa lên kho hoặc đang lỗi (khách phải chờ, thử lại hoặc bỏ tệp đó).
   */
  const take = useCallback((): AiAssistantOutgoingAttachment[] | null => {
    const current = itemsRef.current
    if (!current.every(isSendable)) return null
    for (const item of current) {
      forget(item.key)
      if (item.previewUrl) handedOff.current.push(item.previewUrl)
    }
    commit([])
    setNotice(null)
    return current.map(item => ({ id: item.id!, kind: item.kind, name: item.name, sizeBytes: item.sizeBytes, previewUrl: item.previewUrl }))
  }, [])

  // Rời trang: dừng lượt tải còn dở, thu hồi ảnh xem trước, báo bỏ các tệp chưa gửi.
  useEffect(() => () => {
    for (const controller of aborts.current.values()) controller.abort()
    for (const item of itemsRef.current) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      if (item.id !== null) void controlApi.aiAssistant.removeAttachment(item.id).catch(() => undefined)
    }
    for (const url of handedOff.current) URL.revokeObjectURL(url)
  }, [])

  const busy = items.some(item => item.phase === 'preparing' || item.phase === 'uploading' || item.phase === 'finishing')
  const failed = items.some(item => item.phase === 'error')
  return { items, notice, add, remove, retry, take, busy, failed, canSend: items.length > 0 && items.every(isSendable), clearNotice: () => setNotice(null) }
}

export type AssistantAttachments = ReturnType<typeof useAssistantAttachments>
