import { invokeGroupSharing } from './groupSharingRepository'
import {
  dataGroupIngestProgressNote,
  dataGroupIngestRootError,
  dataGroupIngestTimeoutMessage,
  dataGroupUploadTypeRows,
  mergeDataGroupIngestResults,
  runChunkedDataGroupIngest,
  runDataGroupUpload
} from '../../../shared/dataGroupIngestChunks'
import { isFacebookGroupTarget, normalizeFacebookGroupMetadata } from '../../../shared/facebookGroupExport'
import type { GroupSharing } from '../../../shared/groupSharing'
import { dataGroupSyncErrorMessage, isDataGroupSyncRpcMissing } from '../../../shared/dataGroupSync'
import {
  BindCampaignDataGroupSourceRequest,
  CampaignDataGroupChangePreflight,
  CampaignDataGroupSource,
  SetCampaignDataGroupSyncRequest,
  CampaignCreationBundle,
  CreateCampaignBundleRequest,
  CreateDataGroupRequest,
  DataGroup,
  DataGroupAccountOption,
  DataGroupAccountOptionsQuery,
  DataGroupCampaignTargetPreview,
  DataGroupCampaignTargetPreviewRequest,
  DataGroupIngestRequest,
  DataGroupIngestResult,
  DataGroupLatestIngestStats,
  DataGroupDataset,
  DataGroupDynamicFilterCatalogItem,
  DataGroupDynamicFilterConfig,
  DataGroupDynamicFilterRule,
  DataGroupListQuery,
  DataGroupListResult,
  DataGroupMember,
  DataGroupMemberIdListResult,
  DataGroupMemberListQuery,
  DataGroupMemberListResult,
  DataGroupMemberMutationRequest,
  DataGroupMutationResult,
  DataGroupNoteUpdateResult,
  DataGroupPanelBreakdownItem,
  DataGroupPanelCampaign,
  DataGroupPanelData,
  DataGroupPanelHistoryItem,
  DataGroupPanelTag,
  DataProvenance,
  DataTypeCategoryItem,
  MoveDataGroupMembersRequest,
  SnapshotDataGroupToCampaignRequest,
  SnapshotDataGroupToCampaignResult,
  SaveDataGroupDynamicFilterRequest,
  UpdateDataGroupRequest
} from '../../../shared/types'
import { getSupabaseClient } from '../supabaseClient'
import { requireCurrentUser, requireCurrentUserCredentials } from '../currentUser'

type DbRow = Record<string, unknown>

const client = () => getSupabaseClient()

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value)
}

function asNullableString(value: unknown): string | null {
  const normalized = asString(value).trim()
  return normalized || null
}

function unwrapRpcRow(data: unknown): DbRow {
  if (Array.isArray(data)) return (data[0] || {}) as DbRow
  return (data || {}) as DbRow
}

function unwrapRpcRows(data: unknown): DbRow[] {
  if (!Array.isArray(data)) return data ? [data as DbRow] : []
  return data as DbRow[]
}

function asObject(value: unknown): DbRow {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as DbRow : {}
}

function asObjectArray(value: unknown): DbRow[] {
  return Array.isArray(value) ? value.filter(item => item && typeof item === 'object') as DbRow[] : []
}

function mapDataGroup(row: DbRow): DataGroup {
  return {
    access: row.access as DataGroup['access'],
    id: asNumber(row.id),
    name: asString(row.name),
    color: asString(row.color, '#6366f1'),
    sortOrder: asNumber(row.sort_order),
    revision: asNumber(row.revision),
    boundZaloAccountId: asNullableNumber(row.bound_zalo_account_id),
    boundZaloAccountName: asNullableString(row.bound_zalo_account_name),
    dataTypeCategoryItemId: asNullableNumber(row.data_type_category_item_id),
    dataTypeCode: asNullableString(row.data_type_code) as DataGroup['dataTypeCode'],
    dataTypeName: asNullableString(row.data_type_name),
    datasetSyncMode: asString(row.dataset_sync_mode, 'manual') as DataGroup['datasetSyncMode'],
    activeMembershipCount: asNumber(row.active_membership_count ?? row.contact_count),
    isDelete: Boolean(row.is_delete),
    staffId: asNullableNumber(row.staff_id) ?? undefined,
    organizationId: asNullableNumber(row.organization_id) ?? undefined,
    createdAt: asNullableString(row.created_at) ?? undefined,
    updatedAt: asNullableString(row.updated_at) ?? undefined
  }
}

function mapProvenance(row: DbRow): DataProvenance {
  return {
    id: asNullableNumber(row.id) ?? undefined,
    membershipId: asNullableNumber(row.membership_id) ?? undefined,
    kind: asString(row.kind, 'legacy_unknown') as DataProvenance['kind'],
    datasetId: asNullableNumber(row.dataset_id),
    batchId: asNullableNumber(row.batch_id),
    sourceAccountId: asNullableNumber(row.source_account_id),
    sourceAccountName: asNullableString(row.source_account_name),
    sourceAccountDeleted: Boolean(row.source_account_deleted),
    automationDetailId: asNullableNumber(row.automation_detail_id),
    automationId: asNullableNumber(row.automation_id),
    automationName: asNullableString(row.automation_name),
    automationDetailStatus: asNullableString(row.automation_detail_status),
    sourceCampaignId: asNullableNumber(row.source_campaign_id),
    sourceCampaignName: asNullableString(row.source_campaign_name),
    targetCampaignId: asNullableNumber(row.target_campaign_id),
    targetCampaignName: asNullableString(row.target_campaign_name),
    sourceNameSnapshot: asNullableString(row.source_name_snapshot),
    relationshipKind: asNullableString(row.relationship_kind) as DataProvenance['relationshipKind'],
    dataTypeCategoryItemId: asNullableNumber(row.data_type_category_item_id),
    dataTypeCode: asNullableString(row.data_type_code) as DataProvenance['dataTypeCode'],
    dataTypeName: asNullableString(row.data_type_name),
    isCurrent: row.is_current !== false,
    createdAt: asNullableString(row.created_at) ?? undefined,
    updatedAt: asNullableString(row.updated_at) ?? undefined
  }
}

