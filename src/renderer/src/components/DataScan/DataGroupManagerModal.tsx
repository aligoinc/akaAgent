import { ColumnFilterHeader, ColumnFilterBar, useColumnFilters } from '../DataFilters/ColumnFilters'
import RangeSelectBar, { type RangeSelectRange } from '../RangeSelect/RangeSelectBar'
import { RANGE_SELECTION_MAX_ROWS, addRangeToSelection, rangeSelectionMessage, rangeUnselectMessage, removeRangeFromSelection } from '../../../../shared/rangeSelection'
import { appendFacebookGroupExportColumns } from '../../../../shared/facebookGroupExport'
import {
  FIND_DATA_SOURCE_COLUMN_LABEL,
  FIND_DATA_SOURCES_LOOKUP_MAX,
  findDataSourceExcelCells,
  type FindDataSourceSummary
} from '../../../../shared/findDataSources'
import type { FindDataSourcesDetailData, FindDataSourcesMembersData } from '../../../../shared/findDataSourcesDesktop'
import { FindDataSourceCell, FindDataSourcesPanel } from '../FindDataSources/FindDataSourcesPanel'
import { canManageGroup } from '../../../../shared/groupSharing'
import { GroupSharingButton, GroupSharingBadge } from '../DataGroups/GroupSharingPanel'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRightLeft,
  Activity,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  Folder,
  GripVertical,
  History,
  Info,
  Link2,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Palette,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Tag,
  Trash2,
  UserRound,
  Users,
  Zap,
  X
} from 'lucide-react'
import { utils, writeFile } from 'xlsx'
import type {
  AutoAccountContact,
  CampaignImportPlatform,
  ContactDatasetImportSource,
  ContactType,
  DataGroup,
  DataGroupIngestRow,
  DataGroupListQuery,
  DataGroupMember,
  DataGroupMemberListQuery,
  DataGroupMemberStatusFilter,
  DataGroupPanelCampaign,
  DataGroupPanelData,
  DataProvenance
} from '../../../../shared/types'
import { getDataScanActionTypeCode } from '../../../../shared/dataGroupSemantics'
import { DATA_GROUP_TIKTOK_KEYWORD_ACTION, DATA_GROUP_TIKTOK_PERSON_ACTION } from '../../../../shared/campaignImportVerification'
import { useCampaignStore } from '../../stores/campaignStore'
import { useShallow } from 'zustand/react/shallow'
import { useUiStore } from '../../stores/uiStore'
import { createDefaultDataGroupName } from '../../utils/dataGroupNames'
import { isTiktokEnabled } from '../../utils/entitlements'
import {
  createDataGroupRequestId,
  getDataGroupApi,
  type DataGroupElectronAPI
} from '../DataGroups/dataGroupApi'
import DataGroupDynamicFilterPanel from '../DataGroups/DataGroupDynamicFilterPanel'
import DataGroupExternalSyncPanel from '../DataGroups/DataGroupExternalSyncPanel'
import DataGroupFormDialog from '../DataGroups/DataGroupFormDialog'
import DataGroupWorkspace from '../DataGroups/DataGroupWorkspace'
import DataGroupAccountSelect, { useDataGroupAccountOptions } from '../DataGroups/DataGroupAccountSelect'
import CampaignDataUploadModal, {
  type CampaignDataUploadSubmission, type CampaignImportDestination, type CampaignImportDuplicateCheck, type CampaignImportMemberCheck
} from '../CampaignPanels/CampaignDataUploadModal'
import type { DataGroupMatchOptions } from '../CampaignPanels/DataGroupMatchPicker'
import { dataGroupSkippedSummary } from '../../../../shared/dataGroupImport'
import type { DataGroupMatchContactType } from '../../../../shared/dataGroupMemberMatches'
import type { DataScanAction, DataScanSelectionContext } from './DataScanModal'

const LazyDataScanModal = lazy(() => import('./DataScanModal'))

const GROUP_PAGE_SIZE = 50
const MEMBER_PAGE_SIZE = 50
const DEFAULT_GROUP_COLOR = '#6366f1'
const DATA_GROUP_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#64748b']

interface ImportTarget {
  value: string
  label: string
  dataTypeCode: string
  flatformType: string | null
  contactType: ContactType
  importPlatform: CampaignImportPlatform
  actionId: string
}

const IMPORT_TARGETS: ImportTarget[] = [
  { value: 'phone', label: 'Số điện thoại', dataTypeCode: 'phone', flatformType: null, contactType: 'phone', importPlatform: 'zalo', actionId: 'zalo_message_phone' },
  { value: 'email', label: 'Email', dataTypeCode: 'email', flatformType: 'email', contactType: 'email', importPlatform: 'email', actionId: 'email_send' },
  { value: 'facebook_search_keyword', label: 'Facebook · Từ khoá tìm kiếm', dataTypeCode: 'facebook_search_keyword', flatformType: 'facebook', contactType: 'campaign_input', importPlatform: 'facebook', actionId: 'facebook_find_data_search' },
  { value: 'facebook_post_url', label: 'Facebook · Link bài viết', dataTypeCode: 'facebook_post_url', flatformType: 'facebook', contactType: 'campaign_input', importPlatform: 'facebook', actionId: 'facebook_comment_seeding_post' },
  { value: 'facebook_person', label: 'Facebook · User', dataTypeCode: 'facebook_person', flatformType: 'facebook', contactType: 'person', importPlatform: 'facebook', actionId: 'facebook_message_uid' },
  { value: 'facebook_group', label: 'Facebook · Group', dataTypeCode: 'facebook_group', flatformType: 'facebook', contactType: 'group', importPlatform: 'facebook', actionId: 'facebook_join_group' },
  { value: 'facebook_page', label: 'Facebook · Page', dataTypeCode: 'facebook_page', flatformType: 'facebook', contactType: 'page', importPlatform: 'facebook', actionId: 'facebook_message_uid' },
  { value: 'zalo_person_phone', label: 'Zalo · User theo SĐT', dataTypeCode: 'phone', flatformType: 'zalo', contactType: 'phone', importPlatform: 'zalo', actionId: 'zalo_message_phone' },
  { value: 'zalo_person_uid', label: 'Zalo · User theo UID', dataTypeCode: 'zalo_person', flatformType: 'zalo', contactType: 'person', importPlatform: 'zalo', actionId: 'data_group_zalo_person_uid' },
  { value: 'zalo_group', label: 'Zalo · Group/link', dataTypeCode: 'zalo_group', flatformType: 'zalo', contactType: 'group', importPlatform: 'zalo', actionId: 'zalo_join_group_link' },
  { value: 'tiktok_person', label: 'TikTok · Tài khoản', dataTypeCode: 'tiktok_person', flatformType: 'tiktok', contactType: 'person', importPlatform: 'tiktok', actionId: DATA_GROUP_TIKTOK_PERSON_ACTION },
  { value: 'tiktok_search_keyword', label: 'TikTok · Từ khoá', dataTypeCode: 'tiktok_search_keyword', flatformType: 'tiktok', contactType: 'campaign_input', importPlatform: 'tiktok', actionId: DATA_GROUP_TIKTOK_KEYWORD_ACTION }
]

/**
 * Loại data mà hàm đọc V519 đối chiếu được với data đã có trong nhóm: SĐT và danh sách Zalo (UID, link group), như Web.
 * Email, Facebook và dữ liệu đầu vào chiến dịch chưa đối chiếu được.
 */
const MEMBER_MATCH_CONTACT_TYPES: Partial<Record<string, DataGroupMatchContactType>> = {
  phone: 'phone', zalo_person_phone: 'phone', zalo_person_uid: 'person', zalo_group: 'group'
}
const OTHER_GROUPS_PAGE_SIZE = 100
const OTHER_GROUPS_MAX = 500

/**
 * Các nhóm data khác của chính nhân viên, cho hộp "Chọn nhóm data để đối chiếu" của cửa sổ thêm data. Chỉ tải khi mở
 * hộp (danh sách của cửa sổ này là một trang 50 nhóm theo ô tìm); quá 500 nhóm thì báo chưa đủ để hộp không coi "chọn
 * hết" là "tất cả nhóm khác".
 */
async function loadOtherOwnedDataGroups(excludeGroupId: number): Promise<DataGroupMatchOptions> {
  const api = getDataGroupApi()
  if (!api) throw new Error('Không tải được danh sách nhóm data.')
  const groups: DataGroupMatchOptions['groups'] = []
  let total = Number.POSITIVE_INFINITY
  let offset = 0
  while (offset < total && offset < OTHER_GROUPS_MAX) {
    const page = await api.listDataGroups({ ownedOnly: true, offset, limit: OTHER_GROUPS_PAGE_SIZE } as DataGroupListQuery)
    total = page.total
    if (page.groups.length === 0) break
    offset += page.groups.length
    for (const group of page.groups) {
      if (group.id !== excludeGroupId && canManageGroup(group)) groups.push({ id: group.id, name: group.name, memberCount: group.activeMembershipCount })
    }
  }
  return { groups, partial: offset < total }
}

const DATA_GROUP_SCAN_ACTIONS: DataScanAction[] = [
  'facebook_friends',
  'facebook_groups',
  'facebook_pages',
  'facebook_post_commenters',
  'facebook_post_likes',
  'facebook_profile_friends',
  'facebook_group_members',
  'zalo_friends',
  'zalo_groups',
  'zalo_group_members',
  'zalo_remarketing_customers'
]

const STATUS_FILTER_OPTIONS: Array<{ value: DataGroupMemberStatusFilter; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'friend', label: 'Bạn bè' },
  { value: 'stranger', label: 'Người lạ' },
  { value: 'request_sent', label: 'Gửi lời mời kết bạn' },
  { value: 'request_received', label: 'Nhận kết bạn' },
  { value: 'joined', label: 'Đã tham gia' },
  { value: 'not_joined', label: 'Chưa tham gia' }
]

export interface DataGroupManagerModalProps {
  initialAccountId?: number | null
  initialGroupId?: number | null
  initialPlatform?: string
  initialContactType?: ContactType
  lockContext?: boolean
  zaloTagNameById?: Map<string, string>
  akaBizTagNameById?: Map<number, string>
  onGroupsChanged?: () => void | Promise<void>
  onClose: () => void
  selectionMode?: boolean
  onSelectGroup?: (group: DataGroup) => void
  onOpenCampaign?: (campaignId: number, options?: { openFormIfEditable?: boolean }) => void
  onCreateCampaignFromGroup?: (group: DataGroup) => void
  compatibleActionId?: string | null
  compatibleDataTypeCategoryItemId?: number | null
  unrestrictedOnly?: boolean
  ownedOnly?: boolean
}

interface AccountFilterOption {
  id: number
  name: string
  deleted: boolean
}

interface DatasetFilterOption {
  id: number
  name: string
  dataTypeName?: string | null
}

interface BackgroundRefreshOptions {
  silent?: boolean
}

interface DataTypeCatalogItem {
  id: number
  code: string
  name: string
  sortOrder: number
  isActive: boolean
}

interface SemanticDataGroupFields {
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: string | null
  dataTypeName?: string | null
  datasetSyncMode?: 'manual' | 'dataset_auto'
}

interface SemanticDataGroupMemberFields {
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: string | null
  dataTypeName?: string | null
  primaryDataTypeCategoryItemId?: number | null
  primaryDataTypeCode?: string | null
  primaryDataTypeName?: string | null
}

interface SemanticDataProvenanceFields {
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: string | null
  dataTypeName?: string | null
}

type DataGroupCompatibilityQuery = Pick<DataGroupListQuery, 'search'> & {
  compatibleActionId?: string | null
  compatibleDataTypeCategoryItemId?: number | null
  unrestrictedOnly?: boolean
  ownedOnly?: boolean
  dataTypeCategoryItemIds?: number[]
}

const formatCount = (value: number) => new Intl.NumberFormat('vi-VN').format(value)

const formatPanelDate = (value?: string | null, withTime = false) => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return withTime
    ? date.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
    : date.toLocaleDateString('vi-VN')
}

const getCampaignStatusTone = (status: string) => {
  if (status === 'đang chạy') return 'is-running'
  if (status === 'hoàn thành') return 'is-completed'
  if (status === 'lỗi') return 'is-error'
  if (status === 'tạm dừng') return 'is-paused'
  return 'is-waiting'
}

const getCampaignProgress = (campaign: DataGroupPanelCampaign) => {
  if (campaign.inputTotal <= 0) return 0
  return Math.min(100, Math.round(((campaign.inputCompleted + campaign.inputFailed) / campaign.inputTotal) * 100))
}

const canOpenCampaignForm = (status: string) => ['chờ xử lý', 'đang chạy', 'tạm dừng'].includes(status)

const formatCampaignStatus = (status: string) => {
  const normalized = status.trim()
  return normalized ? `${normalized.charAt(0).toLocaleUpperCase('vi-VN')}${normalized.slice(1)}` : '—'
}

const formatPanelCampaignSchedule = (campaign: DataGroupPanelCampaign) => {
  const rawSchedule = campaign.schedule || campaign.originalSchedule
  if (!rawSchedule) return 'Chạy ngay'
  const date = new Date(rawSchedule)
  if (Number.isNaN(date.getTime())) return rawSchedule
  const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  if (campaign.scheduleType === 'weekly') {
    const weekdayLabels: Record<string, string> = {
      '2': 'T2', '3': 'T3', '4': 'T4', '5': 'T5', '6': 'T6', '7': 'T7', '8': 'CN'
    }
    const days = (campaign.scheduleWeekDays || '')
      .split(',')
      .map(day => weekdayLabels[day.trim()])
      .filter(Boolean)
    return days.length > 0 ? `${time} ${days.join(', ')}` : `${time} hằng tuần`
  }
  if (campaign.scheduleType === 'monthly') {
    const days = (campaign.scheduleDays || '').split(',').map(day => day.trim()).filter(Boolean)
    return days.length > 0 ? `${time} ngày ${days.join(', ')}` : `${time} hằng tháng`
  }
  return `${time} hằng ngày`
}

const formatPanelRelativeDateTime = (value?: string | null) => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const dayDifference = Math.round((startOfToday - startOfDate) / 86_400_000)
  const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  if (dayDifference === 0) return `Hôm nay ${time}`
  if (dayDifference === 1) return `Hôm qua ${time}`
  return date.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
}

const getCampaignDailyLimitUnit = (actionId?: string | null) => {
  const action = actionId || ''
  if (action.includes('post')) return 'bài'
  if (action.includes('comment')) return 'comment'
  if (action.includes('friend')) return 'lời mời'
  if (action.includes('message')) return 'tin nhắn'
  if (action.includes('email')) return 'email'
  if (action.includes('sms')) return 'SMS'
  return 'lượt'
}

const getCampaignSecondaryLabel = (status: string) => {
  if (status === 'đang chạy' || status === 'chờ xử lý') return 'Tạm dừng'
  if (status === 'tạm dừng') return 'Chạy tiếp'
  return 'Đóng'
}

const getSourceKindLabel = (kind?: string | null) => ({
  manual: 'Thêm thủ công',
  upload: 'File tải lên',
  scan: 'Dữ liệu quét',
  automation: 'Tự động hóa',
  external_sync: 'Google Sheet',
  api: 'API',
  legacy: 'Dữ liệu cũ',
  legacy_unknown: 'Chưa xác định'
}[kind || ''] || kind || 'Chưa xác định')

const getHistoryResultCount = (result: Record<string, unknown>) => {
  const keys = ['inserted_membership_count', 'reactivated_membership_count', 'removed_membership_count', 'inserted_count']
  return keys.reduce((sum, key) => {
    const value = Number(result[key])
    return sum + (Number.isFinite(value) ? value : 0)
  }, 0)
}

const formatExportTimestamp = (date = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

const sanitizeFilename = (value: string) => value
  .normalize('NFKD')
  .replace(/[\\/:*?"<>|]+/g, '-')
  .replace(/\s+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-|-$/g, '')
  .slice(0, 72) || 'nhom-data'

const hashDataGroupImportPayload = async (value: unknown): Promise<string> => {
  const payload = JSON.stringify(value)
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
  }
  let hash = 2166136261
  for (let index = 0; index < payload.length; index += 1) {
    hash ^= payload.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `fnv1a-${(hash >>> 0).toString(16)}`
}

const useDebouncedValue = <T,>(value: T, delay = 300) => {
  const [debouncedValue, setDebouncedValue] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedValue(value), delay)
    return () => window.clearTimeout(timer)
  }, [delay, value])
  return debouncedValue
}

const listAllDataGroups = async (
  api: DataGroupElectronAPI,
  query: DataGroupCompatibilityQuery = {}
) => {
  const allGroups: DataGroup[] = []
  const pageSize = 200
  let offset = 0
  while (true) {
    const result = await api.listDataGroups({
      ...query,
      offset,
      limit: pageSize
    } as DataGroupListQuery)
    allGroups.push(...result.groups)
    offset += result.groups.length
    if (result.groups.length === 0 || offset >= result.total) return allGroups
  }
}

const getDataTypeCatalogApi = () => (
  window.electronAPI as unknown as {
    listDataTypeCategoryItems?: () => Promise<DataTypeCatalogItem[]>
  }
)

const getGroupSemanticFields = (group?: DataGroup | null): SemanticDataGroupFields => (
  (group || {}) as DataGroup & SemanticDataGroupFields
)

const getGroupDataTypeId = (group?: DataGroup | null) => (
  getGroupSemanticFields(group).dataTypeCategoryItemId ?? null
)

const getGroupDataTypeCode = (group?: DataGroup | null) => (
  getGroupSemanticFields(group).dataTypeCode?.trim() || null
)

const getGroupDataTypeName = (group?: DataGroup | null) => {
  const fields = getGroupSemanticFields(group)
  return fields.dataTypeName?.trim() || fields.dataTypeCode?.trim() || 'Mọi loại dữ liệu'
}

const isDatasetAutoGroup = (group?: DataGroup | null) => (
  getGroupSemanticFields(group).datasetSyncMode === 'dataset_auto'
)

const getMemberSemanticFields = (member: DataGroupMember): SemanticDataGroupMemberFields => (
  member as DataGroupMember & SemanticDataGroupMemberFields
)

const getProvenanceSemanticFields = (source: DataProvenance): SemanticDataProvenanceFields => (
  source as DataProvenance & SemanticDataProvenanceFields
)

