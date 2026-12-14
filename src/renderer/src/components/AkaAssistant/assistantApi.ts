import {
  AI_ASSISTANT_BUSINESS_PROFILE_EMPTY, AI_ASSISTANT_BUSINESS_PROFILE_ENDPOINT, AI_ASSISTANT_ENDPOINTS, AI_ASSISTANT_PROACTIVE_EMPTY,
  AI_ASSISTANT_PROACTIVE_ENDPOINTS, ApiError, parseAiAssistantAttachmentDraft, parseAiAssistantAttachmentRegisterResponse,
  parseAiAssistantBusinessProfile, parseAiAssistantCommands, parseAiAssistantItem, parseAiAssistantProactiveState,
  parseAiAssistantReadResult, parseAiAssistantStream, parseAiAssistantSync, parseAiAssistantTurnResponse, parseAiSchedule,
  parseAiScheduleList, parseAiSchedulePreview, parseAiScheduleRuns,
  type AiAssistantAttachmentRegisterRequest, type AiAssistantBusinessProfile, type AiAssistantBusinessProfileDraft,
  type AiAssistantProactiveCode, type AiAssistantProactiveFeedback, type AiAssistantProactiveState, type AiAssistantTurnRequest,
  type AiScheduleInput
} from './contract'
import { AI_ASSISTANT_DESKTOP_UNAVAILABLE, type AiAssistantDesktopMethod } from '../../../../shared/aiAssistantDesktop'
import { useCampaignStore } from '../../stores/campaignStore'

/**
 * Thay `controlApi` của akaAgentWebApp cho phần giao diện chép sang: cùng tên hàm, cùng parser của hợp đồng dùng chung. Mọi lời
 * gọi đi qua IPC `ai-assistant:call`: tiến trình chính gắn token phiên Desktop và gọi `/api/aka-agent/desktop/v1/ai-assistant/*`.
 */

interface RequestOptions { method?: AiAssistantDesktopMethod; body?: unknown; signal?: AbortSignal; long?: boolean }

const abortError = () => new DOMException('Aborted', 'AbortError')

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (options.signal?.aborted) throw abortError()
  const result = await window.electronAPI.aiAssistantCall({
    method: options.method ?? 'GET', path, ...(options.body === undefined ? {} : { body: options.body }), ...(options.long ? { long: true } : {})
  })
  // IPC không huỷ được giữa chừng: lượt đã bị huỷ thì bỏ kết quả, như fetch bị huỷ của Web.
  if (options.signal?.aborted) throw abortError()
  if (result.ok) return result.data as T
  // Không tới được máy chủ: dùng mã `network_error` như Web để câu cho khách là "mất kết nối".
  const code = result.status === 0 && result.code === AI_ASSISTANT_DESKTOP_UNAVAILABLE ? 'network_error' : result.code
  throw new ApiError(result.message, result.status, code)
}