export function mapDataGroupMember(row: DbRow): DataGroupMember {
  const provenanceRows = Array.isArray(row.provenance) ? row.provenance as DbRow[] : []
  const datasetIds = Array.isArray(row.dataset_ids)
    ? row.dataset_ids.map(value => asNumber(value)).filter(value => value > 0)
    : []
  const datasetNames = Array.isArray(row.dataset_names)
    ? row.dataset_names.map(value => asString(value)).filter(Boolean)
    : []
  return {
    facebookGroupMetadata: row.facebook_group_metadata && isFacebookGroupTarget({
      dataTypeCode: asNullableString(row.data_type_code), groupDataTypeCode: asNullableString(row.group_data_type_code),
      contactType: asNullableString(row.contact_type), flatformType: asNullableString(row.flatform_type),
      uid: asNullableString(row.uid), url: asNullableString(row.url)
    }) ? normalizeFacebookGroupMetadata(row.facebook_group_metadata) : undefined,
    id: asNumber(row.id ?? row.membership_id),
    groupId: asNumber(row.group_id),
    contactId: asNumber(row.contact_id),
    zaloName: asNullableString(row.zalo_name),
    displayName: asNullableString(row.display_name),
    zaloFriendStatus: asNullableString(row.zalo_friend_status) as DataGroupMember['zaloFriendStatus'],
    name: asString(row.name),
    uid: asNullableString(row.uid),
    url: asNullableString(row.url),
    phone: asNullableString(row.phone),
    email: asNullableString(row.email),
    info1: asNullableString(row.info1),
    info2: asNullableString(row.info2),
    info3: asNullableString(row.info3),
    info4: asNullableString(row.info4),
    info5: asNullableString(row.info5),
    contactType: asString(row.contact_type, 'campaign_input') as DataGroupMember['contactType'],
    flatformType: asNullableString(row.flatform_type),
    sourceAccountId: asNullableNumber(row.source_account_id ?? row.account_id),
    sourceAccountName: asNullableString(row.source_account_name ?? row.account_name),
    sourceAccountDeleted: Boolean(row.source_account_deleted ?? row.account_is_delete),
    datasetIds,
    datasetNames,
    isFriend: row.is_friend == null ? null : Boolean(row.is_friend),
    isJoined: row.is_joined == null ? null : Boolean(row.is_joined),
    isDelete: Boolean(row.is_delete),
    changeRevision: asNumber(row.change_revision),
    primaryOriginId: asNullableNumber(row.primary_origin_id),
    sourceCategoryItemId: asNullableNumber(row.source_category_item_id),
    sourceCode: asNullableString(row.source_code) as DataGroupMember['sourceCode'],
    sourceName: asNullableString(row.source_name),
    sourceAutomationId: asNullableNumber(row.source_automation_id),
    sourceAutomationName: asNullableString(row.source_automation_name),
    dataTypeCategoryItemId: asNullableNumber(row.data_type_category_item_id),
    dataTypeCode: asNullableString(row.data_type_code) as DataGroupMember['dataTypeCode'],
    dataTypeName: asNullableString(row.data_type_name),
    groupDataTypeCategoryItemId: asNullableNumber(row.group_data_type_category_item_id),
    groupDataTypeCode: asNullableString(row.group_data_type_code) as DataGroupMember['groupDataTypeCode'],
    groupDataTypeName: asNullableString(row.group_data_type_name),
    provenance: provenanceRows.map(mapProvenance),
    createdAt: asNullableString(row.created_at) ?? undefined,
    updatedAt: asNullableString(row.updated_at) ?? undefined
  }
}

function mapDataGroupDataset(row: DbRow): DataGroupDataset {
  return {
    id: asNumber(row.id),
    groupId: asNullableNumber(row.group_id),
    name: asString(row.name),
    link: asNullableString(row.link),
    description: asNullableString(row.description),
    source: asString(row.source, 'upload') as DataGroupDataset['source'],
    accountId: asNullableNumber(row.account_id),
    sourceAccountName: asNullableString(row.source_account_name),
    sourceAccountDeleted: Boolean(row.source_account_deleted),
    flatformType: asString(row.flatform_type),
    contactType: asString(row.contact_type, 'campaign_input') as DataGroupDataset['contactType'],
    scanType: asString(row.scan_type, 'upload') as DataGroupDataset['scanType'],
    sourceKey: asString(row.source_key),
    importSource: asNullableString(row.import_source) as DataGroupDataset['importSource'],
    contactCount: asNumber(row.contact_count),
    dataTypeCategoryItemId: asNullableNumber(row.data_type_category_item_id),
    dataTypeCode: asNullableString(row.data_type_code) as DataGroupDataset['dataTypeCode'],
    dataTypeName: asNullableString(row.data_type_name),
    isDelete: Boolean(row.is_delete),
    createdAt: asNullableString(row.created_at) ?? undefined,
    updatedAt: asNullableString(row.updated_at) ?? undefined
  }
}

function mapSource(row: DbRow): CampaignDataGroupSource {
  return {
    id: asNumber(row.id),
    campaignId: asNumber(row.campaign_id),
    groupId: asNumber(row.group_id),
    baselineRevision: asNumber(row.baseline_revision),
    status: asString(row.status, 'baselining') as CampaignDataGroupSource['status'],
    startedAt: asNullableString(row.started_at),
    stoppedAt: asNullableString(row.stopped_at),
    stopReason: asNullableString(row.stop_reason),
    lastIngestAt: asNullableString(row.last_ingest_at),
    syncEndDate: asNullableString(row.sync_end_date),
    syncOnce: row.sync_once === true,
    createdAt: asNullableString(row.created_at) ?? undefined,
    updatedAt: asNullableString(row.updated_at) ?? undefined
  }
}

function identityParams(): {
  p_staff_id: number
  p_organization_id: number
  p_auth_username: string
  p_auth_password: string
} {
  const user = requireCurrentUser()
  const credentials = requireCurrentUserCredentials()
  return {
    p_staff_id: user.staffId,
    p_organization_id: user.organizationId,
    p_auth_username: credentials.username,
    p_auth_password: credentials.password
  }
}

export interface DataGroupRuntimeContext {
  runtimeTarget: 'desktop' | 'server'
  runtimeModeRevision?: string | null
}

function serverRuntimeParams(context: DataGroupRuntimeContext): {
  p_staff_id: number
  p_organization_id: number
  p_expected_mode_revision: string
} {
  const user = requireCurrentUser()
  const runtimeModeRevision = asString(context.runtimeModeRevision).trim()
  if (context.runtimeTarget !== 'server' || !runtimeModeRevision) {
    throw new Error('Thiếu revision xác thực của Zalo Server runtime.')
  }
  return {
    p_staff_id: user.staffId,
    p_organization_id: user.organizationId,
    p_expected_mode_revision: runtimeModeRevision
  }
}

