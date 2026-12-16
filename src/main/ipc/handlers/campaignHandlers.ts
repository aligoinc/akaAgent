import { assertCampaignContentSyntax, changedCampaignContentFields, getContentSyntaxGuardMode, touchesCampaignContent } from '../../services/contentSyntaxGuard'
import { guardAccountChange, guardAppendRows, guardResume } from '../../services/campaignUidAccountGuardService'
import { assertZaloMediaOnCreate, assertZaloMediaOnUpdate } from '../../services/zaloMediaFormGuard'
import { assertTiktokMessageContent } from '../../services/tiktokMessageFormGuard'
import { applyBlockedAfterUpdate, removeBlockedOnAppend } from '../../services/campaignBlockedTargetsService'
import { uidAccountGuardApplies } from '../../../shared/campaignUidAccountGuard'
import { readOldPhoneCustomers } from '../../data/filters/oldPhoneCustomers'
import { readCampaignHistory } from '../../data/filters/campaignHistoryData'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { CampaignConfigSaveError } from '../../../shared/campaignConfigSave'
import { CAMPAIGN_DRAFT_IPC, type SaveCampaignDraftRequest, type CompleteCampaignDraftRequest } from '../../../shared/campaignDrafts'
import * as campaignDraftRepo from '../../data/repositories/campaignDraftRepository'
import { syncCampaignRepeat } from '../../data/repositories/campaignRepeatRepository'
import { CAMPAIGN_INPUT_DATA_DEFAULT_MAX_ROWS, CAMPAIGN_STATUSES, IPC_EVENTS, type AddCampaignInputDataRowsRequest, type AddCampaignInputDataToCampaignRequest, type Campaign, type CampaignDetailPageQuery, type CampaignInputDataPageQuery, type CampaignInputDataWriteProgress, type CampaignInputStatus, type CampaignRunEventListOptions, type CampaignStatus, type CampaignUpdate } from '../../../shared/types'
import { SupabaseService } from '../../services/supabase'
import { syncPostBumpTargetContent } from '../../services/postBumpContentSync'
import { FOUND_FACEBOOK_GROUP_CARDS_IPC, type FoundFacebookGroupCardsRequest } from '../../../shared/foundFacebookGroupCardsIpc'
import { handleFoundFacebookGroupCardsRequest } from '../../services/foundFacebookGroupCardService'

interface CampaignStatusController {
  requestCampaignStatus(
    campaignId: number,
    status: Extract<CampaignStatus, 'chờ xử lý' | 'tạm dừng'>
  ): Promise<Campaign>
}

interface CampaignRealtimeRefreshController {
  refreshSoon(reason?: string): void
}

const isKnownCampaignStatus = (status: string): status is CampaignStatus =>
  (CAMPAIGN_STATUSES as readonly string[]).includes(status)

const canEditCampaign = (status: string) => status === 'chờ xử lý' || status === 'tạm dừng'
const canPauseCampaign = (status: string) => status === 'chờ xử lý' || status === 'đang chạy'
const canResumeCampaign = (status: string) => status === 'tạm dừng'

const isStatusOnlyCampaignUpdate = (updates: Partial<Campaign>) => {
  const keys = Object.keys(updates)
  return keys.length === 1 && keys[0] === 'status' && updates.status !== undefined
}

const createCampaignInputDataProgressEmitter = (
  event: IpcMainInvokeEvent,
  rawRequestId: unknown
): ((processedCount: number, totalCount: number) => void) | undefined => {
  const requestId = typeof rawRequestId === 'string' ? rawRequestId.trim() : ''
  if (!requestId || requestId.length > 128) return undefined

  return (processedCount, totalCount) => {
    if (event.sender.isDestroyed()) return
    const payload: CampaignInputDataWriteProgress = {
      requestId,
      processedCount,
      totalCount
    }
    try {
      event.sender.send(IPC_EVENTS.DB_CAMPAIGN_INPUT_DATA_WRITE_PROGRESS, payload)
    } catch {
      // Progress is best-effort; the database write result remains authoritative.
    }
  }
}

