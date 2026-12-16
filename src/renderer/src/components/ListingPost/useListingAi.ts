/**
 * AI nhập liệu của form Đăng tin BĐS: một lượt = chuẩn bị nguồn trên máy (đọc tệp thành chữ, thu nhỏ ảnh), gọi `ai_turn` (AI đọc + AI điều phối ở
 * main), gộp kết quả vào form theo từng ô (src/shared/listingPost.ts applyListingAiTurnResult), thêm ảnh AI xếp là ảnh để đăng vào thư viện media.
 */
import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import {
  LISTING_AI_MAX_IMAGES_PER_TURN, LISTING_AI_MAX_SOURCE_CHARS, LISTING_FIELDS, LISTING_LINK_MAX_PER_TURN, applyListingAiTurnResult,
  extractListingLinks, listingAnswerValue, listingLinkRefusal, listingLinkSite, listingLinkSourceName, listingLinkSourceText, listingMessageWithoutLinks,
  setListingFieldByAnswer,
  undoListingAiTurn,
  type ListingAiImage, type ListingAiSource, type ListingAiTurnResult, type ListingLinkImage, type ListingLinkReadResult, type ListingPhoto,
  type ListingReviewItem, type ListingSite
} from '../../../../shared/listingPost'
import { callListingPost, ListingPostCallError } from './listingPostApi'
import { newListingId, type ListingChatEntry, type ListingFormState } from './listingFormModel'

export interface ListingAiAttachment {
  id: string
  kind: 'image' | 'file'
  name: string
  file: File
}

export const LISTING_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const TEXT_FILE = /\.(csv|txt)$/i
const SHEET_FILE = /\.(xlsx|xls)$/i
const AI_IMAGE_MAX_SIDE = 1600
const KEEP_AS_IS = 'Giữ như hiện tại'

export function isListingAttachmentSupported(file: File): boolean {
  return LISTING_IMAGE_TYPES.includes(file.type) || TEXT_FILE.test(file.name) || SHEET_FILE.test(file.name)
}

/** Ảnh gửi AI: thu nhỏ cạnh dài về 1.600 px, JPEG (ảnh gốc giữ nguyên để đăng). */
async function imageForAi(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, AI_IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.88)
}

function fileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function fileText(file: File): Promise<string> {
  if (TEXT_FILE.test(file.name)) return await file.text()
  const { read, utils } = await import('xlsx')
  const workbook = read(await file.arrayBuffer(), { type: 'array' })
  return workbook.SheetNames.map(name => {
    const csv = utils.sheet_to_csv(workbook.Sheets[name], { blankrows: false })
    return csv.trim() ? `Trang tính ${name}:\n${csv}` : ''
  }).filter(Boolean).join('\n\n')
}

/** Ảnh tải từ link (data URL) thành tệp như ảnh khách đính kèm: đi chung đường đọc AI + tải lên thư viện. */
function linkImageFile(image: ListingLinkImage): File {
  const [head, data] = image.dataUrl.split(',', 2)
  const mime = (head.match(/^data:([^;]+);base64$/) || [])[1] || 'image/jpeg'
  const binary = atob(data || '')
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new File([bytes], image.name, { type: mime })
}

function fieldLabels(keys: string[]): string {
  return keys.map(key => LISTING_FIELDS[key as keyof typeof LISTING_FIELDS]?.label ?? key).join(', ')
}

function turnSummary(result: ListingAiTurnResult, changed: string[], items: ListingReviewItem[], photoCount: number): string {
  const lines: string[] = []
  lines.push(changed.length ? `Đã điền ${changed.length} ô: ${fieldLabels(changed)}.` : 'Không có thông tin mới để điền.')
  const images = result.read?.images ?? []
  const info = images.filter(image => image.kind === 'info').length
  const unusable = images.filter(image => image.kind === 'unusable').length
  if (photoCount) lines.push(`Đã thêm ${photoCount} ảnh vào phần Ảnh.`)
  if (info) lines.push(`${info} ảnh chỉ dùng để lấy thông tin, không đăng.`)
  if (unusable) lines.push(`${unusable} ảnh không nên đăng.`)
  if (result.read?.notListing) lines.push('Dữ liệu gửi lên không giống tin bất động sản.')
  const blocking = items.filter(item => item.blocking).length
  if (blocking) lines.push(`Còn ${blocking} mục cần bạn xác nhận.`)
  else if (items.length) lines.push(`Có ${items.length} mục để bạn xem.`)
  else if (result.coordinator.status === 'ready') lines.push('Tin đã đủ thông tin cho các trang đã chọn.')
  return lines.join(' ')
}