function throwRpcError(prefix: string, error: { message?: string } | null): never {
  const rawMessage = error?.message || 'unknown_error'
  const semanticMessages: Record<string, string> = {
    data_group_bound_account_invalid: 'Tài khoản Zalo không còn khả dụng hoặc không thuộc nhóm của bạn.',
    data_group_bound_type_invalid: 'Chỉ nhóm Zalo User theo UID hoặc Zalo Group/link được gắn tài khoản.',
    data_group_bound_members_mismatch: 'Nhóm còn data khác tài khoản hoặc chưa có tài khoản. Hãy chuyển/gỡ các data này trước khi lưu.',
    data_group_bound_source_mismatch: 'Data hoặc nguồn tự động không thuộc tài khoản Zalo đã gắn với nhóm.',
    data_group_bound_rule_mismatch: 'Điều kiện động có tài khoản, tag hoặc group không phù hợp. Hãy sửa hoặc gỡ điều kiện này trước.',
    data_group_bound_source_unknown: 'Chưa xác định được tài khoản nguồn của nhóm. Hãy kiểm tra nguồn data trước khi gắn tài khoản.',
    invalid_data_type_category_item: 'Loại data không hợp lệ hoặc đã ngừng sử dụng.',
    invalid_data_type_category_context: 'Loại data không thuộc danh mục Loại dữ liệu.',
    data_group_ingest_semantic_type_mismatch: 'Data thêm vào không đúng loại của nhóm.',
    data_group_origin_semantic_type_mismatch: 'Nguồn data không đúng loại của nhóm.',
    data_group_dataset_semantic_type_mismatch: 'Danh sách data không đúng loại của nhóm.',
    data_group_members_semantic_type_mismatch: 'Nhóm đang có data không phù hợp với loại muốn đổi.',
    dataset_auto_data_group_type_read_only: 'Loại của nhóm tự sinh được quản lý theo danh sách data và không thể sửa thủ công.',
    data_group_campaign_semantic_type_incompatible: 'Nhóm data không tương thích với loại dữ liệu của chiến dịch.',
    automation_data_group_semantic_type_mismatch: 'Nhóm data không đúng loại dữ liệu của tự động hóa.',
    zalo_add_group_member_upload_requires_phone: 'Upload trực tiếp cho chiến dịch thêm thành viên Zalo chỉ nhận số điện thoại.',
    facebook_comment_seeding_upload_must_be_unrestricted: 'Upload cho comment seeding phải dùng nhóm Mọi loại dữ liệu.',
    data_group_upload_session_not_found: 'Không tìm thấy phiên nhập file. Vui lòng nhập lại file.',
    data_group_upload_session_closed: 'File này đã được nhập lại ở nơi khác hoặc phiên nhập đã hết hạn. Vui lòng nhập lại file.',
    data_group_upload_part_conflict: 'Phần dữ liệu gửi lên không khớp phần đã nhận. Vui lòng nhập lại file.',
    data_group_upload_incomplete: 'Chưa nhận đủ dữ liệu của file, vui lòng thử lại.'
  }
  if (rawMessage.includes('data_group_bound_members_mismatch:')) {
    const count = rawMessage.match(/data_group_bound_members_mismatch:(\d+)/)?.[1]
    throw new Error(`Nhóm còn ${count || ''} data khác tài khoản hoặc chưa có tài khoản. Hãy chuyển/gỡ các data này trước khi lưu.`)
  }
  const matchedCode = Object.keys(semanticMessages).find(code => rawMessage.includes(code))
  throw new Error(matchedCode ? semanticMessages[matchedCode] : `${prefix}: ${rawMessage}`)
}

export async function listDataGroups(query: DataGroupListQuery = {}): Promise<DataGroupListResult> {
  const data = await invokeGroupSharing('data_groups', query)
  const rows = unwrapRpcRows(data)
  return {
    groups: rows.map(mapDataGroup),
    total: rows.length > 0 ? asNumber(rows[0].total_count, rows.length) : 0
  }
}

export async function listDataTypeCategoryItems(): Promise<DataTypeCategoryItem[]> {
  const { data, error } = await client()
    .from('category_item')
    .select('id, code, name, sort_order, is_active, category_type!inner(namespace, code, managed_by, is_active)')
    .eq('category_type.namespace', 'common')
    .eq('category_type.code', 'data_type')
    .eq('category_type.managed_by', 'system')
    .eq('category_type.is_active', true)
    .eq('managed_by', 'system')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
  if (error) throwRpcError('Failed to list data type categories', error)
  return (data || []).map((row: DbRow) => ({
    id: asNumber(row.id),
    code: asString(row.code) as DataTypeCategoryItem['code'],
    name: asString(row.name),
    sortOrder: asNumber(row.sort_order),
    isActive: row.is_active !== false
  }))
}

export async function createDataGroup(request: CreateDataGroupRequest): Promise<DataGroup> {
  const { data, error } = await client().rpc('aka_agent_create_data_group_v2', {
    ...identityParams(),
    p_name: request.name,
    p_bound_zalo_account_id: request.boundZaloAccountId ?? null,
    p_color: request.color || null,
    p_request_id: request.requestId || null,
    p_data_type_category_item_id: request.dataTypeCategoryItemId ?? null
  })
  if (error) throwRpcError('Failed to create data group', error)
  return mapDataGroup(unwrapRpcRow(data))
}

export async function getDataGroupAccountOptions(query: DataGroupAccountOptionsQuery): Promise<DataGroupAccountOption[]> {
  const { data, error } = await client().rpc('aka_agent_get_data_group_account_options', {
    ...identityParams(),
    p_group_id: query.groupId ?? null,
    p_data_type_category_item_id: query.dataTypeCategoryItemId
  })
  if (error) throwRpcError('Failed to load Data Group account options', error)
  const reasons: Record<string, string> = {
    data_group_bound_type_invalid: 'Loại data không hỗ trợ gắn tài khoản Zalo',
    data_group_bound_account_invalid: 'Tài khoản đã xoá hoặc không còn quyền sử dụng',
    data_group_bound_source_unknown: 'Chưa xác định được tài khoản nguồn của nhóm',
    data_group_bound_source_mismatch: 'Không khớp tài khoản của nguồn data hoặc tự động hoá',
    data_group_bound_rule_mismatch: 'Không khớp tài khoản, tag hoặc group trong bộ lọc động'
  }
  return unwrapRpcRows(data).map(row => {
    const reason = asNullableString(row.reason)
    const mismatchCount = reason?.match(/^data_group_bound_members_mismatch:(\d+)$/)?.[1]
    return {
      accountId: asNullableNumber(row.account_id),
      accountName: asString(row.account_name),
      disabledReason: mismatchCount
        ? `Có ${mismatchCount} data khác tài khoản hoặc chưa có tài khoản`
        : reason ? reasons[reason] || 'Không phù hợp với dữ liệu hoặc cấu hình hiện tại của nhóm' : null
    }
  })
}

export async function updateDataGroup(request: UpdateDataGroupRequest): Promise<DataGroup> {
  const { data, error } = await client().rpc('aka_agent_update_data_group_v2', {
    ...identityParams(),
    p_group_id: request.groupId,
    p_bound_zalo_account_id: request.boundZaloAccountId ?? null,
    p_update_bound_account: Object.prototype.hasOwnProperty.call(request, 'boundZaloAccountId'),
    p_name: request.name ?? null,
    p_color: request.color ?? null,
    p_sort_order: request.sortOrder ?? null,
    p_data_type_category_item_id: request.dataTypeCategoryItemId ?? null,
    p_update_data_type: Object.prototype.hasOwnProperty.call(request, 'dataTypeCategoryItemId')
  })
  if (error) throwRpcError('Failed to update data group', error)
  return mapDataGroup(unwrapRpcRow(data))
}

