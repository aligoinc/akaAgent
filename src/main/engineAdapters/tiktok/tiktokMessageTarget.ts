/**
 * Một người nhận, một mốc cho cả chữ và ảnh. Mọi thao tác trên trang do block trong DB thực hiện.
 * Không có đường gửi lại sau beginMilestone: kể cả khi mất phản hồi ghi sổ, báo đúng mốc đang mở.
 */
import type { RawOutcome, TargetRow, WorkflowMilestone, WorkflowStop, WorkflowTargetApi, WorkflowTargetEnd } from '../../../../packages/campaign-engine/src/index'
import { parseTiktokPostUrl } from '../../../shared/tiktok'
import {
  normalizeTiktokMessageTarget, TIKTOK_MESSAGE_ACTION_CODE, TIKTOK_MESSAGE_ACTION_NAME, TIKTOK_MESSAGE_MAX_IMAGES
} from '../../../shared/tiktokMessage'
import { campaignMediaErrorCode, isCampaignMediaResolveError } from '../../services/campaignMediaSource'
import type { WebBlockRun } from '../web/webScanTarget'
import { TIKTOK_ERRORS } from './tiktokSeedingTarget'

export const TIKTOK_MESSAGE_BLOCKS = {
  resolve: '[engine] tiktok_dm_resolve',
  open: '[engine] tiktok_dm_open',
  type: '[engine] tiktok_dm_type',
  submit: '[engine] tiktok_dm_submit',
  images: '[engine] tiktok_dm_images'
} as const
export const TIKTOK_MESSAGE_BLOCK_NAMES = Object.values(TIKTOK_MESSAGE_BLOCKS)

export const TIKTOK_MESSAGE_ERRORS = {
  notAllowed: 'err_tiktok_message_not_allowed',
  suspended: 'err_tiktok_message_recipient_suspended',
  blocked: 'err_tiktok_message_blocked',
  unknown: 'err_tiktok_message_unknown',
  boxNotFound: 'err_tiktok_message_box_not_found',
  rateLimited: 'err_tiktok_message_rate_limited',
  partial: 'err_tiktok_message_partial',
  partialRateLimited: 'err_tiktok_message_partial_rate_limited',
  self: 'err_tiktok_message_self',
  duplicate: 'err_tiktok_message_duplicate'
} as const

export interface TiktokMessageTargetDeps {
  api: WorkflowTargetApi
  runBlock(name: string, input: Record<string, unknown>): Promise<WebBlockRun>
  /** Ô "Không nhắn lại người đã nhắn trong chiến dịch" đang tắt: người đã có trong sổ vẫn được nhắn lại (data trùng khách tự thêm). */
  allowRepeat?: boolean
  wasMessaged(uid: string): Promise<boolean>
  markMessaged(uid: string, username: string): Promise<{ existed: boolean }>
  /** Xoay vòng theo lease, spin, thay tên và giải ảnh về tệp trên máy trước khi gõ. */
  prepareMessage(recipientName: string): Promise<{ content: string; media: string[] }>
}

const str = (value: unknown): string => typeof value === 'string' ? value.trim() : ''
const handle = (value: unknown): string => str(value).replace(/^@/, '').toLowerCase()
const obj = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
const preview = (text: string): string => {
  const chars = Array.from(text.replace(/\s+/g, ' '))
  return chars.length > 80 ? chars.slice(0, 80).join('') + '…' : chars.join('')
}

const blocks = TIKTOK_MESSAGE_BLOCKS
const errors = TIKTOK_MESSAGE_ERRORS
const isPartial = (code?: string): boolean => code === errors.partial || code === errors.partialRateLimited
const step: WorkflowMilestone = { key: 'message', actionCode: TIKTOK_MESSAGE_ACTION_CODE, actionName: TIKTOK_MESSAGE_ACTION_NAME, quietOk: true }