interface Options {
  formRef: MutableRefObject<ListingFormState>
  setForm: Dispatch<SetStateAction<ListingFormState>>
  /** Trang gửi cho AI (yêu cầu của trang). */
  getSites: () => ListingSite[]
  getIssues: () => Array<{ site: ListingSite; field: string; message: string }>
  /** Tài khoản đã chọn theo trang: link của trang đó mở bằng hồ sơ của tài khoản (đã qua Cloudflare). */
  getAccounts?: () => Partial<Record<ListingSite, number>>
}

export interface ListingAiTurnInput {
  text: string
  attachments: ListingAiAttachment[]
  /** Hiện dòng của khách trong khung chat. */
  showUser: boolean
  /** Trước khi gọi, chuyển tiêu đề / mô tả về "aka viết" để aka viết lại. */
  unlock?: Array<'title' | 'description'>
  /** Nguồn chữ của lượt trước gửi lại (khách vừa chọn căn / dòng trong dữ liệu đã gửi). */
  extraSources?: ListingAiSource[]
}

export interface ListingAiTurnOutcome {
  status: 'ok' | 'failed' | 'cancelled'
  /** Mục chặn lưu còn mở sau lượt. */
  blocking: number
}

export function useListingAi({ formRef, setForm, getSites, getIssues, getAccounts }: Options) {
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState('')
  const sequence = useRef(0)
  // Chữ + nội dung tệp của lượt khách gửi gần nhất: khách chọn căn / dòng ở mục của aka thì đọc lại theo lựa chọn (ảnh không gửi lại).
  const lastSources = useRef<ListingAiSource[]>([])

  const pushChat = useCallback((entry: Omit<ListingChatEntry, 'id'>) => {
    setForm(prev => ({ ...prev, chat: [...prev.chat, { id: newListingId(), ...entry }].slice(-60) }))
  }, [setForm])

  const runTurn = useCallback(async (input: ListingAiTurnInput): Promise<ListingAiTurnOutcome> => {
    const id = ++sequence.current
    const images = input.attachments.filter(item => item.kind === 'image')
    const links = input.extraSources ? [] : extractListingLinks(input.text)
    const files = input.attachments.filter(item => item.kind === 'file')
    if (input.showUser) pushChat({ role: 'user', text: input.text, attachments: input.attachments.map(item => item.name) })
    if (images.length > LISTING_AI_MAX_IMAGES_PER_TURN) {
      pushChat({ role: 'aka', text: `Mỗi lần gửi tối đa ${LISTING_AI_MAX_IMAGES_PER_TURN} ảnh. Bạn gửi bớt rồi gửi tiếp phần còn lại.`, error: true })
      return { status: 'failed', blocking: 0 }
    }
    if (input.unlock?.length) {
      setForm(prev => {
        const fields = { ...prev.draft.fields }
        for (const key of input.unlock!) {
          const state = fields[key]
          if (state) fields[key] = { value: state.value, source: { kind: 'ai', ref: 'aka viết', turn: prev.turnCounter } }
        }
        return { ...prev, draft: { ...prev.draft, fields } }
      })
    }
    setBusy(true)
    try {
      setStage(input.attachments.length ? 'aka đang đọc dữ liệu…' : 'aka đang kiểm tin…')
      const sources: ListingAiSource[] = []
      let budget = LISTING_AI_MAX_SOURCE_CHARS
      // Link trong tin nhắn: app mở trang, lấy chữ + ảnh của tin rồi gửi AI như dữ liệu khách gửi.
      // Link không mở (Facebook / Zalo, máy nội bộ...) báo ngay, không tính vào số link mỗi lượt.
      const readable = links.filter(url => {
        const refusal = listingLinkRefusal(url)
        if (refusal) pushChat({ role: 'aka', text: refusal, error: true })
        return !refusal
      })
      if (readable.length > LISTING_LINK_MAX_PER_TURN) pushChat({ role: 'aka', text: `Mỗi lần aka mở tối đa ${LISTING_LINK_MAX_PER_TURN} link, các link sau bạn gửi lượt sau.`, error: true })
      let linkImages = 0
      const linksRead: Array<{ url: string; name: string }> = []
      for (const url of readable.slice(0, LISTING_LINK_MAX_PER_TURN)) {
        setStage('aka đang mở link…')
        try {
          const site = listingLinkSite(url)
          const read = await callListingPost<ListingLinkReadResult>('read_link', { url, accountId: site ? getAccounts?.()[site] ?? null : null })
          if (id !== sequence.current) return { status: 'cancelled', blocking: 0 }
          const text = listingLinkSourceText(read).slice(0, Math.max(0, budget))
          budget -= text.length
          if (text) sources.push({ name: listingLinkSourceName(read), text })
          linksRead.push({ url, name: listingLinkSourceName(read) })
          const room = Math.max(0, LISTING_AI_MAX_IMAGES_PER_TURN - images.length)
          // Tên ảnh không trùng giữa các link (tải lên thư viện ghép ảnh theo tên).
          for (const image of read.images.slice(0, room)) {
            const name = `Ảnh link ${++linkImages}.${(image.name.match(/\.(\w+)$/) || [])[1] || 'jpg'}`
            images.push({ id: newListingId(), kind: 'image', name, file: linkImageFile({ ...image, name }) })
          }
          const left = read.skippedImages + Math.max(0, read.images.length - room)
          if (left) pushChat({ role: 'aka', text: `${listingLinkSourceName(read)}: có ${left} ảnh aka chưa lấy được (lỗi tải, không phải ảnh JPEG / PNG / WebP, hoặc quá ${LISTING_AI_MAX_IMAGES_PER_TURN} ảnh mỗi lần gửi).` })
        } catch (error) {
          if (id !== sequence.current || (error instanceof ListingPostCallError && error.code === 'cancelled')) return { status: 'cancelled', blocking: 0 }
          pushChat({ role: 'aka', text: error instanceof Error && error.message ? error.message : `Không đọc được link ${url.slice(0, 80)}.`, error: true })
        }
      }
      // Tin nhắn chỉ có link mà không đọc được link nào: không gọi AI (không có gì để đọc), câu lỗi đã báo ở trên.
      const rest = links.reduce((text, url) => text.split(url).join(' '), input.text).trim()
      if (links.length && !rest && !sources.length && !images.length && !files.length) return { status: 'failed', blocking: 0 }
      if (links.length) setStage('aka đang đọc dữ liệu…')
      const message = listingMessageWithoutLinks(input.text.trim(), linksRead)
      for (const file of files) {
        try {
          const text = (await fileText(file.file)).trim().slice(0, Math.max(0, budget))
          budget -= text.length
          if (text) sources.push({ name: file.name, text })
        } catch {
          pushChat({ role: 'aka', text: `Không đọc được tệp ${file.name}.`, error: true })
        }
      }
      const aiImages: ListingAiImage[] = []
      for (const image of images) {
        try {
          aiImages.push({ name: image.name, dataUrl: await imageForAi(image.file) })
        } catch {
          pushChat({ role: 'aka', text: `Không đọc được ảnh ${image.name}.`, error: true })
        }
      }
      // Chờ các setForm vừa gọi (câu trả lời, mở khoá tiêu đề) được vẽ xong để formRef là bản mới nhất.
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
      const form = formRef.current
      if (!input.extraSources && (message || sources.length)) {
        lastSources.current = [...(message ? [{ name: 'Tin nhắn trước', text: message }] : []), ...sources]
      }
      const result = await callListingPost<ListingAiTurnResult>('ai_turn', {
        draft: form.draft,
        sites: getSites(),
        photoCount: form.draft.photos.length,
        answered: form.answered.slice(-20),
        message,
        sources: [...(input.extraSources || []), ...sources],
        images: aiImages,
        issues: getIssues().slice(0, 40)
      })
      if (id !== sequence.current) return { status: 'cancelled', blocking: 0 }

      const current = formRef.current
      const turn = current.turnCounter + 1
      const applied = applyListingAiTurnResult(current.draft, result, turn, current.dismissed)
      const keptConflicts = current.items.filter(item => item.kind === 'user_conflict' && !applied.items.some(other => other.id === item.id))
      const items = [...keptConflicts, ...applied.items]
      setForm(prev => {
        // Gộp lại trên trạng thái mới nhất (khách có thể vừa gõ một ô trong lúc chờ): ô khách nhập không bị đè.
        const merged = applyListingAiTurnResult(prev.draft, result, turn, prev.dismissed)
        const conflicts = prev.items.filter(item => item.kind === 'user_conflict' && !merged.items.some(other => other.id === item.id))
        return {
          ...prev,
          draft: merged.draft,
          items: [...conflicts, ...merged.items],
          turns: [...prev.turns, merged.undo].slice(-20),
          turnCounter: turn,
          reviewPending: false,
          aiUsed: true
        }
      })

      // Ảnh AI xếp là ảnh để đăng: tải bản gốc lên thư viện media rồi thêm vào phần Ảnh.
      let addedPhotos = 0
      const photoInputs = applied.photoIndexes.map(index => images[index - 1]).filter((item): item is ListingAiAttachment => !!item)
      if (photoInputs.length) {
        setStage('Đang tải ảnh lên thư viện…')
        try {
          const upload = await window.electronAPI.uploadMediaClipboardImages(await Promise.all(photoInputs.map(async item => ({
            name: item.name, dataUrl: await fileDataUrl(item.file), mimeType: item.file.type, sizeBytes: item.file.size
          }))))
          const photos: ListingPhoto[] = upload.files.map(file => {
            const index = photoInputs.findIndex(item => item.name === file.originalName)
            return {
              id: newListingId(), name: file.originalName, cloudUrl: file.cloudUrl, localPath: file.localPath ?? null,
              mimeType: file.mimeType ?? null, sizeBytes: file.sizeBytes ?? null,
              source: { kind: 'ai', ref: `Ảnh ${index >= 0 ? applied.photoIndexes[index] : ''}`.trim(), turn }
            }
          })
          addedPhotos = photos.length
          if (photos.length) setForm(prev => ({ ...prev, draft: { ...prev.draft, photos: [...prev.draft.photos, ...photos].slice(0, 30) } }))
          if (upload.failures.length) pushChat({ role: 'aka', text: `Không tải được ${upload.failures.length} ảnh lên thư viện.`, error: true })
        } catch {
          pushChat({ role: 'aka', text: 'Không tải được ảnh lên thư viện. Bạn thêm ảnh ở phần Ảnh.', error: true })
        }
      }
      pushChat({ role: 'aka', text: turnSummary(result, applied.changed, items, addedPhotos), turn })
      return { status: 'ok', blocking: items.filter(item => item.blocking).length }
    } catch (error) {
      if (id !== sequence.current || (error instanceof ListingPostCallError && error.code === 'cancelled')) return { status: 'cancelled', blocking: 0 }
      pushChat({ role: 'aka', text: error instanceof Error && error.message ? error.message : 'aka chưa kiểm được lần này.', error: true })
      return { status: 'failed', blocking: 0 }
    } finally {
      if (id === sequence.current) {
        setBusy(false)
        setStage('')
      }
    }
  }, [formRef, getAccounts, getIssues, getSites, pushChat, setForm])

  /**
   * Khách trả lời một mục bằng nút: áp giá trị (nếu là giá trị ô), đóng mục, rồi aka kiểm lại (không đọc lại dữ liệu).
   * "Giữ như hiện tại" không ghi gì vào ô (ô chữ như Đường / Dự án đọc được mọi câu nên không được đưa câu đó vào).
   */
  const answerItem = useCallback((item: ListingReviewItem, option: string, applyValue = true) => {
    setForm(prev => {
      let draft = prev.draft
      if (applyValue && item.field && listingAnswerValue(item.field, option)) draft = setListingFieldByAnswer(draft, item.field, option).draft
      return {
        ...prev,
        draft,
        items: prev.items.filter(other => other.id !== item.id),
        dismissed: Array.from(new Set([...prev.dismissed, item.id])).slice(-200),
        answered: [...prev.answered, { question: item.question, answer: option }].slice(-40),
        chat: [...prev.chat, { id: newListingId(), role: 'user' as const, text: `${item.question} → ${option}` }].slice(-60)
      }
    })
    // Mục không gắn ô mà khách bấm một lựa chọn (chọn căn / dòng trong dữ liệu đã gửi): đọc lại dữ liệu lượt trước theo lựa chọn.
    const reread = applyValue && !item.field && item.options.includes(option) && lastSources.current.length > 0
    void runTurn(reread ? { text: option, attachments: [], showUser: false, extraSources: lastSources.current } : { text: '', attachments: [], showUser: false })
  }, [runTurn, setForm])

  const keepItem = useCallback((item: ListingReviewItem) => answerItem(item, KEEP_AS_IS, false), [answerItem])

  /** Mục không chặn lưu: khách bỏ qua, không gọi aka. */
  const dismissItem = useCallback((item: ListingReviewItem) => {
    setForm(prev => ({
      ...prev,
      items: prev.items.filter(other => other.id !== item.id),
      dismissed: Array.from(new Set([...prev.dismissed, item.id])).slice(-200)
    }))
  }, [setForm])

  /** Hoàn tác một lượt: trả lại các ô (và ảnh) lượt đó thêm mà khách chưa sửa. */
  const undoTurn = useCallback((turn: number) => {
    setForm(prev => {
      const undo = prev.turns.find(item => item.turn === turn)
      if (!undo) return prev
      const draft = undoListingAiTurn(prev.draft, undo)
      return {
        ...prev,
        draft: { ...draft, photos: draft.photos.filter(photo => !(photo.source.kind === 'ai' && photo.source.turn === turn)) },
        turns: prev.turns.filter(item => item.turn !== turn),
        chat: prev.chat.map(entry => entry.turn === turn ? { ...entry, undone: true } : entry)
      }
    })
  }, [setForm])

  return { busy, stage, runTurn, answerItem, keepItem, dismissItem, undoTurn, keepLabel: KEEP_AS_IS }
}