export async function deleteDataGroup(
  groupId: number,
  requestId: string,
  detachAutomations = true
): Promise<DataGroupMutationResult> {
  const { data, error } = await client().rpc('aka_agent_delete_data_group_with_options', {
    ...identityParams(),
    p_group_id: groupId,
    p_request_id: requestId,
    p_detach_automations: detachAutomations
  })
  if (error) throwRpcError('Failed to delete data group', error)
  const row = unwrapRpcRow(data)
  return {
    success: row.success !== false,
    count: asNumber(row.count),
    groupRevision: asNullableNumber(row.group_revision) ?? undefined,
    detachedAutomationCount: asNullableNumber(row.detached_automation_count) ?? undefined
  }
}

export async function duplicateDataGroup(
  groupId: number,
  name: string | null,
  requestId: string
): Promise<DataGroup> {
  const sharing = await invokeGroupSharing<GroupSharing>('get', { kind: 'data', groupId })
  if (sharing.access.role === 'shared') {
    const copied = await invokeGroupSharing<{ groupId: number }>('copy', { kind: 'data', groupId, name, requestId })
    const { data, error } = await client().from('auto_account_contact_groups').select('*').eq('id', copied.groupId).eq('staff_id', requireCurrentUser().staffId).single()
    if (error) throwRpcError('Không thể đọc nhóm vừa sao chép', error)
    return mapDataGroup(data)
  }
  const { data, error } = await client().rpc('aka_agent_duplicate_data_group', {
    ...identityParams(),
    p_group_id: groupId,
    p_name: name,
    p_request_id: requestId
  })
  if (error) throwRpcError('Failed to duplicate data group', error)
  return mapDataGroup(unwrapRpcRow(data))
}

export async function listDataGroupMembers(
  query: DataGroupMemberListQuery
): Promise<DataGroupMemberListResult> {
  const data = await invokeGroupSharing('data_members', { ...query, kind: 'data' })
  const rows = unwrapRpcRows(data)
  if (query.includeFacebookGroupMetadata && rows.some(row => !Object.hasOwn(row, 'facebook_group_metadata'))) {
    throw new Error('Backend xuất thông tin nhóm Facebook chưa được cập nhật.')
  }
  return {
    members: rows.map(mapDataGroupMember),
    total: rows.length > 0 ? asNumber(rows[0].total_count, rows.length) : 0
  }
}

export async function listDataGroupMemberIds(
  query: DataGroupMemberListQuery
): Promise<DataGroupMemberIdListResult> {
  const ids: number[] = []
  const pageSize = 500
  let offset = 0
  let total = 0

  while (true) {
    const page = await listDataGroupMembers({
      ...query,
      offset,
      limit: pageSize
    })
    ids.push(...page.members.map(member => member.id))
    total = page.total
    offset += page.members.length
    if (page.members.length === 0 || offset >= total) break
  }

  return { ids, total }
}

export async function listDataGroupDatasets(groupId: number): Promise<DataGroupDataset[]> {
  const data = await invokeGroupSharing('data_datasets', { kind: 'data', groupId })
  return unwrapRpcRows(data).map(mapDataGroupDataset)
}

export async function exportDataGroupMembers(query: DataGroupMemberListQuery): Promise<DataGroupMember[]> {
  const members: DataGroupMember[] = []
  const pageSize = 500
  let offset = 0
  while (true) {
    const page = await listDataGroupMembers({ ...query, includeFacebookGroupMetadata: true, offset, limit: pageSize })
    members.push(...page.members)
    offset += page.members.length
    if (page.members.length === 0 || offset >= page.total) break
  }
  return members
}

export async function ingestDataGroup(request: DataGroupIngestRequest): Promise<DataGroupIngestResult> {
  const rows = request.rows.map(row => ({
    contact_id: row.contactId ?? null,
    source_account_id: row.sourceAccountId ?? request.sourceAccountId ?? null,
    relationship_kind: row.relationshipKind ?? null,
    contact_type: row.contactType ?? null,
    flatform_type: row.flatformType ?? null,
    name: row.name ?? null,
    uid: row.uid ?? null,
    url: row.url ?? null,
    phone: row.phone ?? null,
    email: row.email ?? null,
    info1: row.info1 ?? null,
    info2: row.info2 ?? null,
    info3: row.info3 ?? null,
    info4: row.info4 ?? null,
    info5: row.info5 ?? null,
    extra_data: row.extraData || {}
  }))
  const params = {
    ...identityParams(),
    p_group_id: request.groupId,
    p_kind: request.kind,
    p_dataset_id: request.datasetId ?? null,
    p_dataset_name: request.datasetName ?? null,
    p_import_source: request.importSource ?? null,
    p_source_account_id: request.sourceAccountId ?? null,
    p_source_name: request.sourceName ?? null,
    p_data_type_category_item_id: request.dataTypeCategoryItemId ?? null
  }
  const payloadHash = request.payloadHash ?? null
  // Một chỗ chung cho mọi đường thêm data vào nhóm (quét, thủ công, kiểm tra SĐT, danh bạ, chiến dịch tìm data).
  // Hàm DB đẩy từng dòng vào mọi chiến dịch đang bật "nhận data mới từ nhóm" trong một giao dịch trần 60 giây,
  // nên kiểu nạp cộng dồn được chia lô; DB (V483) báo PT413 kèm ước tính khi một lần gửi chắc chắn quá trần.
  // 'upload' là ảnh chụp toàn bộ file (chia kiểu cộng dồn thì lần sau gỡ data của lần trước): file lớn đi phiên
  // nhập nhiều phần của DB V485 (append chỉ cộng thêm, finish chốt ảnh chụp một lần); DB chưa có V485 thì gửi một lần.
  try {
    if (request.kind === 'upload' && params.p_dataset_id === null) {
      const identity = identityParams()
      return await runDataGroupUpload<DbRow, DataGroupIngestResult>({
        rows,
        single: async all => {
          const { data, error } = await client().rpc('aka_agent_ingest_data_group', {
            ...params,
            p_request_id: request.requestId,
            p_rows: all,
            p_payload_hash: payloadHash
          })
          if (error) throw error
          return mapIngestResult(unwrapRpcRow(data), request.requestId, request.groupId)
        },
        begin: async totalRows => {
          const { data, error } = await client().rpc('aka_agent_begin_data_group_upload', {
            ...identity,
            p_request_id: request.requestId,
            p_group_id: request.groupId,
            p_dataset_name: params.p_dataset_name,
            p_import_source: params.p_import_source,
            p_source_account_id: params.p_source_account_id,
            p_source_name: params.p_source_name,
            p_data_type_category_item_id: params.p_data_type_category_item_id,
            p_type_rows: dataGroupUploadTypeRows(rows),
            p_total_rows: totalRows
          })
          if (error) throw error
          return data
        },
        append: async call => {
          const { data, error } = await client().rpc('aka_agent_append_data_group_upload', {
            ...identity,
            p_session_id: call.sessionId,
            p_part_offset: call.offset,
            p_rows: call.rows,
            p_payload_hash: payloadHash ? `${payloadHash}:${call.offset}+${call.rows.length}` : null
          })
          if (error) throw error
          return data
        },
        finish: async sessionId => {
          const { data, error } = await client().rpc('aka_agent_finish_data_group_upload', {
            ...identity,
            p_session_id: sessionId
          })
          if (error) throw error
          return mapIngestResult(unwrapRpcRow(data), request.requestId, request.groupId)
        }
      })
    }
    return await runChunkedDataGroupIngest<DbRow, DataGroupIngestResult>({
      kind: request.kind,
      rows,
      requestId: request.requestId,
      invoke: async call => {
        const { data, error } = await client().rpc('aka_agent_ingest_data_group', {
          ...params,
          p_request_id: call.requestId,
          p_rows: call.rows,
          p_payload_hash: call.chunked && payloadHash ? `${payloadHash}:${call.offset}+${call.rows.length}` : payloadHash
        })
        if (error) throw error
        return mapIngestResult(unwrapRpcRow(data), call.requestId, request.groupId)
      },
      merge: parts => mergeDataGroupIngestResults(parts, request.requestId)
    })
  } catch (error) {
    throwIngestError(error)
  }
}

