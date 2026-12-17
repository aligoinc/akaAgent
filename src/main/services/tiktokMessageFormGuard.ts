import type { CampaignUpdate } from '../../shared/types'
import { isTiktokMessageAction, TIKTOK_MESSAGE_MAX_IMAGES } from '../../shared/tiktokMessage'
import {
  isTiktokSearchAction, normalizeTiktokSearchSettings, tiktokSearchCommentActive, tiktokSearchMessageActive, tiktokSearchSaveIssue
} from '../../shared/tiktokSearch'
import { runtimeMediaSourceMatchesSelectionMode } from '../../shared/mediaTypes'

type MessageFields = Pick<CampaignUpdate, 'actionId' | 'content' | 'images' | 'extraSettings'>

/** Kiểm đúng nội dung sau khi gộp thay đổi. Sửa riêng lịch hoặc hạn mức không làm mất khả năng lưu. */
export function assertTiktokMessageContent(updates: MessageFields, before?: MessageFields): void {
  const actionId = updates.actionId ?? before?.actionId
  const search = isTiktokSearchAction(actionId)
  if (!isTiktokMessageAction(actionId) && !search) return
  if (before && updates.content === undefined && updates.images === undefined && updates.actionId === undefined
    && updates.extraSettings === undefined) return
  const content = updates.content === undefined ? before?.content : updates.content
  const images = updates.images === undefined ? before?.images : updates.images
  const extra = updates.extraSettings === undefined ? before?.extraSettings : updates.extraSettings
  if (search) {
    // TikTok - Tìm kiếm & tương tác: phần riêng chiến dịch, nội dung comment khi bật Kiêm comment, tin nhắn khi bật Kiêm nhắn tin.
    const settings = normalizeTiktokSearchSettings(extra?.tiktokSearch)
    const issue = tiktokSearchSaveIssue(settings)
    if (issue) throw new Error(issue)
    if (tiktokSearchCommentActive(settings) && !/[^|\s]/.test(String(extra?.commentContent ?? ''))) {
      throw new Error('Nhập nội dung comment.')
    }
    if (!tiktokSearchMessageActive(settings)) return
  }
  if (images != null && !Array.isArray(images)) throw new Error('Danh sách ảnh không hợp lệ.')
  // Chế độ ngẫu nhiên chỉ giới hạn số ảnh mỗi lần gửi. Mọi ảnh trong kho đều có thể được chọn.
  const candidates = extra?.imageOption === 'none' ? [] : images ?? []
  const sendCount = extra?.imageOption === 'random'
    ? Math.min(candidates.length, extra.randomImageCount || 3)
    : candidates.length
  if (sendCount > TIKTOK_MESSAGE_MAX_IMAGES) {
    throw new Error(`TikTok cho gửi tối đa ${TIKTOK_MESSAGE_MAX_IMAGES} ảnh mỗi lần.`)
  }
  if (!candidates.length && (typeof content !== 'string' || !/[^|\s]/.test(content))) {
    throw new Error('Nhập nội dung tin nhắn hoặc chọn ảnh.')
  }
  for (const image of candidates) {
    if (!image || typeof image !== 'object' || !/^https?:\/\//i.test(String(image.cloudUrl ?? '').trim())) {
      throw new Error('Hãy tải ảnh lên kho lưu trữ trước khi lưu chiến dịch.')
    }
    if (!runtimeMediaSourceMatchesSelectionMode('image', image)) throw new Error('Tin nhắn TikTok chỉ hỗ trợ đính kèm ảnh.')
  }
}