const getContactTypeLabel = (contactType: ContactType, flatformType?: string | null) => {
  if (contactType === 'person') return flatformType === 'zalo' ? 'User Zalo' : 'User Facebook'
  if (contactType === 'group') return flatformType === 'zalo' ? 'Group Zalo' : 'Group Facebook'
  if (contactType === 'page') return 'Page Facebook'
  if (contactType === 'page_inbox_customer') return 'Khách inbox Page'
  if (contactType === 'phone') return 'Số điện thoại'
  if (contactType === 'email') return 'Email'
  if (contactType === 'campaign_input') return 'Data chiến dịch'
  return 'Data'
}

const getMemberDataTypeLabel = (member: DataGroupMember, group?: DataGroup | null) => {
  if (getGroupDataTypeId(group) != null) return getGroupDataTypeName(group)
  const fields = getMemberSemanticFields(member)
  return fields.dataTypeName?.trim()
    || fields.primaryDataTypeName?.trim()
    || fields.dataTypeCode?.trim()
    || fields.primaryDataTypeCode?.trim()
    || 'Chưa xác định'
}

const getMemberStatus = (member: DataGroupMember) => {
  if (member.isDelete) return { label: 'Đã gỡ', tone: 'is-muted' }
  if (member.contactType === 'person') {
    if (member.flatformType === 'zalo' && member.zaloFriendStatus) {
      const labels = { friend: 'Bạn bè', request_sent: 'Gửi lời mời kết bạn', request_received: 'Nhận kết bạn', stranger: 'Người lạ' }
      return { label: labels[member.zaloFriendStatus], tone: member.zaloFriendStatus === 'friend' ? 'is-active' : 'is-muted' }
    }
    if (member.isFriend === true) return { label: 'Bạn bè', tone: 'is-active' }
    if (member.isFriend === false) return { label: 'Người lạ', tone: 'is-muted' }
    return { label: 'Chưa xác định', tone: 'is-muted' }
  }
  if (member.contactType === 'group') {
    return member.isJoined
      ? { label: 'Đã tham gia', tone: 'is-active' }
      : { label: 'Chưa tham gia', tone: 'is-muted' }
  }
  return { label: '—', tone: 'is-muted' }
}

const PROVENANCE_LABELS: Record<string, string> = {
  manual: 'Upload data',
  upload: 'Upload data',
  scan: 'Quét data',
  automation: 'Tự động hóa',
  dynamic_filter: 'Bộ lọc động',
  external_sync: 'Đồng bộ Google Sheet',
  api: 'API',
  legacy: 'Dữ liệu cũ',
  legacy_unknown: 'Dữ liệu cũ'
}

const getProvenanceTitle = (source: DataProvenance) => (
  source.automationName?.trim()
  || source.sourceNameSnapshot?.trim()
  || PROVENANCE_LABELS[source.kind]
  || source.kind
)

const getMemberSourceText = (member: DataGroupMember) => member.sourceCode === 'external_sync' ? 'Google Sheet' : member.sourceName?.trim() || '—'

const getMemberAutomationText = (member: DataGroupMember) => (
  member.sourceCode === 'automation'
    ? member.sourceAutomationName?.trim() || '—'
    : '—'
)

const getMemberDatasetText = (member: DataGroupMember) => (
  Array.from(new Set((member.datasetNames || []).map(name => name.trim()).filter(Boolean))).join(', ') || '—'
)

const getInitialScanAction = (platform?: string, contactType?: ContactType) => {
  if (platform === 'zalo') return contactType === 'group' ? 'zalo_groups' : 'zalo_friends'
  if (contactType === 'group') return 'facebook_groups'
  if (contactType === 'page') return 'facebook_pages'
  return 'facebook_friends'
}