function mapIngestResult(row: DbRow, requestId: string, groupId: number): DataGroupIngestResult {
  return {
    requestId: asString(row.request_id, requestId),
    batchId: asNullableNumber(row.batch_id),
    groupId: asNumber(row.group_id, groupId),
    groupRevision: asNumber(row.group_revision),
    insertedMembershipCount: asNumber(row.inserted_membership_count),
    reactivatedMembershipCount: asNumber(row.reactivated_membership_count),
    alreadyMemberCount: asNumber(row.already_member_count),
    insertedInputCount: asNumber(row.inserted_input_count),
    alreadySeenInputCount: asNumber(row.already_seen_input_count),
    incompatibleCount: asNumber(row.incompatible_count),
    conflictCount: asNumber(row.conflict_count),
    invalidCount: asNumber(row.invalid_count),
    conflicts: Array.isArray(row.conflicts) ? row.conflicts as DataGroupIngestResult['conflicts'] : []
  }
}

/** Hết 60 giây/chặn sớm thành câu tiếng Việt; dừng giữa chừng thì báo số dòng đã lưu (thử lại chỉ thêm phần còn lại). */
function throwIngestError(error: unknown): never {
  const root = dataGroupIngestRootError(error)
  const note = dataGroupIngestProgressNote(error)
  const timeoutMessage = dataGroupIngestTimeoutMessage(root)
  if (timeoutMessage) throw new Error(`${note}${timeoutMessage}`)
  const rpcError = root && typeof root === 'object' ? root as { message?: string } : { message: String(root ?? '') }
  try {
    throwRpcError('Failed to ingest data group', rpcError)
  } catch (mapped) {
    if (!note) throw mapped
    throw new Error(`${note}${mapped instanceof Error ? mapped.message : String(mapped)}`)
  }
}

async function mutateMembers(
  rpcName: string,
  request: DataGroupMemberMutationRequest,
  extra: DbRow = {}
): Promise<DataGroupMutationResult> {
  const { data, error } = await client().rpc(rpcName, {
    ...identityParams(),
    p_request_id: request.requestId,
    p_group_id: request.groupId,
    p_membership_ids: request.membershipIds,
    ...extra
  })
  if (error) throwRpcError(`Failed to mutate data group members (${rpcName})`, error)
  const row = unwrapRpcRow(data)
  return {
    success: row.success !== false,
    count: asNumber(row.count),
    groupRevision: asNullableNumber(row.group_revision) ?? undefined
  }
}

export function removeDataGroupMembers(request: DataGroupMemberMutationRequest): Promise<DataGroupMutationResult> {
  return mutateMembers('aka_agent_remove_data_group_members', request)
}

export function moveDataGroupMembers(request: MoveDataGroupMembersRequest): Promise<DataGroupMutationResult> {
  return mutateMembers('aka_agent_move_data_group_members', request, {
    p_target_group_id: request.targetGroupId
  })
}

export async function bindCampaignDataGroupSource(
  request: BindCampaignDataGroupSourceRequest
): Promise<CampaignDataGroupSource> {
  const { data, error } = await client().rpc('aka_agent_bind_campaign_data_group_source', {
    ...identityParams(),
    p_request_id: request.requestId,
    p_campaign_id: request.campaignId,
    p_group_id: request.groupId,
    p_bundle_id: request.bundleId ?? null
  })
  if (error) throwRpcError('Failed to bind campaign data group source', error)
  return mapSource(unwrapRpcRow(data))
}

export async function previewDataGroupCampaignTargets(
  request: DataGroupCampaignTargetPreviewRequest
): Promise<DataGroupCampaignTargetPreview[]> {
  const { data, error } = await client().rpc('aka_agent_preview_data_group_campaign_targets', {
    ...identityParams(),
    p_group_id: request.groupId,
    p_action_id: request.actionId,
    p_account_ids: request.accountIds
  })
  if (error) throwRpcError('Failed to preview campaign data group targets', error)
  return unwrapRpcRows(data).map(row => ({
    accountId: asNumber(row.account_id),
    activeMembershipCount: asNumber(row.active_membership_count),
    compatibleMembershipCount: asNumber(row.compatible_membership_count),
    validTargetCount: asNumber(row.valid_target_count),
    incompatibleMembershipCount: asNumber(row.incompatible_membership_count),
    duplicateTargetCount: asNumber(row.duplicate_target_count)
  }))
}

export async function snapshotDataGroupToCampaign(
  request: SnapshotDataGroupToCampaignRequest
): Promise<SnapshotDataGroupToCampaignResult> {
  const { data, error } = await client().rpc('aka_agent_snapshot_data_group_to_direct_campaign', {
    ...identityParams(),
    p_request_id: request.requestId,
    p_campaign_id: request.campaignId,
    p_group_id: request.groupId,
    p_campaign_schedule: request.campaignSchedule,
    p_campaign_status: request.campaignStatus
  })
  if (error) throwRpcError('Failed to snapshot data group into campaign', error)
  const row = unwrapRpcRow(data)
  return {
    requestId: asString(row.request_id, request.requestId),
    campaignId: asNumber(row.campaign_id, request.campaignId),
    groupId: asNumber(row.group_id, request.groupId),
    groupRevision: asNumber(row.group_revision),
    activeMembershipCount: asNumber(row.active_membership_count),
    insertedCount: asNumber(row.inserted_count ?? row.inserted_input_count),
    alreadySeenCount: asNumber(row.already_seen_count ?? row.already_seen_input_count),
    incompatibleCount: asNumber(row.incompatible_count),
    conflictCount: asNumber(row.conflict_count)
  }
}