async function assertCanUpdateCampaignFromRenderer(
  supabase: SupabaseService,
  id: number,
  updates: Partial<Campaign>
): Promise<Campaign> {
  const campaign = await supabase.getCampaign(id)
  if (!campaign) {
    throw new Error('Không tìm thấy chiến dịch.')
  }

  if (isStatusOnlyCampaignUpdate(updates)) {
    if (updates.status === 'tạm dừng' && canPauseCampaign(campaign.status)) return campaign
    if (updates.status === 'chờ xử lý' && canResumeCampaign(campaign.status)) return campaign

    if (updates.status === 'tạm dừng') {
      throw new Error('Chỉ có thể tạm dừng chiến dịch khi trạng thái là "chờ xử lý" hoặc "đang chạy".')
    }
    if (updates.status === 'chờ xử lý') {
      throw new Error('Chỉ có thể tiếp tục chiến dịch khi trạng thái là "tạm dừng".')
    }

    const nextStatus = updates.status && isKnownCampaignStatus(updates.status)
      ? updates.status
      : String(updates.status || '')
    throw new Error(`Không hỗ trợ chuyển trạng thái chiến dịch sang "${nextStatus}".`)
  }

  if (updates.status !== undefined) {
    throw new Error('Không thể cập nhật trạng thái kèm cấu hình chiến dịch.')
  }

  if (!canEditCampaign(campaign.status)) {
    throw new Error('Chỉ có thể sửa chiến dịch khi trạng thái là "chờ xử lý" hoặc "tạm dừng".')
  }
  return campaign
}

