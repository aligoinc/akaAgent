/**
 * Chiến dịch Comment seeding và Nhắn tin TikTok trên engine v2, Desktop. Lõi chạy chế độ
 * workflow (giữ lease, nhận từng data, nhật ký, chỉ thị của DB); mỗi data chạy trong phiên do bộ lập lịch mở (trang chạy
 * ngầm của tài khoản TikTok + block "[engine] tiktok_*" đọc từ DB).
 *
 * Bật theo tổ chức (tiktok.campaigns, đọc lúc đăng nhập); claim kiểm lại mỗi lượt (V758: tổ chức không bật thì not_enabled). Không có bộ cũ:
 * chiến dịch TikTok không chạy được bằng engine v2 thì bộ lập lịch bỏ qua (không có workflow cho executeCampaign).
 */
import type { AutoAccount, Campaign } from '../../../shared/types'
import { TIKTOK_COMMENT_ACTION_CODE, TIKTOK_LIKE_ACTION_CODE, isTiktokPlatform } from '../../../shared/tiktok'
import {
  isTiktokCampaignAction, isTiktokMessageAction, TIKTOK_MESSAGE_ACTION_CODE, TIKTOK_MESSAGE_ACTION_NAME
} from '../../../shared/tiktokMessage'
import { isTiktokSearchAction, normalizeTiktokSearchSettings, tiktokSearchClaimActions, tiktokSearchCommentActive, tiktokSearchMessageActive,
  TIKTOK_SEARCH_RESULT_NAME } from '../../../shared/tiktokSearch'
import type { TargetRow, V2Support, WorkflowTargetApi } from '../../../../packages/campaign-engine/src/index'
import type { WebUnitSession } from '../web/desktopWebRunner'
import { TIKTOK_COMMENT_ACTION_NAME, TIKTOK_LIKE_ACTION_NAME } from './tiktokSeedingTarget'
import { tiktokMessageLabel } from './tiktokMessageTarget'

/** Nghỉ tối thiểu giữa hai comment / hai data của TikTok (giây), kể cả khi chiến dịch đặt thấp hơn. */
export const TIKTOK_MIN_SLEEP_SECONDS = 30

export interface DesktopTiktokHost {
  /** Tổ chức của phiên nằm trong tiktok.campaigns (chốt lúc đăng nhập). */
  enabled(): boolean
  /** Nghỉ giữa hai comment / hai data (giây): cài đặt của nhóm tài khoản / chiến dịch, không dưới TIKTOK_MIN_SLEEP_SECONDS. */
  sleepSeconds(account: AutoAccount, campaign: Campaign): number
  openUnit(account: AutoAccount, campaign: Campaign, signal: AbortSignal): Promise<WebUnitSession>
}

export const isTiktokAccount = (account: AutoAccount): boolean => isTiktokPlatform(account.flatformType)

/** Chiến dịch TikTok có chạy được ở bản cài này không (không có bộ cũ để rơi về). */
export function tiktokEngineSupport(host: DesktopTiktokHost | undefined, disabled: ReadonlySet<number>, account: AutoAccount,
  campaign: Campaign): V2Support {
  if (!host?.enabled()) return { ok: false, reason: 'tiktok_off' }
  if (disabled.has(campaign.id)) return { ok: false, reason: 'not_enabled' }
  if (!isTiktokAccount(account) || !isTiktokCampaignAction(campaign.actionId)) return { ok: false, reason: 'not_tiktok' }
  if (campaign.accountId !== account.id) return { ok: false, reason: 'account_mismatch' }
  return { ok: true }
}

/** Nhãn data trong tiến trình: tên (từ khoá / @username) → uid. */
export function tiktokTargetLabel(target: TargetRow): string {
  for (const value of [target.name, target.uid]) {
    const text = String(value ?? '').trim()
    if (text) return text
  }
  return 'N/A'
}

export function clampTiktokSleepSeconds(value: unknown): number {
  const n = Math.floor(Number(value))
  return Math.max(TIKTOK_MIN_SLEEP_SECONDS, Number.isFinite(n) && n > 0 ? n : 0)
}

