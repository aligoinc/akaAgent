/**
 * Form Đăng tin BĐS (V738, đợt 1): lưu = một tin gốc + mỗi tài khoản đã chọn một chiến dịch web_post_<trang> cùng group_id, mỗi
 * chiến dịch một dòng data `listing:<mã tin gốc>`. Bấm Lưu lại sau khi lưu dở (cùng requestId / groupId) chỉ tạo phần còn thiếu.
 * DB đã có bộ chạy đăng tin (web_post.campaigns.autoPost, V740) và trang đã có block: chiến dịch lưu "chờ xử lý", bộ lập lịch đăng theo lịch.
 * Chưa có: lưu ở trạng thái tạm dừng kèm ghi chú (như đợt 1; bộ lập lịch bỏ qua, xem webEngineSupport).
 * Phương án docs/BDS_LISTING_POST_PLAN.md mục 3.7.
 */
import { getSupabaseClient } from '../data/supabaseClient'
import { requireCurrentUser } from '../data/currentUser'
import * as accountRepo from '../data/repositories/accountRepository'
import * as campaignRepo from '../data/repositories/campaignRepository'
import { createListingPost, getListingSiteSpecs } from '../data/repositories/listingPostRepository'
import {
  defaultListingSiteSettings, isListingSite, listingCampaignName, listingInputUid, listingPostActionId, listingSaveBlockers,
  listingValue, resolveListingSiteValues, type ListingCampaignSettings, type ListingSaveRequest, type ListingSaveResult, type ListingSite
} from '../../shared/listingPost'
import { LISTING_POST_RUNNABLE_SITES } from '../../shared/listingPostRun'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const LISTING_SAVED_NOTE = 'Đã lưu tin, chờ bản app có tự đăng tin.'

export class ListingSaveError extends Error {}

function scheduleIso(request: ListingSaveRequest, now: Date): string {
  if (request.schedule?.mode === 'at') {
    const at = Date.parse(String(request.schedule.at || ''))
    if (!Number.isFinite(at)) throw new ListingSaveError('Giờ hẹn đăng tin không hợp lệ.')
    if (at < now.getTime() - 60_000) throw new ListingSaveError('Giờ hẹn đăng tin đã qua.')
    return new Date(at).toISOString()
  }
  return now.toISOString()
}

/** Tiêu đề dùng cho tên chiến dịch: tiêu đề sửa riêng của trang nếu có, không thì tiêu đề tin gốc. */
function siteTitle(request: ListingSaveRequest, site: ListingSite): string {
  const override = request.overrides?.[site]?.title
  return String(override ?? listingValue(request.draft, 'title') ?? '').trim()
}