export async function preflightCampaignDataGroupChange(
  campaignId: number,
  groupId: number
): Promise<CampaignDataGroupChangePreflight> {
  const { data, error } = await client().rpc('aka_agent_preflight_campaign_data_group_change', {
    ...identityParams(),
    p_campaign_id: campaignId,
    p_group_id: groupId
  })
  if (error) throwRpcError('Failed to preflight campaign data-group change', error)
  const row = unwrapRpcRow(data)
  return {
    allowed: row.allowed === true,
    reason: asString(row.reason, row.allowed === true ? 'allowed' : 'not_allowed'),
    canonicalCount: asNumber(row.canonical_count)
  }
}

export async function getDataGroupLatestIngestStats(groupId: number): Promise<DataGroupLatestIngestStats> {
  const { data, error } = await client().rpc('aka_agent_get_data_group_latest_ingest_stats', {
    ...identityParams(),
    p_group_id: groupId
  })
  if (error) throwRpcError('Failed to get latest data-group ingest stats', error)
  const row = unwrapRpcRow(data)
  const latestResult = row.latest_result && typeof row.latest_result === 'object' && !Array.isArray(row.latest_result)
    ? row.latest_result as Record<string, unknown>
    : {}
  return {
    groupId: asNumber(row.group_id, groupId),
    groupRevision: asNumber(row.group_revision),
    activeMembershipCount: asNumber(row.active_membership_count),
    uniqueCompatibleTargetCount: asNumber(row.unique_compatible_target_count),
    campaignInputCount: asNumber(row.campaign_input_count),
    latestBatchId: asNullableNumber(row.latest_batch_id),
    latestRequestId: asNullableString(row.latest_request_id),
    latestKind: asNullableString(row.latest_kind) as DataGroupLatestIngestStats['latestKind'],
    latestSourceName: asNullableString(row.latest_source_name),
    latestBatchStatus: asNullableString(row.latest_batch_status),
    latestResult,
    insertedMembershipCount: asNumber(row.inserted_membership_count),
    reactivatedMembershipCount: asNumber(row.reactivated_membership_count),
    alreadyMemberCount: asNumber(row.already_member_count),
    removedMembershipCount: asNumber(row.removed_membership_count),
    insertedInputCount: asNumber(row.inserted_input_count),
    alreadySeenInputCount: asNumber(row.already_seen_input_count),
    incompatibleCount: asNumber(row.incompatible_count),
    conflictCount: asNumber(row.conflict_count),
    invalidCount: asNumber(row.invalid_count),
    baseliningSourceCount: asNumber(row.baselining_source_count),
    activeSourceCount: asNumber(row.active_source_count),
    stoppedSourceCount: asNumber(row.stopped_source_count),
    latestBatchCreatedAt: asNullableString(row.latest_batch_created_at),
    latestBatchUpdatedAt: asNullableString(row.latest_batch_updated_at)
  }
}

function mapPanelBreakdown(row: DbRow): DataGroupPanelBreakdownItem {
  return {
    count: asNumber(row.count),
    name: asString(row.name ?? row.kind, 'Chưa xác định'),
    code: asNullableString(row.code),
    kind: asNullableString(row.kind) as DataGroupPanelBreakdownItem['kind'],
    dataTypeCategoryItemId: asNullableNumber(row.data_type_category_item_id),
    accountId: asNullableNumber(row.account_id),
    isDelete: row.is_delete === true
  }
}

function mapPanelCampaign(row: DbRow): DataGroupPanelCampaign {
  return {
    id: asNumber(row.id),
    name: asString(row.name, 'Chiến dịch'),
    actionId: asNullableString(row.action_id),
    actionName: asString(row.action_name, '—'),
    accountId: asNullableNumber(row.account_id),
    accountName: asString(row.account_name, '—'),
    status: asString(row.status),
    schedule: asNullableString(row.schedule),
    originalSchedule: asNullableString(row.original_schedule),
    scheduleType: asNullableString(row.schedule_type),
    scheduleDays: asNullableString(row.schedule_days),
    scheduleWeekDays: asNullableString(row.schedule_week_days),
    lastRunAt: asNullableString(row.last_run_at),
    completedAt: asNullableString(row.completed_at),
    createdAt: asNullableString(row.created_at),
    updatedAt: asNullableString(row.updated_at),
    dailyLimit: asNullableNumber(row.daily_limit),
    sourceStatus: asNullableString(row.source_status) as DataGroupPanelCampaign['sourceStatus'],
    inputTotal: asNumber(row.input_total),
    inputCompleted: asNumber(row.input_completed),
    inputFailed: asNumber(row.input_failed),
    successCount: asNumber(row.success_count),
    failureCount: asNumber(row.failure_count),
    errorCount: asNumber(row.error_count),
    runCount: asNumber(row.run_count)
  }
}

function mapDynamicFilterCatalogItems(value: unknown): DataGroupDynamicFilterCatalogItem[] {
  return asObjectArray(value).map(row => ({
    id: asNumber(row.id),
    code: asString(row.code),
    name: asString(row.name),
    description: asNullableString(row.description),
    sortOrder: asNumber(row.sort_order),
    metadata: asObject(row.metadata)
  }))
}

function mapDynamicFilterRule(row: DbRow): DataGroupDynamicFilterRule {
  return {
    id: asNullableNumber(row.id) ?? undefined,
    scopeCode: asString(row.scope_code, 'enter') as DataGroupDynamicFilterRule['scopeCode'],
    joinCode: asString(row.join_code, 'and') as DataGroupDynamicFilterRule['joinCode'],
    fieldCode: asString(row.field_code, 'zalo_tag') as DataGroupDynamicFilterRule['fieldCode'],
    operatorCode: asString(row.operator_code, 'contains') as DataGroupDynamicFilterRule['operatorCode'],
    accountId: asNullableNumber(row.account_id),
    sortOrder: asNumber(row.sort_order),
    valueKeys: Array.isArray(row.value_keys) ? row.value_keys.map(value => asString(value)).filter(Boolean) : [],
    valueLabels: Array.isArray(row.value_labels) ? row.value_labels.map(value => asString(value)).filter(Boolean) : []
  }
}