// Nhãn của lượt trong RAM, không sửa uid/name đã nhập. Tên trong link có thể khác chủ video hiện tại.
const recipients = new WeakMap<TargetRow, string>()
export function tiktokMessageLabel(target: TargetRow): string {
  const recipient = recipients.get(target)
  if (recipient) return recipient
  const parsed = normalizeTiktokMessageTarget(target.uid)
  if (!parsed.ok) return 'Người nhận TikTok'
  return parsed.target.kind === 'account' ? parsed.target.uid : parseTiktokPostUrl(parsed.target.uid)?.username ?? 'Chủ video TikTok'
}

class PageFailure {
  constructor(readonly code: string) {}
}

/** Kết quả gửi tin cho một người (chưa báo DB). marked = đã ghi dấu "sắp gửi" (phải báo đúng mốc đó). */
export interface TiktokMessageDelivery {
  result: RawOutcome | WorkflowStop
  marked: boolean
  skippedNote?: string
  recipientUid: string
  username: string
  nickname: string
  text: string
  images: number
}

/**
 * Gửi tin cho một người nhận (tài khoản hoặc chủ video), dùng chung cho "TikTok - Gửi tin nhắn" và Kiêm nhắn tin của "TikTok - Tìm kiếm &
 * tương tác". Chỉ bấm gửi sau khi api.beginMilestone(step) trả 'ok'. Không báo DB: nơi gọi báo đúng một lần theo step.
 */