export async function saveListingPost(request: ListingSaveRequest, now = new Date()): Promise<ListingSaveResult> {
  const user = requireCurrentUser()
  if (user.webPostEnabled !== true) throw new ListingSaveError('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  if (!UUID.test(String(request.requestId)) || !UUID.test(String(request.groupId))) throw new ListingSaveError('Yêu cầu lưu không hợp lệ.')
  if (!request.draft || request.draft.version !== 1 || typeof request.draft.fields !== 'object' || !Array.isArray(request.draft.photos)) {
    throw new ListingSaveError('Dữ liệu tin đăng không hợp lệ.')
  }
  const targets = (Array.isArray(request.targets) ? request.targets : [])
    .map(target => ({ site: target?.site, accountId: Math.floor(Number(target?.accountId)) }))
    .filter((target): target is { site: ListingSite; accountId: number } => isListingSite(target.site) && Number.isSafeInteger(target.accountId) && target.accountId > 0)
  if (targets.length !== (request.targets || []).length) throw new ListingSaveError('Tài khoản đăng tin không hợp lệ.')
  // Bộ kiểm của code là chốt cuối (AI báo "đủ" nhầm thì tin thiếu ô bắt buộc vẫn không lưu được).
  const specs = getListingSiteSpecs()
  const blockers = listingSaveBlockers({ draft: request.draft, targets, specs, overrides: request.overrides || {}, settings: request.settings || {}, openItems: [] })
  if (blockers.reasons.length) throw new ListingSaveError(blockers.reasons[0])
  const schedule = scheduleIso(request, now)

  // Tài khoản phải là tài khoản Website của đúng trang, thuộc nhân viên đang đăng nhập.
  const accounts = new Map<number, Awaited<ReturnType<typeof accountRepo.getAccount>>>()
  for (const target of targets) {
    const account = await accountRepo.getAccount(target.accountId)
    if (!account || account.flatformType !== 'web' || account.webSite !== target.site || account.isDelete) {
      throw new ListingSaveError('Tài khoản đã chọn không còn dùng được để đăng tin. Vui lòng chọn lại.')
    }
    accounts.set(target.accountId, account)
  }

  const title = String(listingValue(request.draft, 'title') ?? '').trim()
  const listing = await createListingPost({ requestId: request.requestId, groupId: request.groupId, draft: request.draft, media: request.draft.photos, title })

  // Chiến dịch đã tạo ở lần lưu trước (cùng nhóm): không tạo lại.
  const { data: existingRows, error } = await getSupabaseClient()
    .from('auto_campaigns')
    .select('id, account_id, action_id')
    .eq('staff_id', user.staffId)
    .eq('organization_id', user.organizationId)
    .eq('is_delete', false)
    .eq('extra_settings->listingPost->>groupId', listing.groupId)
  if (error) throw new ListingSaveError('Không đọc được chiến dịch đã lưu. Vui lòng thử lại.')
  const existing = new Map<string, number>()
  for (const row of existingRows || []) existing.set(`${row.account_id}:${row.action_id}`, Number(row.id))

  const campaigns: ListingSaveResult['campaigns'] = []
  // Lưu hỏng giữa chừng: gỡ các chiến dịch vừa tạo ở lần này (xoá mềm) để lần lưu lại không để lại chiến dịch dở với nội dung cũ.
  const createdNow: number[] = []
  try {
    for (const target of targets) {
      const actionId = listingPostActionId(target.site)
      const spec = specs[target.site]!
      let campaignId = existing.get(`${target.accountId}:${actionId}`)
      const created = campaignId === undefined
      const runnable = user.webPostAutoPost === true && LISTING_POST_RUNNABLE_SITES.includes(target.site)
      if (created) {
        const listingPost: ListingCampaignSettings = {
          site: target.site,
          groupId: listing.groupId,
          listingPostId: listing.id,
          specVersion: spec.version,
          overrides: request.overrides?.[target.site] ?? {},
          settings: request.settings?.[target.site] ?? defaultListingSiteSettings(spec)
        }
        // Tạo ở trạng thái tạm dừng: chiến dịch "chờ xử lý" chưa có dòng data thì bộ lập lịch có thể nhận rồi đóng "hoàn thành" vì hết data.
        // Có tự đăng thì bật chạy sau khi đã thêm dòng data (bên dưới).
        const campaign = await campaignRepo.createCampaign({
          name: listingCampaignName(siteTitle(request, target.site), target.site, accounts.get(target.accountId)!.name),
          actionId,
          accountId: target.accountId,
          status: 'tạm dừng',
          note: runnable ? null : LISTING_SAVED_NOTE,
          schedule,
          originalSchedule: schedule,
          scheduleType: 'daily',
          scheduleEndDate: null,
          continueNextDay: false,
          refreshData: false,
          content: '',
          extraSettings: { listingPost }
        })
        campaignId = campaign.id
        createdNow.push(campaign.id)
      }
      // Dòng data của tin: thiếu thì thêm (lần lưu trước có thể dừng giữa lúc tạo chiến dịch và thêm dòng).
      const { count, error: countError } = await getSupabaseClient()
        .from('auto_campaign_input_data')
        .select('id', { count: 'exact', head: true })
        .eq('campaign_id', campaignId!)
        .eq('is_delete', false)
      if (countError) throw new ListingSaveError('Không kiểm được dữ liệu của chiến dịch. Vui lòng bấm Lưu lại.')
      if (!count) {
        const values = Object.fromEntries(resolveListingSiteValues(request.draft, spec, request.overrides?.[target.site]).map(item => [item.key, item.value]))
        await campaignRepo.createCampaignInputDataBatch([{
          campaignId: campaignId!,
          uid: listingInputUid(listing.id),
          name: String(values.title ?? title).slice(0, 200),
          status: 'chờ xử lý'
        }])
      }
      if (created && runnable) {
        const resumed = await campaignRepo.setDesktopCampaignStatusV2(campaignId!, target.accountId, 'chờ xử lý').catch(error => {
          console.warn('[listing-post] Chưa bật được chiến dịch', campaignId, error instanceof Error ? error.message : error)
          return null
        })
        if (resumed && !resumed.ok) console.warn('[listing-post] Chưa bật được chiến dịch', campaignId, resumed.reason)
      }
      campaigns.push({ campaignId: campaignId!, accountId: target.accountId, site: target.site, created })
    }
  } catch (error) {
    for (const id of createdNow) {
      try { await campaignRepo.deleteCampaign(id) } catch (cleanupError) {
        console.warn('[listing-post] Không gỡ được chiến dịch lưu dở', id, cleanupError instanceof Error ? cleanupError.message : cleanupError)
      }
    }
    if (error instanceof ListingSaveError) throw error
    throw new ListingSaveError(error instanceof Error && error.message ? error.message : 'Lưu chưa xong. Vui lòng bấm Lưu lại.')
  }
  return { listingPostId: listing.id, groupId: listing.groupId, campaigns }
}
