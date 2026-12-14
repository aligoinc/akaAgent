import { getSupabaseClient } from '../supabaseClient'
import { requireCurrentUser } from '../currentUser'
import {
  FIND_DATA_SOURCES_ERROR_TEXT,
  FIND_DATA_SOURCES_RPC,
  findDataSourcesErrorCode,
  parseFindDataMemberSourceSummaries,
  parseFindDataSourceList,
  parseFindDataValueSourceSummaries,
  type FindDataMemberSourceSummary,
  type FindDataSource,
  type FindDataSourceRecordItem,
  type FindDataValueKind,
  type FindDataValueSourceSummary
} from '../../../shared/findDataSources'

/**
 * Nguồn data tìm được (V755, `aka_agent_find_data_sources` theo phiên Desktop): ghi nguồn sau mỗi lượt tìm data, bài đã đọc khi tìm
 * từ khóa trong group (30 ngày), đọc nguồn cho danh sách Nhóm data và tab "Data tìm được".
 * DB chưa có V755: mọi hàm trả null (bên gọi bỏ qua, không báo lỗi), nhớ 10 phút rồi hỏi lại.
 */
const client = () => getSupabaseClient()
const WRITE_TIMEOUT_MS = 25_000
const READ_TIMEOUT_MS = 25_000
const NOT_INSTALLED_RECHECK_MS = 10 * 60_000

let notInstalledUntil = 0

export class FindDataSourcesError extends Error {
  constructor(message: string, readonly code: string | null) {
    super(message)
    this.name = 'FindDataSourcesError'
  }
}

const isMissingFunction = (error: { code?: string | null; message?: string | null }): boolean =>
  error.code === 'PGRST202' || error.code === '42883' ||
  /could not find the function|schema cache/i.test(String(error.message || ''))

async function call(action: string, payload: Record<string, unknown>, timeoutMs: number): Promise<unknown | null> {
  requireCurrentUser()
  if (Date.now() < notInstalledUntil) return null
  const { data, error } = await client()
    .rpc(FIND_DATA_SOURCES_RPC, { p_action: action, p_payload: payload })
    .abortSignal(AbortSignal.timeout(timeoutMs))
  if (error) {
    if (isMissingFunction(error)) {
      notInstalledUntil = Date.now() + NOT_INSTALLED_RECHECK_MS
      return null
    }
    const dbCode = findDataSourcesErrorCode(error.message)
    throw new FindDataSourcesError((dbCode && FIND_DATA_SOURCES_ERROR_TEXT[dbCode]) || error.message || 'Không đọc được nguồn data', dbCode || error.code || null)
  }
  notInstalledUntil = 0
  return data
}

export interface FindDataSourcesRecordRequest {
  campaignId: number
  accountId: number | null
  inputDataId: number | null
  runId: number | null
  sources: FindDataSourceRecordItem[]
}

export async function recordFindDataSources(request: FindDataSourcesRecordRequest): Promise<{ sources: number; links: number } | null> {
  const data = await call('record', { ...request }, WRITE_TIMEOUT_MS)
  if (data === null) return null
  const row = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return { sources: Number(row.sources) || 0, links: Number(row.links) || 0 }
}

export interface FindDataSeenScopeRequest {
  campaignId: number
  groupKey: string
  conditionHash: string
}

export async function listFindDataSeenPostKeys(request: FindDataSeenScopeRequest): Promise<string[] | null> {
  const data = await call('seen_list', { ...request }, READ_TIMEOUT_MS)
  if (data === null) return null
  const keys = data && typeof data === 'object' ? (data as Record<string, unknown>).postKeys : null
  return Array.isArray(keys) ? keys.map(key => String(key || '')).filter(Boolean) : []
}

export async function recordFindDataSeenPostKeys(request: FindDataSeenScopeRequest & { postKeys: string[] }): Promise<number | null> {
  const data = await call('seen_record', { ...request }, WRITE_TIMEOUT_MS)
  if (data === null) return null
  return Number((data as Record<string, unknown> | null)?.recorded) || 0
}

export interface FindDataMemberSourcesResult {
  items: FindDataMemberSourceSummary[]
  /** Nhóm data không phải của người đang xem (nhóm được chia sẻ): không xem nguồn. */
  restricted: boolean
}

export async function getFindDataMemberSources(groupId: number, memberIds: number[], includeContent = false): Promise<FindDataMemberSourcesResult | null> {
  const data = await call('members', { groupId, memberIds, includeContent }, READ_TIMEOUT_MS)
  if (data === null) return null
  return {
    items: parseFindDataMemberSourceSummaries(data),
    restricted: (data as Record<string, unknown> | null)?.restricted === true
  }
}

export async function getFindDataMemberSourceDetail(groupId: number, memberId: number): Promise<{ sources: FindDataSource[]; restricted: boolean } | null> {
  const data = await call('member_detail', { groupId, memberId }, READ_TIMEOUT_MS)
  if (data === null) return null
  return { sources: parseFindDataSourceList(data), restricted: (data as Record<string, unknown> | null)?.restricted === true }
}

export async function getFindDataCampaignValueSources(
  campaignId: number,
  values: Array<{ kind: FindDataValueKind; value: string }>,
  includeContent = false
): Promise<FindDataValueSourceSummary[] | null> {
  const data = await call('campaign_values', { campaignId, values, includeContent }, READ_TIMEOUT_MS)
  if (data === null) return null
  return parseFindDataValueSourceSummaries(data)
}

export async function getFindDataCampaignValueSourceDetail(
  campaignId: number,
  kind: FindDataValueKind,
  value: string
): Promise<FindDataSource[] | null> {
  const data = await call('campaign_detail', { campaignId, kind, value }, READ_TIMEOUT_MS)
  if (data === null) return null
  return parseFindDataSourceList(data)
}

/** Chỉ cho bài kiểm thử. */
export function resetFindDataSourcesAvailabilityForTest(): void {
  notInstalledUntil = 0
}