export async function deliverTiktokMessage(deps: Omit<TiktokMessageTargetDeps, 'api'>, api: WorkflowTargetApi,
  target: ReturnType<typeof normalizeTiktokMessageTarget>, step: WorkflowMilestone,
  onRecipient?: (label: string) => void): Promise<TiktokMessageDelivery> {
  const stopped = (): boolean => api.signal.aborted || api.shouldStop()
  const stop = (): WorkflowStop => ({ stop: true, reason: api.signal.aborted ? 'cancelled' : 'stopped' })
  let recipientUid = ''
  let username = ''
  let nickname = ''
  let text = ''
  let images = 0
  let marked = false
  let textSent = false
  let skippedNote: string | undefined

  const failure = (errorCode: string, phase: 'before_send' | 'after_send' | 'in_flight' = 'before_send'): RawOutcome => ({
    ok: false, phase, signal: { kind: 'block', errorCode },
    ...(errorCode === errors.unknown ? { evidence: { deliveryState: 'unknown' as const } } : {}),
    ...(isPartial(errorCode) ? { evidence: { partialDelivery: true, mediaKind: 'image', partialStage: 'media_after_content' } } : {})
  })
  // Mất biên nhận sau cú bấm nào cũng là TT18. TT21 cần biết chắc chữ đi và ảnh chưa gửi được.
  const interrupted = (): RawOutcome => failure(errors.unknown, 'in_flight')
  const skip = (reason: 'self' | 'duplicate'): RawOutcome => {
    skippedNote = reason === 'self' ? 'Không gửi cho chính tài khoản đang gửi.' : 'Đã nhắn người này trong chiến dịch.'
    // Một kết quả detail_mode=suppress để DB chốt data và ghi note, kể cả khi trùng ngay lúc ghi sổ.
    return failure(errors[reason])
  }

  const read = async (block: string, input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const result = await deps.runBlock(block, input)
    if (!result.ok) {
      if (result.hang) throw new PageFailure(TIKTOK_ERRORS.pageError)
      if (result.error === 'tiktok_dm_challenge') throw new PageFailure(TIKTOK_ERRORS.challenge)
      if (result.error === 'tiktok_dm_logged_out') throw new PageFailure(TIKTOK_ERRORS.loggedOut)
      if (block === blocks.images) throw new PageFailure(errors.boxNotFound)
      throw new Error(result.error)
    }
    const out = result.output
    if (out.state === 'challenge') throw new PageFailure(TIKTOK_ERRORS.challenge)
    if (out.state === 'logged_out') throw new PageFailure(TIKTOK_ERRORS.loggedOut)
    if (out.state === 'error_page') throw new PageFailure(TIKTOK_ERRORS.pageError)
    return out
  }

  const deliver = async (): Promise<RawOutcome | WorkflowStop> => {
    if (!target.ok) return failure(TIKTOK_ERRORS.targetNotFound)
    const { kind, uid } = target.target
    const resolved = await read(blocks.resolve, kind === 'video' ? { kind, videoUrl: uid } : { kind, username: uid.slice(1) })
    if (stopped()) return stop()
    if (resolved.state === 'not_found' || resolved.state === 'private') return failure(TIKTOK_ERRORS.targetNotFound)
    const person = obj(resolved.recipient)
    const self = obj(resolved.self)
    recipientUid = str(person.uid)
    username = handle(person.username)
    nickname = str(person.nickname)
    if (resolved.state !== 'ok' || !/^[1-9]\d{0,24}$/.test(recipientUid) || !/^[a-z0-9_.]{2,24}$/.test(username)) {
      return failure(TIKTOK_ERRORS.pageError)
    }
    onRecipient?.(`@${username}`)
    if (recipientUid === str(self.uid) || username === handle(self.username)) return skip('self')
    if (!deps.allowRepeat && await deps.wasMessaged(recipientUid)) return skip('duplicate')
    if (stopped()) return stop()

    const chat = await read(blocks.open, { uid: recipientUid })
    if (stopped()) return stop()
    if (chat.state === 'not_allowed') return failure(errors.notAllowed)
    if (chat.state === 'suspended') return failure(errors.suspended)
    if (chat.state !== 'ready') return failure(errors.boxNotFound)
    nickname ||= str(chat.nickname)
    const { content, media } = await deps.prepareMessage(nickname || username)
    if (stopped()) return stop()
    text = content.replace(/\r\n?/g, '\n').trim()
    if ((!text && !media.length) || media.length > TIKTOK_MESSAGE_MAX_IMAGES) return failure('err_campaign_config_invalid')
    const prepareImages = async (): Promise<boolean> => {
      // Không truyền "files" khi chuẩn bị để cả block một pha cũ cũng không thể bấm gửi.
      const prepared = await read(blocks.images, { phase: 'prepare', prepareFiles: media, text })
      return prepared.status === 'ready' && prepared.sent === 0
    }
    if (text) {
      const typed = await read(blocks.type, { text })
      if (stopped()) return stop()
      if (typed.ok !== true || typed.typed !== text) return failure(errors.boxNotFound)
    } else {
      // Tin chỉ ảnh phải kiểm đủ tệp và hộp gửi trước khi ghi sổ.
      const ready = await prepareImages()
      if (stopped()) return stop()
      if (!ready) return failure(errors.boxNotFound)
    }

    const begin = await api.beginMilestone(step)
    if (begin !== 'ok') return 'stop' in begin ? begin : stop()
    marked = true
    const receipt = await deps.markMessaged(recipientUid, username)
    if (receipt.existed === true && !deps.allowRepeat) return skip('duplicate')
    if (typeof receipt.existed !== 'boolean' || stopped()) return interrupted()

    if (text) {
      const submitted = await deps.runBlock(blocks.submit, { text })
      if (!submitted.ok) return interrupted()
      const { status } = submitted.output
      if (status === 'blocked') return failure(errors.blocked, 'after_send')
      if (status === 'rate_limited') return failure(errors.rateLimited, 'after_send')
      if (status !== 'sent') return interrupted()
      textSent = true
    }

    if (media.length) {
      if (stopped()) return textSent ? failure(errors.partial, 'after_send') : interrupted()
      if (textSent) {
        // Như bot V782, chỉ mở hộp ảnh sau biên nhận chữ để hộp không chặn Enter.
        // Dừng hoặc lỗi ở pha này chắc chắn chưa bấm gửi ảnh. Giữ dấu của phần chữ đã gửi.
        const ready = await prepareImages().catch(() => false)
        if (!ready || stopped()) return failure(errors.partial, 'after_send')
      }
      const uploaded = await deps.runBlock(blocks.images, { phase: 'send', files: media })
      if (!uploaded.ok) {
        if (uploaded.hang) return interrupted()
        // Đã gửi chữ thì giữ dấu và chốt người này (TT21), vẫn khoá thao tác như TT20.
        if (uploaded.error === 'tiktok_dm_rate_limited') {
          return failure(textSent ? errors.partialRateLimited : errors.rateLimited, 'after_send')
        }
        if (uploaded.error === 'tiktok_dm_blocked') return failure(textSent ? errors.partial : errors.blocked, 'after_send')
        return interrupted()
      }
      const sent = uploaded.output.sent
      if (typeof sent === 'number' && Number.isInteger(sent) && sent > 0 && sent <= media.length) images = sent
      if (textSent && uploaded.output.status === 'failed' && sent === 0) return failure(errors.partial, 'after_send')
      if (uploaded.output.status !== 'sent' || images !== media.length) return interrupted()
    }
    return { ok: true, customerLog: `Đã nhắn tin cho @${username}${nickname ? ` (${nickname})` : ''}` }
  }

  let result: RawOutcome | WorkflowStop
  try {
    result = await deliver()
  } catch (error) {
    if (marked) result = interrupted()
    else if (stopped()) result = stop()
    else if (error instanceof PageFailure) result = failure(error.code)
    else if (obj(error).reason === 'lease_invalid') result = { stop: true, reason: 'ownership_lost' }
    else if (isCampaignMediaResolveError(error)) result = failure(campaignMediaErrorCode(error))
    else {
      const message = error instanceof Error ? error.message : String(error)
      result = failure(/\bERR_[A-Z_]+\b|net::|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed|timeout|Mở trang quá \d+ giây/i.test(message)
        ? TIKTOK_ERRORS.network : TIKTOK_ERRORS.undefined)
    }
  }
  return { result, marked, skippedNote, recipientUid, username, nickname, text, images }
}