export default function DataGroupManagerModal(props: DataGroupManagerModalProps) {
  const {
    initialAccountId,
    initialGroupId,
    initialPlatform,
    initialContactType,
    lockContext = false,
    zaloTagNameById,
    akaBizTagNameById,
    onGroupsChanged,
    onClose,
    selectionMode = false,
    onSelectGroup,
    onOpenCampaign,
    onCreateCampaignFromGroup,
    compatibleActionId,
    compatibleDataTypeCategoryItemId,
    unrestrictedOnly = false,
    ownedOnly = false
  } = props
  const [fullscreen, setFullscreen] = useState(false)
  const refreshInFlightRef = useRef({ groups: false, members: false })
  const { accounts, loadAccounts, updateCampaign } = useCampaignStore(useShallow(state => ({ accounts: state.accounts, loadAccounts: state.loadAccounts, updateCampaign: state.updateCampaign })))
  const showAlert = useUiStore(state => state.showAlert)
  const showConfirm = useUiStore(state => state.showConfirm)

  const groupLoadSeqRef = useRef(0)
  const memberLoadSeqRef = useRef(0)
  const memberSelectionLoadSeqRef = useRef(0)
  const memberSelectionScopeRef = useRef('')
  const datasetLoadSeqRef = useRef(0)
  const panelLoadSeqRef = useRef(0)
  const addMenuRef = useRef<HTMLDivElement | null>(null)
  const pageSelectionRef = useRef<HTMLInputElement | null>(null)
  const copyNoticeTimerRef = useRef<number | null>(null)

  const [apiUnavailable, setApiUnavailable] = useState(false)
  const [dataTypeItems, setDataTypeItems] = useState<DataTypeCatalogItem[]>([])
  const [dataTypesLoading, setDataTypesLoading] = useState(false)
  const [groupSearch, setGroupSearch] = useState('')
  const debouncedGroupSearch = useDebouncedValue(groupSearch)
  const [groupDataTypeFilterId, setGroupDataTypeFilterId] = useState<number | ''>('')
  const [groupPage, setGroupPage] = useState(1)
  const [groups, setGroups] = useState<DataGroup[]>([])
  const [groupTotal, setGroupTotal] = useState(0)
  const [groupsLoading, setGroupsLoading] = useState(false)
  const [activeGroupId, setActiveGroupId] = useState<number | null>(initialGroupId || null)
  const [activeGroupSnapshot, setActiveGroupSnapshot] = useState<DataGroup | null>(null)
  const accountDirectorySignature = useMemo(
    () => JSON.stringify(
      [...accounts]
        .sort((left, right) => left.id - right.id)
        .map(account => [
          account.id,
          account.name,
          account.isDelete
        ])
    ),
    [accounts]
  )
  const activeGroupIdRef = useRef(activeGroupId)
  const activeGroupSnapshotRef = useRef(activeGroupSnapshot)
  const accountsRef = useRef(accounts)
  const accountDirectorySignatureRef = useRef(accountDirectorySignature)
  activeGroupIdRef.current = activeGroupId
  activeGroupSnapshotRef.current = activeGroupSnapshot
  accountsRef.current = accounts

  const [creatingGroup, setCreatingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupColor, setNewGroupColor] = useState(DEFAULT_GROUP_COLOR)
  const [newGroupDataTypeCategoryItemId, setNewGroupDataTypeCategoryItemId] = useState<number | ''>('')
  const [newGroupBoundAccountId, setNewGroupBoundAccountId] = useState<number | ''>('')
  const [editingGroupBoundAccountId, setEditingGroupBoundAccountId] = useState<number | ''>('')
  const supportsAccountBinding = (typeId: number | '') => {
    const group = groups.find(item => getGroupDataTypeId(item) === typeId)
      ?? (getGroupDataTypeId(activeGroupSnapshot) === typeId ? activeGroupSnapshot : null)
    const code = dataTypeItems.find(item => item.id === typeId)?.code ?? getGroupDataTypeCode(group)
    return code === 'zalo_person' || code === 'zalo_group'
  }
  const [editingGroup, setEditingGroup] = useState<DataGroup | null>(null)
  const [editingGroupColor, setEditingGroupColor] = useState(DEFAULT_GROUP_COLOR)
  const [editingGroupName, setEditingGroupName] = useState('')
  const [editingGroupDataTypeCategoryItemId, setEditingGroupDataTypeCategoryItemId] = useState<number | ''>('')
  const createAccountOptions = useDataGroupAccountOptions(null, newGroupDataTypeCategoryItemId,
    creatingGroup && supportsAccountBinding(newGroupDataTypeCategoryItemId))
  const editAccountOptions = useDataGroupAccountOptions(editingGroup?.id ?? null, editingGroupDataTypeCategoryItemId,
    editingGroup !== null && supportsAccountBinding(editingGroupDataTypeCategoryItemId))
  const canSaveGroupBinding = (group: DataGroup) => {
    if (!supportsAccountBinding(editingGroupDataTypeCategoryItemId)) return true
    const changed = (editingGroupBoundAccountId || null) !== (group.boundZaloAccountId ?? null)
      || editingGroupDataTypeCategoryItemId !== getGroupDataTypeId(group)
    return !changed || editAccountOptions.allows(editingGroupBoundAccountId)
  }
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [draggedGroupId, setDraggedGroupId] = useState<number | null>(null)
  const [copyNotice, setCopyNotice] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const [panelData, setPanelData] = useState<DataGroupPanelData | null>(null)
  const [panelLoading, setPanelLoading] = useState(false)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [panelRefreshRevision, setPanelRefreshRevision] = useState(0)
  const [externalSyncCount, setExternalSyncCount] = useState(0)
  const [externalSyncDialogOpen, setExternalSyncDialogOpen] = useState(false)
  const [externalSyncPanelWide, setExternalSyncPanelWide] = useState(() => window.matchMedia('(min-width: 1051px)').matches)
  const [infoPanelTab, setInfoPanelTab] = useState<'info' | 'dynamic-filter' | 'external-sync'>('info')
  const [dynamicFilterRuleCount, setDynamicFilterRuleCount] = useState(0)
  const [noteEditing, setNoteEditing] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [campaignStatusFilter, setCampaignStatusFilter] = useState<'all' | 'running' | 'paused' | 'error' | 'completed'>('all')
  const [selectedPanelCampaign, setSelectedPanelCampaign] = useState<DataGroupPanelCampaign | null>(null)

  const [memberSearch, setMemberSearch] = useState('')
  const debouncedMemberSearch = useDebouncedValue(memberSearch)
  const lockedAccountFilterId = lockContext && initialAccountId ? initialAccountId : ''
  const lockedContactTypeFilter = lockContext && initialContactType ? initialContactType : ''
  const [accountFilterId, setAccountFilterId] = useState<number | ''>(lockedAccountFilterId)
  const [contactTypeFilter, setContactTypeFilter] = useState<ContactType | ''>(lockedContactTypeFilter)
  const [dataTypeFilterId, setDataTypeFilterId] = useState<number | ''>('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<DataGroupMemberStatusFilter>('all')
  const [datasetFilterId, setDatasetFilterId] = useState<number | ''>('')
  const [memberPage, setMemberPage] = useState(1)
  const [members, setMembers] = useState<DataGroupMember[]>([])
  const [memberTotal, setMemberTotal] = useState(0)
  const [membersLoading, setMembersLoading] = useState(false)
  const [selectedMembershipIds, setSelectedMembershipIds] = useState<Set<number>>(new Set())
  const selectedMembershipIdsRef = useRef(selectedMembershipIds)
  selectedMembershipIdsRef.current = selectedMembershipIds
  const [selectingAllMembers, setSelectingAllMembers] = useState(false)
  const [seenAccounts, setSeenAccounts] = useState<AccountFilterOption[]>([])
  const [datasetOptions, setDatasetOptions] = useState<DatasetFilterOption[]>([])
  const [provenanceMember, setProvenanceMember] = useState<DataGroupMember | null>(null)
  // Nguồn data tìm được (V755): cột "Nguồn bài" hiện khi trang data của nhóm có nguồn (giữ cột cho nhóm đó tới khi đổi nhóm).
  const [memberSources, setMemberSources] = useState<Map<number, FindDataSourceSummary>>(new Map())
  const [sourceColumnGroupId, setSourceColumnGroupId] = useState<number | null>(null)
  const [sourcePanelMember, setSourcePanelMember] = useState<DataGroupMember | null>(null)
  const memberSourcesSeqRef = useRef(0)

  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [importTargetValue, setImportTargetValue] = useState(IMPORT_TARGETS[0].value)
  const importRetryIdentityRef = useRef<{ payloadHash: string; requestId: string } | null>(null)
  const [showScanPicker, setShowScanPicker] = useState(false)
  const [scanTargetGroup, setScanTargetGroup] = useState<DataGroup | null>(null)

  const [moveModalOpen, setMoveModalOpen] = useState(false)
  const [moveTargets, setMoveTargets] = useState<DataGroup[]>([])
  const [moveTargetId, setMoveTargetId] = useState<number | null>(null)
  const [moveTargetsLoading, setMoveTargetsLoading] = useState(false)
  const [moveOnlyUnrestrictedTargets, setMoveOnlyUnrestrictedTargets] = useState(false)
  const [deleteGroupCandidate, setDeleteGroupCandidate] = useState<DataGroup | null>(null)
  const [detachAutomationsOnDelete, setDetachAutomationsOnDelete] = useState(true)

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1051px)')
    const changed = () => setExternalSyncPanelWide(media.matches)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [])

  useEffect(() => {
    void loadAccounts()
  }, [loadAccounts])

  useEffect(() => () => {
    if (copyNoticeTimerRef.current !== null) window.clearTimeout(copyNoticeTimerRef.current)
  }, [])

  useEffect(() => {
    const handleCampaignFormClosed = () => {
      setPanelRefreshRevision(revision => revision + 1)
    }
    window.addEventListener('aka-agent:data-group-campaign-form-closed', handleCampaignFormClosed)
    return () => window.removeEventListener('aka-agent:data-group-campaign-form-closed', handleCampaignFormClosed)
  }, [])

  useEffect(() => {
    const catalogApi = getDataTypeCatalogApi()
    if (typeof catalogApi.listDataTypeCategoryItems !== 'function') return
    let cancelled = false
    setDataTypesLoading(true)
    void catalogApi.listDataTypeCategoryItems()
      .then(items => {
        if (cancelled) return
        setDataTypeItems(items
          .filter(item => item.isActive !== false)
          .sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id))
      })
      .catch(err => {
        if (cancelled) return
        console.error('Failed to load semantic data types:', err)
        showAlert(err?.message || 'Không thể tải danh mục loại data.', 'error')
      })
      .finally(() => {
        if (!cancelled) setDataTypesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [showAlert])

  useEffect(() => {
    if (!addMenuOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (!addMenuRef.current?.contains(event.target as Node)) setAddMenuOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [addMenuOpen])

  const notifyGroupsChanged = useCallback(async () => {
    await onGroupsChanged?.()
    setPanelRefreshRevision(revision => revision + 1)
  }, [onGroupsChanged])

  const activeGroup = useMemo(
    () => groups.find(group => group.id === activeGroupId) || (activeGroupSnapshot?.id === activeGroupId ? activeGroupSnapshot : null),
    [activeGroupId, activeGroupSnapshot, groups]
  )

  const copyRequest = useRef<{ signature: string; id: string } | null>(null)
  const canEditGroup = canManageGroup(activeGroup)
  useEffect(() => {
    if (!canEditGroup) { setInfoPanelTab('info'); setExternalSyncDialogOpen(false); setNoteEditing(false); setAddMenuOpen(false) }
  }, [activeGroupId, canEditGroup])

  useEffect(() => {
    setDynamicFilterRuleCount(0)
  }, [activeGroupId])
  const loadPanel = useCallback(async () => {
    if (!activeGroupId || selectionMode) {
      panelLoadSeqRef.current += 1
      setPanelData(null)
      setPanelError(null)
      setPanelLoading(false)
      return
    }
    const api = getDataGroupApi()
    if (!api?.getDataGroupPanel) {
      setPanelError('Phiên bản ứng dụng chưa hỗ trợ panel thông tin nhóm.')
      return
    }
    const loadSeq = ++panelLoadSeqRef.current
    setPanelLoading(true)
    setPanelError(null)
    try {
      const data = await api.getDataGroupPanel(activeGroupId)
      if (loadSeq !== panelLoadSeqRef.current) return
      setPanelData(data)
      setExternalSyncCount(data.summary.externalSyncSourceCount || 0)
      setNoteDraft(data.group.note || '')
      setNoteEditing(false)
      setSelectedPanelCampaign(previous => (
        previous ? data.campaigns.find(campaign => campaign.id === previous.id) || null : null
      ))
    } catch (err: any) {
      console.error('Failed to load Data Group information panel:', err)
      if (loadSeq === panelLoadSeqRef.current) {
        setPanelData(null)
        setPanelError(err?.message || 'Không thể tải thông tin nhóm.')
      }
    } finally {
      if (loadSeq === panelLoadSeqRef.current) setPanelLoading(false)
    }
  }, [activeGroupId, selectionMode])

  useEffect(() => {
    void loadPanel()
  }, [loadPanel, panelRefreshRevision])
  const canReorderGroups = (
    !selectionMode
    && !debouncedGroupSearch.trim()
    && groupDataTypeFilterId === ''
    && !compatibleActionId
    && compatibleDataTypeCategoryItemId == null
    && !unrestrictedOnly
  )
  const activeGroupDataTypeCode = getGroupDataTypeCode(activeGroup)
    || dataTypeItems.find(item => item.id === getGroupDataTypeId(activeGroup))?.code
    || null
  const availableImportTargets = useMemo(
    () => activeGroupDataTypeCode
      ? IMPORT_TARGETS.filter(target => target.dataTypeCode === activeGroupDataTypeCode)
      // Nhóm mọi loại: loại TikTok chỉ hiện với tổ chức được bật TikTok và khi danh mục đã có loại đó.
      : IMPORT_TARGETS.filter(target => target.flatformType !== 'tiktok'
        || (isTiktokEnabled() && dataTypeItems.some(item => item.code === target.dataTypeCode))),
    [activeGroupDataTypeCode, dataTypeItems]
  )
  const availableScanActions = useMemo(
    () => activeGroupDataTypeCode
      ? DATA_GROUP_SCAN_ACTIONS.filter(action => (
        getDataScanActionTypeCode(action) === activeGroupDataTypeCode
      ))
      : DATA_GROUP_SCAN_ACTIONS,
    [activeGroupDataTypeCode]
  )

  useEffect(() => {
    if (
      availableImportTargets.length > 0
      && !availableImportTargets.some(target => target.value === importTargetValue)
    ) {
      setImportTargetValue(availableImportTargets[0].value)
    }
  }, [availableImportTargets, importTargetValue])

  const groupPageCount = Math.max(1, Math.ceil(groupTotal / GROUP_PAGE_SIZE))
  const memberPageCount = Math.max(1, Math.ceil(memberTotal / MEMBER_PAGE_SIZE))

  const loadGroups = useCallback(async (options: BackgroundRefreshOptions = {}) => {
    const api = getDataGroupApi()
    if (!api) {
      setApiUnavailable(true)
      setGroups([])
      setGroupTotal(0)
      return
    }
    const loadSeq = ++groupLoadSeqRef.current
    if (!options.silent) setGroupsLoading(true)
    setApiUnavailable(false)
    try {
      const result = await api.listDataGroups({
        search: debouncedGroupSearch.trim() || undefined,
        compatibleActionId: compatibleActionId || undefined,
        compatibleDataTypeCategoryItemId: compatibleDataTypeCategoryItemId ?? undefined,
        unrestrictedOnly,
        ownedOnly,
        dataTypeCategoryItemIds: groupDataTypeFilterId === '' ? undefined : [groupDataTypeFilterId],
        offset: (groupPage - 1) * GROUP_PAGE_SIZE,
        limit: GROUP_PAGE_SIZE
      } as DataGroupListQuery)
      if (loadSeq !== groupLoadSeqRef.current) return
      setGroups(result.groups)
      setGroupTotal(result.total)

      const currentActiveGroupId = activeGroupIdRef.current
      const currentActiveGroupSnapshot = activeGroupSnapshotRef.current
      const initialGroup = initialGroupId
        ? result.groups.find(group => group.id === initialGroupId)
        : null
      const currentGroup = currentActiveGroupId
        ? result.groups.find(group => group.id === currentActiveGroupId)
        : null
      const hasCompatibilityFilter = Boolean(compatibleActionId)
        || compatibleDataTypeCategoryItemId != null
        || unrestrictedOnly
        || ownedOnly
        || groupDataTypeFilterId !== ''
      const hasActiveSnapshot = (
        !hasCompatibilityFilter
        && currentActiveGroupSnapshot?.id === currentActiveGroupId
      )
      if (
        initialGroupId
        && currentActiveGroupId === initialGroupId
        && !initialGroup
        && !hasActiveSnapshot
        && !debouncedGroupSearch.trim()
      ) {
        const allGroups = await listAllDataGroups(api, {
          compatibleActionId: compatibleActionId || undefined,
          compatibleDataTypeCategoryItemId: compatibleDataTypeCategoryItemId ?? undefined,
          unrestrictedOnly,
          ownedOnly,
          dataTypeCategoryItemIds: groupDataTypeFilterId === '' ? undefined : [groupDataTypeFilterId]
        })
        if (
          loadSeq !== groupLoadSeqRef.current
          || activeGroupIdRef.current !== currentActiveGroupId
        ) return
        const selectedIndex = allGroups.findIndex(group => group.id === initialGroupId)
        if (selectedIndex >= 0) {
          const selectedGroup = allGroups[selectedIndex]
          setActiveGroupId(selectedGroup.id)
          setActiveGroupSnapshot(selectedGroup)
          const selectedPage = Math.floor(selectedIndex / GROUP_PAGE_SIZE) + 1
          if (selectedPage !== groupPage) setGroupPage(selectedPage)
          return
        }
      }
      const nextGroup = currentGroup
        || initialGroup
        || (!currentActiveGroupId || !hasActiveSnapshot ? result.groups[0] : null)
      if (nextGroup) {
        setActiveGroupId(nextGroup.id)
        setActiveGroupSnapshot(nextGroup)
      } else if (
        result.groups.length === 0
        && (!currentActiveGroupId || hasCompatibilityFilter)
      ) {
        setActiveGroupId(null)
        setActiveGroupSnapshot(null)
      }

      const lastPage = Math.max(1, Math.ceil(result.total / GROUP_PAGE_SIZE))
      if (groupPage > lastPage) setGroupPage(lastPage)
    } catch (err: any) {
      console.error('Failed to load shared data groups:', err)
      if (loadSeq === groupLoadSeqRef.current && !options.silent) {
        showAlert(err?.message || 'Không thể tải danh sách nhóm data.', 'error')
      }
    } finally {
      if (loadSeq === groupLoadSeqRef.current) setGroupsLoading(false)
    }
  }, [
    compatibleActionId,
    compatibleDataTypeCategoryItemId,
    debouncedGroupSearch,
    groupDataTypeFilterId,
    groupPage,
    initialGroupId,
    showAlert,
    unrestrictedOnly,
    ownedOnly
  ])

  useEffect(() => {
    void loadGroups()
  }, [loadGroups])

  const loadDatasets = useCallback(async (options: BackgroundRefreshOptions = {}) => {
    if (!activeGroupId) {
      datasetLoadSeqRef.current += 1
      setDatasetOptions([])
      return
    }
    const api = getDataGroupApi()
    if (!api) return
    const loadSeq = ++datasetLoadSeqRef.current
    try {
      const datasets = await api.listDataGroupDatasets(activeGroupId)
      if (loadSeq !== datasetLoadSeqRef.current) return
      setDatasetOptions(datasets
        .map(dataset => ({
          id: dataset.id,
          name: dataset.name,
          dataTypeName: dataset.dataTypeName
        }))
        .sort((left, right) => left.name.localeCompare(right.name, 'vi')))
      setSeenAccounts(previous => {
        const next = new Map(previous.map(option => [option.id, option]))
        for (const dataset of datasets) {
          if (!dataset.accountId) continue
          const account = accountsRef.current.find(item => item.id === dataset.accountId)
          next.set(dataset.accountId, {
            id: dataset.accountId,
            name: dataset.sourceAccountName?.trim() || account?.name || 'Tài khoản',
            deleted: dataset.sourceAccountDeleted === true
          })
        }
        return Array.from(next.values()).sort((left, right) => left.name.localeCompare(right.name, 'vi'))
      })
    } catch (err: any) {
      console.error('Failed to load data-group datasets:', err)
      if (loadSeq === datasetLoadSeqRef.current && !options.silent) {
        showAlert(err?.message || 'Không thể tải danh sách nguồn data.', 'error')
      }
    }
  }, [activeGroupId, showAlert])

  useEffect(() => {
    setSeenAccounts([])
    setDatasetOptions([])
    void loadDatasets()
  }, [loadDatasets])

  const columnFilters = useColumnFilters('data_group', String(activeGroupId), () => {
    memberLoadSeqRef.current++; memberSelectionLoadSeqRef.current++
    setMemberPage(1); setSelectedMembershipIds(new Set()); setMembers([]); setMemberTotal(0); setSelectingAllMembers(false)
  }, field => {
    if(field==='account'&&lockedAccountFilterId==='')setAccountFilterId('')
    if(field==='dataType')setDataTypeFilterId('')
    if(field==='status')setStatusFilter('all')
  })

  const memberQuery = useMemo<DataGroupMemberListQuery | null>(() => {
    if (!activeGroupId) return null
    return {
      groupId: activeGroupId,
      columnFilters: columnFilters.filters,
      search: debouncedMemberSearch.trim() || undefined,
      accountIds: accountFilterId === '' ? undefined : [accountFilterId],
      includeAccountless: accountFilterId === '',
      contactTypes: contactTypeFilter === '' ? undefined : [contactTypeFilter],
      dataTypeCategoryItemIds: dataTypeFilterId === '' ? undefined : [dataTypeFilterId],
      sourceCodes: sourceFilter ? [sourceFilter] as DataGroupMemberListQuery['sourceCodes'] : undefined,
      status: statusFilter,
      datasetIds: datasetFilterId === '' ? undefined : [datasetFilterId],
      offset: (memberPage - 1) * MEMBER_PAGE_SIZE,
      limit: MEMBER_PAGE_SIZE
    } as DataGroupMemberListQuery
  }, [
    columnFilters.filters,
    accountFilterId,
    activeGroupId,
    contactTypeFilter,
    dataTypeFilterId,
    datasetFilterId,
    debouncedMemberSearch,
    memberPage,
    statusFilter,
    sourceFilter
  ])

  const memberSelectionScopeKey = useMemo(() => JSON.stringify([
    activeGroupId,
    memberSearch,
    debouncedMemberSearch,
    columnFilters.filters,
    accountFilterId,
    contactTypeFilter,
    dataTypeFilterId,
    sourceFilter,
    statusFilter,
    datasetFilterId
  ]), [
    columnFilters.filters,
    accountFilterId,
    activeGroupId,
    contactTypeFilter,
    dataTypeFilterId,
    datasetFilterId,
    debouncedMemberSearch,
    memberSearch,
    sourceFilter,
    statusFilter
  ])
  memberSelectionScopeRef.current = memberSelectionScopeKey
  const memberSearchPending = memberSearch !== debouncedMemberSearch

  // Một lời gọi đọc nguồn cho trang data đang hiện (chỉ đọc). DB chưa có V755 / nhóm được chia sẻ / không có nguồn thì không hiện cột.
  useEffect(() => {
    const seq = ++memberSourcesSeqRef.current
    const call = window.electronAPI?.findDataSourcesCall
    const groupId = activeGroupId
    const memberIds = members.map(member => member.id).slice(0, FIND_DATA_SOURCES_LOOKUP_MAX)
    if (!call || !groupId || memberIds.length === 0) {
      setMemberSources(current => current.size === 0 ? current : new Map())
      return
    }
    call<FindDataSourcesMembersData>({ action: 'members', groupId, memberIds })
      .then(result => {
        if (seq !== memberSourcesSeqRef.current) return
        const items = result.ok && result.data && !result.data.restricted ? result.data.items : []
        setMemberSources(current => current.size === 0 && items.length === 0 ? current : new Map(items.map(item => [item.memberId, item])))
        if (items.length > 0) setSourceColumnGroupId(groupId)
        else if (result.ok && (!result.data || result.data.restricted)) setSourceColumnGroupId(null)
      })
      .catch(() => { if (seq === memberSourcesSeqRef.current) setMemberSources(current => current.size === 0 ? current : new Map()) })
  }, [members, activeGroupId])
  // Đổi nhóm thì bỏ cột; trang đầu của nhóm mới có nguồn thì cột hiện lại (trong một nhóm, trang không có nguồn vẫn giữ cột).
  useEffect(() => { setSourceColumnGroupId(null) }, [activeGroupId])
  const showSourceColumn = sourceColumnGroupId !== null && sourceColumnGroupId === activeGroupId
  const memberTableColumns = showSourceColumn ? 14 : 13
  const sourcePanelLoader = useCallback(async () => {
    const call = window.electronAPI?.findDataSourcesCall
    if (!call || !activeGroupId || !sourcePanelMember) return { ok: true as const, data: null }
    return call<FindDataSourcesDetailData>({ action: 'member_detail', groupId: activeGroupId, memberId: sourcePanelMember.id })
  }, [activeGroupId, sourcePanelMember])

  const loadMembers = useCallback(async (options: BackgroundRefreshOptions = {}) => {
    if (!memberQuery) {
      memberLoadSeqRef.current += 1
      setMembers([])
      setMemberTotal(0)
      setMembersLoading(false)
      return
    }
    const api = getDataGroupApi()
    if (!api) return
    const loadSeq = ++memberLoadSeqRef.current
    if (!options.silent) setMembersLoading(true)
    try {
      const result = await columnFilters.read(memberQuery, undefined, 'page', () => api.listDataGroupMembers(memberQuery))
      if (loadSeq !== memberLoadSeqRef.current) return
      setMembers(result.members)
      setMemberTotal(result.total)

      setSeenAccounts(previous => {
        const next = new Map(previous.map(option => [option.id, option]))
        for (const member of result.members) {
          if (!member.sourceAccountId) continue
          const account = accountsRef.current.find(item => item.id === member.sourceAccountId)
          next.set(member.sourceAccountId, {
            id: member.sourceAccountId,
            name: member.sourceAccountName?.trim() || account?.name || 'Tài khoản',
            deleted: member.sourceAccountDeleted === true
          })
        }
        return Array.from(next.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      })

      const lastPage = Math.max(1, Math.ceil(result.total / MEMBER_PAGE_SIZE))
      if (memberPage > lastPage) setMemberPage(lastPage)
    } catch (err: any) {
      console.error('Failed to load data-group members:', err)
      if (loadSeq === memberLoadSeqRef.current && !options.silent) {
        if (!String(err?.message).includes('Đã hủy lượt lọc')) showAlert(err?.message || 'Không thể tải data trong nhóm.', 'error')
      }
    } finally {
      if (loadSeq === memberLoadSeqRef.current) setMembersLoading(false)
    }
  }, [memberPage, memberQuery, showAlert, columnFilters.read])

  useEffect(() => {
    void loadMembers()
  }, [loadMembers])

  const refreshSyncedData = useCallback(() => {
    void Promise.all([loadPanel(), loadMembers({ silent: true }), loadGroups({ silent: true })])
  }, [loadPanel, loadMembers, loadGroups])

  const refreshList = async (list: 'groups' | 'members') => {
    if (refreshInFlightRef.current[list]) return
    refreshInFlightRef.current[list] = true
    try {
      await (list === 'groups' ? loadGroups() : loadMembers())
    } finally {
      refreshInFlightRef.current[list] = false
    }
  }

  useEffect(() => {
    if (accountDirectorySignatureRef.current === accountDirectorySignature) return
    accountDirectorySignatureRef.current = accountDirectorySignature
    void Promise.all([
      loadDatasets({ silent: true }),
      loadMembers({ silent: true })
    ])
  }, [
    accountDirectorySignature,
    loadDatasets,
    loadMembers
  ])

  useEffect(() => {
    memberSelectionLoadSeqRef.current += 1
    setSelectedMembershipIds(new Set())
    setSelectingAllMembers(false)
  }, [memberSelectionScopeKey])

  const accountOptions = useMemo(() => {
    const merged = new Map<number, AccountFilterOption>()
    for (const account of accounts) {
      merged.set(account.id, {
        id: account.id,
        name: account.name,
        deleted: account.isDelete
      })
    }
    for (const option of seenAccounts) merged.set(option.id, option)
    return Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [accounts, seenAccounts])

  const selectGroup = (group: DataGroup) => {
    setActiveGroupId(group.id)
    setActiveGroupSnapshot(group)
    setMemberSearch('')
    setAccountFilterId(lockedAccountFilterId)
    setContactTypeFilter(lockedContactTypeFilter)
    setDataTypeFilterId('')
    setSourceFilter('')
    setExternalSyncCount(0)
    setExternalSyncDialogOpen(false)
    setStatusFilter('all')
    setDatasetFilterId('')
    setMemberPage(1)
    setEditingGroup(null)
  }

  const updateGroupInState = (updated: DataGroup) => {
    setGroups(previous => previous.map(group => group.id === updated.id ? updated : group))
    setActiveGroupSnapshot(previous => previous?.id === updated.id ? updated : previous)
  }

  const adjustActiveGroupCount = (delta: number) => {
    if (!activeGroupId || delta === 0) return
    const adjust = (group: DataGroup) => group.id === activeGroupId
      ? { ...group, activeMembershipCount: Math.max(0, group.activeMembershipCount + delta) }
      : group
    setGroups(previous => previous.map(adjust))
    setActiveGroupSnapshot(previous => previous ? adjust(previous) : previous)
  }

  const handleCreateGroup = async (event: FormEvent) => {
    event.preventDefault()
    const name = newGroupName.trim()
    const api = getDataGroupApi()
    if (busyAction || !api || !name || (supportsAccountBinding(newGroupDataTypeCategoryItemId) && !createAccountOptions.allows(newGroupBoundAccountId))) return
    setBusyAction('create')
    try {
      const created = await api.createDataGroup({
        name,
        boundZaloAccountId: supportsAccountBinding(newGroupDataTypeCategoryItemId) ? newGroupBoundAccountId || null : null,
        color: newGroupColor,
        dataTypeCategoryItemId: newGroupDataTypeCategoryItemId === ''
          ? null
          : newGroupDataTypeCategoryItemId,
        requestId: createDataGroupRequestId()
      } as Parameters<DataGroupElectronAPI['createDataGroup']>[0])
      setGroupSearch('')
      setGroupPage(1)
      setCreatingGroup(false)
      setNewGroupName('')
      setNewGroupDataTypeCategoryItemId('')
      setNewGroupBoundAccountId('')
      setNewGroupColor(DATA_GROUP_COLORS[(groupTotal + 1) % DATA_GROUP_COLORS.length])
      const createdMatchesCurrentList = (
        (!compatibleActionId && compatibleDataTypeCategoryItemId == null && !unrestrictedOnly)
        && (
          groupDataTypeFilterId === ''
          || getGroupDataTypeId(created) === groupDataTypeFilterId
        )
      )
      if (createdMatchesCurrentList) {
        setGroupTotal(previous => previous + 1)
        setGroups(previous => [created, ...previous.filter(group => group.id !== created.id)])
        selectGroup(created)
      } else {
        await loadGroups({ silent: true })
      }
      showAlert('Đã tạo nhóm data.', 'success')
      await notifyGroupsChanged()
    } catch (err: any) {
      console.error('Failed to create data group:', err)
      showAlert(err?.message || 'Không thể tạo nhóm data.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const startRenameGroup = (group: DataGroup) => {
    if (!canManageGroup(group)) return
    setEditingGroup(group)
    setEditingGroupColor(group.color || DEFAULT_GROUP_COLOR)
    setEditingGroupName(group.name)
    setEditingGroupBoundAccountId(group.boundZaloAccountId ?? '')
    setEditingGroupDataTypeCategoryItemId(getGroupDataTypeId(group) ?? '')
  }

  const copyGroupId = async (groupId: number) => {
    try {
      await navigator.clipboard.writeText(String(groupId))
      setCopyNotice({ message: `Đã copy ID ${groupId}`, type: 'success' })
    } catch (error) {
      console.error('Failed to copy data-group ID:', error)
      setCopyNotice({ message: 'Không thể copy ID nhóm', type: 'error' })
    }
    if (copyNoticeTimerRef.current !== null) window.clearTimeout(copyNoticeTimerRef.current)
    copyNoticeTimerRef.current = window.setTimeout(() => {
      setCopyNotice(null)
      copyNoticeTimerRef.current = null
    }, 1600)
  }

  const submitRenameGroup = async (group: DataGroup) => {
    const name = editingGroupName.trim()
    const api = getDataGroupApi()
    if (busyAction || !api || !name || !canSaveGroupBinding(group)) return
    const nextDataTypeCategoryItemId = editingGroupDataTypeCategoryItemId === ''
      ? null
      : editingGroupDataTypeCategoryItemId
    const nameChanged = name !== group.name
    const colorChanged = editingGroupColor !== (group.color || DEFAULT_GROUP_COLOR)
    const dataTypeChanged = !isDatasetAutoGroup(group)
      && nextDataTypeCategoryItemId !== getGroupDataTypeId(group)
    const nextBoundAccountId = supportsAccountBinding(editingGroupDataTypeCategoryItemId) ? editingGroupBoundAccountId || null : null
    const bindingChanged = nextBoundAccountId !== (group.boundZaloAccountId ?? null)
    if (!nameChanged && !colorChanged && !dataTypeChanged && !bindingChanged) {
      setEditingGroup(null)
      return
    }
    setBusyAction(`rename:${group.id}`)
    try {
      const request: Parameters<DataGroupElectronAPI['updateDataGroup']>[0] = {
        groupId: group.id
      }
      if (nameChanged) request.name = name
      if (colorChanged) request.color = editingGroupColor
      if (bindingChanged) request.boundZaloAccountId = nextBoundAccountId
      if (dataTypeChanged) {
        request.dataTypeCategoryItemId = nextDataTypeCategoryItemId
      }
      const updated = await api.updateDataGroup(request)
      updateGroupInState(updated)
      setEditingGroup(null)
      showAlert('Đã cập nhật nhóm data.', 'success')
      await Promise.all([
        loadGroups({ silent: true }),
        (dataTypeChanged || bindingChanged) ? loadMembers({ silent: true }) : Promise.resolve(),
        notifyGroupsChanged()
      ])
    } catch (err: any) {
      if (bindingChanged) editAccountOptions.reload()
      console.error('Failed to update data group:', err)
      showAlert(err?.message || 'Không thể cập nhật nhóm data.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const handleChangeGroupColor = async (group: DataGroup, color: string) => {
    if (!canManageGroup(group)) return
    const api = getDataGroupApi()
    if (!api || color === group.color) return
    const optimistic = { ...group, color }
    updateGroupInState(optimistic)
    setBusyAction(`color:${group.id}`)
    try {
      const updated = await api.updateDataGroup({ groupId: group.id, color })
      updateGroupInState(updated)
      await notifyGroupsChanged()
    } catch (err: any) {
      updateGroupInState(group)
      console.error('Failed to update data-group color:', err)
      showAlert(err?.message || 'Không thể đổi màu nhóm data.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const handleDuplicateGroup = async (group: DataGroup) => {
    const api = getDataGroupApi()
    if (!api) return
    setBusyAction(`duplicate:${group.id}`)
    try {
      const duplicated = await api.duplicateDataGroup(
        group.id,
        `${group.name} - Bản sao`,
        createDataGroupRequestId()
      )
      setGroupSearch('')
      setGroupPage(1)
      setGroups(previous => [duplicated, ...previous.filter(item => item.id !== duplicated.id)])
      setGroupTotal(previous => previous + 1)
      selectGroup(duplicated)
      showAlert('Đã nhân bản nhóm data.', 'success')
      await notifyGroupsChanged()
    } catch (err: any) {
      console.error('Failed to duplicate data group:', err)
      showAlert(err?.message || 'Không thể nhân bản nhóm data.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const requestDuplicateGroup = (group: DataGroup) => {
    showConfirm(
      `Nhân bản nhóm “${group.name}”?\n\nNhóm mới sẽ sao chép ${formatCount(group.activeMembershipCount)} data hiện có và được đặt tên “${group.name} - Bản sao”.`,
      () => handleDuplicateGroup(group),
      {
        title: 'Nhân bản nhóm data',
        confirmText: 'Nhân bản',
        cancelText: 'Huỷ',
        variant: 'primary'
      }
    )
  }

  const handleDeleteGroup = (group: DataGroup) => {
    if (!canManageGroup(group)) return
    setDeleteGroupCandidate(group)
    setDetachAutomationsOnDelete(true)
  }

  const confirmDeleteGroup = async () => {
    const api = getDataGroupApi()
    const group = deleteGroupCandidate
    if (!api || !group) return
    setBusyAction(`delete:${group.id}`)
    try {
      const result = await api.deleteDataGroup(
        group.id,
        createDataGroupRequestId(),
        detachAutomationsOnDelete
      )
      const remaining = groups.filter(item => item.id !== group.id)
      setGroups(remaining)
      setGroupTotal(previous => Math.max(0, previous - 1))
      if (activeGroupId === group.id) {
        const next = remaining[0] || null
        setActiveGroupId(next?.id || null)
        setActiveGroupSnapshot(next)
      }
      setDeleteGroupCandidate(null)
      const detachedCount = result.detachedAutomationCount || 0
      showAlert(
        detachedCount > 0
          ? `Đã xoá nhóm data và gỡ khỏi ${formatCount(detachedCount)} tự động hoá.`
          : 'Đã xoá nhóm data.',
        'success'
      )
      await notifyGroupsChanged()
    } catch (err: any) {
      console.error('Failed to delete data group:', err)
      showAlert(err?.message || 'Không thể xoá nhóm data.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const handleDropGroup = async (targetGroupId: number) => {
    const api = getDataGroupApi()
    const ownedGroups = groups.filter(canManageGroup)
    const sourceIndex = ownedGroups.findIndex(group => group.id === draggedGroupId)
    const targetIndex = ownedGroups.findIndex(group => group.id === targetGroupId)
    setDraggedGroupId(null)
    if (!api || !canReorderGroups || sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return

    const previous = groups
    const reordered = [...ownedGroups]
    const [moved] = reordered.splice(sourceIndex, 1)
    reordered.splice(targetIndex, 0, moved)
    const pageOffset = (groupPage - 1) * GROUP_PAGE_SIZE
    const normalized = reordered.map((group, index) => ({ ...group, sortOrder: pageOffset + index }))
    const mergeOwned = (owned: DataGroup[]) => {
      const byId = new Map(owned.map(group => [group.id, group]))
      return groups.map(group => byId.get(group.id) || group).sort((a, b) => a.sortOrder - b.sortOrder)
    }
    setGroups(mergeOwned(normalized))
    setBusyAction('reorder')
    try {
      const saved = await Promise.all(normalized.map(group => api.updateDataGroup({
        groupId: group.id,
        sortOrder: group.sortOrder
      })))
      const savedById = new Map(saved.map(group => [group.id, group]))
      setGroups(mergeOwned(normalized.map(group => savedById.get(group.id) || group)))
      await notifyGroupsChanged()
    } catch (err: any) {
      setGroups(previous)
      console.error('Failed to reorder data groups:', err)
      showAlert(err?.message || 'Không thể sắp xếp lại nhóm data.', 'error')
      await loadGroups({ silent: true })
    } finally {
      setBusyAction(null)
    }
  }

  const allMatchingMembersSelected = memberTotal > 0 && selectedMembershipIds.size === memberTotal

  useEffect(() => {
    if (pageSelectionRef.current) {
      pageSelectionRef.current.indeterminate = selectedMembershipIds.size > 0 && !allMatchingMembersSelected
    }
  }, [allMatchingMembersSelected, selectedMembershipIds.size])

  const toggleMember = (membershipId: number) => {
    if (selectingAllMembers) return
    setSelectedMembershipIds(previous => {
      const next = new Set(previous)
      if (next.has(membershipId)) next.delete(membershipId)
      else next.add(membershipId)
      return next
    })
  }

  const toggleAllMatchingMembers = async () => {
    if (!memberQuery || selectingAllMembers || memberTotal === 0) return
    if (allMatchingMembersSelected) {
      memberSelectionLoadSeqRef.current += 1
      setSelectedMembershipIds(new Set())
      return
    }

    const api = getDataGroupApi()
    if (!api) return
    const loadSeq = ++memberSelectionLoadSeqRef.current
    const selectionScope = memberSelectionScopeKey
    setSelectingAllMembers(true)
    try {
      const selectionQuery = { ...memberQuery, offset: undefined, limit: undefined }
      const result = await columnFilters.read(selectionQuery, undefined, 'ids', () => api.listDataGroupMemberIds(selectionQuery))
      if (
        loadSeq !== memberSelectionLoadSeqRef.current
        || selectionScope !== memberSelectionScopeRef.current
      ) return
      setSelectedMembershipIds(new Set(result.ids))
    } catch (err: any) {
      console.error('Failed to select filtered data-group members:', err)
      if (
        loadSeq === memberSelectionLoadSeqRef.current
        && selectionScope === memberSelectionScopeRef.current
      ) {
        showAlert(err?.message || 'Không thể chọn toàn bộ data phù hợp bộ lọc.', 'error')
      }
    } finally {
      if (
        loadSeq === memberSelectionLoadSeqRef.current
        && selectionScope === memberSelectionScopeRef.current
      ) setSelectingAllMembers(false)
    }
  }

  // Chọn theo khoảng STT (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 4): dùng lại đường "Chọn tất cả" (đọc mã theo bộ lọc đang xem,
  // đúng thứ tự trang) nhưng chỉ đọc đúng khoảng; bản backend cũ không nhận khoảng thì đọc đủ mã rồi cắt lấy khoảng.
  const readMemberRangeIds = async (range: RangeSelectRange): Promise<number[] | null> => {
    if (!memberQuery) return null
    const pageStart = (memberPage - 1) * MEMBER_PAGE_SIZE + 1
    const pageEnd = pageStart + members.length - 1
    if (!membersLoading && members.length > 0 && range.start >= pageStart && range.end <= pageEnd) {
      return members.slice(range.start - pageStart, range.end - pageStart + 1).map(member => member.id)
    }
    const api = getDataGroupApi()
    if (!api) return null
    const loadSeq = ++memberSelectionLoadSeqRef.current
    const selectionScope = memberSelectionScopeKey
    setSelectingAllMembers(true)
    try {
      const rangeQuery = { ...memberQuery, offset: range.start - 1, limit: range.end - range.start + 1 }
      const fullQuery = { ...memberQuery, offset: undefined, limit: undefined }
      const result = await columnFilters.read(rangeQuery, undefined, 'ids', () => api.listDataGroupMemberIds(fullQuery))
      if (loadSeq !== memberSelectionLoadSeqRef.current || selectionScope !== memberSelectionScopeRef.current) return null
      return result.available === false ? result.ids.slice(range.start - 1, range.end) : result.ids
    } finally {
      if (loadSeq === memberSelectionLoadSeqRef.current && selectionScope === memberSelectionScopeRef.current) setSelectingAllMembers(false)
    }
  }

  const handleMemberRange = async (mode: 'add' | 'remove', range: RangeSelectRange) => {
    if (mode === 'remove' && selectedMembershipIdsRef.current.size === 0) {
      showAlert(rangeUnselectMessage(0), 'success')
      return
    }
    let ids: number[] | null
    try {
      ids = await readMemberRangeIds(range)
    } catch (err: any) {
      console.error('Failed to select data-group members by range:', err)
      if (!String(err?.message).includes('Đã hủy lượt lọc')) showAlert(err?.message || 'Không thể đọc data để chọn theo khoảng.', 'error')
      return
    }
    if (!ids) return
    const span = { start: 1, end: ids.length }
    if (mode === 'add') {
      const result = addRangeToSelection(ids, span, selectedMembershipIdsRef.current, id => id)
      setSelectedMembershipIds(result.next)
      showAlert(rangeSelectionMessage(new Set(ids).size, result.skipped), 'success')
    } else {
      const result = removeRangeFromSelection(ids, span, selectedMembershipIdsRef.current, id => id)
      setSelectedMembershipIds(result.next)
      showAlert(rangeUnselectMessage(result.removed), 'success')
    }
  }

  const removeMemberships = (membershipIds: number[], label: string) => {
    if (!canEditGroup) return
    if (!activeGroupId || membershipIds.length === 0) return
    const api = getDataGroupApi()
    if (!api) return
    showConfirm(
      `Xoá ${label} khỏi nhóm? Data gốc sẽ không bị xoá.`,
      async () => {
        setBusyAction('remove')
        try {
          const result = await api.removeDataGroupMembers({
            groupId: activeGroupId,
            membershipIds,
            requestId: createDataGroupRequestId()
          })
          const removedIds = new Set(membershipIds)
          setSelectedMembershipIds(previous => new Set(Array.from(previous).filter(id => !removedIds.has(id))))
          adjustActiveGroupCount(-result.count)
          showAlert(`Đã xoá ${formatCount(result.count)} data khỏi nhóm.`, 'success')
          await Promise.all([
            loadMembers({ silent: true }),
            loadGroups({ silent: true }),
            notifyGroupsChanged()
          ])
        } catch (err: any) {
          console.error('Failed to remove data-group members:', err)
          showAlert(err?.message || 'Không thể xoá data khỏi nhóm.', 'error')
        } finally {
          setBusyAction(null)
        }
      },
      { title: 'Xoá data khỏi nhóm', confirmText: 'Xoá', variant: 'danger' }
    )
  }

  const handleOpenMoveModal = async () => {
    const api = getDataGroupApi()
    if (!api || !activeGroupId || selectedMembershipIds.size === 0) return
    setMoveModalOpen(true)
    setMoveTargetId(null)
    setMoveOnlyUnrestrictedTargets(false)
    setMoveTargetsLoading(true)
    try {
      const selectedIds = Array.from(selectedMembershipIds)
      const visibleSelectedMembers = members.filter(member => selectedMembershipIds.has(member.id))
      const selectedMembers = visibleSelectedMembers.length === selectedIds.length
        ? visibleSelectedMembers
        : await api.exportDataGroupMembers({ groupId: activeGroupId, ids: selectedIds })
      const selectedDataTypeIds = new Set<number>()
      let hasUnknownOrMixedOrigin = selectedMembers.length !== selectedIds.length

      for (const member of selectedMembers) {
        const currentOrigins = (member.provenance || []).filter(source => source.isCurrent)
        if (currentOrigins.length === 0) {
          hasUnknownOrMixedOrigin = true
          continue
        }
        for (const origin of currentOrigins) {
          const originDataTypeId = getProvenanceSemanticFields(origin).dataTypeCategoryItemId ?? null
          if (originDataTypeId == null) {
            hasUnknownOrMixedOrigin = true
          } else {
            selectedDataTypeIds.add(originDataTypeId)
          }
        }
      }
      if (selectedDataTypeIds.size > 1) hasUnknownOrMixedOrigin = true

      const compatibleDataTypeId = !canEditGroup ? getGroupDataTypeId(activeGroup) : !hasUnknownOrMixedOrigin && selectedDataTypeIds.size === 1
        ? Array.from(selectedDataTypeIds)[0]
        : null
      const onlyUnrestrictedTargets = compatibleDataTypeId == null
      setMoveOnlyUnrestrictedTargets(onlyUnrestrictedTargets)

      const allGroups = await listAllDataGroups(
        api,
        compatibleDataTypeId == null
          ? { ownedOnly: true }
          : { ownedOnly: true, compatibleDataTypeCategoryItemId: compatibleDataTypeId }
      )
      setMoveTargets(allGroups.filter(group => (
        group.id !== activeGroupId && canManageGroup(group)
        && (group.boundZaloAccountId == null || selectedMembers.every(member => member.sourceAccountId === group.boundZaloAccountId))
        && (
          getGroupDataTypeId(group) == null
          || (!onlyUnrestrictedTargets && getGroupDataTypeId(group) === compatibleDataTypeId)
        )
      )))
    } catch (err: any) {
      console.error('Failed to load move targets:', err)
      showAlert(err?.message || 'Không thể tải nhóm đích.', 'error')
    } finally {
      setMoveTargetsLoading(false)
    }
  }

  const handleMoveMemberships = async () => {
    const api = getDataGroupApi()
    if (!api || !activeGroupId || !moveTargetId || selectedMembershipIds.size === 0) return
    const membershipIds = Array.from(selectedMembershipIds)
    setBusyAction('move')
    const signature = JSON.stringify([activeGroupId, moveTargetId, membershipIds])
    if (copyRequest.current?.signature !== signature) copyRequest.current = { signature, id: createDataGroupRequestId() }
    try {
      const result = !canEditGroup ? await window.electronAPI.groupSharing.copy({ kind: 'data', groupId: activeGroupId, targetGroupId: moveTargetId, membershipIds, requestId: copyRequest.current.id }) : await api.moveDataGroupMembers({
        groupId: activeGroupId,
        targetGroupId: moveTargetId,
        membershipIds,
        requestId: createDataGroupRequestId()
      })
      copyRequest.current = null
      if (canEditGroup) adjustActiveGroupCount(-result.count)
      setSelectedMembershipIds(new Set())
      setMoveModalOpen(false)
      showAlert(`Đã ${canEditGroup ? 'chuyển' : 'sao chép'} ${formatCount(result.count)} data sang nhóm khác.`, 'success')
      await Promise.all([
        loadMembers({ silent: true }),
        loadGroups({ silent: true }),
        notifyGroupsChanged()
      ])
    } catch (err: any) {
      console.error('Failed to move data-group members:', err)
      showAlert(err?.message || 'Không thể chuyển data sang nhóm khác.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const getAccountDisplay = (member: DataGroupMember) => {
    if (!member.sourceAccountId && !member.sourceAccountName?.trim()) return null
    const account = accounts.find(item => item.id === member.sourceAccountId)
    return {
      name: member.sourceAccountName?.trim() || account?.name || 'Tài khoản',
      deleted: member.sourceAccountDeleted === true || account?.isDelete === true
    }
  }

  // Excel: cột nguồn (đủ nội dung bài) chỉ khi nhóm có data tìm được (V755); lỗi đọc nguồn thì xuất như cũ.
  const loadExportMemberSources = async (groupId: number, memberIds: number[]): Promise<Map<number, FindDataSourceSummary> | null> => {
    const call = window.electronAPI?.findDataSourcesCall
    if (!call || memberIds.length === 0) return null
    const map = new Map<number, FindDataSourceSummary>()
    try {
      for (let offset = 0; offset < memberIds.length; offset += FIND_DATA_SOURCES_LOOKUP_MAX) {
        const result = await call<FindDataSourcesMembersData>({
          action: 'members', groupId, memberIds: memberIds.slice(offset, offset + FIND_DATA_SOURCES_LOOKUP_MAX), includeContent: true
        })
        if (!result.ok || !result.data || result.data.restricted) return null
        for (const item of result.data.items) map.set(item.memberId, item)
      }
    } catch {
      return null
    }
    return map.size > 0 ? map : null
  }

  const handleExport = async () => {
    const api = getDataGroupApi()
    if (!api || !activeGroupId || !activeGroup) return
    const query: DataGroupMemberListQuery = selectedMembershipIds.size > 0
      ? { groupId: activeGroupId, ids: Array.from(selectedMembershipIds) }
      : { ...memberQuery!, offset: undefined, limit: undefined }
    setBusyAction('export')
    try {
      const exportedMembers = (await columnFilters.read(query, undefined, 'export', async () => ({members:await api.exportDataGroupMembers(query)}))).members
      if (exportedMembers.length === 0) {
        showAlert('Không có data để xuất.', 'error')
        return
      }
      const exportSources = await loadExportMemberSources(activeGroupId, exportedMembers.map(member => member.id))
      const rows = exportedMembers.map(member => {
        const account = getAccountDisplay(member)
        return {
          'Tên': member.zaloName || member.name || '',
          'Tên hiển thị': member.displayName || '',
          'UID': member.uid || '',
          'Số điện thoại': member.phone || '',
          'Email': member.email || '',
          'Link': member.url || '',
          'Tài khoản': account?.name || '—',
          'Tài khoản đã xoá': account?.deleted ? 'Có' : '',
          'Loại data': getMemberDataTypeLabel(member, activeGroup),
          'Trạng thái': getMemberStatus(member).label,
          'Danh sách': getMemberDatasetText(member) === '—' ? '' : getMemberDatasetText(member),
          'Nguồn data': getMemberSourceText(member) === '—' ? '' : getMemberSourceText(member),
          'Tự động hóa': getMemberAutomationText(member) === '—' ? '' : getMemberAutomationText(member),
          ...(exportSources ? findDataSourceExcelCells(exportSources.get(member.id)) : {})
        }
      })
      const worksheet = utils.json_to_sheet(appendFacebookGroupExportColumns(rows, exportedMembers.map(member => member.facebookGroupMetadata)))
      const workbook = utils.book_new()
      utils.book_append_sheet(workbook, worksheet, 'Nhóm data')
      writeFile(workbook, `nhom-data-${sanitizeFilename(activeGroup.name)}-${formatExportTimestamp()}.xlsx`)
      showAlert(`Đã xuất ${formatCount(exportedMembers.length)} data.`, 'success')
    } catch (err: any) {
      console.error('Failed to export data-group members:', err)
      showAlert(err?.message || 'Không thể xuất data.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const resetImportModal = () => {
    importRetryIdentityRef.current = null
    setImportModalOpen(false)
  }

  const ingestRows = async (
    rows: DataGroupIngestRow[],
    kind: 'manual' | 'upload' | 'scan',
    importSource?: ContactDatasetImportSource,
    sourceName?: string,
    identity?: { requestId: string; payloadHash: string },
    datasetName?: string | null,
    datasetId?: number | null,
    targetGroupId?: number,
    dataTypeCategoryItemId?: number | null,
    /** Cụm "đã bỏ qua …" của các dòng cửa sổ nhập đã lọc trước khi gửi (đã có trong nhóm, ở nhóm khác, ở chiến dịch khác). */
    filteredSummary?: string
  ) => {
    const api = getDataGroupApi()
    const destinationGroupId = targetGroupId || activeGroupId
    if (!api || !destinationGroupId || rows.length === 0) return
    setBusyAction('ingest')
    try {
      const result = await api.ingestDataGroup({
        requestId: identity?.requestId || createDataGroupRequestId(),
        groupId: destinationGroupId,
        kind,
        rows,
        dataTypeCategoryItemId: dataTypeCategoryItemId ?? null,
        datasetId: datasetId ?? null,
        datasetName: datasetName?.trim() || sourceName || null,
        importSource: importSource || null,
        sourceName: sourceName || datasetName?.trim() || null,
        payloadHash: identity?.payloadHash || null
      } as Parameters<DataGroupElectronAPI['ingestDataGroup']>[0])
      const added = result.insertedMembershipCount + result.reactivatedMembershipCount
      if (destinationGroupId === activeGroupId) adjustActiveGroupCount(added)
      const skipped = result.alreadyMemberCount + result.invalidCount + result.incompatibleCount + result.conflictCount
      const suffix = skipped > 0 ? ` · ${formatCount(skipped)} dòng không thêm mới` : ''
      showAlert(`Đã thêm ${formatCount(added)} data vào nhóm${suffix}${filteredSummary ? ` · ${filteredSummary}` : ''}.`, 'success')
      await Promise.all([
        loadMembers({ silent: true }),
        loadGroups({ silent: true }),
        notifyGroupsChanged()
      ])
      return result
    } catch (err: any) {
      console.error('Failed to ingest data-group rows:', err)
      showAlert(err?.message || 'Không thể thêm data vào nhóm.', 'error')
      throw err
    } finally {
      setBusyAction(null)
    }
  }

  const handleAdvancedImport = async (submission: CampaignDataUploadSubmission) => {
    if (!canEditGroup) return
    const target = availableImportTargets.find(item => item.value === importTargetValue)
      || availableImportTargets[0]
    if (!target) throw new Error('Loại nhóm này chưa hỗ trợ thêm data từ file.')
    const groupDataTypeId = getGroupDataTypeId(activeGroup)
    const targetDataType = dataTypeItems.find(item => item.code === target.dataTypeCode)
    const dataTypeCategoryItemId = groupDataTypeId ?? targetDataType?.id ?? null
    if (dataTypeCategoryItemId == null) {
      throw new Error(`Không tìm thấy loại data “${target.label}” trong danh mục.`)
    }
    const rows: DataGroupIngestRow[] = submission.rows.map(rawRow => {
      const uid = String(rawRow.uid || '').trim()
      const looksLikeUrl = target.value !== 'zalo_person_uid' && target.flatformType !== 'tiktok'
        && (/^https?:\/\//i.test(uid) || /(?:facebook\.com|zalo\.me|zaloapp\.com)\//i.test(uid))
      const row: DataGroupIngestRow = {
        name: String(rawRow.name || '').trim() || null,
        phone: String(rawRow.phone || '').trim() || null,
        email: String(rawRow.email || '').trim() || null,
        info1: String(rawRow.info1 || '').trim() || null,
        info2: String(rawRow.info2 || '').trim() || null,
        info3: String(rawRow.info3 || '').trim() || null,
        info4: String(rawRow.info4 || '').trim() || null,
        info5: String(rawRow.info5 || '').trim() || null,
        contactType: target.contactType,
        flatformType: target.flatformType,
        extraData: submission.sourceLink ? { sourceLink: submission.sourceLink } : undefined
      }
      if (target.contactType !== 'phone' && target.contactType !== 'email') {
        if (looksLikeUrl) row.url = uid
        else row.uid = uid || null
      }
      return row
    }).filter(row => Boolean(row.uid || row.url || row.phone || row.email || row.name))
    if (rows.length === 0) throw new Error('Không có data hợp lệ để thêm vào nhóm.')

    const payloadHash = await hashDataGroupImportPayload({
      groupId: activeGroupId,
      target: target.value,
      datasetName: submission.datasetName,
      importSource: submission.importSource,
      sourceLink: submission.sourceLink,
      rows
    })
    const previousIdentity = importRetryIdentityRef.current
    const identity = previousIdentity?.payloadHash === payloadHash
      ? previousIdentity
      : { payloadHash, requestId: createDataGroupRequestId() }
    importRetryIdentityRef.current = identity
    await ingestRows(
      rows,
      submission.importSource === 'textbox' ? 'manual' : 'upload',
      submission.importSource,
      submission.datasetName,
      identity,
      submission.datasetName,
      undefined,
      undefined,
      dataTypeCategoryItemId,
      // Tên danh sách đã do cửa sổ nhập đặt: có dòng bị lọc thì là danh sách mới, DB không gỡ data của lần nhập trước.
      dataGroupSkippedSummary({ duplicates: submission.duplicates, members: submission.members })
    )
  }

  const handleScanSelection = async (
    contacts: AutoAccountContact[],
    context?: DataScanSelectionContext,
    targetGroupId?: number
  ) => {
    const usesVirtualContactIds = context?.action === 'zalo_remarketing_customers'
    const relationshipKind = context?.action === 'zalo_group_members'
      ? 'zalo_group_members'
      : context?.action === 'zalo_remarketing_customers'
        ? 'zalo_remarketing_customers'
        : undefined
    const rows: DataGroupIngestRow[] = contacts.map(contact => {
      const account = accounts.find(item => item.id === contact.accountId)
      return {
        // Remarketing rows are projections of campaign details; their `id`
        // is not an auto_account_contacts PK and must never be resolved as one.
        contactId: usesVirtualContactIds ? undefined : contact.id,
        sourceAccountId: contact.accountId,
        relationshipKind,
        contactType: contact.contactType,
        flatformType: account?.flatformType || null,
        name: contact.name || null,
        uid: contact.uid || null,
        url: contact.url || null,
        phone: String(contact.extraData?.phone || '').trim() || null,
        extraData: contact.extraData
      }
    })
    const destinationGroup = scanTargetGroup?.id === targetGroupId ? scanTargetGroup : activeGroup
    const scanDataTypeCode = context?.action
      ? getDataScanActionTypeCode(context.action)
      : undefined
    const dataTypeCategoryItemId = getGroupDataTypeId(destinationGroup)
      ?? dataTypeItems.find(item => item.code === scanDataTypeCode)?.id
      ?? null
    if (dataTypeCategoryItemId == null) {
      throw new Error('Không xác định được loại data của dữ liệu quét.')
    }
    try {
      await ingestRows(
        rows,
        'scan',
        undefined,
        context?.datasetName || 'Dữ liệu quét',
        undefined,
        context?.datasetName || null,
        context?.datasetId ?? null,
        targetGroupId,
        dataTypeCategoryItemId
      )
    } catch (error) {
      // ingestRows already reports the specific error. Re-throw so the scan
      // picker stays open and the user can retry the same selection.
      throw error
    }
  }

  const openImportModal = () => {
    if (!canEditGroup) return
    if (!activeGroupId) return
    if (availableImportTargets.length === 0) {
      showAlert(`Loại “${getGroupDataTypeName(activeGroup)}” chưa hỗ trợ thêm từ file.`, 'error')
      return
    }
    if (!availableImportTargets.some(target => target.value === importTargetValue)) {
      setImportTargetValue(availableImportTargets[0].value)
    }
    setAddMenuOpen(false)
    setImportModalOpen(true)
  }

  const openScanPicker = () => {
    if (!canEditGroup) return
    if (!activeGroup) return
    if (availableScanActions.length === 0) {
      showAlert(`Loại “${getGroupDataTypeName(activeGroup)}” chưa hỗ trợ thêm từ dữ liệu quét.`, 'error')
      return
    }
    setAddMenuOpen(false)
    setScanTargetGroup(activeGroup)
    setShowScanPicker(true)
  }

  const memberRangeStart = memberTotal === 0 ? 0 : (memberPage - 1) * MEMBER_PAGE_SIZE + 1
  const memberRangeEnd = Math.min(memberPage * MEMBER_PAGE_SIZE, memberTotal)
  const groupRangeStart = groupTotal === 0 ? 0 : (groupPage - 1) * GROUP_PAGE_SIZE + 1
  const groupRangeEnd = Math.min(groupPage * GROUP_PAGE_SIZE, groupTotal)
  const importTarget = availableImportTargets.find(item => item.value === importTargetValue)
    || availableImportTargets[0]
    || IMPORT_TARGETS[0]
  // Cửa sổ "Thêm data từ file" → khung "Lọc trùng dữ liệu". Với chiến dịch (V491/V493, chỉ nhận SĐT): "tài khoản đang
  // chọn" là tài khoản Zalo gắn với nhóm; nhóm không gắn tài khoản thì chỉ còn "Chỉ trong file này" và "Với các tài
  // khoản Zalo bạn chọn". Cửa sổ tự đọc công tắc, không gọi thêm máy chủ ở đây.
  const importDuplicateCheck = useMemo<CampaignImportDuplicateCheck | undefined>(() => {
    if (!canEditGroup || importTarget.contactType !== 'phone') return undefined
    const boundId = activeGroup?.boundZaloAccountId
    return { currentAccounts: boundId ? [{ id: boundId, name: activeGroup?.boundZaloAccountName || `Tài khoản ${boundId}` }] : [] }
  }, [canEditGroup, importTarget.contactType, activeGroup?.boundZaloAccountId, activeGroup?.boundZaloAccountName])
  // Với data đã có trong nhóm (V519/V522): máy chủ cho biết dòng nào đã có trong nhóm này và ở nhóm data khác của nhân
  // viên. Chỉ chủ nhóm thêm được data, và chỉ loại data hàm đọc đối chiếu được.
  const importMemberContactType = MEMBER_MATCH_CONTACT_TYPES[importTarget.value]
  const importMemberCheck = useMemo<CampaignImportMemberCheck | undefined>(() => {
    if (!canEditGroup || !activeGroupId || !importMemberContactType) return undefined
    return { groupId: activeGroupId, contactType: importMemberContactType, loadOtherGroups: () => loadOtherOwnedDataGroups(activeGroupId) }
  }, [canEditGroup, activeGroupId, importMemberContactType])
  // Nhóm gắn tài khoản Zalo thì DB không thêm lại data đã có trong nhóm. Nhóm không gắn tài khoản chỉ nhận ra data trong
  // cùng một danh sách, nên chữ trên cửa sổ nhập phải nói đúng điều đó khi chưa đối chiếu được.
  const importDestination = useMemo<CampaignImportDestination | undefined>(() => {
    if (!activeGroup) return undefined
    const skipsExistingMembers = Boolean(activeGroup.boundZaloAccountId)
    return {
      kind: 'dataGroup',
      name: activeGroup.name,
      skipsExistingMembers,
      memberCheck: importMemberCheck,
      duplicateNote: !importMemberCheck
        ? 'hệ thống bỏ dòng lặp trong file. Loại data này chưa đối chiếu được với data đã có trong nhóm.'
        : skipsExistingMembers
          ? 'hệ thống bỏ dòng lặp trong file và data đã có trong nhóm.'
          : 'hệ thống bỏ dòng lặp trong file. Nhóm không gắn tài khoản Zalo nên data đã có trong nhóm từ lần nhập khác vẫn được thêm thành dòng mới.'
    }
  }, [activeGroup, importMemberCheck])
  const visiblePanelCampaigns = useMemo(() => {
    const campaigns = panelData?.campaigns || []
    if (campaignStatusFilter === 'running') return campaigns.filter(campaign => campaign.status === 'đang chạy')
    if (campaignStatusFilter === 'paused') return campaigns.filter(campaign => campaign.status === 'tạm dừng')
    if (campaignStatusFilter === 'error') return campaigns.filter(campaign => campaign.status === 'lỗi')
    if (campaignStatusFilter === 'completed') return campaigns.filter(campaign => campaign.status === 'hoàn thành')
    return campaigns
  }, [campaignStatusFilter, panelData?.campaigns])

  const handleSaveNote = async () => {
    if (!canEditGroup) return
    if (!activeGroupId) return
    const api = getDataGroupApi()
    if (!api?.updateDataGroupNote) return
    setBusyAction('save-note')
    try {
      const result = await api.updateDataGroupNote(activeGroupId, noteDraft.trim() || null)
      setPanelData(previous => previous ? {
        ...previous,
        group: { ...previous.group, note: result.note, updatedAt: result.updatedAt }
      } : previous)
      setNoteDraft(result.note || '')
      setNoteEditing(false)
      showAlert('Đã lưu ghi chú nhóm data.', 'success')
    } catch (err: any) {
      console.error('Failed to update Data Group note:', err)
      showAlert(err?.message || 'Không thể lưu ghi chú nhóm data.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const openPanelCampaign = (campaign: DataGroupPanelCampaign) => {
    if (!canOpenCampaignForm(campaign.status)) {
      showAlert('Chỉ có thể mở form chiến dịch khi trạng thái là "chờ xử lý" hoặc "tạm dừng".', 'info')
      return
    }
    if (onOpenCampaign) {
      onOpenCampaign(campaign.id, { openFormIfEditable: true })
      return
    }
    window.dispatchEvent(new CustomEvent('aka-agent:data-group-campaign-navigate', {
      detail: { mode: 'open', campaignId: campaign.id, openFormIfEditable: true }
    }))
  }

  const handlePanelCampaignSecondary = async (campaign: DataGroupPanelCampaign) => {
    const nextStatus = campaign.status === 'tạm dừng'
      ? 'chờ xử lý'
      : campaign.status === 'đang chạy' || campaign.status === 'chờ xử lý'
        ? 'tạm dừng'
        : null
    if (!nextStatus) {
      setSelectedPanelCampaign(null)
      return
    }
    const actionKey = `campaign-status:${campaign.id}`
    if (busyAction === actionKey) return
    setBusyAction(actionKey)
    try {
      await updateCampaign(campaign.id, { status: nextStatus })
      await loadPanel()
      showAlert(
        nextStatus === 'tạm dừng'
          ? `Đã tạm dừng chiến dịch “${campaign.name}”.`
          : `Đã tiếp tục chiến dịch “${campaign.name}”.`,
        'success'
      )
    } catch (err: any) {
      console.error('Failed to update linked campaign status:', err)
      showAlert(
        err?.message || (nextStatus === 'tạm dừng'
          ? `Không thể tạm dừng chiến dịch “${campaign.name}”.`
          : `Không thể tiếp tục chiến dịch “${campaign.name}”.`),
        'error'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const createCampaignFromPanel = () => {
    if (!activeGroup) return
    if (onCreateCampaignFromGroup) {
      onCreateCampaignFromGroup(activeGroup)
      return
    }
    window.dispatchEvent(new CustomEvent('aka-agent:data-group-campaign-navigate', {
      detail: { mode: 'create', group: activeGroup }
    }))
  }

  const dataGroupApi = getDataGroupApi()
  const formOpen = creatingGroup || editingGroup !== null
  const formName = creatingGroup ? newGroupName : editingGroupName
  const formTypeId = creatingGroup ? newGroupDataTypeCategoryItemId : editingGroupDataTypeCategoryItemId
  const formAccountId = creatingGroup ? newGroupBoundAccountId : editingGroupBoundAccountId
  const formAccountOptions = creatingGroup ? createAccountOptions : editAccountOptions
  const formColor = creatingGroup ? newGroupColor : editingGroupColor
  const formBusy = busyAction !== null
  const closeGroupForm = () => {
    if (formBusy) return
    setCreatingGroup(false)
    setEditingGroup(null)
  }

  const modal = (
    <div className="data-group-manager-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className={`data-group-manager-modal${selectionMode ? ' is-picker' : ''}${fullscreen ? ' is-fullscreen' : ''}`} role="dialog" aria-modal="true" aria-label="Quản lý nhóm data" inert={creatingGroup || editingGroup !== null || externalSyncDialogOpen}>
        <header className="data-group-manager-header">
          <span className="data-group-manager-header-icon"><Folder size={19} /></span>
          <div className="data-group-manager-heading">
            <h2>Quản lý nhóm data</h2>
            <p>Nhóm dùng chung cho mọi tài khoản &amp; loại data · thêm data từ file hoặc từ dữ liệu quét</p>
          </div>
          <button type="button" className="btn-icon" onClick={() => setFullscreen(value => !value)} title={fullscreen ? 'Thu nhỏ form data' : 'Toàn màn hình form data'} aria-label={fullscreen ? 'Thu nhỏ form data' : 'Toàn màn hình form data'} aria-pressed={fullscreen}>
            {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button type="button" className="btn-icon" onClick={onClose} title="Đóng"><X size={18} /></button>
        </header>

          {externalSyncDialogOpen && activeGroup && <DataGroupFormDialog title="Đồng bộ ngoài" busy={false} onClose={() => setExternalSyncDialogOpen(false)} className="sheet-sync-narrow-dialog">
            <DataGroupExternalSyncPanel key={`${activeGroup.id}:${activeGroup.dataTypeCode}:${activeGroup.boundZaloAccountId}`} group={{ ...activeGroup, dataTypeCode: activeGroupDataTypeCode as DataGroup['dataTypeCode'] }} onCountChange={setExternalSyncCount} onChanged={() => { void loadPanel() }} onSynced={refreshSyncedData} />
          </DataGroupFormDialog>}

        <DataGroupWorkspace showInfo={!selectionMode} defaultInfoWidth={372}>
          <aside className="data-group-manager-sidebar">
            <div className="data-group-manager-sidebar-head">
              <div className="data-group-manager-section-title">
                <span>Nhóm data</span>
                <span className="data-group-manager-count-pill">{formatCount(groupTotal)} nhóm</span>
                <button type="button" className="btn-icon data-group-manager-list-refresh" onClick={() => void refreshList('groups')} disabled={groupsLoading || selectingAllMembers || busyAction !== null} title="Làm mới danh sách nhóm" aria-label="Làm mới danh sách nhóm" aria-busy={groupsLoading}>
                  <RefreshCw size={15} className={groupsLoading ? 'spin' : undefined} />
                </button>
              </div>
              <label className="data-group-manager-search-field">
                <Search size={15} />
                <input
                  value={groupSearch}
                  onChange={event => {
                    setGroupSearch(event.target.value)
                    setGroupPage(1)
                  }}
                  placeholder="Tìm nhóm..."
                />
              </label>
              <select
                className="stepper-input data-group-manager-sidebar-type-filter"
                value={groupDataTypeFilterId}
                onChange={event => {
                  setGroupDataTypeFilterId(event.target.value ? Number(event.target.value) : '')
                  setGroupPage(1)
                }}
                disabled={groupsLoading || dataTypesLoading}
                aria-label="Lọc nhóm theo loại data"
              >
                <option value="">Tất cả loại nhóm</option>
                {dataTypeItems.map(item => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
              <button type="button" className="btn btn-primary data-group-manager-create-button" disabled={busyAction !== null} onClick={() => {
                setNewGroupName(createDefaultDataGroupName())
                setNewGroupDataTypeCategoryItemId('')
                setNewGroupBoundAccountId('')
                setCreatingGroup(true)
              }}>
                <Plus size={15} /> Thêm nhóm
              </button>
            </div>

            <div className="data-group-manager-group-list">
              {apiUnavailable ? (
                <div className="data-group-manager-empty"><Database size={30} /><span>Chức năng nhóm data mới chưa sẵn sàng.</span></div>
              ) : groupsLoading ? (
                <div className="data-group-manager-empty"><LoaderCircle size={24} className="spin" /><span>Đang tải nhóm data...</span></div>
              ) : groups.length === 0 ? (
                <div className="data-group-manager-empty"><Folder size={32} /><span>Chưa có nhóm data.<br />Bấm “Thêm nhóm” để tạo mới.</span></div>
              ) : groups.map(group => {
                const isActive = group.id === activeGroupId
                const rowBusy = busyAction?.endsWith(`:${group.id}`) === true
                return (
                  <div
                    key={group.id}
                    className={`data-group-manager-group-row${isActive ? ' is-active' : ''}${draggedGroupId === group.id ? ' is-dragging' : ''}`}
                    onClick={() => selectGroup(group)}
                    draggable={canManageGroup(group) && canReorderGroups && !rowBusy && busyAction !== 'reorder'}
                    onDragStart={event => {
                      if (!canReorderGroups || !canManageGroup(group)) {
                        event.preventDefault()
                        return
                      }
                      setDraggedGroupId(group.id)
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', String(group.id))
                    }}
                    onDragEnd={() => setDraggedGroupId(null)}
                    onDragOver={event => {
                      if (canManageGroup(group) && canReorderGroups && draggedGroupId && draggedGroupId !== group.id) {
                        event.preventDefault()
                        event.dataTransfer.dropEffect = 'move'
                      }
                    }}
                    onDrop={event => {
                      event.preventDefault()
                      event.stopPropagation()
                      void handleDropGroup(group.id)
                    }}
                  >
                    <GripVertical
                      className={`data-group-manager-drag-handle${canReorderGroups ? '' : ' is-disabled'}`}
                      size={14}
                      aria-label={canReorderGroups ? 'Kéo để sắp xếp' : 'Không thể sắp xếp khi danh sách đang được lọc'}
                    />
                    <label className="data-group-color-input is-compact" title="Đổi màu nhóm" onClick={event => event.stopPropagation()}>
                      <span style={{ background: group.color || DEFAULT_GROUP_COLOR }} />
                      <input
                        type="color"
                        value={group.color || DEFAULT_GROUP_COLOR}
                        onChange={event => void handleChangeGroupColor(group, event.target.value)}
                        disabled={rowBusy || !canManageGroup(group)}
                      />
                    </label>
                    <div className="data-group-manager-group-main">
                      <div className="data-group-manager-group-name-row">
                        <div className="data-group-manager-group-name" title={group.name}>{group.name}</div>
                        <button
                          type="button"
                          className="data-group-manager-id-copy"
                          onClick={event => {
                            event.stopPropagation()
                            void copyGroupId(group.id)
                          }}
                          title={`Sao chép ID nhóm ${group.id}`}
                          aria-label={`Sao chép ID nhóm ${group.id}`}
                        >
                          <span>ID: {group.id}</span>
                          <Copy size={11} />
                        </button>
                      </div>
                      <div className="data-group-manager-group-meta">
                        <span>{formatCount(group.activeMembershipCount)} data</span>
                        <span className="data-group-manager-type-badge">{getGroupDataTypeName(group)}</span>
                        {group.boundZaloAccountId && <span title="Tài khoản Zalo đã gắn">{group.boundZaloAccountName || `Tài khoản ${group.boundZaloAccountId}`}</span>}
                      </div>
                      <GroupSharingBadge access={group.access} />
                    </div>
                    <div className="data-group-manager-group-actions">
                      <button type="button" className="btn-icon" onClick={event => {
                        event.stopPropagation()
                        startRenameGroup(group)
                      }} disabled={busyAction !== null || !canManageGroup(group)} title="Sửa nhóm"><Pencil size={13} /></button>
                      <button type="button" className="btn-icon" onClick={event => {
                        event.stopPropagation()
                        requestDuplicateGroup(group)
                      }} disabled={rowBusy} title="Nhân bản"><Copy size={13} /></button>
                      <button type="button" className="btn-icon data-group-manager-delete-action" onClick={event => {
                        event.stopPropagation()
                        handleDeleteGroup(group)
                      }} disabled={rowBusy || !canManageGroup(group)} title="Xoá nhóm"><Trash2 size={13} /></button>
                    </div>
                  </div>
                )
              })}
            </div>

            {groupPageCount > 1 && (
              <div className="data-group-manager-sidebar-pager">
                <span>{groupRangeStart}–{groupRangeEnd} / {formatCount(groupTotal)}</span>
                <div>
                  <button type="button" className="btn-icon" onClick={() => setGroupPage(page => Math.max(1, page - 1))} disabled={groupPage <= 1 || groupsLoading}><ChevronLeft size={14} /></button>
                  <span>{groupPage}/{groupPageCount}</span>
                  <button type="button" className="btn-icon" onClick={() => setGroupPage(page => Math.min(groupPageCount, page + 1))} disabled={groupPage >= groupPageCount || groupsLoading}><ChevronRight size={14} /></button>
                </div>
              </div>
            )}
          </aside>

          <main className="data-group-manager-content">
            <div className="data-group-manager-active-header">
              <div className="data-group-manager-active-title">
                <span className="data-group-manager-active-color" style={{ background: activeGroup?.color || 'var(--text-tertiary)' }} />
                <div>
                  <div className="data-group-manager-active-name-row">
                    <h3 title={activeGroup?.name}>{activeGroup?.name || 'Chưa chọn nhóm'}</h3>
                    {activeGroup && (
                      <button
                        type="button"
                        className="data-group-manager-id-copy is-active-header"
                        onClick={() => void copyGroupId(activeGroup.id)}
                        title={`Sao chép ID nhóm ${activeGroup.id}`}
                        aria-label={`Sao chép ID nhóm ${activeGroup.id}`}
                      >
                        <span>ID: {activeGroup.id}</span>
                        <Copy size={12} />
                      </button>
                    )}
                  </div>
                  <div className="data-group-manager-active-meta">
                    <span>{activeGroup ? `${formatCount(activeGroup.activeMembershipCount)} data trong nhóm` : 'Chọn một nhóm để xem data'}</span>
                    {activeGroup && (
                      <span
                        className="data-group-manager-type-badge"
                        title={
                          isDatasetAutoGroup(activeGroup)
                            ? 'Loại của nhóm tự sinh được đồng bộ từ dataset'
                            : 'Loại data của nhóm; bấm biểu tượng sửa ở danh sách nhóm để thay đổi'
                        }
                      >
                        {getGroupDataTypeName(activeGroup)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {!selectionMode && canEditGroup && activeGroup && <button type="button" className="btn data-group-sync-narrow-button" onClick={() => setExternalSyncDialogOpen(true)}><RefreshCw size={14} />Đồng bộ ngoài</button>}
              <div className="data-group-manager-context-filters">
                <label>
                  <span>Tài khoản</span>
                  <select value={accountFilterId} onChange={event => {
                    columnFilters.remove('account'); setAccountFilterId(event.target.value ? Number(event.target.value) : '')
                    setMemberPage(1)
                  }} disabled={!activeGroupId || lockContext}>
                    <option value="">Tất cả tài khoản</option>
                    {accountOptions.map(option => (
                      <option key={option.id} value={option.id}>{option.name}{option.deleted ? ' (đã xoá)' : ''}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Loại data</span>
                  <select value={dataTypeFilterId} onChange={event => {
                    columnFilters.remove('dataType'); setDataTypeFilterId(event.target.value ? Number(event.target.value) : '')
                    setMemberPage(1)
                  }} disabled={!activeGroupId || lockContext || dataTypesLoading}>
                    <option value="">
                      {lockContext && initialContactType
                        ? getContactTypeLabel(initialContactType, initialPlatform)
                        : 'Tất cả loại data'}
                    </option>
                    {dataTypeItems.map(item => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="data-group-manager-filter-bar">
              <label className="data-group-manager-search-field is-member-search">
                <Search size={15} />
                <input
                  value={memberSearch}
                  onChange={event => {
                    setMemberSearch(event.target.value)
                    setMemberPage(1)
                  }}
                  placeholder="Tìm theo tên, UID, SĐT hoặc link..."
                  disabled={!activeGroupId}
                />
              </label>
              <label className="data-group-manager-inline-filter">
                <span>Nguồn dữ liệu</span>
                <select value={sourceFilter} aria-label="Nguồn dữ liệu" onChange={event => { setSourceFilter(event.target.value); setMemberPage(1) }} disabled={!activeGroupId}>
                  <option value="">Tất cả nguồn</option>
                  <option value="upload">Upload data</option><option value="scan">Quét data</option>
                  <option value="automation">Tự động hóa</option><option value="dynamic_filter">Bộ lọc động</option><option value="external_sync">Đồng bộ ngoài</option>
                </select>
              </label>
              <label className="data-group-manager-inline-filter">
                <span>Hiển thị</span>
                <select value={statusFilter} onChange={event => {
                  columnFilters.remove('status'); setStatusFilter(event.target.value as DataGroupMemberStatusFilter)
                  setMemberPage(1)
                }} disabled={!activeGroupId}>
                  {STATUS_FILTER_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="data-group-manager-inline-filter">
                <span>Danh sách</span>
                <select value={datasetFilterId} onChange={event => {
                  setDatasetFilterId(event.target.value ? Number(event.target.value) : '')
                  setMemberPage(1)
                }} disabled={!activeGroupId}>
                  <option value="">Tất cả danh sách</option>
                  {datasetOptions.map(option => (
                    <option key={option.id} value={option.id}>
                      {option.name}{option.dataTypeName ? ` · ${option.dataTypeName}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="data-group-manager-action-bar">
              {selectedMembershipIds.size > 0 ? (
                <div className="data-group-manager-selection-actions">
                  <span className="data-group-manager-selection-pill">{formatCount(selectedMembershipIds.size)} data đã chọn</span>
                  <button type="button" className="btn btn-secondary btn-sm text-error" onClick={() => removeMemberships(Array.from(selectedMembershipIds), `${formatCount(selectedMembershipIds.size)} data đã chọn`)} disabled={!canEditGroup || busyAction !== null || selectingAllMembers || memberSearchPending || membersLoading}>
                    <Trash2 size={13} /> Xoá khỏi nhóm
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleOpenMoveModal()} disabled={busyAction !== null || selectingAllMembers || memberSearchPending || membersLoading}>
                    <ArrowRightLeft size={13} /> {canEditGroup ? 'Chuyển nhóm' : 'Sao chép vào nhóm riêng'}
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport()} disabled={busyAction !== null || selectingAllMembers || memberSearchPending || membersLoading}>
                    {busyAction === 'export' ? <LoaderCircle size={13} className="spin" /> : <Download size={13} />}
                    Xuất Excel
                  </button>
                </div>
              ) : (
                <span className="data-group-manager-action-hint">Chọn data để xoá, chuyển nhóm hoặc xuất file</span>
              )}
              <div className="data-group-manager-action-right">
                <div className="data-group-manager-add-menu-wrap" ref={addMenuRef}>
                  <button type="button" className="btn btn-primary btn-sm data-group-manager-add-button" onClick={() => setAddMenuOpen(open => !open)} disabled={!canEditGroup}>
                    <Plus size={14} /> Thêm data vào nhóm <span className="data-group-manager-add-divider" aria-hidden="true" /> <ChevronDown size={14} />
                  </button>
                  {addMenuOpen && (
                    <div className="data-group-manager-add-menu">
                      <button
                        type="button"
                        onClick={openImportModal}
                        disabled={availableImportTargets.length === 0}
                        title={availableImportTargets.length === 0 ? 'Loại nhóm này chưa hỗ trợ thêm từ file' : undefined}
                      >
                        <span className="is-file"><FileSpreadsheet size={17} /></span>
                        <span><strong>Thêm từ file data</strong><small>Dán danh sách, Excel/CSV hoặc file khách hàng</small></span>
                      </button>
                      <button
                        type="button"
                        onClick={openScanPicker}
                        disabled={availableScanActions.length === 0}
                        title={availableScanActions.length === 0 ? 'Loại nhóm này chưa hỗ trợ thêm từ dữ liệu quét' : undefined}
                      >
                        <span className="is-scan"><Database size={17} /></span>
                        <span><strong>Thêm từ dữ liệu quét</strong><small>Bạn bè, group, like, comment và danh sách đã quét</small></span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <ColumnFilterBar controller={columnFilters} options={{accounts:accountOptions.map(a=>({value:String(a.id),label:a.name})),dataTypes:dataTypeItems.map(t=>({value:String(t.id),label:t.name}))}} />
            <div className="data-group-manager-table-wrap">
              <table className="data-group-manager-table">
                <thead>
                  <tr>
                    <th className="is-checkbox">
                      <input
                        ref={pageSelectionRef}
                        type="checkbox"
                        checked={allMatchingMembersSelected}
                        onChange={() => void toggleAllMatchingMembers()}
                        disabled={memberTotal === 0 || membersLoading || selectingAllMembers || memberSearchPending}
                        aria-label="Chọn toàn bộ data phù hợp bộ lọc"
                        title={selectingAllMembers ? 'Đang chọn toàn bộ data...' : 'Chọn toàn bộ data phù hợp bộ lọc'}
                      />
                    </th>
                    <th className="is-stt">STT</th>
                    <ColumnFilterHeader controller={columnFilters} field="name">Tên</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="displayName">Tên hiển thị</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="uid">UID</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="phone">Số điện thoại</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="url">Link</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="account">Tài khoản</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="dataType">Loại data</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="status">Trạng thái</ColumnFilterHeader>
                    <ColumnFilterHeader controller={columnFilters} field="source" className="is-source">Nguồn data chính</ColumnFilterHeader>
                    {showSourceColumn && <th className="is-source">{FIND_DATA_SOURCE_COLUMN_LABEL}</th>}
                    <ColumnFilterHeader controller={columnFilters} field="automation" className="is-automation">Tự động hóa</ColumnFilterHeader>
                    <th className="is-action"></th>
                  </tr>
                </thead>
                <tbody>
                  {!activeGroupId ? (
                    <tr><td colSpan={memberTableColumns}><div className="data-group-manager-table-empty"><Database size={36} /><span>Chọn một nhóm ở bên trái để xem data.</span></div></td></tr>
                  ) : membersLoading ? (
                    <tr><td colSpan={memberTableColumns}><div className="data-group-manager-table-empty"><LoaderCircle size={24} className="spin" /><span>Đang tải data trong nhóm...</span></div></td></tr>
                  ) : members.length === 0 ? (
                    <tr><td colSpan={memberTableColumns}><div className="data-group-manager-table-empty"><Database size={36} /><span>Không có data phù hợp với bộ lọc.</span><button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddMenuOpen(true)}><Plus size={13} /> Thêm data vào nhóm</button></div></td></tr>
                  ) : members.map((member, memberIndex) => {
                    const account = getAccountDisplay(member)
                    const status = getMemberStatus(member)
                    const selected = selectedMembershipIds.has(member.id)
                    return (
                      <tr key={member.id} className={selected ? 'is-selected' : ''}>
                        <td className="is-checkbox"><input type="checkbox" checked={selected} onChange={() => toggleMember(member.id)} disabled={selectingAllMembers || memberSearchPending || membersLoading} aria-label={`Chọn ${member.name || 'data'}`} /></td>
                        <td className="is-stt">{formatCount((memberPage - 1) * MEMBER_PAGE_SIZE + memberIndex + 1)}</td>
                        <td className="is-name" title={(member.provenance || []).length > 0 ? `${member.name || member.email || 'Data'} · ${getMemberSourceText(member)}` : member.name || member.email || undefined}>
                          {(member.provenance || []).length > 0 ? (
                            <button type="button" className="data-group-manager-name-button" onClick={() => setProvenanceMember(member)}>
                              {member.zaloName || member.name || member.email || '—'}
                            </button>
                          ) : member.zaloName || member.name || member.email || '—'}
                        </td>
                        <td title={member.displayName || undefined}>{member.displayName || '—'}</td>
                        <td className="is-uid" title={member.uid || member.email || undefined}>{member.uid || member.email || '—'}</td>
                        <td title={member.phone || undefined}>{member.phone || '—'}</td>
                        <td className="is-link" title={member.url || undefined}>{member.url || '—'}</td>
                        <td>
                          {account ? (
                            <span className="data-group-manager-account-cell" title={account.name}>
                              <span>{account.name}</span>
                              {account.deleted && <em>Đã xoá</em>}
                            </span>
                          ) : <span className="data-group-manager-accountless">—</span>}
                        </td>
                        <td><span className="data-group-manager-type-badge">{getMemberDataTypeLabel(member, activeGroup)}</span></td>
                        <td><span className={`data-group-manager-status ${status.tone}`}>{status.label}</span></td>
                        <td className="is-source" title={getMemberSourceText(member) === '—' ? undefined : getMemberSourceText(member)}>
                          {getMemberSourceText(member) === '—' ? '—' : (
                            <button type="button" className="data-group-manager-source-button" onClick={() => setProvenanceMember(member)}>
                              {getMemberSourceText(member)}
                            </button>
                          )}
                        </td>
                        {showSourceColumn && (
                          <td className="is-source">
                            <FindDataSourceCell summary={memberSources.get(member.id)} onOpen={() => setSourcePanelMember(member)} />
                          </td>
                        )}
                        <td className="is-automation" title={getMemberAutomationText(member) === '—' ? undefined : getMemberAutomationText(member)}>
                          {getMemberAutomationText(member) === '—' ? '—' : (
                            <button type="button" className="data-group-manager-source-button" onClick={() => setProvenanceMember(member)}>
                              <Zap size={13} />
                              <span>{getMemberAutomationText(member)}</span>
                            </button>
                          )}
                        </td>
                        <td className="is-action"><button type="button" className="btn-icon data-group-manager-delete-action" onClick={() => removeMemberships([member.id], `“${member.name || member.uid || 'data này'}”`)} title="Xoá khỏi nhóm" disabled={!canEditGroup || selectingAllMembers || memberSearchPending || membersLoading}><Trash2 size={13} /></button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {activeGroupId && memberTotal > 0 && (
              <RangeSelectBar
                className="data-group-member-range"
                total={memberTotal}
                maxRows={RANGE_SELECTION_MAX_ROWS}
                busy={membersLoading || selectingAllMembers || memberSearchPending}
                onAdd={range => handleMemberRange('add', range)}
                onRemove={range => handleMemberRange('remove', range)}
              />
            )}
            <div className="data-group-manager-member-pager">
              <span>Hiển thị {formatCount(memberRangeStart)}–{formatCount(memberRangeEnd)} / {formatCount(memberTotal)} data</span>
              <button type="button" className="btn-icon data-group-manager-list-refresh" onClick={() => void refreshList('members')} disabled={!activeGroupId || membersLoading || memberSearchPending || selectingAllMembers || busyAction !== null} title="Làm mới danh sách data" aria-label="Làm mới danh sách data" aria-busy={membersLoading}>
                <RefreshCw size={15} className={membersLoading ? 'spin' : undefined} />
              </button>
              <div>
                <button type="button" className="btn-icon" onClick={() => setMemberPage(page => Math.max(1, page - 1))} disabled={memberPage <= 1 || membersLoading}><ChevronLeft size={15} /></button>
                <span>Trang {memberPage}/{memberPageCount}</span>
                <button type="button" className="btn-icon" onClick={() => setMemberPage(page => Math.min(memberPageCount, page + 1))} disabled={memberPage >= memberPageCount || membersLoading}><ChevronRight size={15} /></button>
              </div>
            </div>
          </main>

          {!selectionMode && (
            <aside className="data-group-info-panel" aria-label="Thông tin nhóm data">
              <div className="data-group-info-header">
                <div className="data-group-info-tabs" role="tablist" aria-label="Panel nhóm data">
                  <button type="button" role="tab" aria-selected={infoPanelTab === 'info'} className={infoPanelTab === 'info' ? 'is-active' : ''} onClick={() => setInfoPanelTab('info')}>Thông tin</button>
                  <button type="button" style={{ display: canEditGroup ? undefined : 'none' }} role="tab" aria-selected={infoPanelTab === 'dynamic-filter'} className={infoPanelTab === 'dynamic-filter' ? 'is-active' : ''} onClick={() => setInfoPanelTab('dynamic-filter')}>Bộ lọc động <span>{dynamicFilterRuleCount}</span></button>
                  <button type="button" style={{ display: canEditGroup ? undefined : 'none' }} role="tab" aria-selected={infoPanelTab === 'external-sync'} className={infoPanelTab === 'external-sync' ? 'is-active' : ''} onClick={() => setInfoPanelTab('external-sync')}>Đồng bộ ngoài <span>{externalSyncCount}</span></button>
                </div>
                {infoPanelTab === 'info' && (
                  <div className="data-group-info-header-actions">
                    <button type="button" className="btn-icon" onClick={() => activeGroup && void copyGroupId(activeGroup.id)} disabled={!activeGroup} title="Sao chép ID"><Copy size={14} /></button>
                    <button type="button" className="btn-icon" onClick={() => activeGroup && requestDuplicateGroup(activeGroup)} disabled={!activeGroup || busyAction !== null} title="Nhân bản nhóm"><Copy size={14} /></button>
                    <button type="button" className="btn-icon" onClick={() => void handleExport()} disabled={!activeGroup || busyAction !== null} title="Xuất Excel"><Download size={14} /></button>
                    <button type="button" className="btn-icon is-primary" onClick={() => setAddMenuOpen(true)} disabled={!canEditGroup} title="Thêm data"><Plus size={14} /></button>
                  </div>
                )}
              </div>

              {canEditGroup && infoPanelTab === 'external-sync' ? (
                activeGroup ? !externalSyncDialogOpen && <DataGroupExternalSyncPanel key={`${activeGroup.id}:${activeGroup.dataTypeCode}:${activeGroup.boundZaloAccountId}`} group={{ ...activeGroup, dataTypeCode: activeGroupDataTypeCode as DataGroup['dataTypeCode'] }} active={externalSyncPanelWide} onCountChange={setExternalSyncCount} onChanged={() => { void loadPanel() }} onSynced={refreshSyncedData} />
                  : <div className="data-group-info-empty">Chọn nhóm để cấu hình đồng bộ.</div>
              ) : canEditGroup && infoPanelTab === 'dynamic-filter' && activeGroup && dataGroupApi ? (
                <DataGroupDynamicFilterPanel
                  api={dataGroupApi}
                  groupId={activeGroup.id}
                  boundZaloAccountId={activeGroup.boundZaloAccountId}
                  groupName={activeGroup.name}
                  groupDataTypeName={panelData?.group.dataTypeName || 'Zalo · User theo UID'}
                  isSupported={activeGroupDataTypeCode === 'zalo_person'}
                  zaloTagNameById={zaloTagNameById}
                  akaBizTagNameById={akaBizTagNameById}
                  onRuleCountChange={setDynamicFilterRuleCount}
                  onSaved={notifyGroupsChanged}
                  showAlert={showAlert}
                />
              ) : infoPanelTab === 'dynamic-filter' ? (
                <div className="data-group-info-scroll"><div className="data-group-info-empty"><Database size={28} /><span>Chọn một nhóm để cấu hình bộ lọc động.</span></div></div>
              ) : <div className="data-group-info-scroll">
                {!activeGroup ? (
                  <div className="data-group-info-empty"><Database size={28} /><span>Chọn một nhóm để xem thông tin.</span></div>
                ) : panelLoading && !panelData ? (
                  <div className="data-group-info-empty"><LoaderCircle size={22} className="spin" /><span>Đang tổng hợp thông tin nhóm...</span></div>
                ) : panelError ? (
                  <div className="data-group-info-empty is-error"><Info size={24} /><span>{panelError}</span><button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadPanel()}>Thử lại</button></div>
                ) : panelData && (
                  <>
                    <section className="data-group-info-overview">
                      <div className="data-group-info-name-row">
                        <span className="data-group-info-color" style={{ background: activeGroup.color }} />
                        <strong title={activeGroup.name}>{activeGroup.name}</strong>
                        <GroupSharingButton api={window.electronAPI.groupSharing} kind="data" groupId={activeGroup.id} groupName={activeGroup.name} access={activeGroup.access} disabled={busyAction !== null} onChanged={() => loadGroups({ silent: true })} onSaved={() => showAlert('Đã lưu chia sẻ nhóm.', 'success')} />
                        <button type="button" className="btn-icon" disabled={busyAction !== null || !canEditGroup} onClick={() => startRenameGroup(activeGroup)} title="Sửa nhóm"><Pencil size={13} /></button>
                      </div>
                      <div className="data-group-info-badges">
                        <button type="button" onClick={() => void copyGroupId(activeGroup.id)}>ID {activeGroup.id}<Copy size={10} /></button>
                        <span>{panelData.group.dataTypeName}</span>
                        <span>Đang dùng ở {formatCount(panelData.summary.campaignCount)} chiến dịch</span>
                      </div>
                      <div className="data-group-info-metrics">
                        <div><strong>{formatCount(panelData.summary.activeMembershipCount)}</strong><span>data hiện có</span></div>
                        <div><strong>{formatCount(panelData.summary.runCount)}</strong><span>lần chạy chiến dịch</span></div>
                      </div>
                      <GroupSharingBadge access={activeGroup.access} />
                    </section>

                    <section className="data-group-info-section">
                      <h4>Chi tiết</h4>
                      <dl className="data-group-info-details">
                        <div><dt>Loại nhóm</dt><dd>{panelData.group.dataTypeName}</dd></div>
                        <div><dt>Tài khoản Zalo</dt><dd>{activeGroup.boundZaloAccountId ? activeGroup.boundZaloAccountName || accounts.find(account => account.id === activeGroup.boundZaloAccountId)?.name || `Tài khoản ${activeGroup.boundZaloAccountId}` : 'Không gắn tài khoản'}</dd></div>
                        <div><dt>Nguồn data</dt><dd>{panelData.sourceBreakdown.length > 0 ? panelData.sourceBreakdown.slice(0, 3).map(item => `${getSourceKindLabel(item.kind)} ${formatCount(item.count)}`).join(' · ') : 'Chưa có nguồn'}</dd></div>
                        <div><dt>Người tạo</dt><dd>{panelData.group.creatorName}</dd></div>
                        <div><dt>Ngày tạo</dt><dd>{formatPanelDate(panelData.group.createdAt)}</dd></div>
                        <div><dt>Data mới nhất</dt><dd>{formatPanelDate(panelData.group.latestDataAddedAt, true)}</dd></div>
                      </dl>
                    </section>

                    <section className="data-group-info-section">
                      <h4>Phân bổ data</h4>
                      <div className="data-group-info-breakdown">
                        {panelData.dataTypeBreakdown.length === 0 ? <small>Chưa có data để phân bổ.</small> : panelData.dataTypeBreakdown.slice(0, 5).map((item, index) => {
                          const percent = panelData.summary.activeMembershipCount > 0 ? Math.round((item.count / panelData.summary.activeMembershipCount) * 100) : 0
                          return (
                            <div key={`${item.code || item.name}-${index}`}>
                              <p><span>{item.name}</span><strong>{formatCount(item.count)}</strong></p>
                              <span className="data-group-info-progress"><i style={{ width: `${percent}%` }} /></span>
                            </div>
                          )
                        })}
                      </div>
                      {panelData.accountBreakdown.length > 0 && (
                        <div className="data-group-info-account-list">
                          {panelData.accountBreakdown.slice(0, 4).map((item, index) => (
                            <span key={`${item.accountId || 'none'}-${index}`}><UserRound size={11} /> {item.name}<strong>{formatCount(item.count)}</strong></span>
                          ))}
                        </div>
                      )}
                    </section>

                    <section className="data-group-info-section">
                      <h4>Chất lượng data</h4>
                      <div className="data-group-info-quality">
                        <span><Link2 size={13} /><strong>{formatCount(panelData.quality.withLinkCount)}</strong><small>Có link</small></span>
                        <span><Phone size={13} /><strong>{formatCount(panelData.quality.withPhoneCount)}</strong><small>Có SĐT</small></span>
                        <span><Users size={13} /><strong>{formatCount(panelData.quality.duplicateCount)}</strong><small>Trùng mục tiêu</small></span>
                      </div>
                    </section>

                    <section className="data-group-info-section">
                      <h4><Tag size={13} /> Tag trong nhóm</h4>
                      <div className="data-group-info-tags">
                        {panelData.tags.length === 0 ? <small>Chưa có nhãn.</small> : panelData.tags.slice(0, 8).map(tag => (
                          <span key={tag.id} style={{ '--tag-color': tag.color || 'var(--accent-primary)' } as CSSProperties}>{tag.name}<em>{formatCount(tag.count)}</em></span>
                        ))}
                      </div>
                    </section>

                    <section className="data-group-info-section">
                      <div className="data-group-info-section-heading"><h4>Ghi chú</h4>{canEditGroup && !noteEditing && <button type="button" onClick={() => setNoteEditing(true)}><Pencil size={11} /> Sửa</button>}</div>
                      {noteEditing ? (
                        <div className="data-group-info-note-editor">
                          <textarea value={noteDraft} maxLength={2000} onChange={event => setNoteDraft(event.target.value)} placeholder="Thêm ghi chú cho nhóm data..." autoFocus />
                          <div><small>{noteDraft.length}/2000</small><button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNoteDraft(panelData.group.note || ''); setNoteEditing(false) }}>Huỷ</button><button type="button" className="btn btn-primary btn-sm" onClick={() => void handleSaveNote()} disabled={busyAction === 'save-note'}>{busyAction === 'save-note' ? <LoaderCircle size={12} className="spin" /> : <Save size={12} />} Lưu</button></div>
                        </div>
                      ) : (
                        <p className={`data-group-info-note${panelData.group.note ? '' : ' is-empty'}`}>{panelData.group.note || 'Chưa có ghi chú cho nhóm này.'}</p>
                      )}
                    </section>

                    <section className="data-group-info-section">
                      <h4><History size={13} /> Lịch sử thêm data</h4>
                      <div className="data-group-info-history">
                        {panelData.history.length === 0 ? <small>Chưa có lịch sử nạp data.</small> : panelData.history.slice(0, 6).map(item => (
                          <article key={item.id}>
                            <span className="data-group-info-history-dot" />
                            <div><strong>{getSourceKindLabel(item.kind)}</strong><p>{item.sourceName || (item.isTargetGroup ? 'Từ tự động hóa' : 'Không có tên nguồn')}</p><small>{formatPanelDate(item.createdAt, true)}{getHistoryResultCount(item.result) > 0 ? ` · ${formatCount(getHistoryResultCount(item.result))} data` : ''}</small></div>
                          </article>
                        ))}
                      </div>
                    </section>

                    <section className="data-group-info-section is-campaigns">
                      <div className="data-group-info-section-heading"><h4><Activity size={13} /> Chiến dịch dùng nhóm này</h4><span className="data-group-manager-count-pill">{formatCount(panelData.campaigns.length)}</span></div>
                      <div className="data-group-info-campaign-filters">
                        {([
                          ['all', 'Tất cả', panelData.campaigns.length],
                          ['running', 'Đang chạy', panelData.campaigns.filter(item => item.status === 'đang chạy').length],
                          ['paused', 'Tạm dừng', panelData.campaigns.filter(item => item.status === 'tạm dừng').length],
                          ['error', 'Lỗi', panelData.campaigns.filter(item => item.status === 'lỗi').length],
                          ['completed', 'Hoàn thành', panelData.campaigns.filter(item => item.status === 'hoàn thành').length]
                        ] as const).map(([value, label, count]) => (
                          <button type="button" key={value} className={campaignStatusFilter === value ? 'is-active' : ''} onClick={() => setCampaignStatusFilter(value)}>{label}{value !== 'all' ? ` ${count}` : ''}</button>
                        ))}
                      </div>
                      <div className="data-group-info-campaigns">
                        {visiblePanelCampaigns.length === 0 ? <small>Không có chiến dịch phù hợp.</small> : visiblePanelCampaigns.map(campaign => {
                          const progress = getCampaignProgress(campaign)
                          return (
                            <button type="button" key={campaign.id} onClick={() => setSelectedPanelCampaign(campaign)}>
                              <span className={`data-group-info-campaign-status ${getCampaignStatusTone(campaign.status)}`} />
                              <div><span className="data-group-info-campaign-title"><strong>{campaign.name}</strong><em className={getCampaignStatusTone(campaign.status)}>{campaign.status}</em></span><p>{campaign.actionName} · {campaign.accountName}</p><span className="data-group-info-progress"><i style={{ width: `${progress}%` }} /></span><small>{formatCount(campaign.inputCompleted + campaign.inputFailed)}/{formatCount(campaign.inputTotal)} · {progress}%</small><small className="is-schedule">{campaign.schedule || campaign.originalSchedule ? `${formatPanelDate(campaign.schedule || campaign.originalSchedule, true)} · ` : ''}chạy gần nhất {formatPanelDate(campaign.lastRunAt, true)}</small></div>
                              <ChevronRight size={14} />
                            </button>
                          )
                        })}
                      </div>
                      <button type="button" className="btn btn-primary data-group-info-create-campaign" onClick={createCampaignFromPanel}><Plus size={13} /> Tạo chiến dịch từ nhóm này</button>
                    </section>
                  </>
                )}
              </div>}
            </aside>
          )}
        </DataGroupWorkspace>

        {selectionMode && (
          <footer className="data-group-manager-picker-footer">
            <div>
              <span className="data-group-manager-active-color" style={{ background: activeGroup?.color || 'var(--text-tertiary)' }} />
              <span>Đang chọn</span>
              <strong>{activeGroup?.name || 'Chưa chọn nhóm'}</strong>
              <small>· {formatCount(activeGroup?.activeMembershipCount || 0)} data</small>
              {activeGroup && (
                <span className="data-group-manager-type-badge">{getGroupDataTypeName(activeGroup)}</span>
              )}
            </div>
            <span className="data-group-manager-picker-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>Huỷ</button>
              <button type="button" className="btn btn-primary" onClick={() => {
                if (!activeGroup || (ownedOnly && !canManageGroup(activeGroup))) return
                onSelectGroup?.(activeGroup)
                onClose()
              }} disabled={!activeGroup}>
                <Check size={14} /> Chọn nhóm data
              </button>
            </span>
          </footer>
        )}

        {copyNotice && (
          <div
            className={`data-group-manager-copy-notice is-${copyNotice.type}`}
            role={copyNotice.type === 'error' ? 'alert' : 'status'}
          >
            {copyNotice.type === 'success' ? <Check size={14} /> : <X size={14} />}
            <span>{copyNotice.message}</span>
          </div>
        )}
      </section>

      {importModalOpen && (
        <CampaignDataUploadModal
          key={importTarget.value}
          platform={importTarget.importPlatform}
          actionId={importTarget.actionId}
          actionName={`Nhóm data · ${importTarget.label}`}
          accountIds={[]}
          title="Thêm data từ file"
          showDatasetName={false}
          layout="data-group"
          submitLabel="Thêm vào nhóm"
          contextSlot={(
            <div className="data-group-file-import-context">
              <div className="data-group-file-import-destination">
                <span
                  className="data-group-manager-active-color"
                  style={{ background: activeGroup?.color || 'var(--text-tertiary)' }}
                />
                <span>Data sẽ được thêm vào nhóm</span>
                <strong>{activeGroup?.name || 'Nhóm data'}</strong>
              </div>
              <label className="data-group-file-import-type" htmlFor="data-group-import-target">
                <span>Loại data</span>
                <select
                  id="data-group-import-target"
                  className="stepper-input"
                  value={importTargetValue}
                  onChange={event => setImportTargetValue(event.target.value)}
                  disabled={busyAction === 'ingest'}
                >
                  {availableImportTargets.map(target => <option key={target.value} value={target.value}>{target.label}</option>)}
                </select>
                {activeGroupDataTypeCode && (
                  <small>Nhóm này chỉ nhận data loại {getGroupDataTypeName(activeGroup)}.</small>
                )}
              </label>
            </div>
          )}
          duplicateCheck={importDuplicateCheck}
          destination={importDestination}
          onClose={resetImportModal}
          onInsert={() => undefined}
          onSubmitRows={handleAdvancedImport}
        />
      )}

      {moveModalOpen && (
        <div className="data-group-submodal-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget && busyAction !== 'move') setMoveModalOpen(false)
        }}>
          <section className="data-group-move-modal" role="dialog" aria-modal="true" aria-label={canEditGroup ? 'Chuyển data sang nhóm khác' : 'Sao chép data vào nhóm riêng'}>
            <header><div><h3>{canEditGroup ? 'Chuyển data sang nhóm khác' : 'Sao chép data vào nhóm riêng'}</h3><p>{formatCount(selectedMembershipIds.size)} data đã chọn</p></div><button type="button" className="btn-icon" onClick={() => setMoveModalOpen(false)} disabled={busyAction === 'move'}><X size={17} /></button></header>
            <div className="data-group-move-list">
              {moveTargetsLoading ? (
                <div className="data-group-manager-empty"><LoaderCircle size={22} className="spin" /><span>Đang tải nhóm...</span></div>
              ) : moveTargets.length === 0 ? (
                <div className="data-group-manager-empty">
                  <Folder size={28} />
                  <span>
                    {moveOnlyUnrestrictedTargets
                      ? 'Data đã chọn có loại mixed/chưa xác định và chỉ có thể chuyển sang nhóm Mọi loại dữ liệu.'
                      : 'Không có nhóm tương thích nào khác.'}
                  </span>
                </div>
              ) : moveTargets.map(group => (
                <button type="button" key={group.id} className={moveTargetId === group.id ? 'is-selected' : ''} onClick={() => setMoveTargetId(group.id)}>
                  <span className="data-group-manager-active-color" style={{ background: group.color }} />
                  <strong>{group.name}</strong>
                  <small>
                    {formatCount(group.activeMembershipCount)} data · {getGroupDataTypeName(group)}
                  </small>
                  {moveTargetId === group.id && <Check size={15} />}
                </button>
              ))}
            </div>
            <footer><button type="button" className="btn btn-ghost" onClick={() => setMoveModalOpen(false)} disabled={busyAction === 'move'}>Huỷ</button><button type="button" className="btn btn-primary" onClick={() => void handleMoveMemberships()} disabled={!moveTargetId || busyAction === 'move'}>{busyAction === 'move' ? <LoaderCircle size={14} className="spin" /> : <ArrowRightLeft size={14} />} {canEditGroup ? 'Chuyển nhóm' : 'Sao chép vào nhóm riêng'}</button></footer>
          </section>
        </div>
      )}

      {deleteGroupCandidate && (
        <div className="data-group-submodal-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget && busyAction !== `delete:${deleteGroupCandidate.id}`) {
            setDeleteGroupCandidate(null)
          }
        }}>
          <section className="data-group-delete-modal" role="dialog" aria-modal="true" aria-label="Xoá nhóm data">
            <header>
              <div>
                <h3>Xoá nhóm data</h3>
                <p>“{deleteGroupCandidate.name}”</p>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setDeleteGroupCandidate(null)}
                disabled={busyAction === `delete:${deleteGroupCandidate.id}`}
              >
                <X size={17} />
              </button>
            </header>
            <div className="data-group-delete-body">
              <p>
                Nhóm và membership sẽ được xoá mềm. Campaign input, lịch sử và provenance đã tạo vẫn được giữ nguyên.
              </p>
              <label className="data-group-delete-option">
                <input
                  type="checkbox"
                  checked={detachAutomationsOnDelete}
                  onChange={event => setDetachAutomationsOnDelete(event.target.checked)}
                  disabled={busyAction === `delete:${deleteGroupCandidate.id}`}
                />
                <span>
                  <strong>Gỡ nhóm khỏi automation đang dùng làm nhóm đích</strong>
                  <small>Automation A → B vẫn tiếp tục hoạt động; chỉ ngừng bổ sung kết quả vào nhóm này.</small>
                </span>
              </label>
              <p className="data-group-delete-note">Data gốc trong danh bạ hoặc dataset không bị xoá.</p>
            </div>
            <footer>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeleteGroupCandidate(null)}
                disabled={busyAction === `delete:${deleteGroupCandidate.id}`}
              >
                Huỷ
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void confirmDeleteGroup()}
                disabled={busyAction === `delete:${deleteGroupCandidate.id}`}
              >
                {busyAction === `delete:${deleteGroupCandidate.id}` ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />}
                Xoá nhóm
              </button>
            </footer>
          </section>
        </div>
      )}

      {selectedPanelCampaign && (
        <div className="data-group-submodal-backdrop data-group-campaign-detail-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget) setSelectedPanelCampaign(null)
        }}>
          <section className={`data-group-campaign-detail-modal ${getCampaignStatusTone(selectedPanelCampaign.status)}`} role="dialog" aria-modal="true" aria-label="Tóm tắt chiến dịch liên kết">
            <header>
              <div>
                <h3>{selectedPanelCampaign.name}</h3>
                <div className="data-group-campaign-detail-subtitle">
                  <span className={`data-group-campaign-detail-status ${getCampaignStatusTone(selectedPanelCampaign.status)}`}>{formatCampaignStatus(selectedPanelCampaign.status)}</span>
                  <span>{selectedPanelCampaign.actionName} · {selectedPanelCampaign.accountName}</span>
                </div>
              </div>
              <button type="button" className="btn-icon" onClick={() => setSelectedPanelCampaign(null)} title="Đóng"><X size={17} /></button>
            </header>
            <div className="data-group-campaign-detail-body">
              <section className="data-group-campaign-detail-progress">
                <div>
                  <span>Tiến độ xử lý data</span>
                  <strong>{formatCount(selectedPanelCampaign.inputCompleted + selectedPanelCampaign.inputFailed)}/{formatCount(selectedPanelCampaign.inputTotal)} data</strong>
                </div>
                <span className="data-group-info-progress"><i style={{ width: `${getCampaignProgress(selectedPanelCampaign)}%` }} /></span>
              </section>
              <div className="data-group-campaign-detail-results">
                <span className="is-success"><strong>{formatCount(selectedPanelCampaign.successCount)}</strong><small>thành công</small></span>
                <span className="is-failure"><strong>{formatCount(selectedPanelCampaign.failureCount)}</strong><small>thất bại</small></span>
                <span className="is-error"><strong>{formatCount(selectedPanelCampaign.errorCount)}</strong><small>lỗi</small></span>
              </div>
              <dl className="data-group-campaign-detail-meta">
                <div><dt>Lịch chạy</dt><dd>{formatPanelCampaignSchedule(selectedPanelCampaign)}</dd></div>
                <div><dt>Chạy gần nhất</dt><dd>{formatPanelRelativeDateTime(selectedPanelCampaign.lastRunAt)}</dd></div>
                <div><dt>Giới hạn / ngày</dt><dd>{selectedPanelCampaign.dailyLimit ? `${formatCount(selectedPanelCampaign.dailyLimit)} ${getCampaignDailyLimitUnit(selectedPanelCampaign.actionId)} / ngày` : 'Không giới hạn'}</dd></div>
              </dl>
            </div>
            <footer>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => void handlePanelCampaignSecondary(selectedPanelCampaign)}
                disabled={busyAction === `campaign-status:${selectedPanelCampaign.id}`}
              >
                {busyAction === `campaign-status:${selectedPanelCampaign.id}` ? <LoaderCircle size={13} className="spin" /> : null}
                {getCampaignSecondaryLabel(selectedPanelCampaign.status)}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openPanelCampaign(selectedPanelCampaign)}
                disabled={busyAction === `campaign-status:${selectedPanelCampaign.id}`}
              >Mở chiến dịch</button>
            </footer>
          </section>
        </div>
      )}

      {sourcePanelMember && activeGroupId && (
        <FindDataSourcesPanel
          subtitle={sourcePanelMember.name || sourcePanelMember.uid || sourcePanelMember.phone || sourcePanelMember.email || 'Data trong nhóm'}
          showCampaign
          load={sourcePanelLoader}
          onClose={() => setSourcePanelMember(null)}
        />
      )}

      {provenanceMember && (
        <div className="data-group-submodal-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget) setProvenanceMember(null)
        }}>
          <section className="data-group-provenance-modal" role="dialog" aria-modal="true" aria-label="Chi tiết nguồn data">
            <header>
              <div>
                <h3>Chi tiết nguồn data</h3>
                <p>{provenanceMember.name || provenanceMember.uid || provenanceMember.phone || provenanceMember.email || 'Data trong nhóm'}</p>
              </div>
              <button type="button" className="btn-icon" onClick={() => setProvenanceMember(null)}><X size={17} /></button>
            </header>
            <div className="data-group-provenance-list">
              {(provenanceMember.provenance || []).map((source, index) => (
                <article key={source.id || `${source.kind}-${source.createdAt || index}`}>
                  <div className="data-group-provenance-card-header">
                    <span className={`data-group-provenance-kind is-${source.kind}`}>{PROVENANCE_LABELS[source.kind] || source.kind}</span>
                    <span className={`data-group-provenance-state ${source.isCurrent ? 'is-current' : 'is-history'}`}>
                      {source.isCurrent ? 'Hiện hành' : 'Lịch sử'}
                    </span>
                  </div>
                  <div className="data-group-provenance-card-body">
                    <strong>{getProvenanceTitle(source)}</strong>
                    {source.kind === 'automation' && (source.sourceCampaignName || source.targetCampaignName) && (
                      <p>
                        <span>{source.sourceCampaignName || 'Chiến dịch nguồn'}</span>
                        <ArrowRightLeft size={12} />
                        <span>{source.targetCampaignName || 'Chiến dịch đích'}</span>
                      </p>
                    )}
                    {source.sourceAccountId ? (
                      <small>
                        Tài khoản: {source.sourceAccountName || 'Không rõ'}
                        {source.sourceAccountDeleted && <em>Đã xoá</em>}
                      </small>
                    ) : source.kind !== 'automation' && <small>Tài khoản: —</small>}
                    {source.automationDetailStatus && <small>Kết quả tự động hoá: {source.automationDetailStatus}</small>}
                    {(getProvenanceSemanticFields(source).dataTypeName
                      || getProvenanceSemanticFields(source).dataTypeCode) && (
                      <small>
                        Loại data: {getProvenanceSemanticFields(source).dataTypeName
                          || getProvenanceSemanticFields(source).dataTypeCode}
                      </small>
                    )}
                    {source.createdAt && <small>{new Date(source.createdAt).toLocaleString('vi-VN')}</small>}
                  </div>
                </article>
              ))}
            </div>
            <footer>
              <button type="button" className="btn btn-primary" onClick={() => setProvenanceMember(null)}>Đóng</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  )

  return createPortal(
    <>
      {modal}
      {formOpen && <DataGroupFormDialog title={creatingGroup ? 'Tạo nhóm data' : 'Sửa nhóm data'} busy={formBusy} onClose={closeGroupForm}>
        <form className="data-group-form" onSubmit={event => {
          if (creatingGroup) void handleCreateGroup(event)
          else {
            event.preventDefault()
            if (editingGroup) void submitRenameGroup(editingGroup)
          }
        }}>
          <div className="data-group-form-fields">
            <label className="data-group-form-field" htmlFor="data-group-manager-new-name">
              <span>Tên nhóm <span className="required">*</span></span>
              <input id="data-group-manager-new-name" className="stepper-input" value={formName}
                onChange={event => (creatingGroup ? setNewGroupName : setEditingGroupName)(event.target.value)}
                maxLength={255} required disabled={formBusy} />
            </label>
            <label className="data-group-form-field" htmlFor="data-group-manager-new-type">
              <span>Loại data chính</span>
              <select id="data-group-manager-new-type" className="stepper-input" value={formTypeId}
                onChange={event => {
                  const typeId = event.target.value ? Number(event.target.value) : ''
                  if (creatingGroup) {
                    setNewGroupDataTypeCategoryItemId(typeId)
                    setNewGroupBoundAccountId('')
                  } else {
                    setEditingGroupDataTypeCategoryItemId(typeId)
                    setEditingGroupBoundAccountId('')
                  }
                }}
                disabled={formBusy || dataTypesLoading || unrestrictedOnly || (!!editingGroup && isDatasetAutoGroup(editingGroup))}>
                <option value="">Mọi loại dữ liệu</option>
                {editingGroup && getGroupDataTypeId(editingGroup) != null
                  && !dataTypeItems.some(item => item.id === getGroupDataTypeId(editingGroup)) && (
                  <option value={getGroupDataTypeId(editingGroup) || ''}>{getGroupDataTypeName(editingGroup)} (ngừng sử dụng)</option>
                )}
                {dataTypeItems.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            {supportsAccountBinding(formTypeId) && <div className="data-group-form-field">
              <label htmlFor="data-group-manager-new-account">Tài khoản Zalo</label>
              <DataGroupAccountSelect id="data-group-manager-new-account" label="Tài khoản Zalo của nhóm"
                value={formAccountId} onChange={creatingGroup ? setNewGroupBoundAccountId : setEditingGroupBoundAccountId}
                state={formAccountOptions} disabled={formBusy} currentName={editingGroup?.boundZaloAccountName} />
            </div>}
            <label className="data-group-form-field">
              <span>Màu nhóm</span>
              <input type="color" aria-label="Màu nhóm" value={formColor} disabled={formBusy}
                onChange={event => (creatingGroup ? setNewGroupColor : setEditingGroupColor)(event.target.value)} />
            </label>
          </div>
          <footer className="data-group-form-actions">
            <button type="button" className="btn btn-secondary" onClick={closeGroupForm} disabled={formBusy}>Huỷ</button>
            <button type="submit" className="btn btn-primary" disabled={formBusy || !formName.trim() || (creatingGroup
              ? supportsAccountBinding(formTypeId) && !createAccountOptions.allows(formAccountId)
              : !editingGroup || !canSaveGroupBinding(editingGroup))}>
              {formBusy && <LoaderCircle size={15} className="spin" />}{formBusy ? 'Đang lưu…' : creatingGroup ? 'Tạo nhóm' : 'Lưu nhóm'}
            </button>
          </footer>
        </form>
      </DataGroupFormDialog>}
      {showScanPicker && scanTargetGroup && (
        <div className="data-group-scan-layer">
          <Suspense fallback={<div className="data-group-scan-loading"><LoaderCircle size={24} className="spin" /> Đang mở quét data...</div>}>
            <LazyDataScanModal
              initialAction={scanTargetGroup.boundZaloAccountId ? getInitialScanAction('zalo', getGroupDataTypeCode(scanTargetGroup) === 'zalo_group' ? 'group' : 'person') : getInitialScanAction(initialPlatform, initialContactType)}
              initialAccountId={scanTargetGroup.boundZaloAccountId || initialAccountId || undefined}
              lockAccount={!!scanTargetGroup.boundZaloAccountId}
              allowedActions={availableScanActions}
              targetDataGroup={scanTargetGroup}
              onClose={() => {
                setShowScanPicker(false)
                setScanTargetGroup(null)
              }}
              onSelect={(contacts, context) => handleScanSelection(contacts, context, scanTargetGroup.id)}
            />
          </Suspense>
        </div>
      )}
    </>,
    document.body
  )
}
