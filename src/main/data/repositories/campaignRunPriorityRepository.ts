import { getCurrentUserCredentials, requireCurrentUser, requireCurrentUserCredentials } from '../currentUser'
import { getSupabaseClient } from '../supabaseClient'
import { readAccountCampaignLoad } from './accountCampaignLoadRepository'
import { ensureCurrentUserCanUseCampaignAction } from './entitlementRepository'
import type { CampaignPriorityResult, CampaignPriorityRequest } from '../../../shared/campaignAccountActions'

export async function setCampaignRunPriority(input: CampaignPriorityRequest): Promise<CampaignPriorityResult> {
  const { campaignId, runPriority } = input
  const user = requireCurrentUser()
  const session = requireCurrentUserCredentials()
  const client = getSupabaseClient()
  const current = () => getCurrentUserCredentials() === session && requireCurrentUser().staffId === user.staffId
    && requireCurrentUser().organizationId === user.organizationId
  const missing = { ok: false, code: 'not_found', message: 'Không tìm thấy chiến dịch.' } as const
  // Lấy cờ từ đúng phiên Desktop, không đọc trực tiếp cài đặt quản trị.
  const signal = AbortSignal.timeout(20_000)
  const load = await readAccountCampaignLoad({ accountIds: [] }, signal)
  if (!current()) return missing
  const { data, error } = await client.from('auto_campaigns').select('action_id,run_priority')
    .eq('id', campaignId).eq('staff_id', user.staffId).eq('organization_id', user.organizationId)
    .eq('is_delete', false).abortSignal(signal).maybeSingle()
  if (error) throw error
  if (!data || !current()) return missing
  if (data.action_id === 'sms_send' || data.action_id === 'voice_call') {
    return { ok: false, code: 'invalid', message: 'Chiến dịch này không hỗ trợ đổi mức ưu tiên.' }
  }
  if (!load.runPriorityEnabled) return { ok: false, code: 'disabled', message: 'Chức năng đổi mức ưu tiên chưa được bật.' }
  await ensureCurrentUserCanUseCampaignAction(data.action_id)
  if (!current()) return missing
  const written = await client.from('auto_campaigns').update({ run_priority: runPriority, updated_at: new Date().toISOString() })
    .eq('id', campaignId).eq('staff_id', user.staffId).eq('organization_id', user.organizationId)
    .eq('is_delete', false).eq('action_id', data.action_id).select('id').abortSignal(signal).maybeSingle()
  if (written.error) throw written.error
  return written.data && current() ? { ok: true } : missing
}