export function registerCampaignHandlers(
  supabase: SupabaseService,
  campaignStatusController: CampaignStatusController,
  realtimeRefreshController?: CampaignRealtimeRefreshController
): void {
  ipcMain.handle(CAMPAIGN_DRAFT_IPC.list, (_, page?: number) => campaignDraftRepo.listCampaignDrafts(page))
  ipcMain.handle(CAMPAIGN_DRAFT_IPC.get, (_, id: string) => campaignDraftRepo.getCampaignDraft(id))
  ipcMain.handle(CAMPAIGN_DRAFT_IPC.save, (_, request: SaveCampaignDraftRequest) => campaignDraftRepo.saveCampaignDraft(request))
  ipcMain.handle(CAMPAIGN_DRAFT_IPC.delete, (_, id: string) => campaignDraftRepo.deleteCampaignDraft(id))
  ipcMain.handle(CAMPAIGN_DRAFT_IPC.complete, (_, request: CompleteCampaignDraftRequest) => campaignDraftRepo.completeCampaignDraft(request))
  // Campaign Actions
  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_ACTIONS, async () => {
    return supabase.listCampaignActions()
  })

  ipcMain.handle(IPC_EVENTS.DB_GET_ALL_CAMPAIGN_ACTIONS, async () => {
    return supabase.getAllCampaignActions()
  })

  ipcMain.handle(IPC_EVENTS.DB_CREATE_CAMPAIGN_ACTION, async (_, actionData) => {
    return supabase.createCampaignAction(actionData)
  })

  ipcMain.handle(IPC_EVENTS.DB_UPDATE_CAMPAIGN_ACTION, async (_, id: string, updates) => {
    return supabase.updateCampaignAction(id, updates)
  })

  ipcMain.handle(IPC_EVENTS.DB_DELETE_CAMPAIGN_ACTION, async (_, id: string) => {
    return supabase.deleteCampaignAction(id)
  })

  // Campaigns
  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_SUMMARIES, async () => {
    return supabase.listCampaignSummaries()
  })

  ipcMain.handle(IPC_EVENTS.DB_GET_CAMPAIGN_CONFIG, async (_, id: number) => {
    return supabase.getCampaignConfig(id)
  })

  ipcMain.handle(IPC_EVENTS.DB_GET_CAMPAIGN_LOG, async (_, id: number) => {
    return supabase.getCampaignLog(id)
  })

  // "Lặp lại sau khi chạy xong" (V561, docs/CAMPAIGN_REPEAT_V561.md): sau khi lưu chiến dịch có (hoặc vừa bỏ) cài đặt lặp thì đăng ký
  // lại trong DB; bộ quét dự phòng chỉ xét chiến dịch đã đăng ký. Chiến dịch đã lưu rồi nên lỗi ở đây không làm hỏng lượt lưu.
  const registerCampaignRepeat = async (campaignId: unknown, ...settings: unknown[]): Promise<void> => {
    const usesRepeat = settings.some(item => item && typeof item === 'object'
      && (item as Record<string, unknown>).repeatAfterCompletionEnabled === true)
    if (!usesRepeat || !Number.isSafeInteger(Number(campaignId)) || Number(campaignId) <= 0) return
    try {
      await syncCampaignRepeat(Number(campaignId))
    } catch (error) {
      console.warn('[campaign-repeat] sync failed:', campaignId, error)
    }
  }

  ipcMain.handle(IPC_EVENTS.DB_CREATE_CAMPAIGN, async (_, campaignData) => {
    assertTiktokMessageContent(campaignData)
    // Nội dung sai cú pháp biến / ngoặc không được lưu (docs/CONTENT_SYNTAX_GUARD_PLAN.md). Chỉ đường lưu từ giao diện.
    assertCampaignContentSyntax({
      actionId: campaignData?.actionId, content: campaignData?.content, extraSettings: campaignData?.extraSettings
    })
    // Tài khoản Zalo trình duyệt chỉ gửi được ảnh (V8, docs/ZALO_VIDEO_SEND_PLAN.md).
    await assertZaloMediaOnCreate(campaignData, accountId => supabase.getAccount(accountId))
    const campaign = await supabase.createCampaign(campaignData)
    await registerCampaignRepeat(campaign?.id, campaign?.extraSettings)
    realtimeRefreshController?.refreshSoon('campaign-created')
    return campaign
  })

  ipcMain.handle(IPC_EVENTS.DB_UPDATE_CAMPAIGN, async (_, id: number, updates: CampaignUpdate | null | undefined, requireEditReady?: boolean, expectedUpdatedAt?: string, retrySmsInputSchedule?: boolean, expectedEditVersion?: string) => {
    const payload = updates || {}
    if (
      isStatusOnlyCampaignUpdate(payload)
      && (payload.status === 'tạm dừng' || payload.status === 'chờ xử lý')
    ) {
      await assertCanUpdateCampaignFromRenderer(supabase, id, payload)
      // Tiếp tục: danh sách người nhận quét bằng tài khoản Zalo khác (DAT04, V679) thì chưa cho chạy tiếp.
      if (payload.status === 'chờ xử lý') {
        const before = await supabase.getCampaignConfig(id).catch(() => null)
        if (before) await guardResume(before)
      }
      const campaign = await campaignStatusController.requestCampaignStatus(id, payload.status)
      realtimeRefreshController?.refreshSoon(
        payload.status === 'tạm dừng' ? 'campaign-paused' : 'campaign-resumed'
      )
      return campaign
    }
    const current = await assertCanUpdateCampaignFromRenderer(supabase, id, payload)
    let ready: Awaited<ReturnType<SupabaseService['getCampaignConfig']>> | undefined
    if (requireEditReady === true) {
      ready = await supabase.getCampaignConfig(id)
      if (ready?.status !== 'tạm dừng') {
        throw new Error('Chiến dịch chưa tạm dừng hoặc đã được tiếp tục ở phiên khác. Vui lòng tạm dừng rồi thử lại.')
      }
      if (expectedEditVersion) {
        if (ready.editVersion !== expectedEditVersion) {
          throw new Error('Cấu hình chiến dịch đã thay đổi ở phiên khác. Vui lòng mở lại form sửa để tải cấu hình mới nhất.')
        }
        // Log-only changes while the form is open are safe. The final UPDATE
        // still compares this exact timestamp and paused status.
        expectedUpdatedAt = ready.updatedAt
      }
    }
    assertTiktokMessageContent(payload, ready ?? current)
    // Chỉ kiểm các ô nội dung lần lưu này thật sự đổi: chiến dịch cũ đang lỗi vẫn sửa được lịch, giới hạn.
    if (getContentSyntaxGuardMode() === 'block' && touchesCampaignContent(payload)) {
      const before = ready !== undefined ? ready : await supabase.getCampaignConfig(id).catch(() => null)
      assertCampaignContentSyntax(changedCampaignContentFields(
        String(payload.actionId ?? before?.actionId ?? ''), payload, before
      ))
    }
    // Đổi tài khoản: danh sách người nhận quét bằng tài khoản Zalo khác (DAT04, V679) thì chặn lưu.
    if (payload.accountId !== undefined && payload.accountId !== null) {
      const before = ready !== undefined ? ready : await supabase.getCampaignConfig(id).catch(() => null)
      const nextActionId = typeof payload.actionId === 'string' ? payload.actionId : before?.actionId
      if (before && uidAccountGuardApplies(nextActionId, before.dataTargetSourceMode)) {
        await guardAccountChange(before, Number(payload.accountId), nextActionId)
      }
    }
    // Tài khoản Zalo trình duyệt chỉ gửi được ảnh (V8): chỉ chặn khi lần lưu đổi tệp, loại chiến dịch hoặc tài khoản.
    if (payload.images !== undefined || payload.accountId !== undefined || payload.actionId !== undefined || payload.extraSettings !== undefined) {
      const before = ready !== undefined ? ready : await supabase.getCampaignConfig(id).catch(() => null)
      await assertZaloMediaOnUpdate(payload, before, accountId => supabase.getAccount(accountId))
    }
    // "Nội dung up tin" đổi thì chép sang các chiến dịch up tin đã tạo; cần bản trước khi lưu để biết khách có đổi.
    const touchesPostBumpContent = !!payload.extraSettings && 'postBumpContent' in payload.extraSettings
    const postBumpBefore = touchesPostBumpContent
      ? (ready !== undefined ? ready : await supabase.getCampaignConfig(id).catch(() => null))
      : null
    try {
      // Đọc cài đặt lặp trước khi sửa: vừa tắt lặp cũng phải gỡ đăng ký.
      const repeatBefore = payload.extraSettings !== undefined || payload.scheduleEndDate !== undefined || payload.scheduleType !== undefined
        ? (await supabase.getCampaignConfig(id).catch(() => null))?.extraSettings
        : undefined
      const campaign = await supabase.updateCampaign(id, payload, requireEditReady === true, expectedUpdatedAt, retrySmsInputSchedule)
      await registerCampaignRepeat(id, repeatBefore, payload.extraSettings, (campaign as { extraSettings?: unknown } | null | undefined)?.extraSettings)
      // Ô "Không gửi tin đến Zalo đã bị tài khoản chặn" (V729) đang tích: dòng đang chờ trùng người bị chặn sang "tạm dừng".
      // Chỉ khi lần lưu có gửi cài đặt (form sửa); DB tự xét ô chọn, công tắc và chiến dịch đang chạy. Lỗi thì bỏ qua.
      if (payload.extraSettings !== undefined && campaign && typeof campaign === 'object' && 'id' in campaign) {
        await applyBlockedAfterUpdate(campaign as Parameters<typeof applyBlockedAfterUpdate>[0])
      }
      if (touchesPostBumpContent && postBumpBefore) {
        await syncPostBumpTargetContent(supabase, postBumpBefore, campaign)
          .catch(err => console.error('Failed sync post bump content:', err))
      }
      realtimeRefreshController?.refreshSoon('campaign-updated')
      return campaign
    } catch (error) {
      if (!(error instanceof CampaignConfigSaveError)) throw error
      realtimeRefreshController?.refreshSoon('campaign-updated')
      return error.result
    }
  })

  ipcMain.handle(IPC_EVENTS.DB_DELETE_CAMPAIGN, async (_, id: number) => {
    const result = await supabase.deleteCampaign(id)
    realtimeRefreshController?.refreshSoon('campaign-deleted')
    return result
  })

  ipcMain.handle(IPC_EVENTS.DB_CLONE_CAMPAIGN, async (_, id: number) => {
    return supabase.cloneCampaign(id)
  })

  // Campaign Inputs (pool nguyên liệu)
  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_INPUTS, async (_, campaignId: number) => {
    return supabase.listCampaignInputs(campaignId)
  })

  ipcMain.handle(IPC_EVENTS.DB_CREATE_CAMPAIGN_INPUT, async (_, inputData) => {
    return supabase.createCampaignInput(inputData)
  })

  ipcMain.handle(IPC_EVENTS.DB_UPDATE_CAMPAIGN_INPUT, async (_, id: number, updates) => {
    return supabase.updateCampaignInput(id, updates)
  })

  ipcMain.handle(IPC_EVENTS.DB_DELETE_CAMPAIGN_INPUT, async (_, id: number) => {
    return supabase.deleteCampaignInput(id)
  })

  // Campaign Input Data (việc-cần-làm)
  ipcMain.handle(IPC_EVENTS.DB_GET_CAMPAIGN_INPUT_DATA_LIMIT, async () => {
    const value = Number(await supabase.getSystemSettingValue('campaign.input_data.max_rows'))
    return Number.isSafeInteger(value) && value > 0
      ? value
      : CAMPAIGN_INPUT_DATA_DEFAULT_MAX_ROWS
  })

  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_INPUT_DATA, async (_, campaignId: number) => {
    return supabase.listCampaignInputData(campaignId)
  })

  ipcMain.handle(IPC_EVENTS.OLD_PHONE_CUSTOMERS, (event, request) => readOldPhoneCustomers(event.sender.id, request))
  ipcMain.handle(IPC_EVENTS.CAMPAIGN_HISTORY_READ, (event, request) => readCampaignHistory(event.sender.id, request))
  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_INPUT_DATA_PAGE, async (_, query: CampaignInputDataPageQuery) => {
    return supabase.listCampaignInputDataPage(query)
  })

  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_RELATION_SUMMARIES, async (_, campaignIds: number[]) => {
    return supabase.listCampaignRelationSummaries(campaignIds)
  })

  ipcMain.handle(IPC_EVENTS.DB_CREATE_CAMPAIGN_INPUT_DATA, async (_, actionData) => {
    return supabase.createCampaignInputData(actionData)
  })

  ipcMain.handle(IPC_EVENTS.DB_CREATE_CAMPAIGN_INPUT_DATA_BATCH, async (event, actions, progressRequestId?: string) => {
    return supabase.createCampaignInputDataBatch(
      actions,
      createCampaignInputDataProgressEmitter(event, progressRequestId)
    )
  })

  ipcMain.handle(IPC_EVENTS.DB_UPDATE_CAMPAIGN_INPUT_DATA, async (_, id: number, updates) => {
    return supabase.updateCampaignInputData(id, updates)
  })

  ipcMain.handle(IPC_EVENTS.DB_BULK_UPDATE_CAMPAIGN_INPUT_DATA_STATUS, async (
    _,
    campaignId: number,
    ids: number[],
    status: Extract<CampaignInputStatus, 'chờ xử lý' | 'tạm dừng'>
  ) => {
    return supabase.bulkUpdateCampaignInputDataStatus(campaignId, ids, status)
  })

  ipcMain.handle(IPC_EVENTS.DB_ADD_CAMPAIGN_INPUT_DATA_TO_CAMPAIGNS, async (
    _,
    request: AddCampaignInputDataToCampaignRequest
  ) => {
    return supabase.addCampaignInputDataToCampaign(request)
  })

  ipcMain.handle(IPC_EVENTS.DB_ADD_CAMPAIGN_INPUT_DATA_ROWS, async (
    event,
    request: AddCampaignInputDataRowsRequest,
    progressRequestId?: string
  ) => {
    // Danh sách người nhận quét bằng tài khoản Zalo khác (DAT04, V679): có người sai thì không thêm.
    let skippedBlockedCount = 0
    if (request?.campaignId && Array.isArray(request.rows) && request.rows.length > 0) {
      const campaign = await supabase.getCampaignConfig(request.campaignId).catch(() => null)
      if (campaign) await guardAppendRows(campaign, request.rows)
      // Người tài khoản gửi đã chặn trên Zalo (V729): bỏ khi ô "Không gửi tin đến Zalo đã bị tài khoản chặn" đang tích.
      if (campaign) {
        const filtered = await removeBlockedOnAppend(campaign, request.rows)
        if (filtered.removed > 0) {
          skippedBlockedCount = filtered.removed
          request = { ...request, rows: filtered.kept }
        }
      }
    }
    if (skippedBlockedCount > 0 && request.rows.length === 0) {
      return { insertedCount: 0, skippedBatchDuplicateCount: 0, skippedExistingCount: 0, skippedInvalidCount: 0, skippedBlockedCount }
    }
    const result = await supabase.addCampaignInputDataRows(
      request,
      createCampaignInputDataProgressEmitter(event, progressRequestId)
    )
    return skippedBlockedCount > 0 ? { ...result, skippedBlockedCount } : result
  })

  ipcMain.handle(IPC_EVENTS.DB_DELETE_CAMPAIGN_INPUT_DATA, async (_, id: number) => {
    return supabase.deleteCampaignInputData(id)
  })

  ipcMain.handle(IPC_EVENTS.DB_DELETE_CAMPAIGN_INPUT_DATA_BATCH, async (_, ids: number[]) => {
    return supabase.deleteCampaignInputDataBatch(ids)
  })

  // Campaign Details (per-milestone log)
  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_DETAILS_BY_INPUT_DATA, async (_, inputDataId: number) => {
    return supabase.listCampaignDetailsByInputData(inputDataId)
  })

  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_DETAILS_BY_CAMPAIGN, async (_, campaignId: number) => {
    return supabase.listCampaignDetailsByCampaign(campaignId)
  })

  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_DETAILS_PAGE, async (_, query: CampaignDetailPageQuery) => {
    return supabase.listCampaignDetailsPage(query)
  })

  ipcMain.handle(IPC_EVENTS.DB_LIST_EMAIL_CAMPAIGN_LINK_TRACKINGS, async (_, campaignId: number) => {
    return supabase.listEmailCampaignLinkTrackingSummaries(campaignId)
  })

  ipcMain.handle(IPC_EVENTS.DB_LIST_CAMPAIGN_RUN_EVENTS_BY_CAMPAIGN, async (
    _,
    campaignId: number,
    options?: CampaignRunEventListOptions
  ) => {
    return supabase.listCampaignRunEventsByCampaign(campaignId, options)
  })

  // Xuất Excel "Data tìm được": đọc chữ gốc thẻ nhóm trong log chạy (chỉ đọc, không ném lỗi qua IPC).
  ipcMain.handle(FOUND_FACEBOOK_GROUP_CARDS_IPC, (_, request: FoundFacebookGroupCardsRequest) =>
    handleFoundFacebookGroupCardsRequest(request))

  ipcMain.handle(IPC_EVENTS.DB_CREATE_CAMPAIGN_DETAIL, async (_, actionData) => {
    return supabase.createCampaignDetail(actionData)
  })

  ipcMain.handle(IPC_EVENTS.DB_DELETE_CAMPAIGN_DETAIL, async (_, id: number) => {
    return supabase.deleteCampaignDetail(id)
  })
}