/**
 * Nhắn tin chỉ claim thao tác tiktok_message. Với Comment seeding, "Comment TikTok" bắt buộc; bật "Thả tim video khi comment" thì thêm
 * "Thả tim TikTok" không bắt buộc: hết lượt / bị khoá thì DB vẫn giao data, bộ chạy chỉ không thả tim.
 */
export function tiktokClaimActions(campaign: Pick<Campaign, 'actionId' | 'extraSettings'>): Array<{ code: string; required?: boolean }> {
  if (isTiktokMessageAction(campaign.actionId)) return [{ code: TIKTOK_MESSAGE_ACTION_CODE }]
  if (isTiktokSearchAction(campaign.actionId)) {
    return tiktokSearchClaimActions(normalizeTiktokSearchSettings(campaign.extraSettings?.tiktokSearch), campaign.extraSettings?.enablePostLike === true).actions
  }
  const actions: Array<{ code: string; required?: boolean }> = [{ code: TIKTOK_COMMENT_ACTION_CODE }]
  if (campaign.extraSettings?.enablePostLike === true) actions.push({ code: TIKTOK_LIKE_ACTION_CODE, required: false })
  return actions
}

/**
 * "TikTok - Tìm kiếm & tương tác": bật cả comment lẫn nhắn tin thì cần ít nhất một bên còn lượt (anh chốt 17/12/2026: một bên hết lượt thì chạy
 * bên còn lượt). Không bật comment / nhắn tin (chỉ đẩy Nhóm data) thì kết quả không gắn thao tác, ghi tên TIKTOK_SEARCH_RESULT_NAME.
 */
function tiktokSearchUnitExtras(campaign: Pick<Campaign, 'actionId' | 'extraSettings'>): { requireAny?: string[] } {
  if (!isTiktokSearchAction(campaign.actionId)) return {}
  const settings = normalizeTiktokSearchSettings(campaign.extraSettings?.tiktokSearch)
  const claim = tiktokSearchClaimActions(settings, campaign.extraSettings?.enablePostLike === true)
  return claim.requireAny ? { requireAny: claim.requireAny } : {}
}

function tiktokSearchResultName(campaign: Pick<Campaign, 'actionId' | 'extraSettings'>): string | undefined {
  if (!isTiktokSearchAction(campaign.actionId)) return undefined
  const settings = normalizeTiktokSearchSettings(campaign.extraSettings?.tiktokSearch)
  return tiktokSearchCommentActive(settings) || tiktokSearchMessageActive(settings) ? undefined : TIKTOK_SEARCH_RESULT_NAME
}

/** Cấu hình runUnit cho chiến dịch TikTok (phần riêng; phần chung do DesktopEngineRunner gắn). */
export function tiktokUnitConfig(session: WebUnitSession, sleepSeconds: number, campaign: Pick<Campaign, 'actionId' | 'extraSettings'>) {
  return {
    targetLabel: isTiktokMessageAction(campaign.actionId) ? tiktokMessageLabel : tiktokTargetLabel,
    actionName: (code: string) => code === TIKTOK_COMMENT_ACTION_CODE ? TIKTOK_COMMENT_ACTION_NAME
      : code === TIKTOK_MESSAGE_ACTION_CODE ? TIKTOK_MESSAGE_ACTION_NAME
      : code === TIKTOK_LIKE_ACTION_CODE ? TIKTOK_LIKE_ACTION_NAME : code,
    actions: tiktokClaimActions(campaign),
    ...tiktokSearchUnitExtras(campaign),
    buildSteps: () => [],
    validateCampaign: () => session.issues,
    workflow: {
      ...(isTiktokMessageAction(campaign.actionId) ? { finalMilestone: true } : {}),
      ...(tiktokSearchResultName(campaign) ? { resultName: tiktokSearchResultName(campaign) } : {}),
      runTarget: (api: WorkflowTargetApi) => session.runTarget(api)
    },
    pacing: { fullSeconds: clampTiktokSleepSeconds(sleepSeconds) }
  }
}