export async function runTiktokMessageTarget(deps: TiktokMessageTargetDeps): Promise<WorkflowTargetEnd> {
  const { api } = deps
  const target = normalizeTiktokMessageTarget(api.target.uid)
  const gate = api.actions[TIKTOK_MESSAGE_ACTION_CODE]
  if (api.signal.aborted || api.shouldStop() || gate?.decision !== 'allow' || gate.remainingDaily === 0 || gate.remainingWindow === 0) {
    return { stop: true, reason: api.signal.aborted ? 'cancelled' : 'stopped' }
  }
  const sent = await deliverTiktokMessage(deps, api, target, step, label => recipients.set(api.target, label))
  const { result, skippedNote, recipientUid, username, nickname, text, images } = sent
  if ('stop' in result) return result
  const delivery = result.ok ? 'sent' : isPartial(result.signal.errorCode) ? 'partial'
    : result.signal.errorCode === errors.unknown ? 'unknown' : undefined
  if (target.ok && !skippedNote) {
    const { kind, uid } = target.target
    result.data = { tiktok: {
      recipientUid, username, nickname, source: kind, ...(kind === 'video' ? { videoUrl: uid } : {}),
      sentText: delivery ? text : '', images, ...(delivery ? { delivery } : {})
    } }
  }
  // Báo đúng một lần, để lõi giữ nhật ký nếu mất mạng hoặc bị dừng khi báo.
  const response = await api.reportMilestone(step, result)
  if ('stop' in response) return response
  if (result.ok) {
    const summary = text ? `"${preview(text)}"` : `${images} ảnh`
    api.progress(`💬 Đã nhắn tin cho @${username}: ${summary}`, 'success')
  }
  return skippedNote ? { done: true, skippedNote } : { done: true }
}