function mapDynamicFilterConfig(payloadValue: unknown, groupId: number): DataGroupDynamicFilterConfig {
  const payload = asObject(payloadValue)
  const filter = asObject(payload.filter)
  const catalog = asObject(payload.catalog)
  return {
    id: asNullableNumber(filter.id),
    groupId: asNumber(filter.group_id, groupId),
    boundZaloAccountId: asNullableNumber(filter.bound_zalo_account_id),
    isEnabled: filter.is_enabled === true,
    revision: asNumber(filter.revision),
    evaluationIntervalMinutes: asNumber(filter.evaluation_interval_minutes, 15),
    lastEvaluatedAt: asNullableString(filter.last_evaluated_at),
    nextEvaluationAt: asNullableString(filter.next_evaluation_at),
    matchedCount: asNumber(filter.matched_count),
    lastEnteredCount: asNumber(filter.last_entered_count),
    lastExitedCount: asNumber(filter.last_exited_count),
    queueCount: asNumber(payload.queue_count),
    rules: asObjectArray(payload.rules).map(mapDynamicFilterRule),
    catalog: {
      scopes: mapDynamicFilterCatalogItems(catalog.scopes),
      joins: mapDynamicFilterCatalogItems(catalog.joins),
      operators: mapDynamicFilterCatalogItems(catalog.operators),
      fields: mapDynamicFilterCatalogItems(catalog.fields)
    },
    accounts: asObjectArray(payload.accounts).map(row => ({
      id: asNumber(row.id),
      name: asString(row.name, 'Tài khoản Zalo'),
      isDelete: row.is_delete === true
    })),
    values: asObjectArray(payload.values).map(row => ({
      key: asString(row.key),
      label: asString(row.label),
      fieldCode: asString(row.field_code) as DataGroupDynamicFilterConfig['values'][number]['fieldCode'],
      accountId: asNullableNumber(row.account_id),
      accountName: asNullableString(row.account_name),
      secondaryLabel: asNullableString(row.secondary_label)
    }))
  }
}

export async function getDataGroupPanel(groupId: number): Promise<DataGroupPanelData> {
  const data = await invokeGroupSharing('data_panel', { kind: 'data', groupId })

  const payload = unwrapRpcRow(data)
  const group = asObject(payload.group)
  const summary = asObject(payload.summary)
  const quality = asObject(payload.quality)
  const tags: DataGroupPanelTag[] = asObjectArray(payload.tags).map(row => ({
    id: asNumber(row.id),
    name: asString(row.name, 'Nhãn'),
    color: asNullableString(row.color),
    count: asNumber(row.count)
  }))
  const history: DataGroupPanelHistoryItem[] = asObjectArray(payload.history).map(row => ({
    id: asNumber(row.id),
    operation: asString(row.operation),
    kind: asString(row.kind, 'legacy_unknown'),
    sourceName: asNullableString(row.source_name),
    status: asString(row.status),
    result: asObject(row.result),
    isTargetGroup: row.is_target_group === true,
    createdAt: asNullableString(row.created_at),
    updatedAt: asNullableString(row.updated_at)
  }))

  return {
    group: {
      id: asNumber(group.id, groupId),
      name: asString(group.name),
      color: asString(group.color, '#6366f1'),
      note: asNullableString(group.note),
      creatorName: asString(group.creator_name, '—'),
      dataTypeCategoryItemId: asNullableNumber(group.data_type_category_item_id),
      dataTypeCode: asNullableString(group.data_type_code) as DataGroupPanelData['group']['dataTypeCode'],
      dataTypeName: asString(group.data_type_name, 'Mọi loại dữ liệu'),
      datasetSyncMode: asString(group.dataset_sync_mode, 'manual') as DataGroupPanelData['group']['datasetSyncMode'],
      revision: asNumber(group.revision),
      createdAt: asNullableString(group.created_at),
      updatedAt: asNullableString(group.updated_at),
      latestDataAddedAt: asNullableString(group.latest_data_added_at)
    },
    summary: {
      externalSyncSourceCount: asNumber(summary.external_sync_source_count),
      activeMembershipCount: asNumber(summary.active_membership_count),
      uniqueTargetCount: asNumber(summary.unique_target_count),
      duplicateCount: asNumber(summary.duplicate_count),
      campaignInputCount: asNumber(summary.campaign_input_count),
      campaignCount: asNumber(summary.campaign_count),
      activeCampaignCount: asNumber(summary.active_campaign_count),
      runCount: asNumber(summary.run_count)
    },
    quality: {
      withLinkCount: asNumber(quality.with_link_count),
      withPhoneCount: asNumber(quality.with_phone_count),
      withUidCount: asNumber(quality.with_uid_count),
      duplicateCount: asNumber(quality.duplicate_count)
    },
    sourceBreakdown: asObjectArray(payload.source_breakdown).map(mapPanelBreakdown),
    dataTypeBreakdown: asObjectArray(payload.data_type_breakdown).map(mapPanelBreakdown),
    accountBreakdown: asObjectArray(payload.account_breakdown).map(mapPanelBreakdown),
    tags,
    history,
    campaigns: asObjectArray(payload.campaigns).map(mapPanelCampaign)
  }
}

export async function updateDataGroupNote(groupId: number, note: string | null): Promise<DataGroupNoteUpdateResult> {
  const credentials = requireCurrentUserCredentials()
  const user = requireCurrentUser()
  const { data, error } = await client().rpc('aka_agent_update_data_group_note', {
    p_staff_id: user.staffId,
    p_organization_id: user.organizationId,
    p_group_id: groupId,
    p_note: note,
    p_auth_username: credentials.username,
    p_auth_password: credentials.password
  })
  if (error) throwRpcError('Failed to update Data Group note', error)
  const row = unwrapRpcRow(data)
  return {
    groupId: asNumber(row.group_id, groupId),
    note: asNullableString(row.note),
    updatedAt: asNullableString(row.updated_at)
  }
}

export async function getDataGroupDynamicFilter(groupId: number): Promise<DataGroupDynamicFilterConfig> {
  const { data, error } = await client().rpc('aka_agent_get_data_group_dynamic_filter', {
    ...identityParams(),
    p_group_id: groupId
  })
  if (error) throwRpcError('Failed to get Data Group dynamic filter', error)
  return mapDynamicFilterConfig(unwrapRpcRow(data), groupId)
}

export async function saveDataGroupDynamicFilter(
  request: SaveDataGroupDynamicFilterRequest
): Promise<DataGroupDynamicFilterConfig> {
  const rules = request.rules.map(rule => ({
    scope_code: rule.scopeCode,
    join_code: rule.joinCode,
    field_code: rule.fieldCode,
    operator_code: rule.operatorCode,
    account_id: rule.accountId ?? null,
    sort_order: rule.sortOrder,
    value_keys: rule.valueKeys,
    value_labels: rule.valueLabels
  }))
  const { error } = await client().rpc('aka_agent_save_data_group_dynamic_filter', {
    ...identityParams(),
    p_group_id: request.groupId,
    p_is_enabled: request.isEnabled,
    p_rules: rules
  })
  if (error) throwRpcError('Failed to save Data Group dynamic filter', error)
  return getDataGroupDynamicFilter(request.groupId)
}