export const controlApi = {
  /** Tiếp tục chạy chiến dịch từ nút của tin chủ động. */
  async updateCampaignStatus(ids: number[], status: 'chờ xử lý'): Promise<{ skippedIds: number[] }> {
    const skippedIds: number[] = []
    for (const id of ids) {
      try {
        await useCampaignStore.getState().updateCampaign(id, { status })
      } catch {
        skippedIds.push(id)
      }
    }
    return { skippedIds }
  },
  aiAssistant: {
    turn: async (request: AiAssistantTurnRequest, signal?: AbortSignal) =>
      parseAiAssistantTurnResponse(await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.turn, { method: 'POST', body: request, signal, long: true })),
    commands: async (signal?: AbortSignal) => parseAiAssistantCommands(await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.commands, { signal })),
    closeAgentSession: async (threadId: number) => {
      const result = await apiRequest<{ closed?: boolean; item?: unknown }>(AI_ASSISTANT_ENDPOINTS.agentSessionClose(threadId), { method: 'POST', body: {} })
      return { closed: result?.closed === true, item: result?.item ? parseAiAssistantItem(result.item) : null }
    },
    stream: async (query: { beforeId?: number; limit?: number } = {}, signal?: AbortSignal) => {
      const search = new URLSearchParams()
      if (query.beforeId) search.set('beforeId', String(query.beforeId))
      if (query.limit) search.set('limit', String(query.limit))
      search.set('notices', '1')
      return parseAiAssistantStream(await apiRequest<unknown>(`${AI_ASSISTANT_ENDPOINTS.stream}?${search.toString()}`, { signal }))
    },
    sync: async (afterId: number, watchIds: number[], signal?: AbortSignal) =>
      parseAiAssistantSync(await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.sync, { method: 'POST', body: { afterId, watchIds, includeNotices: true }, signal })),
    registerAttachments: async (request: AiAssistantAttachmentRegisterRequest, signal?: AbortSignal) =>
      parseAiAssistantAttachmentRegisterResponse(await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.attachments, { method: 'POST', body: request, signal })),
    completeAttachment: async (attachmentId: number, body: { receipt: string }, signal?: AbortSignal) =>
      parseAiAssistantAttachmentDraft((await apiRequest<{ attachment?: unknown }>(AI_ASSISTANT_ENDPOINTS.attachmentComplete(attachmentId), { method: 'POST', body, signal }))?.attachment),
    attachments: async (ids: readonly number[], signal?: AbortSignal) =>
      ((await apiRequest<{ items?: unknown[] }>(`${AI_ASSISTANT_ENDPOINTS.attachments}?ids=${ids.join(',')}`, { signal }))?.items ?? []).map(parseAiAssistantAttachmentDraft),
    removeAttachment: async (attachmentId: number) => {
      await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.attachment(attachmentId), { method: 'DELETE' })
    },
    markRead: async (uptoId: number) =>
      parseAiAssistantReadResult(await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.read, { method: 'POST', body: { uptoId, includeNotices: true } })),
    cancelWork: async (messageId: number) => {
      const result = await apiRequest<{ cancelled?: boolean; item?: unknown }>(AI_ASSISTANT_ENDPOINTS.cancelWork(messageId), { method: 'POST', body: {} })
      return { cancelled: result?.cancelled === true, item: parseAiAssistantItem(result?.item) }
    },
    rateWork: async (messageId: number, rating: 1 | -1 | null, note?: string) =>
      parseAiAssistantItem((await apiRequest<{ item?: unknown }>(AI_ASSISTANT_ENDPOINTS.rateWork(messageId), { method: 'POST', body: { rating, ...(note ? { note } : {}) } }))?.item),
    schedules: async (signal?: AbortSignal) => parseAiScheduleList(await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.schedules, { signal })),
    previewSchedule: async (input: AiScheduleInput, scheduleId?: number, signal?: AbortSignal) =>
      parseAiSchedulePreview(await apiRequest<unknown>(AI_ASSISTANT_ENDPOINTS.schedulePreview, { method: 'POST', body: { ...input, ...(scheduleId ? { scheduleId } : {}) }, signal })),
    createSchedule: async (requestId: string, input: AiScheduleInput) =>
      parseAiSchedule((await apiRequest<{ schedule?: unknown }>(AI_ASSISTANT_ENDPOINTS.schedules, { method: 'POST', body: { ...input, requestId } }))?.schedule),
    updateSchedule: async (scheduleId: number, revision: number, input: Partial<AiScheduleInput>) =>
      parseAiSchedule((await apiRequest<{ schedule?: unknown }>(AI_ASSISTANT_ENDPOINTS.schedule(scheduleId), { method: 'PATCH', body: { ...input, revision } }))?.schedule),
    deleteSchedule: async (scheduleId: number) =>
      parseAiSchedule((await apiRequest<{ schedule?: unknown }>(AI_ASSISTANT_ENDPOINTS.schedule(scheduleId), { method: 'DELETE' }))?.schedule),
    scheduleAction: async (scheduleId: number, action: 'pause' | 'resume' | 'restore' | 'read') =>
      parseAiSchedule((await apiRequest<{ schedule?: unknown }>(AI_ASSISTANT_ENDPOINTS.scheduleAction(scheduleId, action), { method: 'POST', body: {} }))?.schedule),
    runScheduleNow: async (scheduleId: number) => {
      const result = await apiRequest<{ schedule?: unknown; item?: unknown }>(AI_ASSISTANT_ENDPOINTS.scheduleAction(scheduleId, 'run-now'), { method: 'POST', body: {} })
      return { schedule: parseAiSchedule(result?.schedule), item: parseAiAssistantItem(result?.item) }
    },
    scheduleRuns: async (scheduleId: number, beforeId?: number, signal?: AbortSignal) =>
      parseAiScheduleRuns(await apiRequest<unknown>(beforeId ? `${AI_ASSISTANT_ENDPOINTS.scheduleRuns(scheduleId)}?beforeId=${beforeId}` : AI_ASSISTANT_ENDPOINTS.scheduleRuns(scheduleId), { signal })),
    proactiveState: async (signal?: AbortSignal): Promise<AiAssistantProactiveState> => {
      try {
        return parseAiAssistantProactiveState(await apiRequest<unknown>(AI_ASSISTANT_PROACTIVE_ENDPOINTS.state, { signal }))
      } catch (error) {
        if (signal?.aborted) throw error
        return AI_ASSISTANT_PROACTIVE_EMPTY
      }
    },
    proactiveFeedback: (notificationId: number, value: AiAssistantProactiveFeedback) =>
      apiRequest<{ ok: true }>(AI_ASSISTANT_PROACTIVE_ENDPOINTS.feedback, { method: 'POST', body: { notificationId, value } }),
    proactiveActed: (notificationId: number, action: string) =>
      apiRequest<{ ok: true }>(AI_ASSISTANT_PROACTIVE_ENDPOINTS.acted, { method: 'POST', body: { notificationId, action } }),
    proactivePref: async (code: AiAssistantProactiveCode, mode: 'on' | 'off') =>
      parseAiAssistantProactiveState(await apiRequest<unknown>(AI_ASSISTANT_PROACTIVE_ENDPOINTS.prefs, { method: 'POST', body: { code, mode } })),
    businessProfile: async (signal?: AbortSignal): Promise<AiAssistantBusinessProfile> => {
      try {
        return parseAiAssistantBusinessProfile(await apiRequest<unknown>(AI_ASSISTANT_BUSINESS_PROFILE_ENDPOINT, { signal }))
      } catch (error) {
        if (signal?.aborted) throw error
        return { ...AI_ASSISTANT_BUSINESS_PROFILE_EMPTY }
      }
    },
    saveBusinessProfile: async (changes: Partial<AiAssistantBusinessProfileDraft>) =>
      parseAiAssistantBusinessProfile(await apiRequest<unknown>(AI_ASSISTANT_BUSINESS_PROFILE_ENDPOINT, { method: 'PUT', body: changes })),
    deleteBusinessProfile: async () =>
      parseAiAssistantBusinessProfile(await apiRequest<unknown>(AI_ASSISTANT_BUSINESS_PROFILE_ENDPOINT, { method: 'DELETE' }))
  }
}