export async function createCampaignCreationBundle(
  request: CreateCampaignBundleRequest
): Promise<CampaignCreationBundle> {
  const { data, error } = await client().rpc('aka_agent_create_campaign_creation_bundle', {
    ...identityParams(),
    p_request_id: request.requestId,
    p_expected_campaign_count: request.expectedCampaignCount
  })
  if (error) throwRpcError('Failed to create campaign bundle', error)
  const row = unwrapRpcRow(data)
  return {
    id: asNumber(row.id ?? row.bundle_id),
    requestId: asString(row.request_id, request.requestId),
    status: asString(row.status, 'staged') as CampaignCreationBundle['status'],
    expectedCampaignCount: asNumber(row.expected_campaign_count, request.expectedCampaignCount),
    readyCampaignCount: asNumber(row.ready_campaign_count),
    error: asNullableString(row.error),
    createdAt: asNullableString(row.created_at) ?? undefined,
    updatedAt: asNullableString(row.updated_at) ?? undefined
  }
}

export async function getCampaignDataGroupSource(campaignId: number): Promise<CampaignDataGroupSource | null> {
  const { data, error } = await client().rpc('aka_agent_get_campaign_data_group_source', {
    ...identityParams(),
    p_campaign_id: campaignId
  })
  if (error) throwRpcError('Failed to get campaign data group source', error)
  const row = unwrapRpcRow(data)
  return asNumber(row.id) > 0 ? mapSource(row) : null
}

async function changeSourceState(
  rpcName: string,
  campaignId: number,
  requestId: string,
  reason?: string
): Promise<CampaignDataGroupSource> {
  const { data, error } = await client().rpc(rpcName, {
    ...identityParams(),
    p_campaign_id: campaignId,
    p_request_id: requestId,
    p_reason: reason || null
  })
  if (error) throwRpcError(`Failed to change campaign data group source (${rpcName})`, error)
  return mapSource(unwrapRpcRow(data))
}

export function stopCampaignDataGroupSource(
  campaignId: number,
  requestId: string,
  reason = 'manual_stop'
): Promise<CampaignDataGroupSource> {
  return changeSourceState('aka_agent_stop_campaign_data_group_source', campaignId, requestId, reason)
}

export function reactivateCampaignDataGroupSource(
  campaignId: number,
  requestId: string
): Promise<CampaignDataGroupSource> {
  return changeSourceState('aka_agent_reactivate_campaign_data_group_source', campaignId, requestId)
}

/**
 * V723: đặt / đổi đồng bộ Nhóm data của chiến dịch (ô "Liên tục đồng bộ data mới từ nhóm" + "Ngày kết thúc đồng bộ").
 * DB chưa có hàm (chưa apply V723) thì trả null để nơi gọi chạy như trước; lỗi khác ném câu cho khách.
 */
export async function setCampaignDataGroupSync(
  request: SetCampaignDataGroupSyncRequest
): Promise<CampaignDataGroupSource | null> {
  const { data, error } = await client().rpc('aka_agent_set_campaign_data_group_sync', {
    ...identityParams(),
    p_campaign_id: request.campaignId,
    p_sync_enabled: request.enabled,
    p_sync_end_date: request.enabled ? request.endDate : null,
    p_initial: request.initial,
    p_request_id: request.requestId
  })
  if (error) {
    const raw = `${error.code || ''} ${error.message || ''}`
    if (isDataGroupSyncRpcMissing(raw)) return null
    const message = dataGroupSyncErrorMessage(raw)
    if (message) throw new Error(message)
    throwRpcError('Failed to set campaign data group sync', error)
  }
  return mapSource(unwrapRpcRow(data))
}

export interface FinalizeDataGroupCampaignResult {
  completed: boolean
  status: string
  reason: string
}

export async function finalizeDataGroupCampaign(
  campaignId: number,
  note?: string | null,
  runtimeContext: DataGroupRuntimeContext = { runtimeTarget: 'desktop' }
): Promise<FinalizeDataGroupCampaignResult> {
  const rpcName = runtimeContext.runtimeTarget === 'server'
    ? 'aka_agent_finalize_zalo_server_data_group_campaign'
    : 'aka_agent_finalize_data_group_campaign'
  const params = runtimeContext.runtimeTarget === 'server'
    ? {
        ...serverRuntimeParams(runtimeContext),
        p_campaign_id: campaignId,
        p_note: note ?? null
      }
    : {
        ...identityParams(),
        p_campaign_id: campaignId,
        p_note: note ?? null
      }
  const { data, error } = await client().rpc(rpcName, params)
  if (error) throwRpcError('Failed to finalize data-group campaign', error)
  const row = unwrapRpcRow(data)
  const status = asString(row.status ?? row.campaign_status, 'chờ xử lý')
  return {
    completed: Boolean(row.completed) || status === 'hoàn thành',
    status,
    reason: asString(row.reason, status === 'hoàn thành' ? 'completed' : 'active_source_waiting')
  }
}

export interface FinalizeExpiredDataGroupCampaignResult {
  campaignId: number
  campaignStatus: string
  result: Record<string, unknown>
}

/**
 * Sweep hard-ended subscriptions independently from account/login/runtime
 * eligibility. The RPC owns row locking and the atomic source/input finalizer.
 */
export async function finalizeExpiredDataGroupCampaigns(
  limit = 200,
  runtimeContext: DataGroupRuntimeContext = { runtimeTarget: 'desktop' }
): Promise<FinalizeExpiredDataGroupCampaignResult[]> {
  const normalizedLimit = Math.min(1000, Math.max(1, Math.trunc(limit)))
  const rpcName = runtimeContext.runtimeTarget === 'server'
    ? 'aka_agent_finalize_expired_zalo_server_data_group_campaigns'
    : 'aka_agent_finalize_expired_data_group_campaigns'
  const params = runtimeContext.runtimeTarget === 'server'
    ? {
        ...serverRuntimeParams(runtimeContext),
        p_limit: normalizedLimit
      }
    : {
        ...identityParams(),
        p_limit: normalizedLimit
      }
  const { data, error } = await client().rpc(rpcName, params)
  if (error) throwRpcError('Failed to finalize expired data-group campaigns', error)
  return unwrapRpcRows(data).map(row => ({
    campaignId: asNumber(row.campaign_id),
    campaignStatus: asString(row.campaign_status),
    result: row.result && typeof row.result === 'object' && !Array.isArray(row.result)
      ? row.result as Record<string, unknown>
      : {}
  })).filter(row => row.campaignId > 0)
}
