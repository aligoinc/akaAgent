import { ZaloTagAutoAddBanner } from './ZaloTagAutoAddBanner'
import { useCampaignTypeVisibility } from '../../stores/campaignTypeVisibilityStore'
import { CampaignSheetSyncCard } from '../CampaignSheetSync/CampaignSheetSyncCard'
import { TIKTOK_COMMENT_SEEDING_ACTION_ID, normalizeTiktokSeedingSettings } from '../../../../shared/tiktok'
import { supportsCampaignSheetSync, campaignSheetSyncErrorMessage } from '../../../../shared/campaignSheetSync'
import { useCampaignSheetSyncList } from '../CampaignSheetSync/useCampaignSheetSyncList'
import { isCampaignTypeVisible } from '../../../../shared/campaignTypeVisibility'
import { displayHistoryEntry } from '../../../../shared/campaignHistory'
import { campaignEdit, useCampaignEditSession } from './campaignEdit'
import FacebookRandomRunConfigModal from './FacebookRandomRunConfigModal'
import FacebookCredentialsModal from './FacebookCredentialsModal'
import type { DiagnosticAction } from '../../../../shared/campaignDiagnostics'
import FacebookRandomRunPanel from './FacebookRandomRunPanel'
import FacebookRandomRunPlanModal from './FacebookRandomRunPlanModal'
import { engagementDisplay, engagementApplicable, type EngagementFilter } from '../../../../shared/zaloCampaignEngagement'
import { useCampaignRunLog } from '../../hooks/useCampaignRunLog'
import { useCampaignPendingReasons } from '../../hooks/useCampaignPendingReasons'
import { useCampaignLimitProgress, useServerClock } from '../../hooks/useCampaignLimitProgress'
import { setStoredRunPriority, useRunPriorityMeta, type RunPriorityValue } from '../../hooks/useAccountCampaignLoad'
import { RUN_PRIORITY_MENU, RUN_PRIORITY_SAVED, runPriorityApplies } from '../../../../shared/accountCampaignLoadView'
import { RunPriorityDialog, RunPriorityTag } from '../RunPriority/RunPriority'
import { canCheckCampaignPendingReason } from '../../../../shared/campaignPendingReason'
import type { DesktopCampaignFilters, DesktopCampaignSelection, DesktopCampaignSort, DesktopCampaignSortBy } from '../../../../shared/desktopUiReads'
import {
  CAMPAIGN_LIST_SORT_OPTIONS, CAMPAIGN_LIST_SORT_TEXT, DEFAULT_CAMPAIGN_LIST_SORT, campaignDraftSortDate, campaignListStorageKey, campaignSortDateField,
  campaignSortDirLabel, campaignSortOption, defaultCampaignSortDir, parseCampaignListSort, serializeCampaignListSort
} from '../../../../shared/campaignListSort'
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Trash2, Edit3, RefreshCw, Settings2, Copy, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Pause, Play, X, Download, Check, Search, Sparkles, Eye, LogIn, Info, History, Merge, CalendarDays, CircleDot, Monitor, Hash, AtSign, ListTodo, Upload, Users, SlidersHorizontal, FileText, Zap, Layers, FolderOpen, ArrowUpDown, ArrowUp, ArrowDown, Loader2 } from 'lucide-react'
import { loadSelectedCampaignInputData } from '../../../../shared/campaignInputDataSelection'
import { useCampaignStore } from '../../stores/campaignStore'
import { useShallow } from 'zustand/react/shallow'
import { useAuthStore } from '../../stores/authStore'
import { ListingEntryMenu } from '../ListingPost/ListingEntryMenu'
import { isListingSourceCampaignSettings } from '../../../../shared/listingSource'
import { LISTING_SITE_HOME_URLS, getListingSiteByActionId, isListingPostAction, type ListingSite } from '../../../../shared/listingPost'
import { ListingCampaignRowExtras, ListingCampaignTab, LISTING_CAMPAIGN_LIST_TEXT, ListingGroupHeader, groupListingRows, listingRowAction, useListingCampaignIndex } from '../ListingPost/ListingCampaignList'
import { useBrowserOpenStore } from '../../stores/browserOpenStore'
import {
  FIND_DATA_SOURCE_COLUMN_LABEL,
  FIND_DATA_SOURCES_LOOKUP_MAX,
  findDataValueLookupKey,
  normalizeFacebookProfileUrl,
  type FindDataValueKind,
  type FindDataValueSourceSummary
} from '../../../../shared/findDataSources'
import type { FindDataSourcesDetailData, FindDataSourcesValuesData } from '../../../../shared/findDataSourcesDesktop'
import { FindDataSourceCell, FindDataSourcesPanel } from '../FindDataSources/FindDataSourcesPanel'
import { useUiStore } from '../../stores/uiStore'
import {
  CAMPAIGN_STATUSES,
  getCampaignInputDataRequirement,
  type AddCampaignInputDataToCampaignRequest,
  type AutoAccount,
  type Automation,
  type AutomationExecution,
  type AutomationExecutionStatus,
  type AutomationOptions,
  type Campaign,
  type CampaignAction,
  type CampaignConfig,
  type CampaignDataGroupSourceStatus,
  type CampaignAutomationExecutionRole,
  type CampaignDetail,
  type CampaignDetailSort,
  type CampaignInputData,
  type CampaignInputDataSort,
  type CampaignInputOriginFilter,
  type CampaignInputStatus,
  type CampaignListItem,
  type CampaignRelationSummary,
  type CampaignRunEvent,
  type ContentTemplateChannelName,
  type DataGroup,
  type DataGroupCampaignNavigationRequest,
  type EmailCampaignLinkTrackingSummary,
  type ZaloLoginQrEvent
} from '../../../../shared/types'
import type { CampaignDraftSummary } from '../../../../shared/campaignDrafts'
import { getVietnamMobileCarrier, getVietnamMobileCarrierLabel } from '../../../../shared/phone'
import {
  applyFacebookGroupCard, applyFacebookGroupCards, buildFoundGroupAdminList,
  describeFacebookGroup, needsFacebookGroupCard, needsFacebookGroupCards, toFacebookGroupList,
  type FacebookGroupDisplay, type FoundDataExportItem, type FoundDataKind, type FoundFacebookGroup
} from './foundDataModel'
import { useFoundFacebookGroupCards } from './useFoundFacebookGroupCards'
import { collectWebScanRecords, webScanFieldColumns } from './webScanFoundModel'
import { TIKTOK_SEARCH_FOUND_COLUMNS, collectTiktokOwners, collectTiktokSearchFound, tiktokFoundColumns, tiktokSearchFoundValue } from './tiktokFoundModel'
import { extractTiktokBioContacts, tiktokCollectFieldValue } from '../../../../shared/tiktokCollect'
import { getWebScanSite, isWebFindDataAction, normalizeWebScanCampaignSettings, WEB_SCAN_SITE_LABELS } from '../../../../shared/webScan'
import { facebookGroupUrlKey } from '../../../../shared/facebookSearchGroupCard'
import { appendFacebookGroupExportColumns, canExportFacebookGroupMetadata } from '../../../../shared/facebookGroupExport'
import { lazyModal, whenIdle } from '../../lib/lazyModal'
// Hai form lớn (~1 MB mỗi form) chỉ tải khi mở, tải sẵn lúc rảnh.
const CampaignFormModal = lazyModal(() => import('./CampaignFormModal'))
const CampaignAgentFormModal = lazyModal(() => import('./CampaignAgentFormModal'))
const AddDataToCurrentCampaignModal = lazyModal(() => import('./AddDataToCurrentCampaignModal'))
const CampaignContentMediaUpdateModal = lazyModal(() => import('./CampaignQuickEditModals').then(module => ({ default: module.CampaignContentMediaUpdateModal })))
const CampaignLimitUpdateModal = lazyModal(() => import('./CampaignQuickEditModals').then(module => ({ default: module.CampaignLimitUpdateModal })))
const AutomationFormModal = lazyModal(() => import('../Automation/AutomationFormModal'))
const ListingPostFormModal = lazyModal(() => import('../ListingPost/ListingPostFormModal'))
const ListingSourceFormModal = lazyModal(() => import('../ListingPost/ListingSourceFormModal'))
import { isAgentDraft } from '../../../../shared/campaignAgent'
import CampaignDraftRow from './CampaignDraftRow'
import CampaignAssistantMenu from './CampaignAssistantMenu'
import type { CampaignAssistantMode, CampaignAssistantOpenRequest } from '../../../../shared/campaignSupport'
import { aiChatProjectsForCampaign, type AiChatAgents, type AiChatProject, type AiChatSnapshot } from '../../../../shared/aiChat'
import { AI_CHAT_DESKTOP_GROUP } from '../../../../shared/aiChatDesktop'
import { AiChatStartModal } from '../AiChat/AiChatStartModal'
import { refreshAiChatAttention, useAiChatAttention } from '../AiChat/aiChatStore'
import { useCampaignDrafts } from './useCampaignDrafts'
import ActionManagerModal from './ActionManagerModal'
import AccountInfoView from './AccountInfoView'
import AccountInfoModal from './AccountInfoModal'
import CampaignAccountActionsTab from './CampaignAccountActionsTab'
import { CampaignLimitCell } from './CampaignLimitCell'
import { CAMPAIGN_LIMIT_PROGRESS_MAX_IDS } from '../../../../shared/campaignLimitProgress'
import CampaignInfoView from './CampaignInfoView'
import CampaignContentPreviewTab from './CampaignContentPreviewTab'
import { CampaignRunReportTab, type CampaignReportDrillTarget } from './CampaignRunReport/CampaignRunReportTab'
import { CampaignResultActionList } from './CampaignResults/CampaignResultActionList'
import { CampaignResultMergedView, type CampaignResultMergedState } from './CampaignResults/CampaignResultMergedView'
import { CampaignResultExportCancelled, exportCampaignResultsMerged } from './CampaignResults/campaignResultMergedExport'
import { useCampaignResultActions } from './CampaignResults/useCampaignResultActions'
import {
  CAMPAIGN_RESULT_ACTIONS_NOT_READY, CAMPAIGN_RESULT_NO_ACTION, CAMPAIGN_RESULT_NO_ACTION_LABEL, campaignResultActionFileName,
  type CampaignResultActionView, type CampaignResultRecipientSort
} from '../../../../shared/campaignResultActions'
import type { CampaignResultRecipientIpcQuery } from '../../../../shared/campaignResultActionsIpc'
import { INBOX_UNVERIFIED_FILTER_LABEL, pageInboxFailure } from '../../../../shared/pageInboxResult'
import { buildCampaignContentPreview } from './campaignContentPreview'
import { getContentTemplateChannelForAction } from './contentTemplateCampaignUtils'
import { formatAutomationTriggerLabel } from '../Automation/automationDisplay'
import type { OpenGeneralSettings } from '../Settings/GeneralSettingsModal'
import { canUsePlatform } from '../../utils/entitlements'
import { isZaloWebAccount } from '../../utils/accountLabels'
import { createDataGroupRequestId } from '../DataGroups/dataGroupApi'
import { isAddDataSupportedForCampaign } from './addDataSupport'
import { uidAccountGuardApplies } from '../../../../shared/campaignUidAccountGuard'
import { checkUidAccountGuard, showUidAccountGuard } from '../../lib/uidAccountGuardPrompt'
import { DataGroupSyncReopenDialog } from './DataGroupSyncFields'
import { campaignShortReason } from '../../../../shared/campaignShortReason'
import { campaignRepeatIntervalLabel, readCampaignRepeat } from '../../../../shared/campaignRepeat'
import { showToast } from '../../stores/toastStore'
import { useCommandPaletteStore } from '../../stores/commandPaletteStore'
import { clampCampaignPane, useUiLayoutStore, type UiLayout } from '../../stores/uiLayoutStore'
import CampaignSidePane from './CampaignSidePane'
import { useCampaignTodayStore } from '../../stores/campaignTodayStore'
import { campaignRowView, sumTodayLimits, type CampaignRowMainAction } from '../../../../shared/campaignRowView'
import CampaignActionMenu, { isKeyboardClick, type CampaignMenuGroup } from './CampaignActionMenu'
import CampaignListRow, { CampaignDraftListRow, type CampaignListRowHandlers, type CampaignRowLoginTone } from './CampaignListRow'
import CampaignOverviewTab, { type CampaignOverviewEdit } from './CampaignOverviewTab'
import CampaignTopRow from './CampaignTopRow'
import RangeSelectBar, { type RangeSelectRange } from '../RangeSelect/RangeSelectBar'
import { RANGE_SELECTION_MAX_ROWS, addRangeToSelection, rangeSelectionMessage, rangeUnselectMessage, removeRangeFromSelection } from '../../../../shared/rangeSelection'

/**
 * Việc mở màn của chiến dịch từ panel bên phải: các mục của Chẩn đoán (`DiagnosticAction`, cũng là danh mục AI của Chẩn đoán nên không
 * thêm mục vào đó) cộng các màn chỉ Hỏi đáp chiến dịch cần (`report`: tab Báo cáo, nút "Xem báo cáo" của đầu ra theo loại câu hỏi).
 */
export type CampaignPanelAction = DiagnosticAction | 'report'

export interface CampaignDiagnosticActionRequest {
  campaign: CampaignListItem
  action: CampaignPanelAction
  requestId: string
}

interface CampaignPanelProps {
  onOpenAccountSettings?: (accountId: number) => void
  diagnosticActionRequest?: CampaignDiagnosticActionRequest | null
  onDiagnosticsChanged?: () => void
  isActive: boolean
  filterAccountId?: number | null
  randomPlanRequest?: { accountId: number; requestId: number } | null
  /** returnFilter: bộ lọc tài khoản trước khi mở (bấm đúp thẻ tài khoản), nút "Quay lại chiến dịch …" trả về bộ lọc này. */
  accountInfoOpenRequest?: { accountId: number; requestId: number; returnFilter?: { filterAccountId: number | null } } | null
  onRestoreAccountFilter?: (accountId: number | null) => void
  onClearFilter?: () => void
  onNavigateToBrowser?: (request: { accountId: number; reloadAfterOpen?: boolean }) => void
  onOpenGeneralSettings?: OpenGeneralSettings
  onOpenContentTemplates?: (initialChannel?: ContentTemplateChannelName) => void
  onAskAssistant?: (campaignId: number, mode: CampaignAssistantMode, aiChat?: CampaignAssistantOpenRequest['aiChat']) => void
  /** Agent hỏi đáp AI (V488); null = tắt hoặc DB chưa có, khi đó menu Trợ lý như cũ. */
  aiChatAgents?: AiChatAgents | null
  dataGroupCampaignRequest?: DataGroupCampaignNavigationRequest | null
  onDataGroupCampaignRequestHandled?: (requestId: number) => void
  /** Giao diện mới (4 cột, chi tiết bên phải) hoặc giao diện cũ; hai kiểu dùng chung toàn bộ dữ liệu và lệnh. */
  layout?: UiLayout
  /** Thẻ Hôm nay / Cần xử lý (giao diện mới). */
  renderToday?: (actions: CampaignTodayActions) => ReactNode
  /** Nút "Tài khoản" khi khung tài khoản bên trái đang ẩn (giao diện mới). */
  accountStrip?: ReactNode
  /** Tiến trình / Trợ lý: hai mục nằm cạnh Chi tiết trong khung bên phải (giao diện mới). */
  sidePane?: ReactNode
}

export interface CampaignTodayActions {
  open: (campaign: CampaignListItem) => void
  run: (campaign: CampaignListItem, action: CampaignRowMainAction | 'addData') => void
}

/** Năm nhóm của khung chi tiết giao diện mới. */
type DetailGroup = 'overview' | 'data' | 'results' | 'content' | 'log'
const DETAIL_GROUPS: Array<{ key: DetailGroup; label: string }> = [
  { key: 'overview', label: 'Tổng quan' }, { key: 'data', label: 'Data' }, { key: 'results', label: 'Kết quả' },
  { key: 'content', label: 'Nội dung' }, { key: 'log', label: 'Nhật ký' }
]
/** Các tab chủ yếu là bảng rộng: khung bên phải tự nới khi mở. */
const WIDE_DETAIL_TABS: ReadonlySet<DetailTab> = new Set<DetailTab>(['data', 'actions', 'report', 'foundData', 'findDataLog', 'postSearchLog', 'findDataCampaigns', 'sourceCampaigns', 'automationActivation', 'emailLinks', 'listingPost', 'accountActions', 'randomRun'])
interface DetailTabItem { key: DetailTab; group: DetailGroup; label: string; short?: string; onSelect?: () => void; onHover?: () => void }

type CampaignStatusTab = 'all' | 'attention' | 'đang chạy' | 'chờ xử lý' | 'tạm dừng' | 'hoàn thành' | 'draft'
/** Thời gian còn bấm Hoàn tác sau khi xoá một chiến dịch (giao diện mới). */
const CAMPAIGN_DELETE_UNDO_MS = 8000
const NO_AI_PROJECTS: AiChatProject[] = []
/** Nhãn nền tảng ở dòng chiến dịch (giao diện mới), như nhãn "FB" của Web. */
const PLATFORM_MARK: Record<string, string> = { zalo: 'Zalo', facebook: 'FB', sms: 'SMS', email: 'Email', tiktok: 'TikTok', web: 'Web' }
/** "Zalo - Nhắn tin theo SĐT" → "Nhắn tin theo SĐT" khi dòng đã có nhãn nền tảng. */
const actionLabelWithoutPlatform = (label: string, platform: string): string => {
  const prefix = PLATFORM_PREFIX[platform]
  if (!prefix) return label
  const match = label.match(new RegExp(`^\\s*${prefix}\\s*[-–:,]\\s*(.+)$`, 'i'))
  return match ? `${match[1].charAt(0).toLocaleUpperCase('vi')}${match[1].slice(1)}` : label
}

const CAMPAIGN_STATUS_TABS: Array<{ key: CampaignStatusTab; label: string }> = [
  { key: 'all', label: 'Tất cả' }, { key: 'attention', label: 'Cần xử lý' }, { key: 'đang chạy', label: 'Đang chạy' },
  { key: 'chờ xử lý', label: 'Chờ chạy' }, { key: 'tạm dừng', label: 'Tạm dừng' }, { key: 'hoàn thành', label: 'Hoàn thành' }, { key: 'draft', label: 'Bản nháp' }
]
const PLATFORM_PREFIX: Record<string, string> = { zalo: 'Zalo', facebook: 'Facebook', sms: 'SMS', email: 'Email', tiktok: 'TikTok', web: 'Website' }
/** "Zalo, nhắn tin theo SĐT"; tên loại đã có tên nền tảng thì giữ nguyên. */
const campaignTypeText = (platform: string, actionLabel: string): string => {
  const prefix = PLATFORM_PREFIX[platform]
  if (!prefix || actionLabel.toLowerCase().includes(prefix.toLowerCase())) return actionLabel
  return `${prefix}, ${actionLabel.charAt(0).toLowerCase()}${actionLabel.slice(1)}`
}

type DetailTab = 'overview' | 'listingPost' | 'randomRun' | 'info' | 'data' | 'actions' | 'report' | 'accountActions' | 'contentPreview' | 'automation' | 'automationActivation' | 'emailLinks' | 'runLog' | 'accountInfo' | 'foundData' | 'findDataLog' | 'postSearchLog' | 'findDataCampaigns' | 'sourceCampaigns'
type CampaignTimePreset = 'all' | 'today' | 'yesterday' | '7_days' | '30_days' | 'this_month' | 'last_month' | '60_days' | '90_days' | 'custom'
type CampaignFilterDropdown = 'sort' | 'time' | 'account' | 'status' | 'platform' | 'action'
type DetailFilterDropdown = 'inputDataTime' | 'inputDataStatus' | 'inputDataOrigin' | 'inputDataSort' | 'actionsTime' | 'actionsStatus' | 'actionsSort' | 'actionsAction' | 'findDataLogScope'
type DetailTimePreset = 'all' | 'today' | 'yesterday' | '7_days' | '30_days' | 'custom'
type InputDataBatchStatus = Extract<CampaignInputStatus, 'chờ xử lý' | 'tạm dừng'>
type CampaignTableRow =
  | { kind: 'campaign'; item: CampaignListItem }
  | { kind: 'draft'; item: CampaignDraftSummary }
type CampaignListSortItem = Pick<CampaignListItem, 'status' | 'schedule' | 'lastRunAt'> & {
  id: number | string
}
type FindDataLogScope = 'visible' | 'all'

const CAMPAIGN_DATA_SORT_OPTIONS: ReadonlyArray<{ value: CampaignInputDataSort; label: string }> = [
  { value: 'created_desc', label: 'Tạo mới nhất' },
  { value: 'created_asc', label: 'Tạo cũ nhất' },
  { value: 'processed_desc', label: 'Cập nhật gần nhất' },
  { value: 'processed_asc', label: 'Cập nhật xa nhất' }
]

interface CampaignFilterOption {
  value: string
  label: string
  platform?: string
}

interface DetailFilterState {
  engagementFilter?: EngagementFilter
  timePreset: DetailTimePreset
  dateFrom: string
  dateTo: string
  status: string
}

interface DetailPopoverPosition {
  top?: number
  bottom?: number
  left: number
  width: number
}

interface CampaignActionMenuPosition {
  top: number
  left: number
  maxHeight: number
}

interface CampaignActionMenuAnchorRect {
  top: number
  right: number
  bottom: number
}

interface FoundValueKeywords {
  phone: Map<string, string[]>
  uid: Map<string, string[]>
  zalo: Map<string, string[]>
  postLink: Map<string, string[]>
}

interface FoundDataPayload {
  phones: string[]
  linkGroupZalos: string[]
  uids: string[]
  postLinks: string[]
  groupMembers: FoundGroupMember[]
  facebookGroups: FoundFacebookGroup[]
  uidProfiles: FoundUidProfile[]
  phoneProfiles: FoundPhoneProfile[]
  valueKeywords: FoundValueKeywords
  groupUrl: string
  total: number
}

interface FoundGroupMember {
  uid: string
  name: string
  url: string
}

interface FoundUidProfile {
  uid: string
  name: string
  url: string
  source: string
  searchKeyword?: string
}

interface FoundPhoneProfile {
  phone: string
  name: string
  uid: string
  url: string
  source: string
  searchKeyword?: string
}

interface FoundDataItem {
  key: string
  kind: FoundDataKind
  label: string
  value: string
  name?: string
  facebookGroup?: FoundFacebookGroup
  /** Link Facebook của người có SĐT/UID (người đăng bài, bình luận, thành viên group). */
  profileUrl?: string
  /** Nơi tìm ra SĐT/UID: post | comment | new_interactor | group_member. */
  source?: string
  /** Danh sách từ khóa tìm trong group đã tìm ra data này (nếu bật tìm kiếm theo từ khóa trong group). */
  searchKeywords?: string[]
  groupUrl: string
  createdAt?: string
  accountId?: number
}

// Loại data của tab Data tìm được → loại giá trị của bảng nguồn V755.
const FOUND_DATA_SOURCE_VALUE_KIND: Record<FoundDataKind, FindDataValueKind> = {
  phone: 'phone', uid: 'uid', zalo: 'zalo_group', postLink: 'post_link', facebookGroup: 'facebook_group'
}

const uniqueFoundDataSourceValues = (items: ReadonlyArray<{ kind: FoundDataKind; value: string }>): Array<{ kind: FindDataValueKind; value: string }> => {
  const seen = new Set<string>()
  const out: Array<{ kind: FindDataValueKind; value: string }> = []
  for (const item of items) {
    const kind = FOUND_DATA_SOURCE_VALUE_KIND[item.kind]
    const value = item.value.trim()
    const key = findDataValueLookupKey(kind, value)
    if (!kind || !value || seen.has(key)) continue
    seen.add(key)
    out.push({ kind, value })
  }
  return out
}

/** Đọc nguồn của các data (1.000 data mỗi lời gọi). null = DB chưa có V755 hoặc đọc lỗi (giao diện bỏ qua cột nguồn). */
const loadFoundDataValueSources = async (
  campaignId: number,
  values: Array<{ kind: FindDataValueKind; value: string }>,
  includeContent: boolean
): Promise<Map<string, FindDataValueSourceSummary> | null> => {
  const call = window.electronAPI?.findDataSourcesCall
  if (!call) return null
  const byKey = new Map<string, FindDataValueSourceSummary>()
  try {
    for (let offset = 0; offset < values.length; offset += FIND_DATA_SOURCES_LOOKUP_MAX) {
      const result = await call<FindDataSourcesValuesData>({
        action: 'campaign_values', campaignId, values: values.slice(offset, offset + FIND_DATA_SOURCES_LOOKUP_MAX), includeContent
      })
      if (!result.ok || !result.data) return null
      for (const item of result.data.items) byKey.set(findDataValueLookupKey(item.kind, item.value), item)
    }
  } catch {
    return null
  }
  return byKey
}

interface FoundDataRow {
  item: FoundDataItem
  name: string
  group?: FacebookGroupDisplay
}

interface FindDataLogRow {
  key: string
  event: CampaignRunEvent
  timeLabel: string
  source: string
  action: string
  statusLabel: string
  statusColor: string
  elementCount: string
  itemIndex: string
  link: string
  name: string
  uid: string
  contentText: string
  phones: string
  zaloGroupLinks: string
  postLinks: string
  keyword: string
  matchedKeyword: string
  aiFinalPrompt: string
  aiRawResult: string
  aiMeaningCheck: string
}

const CAMPAIGN_INPUT_DATA_EXPORT_HEADERS = ['Tên', 'Uid', 'Sđt', 'Email', 'Info1', 'Info2', 'Info3', 'Info4', 'Info5', 'Nguồn thêm data']
const SMS_CAMPAIGN_INPUT_DATA_EXPORT_HEADERS = ['Tên', 'Sđt', 'Nhà mạng', 'Info1', 'Info2', 'Info3', 'Info4', 'Info5', 'Nội dung SMS', 'Lịch gửi', 'Nguồn thêm data']
const VOICE_CALL_CAMPAIGN_INPUT_DATA_EXPORT_HEADERS = ['Tên', 'Sđt', 'Nhà mạng', 'Info1', 'Info2', 'Info3', 'Info4', 'Info5', 'Nội dung cuộc gọi', 'Lịch gọi', 'Nguồn thêm data']
const BLOCK_SCREENSHOT_EVENT_TYPE = 'browser_screenshot'
const AUTOMATION_DETAIL_PAGE_SIZE = 100
const AUTOMATION_EXECUTION_EXPORT_PAGE_SIZE = 500
const AUTOMATION_DATA_TYPE_LABELS: Record<string, string> = {
  phone: 'SĐT',
  email: 'Email',
  zalo_uid: 'UID Zalo',
  facebook_uid: 'UID Facebook'
}
const AUTOMATION_EXECUTION_STATUS_OPTIONS: Array<{ value: AutomationExecutionStatus | ''; label: string }> = [
  { value: '', label: 'Tất cả' },
  { value: 'đã thêm', label: 'Thành công' },
  { value: 'bỏ qua', label: 'Bỏ qua' },
  { value: 'lỗi', label: 'Lỗi' }
]
const FIND_DATA_LOG_EXPORT_HEADERS = [
  'Thời gian',
  'Nguồn',
  'Hành động',
  'Trạng thái',
  'Số lượng',
  'STT',
  'Link',
  'Tên',
  'UID',
  'Nội dung',
  'SĐT',
  'Link Zalo',
  'Link post',
  'Keyword',
  'Chứa keyword',
  'Prompt gửi AI',
  'Kết quả AI',
  'Kiểm tra ý nghĩa AI'
]

const formatInputDataPhoneCarrier = (row: Partial<Pick<CampaignInputData, 'phone' | 'phoneCarrier'>>): string => (
  getVietnamMobileCarrierLabel(row.phoneCarrier || getVietnamMobileCarrier(row.phone)) || '-'
)

async function listAllAutomationsForCampaign(campaignId: number): Promise<Automation[]> {
  const result = new Map<number, Automation>()
  const loadRole = async (role: 'sourceCampaignId' | 'targetCampaignId') => {
    let page = 1
    while (true) {
      const response = await window.electronAPI.listAutomations({
        [role]: campaignId,
        page,
        pageSize: AUTOMATION_DETAIL_PAGE_SIZE,
        sortBy: 'updatedAt',
        sortDirection: 'desc'
      })
      response.items.forEach(item => result.set(item.id, item))
      if (page * response.pageSize >= response.total || response.items.length === 0) break
      page += 1
    }
  }
  await Promise.all([loadRole('sourceCampaignId'), loadRole('targetCampaignId')])
  return Array.from(result.values()).sort((left, right) => (
    new Date(right.updatedAt || right.createdAt || 0).getTime() - new Date(left.updatedAt || left.createdAt || 0).getTime()
  ))
}

interface SmsCampaignDetailInfo {
  phone: string
  carrier: string
  carrierLabel: string
  simSlot: string
  content: string
  providerMessageId: string
  errorCode: string
  errorMessage: string
  sentAt: string
  deliveredAt: string
  deviceId: string
}

interface VoiceCallCampaignDetailInfo {
  phone: string
  simSlot: string
  content: string
  detectionMode: string
  profileCode: string
  answerVerified: boolean
  audioDurationMs: string
  hangupOutcome: string
  errorCode: string
  errorMessage: string
}

interface CampaignDetailTargetInfo {
  name: string
  phone: string
  uid: string
  email: string
}

type CampaignDetailTargetColumnKey = keyof CampaignDetailTargetInfo

interface CampaignDetailTargetColumn {
  key: CampaignDetailTargetColumnKey
  label: string
  minWidth: number
  exportWidth: number
}

const CAMPAIGN_DETAIL_TARGET_COLUMN_DEFS: Record<CampaignDetailTargetColumnKey, CampaignDetailTargetColumn> = {
  name: { key: 'name', label: 'Tên', minWidth: 140, exportWidth: 24 },
  phone: { key: 'phone', label: 'SĐT', minWidth: 110, exportWidth: 16 },
  uid: { key: 'uid', label: 'UID', minWidth: 150, exportWidth: 24 },
  email: { key: 'email', label: 'Email', minWidth: 180, exportWidth: 30 }
}

const getCampaignDetailTargetColumns = (campaign?: Pick<CampaignListItem, 'actionId'> | null): CampaignDetailTargetColumn[] => {
  const requirement = getCampaignInputDataRequirement(campaign?.actionId)
  const keys: CampaignDetailTargetColumnKey[] = ['name']
  // TikTok: tên và định danh của data là một (`@tài khoản` hoặc từ khoá) nên chỉ cần một cột.
  if (campaign?.actionId === TIKTOK_COMMENT_SEEDING_ACTION_ID) return keys.map(key => CAMPAIGN_DETAIL_TARGET_COLUMN_DEFS[key])

  switch (requirement?.field) {
    case 'phone':
      keys.push('phone')
      break
    case 'uid':
      keys.push('uid')
      break
    case 'email':
      keys.push('email')
      break
    case 'phone_or_uid':
      keys.push('phone', 'uid')
      break
    case 'name':
      break
  }

  return Array.from(new Set(keys)).map(key => CAMPAIGN_DETAIL_TARGET_COLUMN_DEFS[key])
}

const readDetailText = (value: unknown): string => {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

const readDetailDataText = (data: Record<string, unknown> | undefined, ...keys: string[]): string => {
  if (!data) return ''
  for (const key of keys) {
    const value = readDetailText(data[key])
    if (value) return value
  }
  return ''
}

const isDetailRecord = (value: unknown): value is Record<string, unknown> => (
  !!value && typeof value === 'object' && !Array.isArray(value)
)

const readNestedDetailDataText = (data: Record<string, unknown> | undefined, ...keys: string[]): string => {
  const direct = readDetailDataText(data, ...keys)
  if (direct) return direct
  if (!data) return ''

  for (const nestedKey of ['target', 'zaloTarget', 'inputData']) {
    const nested = data[nestedKey]
    if (!isDetailRecord(nested)) continue
    const value = readDetailDataText(nested, ...keys)
    if (value) return value
  }
  return ''
}

const displayTargetValue = (value: string): string => value || '-'
const exportTargetValue = (value: string): string => value === '-' ? '' : value
const buildTargetExportFields = (
  targetInfo: CampaignDetailTargetInfo,
  columns: CampaignDetailTargetColumn[]
): Record<string, string> => Object.fromEntries(
  columns.map(column => [column.label, exportTargetValue(targetInfo[column.key])])
)

// TikTok - Nhắn tin: bộ chạy ghi người nhận đọc được lúc chạy ở data.tiktok (chủ video có thể đã đổi tên so với link nhập).
const readTiktokMessageRecipient = (data: unknown): string => {
  const tiktok = data && typeof data === 'object' ? (data as Record<string, unknown>).tiktok : null
  if (!tiktok || typeof tiktok !== 'object') return ''
  const username = readDetailText((tiktok as Record<string, unknown>).username)
  if (!username) return ''
  const nickname = readDetailText((tiktok as Record<string, unknown>).nickname)
  return `@${username.replace(/^@/, '')}${nickname ? ` (${nickname})` : ''}`
}

const getCampaignDetailTargetInfo = (detail: CampaignDetail): CampaignDetailTargetInfo => {
  const inputData = detail.inputData
  const data = detail.data
  return {
    name: displayTargetValue(
      readTiktokMessageRecipient(data) ||
      readDetailText(inputData?.name) ||
      readNestedDetailDataText(data, 'targetName', 'name', 'displayName', 'originalName', 'zaloName', 'profileName', 'groupName', 'pageName')
    ),
    phone: displayTargetValue(
      readDetailText(inputData?.phone) ||
      readNestedDetailDataText(data, 'targetPhone', 'phone')
    ),
    uid: displayTargetValue(
      readDetailText(inputData?.uid) ||
      readNestedDetailDataText(data, 'targetUid', 'uid', 'userId', 'targetUrl', 'profileUrl', 'groupUrl', 'pageUrl')
    ),
    email: displayTargetValue(
      readDetailText(inputData?.email) ||
      readNestedDetailDataText(data, 'targetEmail', 'email')
    )
  }
}

const getSmsCampaignDetailInfo = (detail: CampaignDetail): SmsCampaignDetailInfo => {
  const data = detail.data
  const phone = readDetailDataText(data, 'phone', 'targetPhone')
  const carrier = readDetailDataText(data, 'phoneCarrier', 'carrier')
  const simSlot = readDetailDataText(data, 'simSlot')
  return {
    phone,
    carrier,
    carrierLabel: getVietnamMobileCarrierLabel(carrier) || carrier || '-',
    simSlot: simSlot ? `SIM ${simSlot}` : '-',
    content: readDetailDataText(data, 'content', 'messageContent'),
    providerMessageId: readDetailDataText(data, 'providerMessageId'),
    errorCode: readDetailDataText(data, 'errorCode'),
    errorMessage: readDetailDataText(data, 'errorMessage'),
    sentAt: readDetailDataText(data, 'sentAt'),
    deliveredAt: readDetailDataText(data, 'deliveredAt'),
    deviceId: readDetailDataText(data, 'deviceId')
  }
}

const getSmsCampaignDetailTitle = (detail: CampaignDetail): string => {
  const sms = getSmsCampaignDetailInfo(detail)
  return [
    detail.log || '',
    sms.phone ? `SĐT: ${sms.phone}` : '',
    sms.carrierLabel !== '-' ? `Nhà mạng: ${sms.carrierLabel}` : '',
    sms.simSlot !== '-' ? `SIM: ${sms.simSlot}` : '',
    sms.content ? `Nội dung: ${sms.content}` : '',
    sms.sentAt ? `Đã gửi lúc: ${formatDisplayDateTime(sms.sentAt)}` : '',
    sms.deliveredAt ? `Đã nhận lúc: ${formatDisplayDateTime(sms.deliveredAt)}` : '',
    sms.errorMessage ? `Lỗi: ${sms.errorMessage}` : '',
    sms.errorCode ? `Mã lỗi: ${sms.errorCode}` : '',
    sms.providerMessageId ? `Provider ID: ${sms.providerMessageId}` : ''
  ].filter(Boolean).join('\n') || '-'
}

const getVoiceCallCampaignDetailInfo = (detail: CampaignDetail): VoiceCallCampaignDetailInfo => {
  const data = detail.data
  const simSlot = readDetailDataText(data, 'simSlot')
  const answerVerifiedValue = data?.answerVerified
  const profileKey = readDetailDataText(data, 'profileKey', 'profileCode')
  const profileVersion = readDetailDataText(data, 'profileVersion')
  return {
    phone: readDetailDataText(data, 'phone', 'targetPhone'),
    simSlot: simSlot ? `SIM ${simSlot}` : '-',
    content: readDetailDataText(data, 'content', 'messageContent'),
    detectionMode: readDetailDataText(data, 'answerDetectionMode', 'detectionMode') || '-',
    profileCode: profileKey
      ? `${profileKey}${profileVersion ? ` v${profileVersion}` : ''}`
      : '-',
    answerVerified: answerVerifiedValue === true || answerVerifiedValue === 'true',
    audioDurationMs: readDetailDataText(data, 'audioDurationMs', 'playbackDurationMs'),
    hangupOutcome: readDetailDataText(data, 'hangupOutcome') || '-',
    errorCode: readDetailDataText(data, 'errorCode'),
    errorMessage: readDetailDataText(data, 'errorMessage')
  }
}

const getVoiceCallCampaignDetailTitle = (detail: CampaignDetail): string => {
  const voice = getVoiceCallCampaignDetailInfo(detail)
  return [
    detail.log || '',
    voice.phone ? `SĐT: ${voice.phone}` : '',
    voice.simSlot !== '-' ? voice.simSlot : '',
    voice.detectionMode !== '-' ? `Nhận biết: ${voice.detectionMode}` : '',
    `Xác minh bắt máy: ${voice.answerVerified ? 'Có' : 'Không'}`,
    voice.profileCode !== '-' ? `Profile: ${voice.profileCode}` : '',
    voice.audioDurationMs ? `Thời lượng phát: ${voice.audioDurationMs} ms` : '',
    voice.hangupOutcome !== '-' ? `Ngắt cuộc gọi: ${voice.hangupOutcome}` : '',
    voice.errorMessage ? `Lỗi: ${voice.errorMessage}` : '',
    voice.errorCode ? `Mã lỗi: ${voice.errorCode}` : ''
  ].filter(Boolean).join('\n') || '-'
}

const POST_SEARCH_LOG_EXPORT_HEADERS = [
  'Thời gian',
  'Hành động',
  'Trạng thái',
  'STT',
  'Link bài',
  'Nội dung bài',
  'Keyword',
  'Chứa keyword',
  'Prompt gửi AI',
  'Kết quả AI',
  'Kiểm tra ý nghĩa AI'
]

// Cùng tên với mục "Nơi tìm" trong form chiến dịch tìm data.
const FOUND_DATA_SOURCE_LABELS: Record<string, string> = {
  post: 'Bài post',
  comment: 'Comment',
  new_interactor: 'Tương tác mới',
  group_member: 'Thành viên group'
}

const FOUND_DATA_EMPTY = <span className="find-data-empty">-</span>
const foundDataText = (value: string | undefined) => value || FOUND_DATA_EMPTY
const foundDataCount = (value: number | undefined) => value === undefined ? FOUND_DATA_EMPTY : value.toLocaleString('vi-VN')
/** Ô "Quản trị viên" của một group: mỗi người một dòng (tên mở trang cá nhân, SĐT, email); không có danh sách thì ghi lý do. */
const foundDataGroupAdmins = (group: FacebookGroupDisplay) => {
  if (group.admins.length === 0) return group.adminScan === 'listed' ? '0' : foundDataText(group.adminSummary)
  return group.admins.map(admin => {
    const contact = [...admin.phones, ...admin.emails].join(', ')
    return (
      <div key={admin.uid || admin.url} className="find-data-admin-line">
        <a className="find-data-log-link" href={admin.url} target="_blank" rel="noreferrer" title={admin.url}>{admin.name || admin.url}</a>
        {contact ? <span className="find-data-admin-contact">{contact}</span> : null}
      </div>
    )
  })
}

// Bảng quản trị viên chỉ vẽ ngần này dòng đầu (chiến dịch tìm group có thể có hàng chục nghìn quản trị viên); file Excel luôn đủ.
const FOUND_GROUP_ADMIN_TABLE_LIMIT = 1000

const FOUND_DATA_EXPORT_OPTIONS: { kind: FoundDataKind; label: string }[] = [
  { kind: 'phone', label: 'SĐT' },
  { kind: 'uid', label: 'UID' },
  { kind: 'zalo', label: 'Link group Zalo' },
  { kind: 'postLink', label: 'Link bài post' },
  { kind: 'facebookGroup', label: 'Link group Facebook' }
]

const CAMPAIGN_TIME_PRESETS: Array<{ value: CampaignTimePreset; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'today', label: 'Hôm nay' },
  { value: 'yesterday', label: 'Hôm qua' },
  { value: '7_days', label: '7 ngày' },
  { value: '30_days', label: '30 ngày' },
  { value: 'this_month', label: 'Tháng này' },
  { value: 'last_month', label: 'Tháng trước' },
  { value: '60_days', label: '60 ngày' },
  { value: '90_days', label: '90 ngày' },
  { value: 'custom', label: 'Tùy chọn' }
]

const ADD_INPUT_DATA_TIME_PRESETS: Array<{ value: CampaignTimePreset; label: string }> = CAMPAIGN_TIME_PRESETS

const DETAIL_TIME_PRESETS: Array<{ value: DetailTimePreset; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'today', label: 'Hôm nay' },
  { value: 'yesterday', label: 'Hôm qua' },
  { value: '7_days', label: '7 ngày' },
  { value: '30_days', label: '30 ngày' },
  { value: 'custom', label: 'Tùy chọn' }
]

const DEFAULT_CAMPAIGN_TIME_PRESET: CampaignTimePreset = '7_days'
const DEFAULT_DETAIL_TIME_PRESET: DetailTimePreset = 'all'
const DETAIL_POPOVER_GAP = 8
const DETAIL_POPOVER_MARGIN = 8
const DETAIL_POPOVER_MIN_WIDTH = 180
const DETAIL_OPTION_HEIGHT = 30
const DETAIL_OPTION_GAP = 4
const DETAIL_POPOVER_PADDING_Y = 16
const DETAIL_CUSTOM_DATE_GRID_HEIGHT = 92
const CAMPAIGN_ACTION_MENU_WIDTH = 230
const CAMPAIGN_ACTION_MENU_GAP = 6
const CAMPAIGN_ACTION_MENU_MARGIN = 8
const CAMPAIGN_ACTION_MENU_FALLBACK_HEIGHT = 260
const CAMPAIGN_ACTION_MENU_MIN_MAX_HEIGHT = 80
const FIND_DATA_GROUP_ACTION_ID = 'facebook_find_data_group'
const FIND_DATA_SEARCH_ACTION_ID = 'facebook_find_data_search'
const FIND_DATA_ACTION_IDS = new Set([FIND_DATA_GROUP_ACTION_ID, FIND_DATA_SEARCH_ACTION_ID])
const EMAIL_SEND_ACTION_ID = 'email_send'
const SMS_SEND_ACTION_ID = 'sms_send'
const VOICE_CALL_ACTION_ID = 'voice_call'
const COMMENT_SEEDING_FEED_ACTION_ID = 'facebook_comment_seeding'
const COMMENT_SEEDING_POST_ACTION_ID = 'facebook_comment_seeding_post'
const ZALO_MESSAGE_PHONE_ACTION_ID = 'zalo_message_phone'
const CAMPAIGN_INPUT_DATA_PAGE_SIZE = 100
const CAMPAIGN_DETAIL_PAGE_SIZE = 100
/** Rê chuột đủ lâu mới nạp trước, lướt ngang qua thì không đọc gì. */
const HOVER_PREFETCH_DELAY_MS = 250
const POST_SEARCH_LOG_EVENT_TYPES = ['extract_post_data', 'comment_seeding_post_search_summary']
const FIND_DATA_TARGET_FIELDS = [
  'findUidTargetCampaignIds',
  'findPostLinkTargetCampaignIds',
  'findPhoneZaloMessagePhoneTargetCampaignIds',
  'findZaloGroupLinkJoinTargetCampaignIds',
  'findFacebookGroupPostTargetCampaignIds',
  'findFacebookGroupCommentTargetCampaignIds',
  'findFacebookGroupJoinTargetCampaignIds'
] as const

const CAMPAIGN_STATUS_FILTER_OPTIONS: CampaignFilterOption[] = [
  ...CAMPAIGN_STATUSES.map(status => ({ value: status, label: status })),
  { value: 'draft', label: 'Nháp' }
]

const INPUT_DATA_STATUS_FILTER_OPTIONS: CampaignFilterOption[] = CAMPAIGN_STATUSES.map(status => ({
  value: status,
  label: status
}))

const INPUT_DATA_ORIGIN_FILTER_OPTIONS: Array<{ value: CampaignInputOriginFilter; label: string }> = [
  { value: 'all', label: 'Tất cả nguồn' },
  { value: 'data_group', label: 'Nhóm data' },
  { value: 'automation', label: 'Automation' },
  { value: 'manual_or_api', label: 'Thủ công / API' },
  { value: 'direct', label: 'Data trực tiếp' }
]

const formatCampaignInputOrigin = (item: CampaignInputData): string => {
  const labels = (item.origins || []).map(origin => {
    if (origin.originKind === 'group') {
      const dataset = origin.datasetNames?.filter(Boolean).join(', ')
      if (dataset) return `${origin.groupName || 'Nhóm data'} · ${dataset}`
      if (origin.batchSourceName) return `${origin.groupName || 'Nhóm data'} · ${origin.batchSourceName}`
      return origin.groupName || 'Nhóm data'
    }
    if (origin.originKind === 'automation') return 'Từ tự động hóa'
    if (origin.originKind === 'manual') return 'Nhập trực tiếp'
    if (origin.originKind === 'api') return 'API'
    if (origin.groupName) return origin.groupName
    if (origin.automationName) return 'Từ tự động hóa'
    return origin.originKind || ''
  }).filter(Boolean)
  return Array.from(new Set(labels)).join(' · ') || (item.canonicalTargetKey ? 'Nhóm data' : 'Nhập trực tiếp')
}

const getCampaignInputAutomationReferences = (item: CampaignInputData) => {
  const references = new Map<string, { automationId: number | null; automationName: string }>()
  for (const origin of item.origins || []) {
    const automationName = String(origin.automationName || '').trim()
    if (!automationName) continue
    const automationId = Number(origin.automationId)
    const normalizedId = Number.isSafeInteger(automationId) && automationId > 0 ? automationId : null
    const key = normalizedId ? `automation:${normalizedId}` : `name:${automationName}`
    if (!references.has(key)) references.set(key, { automationId: normalizedId, automationName })
  }
  return Array.from(references.values())
}

const CAMPAIGN_DETAIL_STATUS_FILTER_OPTIONS: CampaignFilterOption[] = [
  { value: 'thành công', label: 'thành công' },
  { value: 'đã gửi', label: 'đã gửi' },
  { value: 'đã nhận', label: 'đã nhận' },
  { value: 'đã xem', label: 'đã xem' },
  { value: 'đã click', label: 'đã click' },
  { value: 'thất bại', label: 'thất bại' },
  { value: 'lỗi', label: 'lỗi' },
  { value: 'không tồn tại', label: 'không tồn tại' }
]

const CAMPAIGN_STATUS_SORT_ORDER = new Map<string, number>([
  ['đang chạy', 0],
  ['chờ xử lý', 1],
  ['draft', 1], // UI only: drafts share the scheduled campaign ordering.
  ['tạm dừng', 2],
  ['hoàn thành', 3]
])

const CAMPAIGN_PLATFORM_OPTIONS: CampaignFilterOption[] = [
  { value: 'facebook', label: 'Facebook' },
  { value: 'zalo', label: 'Zalo' },
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' }
]

const CAMPAIGN_PLATFORM_SORT_ORDER = new Map<string, number>([
  ['facebook', 0],
  ['zalo', 1],
  ['email', 2],
  ['sms', 3],
  ['web', 4]
])

const DETAIL_DOCK_MIN_HEIGHT = 220
const DETAIL_DOCK_LIST_MIN_HEIGHT = 220
const DETAIL_DOCK_MAX_HEIGHT_RESERVE = 16

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)
const canEditCampaign = (status: string) => ['chờ xử lý', 'đang chạy', 'tạm dừng'].includes(status)
const canPauseCampaign = (status: string) => status === 'chờ xử lý' || status === 'đang chạy'
const canResumeCampaign = (status: string) => status === 'tạm dừng'
const canDeleteCampaign = (status: string) => status !== 'đang chạy'

const formatIpcErrorMessage = (err: unknown, fallback: string): string => {
  const message = err instanceof Error
    ? err.message
    : typeof err === 'string'
      ? err
      : ''

  return message
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim() || fallback
}

const toStringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  return value.map(item => String(item || '').trim()).filter(Boolean)
}

const toNumberList = (value: unknown): number[] => {
  if (!Array.isArray(value)) return []
  return value
    .map(item => Number(item))
    .filter(item => Number.isFinite(item) && item > 0)
}

const uniqueNumbers = (values: number[]): number[] => Array.from(new Set(values))

const toGroupMemberList = (value: unknown): FoundGroupMember[] => {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const members: FoundGroupMember[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const member = item as { uid?: unknown; name?: unknown; url?: unknown }
    const uid = String(member.uid || '').trim()
    if (!uid || seen.has(uid)) continue
    seen.add(uid)
    members.push({
      uid,
      name: String(member.name || '').trim(),
      url: normalizeFacebookProfileUrl(member.url, uid)
    })
  }
  return members
}

const toUidProfileList = (value: unknown): FoundUidProfile[] => {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const profiles: FoundUidProfile[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const profile = item as { uid?: unknown; name?: unknown; url?: unknown; source?: unknown; searchKeyword?: unknown }
    const uid = String(profile.uid || '').trim()
    if (!uid || seen.has(uid)) continue
    seen.add(uid)
    const searchKeyword = String(profile.searchKeyword || '').trim()
    profiles.push({
      uid,
      name: String(profile.name || '').trim(),
      url: normalizeFacebookProfileUrl(profile.url, uid),
      source: String(profile.source || '').trim(),
      ...(searchKeyword ? { searchKeyword } : {})
    })
  }
  return profiles
}

const toPhoneProfileList = (value: unknown): FoundPhoneProfile[] => {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const profiles: FoundPhoneProfile[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const profile = item as { phone?: unknown; name?: unknown; uid?: unknown; url?: unknown; source?: unknown; searchKeyword?: unknown }
    const phone = String(profile.phone || '').trim()
    const key = phone.toLowerCase()
    if (!phone || seen.has(key)) continue
    seen.add(key)
    const searchKeyword = String(profile.searchKeyword || '').trim()
    profiles.push({
      phone,
      name: String(profile.name || '').trim(),
      uid: String(profile.uid || '').trim(),
      url: normalizeFacebookProfileUrl(profile.url, profile.uid),
      source: String(profile.source || '').trim(),
      ...(searchKeyword ? { searchKeyword } : {})
    })
  }
  return profiles
}

const toValueKeywordMap = (raw: unknown, normalizeKey: (key: string) => string): Map<string, string[]> => {
  const out = new Map<string, string[]>()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizeKey(rawKey)
    if (!key) continue
    const list = typeof rawVal === 'string'
      ? (rawVal.trim() ? [rawVal.trim()] : [])
      : Array.isArray(rawVal)
        ? rawVal.map(v => String(v || '').trim()).filter(Boolean)
        : []
    if (list.length === 0) continue
    out.set(key, Array.from(new Set([...(out.get(key) || []), ...list])))
  }
  return out
}

const toFoundValueKeywords = (raw: unknown): FoundValueKeywords => {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  return {
    phone: toValueKeywordMap(obj.phone, v => v.replace(/[\s.\-()+]/g, '').toLowerCase()),
    uid: toValueKeywordMap(obj.uid, v => v.trim().toLowerCase()),
    zalo: toValueKeywordMap(obj.zalo, v => v.trim().toLowerCase()),
    postLink: toValueKeywordMap(obj.postLink, v => v.trim().replace(/\/+$/g, '').toLowerCase())
  }
}

const getFindDataPayload = (detail: CampaignDetail): FoundDataPayload => {
  const data = detail.data || {}
  const phones = toStringList(data.phones)
  const linkGroupZalos = toStringList(data.linkGroupZalos)
  const uids = toStringList(data.uids)
  const postLinks = toStringList(data.postLinks)
  const groupMembers = toGroupMemberList(data.groupMembers)
  const facebookGroups = toFacebookGroupList(data.facebookGroups)
  const uidProfiles = toUidProfileList(data.uidProfiles)
  const phoneProfiles = toPhoneProfileList(data.phoneProfiles)
  const valueKeywords = toFoundValueKeywords(data.valueKeywords)
  const groupUrl = typeof data.groupUrl === 'string' ? data.groupUrl : ''
  return {
    phones,
    linkGroupZalos,
    uids,
    postLinks,
    groupMembers,
    facebookGroups,
    uidProfiles,
    phoneProfiles,
    valueKeywords,
    groupUrl,
    total: phones.length + linkGroupZalos.length + uids.length + postLinks.length + groupMembers.length + facebookGroups.length
  }
}

const getFoundDataKindLabel = (kind: FoundDataKind) => {
  switch (kind) {
    case 'phone': return 'Số điện thoại'
    case 'zalo': return 'Link group Zalo'
    case 'uid': return 'UID'
    case 'postLink': return 'Link bài post'
    case 'facebookGroup': return 'Link group Facebook'
  }
}

const getJsonObject = (value: unknown): Record<string, unknown> => (
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
)

const getNestedJsonObject = (value: unknown, key: string): Record<string, unknown> => (
  getJsonObject(getJsonObject(value)[key])
)

const getStringValue = (value: unknown): string => {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

const getNestedStringValue = (value: unknown, ...keys: string[]): string => {
  let current: unknown = value
  for (const key of keys) {
    current = getJsonObject(current)[key]
  }
  return getStringValue(current)
}

const getScreenshotPath = (event: CampaignRunEvent): string => (
  getStringValue(getJsonObject(event.debugData).screenshotPath)
)

const getScreenshotResultLabel = (event: CampaignRunEvent): string => {
  const debug = getJsonObject(event.debugData)
  const display = getStringValue(debug.runResultDisplay) || getStringValue(event.message)
  if (display) return display

  const reason = getStringValue(debug.captureReason)
  switch (reason || String(event.status || '').toLowerCase()) {
    case 'success': return 'Thành công'
    case 'failure': return 'Lỗi/thất bại'
    case 'failed': return 'Lỗi/thất bại'
    case 'error': return 'Lỗi'
    default: return '-'
  }
}

const getStringArrayValue = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value
      .map(item => getStringValue(item))
      .filter(Boolean)
  }
  const singleValue = getStringValue(value)
  return singleValue ? [singleValue] : []
}

const formatFindDataLogStatus = (status?: string | null) => {
  switch (String(status || '').toLowerCase()) {
    case 'success': return 'Thành công'
    case 'failed': return 'Lỗi'
    case 'skipped': return 'Bỏ qua'
    default: return status || '-'
  }
}

const getFindDataLogStatusColor = (status?: string | null) => {
  switch (String(status || '').toLowerCase()) {
    case 'success': return 'var(--accent-success)'
    case 'failed': return 'var(--accent-error)'
    case 'skipped': return 'var(--accent-warning)'
    default: return 'var(--text-tertiary)'
  }
}

const formatFindDataLogBoolean = (value: unknown) => {
  if (typeof value === 'boolean') return value ? 'Có' : 'Không'
  const normalized = getStringValue(value).toLowerCase()
  if (!normalized) return '-'
  if (['true', '1', 'yes', 'co', 'có'].includes(normalized)) return 'Có'
  if (['false', '0', 'no', 'khong', 'không'].includes(normalized)) return 'Không'
  return getStringValue(value)
}

const isTruthyLogValue = (value: unknown) => {
  if (typeof value === 'boolean') return value
  const normalized = getStringValue(value).toLowerCase()
  return ['true', '1', 'yes', 'co', 'có'].includes(normalized)
}

const formatFindDataLogAiCheck = (value: unknown) => {
  const normalized = getStringValue(value).toLowerCase()
  switch (normalized) {
    case 'matched': return 'Đúng ý nghĩa'
    case 'not_matched': return 'Không đúng ý nghĩa'
    case 'error': return 'Lỗi AI'
    default: return getStringValue(value) || '-'
  }
}

const getFindDataLogSource = (event: CampaignRunEvent) => {
  const targetType = String(event.targetType || '').toLowerCase()
  const eventType = String(event.eventType || '').toLowerCase()
  const entityType = getNestedStringValue(event.extractedData, 'entity', 'type').toLowerCase()
  const sourceKey = entityType || targetType

  if (eventType === 'find_data_source_summary') return 'Tổng kết'
  if (sourceKey === 'post' || sourceKey === 'feed' || eventType.includes('post')) return 'Bài viết'
  if (sourceKey === 'comment' || eventType.includes('comment')) return 'Comment'
  if (sourceKey === 'member' || eventType.includes('member')) return 'Thành viên'
  if (sourceKey === 'group') return 'Group Facebook'
  return ''
}

const buildFindDataLogRow = (event: CampaignRunEvent): FindDataLogRow => {
  const extractedData = getJsonObject(event.extractedData)
  const filters = getNestedJsonObject(extractedData, 'filters')
  const values = getNestedJsonObject(extractedData, 'values')
  const debugData = getJsonObject(event.debugData)
  const eventType = String(event.eventType || '').toLowerCase()
  const link = getNestedStringValue(extractedData, 'entity', 'url') || event.targetUrl || ''
  const valueUids = getStringArrayValue(values.uids)
  const canHaveKeywordCheck = eventType === 'extract_post_data' || eventType === 'extract_comment_data'
  const keywordEnabled = canHaveKeywordCheck && isTruthyLogValue(filters.keywordEnabled)
  const aiFinalPrompt = getStringValue(filters.aiFinalPrompt) || getStringValue(debugData.aiFinalPrompt)
  const aiRawResult = getStringValue(filters.aiRawResult)
    || getStringValue(filters.aiResult)
    || getStringValue(debugData.aiRawResult)
    || getStringValue(debugData.aiResult)
  const aiMeaningCheck = formatFindDataLogAiCheck(filters.aiCheckResult ?? debugData.aiCheckResult)

  return {
    key: String(event.id),
    event,
    timeLabel: formatDisplayDateTime(event.createdAt),
    source: getFindDataLogSource(event),
    action: event.eventName || event.eventType || '-',
    statusLabel: formatFindDataLogStatus(event.status),
    statusColor: getFindDataLogStatusColor(event.status),
    elementCount: event.elementCount === null || event.elementCount === undefined ? '-' : String(event.elementCount),
    itemIndex: event.itemIndex === null || event.itemIndex === undefined ? '-' : String(event.itemIndex),
    link,
    name: getNestedStringValue(extractedData, 'entity', 'name'),
    uid: getNestedStringValue(extractedData, 'entity', 'uid') || valueUids[0] || '',
    contentText: getNestedStringValue(extractedData, 'entity', 'contentText'),
    phones: getStringArrayValue(values.phones).join(', '),
    zaloGroupLinks: getStringArrayValue(values.zaloGroupLinks).join(', '),
    postLinks: getStringArrayValue(values.postLinks).join(', '),
    keyword: keywordEnabled ? getStringValue(filters.keyword) : '',
    matchedKeyword: keywordEnabled ? formatFindDataLogBoolean(filters.matchedKeyword) : '-',
    aiFinalPrompt: aiFinalPrompt || '-',
    aiRawResult: aiRawResult || '-',
    aiMeaningCheck
  }
}

const formatDisplayDateTime = (value?: string) => value ? new Date(value).toLocaleString('vi-VN') : '-'
const formatCount = (value: number) => new Intl.NumberFormat('vi-VN').format(value)

const getAutomationExecutionResult = (execution: AutomationExecution) => {
  if (
    execution.status === 'đã thêm'
    && (execution.targetDataGroupId || execution.targetDataGroupSyncStatus)
  ) {
    if (execution.targetDataGroupSyncStatus === 'failed') {
      return {
        label: execution.targetCampaignId ? 'Một phần lỗi' : 'Lỗi Nhóm data',
        tone: 'is-warning'
      }
    }
    if (execution.targetDataGroupSyncStatus === 'skipped') {
      return {
        label: execution.targetCampaignId ? 'Một phần bỏ qua' : 'Bỏ qua',
        tone: 'is-warning'
      }
    }
    if (execution.targetDataGroupSyncStatus !== 'completed') {
      return { label: 'Chờ Nhóm data', tone: 'is-neutral' }
    }
  }
  if (execution.status === 'đã thêm') return { label: 'Thành công', tone: 'is-success' }
  if (execution.status === 'bỏ qua') return { label: 'Bỏ qua', tone: 'is-warning' }
  if (execution.status === 'lỗi') return { label: 'Lỗi', tone: 'is-error' }
  return { label: execution.status, tone: 'is-neutral' }
}

const getAutomationExecutionDataDisplay = (execution: AutomationExecution) => {
  const snapshot = execution.dataSnapshot || {}
  const read = (key: string) => String(snapshot[key] || '').trim()
  const name = read('name')
  const identity = read('uid') || read('phone') || read('email') || execution.dataValue.trim()
  const primary = name || identity || '—'
  return {
    primary,
    secondary: identity && identity !== primary ? identity : ''
  }
}

const getAutomationExecutionDestinations = (execution: AutomationExecution) => {
  const destinations: Array<{ kind: 'campaign' | 'group'; label: string }> = []
  const campaignName = String(
    execution.targetCampaignName
    || (execution.targetCampaignId ? `#${execution.targetCampaignId}` : '')
  ).trim()
  const groupName = String(
    execution.targetDataGroupName
    || (execution.targetDataGroupId ? `#${execution.targetDataGroupId}` : '')
    || ''
  ).trim()
  const legacyGroupName = String(execution.targetContactGroupName || '').trim()

  if (campaignName) destinations.push({ kind: 'campaign', label: `Thêm vào CĐ: ${campaignName}` })
  if (groupName) destinations.push({ kind: 'group', label: `Thêm vào nhóm: ${groupName}` })
  else if (legacyGroupName) destinations.push({ kind: 'group', label: `Thêm vào nhóm liên hệ: ${legacyGroupName}` })
  return destinations
}

const getCampaignAutomationRoleLabel = (automation: Automation, campaignId: number | null) => {
  const roles = [
    automation.sourceCampaignId === campaignId ? 'A · Chiến dịch kích hoạt data' : '',
    automation.targetCampaignId === campaignId ? 'B · Chiến dịch nhận data' : ''
  ].filter(Boolean)
  return roles.join(' / ') || '—'
}

const getCampaignAutomationLinkedCampaignLabel = (automation: Automation, campaignId: number | null) => {
  const isSource = automation.sourceCampaignId === campaignId
  const isTarget = automation.targetCampaignId === campaignId
  const sourceName = automation.sourceCampaignName || `#${automation.sourceCampaignId}`
  const targetName = automation.targetCampaignName
    || (automation.targetCampaignId ? `#${automation.targetCampaignId}` : '')
  const dataGroupName = automation.targetDataGroupName
    || (automation.targetDataGroupId ? `#${automation.targetDataGroupId}` : '')
  const destinationLabels = [
    targetName ? `CD: ${targetName}` : '',
    dataGroupName ? `Nhóm: ${dataGroupName}` : ''
  ].filter(Boolean)
  if (isSource && !targetName) return destinationLabels.join(' + ') || '—'
  if (isSource && isTarget) return `${sourceName} → ${targetName}`
  if (isSource) return `Đến ${destinationLabels.join(' + ')}`
  if (isTarget) return [`Từ CD: ${sourceName}`, dataGroupName ? `Nhóm: ${dataGroupName}` : ''].filter(Boolean).join(' + ')
  return `${sourceName} → ${destinationLabels.join(' + ') || '—'}`
}

const getCampaignAutomationAccountLabel = (automation: Automation, campaignId: number | null) => {
  const names = [
    automation.sourceCampaignId === campaignId ? automation.sourceAccountName : '',
    automation.targetCampaignId === campaignId ? automation.targetAccountName : ''
  ].filter((name): name is string => Boolean(name))
  return Array.from(new Set(names)).join(' / ') || '—'
}

const formatCompactDateTime = (value?: string | null): string => {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const pad = (numberValue: number) => String(numberValue).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())} ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`
}

const formatDateTimeLocal = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const toIsoDateTimeValue = (value?: string | null): string | null => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const cloneInputDataForNewCampaign = (row: CampaignInputData): Partial<CampaignInputData> => ({
  name: row.name || '',
  phone: row.phone || '',
  phoneCarrier: row.phoneCarrier || getVietnamMobileCarrier(row.phone) || null,
  uid: row.uid || '',
  email: row.email || '',
  content: row.content || '',
  status: 'chờ xử lý',
  note: ''
})

const formatDateInput = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const getCampaignDateRange = (preset: CampaignTimePreset, now = new Date()) => {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const toDate = new Date(day)
  const fromDate = new Date(day)

  switch (preset) {
    case 'all':
      return { fromDate: '', toDate: '' }
    case 'today':
      return { fromDate: formatDateInput(day), toDate: formatDateInput(day) }
    case 'yesterday':
      fromDate.setDate(day.getDate() - 1)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(fromDate) }
    case '7_days':
      fromDate.setDate(day.getDate() - 7)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
    case '30_days':
      fromDate.setDate(day.getDate() - 30)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
    case 'this_month':
      fromDate.setDate(1)
      toDate.setMonth(day.getMonth() + 1)
      toDate.setDate(0)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
    case 'last_month':
      toDate.setDate(0)
      fromDate.setFullYear(toDate.getFullYear(), toDate.getMonth(), 1)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
    case '60_days':
      fromDate.setDate(day.getDate() - 60)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
    case '90_days':
      fromDate.setDate(day.getDate() - 90)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
    case 'custom':
      fromDate.setDate(day.getDate() - 7)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
  }
}

const getDetailDateRange = (preset: DetailTimePreset, now = new Date()) => {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const toDate = new Date(day)
  const fromDate = new Date(day)

  switch (preset) {
    case 'all':
      return { fromDate: '', toDate: '' }
    case 'today':
      return { fromDate: formatDateInput(day), toDate: formatDateInput(day) }
    case 'yesterday':
      fromDate.setDate(day.getDate() - 1)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(fromDate) }
    case '7_days':
    case 'custom':
      fromDate.setDate(day.getDate() - 6)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
    case '30_days':
      fromDate.setDate(day.getDate() - 29)
      return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) }
  }
}

const createDefaultDetailFilters = (): DetailFilterState => {
  const range = getDetailDateRange(DEFAULT_DETAIL_TIME_PRESET)
  return {
    timePreset: DEFAULT_DETAIL_TIME_PRESET,
    dateFrom: range.fromDate,
    dateTo: range.toDate,
    status: ''
  }
}

const parseDateInputBoundary = (value: string, boundary: 'start' | 'end') => {
  if (!value) return null
  const date = new Date(`${value}T${boundary === 'start' ? '00:00:00.000' : '23:59:59.999'}`)
  return Number.isNaN(date.getTime()) ? null : date
}

const parseCampaignListDateToBoundary = (value: string) => {
  const date = parseDateInputBoundary(value, 'end')
  if (!date) return null
  date.setDate(date.getDate() + 1)
  return date
}

const readCampaignListSort = (key: string | null): DesktopCampaignSort => {
  if (!key) return { ...DEFAULT_CAMPAIGN_LIST_SORT }
  try { return parseCampaignListSort(window.localStorage.getItem(key)) } catch { return { ...DEFAULT_CAMPAIGN_LIST_SORT } }
}

const writeCampaignListSort = (key: string | null, sort: DesktopCampaignSort) => {
  if (!key) return
  try { window.localStorage.setItem(key, serializeCampaignListSort(sort)) } catch { /* đầy bộ nhớ / bị chặn: chỉ mất phần nhớ */ }
}

const getCampaignInputDataFilterTime = (item: CampaignInputData, campaign: Campaign | null | undefined) => (
  item.dateAction || item.schedule || campaign?.schedule || ''
)

const toggleStringValue = (values: string[], value: string) => (
  values.includes(value)
    ? values.filter(item => item !== value)
    : [...values, value]
)

const getMultiSelectLabel = (options: CampaignFilterOption[], values: string[]) => {
  if (values.length === 0) return 'Tất cả'
  if (values.length === 1) {
    return options.find(option => option.value === values[0])?.label || values[0]
  }
  return `${values.length} đã chọn`
}

const renderCampaignFilterIcon = (key: CampaignFilterDropdown) => {
  if (key === 'time') return <CalendarDays size={12} />
  if (key === 'account') return <AtSign size={12} />
  if (key === 'status') return <CircleDot size={12} />
  if (key === 'platform') return <Monitor size={12} />
  return <Hash size={12} />
}

const formatDetailRangeDate = (value: string) => {
  if (!value) return ''
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('vi-VN')
}

const getCampaignRangeLabel = (preset: CampaignTimePreset, dateFrom: string, dateTo: string) => {
  if (preset === 'custom') {
    const startDate = formatDetailRangeDate(dateFrom)
    const endDate = formatDetailRangeDate(dateTo)
    if (startDate && endDate) return `${startDate} - ${endDate}`
    return 'Tùy chọn'
  }

  return CAMPAIGN_TIME_PRESETS.find(option => option.value === preset)?.label || 'Tất cả'
}

const getDetailRangeLabel = (filters: DetailFilterState) => {
  if (filters.timePreset === 'custom') {
    const startDate = formatDetailRangeDate(filters.dateFrom)
    const endDate = formatDetailRangeDate(filters.dateTo)
    if (startDate && endDate) return `${startDate} - ${endDate}`
    return 'Tùy chọn'
  }

  return DETAIL_TIME_PRESETS.find(option => option.value === filters.timePreset)?.label || 'Tất cả'
}

const getDetailStatusFilterLabel = (options: CampaignFilterOption[], status: string) => {
  if (!status) return 'Tất cả'
  return options.find(option => option.value === status)?.label || status
}

const getInputDataOriginFilterLabel = (filter: CampaignInputOriginFilter) => (
  INPUT_DATA_ORIGIN_FILTER_OPTIONS.find(option => option.value === filter)?.label || 'Tất cả nguồn'
)

const getFindDataLogScopeLabel = (scope: FindDataLogScope) => (
  scope === 'all' ? 'Tất cả log' : 'Log tìm kiếm'
)

const getDetailOptionPopoverHeight = (optionCount: number, includesDateGrid = false) => (
  DETAIL_POPOVER_PADDING_Y
  + (optionCount * DETAIL_OPTION_HEIGHT)
  + (Math.max(0, optionCount - 1) * DETAIL_OPTION_GAP)
  + (includesDateGrid ? DETAIL_CUSTOM_DATE_GRID_HEIGHT : 0)
)

const DETAIL_TIME_POPOVER_HEIGHT = getDetailOptionPopoverHeight(DETAIL_TIME_PRESETS.length, true)

const getDetailPopoverPosition = (
  anchor: HTMLElement,
  minWidth = DETAIL_POPOVER_MIN_WIDTH,
  expectedHeight = getDetailOptionPopoverHeight(4)
): DetailPopoverPosition => {
  const rect = anchor.getBoundingClientRect()
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight
  const maxWidth = Math.max(160, viewportWidth - DETAIL_POPOVER_MARGIN * 2)
  const width = Math.min(Math.max(rect.width, minWidth), maxWidth)
  const left = Math.min(
    Math.max(DETAIL_POPOVER_MARGIN, rect.left),
    Math.max(DETAIL_POPOVER_MARGIN, viewportWidth - width - DETAIL_POPOVER_MARGIN)
  )
  const spaceBelow = viewportHeight - rect.bottom - DETAIL_POPOVER_GAP - DETAIL_POPOVER_MARGIN
  const spaceAbove = rect.top - DETAIL_POPOVER_GAP - DETAIL_POPOVER_MARGIN
  if (spaceBelow < expectedHeight && spaceAbove > spaceBelow) {
    return {
      bottom: viewportHeight - rect.top + DETAIL_POPOVER_GAP,
      left,
      width
    }
  }

  return { top: rect.bottom + DETAIL_POPOVER_GAP, left, width }
}

const getCampaignActionMenuAnchorRect = (rect: DOMRect): CampaignActionMenuAnchorRect => ({
  top: rect.top,
  right: rect.right,
  bottom: rect.bottom
})

const getCampaignActionMenuPosition = (
  anchor: CampaignActionMenuAnchorRect,
  menuSize: { width?: number; height?: number } = {}
): CampaignActionMenuPosition => {
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight
  const titlebarHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-height')) || 0
  const minTop = titlebarHeight + CAMPAIGN_ACTION_MENU_MARGIN
  const viewportMenuHeight = Math.max(0, viewportHeight - minTop - CAMPAIGN_ACTION_MENU_MARGIN)
  const menuWidth = Math.min(
    Math.max(CAMPAIGN_ACTION_MENU_WIDTH, menuSize.width || CAMPAIGN_ACTION_MENU_WIDTH),
    Math.max(0, viewportWidth - CAMPAIGN_ACTION_MENU_MARGIN * 2)
  )
  const expectedHeight = Math.max(0, menuSize.height || CAMPAIGN_ACTION_MENU_FALLBACK_HEIGHT)
  const maxLeft = Math.max(CAMPAIGN_ACTION_MENU_MARGIN, viewportWidth - menuWidth - CAMPAIGN_ACTION_MENU_MARGIN)
  const left = Math.min(
    Math.max(CAMPAIGN_ACTION_MENU_MARGIN, anchor.right - menuWidth),
    maxLeft
  )
  const spaceBelow = Math.max(0, viewportHeight - anchor.bottom - CAMPAIGN_ACTION_MENU_GAP - CAMPAIGN_ACTION_MENU_MARGIN)
  const spaceAbove = Math.max(0, anchor.top - CAMPAIGN_ACTION_MENU_GAP - minTop)
  const opensAbove = expectedHeight > spaceBelow && spaceAbove > spaceBelow
  if (expectedHeight <= viewportMenuHeight && expectedHeight > (opensAbove ? spaceAbove : spaceBelow)) {
    // Không phía nào của nút đủ chỗ mà cả màn đủ cao: dời menu cho vừa màn (có thể che nút, như menu của hệ điều hành)
    // thay vì bắt cuộn trong menu mới thấy các mục cuối (Xoá chiến dịch, tài khoản).
    const preferredTop = opensAbove ? anchor.top - CAMPAIGN_ACTION_MENU_GAP - expectedHeight : anchor.bottom + CAMPAIGN_ACTION_MENU_GAP
    const top = Math.max(minTop, Math.min(preferredTop, viewportHeight - expectedHeight - CAMPAIGN_ACTION_MENU_MARGIN))
    return { top, left, maxHeight: viewportMenuHeight }
  }
  const availableHeight = Math.min(
    viewportMenuHeight,
    Math.max(CAMPAIGN_ACTION_MENU_MIN_MAX_HEIGHT, opensAbove ? spaceAbove : spaceBelow)
  )
  const renderedHeight = Math.min(expectedHeight, availableHeight)
  const top = opensAbove
    ? Math.max(minTop, anchor.top - CAMPAIGN_ACTION_MENU_GAP - renderedHeight)
    : Math.min(
      Math.max(minTop, anchor.bottom + CAMPAIGN_ACTION_MENU_GAP),
      Math.max(minTop, viewportHeight - renderedHeight - CAMPAIGN_ACTION_MENU_MARGIN)
    )

  return { top, left, maxHeight: availableHeight }
}

const normalizeCampaignPlatform = (value: string | undefined | null) => {
  const raw = String(value || '').trim().toLowerCase()
  if (!raw) return ''
  if (raw.includes('facebook') || raw === 'fb') return 'facebook'
  if (raw.includes('zalo')) return 'zalo'
  if (raw.includes('sms')) return 'sms'
  return raw
}

const inferCampaignPlatformFromActionId = (actionId: string) => {
  const normalized = actionId.toLowerCase()
  if (normalized === VOICE_CALL_ACTION_ID) return 'sms'
  if (normalized.startsWith('facebook_')) return 'facebook'
  if (normalized.startsWith('zalo_')) return 'zalo'
  if (normalized.startsWith('sms_')) return 'sms'
  if (normalized.startsWith('email_')) return 'email'
  if (normalized.startsWith('web_')) return 'web'
  return ''
}

const getCampaignPlatformSortOrder = (platform: string | undefined | null) => {
  const normalized = normalizeCampaignPlatform(platform)
  return CAMPAIGN_PLATFORM_SORT_ORDER.get(normalized) ?? Number.MAX_SAFE_INTEGER
}

const compareCampaignFilterOptionsByPlatform = (left: CampaignFilterOption, right: CampaignFilterOption) => {
  const leftOrder = getCampaignPlatformSortOrder(left.platform)
  const rightOrder = getCampaignPlatformSortOrder(right.platform)
  if (leftOrder !== rightOrder) return leftOrder - rightOrder

  const leftPlatform = normalizeCampaignPlatform(left.platform)
  const rightPlatform = normalizeCampaignPlatform(right.platform)
  const platformCompare = leftPlatform.localeCompare(rightPlatform, 'vi')
  if (platformCompare !== 0) return platformCompare

  const labelCompare = left.label.localeCompare(right.label, 'vi', { sensitivity: 'base' })
  return labelCompare !== 0 ? labelCompare : left.value.localeCompare(right.value, 'vi')
}

const normalizeFilterText = (value: string | undefined | null) => (
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim()
)

const getCampaignListScheduleTypeLabel = (type: CampaignListItem['scheduleType'] | undefined) => {
  if (type === 'weekly') return 'Hàng tuần'
  if (type === 'monthly') return 'Hàng tháng'
  return '1 lần'
}

const getCampaignDataGroupReactivateBlockReason = (campaign: CampaignListItem): string | null => {
  if (campaign.dataGroupIsDelete) {
    return 'Nhóm data đã bị xoá nên không thể bật nhận data trở lại.'
  }
  if (campaign.dataGroupId
    && campaign.dataGroupSourceGroupId
    && campaign.dataGroupId !== campaign.dataGroupSourceGroupId) {
    return 'Liên kết Nhóm data của chiến dịch không khớp nên không thể bật nhận data trở lại.'
  }
  if (campaign.provisioningState !== 'ready') {
    return 'Chiến dịch chưa sẵn sàng nên không thể bật nhận data trở lại.'
  }
  if (campaign.scheduleType !== 'daily' && campaign.scheduleEndDate) {
    const hardEndTime = new Date(campaign.scheduleEndDate).getTime()
    if (Number.isFinite(hardEndTime) && hardEndTime <= Date.now()) {
      return 'Chiến dịch đã qua ngày kết thúc nên không thể bật nhận data trở lại.'
    }
  }
  return null
}

const getCampaignInputProgress = (campaign: CampaignListItem) => {
  const total = Math.max(0, Number(campaign.inputDataTotalCount ?? 0))
  const completed = Math.min(Math.max(0, Number(campaign.inputDataCompletedCount ?? 0)), total)
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0
  return { completed, total, percentage }
}

const getCampaignTimeSortValue = (value: string | undefined | null) => {
  if (!value) return Number.POSITIVE_INFINITY
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time
}

const shouldSortCampaignByLastRun = (status: string) => (
  status === 'tạm dừng' || status === 'hoàn thành'
)

const getCampaignListSortTime = (campaign: CampaignListSortItem) => {
  if (shouldSortCampaignByLastRun(campaign.status)) {
    const lastRunTime = getCampaignTimeSortValue(campaign.lastRunAt)
    if (Number.isFinite(lastRunTime)) return lastRunTime
  }

  return getCampaignTimeSortValue(campaign.schedule)
}

const compareCampaignListOrder = (a: CampaignListSortItem, b: CampaignListSortItem) => {
  const statusA = CAMPAIGN_STATUS_SORT_ORDER.get(a.status) ?? CAMPAIGN_STATUS_SORT_ORDER.size
  const statusB = CAMPAIGN_STATUS_SORT_ORDER.get(b.status) ?? CAMPAIGN_STATUS_SORT_ORDER.size
  if (statusA !== statusB) return statusA - statusB

  const timeA = getCampaignListSortTime(a)
  const timeB = getCampaignListSortTime(b)
  if (timeA !== timeB) {
    if (!Number.isFinite(timeA)) return 1
    if (!Number.isFinite(timeB)) return -1
    return timeB - timeA
  }

  if (typeof a.id === 'number' && typeof b.id === 'number') return b.id - a.id
  if (typeof a.id !== typeof b.id) return typeof a.id === 'number' ? -1 : 1
  return String(a.id).localeCompare(String(b.id))
}

const getCampaignTableSortItem = (row: CampaignTableRow): CampaignListSortItem => row.kind === 'draft'
  ? { id: row.item.id, status: 'draft', schedule: row.item.schedule }
  : row.item

const formatExportTimestamp = (date = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join('') + '-' + [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('')
}

const sanitizeFileSegment = (value: string) => {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'campaign'
}

interface AddInputDataModalSubmit {
  targetCampaignIds: number[]
  campaignSchedule: string
  campaignStatus: InputDataBatchStatus
}

interface AddInputDataToCampaignModalProps {
  campaigns: CampaignListItem[]
  campaignActions: CampaignAction[]
  selectedCount: number
  onLoadCampaigns: () => Promise<void>
  onSubmit: (data: AddInputDataModalSubmit) => Promise<void>
  onClose: () => void
}

function AddInputDataToCampaignModal({
  campaigns,
  campaignActions,
  selectedCount,
  onLoadCampaigns,
  onSubmit,
  onClose
}: AddInputDataToCampaignModalProps) {
  const defaultRange = useMemo(() => getCampaignDateRange(DEFAULT_CAMPAIGN_TIME_PRESET), [])
  const [timePreset, setTimePreset] = useState<CampaignTimePreset>(DEFAULT_CAMPAIGN_TIME_PRESET)
  const [dateFrom, setDateFrom] = useState(defaultRange.fromDate)
  const [dateTo, setDateTo] = useState(defaultRange.toDate)
  const [actionId, setActionId] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selectedTargetIds, setSelectedTargetIds] = useState<Set<number>>(new Set())
  const [campaignSchedule, setCampaignSchedule] = useState(() => formatDateTimeLocal(new Date()))
  const [campaignStatus, setCampaignStatus] = useState<InputDataBatchStatus>('chờ xử lý')
  const [submitting, setSubmitting] = useState(false)

  const actionOptions = useMemo(() => (
    campaignActions
      // TikTok chỉ nhận data nhập trong "Thêm data" của chính nó (tài khoản / video TikTok hoặc từ khoá), không nhận data chép từ loại khác.
      .filter(action => !!getCampaignInputDataRequirement(action.id) && action.id !== TIKTOK_COMMENT_SEEDING_ACTION_ID && action.id !== 'tiktok_message')
      .map(action => ({ value: action.id, label: action.name || action.id }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  ), [campaignActions])

  const targetCampaigns = useMemo(() => {
    if (!loaded || !actionId) return []
    const dateStart = parseDateInputBoundary(dateFrom, 'start')
    const dateEnd = parseDateInputBoundary(dateTo, 'end')
    const hasDateFilter = timePreset !== 'all' && (!!dateStart || !!dateEnd)

    return campaigns
      .filter(campaign => {
        if (campaign.actionId !== actionId) return false
        if (campaign.status === 'đang chạy') return false
        if (campaign.dataTargetSourceMode === 'data_group') return false
        if (!getCampaignInputDataRequirement(campaign.actionId)) return false
        if (hasDateFilter) {
          if (!campaign.schedule) return false
          const scheduleDate = new Date(campaign.schedule)
          if (Number.isNaN(scheduleDate.getTime())) return false
          if (dateStart && scheduleDate < dateStart) return false
          if (dateEnd && scheduleDate > dateEnd) return false
        }
        return true
      })
      .sort(compareCampaignListOrder)
  }, [actionId, campaigns, dateFrom, dateTo, loaded, timePreset])

  useEffect(() => {
    setLoaded(false)
    setSelectedTargetIds(new Set())
  }, [actionId, timePreset, dateFrom, dateTo])

  const handleTimePresetChange = (value: CampaignTimePreset) => {
    if (value === 'custom') {
      if (!dateFrom || !dateTo) {
        const range = getCampaignDateRange(value)
        setDateFrom(range.fromDate)
        setDateTo(range.toDate)
      }
      setTimePreset(value)
      return
    }
    const range = getCampaignDateRange(value)
    setTimePreset(value)
    setDateFrom(range.fromDate)
    setDateTo(range.toDate)
  }

  const toggleTarget = (id: number) => {
    setSelectedTargetIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleLoad = async () => {
    if (!actionId) return
    setLoading(true)
    try {
      await onLoadCampaigns()
      setLoaded(true)
    } catch (error) {
      useUiStore.getState().showAlert(formatIpcErrorMessage(error, 'Không thể tải danh sách chiến dịch.'), 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = async () => {
    const scheduleIso = toIsoDateTimeValue(campaignSchedule)
    if (!scheduleIso || selectedTargetIds.size === 0) return

    setSubmitting(true)
    try {
      await onSubmit({
        targetCampaignIds: Array.from(selectedTargetIds),
        campaignSchedule: scheduleIso,
        campaignStatus
      })
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit = selectedTargetIds.size > 0 && !!toIsoDateTimeValue(campaignSchedule) && !submitting

  return (
    <div className="modal-overlay" style={{ zIndex: 2200 }} onMouseDown={onClose}>
      <div className="modal add-input-data-modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">Thêm data vào chiến dịch</div>
          <button className="btn-icon" onClick={onClose} title="Đóng">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body add-input-data-modal-body">
          <div className="add-input-data-selected-count">
            Đã chọn <strong>{selectedCount}</strong> data nguồn
          </div>

          <div className="add-input-data-grid">
            <label className="stepper-form-group">
              <span>Khung thời gian</span>
              <select className="stepper-input" value={timePreset} onChange={event => handleTimePresetChange(event.target.value as CampaignTimePreset)}>
                {ADD_INPUT_DATA_TIME_PRESETS.map(option => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>

            <label className="stepper-form-group">
              <span>Từ ngày</span>
              <input className="stepper-input" type="date" value={dateFrom} disabled={timePreset === 'all'} onChange={event => setDateFrom(event.target.value)} />
            </label>

            <label className="stepper-form-group">
              <span>Đến ngày</span>
              <input className="stepper-input" type="date" value={dateTo} disabled={timePreset === 'all'} onChange={event => setDateTo(event.target.value)} />
            </label>

            <label className="stepper-form-group add-input-data-full-row">
              <span>Loại chiến dịch</span>
              <select className="stepper-input" value={actionId} onChange={event => setActionId(event.target.value)}>
                <option value="">Chọn loại chiến dịch</option>
                {actionOptions.map(option => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="add-input-data-load-row">
            <button className="btn btn-secondary" onClick={handleLoad} disabled={!actionId || loading}>
              {loading ? <RefreshCw size={14} className="spin" /> : <RefreshCw size={14} />}
              Load chiến dịch
            </button>
          </div>

          <div className="stepper-form-group">
	            <span>Danh sách chiến dịch</span>
            <div className="add-input-data-target-list">
              {!loaded ? (
                <div className="text-muted add-input-data-empty">Bấm Load chiến dịch để xem danh sách chiến dịch.</div>
	              ) : targetCampaigns.length === 0 ? (
	                <div className="text-muted add-input-data-empty">Không có chiến dịch phù hợp.</div>
	              ) : (
	                <div className="add-input-data-target-table">
		                  <div className="add-input-data-target-header">
		                    <span></span>
		                    <span>Tên chiến dịch</span>
		                    <span>Tài khoản</span>
		                    <span>Trạng thái</span>
		                    <span>Lịch chạy</span>
		                  </div>
	                  {targetCampaigns.map(campaign => {
	                    const selected = selectedTargetIds.has(campaign.id)
	                    return (
	                      <div
	                        key={campaign.id}
	                        className={`add-input-data-target-row${selected ? ' is-selected' : ''}`}
	                        role="checkbox"
	                        aria-checked={selected}
	                        tabIndex={0}
	                        onClick={() => toggleTarget(campaign.id)}
	                        onKeyDown={event => {
	                          if (event.key === 'Enter' || event.key === ' ') {
	                            event.preventDefault()
	                            toggleTarget(campaign.id)
	                          }
	                        }}
	                      >
	                        <span className="add-input-data-target-check">
	                          <input
	                            type="checkbox"
	                            checked={selected}
	                            onClick={event => event.stopPropagation()}
	                            onKeyDown={event => event.stopPropagation()}
	                            onChange={() => toggleTarget(campaign.id)}
	                          />
		                        </span>
		                        <span className="add-input-data-target-main">
		                          <span className="add-input-data-target-name" title={campaign.name}>{campaign.name}</span>
		                        </span>
		                        <span className="add-input-data-target-account" title={campaign.accountName || '-'}>
		                          {campaign.accountName || 'Không rõ tài khoản'}
		                        </span>
		                        <span className="add-input-data-target-status-badge">{campaign.status}</span>
	                        <span className="add-input-data-target-schedule" title={formatCompactDateTime(campaign.schedule)}>
	                          {formatCompactDateTime(campaign.schedule)}
	                        </span>
	                      </div>
	                    )
	                  })}
	                </div>
	              )}
            </div>
          </div>

          <div className="add-input-data-grid">
            <label className="stepper-form-group">
              <span>Lịch chạy</span>
              <input className="stepper-input" type="datetime-local" value={campaignSchedule} onChange={event => setCampaignSchedule(event.target.value)} />
            </label>

            <label className="stepper-form-group">
              <span>Trạng thái chiến dịch</span>
              <select className="stepper-input" value={campaignStatus} onChange={event => setCampaignStatus(event.target.value as InputDataBatchStatus)}>
                <option value="chờ xử lý">chờ xử lý</option>
                <option value="tạm dừng">tạm dừng</option>
              </select>
            </label>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose} disabled={submitting}>Huỷ</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={!canSubmit}>
            {submitting ? <RefreshCw size={14} className="spin" /> : <Plus size={14} />}
            Thêm
          </button>
        </div>
      </div>
    </div>
  )
}

export default function CampaignPanel({ onOpenAccountSettings, diagnosticActionRequest, onDiagnosticsChanged, isActive, filterAccountId, accountInfoOpenRequest, onRestoreAccountFilter, randomPlanRequest, onClearFilter, onNavigateToBrowser, onOpenGeneralSettings, onOpenContentTemplates, onAskAssistant, aiChatAgents = null, dataGroupCampaignRequest, onDataGroupCampaignRequestHandled, layout = 'classic', renderToday, accountStrip, sidePane }: CampaignPanelProps) {
  const isNewLayout = layout === 'new'
  const homeTab: DetailTab = isNewLayout ? 'overview' : 'info'
  /** Tab mở ra khi bấm vào một chiến dịch: giao diện mới vào thẳng "Kết quả chạy" (nhóm Kết quả), giao diện cũ giữ tab Thông tin. */
  const openTab: DetailTab = isNewLayout ? 'actions' : homeTab
  const listTopRef = useRef<HTMLDivElement>(null)
  /** Bề rộng phần danh sách: dưới 620px đổi cả phần đầu trang, dưới 720px chỉ thu gọn hàng tab để không che "Hoàn thành". */
  const [listSize, setListSize] = useState<'' | ' is-list-tight' | ' is-list-tight is-list-narrow'>('')
  useLayoutEffect(() => {
    const element = listTopRef.current
    if (!element || !isNewLayout) return
    const read = () => {
      const { width } = element.getBoundingClientRect()
      if (width > 0) setListSize(width < 620 ? ' is-list-tight is-list-narrow' : width < 720 ? ' is-list-tight' : '')
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [isNewLayout])
  const [aiChatStart, setAiChatStart] = useState<{ campaign: CampaignListItem; project: AiChatProject } | null>(null)
  const aiChatAttentionState = useAiChatAttention()
  const {
    accounts, campaigns, campaignActions, campaignPage, campaignPageError, campaignPageResultKey, campaignSourcesRevision, campaignCatalog, loadCampaignCatalog, configureCampaignPage, setCampaignPageActive,
    campaignConfigs, campaignLogs, loadingCampaignConfigIds, loadingCampaignLogIds,
    campaignInputData, campaignInputDataTotal, loadingCampaignInputData, campaignInputDataCached,
    campaignDetails, loadingCampaignDetails,
    campaignDetailPageItems, campaignDetailPageTotal, loadingCampaignDetailPage, campaignDetailPageCached, campaignDetailPageError,
    emailCampaignLinkTrackings, emailCampaignLinkTrackingCampaignId, loadingEmailCampaignLinkTrackings,
    campaignRunEvents, loadingCampaignRunEvents,
    campaignRelationSummaries, loadingCampaignRelationSummaries,
    loadCampaigns, loadCampaignConfig, loadCampaignActions, loadAccounts,
    updateCampaign, deleteCampaign,
    bulkUpdateCampaignStatus, bulkDeleteCampaigns,
    bulkUpdateCampaignInputDataStatus, addCampaignInputDataToCampaign, addCampaignInputDataRows,
    loadCampaignInputData, refreshCampaignInputData, loadCampaignDetails, loadCampaignDetailPage, loadEmailCampaignLinkTrackings, loadCampaignRunEvents, loadCampaignRelationSummaries
  } = useCampaignStore(useShallow(state => ({ accounts: state.accounts, campaigns: state.campaigns, campaignActions: state.campaignActions, campaignPage: state.campaignPage, campaignPageError: state.campaignPageError, campaignPageResultKey: state.campaignPageResultKey, campaignSourcesRevision: state.campaignSourcesRevision, campaignCatalog: state.campaignCatalog, loadCampaignCatalog: state.loadCampaignCatalog, configureCampaignPage: state.configureCampaignPage, setCampaignPageActive: state.setCampaignPageActive, campaignConfigs: state.campaignConfigs, campaignLogs: state.campaignLogs, loadingCampaignConfigIds: state.loadingCampaignConfigIds, loadingCampaignLogIds: state.loadingCampaignLogIds, campaignInputData: state.campaignInputData, campaignInputDataTotal: state.campaignInputDataTotal, loadingCampaignInputData: state.loadingCampaignInputData, campaignInputDataCached: state.campaignInputDataCached, campaignDetails: state.campaignDetails, loadingCampaignDetails: state.loadingCampaignDetails, campaignDetailPageItems: state.campaignDetailPageItems, campaignDetailPageTotal: state.campaignDetailPageTotal, loadingCampaignDetailPage: state.loadingCampaignDetailPage, campaignDetailPageCached: state.campaignDetailPageCached, campaignDetailPageError: state.campaignDetailPageError, emailCampaignLinkTrackings: state.emailCampaignLinkTrackings, emailCampaignLinkTrackingCampaignId: state.emailCampaignLinkTrackingCampaignId, loadingEmailCampaignLinkTrackings: state.loadingEmailCampaignLinkTrackings, campaignRunEvents: state.campaignRunEvents, loadingCampaignRunEvents: state.loadingCampaignRunEvents, campaignRelationSummaries: state.campaignRelationSummaries, loadingCampaignRelationSummaries: state.loadingCampaignRelationSummaries, loadCampaigns: state.loadCampaigns, loadCampaignConfig: state.loadCampaignConfig, loadCampaignActions: state.loadCampaignActions, loadAccounts: state.loadAccounts, updateCampaign: state.updateCampaign, deleteCampaign: state.deleteCampaign, bulkUpdateCampaignStatus: state.bulkUpdateCampaignStatus, bulkDeleteCampaigns: state.bulkDeleteCampaigns, bulkUpdateCampaignInputDataStatus: state.bulkUpdateCampaignInputDataStatus, addCampaignInputDataToCampaign: state.addCampaignInputDataToCampaign, addCampaignInputDataRows: state.addCampaignInputDataRows, loadCampaignInputData: state.loadCampaignInputData, refreshCampaignInputData: state.refreshCampaignInputData, loadCampaignDetails: state.loadCampaignDetails, loadCampaignDetailPage: state.loadCampaignDetailPage, loadEmailCampaignLinkTrackings: state.loadEmailCampaignLinkTrackings, loadCampaignRunEvents: state.loadCampaignRunEvents, loadCampaignRelationSummaries: state.loadCampaignRelationSummaries })))
  const { snapshot: campaignVisibility } = useCampaignTypeVisibility()
  const campaignSourceScope = useAuthStore(s => s.user ? `${s.user.organizationId}:${s.user.staffId}` : null)
  const pendingReasons = useCampaignPendingReasons(campaigns, campaignSourceScope)
  const isAdminAkabiz = useAuthStore(s => !!s.user?.isAdminAkabiz)
  const entitlements = useAuthStore(s => s.user?.entitlements)
  const canManageCampaignActions = isAdminAkabiz
  const canViewAllFindDataLogs = isAdminAkabiz
  const showAlert = useUiStore(s => s.showAlert)

  const [showForm, setShowForm] = useState(false)
  const [showAgentForm, setShowAgentForm] = useState(false)
  // Form Đăng tin BĐS (V738): thêm mới (campaign null), xem / sửa chiến dịch đăng tin đã lưu, hoặc nhân bản tin.
  const webPostEnabled = useAuthStore(s => s.user?.webPostEnabled === true)
  const [listingForm, setListingForm] = useState<{ campaign: CampaignConfig | null; clone: boolean; edit?: boolean } | null>(null)
  // Đăng tin BĐS "Copy từ nguồn": mở chiến dịch của nguồn (xem / duyệt tin), nhân bản, hoặc thêm nguồn mới.
  const [listingSourceForm, setListingSourceForm] = useState<{ campaignId: number | null; cloneFrom: number | null } | null>(null)
  const isListingSourceConfig = (config: CampaignConfig) => isListingSourceCampaignSettings((config.extraSettings as Record<string, unknown> | undefined)?.listingPost)
  const [showActionManager, setShowActionManager] = useState(false)
  const [showAddInputDataModal, setShowAddInputDataModal] = useState(false)
  const [addDataCampaign, setAddDataCampaign] = useState<CampaignConfig | null>(null)
  const handledDiagnosticAction = useRef<string | null>(null)
  const [diagnosticAccount, setDiagnosticAccount] = useState<AutoAccount | null>(null)
  const [campaignAccountActions, setCampaignAccountActions] = useState<{ account: AutoAccount; campaign: CampaignListItem } | null>(null)
  // "Mức ưu tiên" (V807): mức của từng chiến dịch đọc kèm lượt tình trạng nick (AccountPanel), danh sách không đọc thêm.
  const runPriorityMeta = useRunPriorityMeta(campaignSourceScope)
  const [priorityCampaign, setPriorityCampaign] = useState<CampaignListItem | null>(null)
  const runPriorityOf = (campaign: CampaignListItem): RunPriorityValue => runPriorityMeta?.priorities.get(campaign.id) ?? 0
  const canSetRunPriority = (campaign: CampaignListItem) => Boolean(runPriorityMeta?.enabled)
    && runPriorityApplies(campaign.actionId) && canEditCampaign(campaign.status)
  const saveRunPriority = async (campaign: CampaignListItem, runPriority: RunPriorityValue) => {
    const result = await window.electronAPI.setCampaignRunPriority({ campaignId: campaign.id, runPriority })
      .catch(() => ({ ok: false as const, code: 'failed' as const, message: 'Chưa đổi được mức ưu tiên. Vui lòng thử lại.' }))
    if (!result.ok) { showAlert(result.message || 'Chưa đổi được mức ưu tiên. Vui lòng thử lại.', 'error'); return }
    setStoredRunPriority(campaignSourceScope, campaign.id, runPriority)
    setPriorityCampaign(null)
    showAlert(RUN_PRIORITY_SAVED, 'success')
  }
  // Tab "Hành động": số hành động của chiến dịch đã tải và tín hiệu tải lại khi modal Hành động của tài khoản đóng.
  const [accountActionsCount, setAccountActionsCount] = useState<{ campaignId: number; count: number | null } | null>(null)
  const [accountActionsRevision, setAccountActionsRevision] = useState(0)
  // Cột "Giới hạn lượt": đổi khi cần đọc lại ngay (Làm mới, vừa sửa giới hạn, vừa mở khóa hành động).
  const [limitProgressForce, setLimitProgressForce] = useState(0)
  const [diagnosticFacebookAccount, setDiagnosticFacebookAccount] = useState<AutoAccount | null>(null)
  const [diagnosticRandomAccount, setDiagnosticRandomAccount] = useState<AutoAccount | null>(null)
  const [campaignFormSection, setCampaignFormSection] = useState<'schedule' | undefined>()
  const [limitUpdateCampaign, setLimitUpdateCampaign] = useState<CampaignConfig | null>(null)
  const [contentMediaUpdateCampaign, setContentMediaUpdateCampaign] = useState<CampaignConfig | null>(null)
  const campaignDrafts = useCampaignDrafts(isActive)
  const editSession = useCampaignEditSession(isActive)
  const [editingCampaign, setEditingCampaign] = useState<CampaignConfig | null>(null)
  // Xem chiến dịch / Sửa (tạm dừng lúc lưu): chế độ mở form, dòng báo khi nạp lại, form trước đã tạm dừng chiến dịch chưa.
  const [campaignFormMode, setCampaignFormMode] = useState<'view' | 'edit'>('edit')
  const [campaignFormNotice, setCampaignFormNotice] = useState<string | undefined>(undefined)
  const [campaignFormPausedByForm, setCampaignFormPausedByForm] = useState(false)
  const [campaignFormKey, setCampaignFormKey] = useState(0)
  // Tạo nhanh (docs/UI_UX_SPEED_PLAN.md mục D): nút Tạo chiến dịch mở "quick", mục Form đầy đủ mở "full".
  const [campaignFormView, setCampaignFormView] = useState<'quick' | 'full'>('full')
  const [cloneFromId, setCloneFromId] = useState<number | undefined>(undefined)
  const [campaignFormInitialActionId, setCampaignFormInitialActionId] = useState<string | undefined>(undefined)
  const [campaignFormInitialDetails, setCampaignFormInitialDetails] = useState<Partial<CampaignInputData>[] | undefined>(undefined)
  const [campaignFormInitialDataGroup, setCampaignFormInitialDataGroup] = useState<DataGroup | undefined>(undefined)
  const [campaignFormModalZIndex, setCampaignFormModalZIndex] = useState<number | undefined>(undefined)
  const [selectedCampaignId, setSelectedCampaignId] = useState<number | null>(null)
  const selectedCampaignIdRef = useRef<number | null>(null)
  selectedCampaignIdRef.current = selectedCampaignId
  const navigationLoadRequestedRef = useRef<number | null>(null)
  const [navigationLoadCompletedRequestId, setNavigationLoadCompletedRequestId] = useState<number | null>(null)
  const [classicDockOpen, setClassicDockOpen] = useState(true)
  // Giao diện mới: "khung chi tiết đang mở" = khung bên phải đang hiện mục Chi tiết.
  const { sideDetailShown, sideCollapsed, sideExpanded } = useUiLayoutStore(useShallow(state => ({
    sideDetailShown: state.sideView === 'detail' && !state.sideCollapsed, sideCollapsed: state.sideCollapsed, sideExpanded: state.sideExpanded
  })))
  const detailDockOpen = isNewLayout ? sideDetailShown : classicDockOpen
  const setDetailDockOpen = (open: boolean) => {
    if (!isNewLayout) setClassicDockOpen(open)
    else if (open) useUiLayoutStore.getState().openSide('detail')
    else useUiLayoutStore.getState().leaveSideDetail()
  }
  // Lần dựng đầu (mở app, đăng nhập lại) chưa chọn gì, và lúc chiến dịch đang xem bị bỏ chọn hay xoá: khung về Tiến trình.
  // Khách tự bấm mục Chi tiết khi chưa chọn chiến dịch thì vẫn ở đó và thấy câu hướng dẫn.
  useLayoutEffect(() => {
    if (isNewLayout && selectedCampaignId === null) useUiLayoutStore.getState().leaveSideDetail()
  }, [isNewLayout, selectedCampaignId])
  // Chiến dịch vừa bấm Xoá ở giao diện mới: ẩn khỏi danh sách trong lúc còn Hoàn tác được.
  const [pendingDeleteIds, setPendingDeleteIds] = useState<number[]>([])
  const pendingDeleteTimers = useRef(new Map<number, { timer: number; campaign: CampaignListItem }>())
  const [detailTab, setDetailTab] = useState<DetailTab>(homeTab)
  // Tab Báo cáo giữ nguyên số đã tải khi chuyển qua tab khác của cùng chiến dịch (như Web); đổi chiến dịch/đóng khung thì tải lại.
  const [reportCampaignId, setReportCampaignId] = useState<number | null>(null)
  // Mục menu "Xem báo cáo chi tiết" dựng lại tab Báo cáo (đọc số mới) như Web.
  const [reportOpenRevision, setReportOpenRevision] = useState(0)
  const [randomPlanAccountId, setRandomPlanAccountId] = useState<number | null>(null)
  const randomPlanAccount = accounts.find(account => account.id === randomPlanAccountId)
  // Tải sẵn form chiến dịch lúc rảnh để lần bấm "Thêm chiến dịch" đầu tiên không phải chờ.
  useEffect(() => whenIdle(() => { CampaignFormModal.preload() }, 6000), [])
  useEffect(() => {
    if (!randomPlanRequest) return
    setRandomPlanAccountId(randomPlanRequest.accountId)
  }, [randomPlanRequest?.accountId, randomPlanRequest?.requestId])
  const [accountInfoAccountId, setAccountInfoAccountId] = useState<number | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [campaignPageNumber, setCampaignPageNumber] = useState(1)
  const [selectionLoading, setSelectionLoading] = useState(false)
  const [allSelection, setAllSelection] = useState<{ key: string; total: number } | null>(null)
  const selectionRequest = useRef(0)
  const [debouncedCampaignSearch, setDebouncedCampaignSearch] = useState('')

  const [selectedInputDataIds, setSelectedInputDataIds] = useState<Set<number>>(new Set())
  const selectedInputDataIdsRef = useRef(selectedInputDataIds)
  selectedInputDataIdsRef.current = selectedInputDataIds
  // Chọn theo khoảng STT: tăng mỗi lần lựa chọn bị xoá vì đổi chiến dịch / bộ lọc, để bỏ kết quả của lượt đọc trang đang chạy dở.
  const inputDataSelectionEpochRef = useRef(0)
  const [bulkActionLoading, setBulkActionLoading] = useState(false)
  const [inputDataActionLoading, setInputDataActionLoading] = useState(false)
  const [openInputDataActionMenu, setOpenInputDataActionMenu] = useState(false)
  const [openCampaignActionMenuId, setOpenCampaignActionMenuId] = useState<number | null>(null)
  const [dataGroupSourceStatuses, setDataGroupSourceStatuses] = useState<Record<number, CampaignDataGroupSourceStatus | 'loading' | 'error'>>({})
  const dataGroupSourceTogglePendingRef = useRef<Set<number>>(new Set())
  // "Nhận data mới trở lại": hỏi ngày kết thúc đồng bộ mới trước khi bật lại (V723).
  const [dataGroupSyncReopenCampaign, setDataGroupSyncReopenCampaign] = useState<CampaignListItem | null>(null)
  const [relatedAutomations, setRelatedAutomations] = useState<Automation[]>([])
  const [relatedAutomationsLoading, setRelatedAutomationsLoading] = useState(false)
  const [relatedAutomationExecutions, setRelatedAutomationExecutions] = useState<AutomationExecution[]>([])
  const [relatedAutomationExecutionTotal, setRelatedAutomationExecutionTotal] = useState(0)
  const [relatedAutomationExecutionOverallTotal, setRelatedAutomationExecutionOverallTotal] = useState(0)
  const [automationExecutionsLoading, setAutomationExecutionsLoading] = useState(false)
  const [automationExecutionsExporting, setAutomationExecutionsExporting] = useState(false)
  const [automationExecutionPage, setAutomationExecutionPage] = useState(1)
  const [automationExecutionSearch, setAutomationExecutionSearch] = useState('')
  const [debouncedAutomationExecutionSearch, setDebouncedAutomationExecutionSearch] = useState('')
  const [automationExecutionStatus, setAutomationExecutionStatus] = useState<AutomationExecutionStatus | ''>('')
  const [automationExecutionRole, setAutomationExecutionRole] = useState<CampaignAutomationExecutionRole>('all')
  const [automationExecutionDateFrom, setAutomationExecutionDateFrom] = useState('')
  const [automationExecutionDateTo, setAutomationExecutionDateTo] = useState('')
  const [automationDetailRefreshRevision, setAutomationDetailRefreshRevision] = useState(0)
  const [viewingRelatedAutomation, setViewingRelatedAutomation] = useState<Automation | null>(null)
  const [automationViewLoadingId, setAutomationViewLoadingId] = useState<number | null>(null)
  const [editingRelatedAutomation, setEditingRelatedAutomation] = useState<Automation | null>(null)
  const [automationEditOptions, setAutomationEditOptions] = useState<AutomationOptions | null>(null)
  const [automationEditLoadingId, setAutomationEditLoadingId] = useState<number | null>(null)
  const [campaignActionMenuPosition, setCampaignActionMenuPosition] = useState<CampaignActionMenuPosition | null>(null)
  const [zaloLoginAccount, setZaloLoginAccount] = useState<AutoAccount | null>(null)
  const [zaloLoginEvent, setZaloLoginEvent] = useState<ZaloLoginQrEvent | null>(null)
  const [zaloLoginStarting, setZaloLoginStarting] = useState(false)
  const [detailDockHeight, setDetailDockHeight] = useState<number | null>(null)
  // Giao diện mới
  const [showFilters, setShowFilters] = useState(false)
  const [attentionOnly, setAttentionOnly] = useState(false)
  const statusCountsRef = useRef<{ key: string; counts: Partial<Record<CampaignStatusTab, number>> }>({ key: '', counts: {} })
  const { campaignPaneWidth, campaignWidePaneWidth } = useUiLayoutStore(useShallow(state => ({ campaignPaneWidth: state.campaignPaneWidth, campaignWidePaneWidth: state.campaignWidePaneWidth })))
  // Dòng chiến dịch nhận một bộ lệnh không đổi qua các lần vẽ (gọi bản mới nhất qua ref) nên chỉ dòng có thay đổi mới vẽ lại.
  const aiProjectsCacheRef = useRef<{ agents: unknown; byAction: Map<string, AiChatProject[]> }>({ agents: null, byAction: new Map() })
  const rowActionsRef = useRef<(CampaignListRowHandlers & { main: (campaign: CampaignListItem, action: CampaignRowMainAction | 'addData') => void }) | null>(null)
  const rowHandlers = useMemo<CampaignListRowHandlers>(() => ({
    open: campaign => rowActionsRef.current?.open(campaign),
    hover: campaign => rowActionsRef.current?.hover(campaign),
    hoverEnd: () => rowActionsRef.current?.hoverEnd(),
    toggleSelect: campaign => rowActionsRef.current?.toggleSelect(campaign),
    main: (campaign, action) => rowActionsRef.current?.main(campaign, action),
    menu: (campaign, event, fromPointer) => rowActionsRef.current?.menu(campaign, event, fromPointer),
    limits: campaign => rowActionsRef.current?.limits(campaign),
    ask: (campaign, project) => rowActionsRef.current?.ask(campaign, project),
    askLegacy: (campaign, mode) => rowActionsRef.current?.askLegacy(campaign, mode)
  }), [])
  const todayActions = useMemo<CampaignTodayActions>(() => ({
    open: campaign => { const run = rowActionsRef.current; if (run && useCampaignStore.getState().selectedCampaignId !== campaign.id) run.open(campaign) },
    run: (campaign, action) => rowActionsRef.current?.main(campaign, action)
  }), [])
  const [foundDataExportKinds, setFoundDataExportKinds] = useState<Set<FoundDataKind>>(
    () => new Set(FOUND_DATA_EXPORT_OPTIONS.map(option => option.kind))
  )
  // Tab Data tìm được của chiến dịch tìm group bằng search: xem theo group (mặc định) hoặc theo quản trị viên; đổi chiến dịch thì về group.
  const [foundDataView, setFoundDataView] = useState<'groups' | 'admins'>('groups')
  // Nguồn data (V755) của tab Data tìm được: đọc một lần khi mở tab (tối đa 2.000 data đầu), bấm ô thì mở bảng "Nguồn data".
  const [foundDataSources, setFoundDataSources] = useState<{ campaignId: number; byKey: Map<string, FindDataValueSourceSummary> } | null>(null)
  const [foundSourcePanelItem, setFoundSourcePanelItem] = useState<{ campaignId: number; kind: FindDataValueKind; value: string; label: string } | null>(null)
  const defaultTimeRange = useMemo(() => getCampaignDateRange(DEFAULT_CAMPAIGN_TIME_PRESET), [])
  const [timePreset, setTimePreset] = useState<CampaignTimePreset>(DEFAULT_CAMPAIGN_TIME_PRESET)
  const [dateFrom, setDateFrom] = useState(defaultTimeRange.fromDate)
  const [dateTo, setDateTo] = useState(defaultTimeRange.toDate)
  const [campaignNameSearch, setCampaignNameSearch] = useState('')
  // Cách sắp danh sách chiến dịch (câu 6: chỉ lưu cách sắp, theo tổ chức + nhân viên; bộ lọc không lưu).
  const campaignListKey = useAuthStore(s => s.user ? campaignListStorageKey(s.user.organizationId, s.user.staffId) : null)
  const [campaignSort, setCampaignSortState] = useState<DesktopCampaignSort>(() => readCampaignListSort(campaignListKey))
  const [campaignSortKey, setCampaignSortKey] = useState(campaignListKey)
  if (campaignSortKey !== campaignListKey) {
    setCampaignSortKey(campaignListKey)
    setCampaignSortState(readCampaignListSort(campaignListKey))
  }
  const setCampaignSort = (next: DesktopCampaignSort) => {
    setCampaignSortState(next)
    writeCampaignListSort(campaignListKey, next)
  }
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCampaignSearch(campaignNameSearch), 300)
    return () => clearTimeout(timer)
  }, [campaignNameSearch])

  const [statusFilters, setStatusFilters] = useState<string[]>([])
  const [accountFilters, setAccountFilters] = useState<string[]>([])
  const [platformFilters, setPlatformFilters] = useState<string[]>([])
  const [actionFilters, setActionFilters] = useState<string[]>([])
  const pageFilters = useMemo<DesktopCampaignFilters>(() => ({
    applyDisplaySettings: true,
    // Luôn gửi: DB có V785 sắp theo đây và trả accountActivity cho cột tài khoản; DB cũ bỏ qua.
    sort: campaignSort,
    ...(debouncedCampaignSearch.trim() ? { search: debouncedCampaignSearch.trim() } : {}),
    ...(timePreset !== 'all' && dateFrom ? { dateFrom } : {}),
    ...(timePreset !== 'all' && dateTo ? { dateTo } : {}),
    ...(statusFilters.length ? { statuses: statusFilters } : {}),
    ...(accountFilters.length ? { accountIds: accountFilters.map(Number) } : {}),
    ...(filterAccountId ? { filterAccountId } : {}),
    ...(platformFilters.length ? { platforms: platformFilters } : {}),
    ...(actionFilters.length ? { actionIds: actionFilters } : {})
  }), [campaignSort, debouncedCampaignSearch, timePreset, dateFrom, dateTo, statusFilters, accountFilters, filterAccountId, platformFilters, actionFilters])
  const pageFilterKey = JSON.stringify(pageFilters)
  // DB chưa có V785 thì kết quả không có `sort`: danh sách vẫn theo thứ tự mặc định, ô Sắp xếp khoá kèm câu báo.
  const campaignSortSupported = !campaignPage || !!campaignPage.sort
  const effectiveCampaignSort = campaignSortSupported ? campaignSort : DEFAULT_CAMPAIGN_LIST_SORT
  const campaignSortColumn = campaignSortOption(effectiveCampaignSort.by)
  const [inputDataFilters, setInputDataFilters] = useState<DetailFilterState>(() => createDefaultDetailFilters())
  const [inputDataOriginFilter, setInputDataOriginFilter] = useState<CampaignInputOriginFilter>('all')
  const [inputDataSearch, setInputDataSearch] = useState('')
  const [debouncedInputDataSearch, setDebouncedInputDataSearch] = useState('')
  const [inputDataPage, setInputDataPage] = useState(1)
  const [inputDataSort, setInputDataSort] = useState<CampaignInputDataSort>('created_desc')
  const [actionDetailFilters, setActionDetailFilters] = useState<DetailFilterState>(() => createDefaultDetailFilters())
  const [actionDetailSearch, setActionDetailSearch] = useState('')
  const [debouncedActionDetailSearch, setDebouncedActionDetailSearch] = useState('')
  const [actionDetailPage, setActionDetailPage] = useState(1)
  const [actionDetailSort, setActionDetailSort] = useState<CampaignDetailSort>('created_desc')
  // Bộ lọc Hành động của tab Kết quả chạy (V539/V540): Tất cả (mặc định, đọc v2 như cũ), một hành động, hoặc gộp theo data.
  const [resultActionView, setResultActionView] = useState<CampaignResultActionView>({ kind: 'all' })
  const [resultActionRequestedName, setResultActionRequestedName] = useState<string | undefined>()
  const [mergedResultSort, setMergedResultSort] = useState<CampaignResultRecipientSort>('processed_desc')
  const [mergedResultState, setMergedResultState] = useState<CampaignResultMergedState>({ total: 0, loading: true, failed: false })
  const [mergedResultReload, setMergedResultReload] = useState(0)
  const [mergedExportProgress, setMergedExportProgress] = useState<{ done: number; total: number } | null>(null)
  const [mergedExportError, setMergedExportError] = useState('')
  const mergedExportCancelled = useRef(false)
  const resultActions = useCampaignResultActions(selectedCampaignId)
  const resultMerged = resultActionView.kind === 'merged'
  const resultActionCode = resultActionView.kind === 'action' ? resultActionView.code : undefined
  const [exportingCampaignDetails, setExportingCampaignDetails] = useState(false)
  const [exportingFoundData, setExportingFoundData] = useState(false)
  const [findDataLogScope, setFindDataLogScope] = useState<FindDataLogScope>('visible')
  const [screenshotPreview, setScreenshotPreview] = useState<{ dataUrl: string; title: string } | null>(null)
  const [openFilterDropdown, setOpenFilterDropdown] = useState<CampaignFilterDropdown | null>(null)
  const [filterPopoverPosition, setFilterPopoverPosition] = useState<DetailPopoverPosition | null>(null)
  const [openDetailDropdown, setOpenDetailDropdown] = useState<DetailFilterDropdown | null>(null)
  const [detailPopoverPosition, setDetailPopoverPosition] = useState<DetailPopoverPosition | null>(null)
  const [showInitialCampaignLoading, setShowInitialCampaignLoading] = useState(true)
  const [showManualCampaignLoading, setShowManualCampaignLoading] = useState(false)
  const campaignPlatformOptions = useMemo(
    () => CAMPAIGN_PLATFORM_OPTIONS.filter(option => canUsePlatform(option.value, entitlements)),
    [entitlements]
  )
  const accountFilterOptions = useMemo<CampaignFilterOption[]>(() => {
    const optionMap = new Map<string, CampaignFilterOption>()
    accounts.forEach(account => {
      const value = String(account.id)
      optionMap.set(value, {
        value,
        label: account.name || `ID: ${account.id}`,
        platform: account.flatformType
      })
    })
    ;(campaignPage?.extraAccounts || []).forEach(account => {
      const value = String(account.id)
      if (!optionMap.has(value)) optionMap.set(value, { value, label: account.name || `ID: ${account.id}`, platform: '' })
    })
    campaigns.forEach(campaign => {
      const value = String(campaign.accountId)
      if (!optionMap.has(value)) {
        optionMap.set(value, {
          value,
          label: campaign.accountName || `ID: ${campaign.accountId}`,
          platform: ''
        })
      }
      if (campaign.secondaryAccountId) {
        const secondaryValue = String(campaign.secondaryAccountId)
        if (!optionMap.has(secondaryValue)) {
          optionMap.set(secondaryValue, {
            value: secondaryValue,
            label: campaign.secondaryAccountName || `ID: ${campaign.secondaryAccountId}`,
            platform: ''
          })
        }
      }
    })
    campaignDrafts.items.forEach(draft => draft.accountIds.forEach(id => {
      if (!optionMap.has(String(id))) optionMap.set(String(id), { value: String(id), label: `ID: ${id}`, platform: '' })
    }))
    return Array.from(optionMap.values()).sort(compareCampaignFilterOptionsByPlatform)
  }, [accounts, campaigns, campaignPage, campaignDrafts.items])
  const workAreaRef = useRef<HTMLDivElement>(null)
  const detailDockRef = useRef<HTMLDivElement>(null)
  const findDataLogTableWrapRef = useRef<HTMLDivElement>(null)
  const findDataLogXScrollRef = useRef<HTMLDivElement>(null)
  const filterPanelRef = useRef<HTMLDivElement>(null)
  const inputDataActionMenuRef = useRef<HTMLDivElement>(null)
  const campaignActionMenuAnchorRef = useRef<CampaignActionMenuAnchorRect | null>(null)
  const campaignActionMenuByKeyboardRef = useRef(false)
  const campaignActionMenuRef = useRef<HTMLDivElement | null>(null)
  const initialCampaignLoadSettledRef = useRef(false)
  const handledNavigationRequestRef = useRef<number | null>(null)
  const selectedCampaignSummary = campaigns.find(campaign => campaign.id === selectedCampaignId)
  const randomRunAccount = selectedCampaignSummary?.actionId.startsWith('facebook_')
    ? accounts.find(account => account.id === selectedCampaignSummary.accountId && account.facebookRandomRunEnabled)
    : undefined
  useEffect(() => {
    if (detailTab === 'randomRun' && !randomRunAccount) setDetailTab(homeTab)
  }, [detailTab, randomRunAccount])
  const selectedCampaignConfig = selectedCampaignId ? campaignConfigs[selectedCampaignId] : undefined
  // Tab "Tin đăng" của chiến dịch đăng tin (không có ở chiến dịch Copy từ nguồn: tin nằm ở form nguồn).
  const selectedListingSettings = (selectedCampaignConfig?.extraSettings as Record<string, any> | undefined)?.listingPost as Record<string, any> | undefined
  const selectedListingSite = webPostEnabled && selectedCampaignSummary && isListingPostAction(selectedCampaignSummary.actionId) && selectedListingSettings?.source !== true
    ? getListingSiteByActionId(selectedCampaignSummary.actionId) : null
  const selectedListingPostId = Number(selectedListingSettings?.listingPostId) > 0 ? Number(selectedListingSettings?.listingPostId) : null
  useEffect(() => {
    if (detailTab === 'listingPost' && !selectedListingSite) setDetailTab(homeTab)
  }, [detailTab, selectedListingSite])
  useEffect(() => { setFoundDataView('groups') }, [selectedCampaignId])
  const selectedContentPreview = useMemo(
    () => selectedCampaignConfig ? buildCampaignContentPreview(selectedCampaignConfig) : null,
    [selectedCampaignConfig]
  )
  const supportsContentPreview = !!getContentTemplateChannelForAction(selectedCampaignSummary?.actionId)
  const selectedCampaignLog = selectedCampaignId ? campaignLogs[selectedCampaignId] : undefined

  useEffect(() => {
    const request = dataGroupCampaignRequest
    if (!request || handledNavigationRequestRef.current === request.requestId) return

    // Tạo chiến dịch: từ Nhóm data (kèm nhóm) hoặc từ Tự động hóa (form trống).
    if (request.mode === 'create') {
      handledNavigationRequestRef.current = request.requestId
      setEditingCampaign(null)
      setCloneFromId(undefined)
      setCampaignFormInitialActionId(undefined)
      setCampaignFormInitialDetails(undefined)
      setCampaignFormInitialDataGroup(request.group ?? undefined)
      setCampaignFormView(request.view === 'quick' && !request.group ? 'quick' : 'full')
      setCampaignFormKey(key => key + 1)
      setCampaignFormModalZIndex(3800)
      setShowForm(true)
      onDataGroupCampaignRequestHandled?.(request.requestId)
      return
    }

    const campaign = campaigns.find(item => item.id === request.campaignId)
    if (campaign) {
      handledNavigationRequestRef.current = request.requestId
      if (request.openFormIfEditable) {
        if (!canEditCampaign(campaign.status)) {
          showAlert('Chỉ có thể mở form chiến dịch khi trạng thái là "chờ xử lý" hoặc "tạm dừng".', 'info')
          onDataGroupCampaignRequestHandled?.(request.requestId)
          return
        }
        // Mở thẳng chế độ sửa, chưa tạm dừng: tạm dừng lúc lưu (docs/CAMPAIGN_VIEW_THEN_EDIT_PLAN.md mục 5.7).
        void loadCampaignConfig(campaign.id, { force: true })
          .then(config => {
            if (handledNavigationRequestRef.current !== request.requestId) return
            if (!config || editSession.current.signal.aborted) return
            if (!canEditCampaign(config.status)) {
              showAlert('Trạng thái chiến dịch đã thay đổi. Chỉ có thể mở form khi chiến dịch là "chờ xử lý" hoặc "tạm dừng".', 'info')
              void loadCampaigns({ silent: true })
              return
            }
            setCampaignFormInitialActionId(undefined)
            setCampaignFormInitialDetails(undefined)
            setCampaignFormInitialDataGroup(undefined)
            openCampaignForm(config, 'edit')
            setCloneFromId(undefined)
            setCampaignFormModalZIndex(3800)
            setShowForm(true)
          })
          .catch(err => {
            showAlert(formatIpcErrorMessage(err, 'Không thể tải cấu hình chiến dịch.'), 'error')
          })
          .finally(() => {
            onDataGroupCampaignRequestHandled?.(request.requestId)
          })
        return
      }
      setAccountInfoAccountId(campaign.accountId ?? null)
      setSelectedCampaignId(campaign.id)
      setDetailTab(openTab)
      setDetailDockOpen(true)
      onDataGroupCampaignRequestHandled?.(request.requestId)
      return
    }

    if (navigationLoadCompletedRequestId === request.requestId) {
      handledNavigationRequestRef.current = request.requestId
      showAlert('Không tìm thấy chiến dịch liên kết hoặc chiến dịch đã bị xoá.', 'error')
      onDataGroupCampaignRequestHandled?.(request.requestId)
      return
    }

    if (navigationLoadRequestedRef.current !== request.requestId) {
      navigationLoadRequestedRef.current = request.requestId
      setSelectedCampaignId(request.campaignId ?? null)
      const query = useCampaignStore.getState().campaignPageQuery
      if (query) configureCampaignPage({ ...query, selectedId: request.campaignId })
      void Promise.resolve(loadCampaigns({ silent: true, passive: true })).finally(() => {
        setNavigationLoadCompletedRequestId(request.requestId)
      })
    }
  }, [
    campaigns,
    dataGroupCampaignRequest,
    loadCampaignConfig,
    loadCampaigns,
    configureCampaignPage,
    setSelectedCampaignId,
    navigationLoadCompletedRequestId,
    onDataGroupCampaignRequestHandled,
    showAlert
  ])

  // Bộ lọc để trả về khi bấm "Quay lại chiến dịch …" (chỉ khi mở thông tin bằng bấm đúp thẻ tài khoản, xem accountInfoOpenRequest).
  const accountInfoReturnRef = useRef<{ accountId: number; filterAccountId: number | null } | null>(null)
  useEffect(() => {
    if (!accountInfoOpenRequest) return
    accountInfoReturnRef.current = accountInfoOpenRequest.returnFilter
      ? { accountId: accountInfoOpenRequest.accountId, filterAccountId: accountInfoOpenRequest.returnFilter.filterAccountId } : null
    setAccountInfoAccountId(accountInfoOpenRequest.accountId)
    setDetailTab('accountInfo')
    setDetailDockOpen(true)
  }, [accountInfoOpenRequest?.accountId, accountInfoOpenRequest?.requestId])

  useEffect(() => { void loadCampaignActions() }, [loadCampaignActions])
  useEffect(() => {
    setCampaignPageActive(isActive && !bulkActionLoading)
    return () => setCampaignPageActive(false)
  }, [isActive, bulkActionLoading, setCampaignPageActive])
  useEffect(() => {
    if (campaignPage || campaignPageError) {
      initialCampaignLoadSettledRef.current = true
      setShowInitialCampaignLoading(false)
    }
  }, [campaignPage, campaignPageError])

  useEffect(() => {
    setDataGroupSourceStatuses(prev => {
      const entries = Object.entries(prev)
      if (entries.length === 0) return prev

      const campaignById = new Map(campaigns.map(campaign => [campaign.id, campaign]))
      let changed = false
      const next = { ...prev }
      entries.forEach(([campaignId]) => {
        const numericCampaignId = Number(campaignId)
        if (dataGroupSourceTogglePendingRef.current.has(numericCampaignId)) return
        const campaign = campaignById.get(numericCampaignId)
        if (campaign && !campaign.dataGroupSourceStatus) return
        delete next[numericCampaignId]
        changed = true
      })
      return changed ? next : prev
    })
  }, [campaigns])

  useEffect(() => {
    if (!window.electronAPI?.onZaloLoginQrEvent) return
    return window.electronAPI.onZaloLoginQrEvent((event) => {
      const activeAccountId = zaloLoginAccount?.id
      if (!activeAccountId || event.accountId !== activeAccountId) return

      setZaloLoginEvent(event)
      if (event.status === 'success') {
        onDiagnosticsChanged?.()
        setZaloLoginAccount(null)
        setZaloLoginEvent(null)
        loadAccounts()
        loadCampaigns()
        showAlert(event.message || 'Đăng nhập Zalo thành công', 'success')
      } else if (event.status === 'error') {
        loadAccounts()
        showAlert(event.message || 'Đăng nhập Zalo thất bại', 'error')
      }
    })
  }, [zaloLoginAccount?.id, loadAccounts, loadCampaigns, showAlert, onDiagnosticsChanged])

  // V660: dải tự thêm người được gắn tag cần cài đặt của chiến dịch nhắn tin bạn bè; TikTok cần cài đặt "Lấy data" để biết có tab
  // "Data tìm được" không.
  useEffect(() => {
    if (!isActive || !detailDockOpen || !selectedCampaignId) return
    if (selectedCampaignSummary?.actionId !== 'zalo_message_friend' && selectedCampaignSummary?.actionId !== TIKTOK_COMMENT_SEEDING_ACTION_ID) return
    if (selectedCampaignConfig) return
    void loadCampaignConfig(selectedCampaignId).catch(() => {})
  }, [isActive, detailDockOpen, loadCampaignConfig, selectedCampaignSummary?.actionId, selectedCampaignConfig, selectedCampaignId])

  useEffect(() => {
    if (!isActive || !detailDockOpen || !selectedCampaignId || (detailTab !== 'info' && detailTab !== 'overview' && detailTab !== 'contentPreview')) return
    if (selectedCampaignConfig) return
    void loadCampaignConfig(selectedCampaignId).catch(err => {
      console.error('Failed to load selected campaign config:', err)
    })
  }, [isActive, detailDockOpen, detailTab, loadCampaignConfig, selectedCampaignConfig, selectedCampaignId])

  useEffect(() => {
    if (detailTab === 'contentPreview' && !supportsContentPreview) setDetailTab(homeTab)
  }, [detailTab, supportsContentPreview])

  const loadOlderHistory = useCampaignRunLog(selectedCampaignId, isActive && detailDockOpen && detailTab === 'runLog')

  useEffect(() => {
    if (detailTab === 'report' && selectedCampaignId) setReportCampaignId(selectedCampaignId)
  }, [detailTab, selectedCampaignId])

  // Câu hỏi của hai tab đọc theo trang; lượt nạp trước khi rê chuột dùng đúng câu này nên lúc mở tab lấy được trang đã nạp.
  const inputDataPageQuery = (page: number) => {
    const dateStart = inputDataFilters.timePreset === 'all'
      ? null
      : parseDateInputBoundary(inputDataFilters.dateFrom, 'start')
    const dateEnd = inputDataFilters.timePreset === 'all'
      ? null
      : parseDateInputBoundary(inputDataFilters.dateTo, 'end')
    return {
      sort: inputDataSort,
      search: debouncedInputDataSearch.trim() || undefined,
      status: inputDataFilters.status as CampaignInputStatus | '',
      originFilter: inputDataOriginFilter,
      dateFrom: dateStart?.toISOString() || null,
      dateTo: dateEnd?.toISOString() || null,
      offset: (page - 1) * CAMPAIGN_INPUT_DATA_PAGE_SIZE,
      limit: CAMPAIGN_INPUT_DATA_PAGE_SIZE
    }
  }
  // Nạp trước khi rê chuột (phương án tốc độ A7): dòng chiến dịch nạp cấu hình, nút tab nạp trang đầu. Mỗi trang tối đa một lần mỗi phút.
  const hoverTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(hoverTimer.current), [])
  const hoverPrefetch = (run: () => void) => {
    window.clearTimeout(hoverTimer.current)
    hoverTimer.current = window.setTimeout(run, HOVER_PREFETCH_DELAY_MS)
  }
  const cancelHoverPrefetch = () => window.clearTimeout(hoverTimer.current)
  const prefetchCampaignConfig = (campaignId: number) => hoverPrefetch(() => {
    const state = useCampaignStore.getState()
    if (!state.campaignConfigs[campaignId] && !state.loadingCampaignConfigIds[campaignId]) void state.loadCampaignConfig(campaignId).catch(() => {})
  })
  const prefetchDetailTab = (tab: DetailTab) => {
    if (!selectedCampaignId || tab === detailTab) return
    if (tab === 'data') hoverPrefetch(() => void useCampaignStore.getState().prefetchCampaignPage('data', selectedCampaignId, inputDataPageQuery(1)))
    else if (tab === 'actions' && !resultMerged) hoverPrefetch(() => void useCampaignStore.getState().prefetchCampaignPage('result', selectedCampaignId, getCampaignDetailPageQuery(0, CAMPAIGN_DETAIL_PAGE_SIZE)))
  }

  // Load only the data needed by the active campaign detail tab.
  useEffect(() => {
    if (!selectedCampaignId) return
    if (detailTab === 'data') {
      loadCampaignInputData(selectedCampaignId, inputDataPageQuery(inputDataPage))
      return
    }
    if (detailTab === 'actions') {
      // Chế độ gộp tự đọc theo trang của nó (CampaignResultMergedView), không đọc danh sách kết quả.
      if (resultMerged) return
      loadCampaignDetailPage(selectedCampaignId, getCampaignDetailPageQuery((actionDetailPage - 1) * CAMPAIGN_DETAIL_PAGE_SIZE, CAMPAIGN_DETAIL_PAGE_SIZE))
      return
    }
    if (detailTab === 'foundData') {
      loadCampaignDetails(selectedCampaignId)
      return
    }
    if (detailTab === 'emailLinks') {
      return
    }
    if (detailTab === 'runLog') {
      loadCampaignRunEvents(selectedCampaignId, {
        userVisibleOnly: true,
        eventTypes: [BLOCK_SCREENSHOT_EVENT_TYPE],
        limit: 500,
        latest: true
      })
      return
    }
    if (detailTab === 'findDataLog') {
      loadCampaignRunEvents(selectedCampaignId, {
        userVisibleOnly: !canViewAllFindDataLogs || findDataLogScope === 'visible',
        limit: 500
      })
      return
    }
    if (detailTab === 'postSearchLog') {
      loadCampaignRunEvents(selectedCampaignId, {
        userVisibleOnly: true,
        eventTypes: POST_SEARCH_LOG_EVENT_TYPES,
        limit: 500
      })
    }
  }, [
    selectedCampaignId,
    detailTab,
    loadCampaignInputData,
    loadCampaignDetails,
    loadCampaignDetailPage,
    loadCampaignRunEvents,
    findDataLogScope,
    canViewAllFindDataLogs,
    debouncedInputDataSearch,
    inputDataFilters.dateFrom,
    inputDataFilters.dateTo,
    inputDataFilters.status,
    inputDataFilters.timePreset,
    inputDataOriginFilter,
    inputDataPage,
    inputDataSort,
    debouncedActionDetailSearch,
    actionDetailFilters.dateFrom,
    actionDetailFilters.dateTo,
    actionDetailFilters.status,
    actionDetailFilters.engagementFilter,
    actionDetailFilters.timePreset,
    actionDetailPage,
    actionDetailSort,
    resultMerged,
    resultActionCode
  ])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedInputDataSearch(inputDataSearch), 250)
    return () => window.clearTimeout(timer)
  }, [inputDataSearch])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedActionDetailSearch(actionDetailSearch), 250)
    return () => window.clearTimeout(timer)
  }, [actionDetailSearch])

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedAutomationExecutionSearch(automationExecutionSearch),
      250
    )
    return () => window.clearTimeout(timer)
  }, [automationExecutionSearch])

  useEffect(() => {
    setInputDataPage(1)
  }, [debouncedInputDataSearch, inputDataFilters.dateFrom, inputDataFilters.dateTo, inputDataFilters.status, inputDataFilters.timePreset, inputDataOriginFilter, selectedCampaignId])

  useEffect(() => {
    setActionDetailPage(1)
  }, [debouncedActionDetailSearch, actionDetailFilters.dateFrom, actionDetailFilters.dateTo, actionDetailFilters.status, actionDetailFilters.engagementFilter, actionDetailFilters.timePreset, selectedCampaignId, resultActionCode])

  // Danh sách hành động: tải khi đang ở một hành động hoặc chế độ gộp (tên cột, tên hành động); "Tất cả" chỉ tải khi mở bảng chọn.
  useEffect(() => {
    if (detailTab === 'actions' && resultActionView.kind !== 'all') resultActions.load()
  }, [detailTab, resultActionView.kind, resultActions.load])

  useEffect(() => {
    const pageCount = Math.max(1, Math.ceil(campaignInputDataTotal / CAMPAIGN_INPUT_DATA_PAGE_SIZE))
    if (inputDataPage > pageCount) setInputDataPage(pageCount)
  }, [campaignInputDataTotal, inputDataPage])

  useEffect(() => {
    const pageCount = Math.max(1, Math.ceil(campaignDetailPageTotal / CAMPAIGN_DETAIL_PAGE_SIZE))
    if (actionDetailPage > pageCount) setActionDetailPage(pageCount)
  }, [actionDetailPage, campaignDetailPageTotal])

  useEffect(() => {
    let disposed = false
    setRelatedAutomations([])
    setRelatedAutomationExecutions([])
    setRelatedAutomationExecutionTotal(0)
    setRelatedAutomationExecutionOverallTotal(0)
    if (!selectedCampaignId) return () => { disposed = true }

    setRelatedAutomationsLoading(true)
    void listAllAutomationsForCampaign(selectedCampaignId)
      .then(items => {
        if (!disposed) setRelatedAutomations(items)
      })
      .catch(error => {
        console.error('Failed to load campaign automation relations:', error)
        if (!disposed) setRelatedAutomations([])
      })
      .finally(() => {
        if (!disposed) setRelatedAutomationsLoading(false)
      })

    void window.electronAPI.listCampaignAutomationDetails({
      campaignId: selectedCampaignId,
      role: 'all',
      offset: 0,
      limit: 1
    })
      .then(result => {
        if (!disposed) setRelatedAutomationExecutionOverallTotal(result.total)
      })
      .catch(error => {
        console.error('Failed to load campaign automation execution total:', error)
        if (!disposed) setRelatedAutomationExecutionOverallTotal(0)
      })

    return () => { disposed = true }
  }, [selectedCampaignId, automationDetailRefreshRevision])

  useEffect(() => {
    let disposed = false
    if (!selectedCampaignId) {
      return () => { disposed = true }
    }

    const dateStart = parseDateInputBoundary(automationExecutionDateFrom, 'start')
    const dateEnd = parseDateInputBoundary(automationExecutionDateTo, 'end')
    setAutomationExecutionsLoading(true)
    void window.electronAPI.listCampaignAutomationDetails({
      campaignId: selectedCampaignId,
      role: automationExecutionRole,
      status: automationExecutionStatus,
      search: debouncedAutomationExecutionSearch.trim() || undefined,
      dateFrom: dateStart?.toISOString() || null,
      dateTo: dateEnd?.toISOString() || null,
      offset: (automationExecutionPage - 1) * AUTOMATION_DETAIL_PAGE_SIZE,
      limit: AUTOMATION_DETAIL_PAGE_SIZE
    })
      .then(result => {
        if (disposed) return
        setRelatedAutomationExecutions(result.items)
        setRelatedAutomationExecutionTotal(result.total)
      })
      .catch(error => {
        console.error('Failed to load campaign automation executions:', error)
        if (!disposed) {
          setRelatedAutomationExecutions([])
          setRelatedAutomationExecutionTotal(0)
        }
      })
      .finally(() => {
        if (!disposed) setAutomationExecutionsLoading(false)
      })

    return () => { disposed = true }
  }, [
    selectedCampaignId,
    automationExecutionRole,
    automationExecutionStatus,
    debouncedAutomationExecutionSearch,
    automationExecutionDateFrom,
    automationExecutionDateTo,
    automationExecutionPage,
    automationDetailRefreshRevision
  ])

  useEffect(() => {
    setAutomationExecutionPage(1)
  }, [
    selectedCampaignId,
    automationExecutionRole,
    automationExecutionStatus,
    debouncedAutomationExecutionSearch,
    automationExecutionDateFrom,
    automationExecutionDateTo
  ])

  useEffect(() => {
    const pageCount = Math.max(1, Math.ceil(relatedAutomationExecutionTotal / AUTOMATION_DETAIL_PAGE_SIZE))
    if (automationExecutionPage > pageCount) setAutomationExecutionPage(pageCount)
  }, [automationExecutionPage, relatedAutomationExecutionTotal])

  useEffect(() => {
    setInputDataFilters(createDefaultDetailFilters())
    setInputDataSort('created_desc')
    setInputDataOriginFilter('all')
    setInputDataSearch('')
    setDebouncedInputDataSearch('')
    setInputDataPage(1)
    setActionDetailFilters(createDefaultDetailFilters())
    setActionDetailSort('created_desc')
    setActionDetailSearch('')
    setDebouncedActionDetailSearch('')
    setActionDetailPage(1)
    setResultActionView({ kind: 'all' })
    setResultActionRequestedName(undefined)
    setMergedResultSort('processed_desc')
    mergedExportCancelled.current = true
    setMergedExportProgress(null)
    setMergedExportError('')
    setAutomationExecutionSearch('')
    setDebouncedAutomationExecutionSearch('')
    setAutomationExecutionStatus('')
    setAutomationExecutionRole('all')
    setAutomationExecutionDateFrom('')
    setAutomationExecutionDateTo('')
    setAutomationExecutionPage(1)
    setRelatedAutomationExecutionTotal(0)
    setRelatedAutomationExecutionOverallTotal(0)
    setViewingRelatedAutomation(null)
    setEditingRelatedAutomation(null)
    setAutomationEditOptions(null)
    setFindDataLogScope('visible')
    setScreenshotPreview(null)
    setOpenDetailDropdown(null)
    setDetailPopoverPosition(null)
  }, [selectedCampaignId])

  useEffect(() => {
    if (!canViewAllFindDataLogs) {
      if (findDataLogScope !== 'visible') setFindDataLogScope('visible')
      setOpenDetailDropdown(null)
      setDetailPopoverPosition(null)
    }
  }, [canViewAllFindDataLogs, findDataLogScope])

  useEffect(() => {
    setOpenDetailDropdown(null)
    setDetailPopoverPosition(null)
  }, [detailTab])

  useEffect(() => {
    if (!openFilterDropdown) return

    const handleDocumentMouseDown = (event: MouseEvent) => {
      if (!filterPanelRef.current?.contains(event.target as Node)) {
        setOpenFilterDropdown(null)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenFilterDropdown(null)
    }

    document.addEventListener('mousedown', handleDocumentMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [openFilterDropdown])

  useLayoutEffect(() => {
    const panel = filterPanelRef.current
    const anchor = panel?.querySelector<HTMLButtonElement>(`[data-campaign-filter="${openFilterDropdown}"]`)
    if (!panel || !anchor || !openFilterDropdown) {
      setFilterPopoverPosition(null)
      return
    }
    const minWidth = openFilterDropdown === 'action' ? 420 : openFilterDropdown === 'time' ? 300 : openFilterDropdown === 'sort' ? 200 : 240
    const updatePosition = () => {
      const next = getDetailPopoverPosition(
        anchor, minWidth, openFilterDropdown === 'time' ? 440 : 280
      )
      setFilterPopoverPosition(previous => previous
        && previous.top === next.top && previous.bottom === next.bottom
        && previous.left === next.left && previous.width === next.width ? previous : next)
    }
    updatePosition()
    const observer = new ResizeObserver(updatePosition)
    observer.observe(anchor)
    // A banner can move the filter without resizing it; the surrounding flex layout resizes instead.
    for (let ancestor: HTMLElement | null = panel; ancestor; ancestor = ancestor.parentElement) {
      observer.observe(ancestor)
    }
    const handleScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Element && target.contains(anchor) || target === document) updatePosition()
    }
    document.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', updatePosition)
    return () => {
      observer.disconnect()
      document.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [openFilterDropdown, statusFilters, accountFilters, platformFilters, actionFilters, timePreset, dateFrom, dateTo, campaignSort])

  useEffect(() => {
    if (!openDetailDropdown) return

    const handleDocumentMouseDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !target.closest('.detail-filter-dropdown-field')) {
        setOpenDetailDropdown(null)
        setDetailPopoverPosition(null)
      }
    }
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenDetailDropdown(null)
        setDetailPopoverPosition(null)
      }
    }
    const handleViewportChange = () => {
      setOpenDetailDropdown(null)
      setDetailPopoverPosition(null)
    }
    const handleDocumentScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Element && target.closest('.detail-filter-popover')) return
      handleViewportChange()
    }

    document.addEventListener('mousedown', handleDocumentMouseDown)
    document.addEventListener('keydown', handleDocumentKeyDown)
    document.addEventListener('scroll', handleDocumentScroll, true)
    window.addEventListener('resize', handleViewportChange)
    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown)
      document.removeEventListener('keydown', handleDocumentKeyDown)
      document.removeEventListener('scroll', handleDocumentScroll, true)
      window.removeEventListener('resize', handleViewportChange)
    }
  }, [openDetailDropdown])

  useEffect(() => {
    if (!openInputDataActionMenu) return

    const handleDocumentMouseDown = (event: MouseEvent) => {
      if (!inputDataActionMenuRef.current?.contains(event.target as Node)) {
        setOpenInputDataActionMenu(false)
      }
    }

    document.addEventListener('mousedown', handleDocumentMouseDown)
    return () => document.removeEventListener('mousedown', handleDocumentMouseDown)
  }, [openInputDataActionMenu])

  useEffect(() => {
    if (!openCampaignActionMenuId) return

    const closeOpenCampaignActionMenu = () => {
      setOpenCampaignActionMenuId(null)
      setCampaignActionMenuPosition(null)
      campaignActionMenuAnchorRef.current = null
    }
    const handleDocumentMouseDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !target.closest('.campaign-action-dropdown, .campaign-action-menu, .campaign-row2-more')) {
        closeOpenCampaignActionMenu()
      }
    }
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeOpenCampaignActionMenu()
    }
    const handleDocumentScroll = (event: Event) => {
      if (event.target instanceof Node && campaignActionMenuRef.current?.contains(event.target)) return
      closeOpenCampaignActionMenu()
    }

    document.addEventListener('mousedown', handleDocumentMouseDown)
    document.addEventListener('keydown', handleDocumentKeyDown)
    document.addEventListener('scroll', handleDocumentScroll, true)
    window.addEventListener('resize', closeOpenCampaignActionMenu)
    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown)
      document.removeEventListener('keydown', handleDocumentKeyDown)
      document.removeEventListener('scroll', handleDocumentScroll, true)
      window.removeEventListener('resize', closeOpenCampaignActionMenu)
    }
  }, [openCampaignActionMenuId])

  useLayoutEffect(() => {
    if (!openCampaignActionMenuId || !campaignActionMenuAnchorRef.current || !campaignActionMenuRef.current) return
    const menu = campaignActionMenuRef.current
    const anchor = campaignActionMenuAnchorRef.current
    const updatePosition = () => {
      if (campaignActionMenuRef.current !== menu || campaignActionMenuAnchorRef.current !== anchor) return
      const nextPosition = getCampaignActionMenuPosition(anchor, {
        width: menu.offsetWidth,
        height: menu.scrollHeight + menu.offsetHeight - menu.clientHeight
      })
      setCampaignActionMenuPosition(current => {
        if (
          !current ||
          (Math.abs(current.top - nextPosition.top) < 1 &&
            Math.abs(current.left - nextPosition.left) < 1 &&
            Math.abs(current.maxHeight - nextPosition.maxHeight) < 1)
        ) {
          return current
        }
        return nextPosition
      })
    }
    updatePosition()
    const observer = new ResizeObserver(updatePosition)
    observer.observe(menu)
    return () => observer.disconnect()
  }, [openCampaignActionMenuId])

  // Fence pending selections as soon as either the entered or applied filters change.
  useLayoutEffect(() => {
    selectionRequest.current++
    setSelectionLoading(false)
    setAllSelection(null)
    setSelectedIds(new Set())
    setOpenCampaignActionMenuId(null)
    setCampaignActionMenuPosition(null)
    campaignActionMenuAnchorRef.current = null
  }, [pageFilterKey, campaignNameSearch, campaignSourceScope, campaignVisibility?.revision])

  useEffect(() => {
    const allowedPlatforms = new Set(campaignPlatformOptions.map(option => option.value))
    setPlatformFilters(prev => {
      const next = prev.filter(value => allowedPlatforms.has(value))
      return next.length === prev.length ? prev : next
    })
  }, [campaignPlatformOptions, platformFilters])

  useEffect(() => {
    const allowedAccounts = new Set(accountFilterOptions.map(option => option.value))
    setAccountFilters(prev => {
      const next = prev.filter(value => allowedAccounts.has(value))
      return next.length === prev.length ? prev : next
    })
  }, [accountFilterOptions, accountFilters])

  useEffect(() => {
    inputDataSelectionEpochRef.current += 1
    setSelectedInputDataIds(new Set())
    setOpenInputDataActionMenu(false)
  }, [
    selectedCampaignId,
    debouncedInputDataSearch,
    inputDataFilters.timePreset,
    inputDataFilters.dateFrom,
    inputDataFilters.dateTo,
    inputDataFilters.status,
    inputDataOriginFilter
  ])

  const requireCampaignConfig = async (
    campaign: CampaignListItem,
    fallbackMessage = 'Không thể tải cấu hình chiến dịch.'
  ): Promise<CampaignConfig | null> => {
    try {
      const config = await loadCampaignConfig(campaign.id, { force: true })
      if (!config) showAlert(fallbackMessage, 'error')
      return config
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, fallbackMessage), 'error')
      return null
    }
  }

  const openCampaignForm = (config: CampaignConfig, mode: 'view' | 'edit', options: { notice?: string; pausedByForm?: boolean } = {}) => {
    setEditingCampaign(config)
    setCampaignFormMode(mode)
    setCampaignFormNotice(options.notice)
    setCampaignFormPausedByForm(options.pausedByForm === true)
    setCampaignFormKey(value => value + 1)
  }

  /** Sửa: đọc cấu hình mới nhất rồi mở form ở chế độ sửa; chiến dịch chỉ tạm dừng lúc lưu (khi có thay đổi). */
  const handleEdit = async (campaign: CampaignListItem, section?: 'schedule') => {
    const signal = editSession.current.signal
    const config = await requireCampaignConfig(campaign)
    if (!config || signal.aborted) return
    if (isListingPostAction(config.actionId) && isListingSourceConfig(config)) { setListingSourceForm({ campaignId: config.id, cloneFrom: null }); return }
    if (isListingPostAction(config.actionId)) { setListingForm({ campaign: config, clone: false, edit: true }); return }
    if (!canEditCampaign(config.status)) {
      showAlert('Chiến dịch đã đổi trạng thái và không còn có thể chỉnh sửa.', 'info')
      void loadCampaigns({ silent: true })
      return
    }
    setCampaignFormInitialActionId(undefined)
    setCampaignFormInitialDetails(undefined)
    openCampaignForm(config, 'edit')
    setCampaignFormSection(section)
    setCloneFromId(undefined)
    setShowForm(true)
  }

  /** Xem chiến dịch: mọi trạng thái, không tạm dừng; trong form có nút "Sửa". */
  const handleView = async (campaign: CampaignListItem) => {
    const signal = editSession.current.signal
    const config = await requireCampaignConfig(campaign)
    if (!config || signal.aborted) return
    if (isListingPostAction(config.actionId) && isListingSourceConfig(config)) { setListingSourceForm({ campaignId: config.id, cloneFrom: null }); return }
    if (isListingPostAction(config.actionId)) { setListingForm({ campaign: config, clone: false }); return }
    setCampaignFormInitialActionId(undefined)
    setCampaignFormInitialDetails(undefined)
    openCampaignForm(config, 'view')
    setCampaignFormSection(undefined)
    setCloneFromId(undefined)
    setShowForm(true)
  }

  const handleDiagnosticAction = (campaign: CampaignListItem, action: CampaignPanelAction) => {
    // Cùng cách mở tab Báo cáo của menu chiến dịch: tăng revision để tab đọc lại số liệu mới.
    if (action === 'report') { setReportOpenRevision(value => value + 1); openCampaignDetailTab(campaign, 'report'); return }
    const account = accounts.find(item => item.id === campaign.accountId)
    if (action === 'schedule') { void handleEdit(campaign, 'schedule'); return }
    if (action === 'limits') { void handleOpenLimitUpdate(campaign); return }
    if (action === 'content') { void handleOpenContentMediaUpdate(campaign); return }
    if (action === 'data') { openCampaignDetailTab(campaign, 'data'); return }
    if (action === 'importData') { void handleOpenAddDataToCurrentCampaignModal(campaign); return }
    if (action === 'results') { openCampaignDetailTab(campaign, 'actions'); return }
    if (action === 'history') { openCampaignDetailTab(campaign, 'runLog'); return }
    if (!account) { showAlert('Chưa tải được tài khoản. Vui lòng kiểm tra lại.', 'info'); return }
    if (action === 'randomSettings') {
      if (account.flatformType === 'facebook') setDiagnosticRandomAccount(account)
      return
    }
    if (action === 'accountActions') { setDiagnosticAccount(account); return }
    if (action === 'account') { onOpenAccountSettings?.(account.id); return }
    if (account.flatformType === 'facebook') setDiagnosticFacebookAccount(account)
    else if (account.flatformType === 'zalo') void handleZaloLogin(campaign, account)
    else onOpenAccountSettings?.(account.id)
  }

  const runDelete = async (campaign: CampaignListItem) => {
    try {
      await deleteCampaign(campaign.id)
      if (selectedCampaignIdRef.current === campaign.id) setSelectedCampaignId(null)
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể xoá chiến dịch.'), 'error')
    } finally {
      setPendingDeleteIds(ids => ids.filter(id => id !== campaign.id))
    }
  }

  const handleDelete = (campaign: CampaignListItem) => {
    if (!canDeleteCampaign(campaign.status)) {
      showAlert('Không thể xoá chiến dịch đang chạy.', 'info')
      return
    }
    // Giao diện mới: không hỏi trước. Dòng ẩn ngay, 8 giây sau mới xoá thật, bấm Hoàn tác thì giữ lại.
    // Không xoá rồi khôi phục: xoá chiến dịch còn đóng nguồn Nhóm data ở DB, khôi phục không trả lại được.
    if (isNewLayout) {
      if (pendingDeleteIds.includes(campaign.id)) return
      setPendingDeleteIds(ids => [...ids, campaign.id])
      if (selectedCampaignIdRef.current === campaign.id) setSelectedCampaignId(null)
      let undone = false
      const timer = window.setTimeout(() => {
        pendingDeleteTimers.current.delete(campaign.id)
        if (!undone) void runDelete(campaign)
      }, CAMPAIGN_DELETE_UNDO_MS)
      pendingDeleteTimers.current.set(campaign.id, { timer, campaign })
      showToast({
        tone: 'ok', message: `Đã xoá "${campaign.name}".`, actionLabel: 'Hoàn tác', durationMs: CAMPAIGN_DELETE_UNDO_MS,
        onAction: () => {
          undone = true
          window.clearTimeout(timer)
          pendingDeleteTimers.current.delete(campaign.id)
          setPendingDeleteIds(ids => ids.filter(id => id !== campaign.id))
        }
      })
      return
    }
    useUiStore.getState().showConfirm(
      `Xoá chiến dịch "${campaign.name}"?`,
      () => runDelete(campaign),
      { title: 'Xoá chiến dịch', confirmText: 'Xoá', variant: 'danger' }
    )
  }

  const handleClone = async (campaign: CampaignListItem) => {
    const signal = editSession.current.signal
    const config = await requireCampaignConfig(campaign)
    if (!config || signal.aborted) return
    if (isListingPostAction(config.actionId) && isListingSourceConfig(config)) { setListingSourceForm({ campaignId: null, cloneFrom: config.id }); return }
    if (isListingPostAction(config.actionId)) { setListingForm({ campaign: config, clone: true }); return }
    const cloneData: CampaignConfig = {
      ...config,
      id: 0,
      name: config.name + ' (Copy)',
      status: 'tạm dừng'
    }
    setCampaignFormInitialActionId(undefined)
    setCampaignFormInitialDetails(undefined)
    setCloneFromId(campaign.id)
    setEditingCampaign(cloneData)
    setShowForm(true)
  }

  const handleCopyCampaignId = async (campaignId: number) => {
    closeCampaignActionMenu()
    try {
      await navigator.clipboard.writeText(String(campaignId))
      showToast({ tone: 'ok', message: `Đã chép mã chiến dịch ${campaignId}.` })
    } catch {
      showAlert(`Chưa chép được mã chiến dịch ${campaignId}. Vui lòng thử lại.`, 'error')
    }
  }

  const handleOpenLimitUpdate = async (campaign: CampaignListItem) => {
    const config = await campaignEdit.prepare(campaign.id, editSession.current.signal)
    if (!config || editSession.current.signal.aborted) return
    setLimitUpdateCampaign(config)
  }

  const handleOpenContentMediaUpdate = async (campaign: CampaignListItem) => {
    const config = await campaignEdit.prepare(campaign.id, editSession.current.signal)
    if (!config || editSession.current.signal.aborted) return
    setContentMediaUpdateCampaign(config)
  }

  const handleRowClick = (campaign: CampaignListItem) => {
    // Giao diện mới: đang xem Tiến trình / Trợ lý mà bấm lại đúng dòng thì mở chi tiết, không phải bỏ chọn.
    const shown = !isNewLayout || detailDockOpen
    const nextSelectedId = selectedCampaignId === campaign.id && shown ? null : campaign.id
    setAccountInfoAccountId(campaign.accountId ?? null)
    setSelectedCampaignId(nextSelectedId)
    if (nextSelectedId) {
      setDetailTab(openTab)
    }
    // Giao diện mới: bỏ chọn thì khung bên phải về Tiến trình (như Web), không mở lại.
    if (!detailDockOpen && (nextSelectedId || !isNewLayout)) setDetailDockOpen(true)
  }

  // Bấm dừng / chạy tiếp: đổi ngay trên dòng thành "Đang dừng…", có kết quả thì chốt, lỗi thì trả về như cũ (phương án tốc độ A6).
  const [controlPending, setControlPending] = useState<Record<number, 'pausing' | 'resuming'>>({})
  const setPending = (id: number, value: 'pausing' | 'resuming' | null) => setControlPending(previous => {
    const next = { ...previous }
    if (value) next[id] = value
    else delete next[id]
    return next
  })
  const pauseFromRow = async (campaign: CampaignListItem) => {
    if (controlPending[campaign.id]) return
    setPending(campaign.id, 'pausing')
    try {
      if (await handlePause(campaign)) {
        showToast({ tone: 'ok', message: `Đã tạm dừng "${campaign.name}".`, actionLabel: 'Hoàn tác',
          onAction: async () => { await handleResume({ ...campaign, status: 'tạm dừng' }) } })
      }
    } finally {
      setPending(campaign.id, null)
    }
  }
  const resumeFromRow = async (campaign: CampaignListItem) => {
    if (controlPending[campaign.id]) return
    setPending(campaign.id, 'resuming')
    try {
      if (await handleResume(campaign)) {
        showToast({ tone: 'ok', message: `Đã cho "${campaign.name}" chạy tiếp.`, actionLabel: 'Hoàn tác',
          onAction: async () => { await handlePause({ ...campaign, status: 'chờ xử lý' }) } })
      }
    } finally {
      setPending(campaign.id, null)
    }
  }

  const handlePause = async (campaign: CampaignListItem): Promise<boolean> => {
    if (!canPauseCampaign(campaign.status)) {
      showAlert('Chỉ có thể tạm dừng chiến dịch khi trạng thái là "chờ xử lý" hoặc "đang chạy".', 'info')
      return false
    }
    try {
      await updateCampaign(campaign.id, { status: 'tạm dừng' })
      return true
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể tạm dừng chiến dịch.'), 'error')
      return false
    }
  }

  const handleResume = async (campaign: CampaignListItem) => {
    if (!canResumeCampaign(campaign.status)) {
      showAlert('Chỉ có thể tiếp tục chiến dịch khi trạng thái là "tạm dừng".', 'info')
      return false
    }
    // Danh sách người nhận quét bằng tài khoản Zalo khác (DAT04, V679): không cho chạy tiếp (tiến trình chính kiểm lại lúc lưu).
    if (uidAccountGuardApplies(campaign.actionId, campaign.dataTargetSourceMode)) {
      const blockedMessage = await checkUidAccountGuard({ action: 'check-resume', campaignId: campaign.id })
      if (blockedMessage) {
        showUidAccountGuard({ showAlert }, blockedMessage)
        return false
      }
    }
    try {
      await updateCampaign(campaign.id, { status: 'chờ xử lý' })
      return true
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể tiếp tục chiến dịch.'), 'error')
      return false
    }
  }

  const readSelection = async (ids?: number[], allFilters = false): Promise<DesktopCampaignSelection[] | null> => {
    if (campaignSelectionBlocked || selectionLoading || bulkActionLoading) return null
    const request = ++selectionRequest.current
    const filters = allFilters ? { applyDisplaySettings: true } : pageFilters
    setSelectionLoading(true)
    const rows: DesktopCampaignSelection[] = []
    try {
      if (ids) {
        for (let start = 0; start < ids.length; start += 500) {
          const batch = await window.electronAPI.getDesktopCampaignSelection({ filters, ids: ids.slice(start, start + 500) })
          if (request !== selectionRequest.current) return null
          rows.push(...batch)
        }
      } else {
        let afterId = 0
        while (true) {
          const batch = await window.electronAPI.getDesktopCampaignSelection({ filters, afterId })
          if (request !== selectionRequest.current) return null
          if (!batch.length) break
          if (batch[batch.length - 1].id <= afterId) throw new Error('Lựa chọn chiến dịch không hợp lệ.')
          rows.push(...batch)
          afterId = batch[batch.length - 1].id
          if (batch.length < 500) break
        }
      }
      return rows
    } catch (error) {
      if (request === selectionRequest.current) showAlert(formatIpcErrorMessage(error, 'Không thể đọc lựa chọn chiến dịch.'), 'error')
      return null
    } finally {
      if (request === selectionRequest.current) setSelectionLoading(false)
    }
  }
  const cancelSelectionRead = () => { selectionRequest.current++; setSelectionLoading(false); setAllSelection(null) }
  const toggleSelectOne = (id: number) => {
    if (campaignSelectionBlocked || selectionLoading || bulkActionLoading) return
    cancelSelectionRead()
    setSelectedIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  const toggleSelectAll = async () => {
    const rows = await readSelection()
    if (!rows) return
    const all = rows.length > 0 && rows.every(row => selectedIds.has(row.id))
    setSelectedIds(prev => { const next = new Set(prev); rows.forEach(row => all ? next.delete(row.id) : next.add(row.id)); return next })
    setAllSelection(all ? null : { key: pageFilterKey, total: rows.length })
  }
  useEffect(() => () => { selectionRequest.current++ }, [])
  useEffect(() => { if (selectedIds.size === 0) setAllSelection(null) }, [selectedIds])

  // Chọn cách sắp mới thì về chiều hay dùng nhất của cách đó; đổi cách sắp đổi pageFilters nên trang về 1 (effect cấu hình trang).
  const handleCampaignSortChange = (by: DesktopCampaignSortBy) => {
    setOpenFilterDropdown(null)
    if (by === campaignSort.by) return
    setCampaignSort({ by, dir: defaultCampaignSortDir(by) })
  }

  const handleTimePresetChange = (value: CampaignTimePreset) => {
    if (value === 'custom') {
      if (!dateFrom || !dateTo) {
        const range = getCampaignDateRange(value)
        setDateFrom(range.fromDate)
        setDateTo(range.toDate)
      }
      setTimePreset(value)
      return
    }
    const range = getCampaignDateRange(value)
    setTimePreset(value)
    setDateFrom(range.fromDate)
    setDateTo(range.toDate)
  }

  const handleInputDataTimePresetChange = (value: DetailTimePreset) => {
    const range = getDetailDateRange(value)
    setInputDataFilters(prev => ({
      ...prev,
      timePreset: value,
      dateFrom: range.fromDate,
      dateTo: range.toDate
    }))
  }

  const handleActionDetailTimePresetChange = (value: DetailTimePreset) => {
    const range = getDetailDateRange(value)
    setActionDetailFilters(prev => ({
      ...prev,
      timePreset: value,
      dateFrom: range.fromDate,
      dateTo: range.toDate
    }))
  }

  const handleDetailDropdownToggle = (
    dropdown: DetailFilterDropdown,
    anchor: HTMLElement,
    minWidth = DETAIL_POPOVER_MIN_WIDTH,
    expectedHeight = getDetailOptionPopoverHeight(4)
  ) => {
    setOpenDetailDropdown(current => {
      if (current === dropdown) {
        setDetailPopoverPosition(null)
        return null
      }

      setDetailPopoverPosition(getDetailPopoverPosition(anchor, minWidth, expectedHeight))
      return dropdown
    })
  }

  const closeDetailDropdown = () => {
    setOpenDetailDropdown(null)
    setDetailPopoverPosition(null)
  }

  const handleBulkPause = async () => {
    const rows = await readSelection(Array.from(selectedIds))
    if (!rows) return
    const eligible = rows
      .filter(c => canPauseCampaign(c.status))
      .map(c => c.id)
    if (eligible.length === 0) {
      showAlert('Không có chiến dịch nào có thể tạm dừng. Chỉ có thể tạm dừng chiến dịch "chờ xử lý" hoặc "đang chạy".', 'info')
      return
    }
    setBulkActionLoading(true)
    try {
      await bulkUpdateCampaignStatus(eligible, 'tạm dừng')
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể tạm dừng các chiến dịch đã chọn.'), 'error')
    } finally {
      setBulkActionLoading(false)
      setSelectedIds(new Set())
    }
  }

  const handleBulkResume = async () => {
    const rows = await readSelection(Array.from(selectedIds))
    if (!rows) return
    const eligible = rows
      .filter(c => canResumeCampaign(c.status))
      .map(c => c.id)
    if (eligible.length === 0) {
      showAlert('Không có chiến dịch nào có thể tiếp tục. Chỉ có thể tiếp tục chiến dịch "tạm dừng".', 'info')
      return
    }
    setBulkActionLoading(true)
    try {
      await bulkUpdateCampaignStatus(eligible, 'chờ xử lý')
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể tiếp tục các chiến dịch đã chọn.'), 'error')
    } finally {
      setBulkActionLoading(false)
      setSelectedIds(new Set())
    }
  }

  const handleBulkDelete = async () => {
    const rows = await readSelection(Array.from(selectedIds), true)
    if (!rows) return
    const blockedRunningCount = rows.filter(row => !canDeleteCampaign(row.status)).length
    const ids = rows.filter(row => canDeleteCampaign(row.status)).map(row => row.id)
    if (ids.length === 0) {
      showAlert('Không có chiến dịch nào có thể xoá. Chiến dịch đang chạy không được xoá.', 'info')
      return
    }
    const request = selectionRequest.current
    useUiStore.getState().showConfirm(
      `Xoá ${ids.length} chiến dịch đã chọn${blockedRunningCount > 0 ? `, bỏ qua ${blockedRunningCount} chiến dịch đang chạy` : ''}?`,
      async () => {
        if (request !== selectionRequest.current) return
        setBulkActionLoading(true)
        try {
          await bulkDeleteCampaigns(ids)
          if (selectedCampaignId && ids.includes(selectedCampaignId)) {
            setSelectedCampaignId(null)
          }
        } catch (err) {
          showAlert(formatIpcErrorMessage(err, 'Không thể xoá các chiến dịch đã chọn.'), 'error')
          await loadCampaigns()
        } finally {
          setBulkActionLoading(false)
          setSelectedIds(new Set())
        }
      },
      { title: 'Xoá chiến dịch', confirmText: 'Xoá', variant: 'danger' }
    )
  }

  const toggleSelectInputData = (id: number) => {
    setSelectedInputDataIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAllInputData = () => {
    setSelectedInputDataIds(prev => {
      const allFilteredSelected = filteredCampaignInputData.length > 0 && filteredCampaignInputData.every(item => prev.has(item.id))
      const next = new Set(prev)
      filteredCampaignInputData.forEach(item => {
        if (allFilteredSelected) next.delete(item.id)
        else next.add(item.id)
      })
      return next
    })
  }

  // Chọn theo khoảng STT (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 4): STT theo bộ lọc + cách sắp xếp đang xem, chạy liên tục
  // qua các trang. Khoảng ngoài trang đang xem thì đọc thêm các trang đó bằng đúng đường đọc trang (500 dòng mỗi lượt).
  const inputDataRangeScope = JSON.stringify([
    selectedCampaignId, inputDataSort, debouncedInputDataSearch.trim(), inputDataFilters.status, inputDataFilters.timePreset,
    inputDataFilters.dateFrom, inputDataFilters.dateTo, inputDataOriginFilter
  ])
  const inputDataRangeScopeRef = useRef(inputDataRangeScope)
  inputDataRangeScopeRef.current = inputDataRangeScope
  const readInputDataRangeIds = async (range: RangeSelectRange): Promise<number[] | null> => {
    if (!selectedCampaignId) return null
    const campaignId = selectedCampaignId
    const scope = inputDataRangeScope
    const epoch = inputDataSelectionEpochRef.current
    const pageStart = (inputDataPage - 1) * CAMPAIGN_INPUT_DATA_PAGE_SIZE + 1
    const pageEnd = pageStart + campaignInputData.length - 1
    if (!loadingCampaignInputData && campaignInputData.length > 0 && range.start >= pageStart && range.end <= pageEnd) {
      return campaignInputData.slice(range.start - pageStart, range.end - pageStart + 1).map(row => row.id)
    }
    const base = inputDataPageQuery(1)
    const ids: number[] = []
    for (let offset = range.start - 1; offset < range.end; offset += 500) {
      const limit = Math.min(500, range.end - offset)
      const page = await window.electronAPI.listCampaignInputDataPage({ ...base, campaignId, offset, limit })
      if (epoch !== inputDataSelectionEpochRef.current || scope !== inputDataRangeScopeRef.current) return null
      ids.push(...page.items.map(row => row.id))
      // Danh sách ngắn lại trong lúc đọc (chiến dịch đang chạy): không còn dòng phía sau.
      if (page.items.length < limit) break
    }
    return ids
  }

  const handleInputDataRange = async (mode: 'add' | 'remove', range: RangeSelectRange) => {
    if (mode === 'remove' && selectedInputDataIdsRef.current.size === 0) {
      showAlert(rangeUnselectMessage(0), 'success')
      return
    }
    let ids: number[] | null
    try {
      ids = await readInputDataRangeIds(range)
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể đọc data để chọn theo khoảng.'), 'error')
      return
    }
    if (!ids) return
    const span = { start: 1, end: ids.length }
    if (mode === 'add') {
      const result = addRangeToSelection(ids, span, selectedInputDataIdsRef.current, id => id)
      setSelectedInputDataIds(result.next)
      showAlert(rangeSelectionMessage(new Set(ids).size, result.skipped), 'success')
    } else {
      const result = removeRangeFromSelection(ids, span, selectedInputDataIdsRef.current, id => id)
      setSelectedInputDataIds(result.next)
      showAlert(rangeUnselectMessage(result.removed), 'success')
    }
  }

  const handleInputDataBatchStatus = async (status: InputDataBatchStatus) => {
    if (inputDataActionLoading) {
      showAlert('Đang xử lý thao tác trước đó, vui lòng chờ.', 'info')
      return
    }
    if (loadingCampaignInputData) {
      showAlert('Đang tải data, vui lòng chờ.', 'info')
      return
    }
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (selectedInputDataIds.size === 0) {
      showAlert('Vui lòng chọn data', 'info')
      return
    }

    const eligibleCount = selectedInputDataRows.filter(row => status === 'tạm dừng'
      ? row.status === 'chờ xử lý'
      : row.status === 'tạm dừng' || row.status === 'hoàn thành').length
    const hasSelectionOutsideCurrentPage = selectedInputDataIds.size > selectedInputDataRows.length
    if (!hasSelectionOutsideCurrentPage && eligibleCount === 0) {
      showAlert(status === 'tạm dừng'
        ? 'Không có data nào có thể tạm dừng. Chỉ data "chờ xử lý" mới được tạm dừng.'
        : 'Không có data nào có thể tiếp tục/chạy lại. Chỉ data "tạm dừng" hoặc "hoàn thành" mới phù hợp.', 'info')
      return
    }

    setInputDataActionLoading(true)
    try {
      const result = await bulkUpdateCampaignInputDataStatus(
        selectedCampaign.id,
        Array.from(selectedInputDataIds),
        status
      )
      showAlert(
        `Đã cập nhật ${result.updatedCount} data${result.skippedCount > 0 ? `, bỏ qua ${result.skippedCount} data không phù hợp.` : '.'}`,
        'success'
      )
      setSelectedInputDataIds(new Set())
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể cập nhật trạng thái data đã chọn.'), 'error')
    } finally {
      setInputDataActionLoading(false)
    }
  }

  const handleInputDataActionMenuToggle = () => {
    setOpenInputDataActionMenu(prev => !prev)
  }

  const closeCampaignActionMenu = () => {
    setOpenCampaignActionMenuId(null)
    setCampaignActionMenuPosition(null)
    campaignActionMenuAnchorRef.current = null
  }

  const getCampaignDataGroupSourceStatus = (
    campaign: CampaignListItem
  ): CampaignDataGroupSourceStatus | 'loading' | 'error' => (
    dataGroupSourceStatuses[campaign.id]
    || campaign.dataGroupSourceStatus
    || 'error'
  )

  const handleCampaignActionMenuToggle = (campaignId: number, event: ReactMouseEvent<HTMLElement>, fromPointer = false) => {
    if (openCampaignActionMenuId === campaignId && !fromPointer) {
      closeCampaignActionMenu()
      return
    }

    // Bấm chuột phải: menu mở ngay tại con trỏ (mép trái của menu ở con trỏ).
    const anchor = fromPointer
      ? { top: event.clientY, bottom: event.clientY, left: event.clientX, right: event.clientX + CAMPAIGN_ACTION_MENU_WIDTH }
      : getCampaignActionMenuAnchorRect(event.currentTarget.getBoundingClientRect())
    campaignActionMenuAnchorRef.current = anchor
    campaignActionMenuByKeyboardRef.current = !fromPointer && isKeyboardClick(event)
    setCampaignActionMenuPosition(getCampaignActionMenuPosition(anchor))
    setOpenCampaignActionMenuId(campaignId)
  }

  const handleToggleCampaignDataGroupSource = async (
    campaign: CampaignListItem,
    event?: ReactMouseEvent<HTMLButtonElement>
  ) => {
    event?.stopPropagation()
    if (dataGroupSourceTogglePendingRef.current.has(campaign.id)) return

    const displayedStatus = getCampaignDataGroupSourceStatus(campaign)
    if (displayedStatus === 'loading') return
    if (displayedStatus === 'baselining') return

    closeCampaignActionMenu()
    dataGroupSourceTogglePendingRef.current.add(campaign.id)
    setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: 'loading' }))

    try {
      const source = await window.electronAPI.getCampaignDataGroupSource(campaign.id)
      if (!source) {
        setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: 'error' }))
        showAlert('Không tìm thấy liên kết Nhóm data của chiến dịch.', 'error')
        return
      }

      if (source.status === 'baselining') {
        setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: source.status }))
        try {
          await loadCampaigns()
        } catch (refreshError) {
          console.warn('Không thể làm mới danh sách chiến dịch sau khi đọc nguồn Nhóm data:', refreshError)
        }
        return
      }

      if (displayedStatus === 'error') {
        setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: source.status }))
        return
      }

      if (displayedStatus === 'stopped') {
        if (source.status === 'active') {
          setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: source.status }))
          return
        }
        const reactivateBlockReason = getCampaignDataGroupReactivateBlockReason(campaign)
        setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: source.status }))
        if (!reactivateBlockReason) setDataGroupSyncReopenCampaign(campaign)
        return
      } else {
        if (source.status === 'stopped') {
          setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: source.status }))
          return
        }
        const updated = await window.electronAPI.stopCampaignDataGroupSource(
          campaign.id,
          createDataGroupRequestId(),
          'manual_stop'
        )
        setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: updated.status }))
      }
      try {
        await loadCampaigns()
      } catch (refreshError) {
        console.warn('Không thể làm mới danh sách chiến dịch sau khi đổi trạng thái nguồn Nhóm data:', refreshError)
      }
    } catch (err) {
      setDataGroupSourceStatuses(prev => {
        const next = { ...prev }
        delete next[campaign.id]
        return next
      })
      showAlert(formatIpcErrorMessage(err, 'Không thể thay đổi trạng thái nhận data của chiến dịch.'), 'error')
    } finally {
      dataGroupSourceTogglePendingRef.current.delete(campaign.id)
    }
  }

  const confirmDataGroupSyncReopen = async (campaign: CampaignListItem, endDate: string) => {
    if (dataGroupSourceTogglePendingRef.current.has(campaign.id)) return
    dataGroupSourceTogglePendingRef.current.add(campaign.id)
    try {
      const requestId = createDataGroupRequestId()
      // DB chưa có V723 thì bật lại như trước (không có ngày kết thúc đồng bộ).
      const updated = await window.electronAPI.setCampaignDataGroupSync({
        campaignId: campaign.id,
        enabled: true,
        endDate,
        initial: false,
        requestId
      }) ?? await window.electronAPI.reactivateCampaignDataGroupSource(campaign.id, requestId)
      setDataGroupSourceStatuses(prev => ({ ...prev, [campaign.id]: updated.status }))
      setDataGroupSyncReopenCampaign(null)
      try {
        await loadCampaigns()
      } catch (refreshError) {
        console.warn('Không thể làm mới danh sách chiến dịch sau khi đổi trạng thái nguồn Nhóm data:', refreshError)
      }
    } catch (err) {
      throw new Error(formatIpcErrorMessage(err, 'Không thể thay đổi trạng thái nhận data của chiến dịch.'))
    } finally {
      dataGroupSourceTogglePendingRef.current.delete(campaign.id)
    }
  }

  const resolveSelectedInputDataRows = async (): Promise<CampaignInputData[]> => {
    if (!selectedCampaign || selectedInputDataIds.size === 0) return []
    return loadSelectedCampaignInputData({
      campaignId: selectedCampaign.id,
      inputDataIds: Array.from(selectedInputDataIds),
      sort: inputDataSort,
      search: debouncedInputDataSearch.trim() || undefined,
      status: inputDataFilters.status as CampaignInputStatus | '',
      originFilter: inputDataOriginFilter,
      dateFrom: inputDataFilters.timePreset === 'all'
        ? null
        : parseDateInputBoundary(inputDataFilters.dateFrom, 'start')?.toISOString() || null,
      dateTo: inputDataFilters.timePreset === 'all'
        ? null
        : parseDateInputBoundary(inputDataFilters.dateTo, 'end')?.toISOString() || null
    }, query => window.electronAPI.listCampaignInputDataPage(query))
  }

  const handleCreateCampaignFromInputData = async () => {
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (selectedInputDataIds.size === 0) {
      showAlert('Vui lòng chọn data', 'info')
      return
    }

    setInputDataActionLoading(true)
    try {
      const rows = await resolveSelectedInputDataRows()
      if (rows.length !== selectedInputDataIds.size) {
        throw new Error('Một số data đã chọn không còn tồn tại trong bộ lọc hiện tại.')
      }
      setEditingCampaign(null)
      setCloneFromId(undefined)
      setCampaignFormInitialActionId(selectedCampaign.actionId)
      setCampaignFormInitialDetails(rows.map(cloneInputDataForNewCampaign))
      setOpenInputDataActionMenu(false)
      setShowForm(true)
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể tải đầy đủ data đã chọn.'), 'error')
    } finally {
      setInputDataActionLoading(false)
    }
  }

  const handleOpenAddInputDataModal = () => {
    if (selectedInputDataIds.size === 0) {
      showAlert('Vui lòng chọn data', 'info')
      return
    }
    setOpenInputDataActionMenu(false)
    setShowAddInputDataModal(true)
  }

  const handleOpenAddDataToCurrentCampaignModal = async (campaign?: CampaignListItem | null) => {
    if (!campaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (campaign.dataTargetSourceMode === 'data_group') {
      setOpenInputDataActionMenu(false)
      closeCampaignActionMenu()
      showAlert('Chiến dịch này nhận data từ Nhóm data. Hãy thêm data trong Quản lý nhóm data.', 'info')
      return
    }
    if (campaign.status === 'đang chạy') {
      setOpenInputDataActionMenu(false)
      closeCampaignActionMenu()
      showAlert('Chiến dịch đang chạy, vui lòng tạm dừng trước khi thêm data.', 'error')
      return
    }
    if (!isAddDataSupportedForCampaign(campaign)) {
      setOpenInputDataActionMenu(false)
      closeCampaignActionMenu()
      showAlert('Loại chiến dịch này không hỗ trợ thêm data.', 'error')
      return
    }
    setOpenInputDataActionMenu(false)
    closeCampaignActionMenu()
    const config = await requireCampaignConfig(campaign)
    if (!config) return
    if (config.dataTargetSourceMode === 'data_group') {
      showAlert('Chiến dịch này nhận data từ Nhóm data. Hãy thêm data trong Quản lý nhóm data.', 'info')
      void loadCampaigns({ silent: true })
      return
    }
    if (config.status === 'đang chạy') {
      showAlert('Chiến dịch đang chạy, vui lòng tạm dừng trước khi thêm data.', 'error')
      void loadCampaigns({ silent: true })
      return
    }
    if (!isAddDataSupportedForCampaign(config)) {
      showAlert('Loại chiến dịch này không hỗ trợ thêm data.', 'error')
      return
    }
    setAddDataCampaign(config)
  }

  const handleAddDataToCurrentCampaignSubmit = async (request: Parameters<typeof addCampaignInputDataRows>[0]) => {
    return await addCampaignInputDataRows(request)
  }

  const handleAddInputDataToCampaignSubmit = async (data: AddInputDataModalSubmit) => {
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch nguồn.', 'error')
      return
    }
    const request: AddCampaignInputDataToCampaignRequest = {
      sourceCampaignId: selectedCampaign.id,
      sourceInputDataIds: Array.from(selectedInputDataIds),
      targetCampaignIds: data.targetCampaignIds,
      campaignSchedule: data.campaignSchedule,
      campaignStatus: data.campaignStatus
    }

    try {
      const result = await addCampaignInputDataToCampaign(request)
      if (result.totalInsertedCount === 0) {
        const firstError = result.targets.find(target => target.error)?.error
        showAlert(firstError || 'Không có data hợp lệ để thêm vào chiến dịch.', 'error')
        return
      }

      const successTargets = result.targets.filter(target => target.insertedCount > 0)
      const skippedText = result.totalSkippedInvalidCount > 0
        ? ` Bỏ qua ${result.totalSkippedInvalidCount} data không phù hợp.`
        : ''
      showAlert(`Đã thêm ${result.totalInsertedCount} data vào ${successTargets.length} chiến dịch.${skippedText}`, 'success')
      setSelectedInputDataIds(new Set())
      setShowAddInputDataModal(false)
    } catch (err) {
      showAlert(formatIpcErrorMessage(err, 'Không thể thêm data vào chiến dịch.'), 'error')
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      // Campaign / data layer status
      case 'đang chạy': return 'var(--accent-warning)'
      case 'hoàn thành': return 'var(--accent-success)'
      case 'tạm dừng': return 'var(--accent-error)'
      // Result actions status (per-milestone)
      case 'thành công': return 'var(--accent-success)'
      case 'đã gửi': return 'var(--accent-success)'
      case 'đã nhận': return 'var(--accent-success)'
      case 'đã xem': return 'var(--accent-success)'
      case 'đã click': return 'var(--accent-success)'
      case 'đã gửi lời mời': return 'var(--accent-warning)'
      case 'đã là thành viên': return 'var(--accent-warning)'
      case 'thất bại': return 'var(--accent-warning)'   // vàng — nghiệp vụ FB từ chối
      case 'không tồn tại': return 'var(--accent-warning)'
      case 'lỗi': return 'var(--accent-error)'           // đỏ — exception/crash code
      default: return 'var(--text-tertiary)'
    }
  }

  const getDetailStatusLabel = (status: string) => (
    status === 'thành công' ? '✅ Thành công'
      : status === 'đã gửi' ? 'Đã gửi'
        : status === 'đã nhận' ? 'Đã nhận'
          : status === 'đã xem' ? 'Đã xem'
            : status === 'đã click' ? 'Đã click'
              : status === 'đã gửi lời mời' ? 'Đã gửi lời mời'
                : status === 'đã là thành viên' ? 'Đã là thành viên'
                  : status === 'thất bại' ? '⚠️ Thất bại'
                    : status === 'không tồn tại' ? '⚠️ Không tồn tại'
                      : status === 'lỗi' ? '❌ Lỗi'
                        : status
  )

  const getCampaignStatusClass = (status: string) => {
    switch (status) {
      case 'chờ xử lý': return 'status-pending'
      case 'đang chạy': return 'status-running'
      case 'hoàn thành': return 'status-completed'
      case 'tạm dừng': return 'status-paused'
      default: return 'status-unknown'
    }
  }

  const getAccountLoginStatusClass = (status: string) => {
    const normalized = status.normalize('NFC').trim().toLowerCase()
    if (normalized === 'đã đăng nhập') return 'is-success'
    if (!normalized || normalized === '-') return 'is-muted'
    if (normalized.includes('checkpoint')) return 'is-warning'
    if (
      normalized.includes('chưa') ||
      normalized.includes('đăng xuất') ||
      normalized.includes('hết hạn') ||
      normalized.includes('lỗi')
    ) {
      return 'is-danger'
    }
    return 'is-muted'
  }

  const selectedCampaign = selectedCampaignSummary
  const selectedCampaignAccount = selectedCampaignSummary?.accountId
    ? accounts.find(account => account.id === selectedCampaignSummary.accountId) || null
    : null
  const accountInfoAccount = accountInfoAccountId !== null
    ? accounts.find(account => account.id === accountInfoAccountId) || null
    : null
  const selectedCampaignAction = selectedCampaignSummary
    ? campaignActions.find(action => action.id === selectedCampaignSummary.actionId)
    : undefined
  const addDataCampaignAction = addDataCampaign
    ? campaignActions.find(action => action.id === addDataCampaign.actionId)
    : undefined
  const addDataCampaignAccount = addDataCampaign?.accountId
    ? accounts.find(account => account.id === addDataCampaign.accountId) || null
    : null
  const isSelectedFindDataCampaign = !!selectedCampaignSummary && FIND_DATA_ACTION_IDS.has(selectedCampaignSummary.actionId)
  // Quét data website (V618): tab "Data tìm được" riêng, đọc data.webRecords của các dòng lịch sử.
  const isSelectedWebFindDataCampaign = !!selectedCampaignSummary && isWebFindDataAction(selectedCampaignSummary.actionId)
  const selectedWebScanSite = selectedCampaignSummary ? getWebScanSite(selectedCampaignSummary.actionId) : null
  const isSelectedEmailCampaign = selectedCampaignSummary?.actionId === EMAIL_SEND_ACTION_ID
  const isSelectedSmsCampaign = selectedCampaignSummary?.actionId === SMS_SEND_ACTION_ID
  const isSelectedVoiceCallCampaign = selectedCampaignSummary?.actionId === VOICE_CALL_ACTION_ID
  const isSelectedMobileManagedSmsCampaign = isSelectedSmsCampaign || isSelectedVoiceCallCampaign
  const isSelectedZaloMessagePhoneCampaign = selectedCampaignSummary?.actionId === ZALO_MESSAGE_PHONE_ACTION_ID
  const isSelectedEmailClickTrackingCampaign = isSelectedEmailCampaign && selectedCampaignSummary?.relationSettings.emailCheckLinkClicks === true
  const isSelectedTiktokSeedingCampaign = selectedCampaignSummary?.actionId === TIKTOK_COMMENT_SEEDING_ACTION_ID
  const isSelectedTiktokSearchCampaign = selectedCampaignSummary?.actionId === 'tiktok_search'
  // Tab "Log tìm bài" dùng chung cho Comment seeding Facebook, Comment seeding TikTok ("Log tìm video") và Tìm kiếm TikTok
  // ("Log tìm kiếm": cả tài khoản lẫn video).
  const isSelectedCommentSeedingFeedCampaign = selectedCampaignSummary?.actionId === COMMENT_SEEDING_FEED_ACTION_ID
    || isSelectedTiktokSeedingCampaign || isSelectedTiktokSearchCampaign
  const postSearchLogLabel = isSelectedTiktokSearchCampaign ? 'Log tìm kiếm' : isSelectedTiktokSeedingCampaign ? 'Log tìm video' : 'Log tìm bài'
  const postSearchLogLinkLabel = isSelectedTiktokSearchCampaign ? 'Link' : isSelectedTiktokSeedingCampaign ? 'Link video' : 'Link bài'
  const postSearchLogContentLabel = isSelectedTiktokSearchCampaign ? 'Caption / giới thiệu' : isSelectedTiktokSeedingCampaign ? 'Caption' : 'Nội dung bài'
  const relatedAutomationById = useMemo(
    () => new Map(relatedAutomations.map(automation => [automation.id, automation])),
    [relatedAutomations]
  )
  const relatedAutomationSourceCount = selectedCampaignId
    ? relatedAutomations.filter(automation => automation.sourceCampaignId === selectedCampaignId).length
    : 0
  const relatedAutomationTargetCount = selectedCampaignId
    ? relatedAutomations.filter(automation => automation.targetCampaignId === selectedCampaignId).length
    : 0
  const automationExecutionPageCount = Math.max(
    1,
    Math.ceil(relatedAutomationExecutionTotal / AUTOMATION_DETAIL_PAGE_SIZE)
  )
  const automationExecutionRangeStart = relatedAutomationExecutionTotal === 0
    ? 0
    : (automationExecutionPage - 1) * AUTOMATION_DETAIL_PAGE_SIZE + 1
  const automationExecutionRangeEnd = Math.min(
    automationExecutionPage * AUTOMATION_DETAIL_PAGE_SIZE,
    relatedAutomationExecutionTotal
  )
  const filteredCampaignInputData = useMemo(() => {
    return campaignInputData
  }, [campaignInputData])
  const hasInputDataQueryFilters = (
    debouncedInputDataSearch.trim().length > 0
    || inputDataFilters.timePreset !== 'all'
    || inputDataFilters.status !== ''
    || inputDataOriginFilter !== 'all'
  )
  const selectedInputDataRows = useMemo(
    () => campaignInputData.filter(item => selectedInputDataIds.has(item.id)),
    [campaignInputData, selectedInputDataIds]
  )
  const selectedFilteredInputDataCount = useMemo(
    () => filteredCampaignInputData.reduce((count, item) => count + (selectedInputDataIds.has(item.id) ? 1 : 0), 0),
    [filteredCampaignInputData, selectedInputDataIds]
  )
  const inputDataPageCount = Math.max(1, Math.ceil(campaignInputDataTotal / CAMPAIGN_INPUT_DATA_PAGE_SIZE))
  const inputDataRangeStart = campaignInputDataTotal === 0
    ? 0
    : (inputDataPage - 1) * CAMPAIGN_INPUT_DATA_PAGE_SIZE + 1
  const inputDataRangeEnd = Math.min(inputDataPage * CAMPAIGN_INPUT_DATA_PAGE_SIZE, campaignInputDataTotal)
  const filteredCampaignDetails = campaignDetailPageItems
  const actionDetailPageCount = Math.max(1, Math.ceil(campaignDetailPageTotal / CAMPAIGN_DETAIL_PAGE_SIZE))
  const actionDetailRangeStart = campaignDetailPageTotal === 0
    ? 0
    : (actionDetailPage - 1) * CAMPAIGN_DETAIL_PAGE_SIZE + 1
  const actionDetailRangeEnd = Math.min(actionDetailPage * CAMPAIGN_DETAIL_PAGE_SIZE, campaignDetailPageTotal)
  const campaignDetailTargetColumns = useMemo(() => {
    return getCampaignDetailTargetColumns(selectedCampaignSummary)
  }, [selectedCampaignSummary?.actionId])
  const campaignDetailExportTargetColumns = useMemo(
    () => isSelectedMobileManagedSmsCampaign
      ? campaignDetailTargetColumns.filter(column => column.key !== 'phone')
      : campaignDetailTargetColumns,
    [campaignDetailTargetColumns, isSelectedMobileManagedSmsCampaign]
  )
  const actionDetailStatusOptions = useMemo<CampaignFilterOption[]>(() => {
    const optionMap = new Map(CAMPAIGN_DETAIL_STATUS_FILTER_OPTIONS.map(option => [option.value, option]))
    if (selectedCampaignSummary?.actionId === 'facebook_page_to_message') {
      optionMap.set('không tồn tại', { value: 'không tồn tại', label: INBOX_UNVERIFIED_FILTER_LABEL })
    }
    campaignDetailPageItems.forEach(detail => {
      const status = String(detail.status || '').trim()
      if (status && !optionMap.has(status)) {
        optionMap.set(status, { value: status, label: status })
      }
      const secondary = detail.subStatusPresentation
      const secondaryValue = secondary?.statusValue || secondary?.name
      if (secondaryValue && !optionMap.has(secondaryValue)) {
        optionMap.set(secondaryValue, { value: secondaryValue, label: secondary!.name })
      }
    })
    const selectedStatus = String(actionDetailFilters.status || '').trim()
    if (selectedStatus && !optionMap.has(selectedStatus)) {
      optionMap.set(selectedStatus, { value: selectedStatus, label: selectedStatus })
    }
    return Array.from(optionMap.values())
  }, [actionDetailFilters.status, campaignDetailPageItems, selectedCampaignSummary?.actionId])
  const [campaignSourceSnapshot, setCampaignSourceSnapshot] = useState<{
    campaignId: number; scope: string; ids: number[]
  } | null>(null)
  const currentSourceSnapshot = campaignSourceSnapshot?.campaignId === selectedCampaignId
    && campaignSourceSnapshot?.scope === campaignSourceScope ? campaignSourceSnapshot : undefined
  const linkedFindDataSourceCampaignIds = useMemo(() => currentSourceSnapshot?.ids ?? [], [currentSourceSnapshot])
  const campaignSourcesRead = useRef<Promise<number[]> | null>(null)
  useEffect(() => {
    let disposed = false
    if (selectedCampaignId && campaignSourceScope) void (async () => {
      // Serialize refreshes; only the latest selection/revision may start a follow-up.
      await campaignSourcesRead.current?.catch(() => undefined)
      if (disposed) return
      const operation = window.electronAPI.getDesktopCampaignSources(selectedCampaignId)
      campaignSourcesRead.current = operation
      try {
        const ids = await operation
        if (!disposed) setCampaignSourceSnapshot({ campaignId: selectedCampaignId, scope: campaignSourceScope, ids })
      } catch (error) {
        if (!disposed) console.error('Failed to load campaign sources:', error)
      } finally {
        if (campaignSourcesRead.current === operation) campaignSourcesRead.current = null
      }
    })()
    return () => { disposed = true }
  }, [selectedCampaignId, campaignSourceScope, campaignSourcesRevision])
  const linkedFindDataTargetCampaignIds = useMemo(() => {
    if (!selectedCampaign || !FIND_DATA_ACTION_IDS.has(selectedCampaign.actionId)) return []
    return uniqueNumbers(FIND_DATA_TARGET_FIELDS.flatMap(field => toNumberList(selectedCampaignConfig?.extraSettings?.[field])))
  }, [selectedCampaign, selectedCampaignConfig])
  const relationCatalogKey = `${selectedCampaignId}:${campaignSourcesRevision}:${linkedFindDataSourceCampaignIds.join(',')}:${linkedFindDataTargetCampaignIds.join(',')}`
  useEffect(() => {
    if (detailTab === 'info' && (linkedFindDataSourceCampaignIds.length || linkedFindDataTargetCampaignIds.length)) {
      void loadCampaignCatalog().catch(error => console.error('Failed to load campaign references:', error))
    }
  }, [detailTab, relationCatalogKey, loadCampaignCatalog])
  const infoCampaigns = useMemo(() => {
    const byId = new Map(campaignCatalog.map(row => [row.id, row]))
    for (const campaign of campaigns) {
      const catalogRow = byId.get(campaign.id)
      // Page summaries omit relation IDs; retain the on-demand catalog's links
      // while using the current page's names, state and progress.
      byId.set(campaign.id, catalogRow
        ? { ...catalogRow, ...campaign, relationSettings: catalogRow.relationSettings }
        : campaign)
    }
    return Array.from(byId.values())
  }, [campaignCatalog, campaigns])
  const runLogEntries = useMemo(
    () => (selectedCampaignLog?.items || []).map(displayHistoryEntry),
    [selectedCampaignLog?.items]
  )
  const runLogScreenshotEvents = useMemo(
    () => detailTab === 'runLog'
      ? campaignRunEvents.filter(event => event.eventType === BLOCK_SCREENSHOT_EVENT_TYPE)
      : [],
    [campaignRunEvents, detailTab]
  )
  const screenshotEventById = useMemo(() => {
    const map = new Map<number, CampaignRunEvent>()
    for (const event of runLogScreenshotEvents) {
      map.set(event.id, event)
    }
    return map
  }, [runLogScreenshotEvents])

  const webFoundRecords = useMemo(
    () => isSelectedWebFindDataCampaign ? collectWebScanRecords(campaignDetails) : [],
    [isSelectedWebFindDataCampaign, campaignDetails]
  )
  // TikTok: tab "Data tìm được" chỉ khi chiến dịch bật "Lấy data đẩy vào Nhóm data" (phương án mục 2.7, 2.11).
  const selectedTiktokCollect = useMemo(
    () => isSelectedTiktokSeedingCampaign ? normalizeTiktokSeedingSettings(selectedCampaignConfig?.extraSettings?.tiktokSeeding).collect : null,
    [isSelectedTiktokSeedingCampaign, selectedCampaignConfig]
  )
  const isSelectedTiktokCollectCampaign = selectedTiktokCollect?.enabled === true
  // TikTok - Tìm kiếm & tương tác: tab "Data tìm được" luôn có (anh chốt 17/12/2026, như Tìm kiếm data Facebook).
  const tiktokSearchFound = useMemo(
    () => isSelectedTiktokSearchCampaign ? collectTiktokSearchFound(campaignDetails) : [],
    [isSelectedTiktokSearchCampaign, campaignDetails]
  )
  const tiktokFoundOwners = useMemo(
    () => isSelectedTiktokCollectCampaign ? collectTiktokOwners(campaignDetails) : [],
    [isSelectedTiktokCollectCampaign, campaignDetails]
  )
  const webFoundColumns = useMemo(
    () => selectedWebScanSite ? webScanFieldColumns(selectedWebScanSite, webFoundRecords) : [],
    [selectedWebScanSite, webFoundRecords]
  )
  const foundDataItems = useMemo<FoundDataItem[]>(() => {
    return campaignDetails.flatMap(detail => {
      const payload = getFindDataPayload(detail)
      if (payload.total === 0) return []
      const groupUrl = payload.groupUrl || '-'
      const createdAt = detail.createdAt
      const accountId = detail.accountId
      const memberByUid = new Map(payload.groupMembers.map(member => [member.uid, member]))
      const memberUidSet = new Set(payload.groupMembers.map(member => member.uid))
      const uidProfileByUid = new Map(payload.uidProfiles.map(profile => [profile.uid, profile]))
      const phoneProfileByPhone = new Map(payload.phoneProfiles.map(profile => [profile.phone.toLowerCase(), profile]))
      const mergeKeywords = (list: string[] | undefined, fallback?: string): string[] | undefined => {
        const merged = Array.from(new Set([...(list || []), ...(fallback ? [fallback] : [])].map(v => v.trim()).filter(Boolean)))
        return merged.length > 0 ? merged : undefined
      }
      const uidItems: FoundDataItem[] = [
        ...[...payload.groupMembers]
          .sort((a, b) => Number(!a.name) - Number(!b.name))
          .map((member, index) => ({
            key: `${detail.id}-uid-member-${index}`,
            kind: 'uid' as const,
            label: getFoundDataKindLabel('uid'),
            value: member.uid,
            name: member.name,
            profileUrl: member.url || uidProfileByUid.get(member.uid)?.url || '',
            source: 'group_member',
            groupUrl,
            createdAt,
            accountId
          })),
        ...payload.uids
          .filter(value => !memberUidSet.has(value))
          .map((value, index) => {
            const profile = uidProfileByUid.get(value)
            return {
              key: `${detail.id}-uid-${index}`,
              kind: 'uid' as const,
              label: getFoundDataKindLabel('uid'),
              value,
              name: memberByUid.get(value)?.name || profile?.name || '',
              profileUrl: profile?.url || '',
              source: profile?.source || '',
              searchKeywords: mergeKeywords(payload.valueKeywords.uid.get(value.trim().toLowerCase()), profile?.searchKeyword),
              groupUrl,
              createdAt,
              accountId
            }
          })
      ]
      return [
        ...payload.phones.map((value, index) => {
          const profile = phoneProfileByPhone.get(value.toLowerCase())
          return {
            key: `${detail.id}-phone-${index}`,
            kind: 'phone' as const,
            label: getFoundDataKindLabel('phone'),
            value,
            name: profile?.name || '',
            profileUrl: profile?.url || '',
            source: profile?.source || '',
            searchKeywords: mergeKeywords(payload.valueKeywords.phone.get(value.replace(/[\s.\-()+]/g, '').toLowerCase()), profile?.searchKeyword),
            groupUrl,
            createdAt,
            accountId
          }
        }),
        ...payload.linkGroupZalos.map((value, index) => ({
          key: `${detail.id}-zalo-${index}`,
          kind: 'zalo' as const,
          label: getFoundDataKindLabel('zalo'),
          value,
          searchKeywords: mergeKeywords(payload.valueKeywords.zalo.get(value.trim().toLowerCase())),
          groupUrl,
          createdAt,
          accountId
        })),
        ...uidItems,
        ...payload.postLinks.map((value, index) => ({
          key: `${detail.id}-post-link-${index}`,
          kind: 'postLink' as const,
          label: getFoundDataKindLabel('postLink'),
          value,
          searchKeywords: mergeKeywords(payload.valueKeywords.postLink.get(value.trim().replace(/\/+$/g, '').toLowerCase())),
          groupUrl,
          createdAt,
          accountId
        })),
        ...payload.facebookGroups.map((group, index) => ({
          key: `${detail.id}-facebook-group-${index}`,
          kind: 'facebookGroup' as const,
          label: getFoundDataKindLabel('facebookGroup'),
          value: group.url,
          name: group.name,
          facebookGroup: group,
          groupUrl,
          createdAt,
          accountId
        }))
      ]
    })
  }, [campaignDetails])

  const selectedFoundDataItems = useMemo(() => {
    return foundDataItems.filter(item => foundDataExportKinds.has(item.kind))
  }, [foundDataItems, foundDataExportKinds])

  // Chiến dịch tìm group bằng search: kết quả cũ chưa lưu đủ số liệu nhóm thì đọc thêm thẻ nhóm trong log chạy
  // (một lần khi mở tab, dùng lại cho nút Xuất Excel).
  const isSelectedFindDataSearchCampaign = selectedCampaignSummary?.actionId === FIND_DATA_SEARCH_ACTION_ID
  const foundGroupCardKeys = useMemo(() => {
    if (!isSelectedFindDataSearchCampaign) return []
    const keys = new Set<string>()
    for (const item of foundDataItems) {
      if (item.kind !== 'facebookGroup' || !item.facebookGroup || !needsFacebookGroupCard(item.facebookGroup)) continue
      const key = facebookGroupUrlKey(item.value)
      if (key) keys.add(key)
    }
    return Array.from(keys)
  }, [foundDataItems, isSelectedFindDataSearchCampaign])
  const foundDataDetailsReady = !loadingCampaignDetails &&
    (campaignDetails[0]?.campaignId ?? selectedCampaignId) === selectedCampaignId
  const {
    snapshot: foundGroupCards,
    status: foundGroupCardsStatus,
    ensureCards: ensureFoundGroupCards,
    retry: retryFoundGroupCards
  } = useFoundFacebookGroupCards(selectedCampaignId, foundGroupCardKeys, detailTab === 'foundData' && foundDataDetailsReady)
  // Danh sách tài khoản đổi tham chiếu mỗi lần cập nhật trạng thái đăng nhập; chỉ dựng lại khi tên đổi.
  const foundDataAccountNames = useMemo(
    () => JSON.stringify(accounts.map(account => [account.id, account.name])),
    [accounts]
  )
  const foundDataAccountNameById = useMemo(
    () => new Map<number, string>(JSON.parse(foundDataAccountNames) as Array<[number, string]>),
    [foundDataAccountNames]
  )
  const foundDataSourcesByKey = foundDataSources && foundDataSources.campaignId === selectedCampaignId ? foundDataSources.byKey : null
  const foundDataShowsSourceColumn = (foundDataSourcesByKey?.size ?? 0) > 0
  // Chỉ đọc lại khi tập data đổi (danh sách kết quả tải lại theo nhịp lúc chiến dịch chạy nhưng thường không đổi data).
  const foundDataSourceLookup = useMemo(() => {
    const values = detailTab === 'foundData' && isSelectedFindDataCampaign
      ? uniqueFoundDataSourceValues(foundDataItems).slice(0, FIND_DATA_SOURCES_LOOKUP_MAX * 2)
      : []
    return { values, signature: values.map(item => findDataValueLookupKey(item.kind, item.value)).join('\n') }
  }, [detailTab, isSelectedFindDataCampaign, foundDataItems])
  const foundDataSourceLookupRef = useRef(foundDataSourceLookup)
  foundDataSourceLookupRef.current = foundDataSourceLookup
  useEffect(() => {
    const campaignId = selectedCampaignId
    const call = window.electronAPI?.findDataSourcesCall
    if (!call || !campaignId || detailTab !== 'foundData' || !foundDataDetailsReady || !isSelectedFindDataCampaign) return
    const values = foundDataSourceLookupRef.current.values
    if (values.length === 0) {
      setFoundDataSources({ campaignId, byKey: new Map() })
      return
    }
    let cancelled = false
    void loadFoundDataValueSources(campaignId, values, false).then(byKey => {
      if (!cancelled) setFoundDataSources({ campaignId, byKey: byKey || new Map() })
    })
    return () => { cancelled = true }
  }, [selectedCampaignId, detailTab, foundDataDetailsReady, isSelectedFindDataCampaign, foundDataSourceLookup.signature])
  const foundSourcePanelLoader = useCallback(async () => {
    const call = window.electronAPI?.findDataSourcesCall
    if (!call || !foundSourcePanelItem) return { ok: true as const, data: null }
    return call<FindDataSourcesDetailData>({
      action: 'campaign_detail', campaignId: foundSourcePanelItem.campaignId, kind: foundSourcePanelItem.kind, value: foundSourcePanelItem.value
    })
  }, [foundSourcePanelItem])

  const foundDataRows = useMemo<FoundDataRow[]>(() => foundDataItems.map(item => {
    if (item.kind !== 'facebookGroup' || !item.facebookGroup) return { item, name: item.name || '' }
    const group = applyFacebookGroupCard(item.facebookGroup, foundGroupCards?.byKey.get(facebookGroupUrlKey(item.value)))
    return { item, name: item.name || group.name || '', group: describeFacebookGroup(group) }
  }), [foundDataItems, foundGroupCards])
  const {
    showGroupColumns: foundDataShowsGroupColumns,
    showAdminColumn: foundDataShowsAdminColumn,
    showProfileColumns: foundDataShowsProfileColumns,
    showSearchKeywordColumn: foundDataShowsSearchKeywordColumn
  } = useMemo(() => ({
    showGroupColumns: foundDataItems.some(item => item.kind === 'facebookGroup'),
    // Chỉ có cột khi có group đã quét quản trị viên (chiến dịch bật "Lấy thông tin quản trị viên của group").
    showAdminColumn: foundDataItems.some(item => item.kind === 'facebookGroup' && Boolean(item.facebookGroup?.adminScan)),
    showProfileColumns: foundDataItems.some(item =>
      (item.kind === 'phone' || item.kind === 'uid') && Boolean(item.profileUrl || item.source)),
    showSearchKeywordColumn: foundDataItems.some(item => (item.searchKeywords?.length ?? 0) > 0)
  }), [foundDataItems])
  // Các dòng bảng ghi nhớ theo dữ liệu: khung chi tiết vẽ lại nhiều lần khi chiến dịch chạy, bảng có thể hàng nghìn dòng.
  const foundDataTableRows = useMemo(() => detailTab !== 'foundData' ? [] : foundDataRows.map(({ item, name, group }) => {
    const createdAtLabel = formatDisplayDateTime(item.createdAt)
    const accountName = (item.accountId && foundDataAccountNameById.get(item.accountId)) || '-'
    const isPerson = item.kind === 'phone' || item.kind === 'uid'
    const sourceLabel = item.source ? FOUND_DATA_SOURCE_LABELS[item.source] : undefined
    return (
      <tr key={item.key}>
        <td title={item.label}>
          <span className={`find-data-kind find-data-kind-${item.kind}`}>
            {item.label}
          </span>
        </td>
        <td className="find-data-value-cell" title={item.value}>{item.value}</td>
        <td className="find-data-name-cell" title={name || '-'}>{name || '-'}</td>
        {foundDataShowsGroupColumns && (group ? (
          <>
            <td className="find-data-number-cell">{foundDataCount(group.memberCount)}</td>
            <td className="find-data-number-cell" title={group.postsText ? `Facebook hiển thị ${group.postsText} bài viết/ngày` : undefined}>
              {group.postsText || foundDataCount(group.postsPerDay)}
            </td>
            <td className="find-data-nowrap-cell">{foundDataText(group.privacy)}</td>
            <td className={`find-data-nowrap-cell${group.joinState === 'Đã tham gia' ? ' find-data-joined' : ''}`}>
              {foundDataText(group.joinState)}
            </td>
            <td className="find-data-number-cell">{foundDataCount(group.unreadPosts)}</td>
            <td className="find-data-nowrap-cell">{foundDataText(group.memberSince)}</td>
            <td className="find-data-number-cell">{foundDataCount(group.friendMemberCount)}</td>
          </>
        ) : <td colSpan={7} />)}
        {foundDataShowsAdminColumn && <td className="find-data-admin-cell">{group ? foundDataGroupAdmins(group) : null}</td>}
        {foundDataShowsProfileColumns && (isPerson ? (
          <>
            <td className="find-data-value-cell" title={item.profileUrl || '-'}>
              {item.profileUrl ? (
                <a className="find-data-log-link" href={item.profileUrl} target="_blank" rel="noreferrer">
                  {item.profileUrl}
                </a>
              ) : FOUND_DATA_EMPTY}
            </td>
            <td className="find-data-nowrap-cell">{foundDataText(sourceLabel)}</td>
          </>
        ) : <td colSpan={2} />)}
        <td className="find-data-nowrap-cell" title={accountName}>{accountName}</td>
        <td className="find-data-group-cell" title={item.groupUrl}>{item.groupUrl}</td>
        {foundDataShowsSearchKeywordColumn && (
          <td className="find-data-nowrap-cell" title={(item.searchKeywords || []).join(', ') || '-'}>
            {foundDataText((item.searchKeywords || []).join(', '))}
          </td>
        )}
        {foundDataShowsSourceColumn && (
          <td className="find-data-nowrap-cell">
            <FindDataSourceCell
              summary={foundDataSourcesByKey?.get(findDataValueLookupKey(FOUND_DATA_SOURCE_VALUE_KIND[item.kind], item.value))}
              onOpen={() => selectedCampaignId && setFoundSourcePanelItem({
                campaignId: selectedCampaignId, kind: FOUND_DATA_SOURCE_VALUE_KIND[item.kind], value: item.value.trim(), label: name || item.value
              })}
            />
          </td>
        )}
        <td title={createdAtLabel} style={{ whiteSpace: 'nowrap' }}>
          {createdAtLabel}
        </td>
      </tr>
    )
  }), [detailTab, foundDataRows, foundDataShowsGroupColumns, foundDataShowsAdminColumn, foundDataShowsProfileColumns, foundDataShowsSearchKeywordColumn, foundDataAccountNameById, foundDataShowsSourceColumn, foundDataSourcesByKey, selectedCampaignId])

  // Cách xem "Danh sách quản trị viên": chỉ chiến dịch tìm bằng search có lấy quản trị viên (cài đặt bật, hoặc kết quả đã có quản trị viên).
  const foundDataAdminViewAvailable = isSelectedFindDataSearchCampaign && (
    foundDataShowsAdminColumn || selectedCampaignConfig?.extraSettings?.isFindFacebookGroupAdmins === true
  )
  const foundDataShowsViewPicker = isSelectedFindDataSearchCampaign && (
    foundDataAdminViewAvailable || foundDataShowsGroupColumns || selectedCampaignConfig?.extraSettings?.isFindFacebookGroup === true
  )
  const foundDataAdminView = foundDataAdminViewAvailable && foundDataView === 'admins'
  const toFoundDataExportItem = useCallback((item: FoundDataItem, facebookGroup = item.facebookGroup): FoundDataExportItem => {
    const accountName = item.accountId ? foundDataAccountNameById.get(item.accountId) : undefined
    return {
      kind: item.kind,
      value: item.value,
      name: item.name,
      facebookGroup,
      keywords: item.kind === 'facebookGroup' && item.groupUrl && item.groupUrl !== '-'
        ? [item.groupUrl]
        : (item.searchKeywords || []),
      accountNames: accountName ? [accountName] : [],
      foundAt: item.createdAt
    }
  }, [foundDataAccountNameById])
  const foundGroupAdmins = useMemo(() => {
    if (detailTab !== 'foundData' || !foundDataAdminView) return null
    return buildFoundGroupAdminList(foundDataItems
      .filter(item => item.kind === 'facebookGroup' && item.facebookGroup)
      .map(item => toFoundDataExportItem(item,
        applyFacebookGroupCard(item.facebookGroup!, foundGroupCards?.byKey.get(facebookGroupUrlKey(item.value))))))
  }, [detailTab, foundDataAdminView, foundDataItems, foundGroupCards, toFoundDataExportItem])
  const foundGroupAdminTableRows = useMemo(() => !foundGroupAdmins ? [] : foundGroupAdmins.rows.slice(0, FOUND_GROUP_ADMIN_TABLE_LIMIT).map(row => {
    const { admin, group } = row
    const foundAtLabel = formatDisplayDateTime(row.foundAt)
    return (
      <tr key={row.key}>
        <td className="find-data-name-cell" title={admin.url}>
          <a className="find-data-log-link" href={admin.url} target="_blank" rel="noreferrer">{admin.name || admin.url}</a>
        </td>
        <td className="find-data-nowrap-cell">{foundDataText(admin.uid)}</td>
        <td className="find-data-contact-cell">{admin.phones.length > 0 ? admin.phones.map(phone => <div key={phone}>{phone}</div>) : FOUND_DATA_EMPTY}</td>
        <td className="find-data-contact-cell">{admin.emails.length > 0 ? admin.emails.map(email => <div key={email}>{email}</div>) : FOUND_DATA_EMPTY}</td>
        <td className="find-data-nowrap-cell" title="Đã mở được trang cá nhân để đọc thông tin liên hệ chưa">
          {admin.profileRead === true ? 'Đã đọc' : admin.profileRead === false ? <span className="find-data-unread">Chưa đọc được</span> : FOUND_DATA_EMPTY}
        </td>
        <td className="find-data-admin-group-cell" title={row.groupUrl}>
          <div>{row.groupName || '-'}</div>
          <a className="find-data-log-link" href={row.groupUrl} target="_blank" rel="noreferrer">{row.groupUrl}</a>
        </td>
        <td className="find-data-number-cell">{foundDataCount(group.memberCount)}</td>
        <td className="find-data-number-cell">{group.postsText || foundDataCount(group.postsPerDay)}</td>
        <td className="find-data-nowrap-cell">{foundDataText(group.privacy)}</td>
        <td className={`find-data-nowrap-cell${group.joinState === 'Đã tham gia' ? ' find-data-joined' : ''}`}>{foundDataText(group.joinState)}</td>
        <td className="find-data-group-cell" title={row.keywords}>{foundDataText(row.keywords)}</td>
        <td className="find-data-nowrap-cell" title={row.accountNames}>{foundDataText(row.accountNames)}</td>
        <td title={foundAtLabel} style={{ whiteSpace: 'nowrap' }}>{foundAtLabel}</td>
      </tr>
    )
  }), [foundGroupAdmins])
  const foundGroupAdminNote = useMemo(() => {
    if (!foundGroupAdmins) return ''
    const parts = [
      foundGroupAdmins.groupsNotListed > 0
        ? `${foundGroupAdmins.groupsNotListed} group Facebook không hiện quản trị viên (group riêng tư mà tài khoản chưa tham gia)` : '',
      foundGroupAdmins.groupsFailed > 0 ? `${foundGroupAdmins.groupsFailed} group chưa đọc được trang quản trị viên` : ''
    ].filter(Boolean)
    const missing = parts.length > 0 ? `Không có trong danh sách: ${parts.join('; ')}.` : ''
    const truncated = foundGroupAdmins.rows.length > FOUND_GROUP_ADMIN_TABLE_LIMIT
      ? `Bảng hiện ${FOUND_GROUP_ADMIN_TABLE_LIMIT.toLocaleString('vi-VN')} dòng đầu trong ${foundGroupAdmins.rows.length.toLocaleString('vi-VN')} dòng; file Excel có đủ.`
      : ''
    return [missing, truncated].filter(Boolean).join(' ')
  }, [foundGroupAdmins])

  const findDataLogRows = useMemo(() => (
    campaignRunEvents.map(buildFindDataLogRow)
  ), [campaignRunEvents])
  const postSearchLogRows = useMemo(() => (
    campaignRunEvents
      .filter(event => POST_SEARCH_LOG_EVENT_TYPES.includes(event.eventType))
      .map(buildFindDataLogRow)
  ), [campaignRunEvents])
  const selectedCampaignEmailLinkTrackings = useMemo(() => {
    if (!selectedCampaignId || emailCampaignLinkTrackingCampaignId !== selectedCampaignId) return []
    return emailCampaignLinkTrackings
  }, [emailCampaignLinkTrackingCampaignId, emailCampaignLinkTrackings, selectedCampaignId])
  const totalEmailLinkClicks = useMemo(
    () => selectedCampaignEmailLinkTrackings.reduce((total, item) => total + item.clickCount, 0),
    [selectedCampaignEmailLinkTrackings]
  )
  const emailLinkTabLoading = loadingEmailCampaignLinkTrackings || (
    detailTab === 'emailLinks' &&
    selectedCampaignId !== null &&
    emailCampaignLinkTrackingCampaignId !== selectedCampaignId
  )

  useEffect(() => {
    if (detailTab === 'foundData' && !isSelectedFindDataCampaign && !isSelectedWebFindDataCampaign && !isSelectedTiktokCollectCampaign && !isSelectedTiktokSearchCampaign) {
      setDetailTab('actions')
      return
    }
    if (detailTab === 'findDataLog' && !isSelectedFindDataCampaign) {
      setDetailTab('actions')
      return
    }
    if (detailTab === 'emailLinks' && !isSelectedEmailClickTrackingCampaign) {
      setDetailTab('actions')
      return
    }
    if (detailTab === 'postSearchLog' && !isSelectedCommentSeedingFeedCampaign) {
      setDetailTab('actions')
      return
    }
    if (detailTab === 'findDataCampaigns' && linkedFindDataSourceCampaignIds.length === 0) {
      setDetailTab(homeTab)
      return
    }
    if (detailTab === 'sourceCampaigns' && linkedFindDataTargetCampaignIds.length === 0) {
      setDetailTab(homeTab)
    }
  }, [detailTab, isSelectedFindDataCampaign, isSelectedWebFindDataCampaign, isSelectedEmailClickTrackingCampaign, isSelectedCommentSeedingFeedCampaign, linkedFindDataSourceCampaignIds.length, linkedFindDataTargetCampaignIds.length])

  useEffect(() => {
    if (!selectedCampaignId) return
    if (detailTab === 'findDataCampaigns') {
      loadCampaignRelationSummaries(linkedFindDataSourceCampaignIds)
    } else if (detailTab === 'sourceCampaigns') {
      loadCampaignRelationSummaries(linkedFindDataTargetCampaignIds)
    }
  }, [
    selectedCampaignId,
    detailTab,
    linkedFindDataSourceCampaignIds,
    linkedFindDataTargetCampaignIds,
    loadCampaignRelationSummaries
  ])

  const toggleFoundDataExportKind = (kind: FoundDataKind) => {
    setFoundDataExportKinds(prev => {
      const next = new Set(prev)
      if (next.has(kind)) next.delete(kind)
      else next.add(kind)
      return next
    })
  }

  const handleFindDataLogTableScroll = () => {
    const tableWrap = findDataLogTableWrapRef.current
    const xScroll = findDataLogXScrollRef.current
    if (!tableWrap || !xScroll || xScroll.scrollLeft === tableWrap.scrollLeft) return
    xScroll.scrollLeft = tableWrap.scrollLeft
  }

  const handleFindDataLogXScroll = () => {
    const tableWrap = findDataLogTableWrapRef.current
    const xScroll = findDataLogXScrollRef.current
    if (!tableWrap || !xScroll || tableWrap.scrollLeft === xScroll.scrollLeft) return
    tableWrap.scrollLeft = xScroll.scrollLeft
  }

  const getDetailDockMaxHeight = () => {
    const workAreaHeight = workAreaRef.current?.getBoundingClientRect().height || window.innerHeight
    return Math.max(DETAIL_DOCK_MIN_HEIGHT, workAreaHeight - DETAIL_DOCK_MAX_HEIGHT_RESERVE)
  }

  const handleDetailDockResizeStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.preventDefault()

    const startY = event.clientY
    const startHeight = detailDockRef.current?.getBoundingClientRect().height || detailDockHeight || DETAIL_DOCK_MIN_HEIGHT
    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect

    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault()
      const deltaY = moveEvent.clientY - startY
      setDetailDockHeight(clamp(
        startHeight - deltaY,
        DETAIL_DOCK_MIN_HEIGHT,
        getDetailDockMaxHeight()
      ))
    }

    const stopResize = () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', stopResize)
      window.removeEventListener('pointercancel', stopResize)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', stopResize, { once: true })
    window.addEventListener('pointercancel', stopResize, { once: true })
  }

  const renderCampaignDetailLog = (detail: CampaignDetail) => {
    if (isSelectedVoiceCallCampaign) {
      const voice = getVoiceCallCampaignDetailInfo(detail)
      return (
        <div className="sms-detail-history-cell">
          <div className="campaign-detail-log-text">{detail.log || '-'}</div>
          <div className="sms-detail-meta">
            <span>{voice.answerVerified ? 'Đã xác minh bắt máy' : 'Không xác minh bắt máy'}</span>
            {voice.detectionMode !== '-' && <span>Nhận biết: {voice.detectionMode}</span>}
            {voice.profileCode !== '-' && <span>Profile: {voice.profileCode}</span>}
            {voice.audioDurationMs && <span>Phát: {voice.audioDurationMs} ms</span>}
            {voice.hangupOutcome !== '-' && <span>Ngắt: {voice.hangupOutcome}</span>}
            {voice.errorMessage && <span>Lỗi: {voice.errorMessage}</span>}
          </div>
        </div>
      )
    }
    if (isSelectedSmsCampaign) {
      const sms = getSmsCampaignDetailInfo(detail)
      return (
        <div className="sms-detail-history-cell">
          <div className="campaign-detail-log-text">{detail.log || '-'}</div>
          {(sms.sentAt || sms.deliveredAt || sms.errorMessage || sms.providerMessageId) && (
            <div className="sms-detail-meta">
              {sms.sentAt && <span>Gửi: {formatDisplayDateTime(sms.sentAt)}</span>}
              {sms.deliveredAt && <span>Nhận: {formatDisplayDateTime(sms.deliveredAt)}</span>}
              {sms.errorMessage && <span>Lỗi: {sms.errorMessage}</span>}
              {sms.providerMessageId && <span>Provider: {sms.providerMessageId}</span>}
            </div>
          )}
        </div>
      )
    }

    const payload = getFindDataPayload(detail)
    const postUrl = typeof detail.postUrl === 'string' ? detail.postUrl.trim() : ''
    const isFindDataDetail = isSelectedFindDataCampaign && detail.actionName === 'Tìm data'
    const log = pageInboxFailure(detail)?.log || detail.log || '-'
    if (!isFindDataDetail && payload.total === 0 && !postUrl) {
      return <span className="campaign-detail-log-text">{log}</span>
    }

    return (
      <div className="find-data-history-cell">
        <div className="campaign-detail-log-text">{log}</div>
        {postUrl && (
          <a
            className="campaign-detail-post-link"
            href={postUrl}
            target="_blank"
            rel="noreferrer"
            title={postUrl}
          >
            {postUrl}
          </a>
        )}
        {(isFindDataDetail || payload.total > 0) && (
          <div className="find-data-result-chips">
            <span className="find-data-chip find-data-chip-phone">SĐT: {payload.phones.length}</span>
            <span className="find-data-chip find-data-chip-zalo">Link group Zalo: {payload.linkGroupZalos.length}</span>
            <span className="find-data-chip find-data-chip-uid">UID: {payload.uids.length + payload.groupMembers.length}</span>
            <span className="find-data-chip find-data-chip-postLink">Link Post: {payload.postLinks.length}</span>
            <span className="find-data-chip find-data-chip-facebookGroup">Link group Facebook: {payload.facebookGroups.length}</span>
          </div>
        )}
      </div>
    )
  }

  const getRelationBreakdownTitle = (
    breakdown: CampaignRelationSummary['successBreakdown'],
    includeStatus: boolean
  ) => {
    if (breakdown.length === 0) return '0'
    return breakdown
      .map(item => `${item.actionName}${includeStatus ? ` (${item.status})` : ''}: ${item.count}`)
      .join('\n')
  }

  const renderRelationBreakdownCell = (
    total: number,
    breakdown: CampaignRelationSummary['successBreakdown'],
    includeStatus: boolean,
    tone: 'success' | 'skipped' | 'failure'
  ) => {
    if (total === 0) return <span className="campaign-relation-count muted">0</span>

    return (
      <div
        className="campaign-relation-breakdown"
        title={getRelationBreakdownTitle(breakdown, includeStatus)}
      >
        <strong className={`campaign-relation-count ${tone}`}>{total}</strong>
        <div className="campaign-relation-breakdown-list">
          {breakdown.map(item => (
            <span
              key={`${item.actionName}-${item.status}`}
              className={`campaign-relation-breakdown-chip ${item.status === 'lỗi' ? 'error' : tone}`}
            >
              {item.actionName}{includeStatus ? ` (${item.status})` : ''}: {item.count}
            </span>
          ))}
        </div>
      </div>
    )
  }

  const renderCampaignRelationSummaries = (emptyMessage: string) => {
    if (loadingCampaignRelationSummaries) {
      return <div className="text-center text-secondary" style={{ padding: 16 }}>Đang tải...</div>
    }
    if (campaignRelationSummaries.length === 0) {
      return <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>{emptyMessage}</div>
    }

    return (
      <table className="campaign-grid campaign-relation-grid" style={{ fontSize: 12 }}>
        <thead>
          <tr>
            <th>Loại chiến dịch</th>
            <th>Tên chiến dịch</th>
            <th>Tài khoản</th>
            <th>Chờ gửi</th>
            <th>Thành công</th>
            <th>Bỏ qua</th>
            <th>Thất bại</th>
          </tr>
        </thead>
        <tbody>
          {campaignRelationSummaries.map(summary => {
            const actionLabel = summary.actionName || summary.actionId || '-'
            const accountLabel = summary.accountName || (summary.accountId ? `#${summary.accountId}` : '-')
            return (
              <tr key={summary.campaignId}>
                <td title={actionLabel}>{actionLabel}</td>
                <td title={summary.campaignName || '-'}>
                  <strong>{summary.campaignName || `#${summary.campaignId}`}</strong>
                </td>
                <td title={accountLabel}>{accountLabel}</td>
                <td title={`${summary.pendingInputCount} data đang chờ xử lý`}>
                  <span className="campaign-relation-count pending">{summary.pendingInputCount}</span>
                </td>
                <td>
                  {renderRelationBreakdownCell(summary.successCount, summary.successBreakdown, false, 'success')}
                </td>
                <td>
                  {renderRelationBreakdownCell(summary.skippedCount, summary.skippedBreakdown, true, 'skipped')}
                </td>
                <td>
                  {renderRelationBreakdownCell(summary.failureCount, summary.failureBreakdown, true, 'failure')}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }

  const getCampaignDetailLogTitle = (detail: CampaignDetail) => {
    if (isSelectedVoiceCallCampaign) return getVoiceCallCampaignDetailTitle(detail)
    if (isSelectedSmsCampaign) return getSmsCampaignDetailTitle(detail)
    const postUrl = typeof detail.postUrl === 'string' ? detail.postUrl.trim() : ''
    return [pageInboxFailure(detail)?.log || detail.log || '', postUrl].filter(Boolean).join('\n') || '-'
  }

  const getCampaignDetailPageQuery = (offset: number, limit: number) => {
    const dateStart = actionDetailFilters.timePreset === 'all'
      ? null
      : parseDateInputBoundary(actionDetailFilters.dateFrom, 'start')
    const dateEnd = actionDetailFilters.timePreset === 'all'
      ? null
      : parseDateInputBoundary(actionDetailFilters.dateTo, 'end')
    return {
      sort: actionDetailSort,
      search: debouncedActionDetailSearch.trim() || undefined,
      status: actionDetailFilters.status,
        engagementFilter: actionDetailFilters.engagementFilter,
      dateFrom: dateStart?.toISOString() || null,
      dateTo: dateEnd?.toISOString() || null,
      offset,
      limit,
      ...(resultActionCode === undefined ? {} : { actionCode: resultActionCode })
    }
  }

  /** Bộ lọc của chế độ gộp: cùng các bộ lọc của tab (thời gian, trạng thái, tương tác, tìm) + thứ tự theo data. */
  const mergedResultQuery = useMemo<CampaignResultRecipientIpcQuery>(() => {
    const dateStart = actionDetailFilters.timePreset === 'all' ? null : parseDateInputBoundary(actionDetailFilters.dateFrom, 'start')
    const dateEnd = actionDetailFilters.timePreset === 'all' ? null : parseDateInputBoundary(actionDetailFilters.dateTo, 'end')
    return {
      sort: mergedResultSort,
      search: debouncedActionDetailSearch.trim() || undefined,
      status: actionDetailFilters.status || undefined,
      engagementFilter: actionDetailFilters.engagementFilter && actionDetailFilters.engagementFilter !== 'all' ? actionDetailFilters.engagementFilter : undefined,
      dateFrom: dateStart?.toISOString() || undefined,
      dateTo: dateEnd?.toISOString() || undefined
    }
  }, [mergedResultSort, debouncedActionDetailSearch, actionDetailFilters.status, actionDetailFilters.engagementFilter, actionDetailFilters.timePreset, actionDetailFilters.dateFrom, actionDetailFilters.dateTo])
  const resultActionOption = resultActionCode !== undefined
    ? resultActions.state.data?.actions.find(option => option.code === resultActionCode)
    : undefined
  const resultActionName = resultActionOption?.name || resultActionRequestedName
    || (resultActionCode === CAMPAIGN_RESULT_NO_ACTION ? CAMPAIGN_RESULT_NO_ACTION_LABEL : undefined)
  const resultActionLabel = resultActionView.kind === 'all' ? 'Tất cả' : resultMerged ? 'Gộp hành động' : resultActionName || 'Đang tải…'
  const resultUsesInputData = selectedCampaignAccount?.flatformType !== 'facebook'
    || !['facebook_timeline_post', 'facebook_newsfeed_interaction'].includes(selectedCampaign?.actionId || '')
  const resultHasFilters = !!(actionDetailFilters.status || actionDetailFilters.timePreset !== 'all'
    || (actionDetailFilters.engagementFilter && actionDetailFilters.engagementFilter !== 'all') || debouncedActionDetailSearch.trim())

  const changeResultActionView = (next: CampaignResultActionView) => {
    closeDetailDropdown()
    setResultActionView(next)
    setResultActionRequestedName(undefined)
    setMergedExportError('')
    setActionDetailPage(1)
  }

  const handleExportMergedResults = async () => {
    if (!selectedCampaign) return
    if (exportingCampaignDetails) {
      // Bấm lần nữa khi đang xuất = hủy; không ghi file dở.
      mergedExportCancelled.current = true
      return
    }
    mergedExportCancelled.current = false
    setMergedExportError('')
    setExportingCampaignDetails(true)
    try {
      const count = await exportCampaignResultsMerged({
        campaignId: selectedCampaign.id,
        actionId: selectedCampaign.actionId,
        platform: selectedCampaignAccount?.flatformType || '',
        query: mergedResultQuery,
        options: resultActions.state.data?.actions ?? [],
        isCancelled: () => mergedExportCancelled.current,
        onProgress: (done, total) => setMergedExportProgress({ done, total }),
        formatTime: value => value ? formatDisplayDateTime(value) : ''
      })
      showAlert(`Đã xuất ${count.toLocaleString('vi-VN')} data ra Excel.`, 'success')
    } catch (err) {
      if (!(err instanceof CampaignResultExportCancelled)) {
        console.error('Failed to export merged campaign results:', err)
        setMergedExportError(err instanceof Error && err.message ? err.message : 'Không thể xuất file Excel.')
      }
    } finally {
      setExportingCampaignDetails(false)
      setMergedExportProgress(null)
    }
  }

  const handleExportCampaignDetails = async () => {
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (!window.electronAPI) return
    if (resultMerged) {
      await handleExportMergedResults()
      return
    }

    setExportingCampaignDetails(true)
    try {
      const details: CampaignDetail[] = []
      let offset = 0
      let total = Number.POSITIVE_INFINITY
      const exportPageSize = 500
      while (offset < total) {
        const page = await window.electronAPI.listCampaignDetailsPage({
          campaignId: selectedCampaign.id,
          ...getCampaignDetailPageQuery(offset, exportPageSize),
          includeFacebookGroupMetadata: canExportFacebookGroupMetadata(selectedCampaign.actionId)
        })
        total = page.total
        details.push(...page.items)
        if (page.items.length === 0 || details.length >= total) break
        offset += page.items.length
      }
      if (details.length === 0) {
        showAlert(
          campaignDetailPageTotal === 0 && !actionDetailFilters.status && !debouncedActionDetailSearch.trim()
            ? 'Chưa có lịch sử hành động để xuất.'
            : 'Không có lịch sử hành động phù hợp bộ lọc để xuất.',
          'info'
        )
        return
      }

      const rows = details.map((detail, index) => {
        const targetInfo = getCampaignDetailTargetInfo(detail)
        if (isSelectedVoiceCallCampaign) {
          const voice = getVoiceCallCampaignDetailInfo(detail)
          return {
            STT: index + 1,
            'Thời gian': detail.createdAt ? new Date(detail.createdAt).toLocaleString('vi-VN') : '',
            'SĐT': voice.phone || exportTargetValue(targetInfo.phone),
            ...buildTargetExportFields(targetInfo, campaignDetailExportTargetColumns),
            'SIM': voice.simSlot === '-' ? '' : voice.simSlot,
            'Hành động': detail.actionName || '',
            'Trạng thái': detail.statusPresentation?.name || detail.status,
            'Trạng thái phụ': detail.subStatusPresentation?.name || '',
            'Nội dung cuộc gọi': voice.content,
            'Xác minh bắt máy': voice.answerVerified ? 'Có' : 'Không',
            'Kích hoạt tự động hóa': (detail.triggeredAutomations || []).map(item => item.automationName).join(', '),
            'Cách nhận biết': voice.detectionMode === '-' ? '' : voice.detectionMode,
            'Profile thiết bị': voice.profileCode === '-' ? '' : voice.profileCode,
            'Thời lượng phát (ms)': voice.audioDurationMs,
            'Kết quả ngắt máy': voice.hangupOutcome === '-' ? '' : voice.hangupOutcome,
            'Mã lỗi': voice.errorCode,
            'Lỗi': voice.errorMessage,
            'Chi tiết': detail.log || ''
          }
        }
        if (isSelectedSmsCampaign) {
          const sms = getSmsCampaignDetailInfo(detail)
          return {
            STT: index + 1,
            'Thời gian': detail.createdAt ? new Date(detail.createdAt).toLocaleString('vi-VN') : '',
            'SĐT': sms.phone || exportTargetValue(targetInfo.phone),
            ...buildTargetExportFields(targetInfo, campaignDetailExportTargetColumns),
            'Nhà mạng': sms.carrierLabel === '-' ? '' : sms.carrierLabel,
            'SIM': sms.simSlot === '-' ? '' : sms.simSlot,
            'Hành động': detail.actionName || '',
            'Trạng thái': detail.statusPresentation?.name || detail.status,
            'Trạng thái phụ': detail.subStatusPresentation?.name || '',
            'Nội dung SMS': sms.content,
            'Kích hoạt tự động hóa': (detail.triggeredAutomations || []).map(item => item.automationName).join(', '),
            'Chi tiết': detail.log || '',
            'Đã gửi lúc': sms.sentAt ? new Date(sms.sentAt).toLocaleString('vi-VN') : '',
            'Đã nhận lúc': sms.deliveredAt ? new Date(sms.deliveredAt).toLocaleString('vi-VN') : '',
            'Mã lỗi': sms.errorCode,
            'Lỗi': sms.errorMessage,
            'Provider ID': sms.providerMessageId,
            'Device ID': sms.deviceId
          }
        }

        return {
          STT: index + 1,
          'Thời gian': detail.createdAt ? new Date(detail.createdAt).toLocaleString('vi-VN') : '',
          ...buildTargetExportFields(targetInfo, campaignDetailTargetColumns),
          'Hành động': detail.actionName || '',
          'Trạng thái': pageInboxFailure(detail)?.label || detail.statusPresentation?.name || detail.status,
          'Trạng thái phụ': detail.subStatusPresentation?.name || '',
          'Kích hoạt tự động hóa': (detail.triggeredAutomations || []).map(item => item.automationName).join(', '),
          'Chi tiết': pageInboxFailure(detail)?.log || detail.log || '',
          'Link bài viết': detail.postUrl || '',
          ...(selectedCampaignAccount?.flatformType === 'zalo' ? {
            'Đã nhận lúc': detail.zaloEngagement?.delivered_at || '',
            'Đã xem lúc': detail.zaloEngagement?.seen_at || '',
          'Đã phản hồi lúc': detail.zaloEngagement?.responded_at || '',
            'Đã thả cảm xúc lúc': detail.zaloEngagement?.reacted_at || '',
            'Đã kết bạn lúc': detail.zaloEngagement?.friended_at || '',
            'Theo dõi đến': detail.zaloEngagement?.tracking_until || ''
          } : {})
        }
      })
      const { utils, writeFile } = await import('xlsx')
      const sheet = utils.json_to_sheet(appendFacebookGroupExportColumns(rows, details.map(detail => detail.facebookGroupMetadata)))
      sheet['!cols'] = isSelectedMobileManagedSmsCampaign
        ? [
          { wch: 6 },
          { wch: 22 },
          { wch: 14 },
          ...campaignDetailExportTargetColumns.map(column => ({ wch: column.exportWidth })),
          { wch: 14 },
          { wch: 10 },
          { wch: 18 },
          { wch: 14 },
          { wch: 70 },
          { wch: 50 },
          { wch: 22 },
          { wch: 22 },
          { wch: 18 },
          { wch: 40 },
          { wch: 30 },
          { wch: 36 }
        ]
        : [
          { wch: 6 },
          { wch: 22 },
          ...campaignDetailTargetColumns.map(column => ({ wch: column.exportWidth })),
          { wch: 18 },
          { wch: 14 },
          { wch: 70 },
          { wch: 40 }
        ]
      const workbook = utils.book_new()
      utils.book_append_sheet(workbook, sheet, 'Lich su hanh dong')
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, resultActionCode !== undefined
        ? campaignResultActionFileName(selectedCampaign.id, resultActionName || resultActionCode || 'hanh-dong')
        : `campaign-history-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert('Đã xuất lịch sử hành động ra Excel.', 'success')
    } catch (err) {
      console.error('Failed to export campaign details:', err)
      showAlert('Không thể xuất file Excel lịch sử hành động.', 'error')
    } finally {
      setExportingCampaignDetails(false)
    }
  }

  const handleExportFoundData = async () => {
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    const adminMode = foundDataAdminView
    if (adminMode) {
      if (!foundGroupAdmins || foundGroupAdmins.rows.length === 0) {
        showAlert('Chưa có quản trị viên nào để xuất.', 'info')
        return
      }
    } else if (foundDataExportKinds.size === 0) {
      showAlert('Vui lòng chọn ít nhất một loại data để xuất.', 'error')
      return
    } else if (selectedFoundDataItems.length === 0) {
      showAlert('Không có data phù hợp với tuỳ chọn xuất.', 'info')
      return
    }
    if (exportingFoundData) return

    const campaign = selectedCampaign
    // Xem theo quản trị viên: xuất toàn bộ quản trị viên của mọi group, không theo các ô chọn loại data.
    let items: FoundDataExportItem[] = (adminMode
      ? foundDataItems.filter(item => item.kind === 'facebookGroup' && item.facebookGroup)
      : selectedFoundDataItems
    ).map(item => toFoundDataExportItem(item))
    setExportingFoundData(true)
    try {
      // Cột nguồn (đủ nội dung bài) cho sheet data; không đọc được nguồn thì xuất như cũ.
      if (!adminMode && FIND_DATA_ACTION_IDS.has(campaign.actionId)) {
        const sources = await loadFoundDataValueSources(campaign.id, uniqueFoundDataSourceValues(selectedFoundDataItems), true)
        if (sources && sources.size > 0) {
          items = items.map(item => ({
            ...item,
            sources: item.kind === 'facebookGroup' ? null : sources.get(findDataValueLookupKey(FOUND_DATA_SOURCE_VALUE_KIND[item.kind], item.value)) || null
          }))
        }
      }
      // Chiến dịch tìm bằng search: dùng thẻ nhóm trong log chạy (đã đọc khi mở tab, quá cũ thì đọc lại) để file đủ
      // dữ liệu (số bài giao diện tiếng Anh, trạng thái tham gia, bạn bè...). Không đọc được vẫn xuất phần đã có.
      let note = ''
      if (campaign.actionId === FIND_DATA_SEARCH_ACTION_ID && needsFacebookGroupCards(items)) {
        const cards = await ensureFoundGroupCards(campaign.id, foundGroupCardKeys)
        if (cards.ok) {
          items = applyFacebookGroupCards(items, cards.snapshot.cards)
          if (cards.snapshot.truncated) note = ' Log chạy quá dài, một số nhóm cũ có thể thiếu cột thêm.'
        } else {
          note = ' Chưa đọc được log chạy nên một số cột thêm của nhóm có thể trống.'
        }
      }
      const [{ writeFile }, { buildFoundDataWorkbook, buildFoundGroupAdminWorkbook }] = await Promise.all([import('xlsx'), import('./foundDataExport')])
      const workbook = adminMode ? buildFoundGroupAdminWorkbook(items) : buildFoundDataWorkbook(items, campaign.actionId)
      const name = sanitizeFileSegment(campaign.name || `campaign-${campaign.id}`)
      writeFile(workbook, `${adminMode ? 'found-group-admins' : 'found-data'}-${campaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert(`${adminMode ? 'Đã xuất danh sách quản trị viên ra Excel.' : 'Đã xuất data tìm được ra Excel.'}${note}`, note ? 'info' : 'success')
    } catch (err) {
      console.error('Failed to export found data:', err)
      showAlert('Không thể xuất file Excel data tìm được.', 'error')
    } finally {
      setExportingFoundData(false)
    }
  }

  const handleExportWebFoundData = async () => {
    if (!selectedCampaign || !selectedWebScanSite) return
    if (webFoundRecords.length === 0) {
      showAlert('Chưa có data để xuất.', 'info')
      return
    }
    try {
      const settings = normalizeWebScanCampaignSettings(selectedCampaignConfig?.extraSettings?.webScan, selectedWebScanSite)
      const [{ writeFile }, { buildWebScanWorkbook }] = await Promise.all([import('xlsx'), import('./webScanFoundData')])
      const workbook = buildWebScanWorkbook(selectedWebScanSite, webFoundRecords, settings.infoMap)
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, `found-data-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert('Đã xuất data tìm được ra Excel.', 'success')
    } catch (err) {
      console.error('Failed to export web scan data:', err)
      showAlert('Không thể xuất file Excel data tìm được.', 'error')
    }
  }

  const handleExportTiktokSearchFound = async () => {
    if (!selectedCampaign) return
    if (tiktokSearchFound.length === 0) {
      showAlert('Chưa có data để xuất.', 'info')
      return
    }
    try {
      const [{ writeFile }, { buildTiktokSearchFoundWorkbook }] = await Promise.all([import('xlsx'), import('./tiktokFoundData')])
      const workbook = buildTiktokSearchFoundWorkbook(tiktokSearchFound)
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, `found-data-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert('Đã xuất data tìm được ra Excel.', 'success')
    } catch (err) {
      console.error('Failed to export TikTok search found data:', err)
      showAlert('Không thể xuất file Excel data tìm được.', 'error')
    }
  }

  const handleExportTiktokFoundData = async () => {
    if (!selectedCampaign || !selectedTiktokCollect) return
    if (tiktokFoundOwners.length === 0) {
      showAlert('Chưa có data để xuất.', 'info')
      return
    }
    try {
      const [{ writeFile }, { buildTiktokOwnersWorkbook }] = await Promise.all([import('xlsx'), import('./tiktokFoundData')])
      const workbook = buildTiktokOwnersWorkbook(tiktokFoundOwners, selectedTiktokCollect.fields, selectedTiktokCollect.infoMap)
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, `found-data-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert('Đã xuất data tìm được ra Excel.', 'success')
    } catch (err) {
      console.error('Failed to export TikTok found data:', err)
      showAlert('Không thể xuất file Excel data tìm được.', 'error')
    }
  }

  const handleExportFindDataLog = async () => {
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (!isSelectedFindDataCampaign) {
      showAlert('Tab Log tìm data chỉ hỗ trợ chiến dịch tìm data.', 'info')
      return
    }
    if (campaignRunEvents.length === 0) {
      showAlert('Chưa có log tìm data để xuất.', 'info')
      return
    }
    if (findDataLogRows.length === 0) {
      showAlert('Chưa có log tìm data để xuất.', 'info')
      return
    }

    try {
      const rows = [
        FIND_DATA_LOG_EXPORT_HEADERS,
        ...findDataLogRows.map(row => [
          row.timeLabel === '-' ? '' : row.timeLabel,
          row.source,
          row.action,
          row.statusLabel,
          row.elementCount === '-' ? '' : row.elementCount,
          row.itemIndex === '-' ? '' : row.itemIndex,
          row.link,
          row.name,
          row.uid,
          row.contentText,
          row.phones,
          row.zaloGroupLinks,
          row.postLinks,
          row.keyword,
          row.matchedKeyword === '-' ? '' : row.matchedKeyword,
          row.aiFinalPrompt === '-' ? '' : row.aiFinalPrompt,
          row.aiRawResult === '-' ? '' : row.aiRawResult,
          row.aiMeaningCheck === '-' ? '' : row.aiMeaningCheck
        ])
      ]
      const { utils, writeFile } = await import('xlsx')
      const sheet = utils.aoa_to_sheet(rows)
      sheet['!cols'] = [
        { wch: 22 },
        { wch: 14 },
        { wch: 22 },
        { wch: 14 },
        { wch: 10 },
        { wch: 8 },
        { wch: 46 },
        { wch: 24 },
        { wch: 22 },
        { wch: 70 },
        { wch: 24 },
        { wch: 46 },
        { wch: 46 },
        { wch: 18 },
        { wch: 14 },
        { wch: 60 },
        { wch: 60 },
        { wch: 20 }
      ]
      const workbook = utils.book_new()
      utils.book_append_sheet(workbook, sheet, 'Log tim data')
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, `find-data-log-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert('Đã xuất log tìm data ra Excel.', 'success')
    } catch (err) {
      console.error('Failed to export find data log:', err)
      showAlert('Không thể xuất file Excel log tìm data.', 'error')
    }
  }

  const handleExportPostSearchLog = async () => {
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (!isSelectedCommentSeedingFeedCampaign) {
      showAlert(`Tab ${postSearchLogLabel} chỉ hỗ trợ chiến dịch comment seeding.`, 'info')
      return
    }
    if (postSearchLogRows.length === 0) {
      showAlert(`Chưa có ${postSearchLogLabel.toLowerCase()} để xuất.`, 'info')
      return
    }

    try {
      const rows = [
        POST_SEARCH_LOG_EXPORT_HEADERS.map(label => label === 'Link bài' ? postSearchLogLinkLabel : label === 'Nội dung bài' ? postSearchLogContentLabel : label),
        ...postSearchLogRows.map(row => [
          row.timeLabel === '-' ? '' : row.timeLabel,
          row.action,
          row.statusLabel,
          row.itemIndex === '-' ? '' : row.itemIndex,
          row.link,
          row.contentText,
          row.keyword,
          row.matchedKeyword === '-' ? '' : row.matchedKeyword,
          row.aiFinalPrompt === '-' ? '' : row.aiFinalPrompt,
          row.aiRawResult === '-' ? '' : row.aiRawResult,
          row.aiMeaningCheck === '-' ? '' : row.aiMeaningCheck
        ])
      ]
      const { utils, writeFile } = await import('xlsx')
      const sheet = utils.aoa_to_sheet(rows)
      sheet['!cols'] = [
        { wch: 22 },
        { wch: 24 },
        { wch: 14 },
        { wch: 8 },
        { wch: 46 },
        { wch: 70 },
        { wch: 22 },
        { wch: 14 },
        { wch: 60 },
        { wch: 60 },
        { wch: 20 }
      ]
      const workbook = utils.book_new()
      utils.book_append_sheet(workbook, sheet, isSelectedTiktokSearchCampaign ? 'Log tim kiem' : isSelectedTiktokSeedingCampaign ? 'Log tim video' : 'Log tim bai')
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, `post-search-log-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert(`Đã xuất ${postSearchLogLabel.toLowerCase()} ra Excel.`, 'success')
    } catch (err) {
      console.error('Failed to export post search log:', err)
      showAlert(`Không thể xuất file Excel ${postSearchLogLabel.toLowerCase()}.`, 'error')
    }
  }

  const handleLoadCampaignDetails = () => {
    if (!selectedCampaignId) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    // Danh sách hành động chỉ tải lại khi đã từng tải (đếm lượt mới).
    resultActions.reload()
    if (resultMerged) {
      setMergedResultReload(value => value + 1)
      return
    }
    loadCampaignDetailPage(
      selectedCampaignId,
      getCampaignDetailPageQuery((actionDetailPage - 1) * CAMPAIGN_DETAIL_PAGE_SIZE, CAMPAIGN_DETAIL_PAGE_SIZE)
    )
  }

  const handleLoadEmailCampaignLinks = () => {
    if (!selectedCampaignId) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (!isSelectedEmailCampaign) {
      showAlert('Tab Link email chỉ hỗ trợ chiến dịch email.', 'info')
      return
    }
    if (!isSelectedEmailClickTrackingCampaign) {
      showAlert('Chiến dịch email này chưa bật kiểm tra click vào link.', 'info')
      return
    }
    loadEmailCampaignLinkTrackings(selectedCampaignId)
  }

  const handleLoadFindDataLog = () => {
    if (!selectedCampaignId) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (!isSelectedFindDataCampaign) {
      showAlert('Tab Log tìm kiếm chỉ hỗ trợ chiến dịch tìm data.', 'info')
      return
    }
    loadCampaignRunEvents(selectedCampaignId, {
      userVisibleOnly: !canViewAllFindDataLogs || findDataLogScope === 'visible',
      limit: 500
    })
  }

  const handleLoadPostSearchLog = () => {
    if (!selectedCampaignId) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (!isSelectedCommentSeedingFeedCampaign) {
      showAlert(`Tab ${postSearchLogLabel} chỉ hỗ trợ chiến dịch comment seeding.`, 'info')
      return
    }
    loadCampaignRunEvents(selectedCampaignId, {
      userVisibleOnly: true,
      eventTypes: POST_SEARCH_LOG_EVENT_TYPES,
      limit: 500
    })
  }

  const handlePreviewScreenshot = async (event: CampaignRunEvent) => {
    const title = `${formatDisplayDateTime(event.createdAt)} - ${getScreenshotResultLabel(event) || 'Ảnh chụp màn hình'}`
    const filePath = getScreenshotPath(event)
    if (!filePath || !window.electronAPI?.readBlockScreenshotDataUrl) return
    try {
      const result = await window.electronAPI.readBlockScreenshotDataUrl(filePath)
      setScreenshotPreview({ dataUrl: result.dataUrl, title })
    } catch {
      showAlert('Không thể tải ảnh screenshot.', 'error')
    }
  }

  const handleExportCampaignInputData = async () => {
    if (!selectedCampaign) {
      showAlert('Vui lòng chọn chiến dịch trước.', 'error')
      return
    }
    if (selectedInputDataIds.size === 0) {
      showAlert('Vui lòng chọn data', 'info')
      return
    }

    setInputDataActionLoading(true)
    try {
      const exportInputRows = await resolveSelectedInputDataRows()
      if (exportInputRows.length === 0) throw new Error('Không tìm thấy data đã chọn để xuất.')
      const headers = isSelectedVoiceCallCampaign
        ? VOICE_CALL_CAMPAIGN_INPUT_DATA_EXPORT_HEADERS
        : isSelectedSmsCampaign
          ? SMS_CAMPAIGN_INPUT_DATA_EXPORT_HEADERS
          : CAMPAIGN_INPUT_DATA_EXPORT_HEADERS
      const rows = isSelectedMobileManagedSmsCampaign
        ? [
          headers,
          ...exportInputRows.map(item => [
            item.name || '',
            item.phone || '',
            formatInputDataPhoneCarrier(item),
            item.info1 || '',
            item.info2 || '',
            item.info3 || '',
            item.info4 || '',
            item.info5 || '',
            item.content || '',
            formatCompactDateTime(item.schedule),
            formatCampaignInputOrigin(item)
          ])
        ]
        : [
          headers,
          ...exportInputRows.map(item => [
            item.name || '',
            item.uid || '',
            item.phone || '',
            item.email || '',
            item.info1 || '',
            item.info2 || '',
            item.info3 || '',
            item.info4 || '',
            item.info5 || '',
            formatCampaignInputOrigin(item)
          ])
        ]
      const { utils, writeFile } = await import('xlsx')
      const sheet = utils.aoa_to_sheet(rows)
      sheet['!cols'] = isSelectedMobileManagedSmsCampaign
        ? [
          { wch: 24 },
          { wch: 18 },
          { wch: 16 },
          { wch: 18 },
          { wch: 18 },
          { wch: 18 },
          { wch: 18 },
          { wch: 18 },
          { wch: 48 },
          { wch: 18 },
          { wch: 42 }
        ]
        : [
          { wch: 24 },
          { wch: 48 },
          { wch: 18 },
          { wch: 28 },
          { wch: 18 },
          { wch: 18 },
          { wch: 18 },
          { wch: 18 },
          { wch: 18 },
          { wch: 42 }
        ]
      const workbook = utils.book_new()
      utils.book_append_sheet(workbook, sheet, 'Sheet1')
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, `campaign-data-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert('Đã xuất dữ liệu ra Excel.', 'success')
    } catch (err) {
      console.error('Failed to export campaign input data:', err)
      showAlert(formatIpcErrorMessage(err, 'Không thể xuất file Excel dữ liệu.'), 'error')
    } finally {
      setInputDataActionLoading(false)
    }
  }

  const handleExportRelatedAutomations = async () => {
    if (!selectedCampaign || relatedAutomations.length === 0) {
      showAlert('Chưa có tự động hóa liên quan để xuất.', 'info')
      return
    }
    const rows = relatedAutomations.map(automation => ({
      'Vai trò': [
        automation.sourceCampaignId === selectedCampaign.id ? 'A · Kích hoạt data' : '',
        automation.targetCampaignId === selectedCampaign.id ? 'B · Nhận data' : ''
      ].filter(Boolean).join(' / '),
      'Tự động hóa': automation.name,
      'Trạng thái': automation.isActive ? 'Đang bật' : 'Đang tắt',
      'Loại data': AUTOMATION_DATA_TYPE_LABELS[automation.dataType] || automation.dataType,
      'Chiến dịch A': automation.sourceCampaignName || '',
      'Chiến dịch B': automation.targetCampaignName || '',
      'Nhóm data': automation.targetDataGroupName
        || (automation.targetDataGroupId ? `#${automation.targetDataGroupId}` : ''),
      'Đích nhận': [
        automation.targetCampaignName
          || (automation.targetCampaignId ? `#${automation.targetCampaignId}` : ''),
        automation.targetDataGroupName
          || (automation.targetDataGroupId ? `#${automation.targetDataGroupId}` : '')
      ].filter(Boolean).join(' + '),
      'Cập nhật': automation.updatedAt || ''
    }))
    const { utils, writeFile } = await import('xlsx')
    const workbook = utils.book_new()
    utils.book_append_sheet(workbook, utils.json_to_sheet(rows), 'Tự động hóa')
    const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
    writeFile(workbook, `campaign-automation-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
    showAlert('Đã xuất danh sách tự động hóa.', 'success')
  }

  const handleViewAutomationById = async (automationId: number) => {
    const cached = relatedAutomationById.get(automationId)
    if (cached) {
      setViewingRelatedAutomation(cached)
      return
    }

    setAutomationViewLoadingId(automationId)
    try {
      setViewingRelatedAutomation(await window.electronAPI.getAutomation(automationId))
    } catch (error) {
      console.error('Failed to open campaign automation info:', error)
      showAlert('Không thể mở thông tin tự động hóa.', 'error')
    } finally {
      setAutomationViewLoadingId(null)
    }
  }

  const handleEditRelatedAutomation = async (automation: Automation) => {
    setAutomationEditLoadingId(automation.id)
    try {
      const [freshAutomation, options] = await Promise.all([
        window.electronAPI.getAutomation(automation.id),
        window.electronAPI.getAutomationOptions()
      ])
      setAutomationEditOptions(options)
      setEditingRelatedAutomation(freshAutomation)
    } catch (error) {
      console.error('Failed to open campaign automation editor:', error)
      showAlert('Không thể mở tự động hóa để sửa.', 'error')
    } finally {
      setAutomationEditLoadingId(null)
    }
  }

  const handleExportAutomationExecutions = async () => {
    if (!selectedCampaign || relatedAutomationExecutionTotal === 0) {
      showAlert('Chưa có lịch sử kích hoạt tự động hóa để xuất.', 'info')
      return
    }

    const dateStart = parseDateInputBoundary(automationExecutionDateFrom, 'start')
    const dateEnd = parseDateInputBoundary(automationExecutionDateTo, 'end')
    setAutomationExecutionsExporting(true)
    try {
      const executions: AutomationExecution[] = []
      let offset = 0
      let total = Number.POSITIVE_INFINITY
      while (offset < total) {
        const result = await window.electronAPI.listCampaignAutomationDetails({
          campaignId: selectedCampaign.id,
          role: automationExecutionRole,
          status: automationExecutionStatus,
          search: debouncedAutomationExecutionSearch.trim() || undefined,
          dateFrom: dateStart?.toISOString() || null,
          dateTo: dateEnd?.toISOString() || null,
          offset,
          limit: AUTOMATION_EXECUTION_EXPORT_PAGE_SIZE
        })
        total = result.total
        executions.push(...result.items)
        if (result.items.length === 0 || executions.length >= total) break
        offset += result.items.length
      }

      if (executions.length === 0) {
        showAlert('Không có lịch sử kích hoạt phù hợp bộ lọc để xuất.', 'info')
        return
      }
      const rows = executions.map(execution => ({
        'Thời gian': execution.triggeredAt,
        'Vai trò': execution.campaignRole === 'source' ? 'A · Kích hoạt data' : 'B · Nhận data',
        'Data': execution.dataValue,
        'Tự động hóa': execution.automationName || relatedAutomationById.get(execution.automationId)?.name || '',
        'Loại': AUTOMATION_DATA_TYPE_LABELS[execution.dataType] || execution.dataType,
        'Chiến dịch A': execution.sourceCampaignName || '',
        'Chiến dịch B': execution.targetCampaignName || '',
        'Đích đến': getAutomationExecutionDestinations(execution)
          .map(destination => destination.label).join('; '),
        'Kết quả': execution.status,
        'Chi tiết': execution.errorMessage
          || execution.targetDataGroupSyncError
          || execution.targetResultStatus
          || '',
        'Nhóm data đích': execution.targetDataGroupName
          || (execution.targetDataGroupId ? `#${execution.targetDataGroupId}` : '')
          || execution.targetContactGroupName
          || ''
      }))
      const { utils, writeFile } = await import('xlsx')
      const workbook = utils.book_new()
      utils.book_append_sheet(workbook, utils.json_to_sheet(rows), 'Kích hoạt TĐH')
      const name = sanitizeFileSegment(selectedCampaign.name || `campaign-${selectedCampaign.id}`)
      writeFile(workbook, `campaign-automation-history-${selectedCampaign.id}-${name}-${formatExportTimestamp()}.xlsx`)
      showAlert(`Đã xuất ${executions.length.toLocaleString('vi-VN')} lần kích hoạt tự động hóa.`, 'success')
    } catch (error) {
      console.error('Failed to export campaign automation executions:', error)
      showAlert('Không thể xuất lịch sử kích hoạt tự động hóa.', 'error')
    } finally {
      setAutomationExecutionsExporting(false)
    }
  }

  const handleAskAssistant = (campaign: CampaignListItem, mode: CampaignAssistantMode, aiChat?: CampaignAssistantOpenRequest['aiChat']) => {
    setAccountInfoAccountId(campaign.accountId ?? null)
    setSelectedCampaignId(campaign.id)
    if (isNewLayout) useUiLayoutStore.getState().openSide('assistant')
    onAskAssistant?.(campaign.id, mode, aiChat)
  }

  // Hỏi đáp AI: chiến dịch đang có hội thoại chờ/chưa xem với agent này thì mở lại, không tạo hội thoại thứ hai.
  const handleAskAiAgent = (campaign: CampaignListItem, project: AiChatProject) => {
    const existing = aiChatAttentionState.items.find(thread => thread.campaignId === campaign.id && thread.projectId === project.id)
    if (existing) handleAskAssistant(campaign, 'agent', { threadId: existing.id })
    else setAiChatStart({ campaign, project })
  }
  const handleAiChatOpened = (campaign: CampaignListItem, snapshot: AiChatSnapshot) => {
    setAiChatStart(null)
    handleAskAssistant(campaign, 'agent', { snapshot })
    refreshAiChatAttention()
  }

  // Bấm một số ở tab Báo cáo: mở Data ban đầu/Kết quả chạy đã lọc đúng trạng thái trên toàn thời gian (null = bỏ lọc).
  const openReportDrillTab = (target: CampaignReportDrillTarget, status: string | null, action?: { code: string; name: string }) => {
    if (target === 'data') {
      setInputDataSearch('')
      setDebouncedInputDataSearch('')
      setInputDataOriginFilter('all')
      setInputDataFilters({ ...createDefaultDetailFilters(), status: status || '' })
      setInputDataPage(1)
      setDetailTab('data')
      return
    }
    setActionDetailSearch('')
    setDebouncedActionDetailSearch('')
    setActionDetailFilters({ ...createDefaultDetailFilters(), status: status || '' })
    // Chip của một hành động mở đúng hành động đó (mã "" = lượt chưa ghi hành động); mục khác của báo cáo về "Tất cả".
    setResultActionView(action ? { kind: 'action', code: action.code } : { kind: 'all' })
    setResultActionRequestedName(action?.name)
    setActionDetailPage(1)
    setDetailTab('actions')
  }

  const openCampaignDetailTab = (campaign: CampaignListItem, tab: DetailTab) => {
    setAccountInfoAccountId(campaign.accountId ?? null)
    setSelectedCampaignId(campaign.id)
    setDetailTab(tab)
    setDetailDockOpen(true)
    if (tab === 'actions') {
      setActionDetailPage(1)
      // Selection/tab/page changes load through the existing effect. Only refresh
      // directly when all three already point at the first page of these results.
      if (selectedCampaignId === campaign.id && detailTab === 'actions' && actionDetailPage === 1) {
        loadCampaignDetailPage(campaign.id, getCampaignDetailPageQuery(0, CAMPAIGN_DETAIL_PAGE_SIZE))
      }
    }
  }

  useEffect(() => {
    if (!diagnosticActionRequest || handledDiagnosticAction.current === diagnosticActionRequest.requestId) return
    handledDiagnosticAction.current = diagnosticActionRequest.requestId
    const { campaign, action } = diagnosticActionRequest
    handleDiagnosticAction(campaigns.find(row => row.id === campaign.id) ?? campaign, action)
  }, [diagnosticActionRequest])

  const handleZaloLogin = async (campaign: CampaignListItem, account: AutoAccount | undefined) => {
    if (!account) {
      showAlert('Không tìm thấy tài khoản của chiến dịch.', 'error')
      return
    }
    if (!canUsePlatform('zalo', entitlements)) {
      showAlert('Tính năng Zalo chưa được kích hoạt hoặc đã hết hạn.', 'error')
      return
    }

    setOpenCampaignActionMenuId(null)
    setAccountInfoAccountId(campaign.accountId ?? null)
    setSelectedCampaignId(campaign.id)
    if (isZaloWebAccount(account)) {
      if (!onNavigateToBrowser) {
        showAlert('Không thể mở trình duyệt Zalo.', 'error')
        return
      }
      onNavigateToBrowser({ accountId: account.id, reloadAfterOpen: false })
      return
    }

    if (!window.electronAPI?.startZaloLoginQr) {
      showAlert('Tính năng này cần Electron API.', 'error')
      return
    }

    setZaloLoginAccount(account)
    setZaloLoginEvent({ accountId: account.id, status: 'qr', message: 'Đang tạo mã QR...' })
    setZaloLoginStarting(true)
    try {
      const result = await window.electronAPI.startZaloLoginQr(account.id)
      if (!result.success) {
        setZaloLoginAccount(null)
        setZaloLoginEvent(null)
        showAlert(result.reason || 'Không thể bắt đầu đăng nhập Zalo.', 'error')
      }
    } catch (err) {
      setZaloLoginAccount(null)
      setZaloLoginEvent(null)
      showAlert(formatIpcErrorMessage(err, 'Không thể bắt đầu đăng nhập Zalo.'), 'error')
    } finally {
      setZaloLoginStarting(false)
    }
  }

  const handleCloseZaloLogin = async () => {
    onDiagnosticsChanged?.()
    const accountId = zaloLoginAccount?.id
    const shouldCancel = !!accountId && zaloLoginEvent?.status !== 'success' && zaloLoginEvent?.status !== 'error'
    setZaloLoginAccount(null)
    setZaloLoginEvent(null)
    setZaloLoginStarting(false)
    if (shouldCancel) {
      await window.electronAPI?.cancelZaloLoginQr?.(accountId).catch(() => {})
    }
  }

  const actionById = useMemo(
    () => new Map(campaignActions.map(action => [action.id, action])),
    [campaignActions]
  )

  const accountById = useMemo(
    () => new Map(accounts.map(account => [account.id, account])),
    [accounts]
  )

  const actionFilterOptions = useMemo<CampaignFilterOption[]>(() => {
    const optionMap = new Map<string, CampaignFilterOption>()
    campaignActions.forEach(action => {
      optionMap.set(action.id, {
        value: action.id,
        label: action.name || action.id,
        platform: normalizeCampaignPlatform(action.flatformType) || inferCampaignPlatformFromActionId(action.id)
      })
    })
    ;(campaignPage?.actionOptions || []).forEach(action => {
      if (!optionMap.has(action.id)) optionMap.set(action.id, { value: action.id, label: action.name, platform: action.platform })
    })
    campaigns.forEach(campaign => {
      if (!optionMap.has(campaign.actionId)) {
        const actionPlatform = normalizeCampaignPlatform(actionById.get(campaign.actionId)?.flatformType)
        const accountPlatform = normalizeCampaignPlatform(accountById.get(campaign.accountId)?.flatformType)
        optionMap.set(campaign.actionId, {
          value: campaign.actionId,
          label: campaign.actionName || campaign.actionId,
          platform: actionPlatform || inferCampaignPlatformFromActionId(campaign.actionId) || accountPlatform
        })
      }
    })
    campaignDrafts.items.forEach(draft => {
      if (!optionMap.has(draft.actionId)) optionMap.set(draft.actionId, {
        value: draft.actionId, label: draft.actionId,
        platform: inferCampaignPlatformFromActionId(draft.actionId)
      })
    })
    return Array.from(optionMap.values()).filter(option => isCampaignTypeVisible(option.value, campaignVisibility)).sort(compareCampaignFilterOptionsByPlatform)
  }, [campaignActions, campaigns, campaignPage, campaignDrafts.items, actionById, accountById, campaignVisibility])

  const filteredCampaigns = useMemo(() => {
    const pageIds = new Set(campaignPage?.items.map(row => row.id) || [])
    return campaigns.filter(row => pageIds.has(row.id) && !pendingDeleteIds.includes(row.id)).sort(compareCampaignListOrder)
  }, [campaigns, campaignPage, pendingDeleteIds])

  const filteredCampaignDrafts = useMemo(() => {
    if (statusFilters.length > 0 && !statusFilters.includes('draft')) return []
    const dateStart = parseDateInputBoundary(dateFrom, 'start')
    const dateEnd = parseCampaignListDateToBoundary(dateTo)
    const hasDateFilter = timePreset !== 'all' && (!!dateStart || !!dateEnd)
    const searchQuery = normalizeFilterText(campaignNameSearch)
    return campaignDrafts.items.filter(draft => {
      if (filterAccountId && !draft.accountIds.includes(filterAccountId)) return false
      if (searchQuery && !normalizeFilterText(draft.name).includes(searchQuery)) return false
      if (hasDateFilter) {
        // Ô Thời gian lọc theo cột đang sắp (Ngày tạo / Ngày cập nhật của nháp = giờ lưu nháp; Ngày chạy thì nháp không hiện).
        const sortDate = campaignDraftSortDate(draft, effectiveCampaignSort.by)
        const scheduleDate = new Date(sortDate || '')
        if (Number.isNaN(scheduleDate.getTime())) return false
        if (dateStart && scheduleDate < dateStart) return false
        if (dateEnd && scheduleDate > dateEnd) return false
      }
      if (accountFilters.length > 0 && !draft.accountIds.some(id => accountFilters.includes(String(id)))) return false
      if (platformFilters.length > 0) {
        const platform = normalizeCampaignPlatform(actionById.get(draft.actionId)?.flatformType)
          || normalizeCampaignPlatform(accountById.get(draft.accountIds[0])?.flatformType)
          || inferCampaignPlatformFromActionId(draft.actionId)
        if (!platformFilters.includes(platform)) return false
      }
      return actionFilters.length === 0 || actionFilters.includes(draft.actionId)
    })
  }, [campaignDrafts.items, filterAccountId, campaignNameSearch, timePreset, dateFrom, dateTo, effectiveCampaignSort.by,
    statusFilters, accountFilters, platformFilters, actionFilters, actionById, accountById])

  const previousPageFilters = useRef(pageFilterKey)
  // Mốc nháp: chỉ gửi giờ lưu / tên khi cách sắp cần, để nháp tự lưu không làm tải lại trang chiến dịch ở các cách sắp khác.
  const draftAnchors = JSON.stringify(filteredCampaignDrafts.map(({ id, schedule, actionId, updatedAt, name }) => ({
    id, schedule, actionId,
    ...(campaignSort.by === 'created' || campaignSort.by === 'updated' ? { updatedAt } : {}),
    ...(campaignSort.by === 'name' ? { name } : {})
  })))
  useEffect(() => {
    const changed = previousPageFilters.current !== pageFilterKey
    previousPageFilters.current = pageFilterKey
    const page = changed ? 1 : campaignPageNumber
    if (changed) setCampaignPageNumber(1)
    configureCampaignPage({ filters: JSON.parse(pageFilterKey), page, selectedId: selectedCampaignId, drafts: JSON.parse(draftAnchors) })
  }, [pageFilterKey, campaignPageNumber, selectedCampaignId, draftAnchors, configureCampaignPage])
  useEffect(() => {
    if (campaignPage && campaignPage.page !== campaignPageNumber && !useCampaignStore.getState().campaignPageDirty) setCampaignPageNumber(campaignPage.page)
  }, [campaignPage])
  const allFilteredSelected = !!campaignPage && campaignPage.campaignTotal > 0 && (
    (allSelection?.key === pageFilterKey && allSelection.total === campaignPage.campaignTotal)
    || (campaignPage.campaignTotal === filteredCampaigns.length && filteredCampaigns.every(row => selectedIds.has(row.id)))
  )

  const filterAccountCampaign = filterAccountId
    ? campaigns.find(campaign => (
      campaign.accountId === filterAccountId || campaign.secondaryAccountId === filterAccountId
    ))
    : undefined
  const filterAccountName = filterAccountId
    ? accounts.find(account => account.id === filterAccountId)?.name
      || (filterAccountCampaign?.accountId === filterAccountId
        ? filterAccountCampaign.accountName
        : filterAccountCampaign?.secondaryAccountName)
      || `ID: ${filterAccountId}`
    : null

  const emptyCampaignText = attentionOnly ? 'Không còn việc nào cần xử lý trong danh sách này.' : campaigns.length === 0 && campaignDrafts.items.length === 0
    ? 'Chưa có chiến dịch'
    : 'Không có chiến dịch phù hợp bộ lọc'

  const campaignQueryPending = campaignPageResultKey !== JSON.stringify({ filters: pageFilters, page: campaignPageNumber, selectedId: selectedCampaignId, drafts: JSON.parse(draftAnchors) })
  // Chỉ đổi chiến dịch đang chọn thì danh sách vẫn là danh sách cũ: giữ các dòng trên màn. Gỡ dòng dù một khung hình là vùng cuộn mất chiều cao
  // và nhảy về đầu, dòng vừa bấm trôi khỏi màn (kho chiến dịch cập nhật mốc ngay sau lần vẽ đó, xem configureCampaignPage).
  const campaignListPending = useMemo(() => {
    try {
      const { selectedId: _selectedId, ...result } = JSON.parse(campaignPageResultKey || '{}')
      return JSON.stringify(result) !== JSON.stringify({ filters: pageFilters, page: campaignPageNumber, drafts: JSON.parse(draftAnchors) })
    } catch {
      return true
    }
  }, [campaignPageResultKey, pageFilters, campaignPageNumber, draftAnchors])
  const showCampaignTableLoading = !campaignPageError && (showInitialCampaignLoading || showManualCampaignLoading || campaignListPending)
  const campaignSelectionBlocked = showCampaignTableLoading || !!campaignPageError || campaignNameSearch.trim() !== debouncedCampaignSearch.trim()
  const campaignTableRows = useMemo(() => {
    if (showCampaignTableLoading || campaignPageError) return []
    const rows = new Map<string, CampaignTableRow>([
      ...filteredCampaigns.map(item => [`campaign:${item.id}`, { kind: 'campaign' as const, item }] as const),
      ...filteredCampaignDrafts.map(item => [`draft:${item.id}`, { kind: 'draft' as const, item }] as const)
    ])
    return (campaignPage?.order || []).flatMap(key => {
      const row = rows.get(`${key.kind}:${key.id}`)
      return row ? [row] : []
    })
  }, [filteredCampaigns, filteredCampaignDrafts, showCampaignTableLoading, campaignPage, campaignPageError])
  // Đăng tin BĐS: chiến dịch cùng một tin đứng liền nhau dưới dòng tiêu đề nhóm (bản thiết kế "Danh sách chiến dịch + kết quả chạy").
  const listingCampaignsShown = useMemo(() => campaignTableRows.flatMap(row => row.kind === 'campaign' && isListingPostAction(row.item.actionId)
    ? [{ id: row.item.id, status: row.item.status }] : []), [campaignTableRows])
  const listingIndex = useListingCampaignIndex(listingCampaignsShown, webPostEnabled)
  // "Cần xử lý": mất đăng nhập, bị dừng, hết data (tính trên máy theo danh sách đang có) cộng chiến dịch được Trợ lý aka nhắc.
  const proactiveCampaignIds = useCampaignTodayStore(state => state.proactiveCampaignIds)
  const attentionIds = useMemo(() => {
    const ids = new Set<number>()
    if (!isNewLayout) return ids
    for (const campaign of filteredCampaigns) {
      if (proactiveCampaignIds.has(campaign.id) || campaignShortReason(campaign, accountById.get(campaign.accountId))?.needsAction) ids.add(campaign.id)
    }
    return ids
  }, [isNewLayout, filteredCampaigns, accountById, proactiveCampaignIds])
  const campaignDisplayRows = useMemo(() => groupListingRows(
    attentionOnly ? campaignTableRows.filter(row => row.kind === 'campaign' && attentionIds.has(row.item.id)) : campaignTableRows,
    row => row.kind === 'campaign' ? row.item : null, listingIndex), [campaignTableRows, listingIndex, attentionOnly, attentionIds])
  const openListingBrowser = (campaign: CampaignListItem, site: ListingSite, url?: string) => {
    if (!useBrowserOpenStore.getState().open({ accountId: campaign.accountId, openUrl: url ?? LISTING_SITE_HOME_URLS[site] })) {
      showAlert('Chưa mở được trình duyệt của tài khoản. Vui lòng mở trang Trình duyệt.', 'error')
    }
  }
  // Đồng bộ Google Sheet (V662): biểu tượng cạnh tên + mục "Tắt đồng bộ Google Sheet" trong menu Hành động.
  const sheetSyncList = useCampaignSheetSyncList(useMemo(() => campaignTableRows.flatMap(row => row.kind === 'campaign'
    ? [{ id: row.item.id, actionId: row.item.actionId }] : []), [campaignTableRows]))
  const handleStopCampaignSheetSync = (campaign: { id: number; name?: string }) => {
    const item = sheetSyncList.items.get(campaign.id)
    setOpenCampaignActionMenuId(null)
    if (!item) return
    useUiStore.getState().showConfirm(
      `Dòng mới trong Sheet sẽ không được thêm vào chiến dịch "${campaign.name || campaign.id}" nữa. Data đã thêm vẫn giữ nguyên và chiến dịch vẫn chạy.`,
      async () => {
        const result = await window.electronAPI.campaignSheetSyncCall({ action: 'stop', syncId: item.syncId, campaignId: campaign.id })
        if (!result.ok) { showAlert(result.message || campaignSheetSyncErrorMessage(result.code), 'error'); return }
        showAlert('Đã tắt đồng bộ. Data đã thêm vẫn được giữ.', 'success')
        sheetSyncList.refresh()
      },
      { title: 'Tắt đồng bộ Google Sheet?', confirmText: 'Tắt đồng bộ', cancelText: 'Giữ đồng bộ', variant: 'danger' }
    )
  }
  // Cột "Giới hạn lượt" (V502): đọc sau lượt danh sách tải xong (tối đa 1 lượt/60 giây cho cùng tập chiến dịch), chỉ
  // cho chiến dịch chưa hoàn thành đang hiện và chiến dịch đang mở chi tiết. Số "trong giờ" tự giảm theo đồng hồ.
  // Theo trang đã tải (không theo bảng đang hiện): lúc bảng chờ truy vấn mới (đổi chọn/lọc) tập id giữ nguyên, không đọc thừa.
  const limitIds = useMemo(() => {
    const byId = new Map(filteredCampaigns.map(campaign => [campaign.id, campaign]))
    const ids = (campaignPage?.order || []).flatMap(key => {
      const campaign = key.kind === 'campaign' ? byId.get(Number(key.id)) : undefined
      return campaign && campaign.status !== 'hoàn thành' ? [campaign.id] : []
    })
    if (selectedCampaignSummary && selectedCampaignSummary.status !== 'hoàn thành' && !ids.includes(selectedCampaignSummary.id)) ids.unshift(selectedCampaignSummary.id)
    return ids.slice(0, CAMPAIGN_LIMIT_PROGRESS_MAX_IDS)
  }, [filteredCampaigns, campaignPage, selectedCampaignSummary])
  const limitProgress = useCampaignLimitProgress(limitIds, campaignPage, limitProgressForce, campaignSourceScope)
  // Đồng hồ chỉ chạy khi có số phụ thuộc thời gian (lượt trong khung giờ, khóa có giờ mở lại, bộ đếm ngày).
  const limitClockActive = useMemo(() => Boolean(limitProgress?.ready) && Array.from(limitProgress?.byCampaign.values() ?? [])
    .some(item => item.actions.some(action => action.windowTimes.length > 0 || action.windowUsed > 0 || (action.locked && action.lockedUntil !== null) || (action.dayUsed ?? 0) > 0)), [limitProgress])
  const limitNow = useServerClock(limitProgress?.clockOffsetMs, limitClockActive)
  const selectedCampaignLimitItem = selectedCampaignSummary && limitProgress?.ready ? limitProgress.byCampaign.get(selectedCampaignSummary.id) : undefined
  const selectedCampaignLimitLive = useMemo(() => selectedCampaignLimitItem && limitProgress ? {
    item: selectedCampaignLimitItem, checkedAtMs: limitProgress.checkedAtMs, nextDayStartsAtMs: limitProgress.nextDayStartsAtMs, clockOffsetMs: limitProgress.clockOffsetMs
  } : null, [selectedCampaignLimitItem, limitProgress])
  // Tổng lượt hôm nay cho thẻ "Hôm nay": cộng từ cột giới hạn lượt đã đọc, chỉ khi danh sách không lọc.
  const listUnfiltered = !pageFilters.search && !pageFilters.statuses && !pageFilters.accountIds && !pageFilters.filterAccountId && !pageFilters.platforms && !pageFilters.actionIds && timePreset === DEFAULT_CAMPAIGN_TIME_PRESET && campaignPageNumber === 1
  useEffect(() => {
    if (!isNewLayout || !limitProgress?.ready || !listUnfiltered || campaignQueryPending) return
    const totals = sumTodayLimits(limitProgress.byCampaign.values(), Date.now() + limitProgress.clockOffsetMs, limitProgress.nextDayStartsAtMs)
    useCampaignTodayStore.getState().setLimits(totals ? { ...totals, partial: (campaignPage?.campaignTotal ?? 0) > 100 } : null)
  }, [isNewLayout, limitProgress, listUnfiltered, campaignQueryPending, campaignPage?.campaignTotal])
  const openCampaignActionsTab = (campaign: CampaignListItem) => {
    setAccountInfoAccountId(campaign.accountId ?? null)
    setSelectedCampaignId(campaign.id)
    setDetailTab('accountActions')
    setDetailDockOpen(true)
  }
  const campaignRangeLabel = getCampaignRangeLabel(timePreset, dateFrom, dateTo)
  const campaignFilterPopoverStyle = filterPopoverPosition ? {
    ...filterPopoverPosition,
    top: filterPopoverPosition.top ?? 'auto',
    bottom: filterPopoverPosition.bottom ?? 'auto',
    maxHeight: `min(440px, calc(100vh - ${(filterPopoverPosition.top ?? filterPopoverPosition.bottom ?? 0) + 12}px))`
  } : undefined

  const handleReloadCampaigns = () => {
    campaignDrafts.refresh()
    setLimitProgressForce(value => value + 1)
    setShowManualCampaignLoading(true)
    loadCampaigns({ refreshSources: true }).finally(() => setShowManualCampaignLoading(false))
  }

  const renderDetailSort = (target: 'inputDataSort' | 'actionsSort') => {
    const inputData = target === 'inputDataSort'
    // Chế độ gộp sắp theo data (bốn cách như Data ban đầu; mặc định cập nhật gần nhất, data chưa chạy ở cuối).
    const merged = !inputData && resultMerged
    const value = inputData ? inputDataSort : merged ? mergedResultSort : actionDetailSort
    const options = inputData || merged ? CAMPAIGN_DATA_SORT_OPTIONS : CAMPAIGN_DATA_SORT_OPTIONS.slice(0, 2)
    const label = options.find(option => option.value === value)!.label
    const title = inputData || merged
      ? 'Cập nhật là thời gian xử lý data; chưa có thời gian xử lý thì dùng thời gian tạo.'
      : 'Sắp xếp theo thời gian tạo kết quả chạy.'
    return (
      <div className="detail-filter-dropdown-field campaign-data-sort">
        <button
          type="button"
          className={`btn btn-secondary ${openDetailDropdown === target ? 'active' : ''}`}
          aria-label={`Sắp xếp ${inputData ? 'data ban đầu' : 'kết quả chạy'}: ${label}`}
          aria-haspopup="menu"
          aria-expanded={openDetailDropdown === target}
          title={title}
          onClick={event => handleDetailDropdownToggle(
            target, event.currentTarget, DETAIL_POPOVER_MIN_WIDTH, getDetailOptionPopoverHeight(options.length)
          )}
        >
          <ArrowUpDown size={14} /><span>{label}</span><ChevronDown size={14} />
        </button>
        {openDetailDropdown === target && detailPopoverPosition && (
          <div
            className="report-filter-popover detail-filter-popover"
            style={{
              top: detailPopoverPosition.top ?? 'auto',
              bottom: detailPopoverPosition.bottom ?? 'auto',
              left: detailPopoverPosition.left,
              width: detailPopoverPosition.width
            }}
            role="menu"
            aria-label="Thứ tự sắp xếp"
          >
            <div className="report-option-list">
              {options.map(option => (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={value === option.value}
                  className={`report-option-button ${value === option.value ? 'selected' : ''}`}
                  onClick={() => {
                    if (inputData) {
                      setInputDataSort(option.value)
                      setInputDataPage(1)
                    } else if (merged) {
                      setMergedResultSort(option.value)
                    } else if (option.value === 'created_desc' || option.value === 'created_asc') {
                      setActionDetailSort(option.value)
                      setActionDetailPage(1)
                    }
                    closeDetailDropdown()
                  }}
                >
                  <span>{option.label}</span>
                  {value === option.value && <Check size={14} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }

  const renderDetailFilters = (
    timeDropdown: DetailFilterDropdown,
    statusDropdown: DetailFilterDropdown,
    filters: DetailFilterState,
    onTimePresetChange: (value: DetailTimePreset) => void,
    onDateFromChange: (value: string) => void,
    onDateToChange: (value: string) => void,
    statusOptions: CampaignFilterOption[],
    onStatusChange: (value: string) => void,
    additionalFilter?: ReactNode
  ) => (
    <div className="detail-filter-controls">
      <div className="report-dropdown-field detail-filter-dropdown-field detail-filter-range-field">
        <span>Khoảng thời gian</span>
        <button
          type="button"
          className={`report-filter-button detail-filter-button ${openDetailDropdown === timeDropdown ? 'active' : ''}`}
          onClick={event => handleDetailDropdownToggle(
            timeDropdown,
            event.currentTarget,
            260,
            DETAIL_TIME_POPOVER_HEIGHT
          )}
        >
          <strong>{getDetailRangeLabel(filters)}</strong>
          <ChevronDown size={14} />
        </button>
        {openDetailDropdown === timeDropdown && detailPopoverPosition && (
          <div
            className="report-filter-popover detail-filter-popover"
            style={{
              top: detailPopoverPosition.top ?? 'auto',
              bottom: detailPopoverPosition.bottom ?? 'auto',
              left: detailPopoverPosition.left,
              width: detailPopoverPosition.width
            }}
          >
            <div className="report-option-list">
              {DETAIL_TIME_PRESETS.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={`report-option-button ${filters.timePreset === option.value ? 'selected' : ''}`}
                  onClick={event => {
                    const anchor = event.currentTarget.closest('.detail-filter-dropdown-field')?.querySelector('.detail-filter-button')
                    if (anchor instanceof HTMLElement) {
                      setDetailPopoverPosition(getDetailPopoverPosition(
                        anchor,
                        260,
                        DETAIL_TIME_POPOVER_HEIGHT
                      ))
                    }
                    onTimePresetChange(option.value)
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {filters.timePreset === 'custom' && (
              <div className="report-date-grid">
                <label>
                  <span>Từ ngày</span>
                  <input
                    type="date"
                    value={filters.dateFrom}
                    onChange={event => onDateFromChange(event.target.value)}
                  />
                </label>
                <label>
                  <span>Đến ngày</span>
                  <input
                    type="date"
                    value={filters.dateTo}
                    onChange={event => onDateToChange(event.target.value)}
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="report-dropdown-field detail-filter-dropdown-field detail-filter-status-field">
        <span>Trạng thái</span>
        <button
          type="button"
          className={`report-filter-button detail-filter-button ${openDetailDropdown === statusDropdown ? 'active' : ''}`}
          onClick={event => handleDetailDropdownToggle(
            statusDropdown,
            event.currentTarget,
            DETAIL_POPOVER_MIN_WIDTH,
            getDetailOptionPopoverHeight(statusOptions.length + 1)
          )}
        >
          <strong>{getDetailStatusFilterLabel(statusOptions, filters.status)}</strong>
          <ChevronDown size={14} />
        </button>
        {openDetailDropdown === statusDropdown && detailPopoverPosition && (
          <div
            className="report-filter-popover detail-filter-popover"
            style={{
              top: detailPopoverPosition.top ?? 'auto',
              bottom: detailPopoverPosition.bottom ?? 'auto',
              left: detailPopoverPosition.left,
              width: detailPopoverPosition.width
            }}
          >
            <div className="report-option-list">
              <button
                type="button"
                className={`report-option-button ${!filters.status ? 'selected' : ''}`}
                onClick={() => {
                  onStatusChange('')
                  closeDetailDropdown()
                }}
              >
                Tất cả
              </button>
              {statusOptions.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={`report-option-button ${filters.status === option.value ? 'selected' : ''}`}
                  onClick={() => {
                    onStatusChange(option.value)
                    closeDetailDropdown()
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {additionalFilter}
    </div>
  )

  const renderMultiSelectFilter = (
    key: CampaignFilterDropdown,
    label: string,
    options: CampaignFilterOption[],
    values: string[],
    onToggle: (value: string) => void,
    onClear: () => void,
    wide = false
  ) => {
    const isOpen = openFilterDropdown === key
    const triggerLabel = getMultiSelectLabel(options, values)

    return (
      <div className={`campaign-filter-field campaign-filter-multiselect campaign-filter-${key} ${wide ? 'is-wide' : ''}`}>
        <div className="campaign-multi-select">
          <button
            type="button"
            className={`campaign-multi-select-trigger ${isOpen ? 'is-open' : ''} ${values.length > 0 ? 'has-value' : ''}`}
            data-campaign-filter={key}
            onClick={() => setOpenFilterDropdown(prev => prev === key ? null : key)}
            aria-expanded={isOpen}
            title={`${label}: ${triggerLabel}`}
          >
            <span className="campaign-filter-icon" aria-hidden="true">{renderCampaignFilterIcon(key)}</span>
            <span className="campaign-filter-trigger-copy">
              <span className="campaign-filter-trigger-label">{label}</span>
              {values.length > 0 && <strong>{triggerLabel}</strong>}
            </span>
            <ChevronDown size={12} />
          </button>

          {isOpen && filterPopoverPosition && (
            <div className="campaign-filter-menu" style={campaignFilterPopoverStyle}>
              <button
                type="button"
                className={`campaign-filter-option ${values.length === 0 ? 'selected' : ''}`}
                onClick={onClear}
              >
                <span className="campaign-filter-option-check">
                  {values.length === 0 && <Check size={12} />}
                </span>
                <span className="campaign-filter-option-label">Tất cả</span>
              </button>

              {options.length > 0 && <div className="campaign-filter-menu-divider" />}

              {options.map(option => {
                const selected = values.includes(option.value)
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`campaign-filter-option ${selected ? 'selected' : ''}`}
                    onClick={() => onToggle(option.value)}
                    title={option.label}
                  >
                    <span className="campaign-filter-option-check">
                      {selected && <Check size={12} />}
                    </span>
                    <span className="campaign-filter-option-label">{option.label}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )
  }

  // Việc chọn trong bảng lệnh Ctrl K cho một chiến dịch: làm bằng đúng nút trên dòng (tạm dừng / chạy tiếp có Hoàn tác).
  const paletteRequest = useCommandPaletteStore(state => state.campaignRequest)
  useEffect(() => {
    if (!paletteRequest) return
    useCommandPaletteStore.getState().clearCampaignRequest(paletteRequest.seq)
    const campaign = campaigns.find(item => item.id === paletteRequest.campaignId)
    if (!campaign) return
    if (paletteRequest.verb === 'pause') { void pauseFromRow(campaign); return }
    if (paletteRequest.verb === 'resume') { void resumeFromRow(campaign); return }
    if (paletteRequest.verb === 'edit') { if (canEditCampaign(campaign.status)) void handleEdit(campaign); return }
    if (paletteRequest.verb === 'clone') { void handleClone(campaign); return }
    setAccountInfoAccountId(campaign.accountId ?? null)
    setSelectedCampaignId(campaign.id)
    setDetailTab(openTab)
    setDetailDockOpen(true)
    window.requestAnimationFrame(() => document.querySelector(`[data-campaign-id="${campaign.id}"]`)?.scrollIntoView({ block: 'nearest' }))
  }, [paletteRequest]) // eslint-disable-line react-hooks/exhaustive-deps

  const openCreateForm = (view: 'quick' | 'full' = 'full') => {
    setEditingCampaign(null)
    setCloneFromId(undefined)
    setCampaignFormInitialActionId(undefined)
    setCampaignFormInitialDetails(undefined)
    setCampaignFormView(view)
    setCampaignFormKey(key => key + 1)
    setShowForm(true)
  }

  // ----- Phần dùng chung của hai giao diện -----
  const selectAllCheckbox = (
    <input
      className="campaign-list-select-checkbox"
      aria-label="Chọn tất cả chiến dịch"
      type="checkbox"
      checked={!showCampaignTableLoading && allFilteredSelected}
      disabled={campaignSelectionBlocked || selectionLoading || bulkActionLoading || filteredCampaigns.length === 0}
      ref={el => { if (el) el.indeterminate = !showCampaignTableLoading && selectedIds.size > 0 && !allFilteredSelected }}
      onChange={toggleSelectAll}
    />
  )
  const campaignPager = (
    <div className="campaign-filter-pager" aria-label="Phân trang chiến dịch">
      <span aria-live="polite">
        {campaignPage?.total ?? 0} chiến dịch{(campaignPage?.total ?? 0) > (campaignPage?.campaignTotal ?? 0) ? ' / bản nháp' : ''} · {campaignPageNumber}/{Math.max(1, Math.ceil((campaignPage?.total || 0) / 100))}
        {selectionLoading ? ' · Đang đọc lựa chọn...' : ''}
      </span>
      <button type="button" className="btn btn-ghost btn-icon" aria-label="Trang chiến dịch trước" disabled={showCampaignTableLoading || campaignPageNumber <= 1 || bulkActionLoading} onClick={() => setCampaignPageNumber(page => page - 1)}><ChevronLeft size={14} /></button>
      <button type="button" className="btn btn-ghost btn-icon" aria-label="Trang chiến dịch sau" disabled={showCampaignTableLoading || !!campaignPageError || campaignPageNumber >= Math.ceil((campaignPage?.total || 0) / 100) || bulkActionLoading} onClick={() => setCampaignPageNumber(page => page + 1)}><ChevronRight size={14} /></button>
    </div>
  )
  const campaignFilterPanel = (
    <div className="campaign-list-filter-panel" ref={filterPanelRef}>
      <div className="campaign-filter-row campaign-filter-compact-row">
        {!isNewLayout && <div className="campaign-filter-selection">{selectAllCheckbox}</div>}
        <div className="report-dropdown-field campaign-filter-sort">
          <button
            type="button"
            data-campaign-filter="sort"
            className={`report-filter-button campaign-filter-inline-button ${openFilterDropdown === 'sort' ? 'active' : ''} ${effectiveCampaignSort.by !== 'default' ? 'has-value' : ''}`}
            onClick={() => setOpenFilterDropdown(prev => prev === 'sort' ? null : 'sort')}
            aria-expanded={openFilterDropdown === 'sort'}
            aria-label={`${CAMPAIGN_LIST_SORT_TEXT.sort}: ${campaignSortColumn.label}`}
            disabled={!campaignSortSupported}
            title={campaignSortSupported ? undefined : CAMPAIGN_LIST_SORT_TEXT.serverOutdated}
          >
            <span className="campaign-filter-icon" aria-hidden="true"><ArrowUpDown size={12} /></span>
            <span className="campaign-filter-trigger-copy">
              <span className="campaign-filter-trigger-label">{CAMPAIGN_LIST_SORT_TEXT.sort}</span>
              <strong>{campaignSortColumn.label}</strong>
            </span>
            <ChevronDown size={12} />
          </button>
          {openFilterDropdown === 'sort' && filterPopoverPosition && (
            <div className="report-filter-popover campaign-sort-filter-popover" style={campaignFilterPopoverStyle} role="dialog" aria-label="Sắp xếp chiến dịch">
              <div className="report-option-list">
                {CAMPAIGN_LIST_SORT_OPTIONS.map(option => (
                  <button
                    key={option.by}
                    type="button"
                    aria-pressed={campaignSort.by === option.by}
                    className={`report-option-button ${campaignSort.by === option.by ? 'selected' : ''}`}
                    onClick={() => handleCampaignSortChange(option.by)}
                  >
                    {campaignSort.by === option.by ? <Check size={13} aria-hidden="true" /> : <span className="campaign-sort-check-space" aria-hidden="true" />}
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {effectiveCampaignSort.by !== 'default' && (
          <button
            type="button"
            className="report-filter-button campaign-filter-inline-button campaign-sort-dir-button"
            aria-label={CAMPAIGN_LIST_SORT_TEXT.flip}
            title={CAMPAIGN_LIST_SORT_TEXT.flip}
            onClick={() => setCampaignSort({ by: campaignSort.by, dir: campaignSort.dir === 'asc' ? 'desc' : 'asc' })}
          >
            {campaignSort.dir === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}
            <span>{campaignSortDirLabel(campaignSort)}</span>
          </button>
        )}
        <div className="campaign-filter-field campaign-filter-search-field">
          <div className="campaign-filter-search-box">
            <Search size={13} />
            <input
              value={campaignNameSearch}
              onChange={event => setCampaignNameSearch(event.target.value)}
              placeholder="Tìm chiến dịch"
              aria-label="Tìm chiến dịch"
            />
          </div>
        </div>
        <div className="report-dropdown-field campaign-filter-time-preset">
          <button
            type="button"
            data-campaign-filter="time"
            className={`report-filter-button campaign-filter-inline-button ${openFilterDropdown === 'time' ? 'active' : ''} ${timePreset !== 'all' ? 'has-value' : ''}`}
            onClick={() => setOpenFilterDropdown(prev => prev === 'time' ? null : 'time')}
            aria-expanded={openFilterDropdown === 'time'}
            title={`Thời gian: ${campaignSortColumn.column} · ${campaignRangeLabel}`}
          >
            <span className="campaign-filter-icon" aria-hidden="true">{renderCampaignFilterIcon('time')}</span>
            <span className="campaign-filter-trigger-copy">
              <span className="campaign-filter-trigger-label">Thời gian</span>
              {timePreset !== 'all' && <strong>{campaignSortColumn.column} · {campaignRangeLabel}</strong>}
            </span>
            <ChevronDown size={12} />
          </button>
          {openFilterDropdown === 'time' && filterPopoverPosition && (
            <div className="report-filter-popover campaign-time-filter-popover" style={campaignFilterPopoverStyle}>
              <div className="campaign-time-filter-column">{CAMPAIGN_LIST_SORT_TEXT.filterBy} <strong>{campaignSortColumn.column}</strong></div>
              <div className="report-option-list">
                {CAMPAIGN_TIME_PRESETS.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    className={`report-option-button ${timePreset === option.value ? 'selected' : ''}`}
                    onClick={() => handleTimePresetChange(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {timePreset === 'custom' && (
                <div className="report-date-grid">
                  <label>
                    <span>Từ ngày</span>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={event => setDateFrom(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>Đến ngày</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={event => setDateTo(event.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </div>
        {renderMultiSelectFilter(
          'status',
          'Trạng thái',
          CAMPAIGN_STATUS_FILTER_OPTIONS,
          statusFilters,
          value => setStatusFilters(prev => toggleStringValue(prev, value)),
          () => setStatusFilters([])
        )}
        {renderMultiSelectFilter(
          'account',
          'Tài khoản',
          accountFilterOptions,
          accountFilters,
          value => setAccountFilters(prev => toggleStringValue(prev, value)),
          () => setAccountFilters([])
        )}
        {renderMultiSelectFilter(
          'platform',
          'Nền tảng',
          campaignPlatformOptions,
          platformFilters,
          value => setPlatformFilters(prev => toggleStringValue(prev, value)),
          () => setPlatformFilters([])
        )}
        {renderMultiSelectFilter(
          'action',
          'Loại',
          actionFilterOptions,
          actionFilters,
          value => setActionFilters(prev => toggleStringValue(prev, value)),
          () => setActionFilters([]),
          true
        )}
        {!isNewLayout && campaignPager}
      </div>
    </div>
  )
  const classicHeader = (
    <div className="campaign-panel-header campaign-list-header">
      <span className="campaign-panel-title">Chiến dịch <span className="campaign-list-count">{campaignPage?.total ?? 0}</span></span>
      <div style={{ display: 'flex', gap: 4 }}>
        {canManageCampaignActions && (
          <button className="btn btn-ghost btn-icon" onClick={() => setShowActionManager(true)} title="Quản lý Hành động">
            <Settings2 size={14} />
          </button>
        )}
        <button
          className="btn btn-ghost btn-icon"
          onClick={handleReloadCampaigns}
          disabled={showCampaignTableLoading}
          title="Làm mới"
        >
          <RefreshCw size={14} />
        </button>
        <button
          className="btn btn-primary btn-sm"
          onClick={() => openCreateForm('full')}
          title="Thêm chiến dịch"
        >
          <Plus size={14} />
          <span>Thêm chiến dịch</span>
        </button>
        <button className="btn btn-secondary btn-sm" onClick={() => setShowAgentForm(true)} title="Thêm bằng Agent">
          <Sparkles size={14} /><span>Thêm bằng Agent</span>
        </button>
        {webPostEnabled ? (
          <ListingEntryMenu onManual={() => setListingForm({ campaign: null, clone: false })}
            onSource={() => setListingSourceForm({ campaignId: null, cloneFrom: null })} />
        ) : null}
      </div>
    </div>
  )

  /** Trạng thái nhận data từ Nhóm data của một chiến dịch (cột Nhóm data, menu thao tác, mục Tổng quan). */
  function describeDataGroupSource(campaign: CampaignListItem) {
    const usesDataGroup = campaign.dataTargetSourceMode === 'data_group'
    const status = usesDataGroup ? getCampaignDataGroupSourceStatus(campaign) : undefined
    const stopped = status === 'stopped'
    const loading = status === 'loading'
    const baselining = status === 'baselining'
    const receiving = status === 'active' || baselining
    const blockReason = stopped ? getCampaignDataGroupReactivateBlockReason(campaign) : null
    const name = campaign.dataGroupName?.trim() || 'Nhóm data'
    return {
      usesDataGroup, stopped, loading, baselining, failed: status === 'error', blockReason,
      toggleDisabled: loading || baselining || !!blockReason,
      badgeLabel: stopped ? 'Dừng nhận' : receiving ? 'Đang nhận' : loading ? 'Đang xử lý' : 'Không xác định',
      badgeClass: stopped ? 'is-stopped' : receiving ? 'is-active' : loading ? 'is-loading' : 'is-error',
      name, title: campaign.dataGroupIsDelete ? `${name}\nNhóm đã xoá` : name
    }
  }

  const campaignPlatformOf = (campaign: CampaignListItem) => normalizeCampaignPlatform(actionById.get(campaign.actionId)?.flatformType)
    || normalizeCampaignPlatform(accountById.get(campaign.accountId)?.flatformType)
    || inferCampaignPlatformFromActionId(campaign.actionId)
  const aiProjectsOf = (campaign: CampaignListItem): AiChatProject[] => {
    if (!aiChatAgents) return NO_AI_PROJECTS
    // Giữ nguyên mảng theo loại chiến dịch để dòng (memo) không phải vẽ lại mỗi lần trang vẽ.
    const cache = aiProjectsCacheRef.current.agents === aiChatAgents ? aiProjectsCacheRef.current : (aiProjectsCacheRef.current = { agents: aiChatAgents, byAction: new Map() })
    let projects = cache.byAction.get(campaign.actionId)
    if (!projects) {
      projects = aiChatProjectsForCampaign(aiChatAgents, AI_CHAT_DESKTOP_GROUP, { platform: campaign.actionId.split('_')[0], actionId: campaign.actionId })
      cache.byAction.set(campaign.actionId, projects)
    }
    return projects
  }
  const aiStateOf = (campaign: CampaignListItem, projects: AiChatProject[]): 'pending' | 'unread' | null => {
    const threads = aiChatAttentionState.items.filter(thread => thread.campaignId === campaign.id && projects.some(project => project.id === thread.projectId))
    return threads.some(thread => thread.pending) ? 'pending' : threads.some(thread => thread.unread) ? 'unread' : null
  }

  /** Menu thao tác của một chiến dịch: xem / sửa, data, hỏi vì sao, tài khoản, xoá. */
  const campaignMenuGroups = (campaign: CampaignListItem): CampaignMenuGroup[] => {
    const account = accountById.get(campaign.accountId)
    const accountLabel = campaign.accountName || account?.name || ''
    const editable = canEditCampaign(campaign.status)
    const lockedTitle = 'Chiến dịch đã hoàn thành, không sửa được nữa. Nhân bản để chạy lại.'
    const source = describeDataGroupSource(campaign)
    const pick = (run: () => void) => () => { closeCampaignActionMenu(); run() }
    const checking = pendingReasons.checkingId !== null
    const aiProjects = isNewLayout ? aiProjectsOf(campaign) : []
    return [
      { key: 'run', items: [
        canPauseCampaign(campaign.status) && { key: 'pause', label: 'Tạm dừng', icon: <Pause size={14} />, onSelect: pick(() => void pauseFromRow(campaign)) },
        canResumeCampaign(campaign.status) && { key: 'resume', label: 'Chạy tiếp', icon: <Play size={14} />, onSelect: pick(() => void resumeFromRow(campaign)) },
        canSetRunPriority(campaign) && { key: 'runPriority', label: RUN_PRIORITY_MENU, icon: <ArrowUpDown size={14} />, onSelect: pick(() => setPriorityCampaign(campaign)) }
      ] },
      { key: 'edit', items: [
        { key: 'view', label: 'Xem chiến dịch', icon: <Eye size={14} />, onSelect: pick(() => void handleView(campaign)) },
        { key: 'edit', label: 'Sửa', icon: <Edit3 size={14} />, disabled: !editable, title: editable ? undefined : lockedTitle, onSelect: pick(() => void handleEdit(campaign)) },
        { key: 'clone', label: 'Nhân bản', icon: <Copy size={14} />, onSelect: pick(() => void handleClone(campaign)) },
        { key: 'copyId', label: 'Chép mã chiến dịch', icon: <Hash size={14} />, title: `Mã ${campaign.id}, gửi cho hỗ trợ khi cần`, onSelect: () => void handleCopyCampaignId(campaign.id) }
      ] },
      { key: 'data', items: [
        !source.usesDataGroup && { key: 'addData', label: 'Thêm data', icon: <Plus size={14} />, onSelect: pick(() => void handleOpenAddDataToCurrentCampaignModal(campaign)) },
        source.usesDataGroup && {
          key: 'dataGroup',
          label: source.loading ? 'Đang tải nguồn data…' : source.failed ? 'Thử tải lại trạng thái nguồn data' : source.stopped ? 'Nhận lại data mới từ nhóm' : 'Dừng nhận data mới từ nhóm',
          icon: source.failed ? <RefreshCw size={14} /> : source.stopped ? <Play size={14} /> : <Pause size={14} />,
          disabled: source.toggleDisabled,
          title: source.blockReason || (source.failed ? 'Thử tải lại trạng thái nhận data từ nhóm' : source.baselining ? 'Nhóm data đang nạp dữ liệu ban đầu' : undefined),
          onSelect: event => void handleToggleCampaignDataGroupSource(campaign, event)
        },
        sheetSyncList.items.get(campaign.id)?.isEnabled && { key: 'sheetSync', label: 'Tắt đồng bộ Google Sheet', icon: <RefreshCw size={14} />, onSelect: () => handleStopCampaignSheetSync(campaign) },
        { key: 'limits', label: 'Sửa giới hạn gửi', icon: <SlidersHorizontal size={14} />, disabled: !editable, title: editable ? undefined : lockedTitle, onSelect: pick(() => void handleOpenLimitUpdate(campaign)) },
        { key: 'content', label: 'Sửa nội dung và ảnh', icon: <FileText size={14} />, disabled: !editable, title: editable ? undefined : lockedTitle, onSelect: pick(() => void handleOpenContentMediaUpdate(campaign)) }
      ] },
      { key: 'ask', items: [
        canCheckCampaignPendingReason(campaign) && { key: 'why', label: 'Vì sao chưa chạy?', icon: <Search size={14} />, disabled: checking, onSelect: pick(() => void pendingReasons.check(campaign)) },
        ...aiProjects.map(project => ({ key: `ask:${project.id}`, label: aiProjects.length > 1 ? project.name : 'Hỏi đáp về chiến dịch', icon: <Sparkles size={14} />, onSelect: pick(() => handleAskAiAgent(campaign, project)) })),
        { key: 'report', label: 'Báo cáo chi tiết', icon: <Layers size={14} />, onSelect: pick(() => { setReportOpenRevision(value => value + 1); openCampaignDetailTab(campaign, 'report') }) },
        { key: 'runLog', label: 'Lịch sử chạy', icon: <History size={14} />, onSelect: pick(() => openCampaignDetailTab(campaign, 'runLog')) }
      ] },
      { key: 'account', heading: accountLabel ? `Tài khoản ${accountLabel}` : 'Tài khoản', items: [
        campaignPlatformOf(campaign) === 'zalo' && { key: 'zaloLogin', label: 'Đăng nhập lại Zalo', icon: <LogIn size={14} />, onSelect: () => void handleZaloLogin(campaign, account) },
        { key: 'accountInfo', label: 'Thông tin tài khoản', icon: <Info size={14} />, onSelect: pick(() => openCampaignDetailTab(campaign, 'accountInfo')) },
        { key: 'accountLimits', label: 'Giới hạn của tài khoản', icon: <ListTodo size={14} />, onSelect: pick(() => {
          if (!account) { showAlert('Chưa tải được tài khoản. Vui lòng kiểm tra lại.', 'info'); return }
          setCampaignAccountActions({ account, campaign })
        }) }
      ] },
      { key: 'delete', items: [
        { key: 'delete', label: 'Xoá chiến dịch', icon: <Trash2 size={14} />, danger: true, disabled: !canDeleteCampaign(campaign.status),
          title: canDeleteCampaign(campaign.status) ? undefined : 'Chiến dịch đang chạy nên chưa xoá được. Bấm Tạm dừng, chờ dừng xong rồi xoá.', onSelect: pick(() => handleDelete(campaign)) }
      ] }
    ]
  }
  const menuCampaign = openCampaignActionMenuId ? campaigns.find(campaign => campaign.id === openCampaignActionMenuId) : undefined
  const campaignActionMenu = menuCampaign && campaignActionMenuPosition
    ? <CampaignActionMenu ref={campaignActionMenuRef} groups={campaignMenuGroups(menuCampaign)} style={campaignActionMenuPosition} onClose={closeCampaignActionMenu} openedByKeyboard={campaignActionMenuByKeyboardRef.current} />
    : null

  /** Các tab chi tiết theo chiến dịch đang chọn; giao diện cũ xếp một hàng, giao diện mới gom năm nhóm. */
  const detailTabItems: DetailTabItem[] = []
  if (selectedCampaignSummary) {
    detailTabItems.push({ key: 'overview', group: 'overview', label: 'Tổng quan' }, { key: 'info', group: 'overview', label: 'Thông tin', short: 'Cài đặt' })
  }
  detailTabItems.push({ key: 'accountInfo', group: 'overview', label: 'Tài khoản' })
  if (selectedCampaignSummary) {
    const actionCount = accountActionsCount?.campaignId === selectedCampaignSummary.id && accountActionsCount.count !== null ? ` (${accountActionsCount.count})` : ''
    detailTabItems.push({ key: 'accountActions', group: 'overview', label: `Hành động${actionCount}`, short: 'Giới hạn' })
  }
  if (randomRunAccount) detailTabItems.push({ key: 'randomRun', group: 'overview', label: 'Chạy ngẫu nhiên' })
  if (selectedCampaignSummary) {
    detailTabItems.push(
      { key: 'data', group: 'data', label: `Data ban đầu (${campaignInputDataTotal})`, onHover: () => prefetchDetailTab('data') },
      { key: 'actions', group: 'results', label: `Kết quả chạy (${campaignDetailPageTotal})`, onHover: () => prefetchDetailTab('actions'), onSelect: () => {
        // Đổi sang tab này thì effect tự đọc trang kết quả; bấm lại đúng tab đang mở mới là "Tải lại".
        if (!selectedCampaignId) return
        if (detailTab === 'actions') handleLoadCampaignDetails()
        else resultActions.reload()
      } },
      { key: 'report', group: 'results', label: 'Báo cáo' }
    )
    if (selectedListingSite) detailTabItems.push({ key: 'listingPost', group: 'content', label: LISTING_CAMPAIGN_LIST_TEXT.tab })
    if (supportsContentPreview) detailTabItems.push({ key: 'contentPreview', group: 'content', label: `Preview nội dung${selectedContentPreview ? ` (${selectedContentPreview.items.length})` : ''}`, short: 'Xem trước nội dung' })
    detailTabItems.push(
      { key: 'automation', group: 'overview', label: `Tự động hóa (${relatedAutomations.length})`, onSelect: () => setAutomationDetailRefreshRevision(value => value + 1) },
      { key: 'automationActivation', group: 'results', label: `Lịch sử kích hoạt TĐH (${relatedAutomationExecutionOverallTotal})`, short: `Lần tự động hóa đã chạy (${relatedAutomationExecutionOverallTotal})`, onSelect: () => setAutomationDetailRefreshRevision(value => value + 1) }
    )
    if (isSelectedEmailClickTrackingCampaign) detailTabItems.push({ key: 'emailLinks', group: 'results', label: 'Link email', onSelect: () => { if (selectedCampaignId) loadEmailCampaignLinkTrackings(selectedCampaignId) } })
    if (isSelectedFindDataCampaign || isSelectedWebFindDataCampaign || isSelectedTiktokCollectCampaign || isSelectedTiktokSearchCampaign) detailTabItems.push({
      key: 'foundData', group: 'data',
      label: `Data tìm được (${isSelectedWebFindDataCampaign ? webFoundRecords.length : isSelectedTiktokCollectCampaign ? tiktokFoundOwners.length
        : isSelectedTiktokSearchCampaign ? tiktokSearchFound.length : foundDataItems.length})`,
      onSelect: () => { if (selectedCampaignId) loadCampaignDetails(selectedCampaignId) }
    })
    if (linkedFindDataSourceCampaignIds.length > 0) detailTabItems.push({ key: 'findDataCampaigns', group: 'data', label: `Chiến dịch tìm data (${linkedFindDataSourceCampaignIds.length})` })
    if (linkedFindDataTargetCampaignIds.length > 0) detailTabItems.push({ key: 'sourceCampaigns', group: 'data', label: `Chiến dịch nguồn (${linkedFindDataTargetCampaignIds.length})` })
    detailTabItems.push({ key: 'runLog', group: 'log', label: `Lịch sử chạy${selectedCampaignLog ? ` (${runLogEntries.length})` : ''}` })
    if (isSelectedFindDataCampaign) detailTabItems.push({ key: 'findDataLog', group: 'log', label: `Log tìm data (${findDataLogRows.length})` })
    if (isSelectedCommentSeedingFeedCampaign) detailTabItems.push({ key: 'postSearchLog', group: 'log', label: `${postSearchLogLabel} (${postSearchLogRows.length})` })
  }
  const selectDetailTab = (item: DetailTabItem) => { setDetailTab(item.key); item.onSelect?.() }

  // ----- Giao diện mới -----
  const detailPaneReady = isNewLayout && (!!selectedCampaignSummary || (detailTab === 'accountInfo' && !!accountInfoAccount) || (detailTab === 'randomRun' && !!randomRunAccount))
  const detailPaneShown = detailPaneReady && detailDockOpen
  // Chọn chiến dịch làm khung chi tiết mở ra hoặc rộng ra: danh sách hẹp lại (có khi thành thẻ cao hơn) nên dòng vừa chọn có thể bị đẩy
  // khỏi tầm nhìn. Đưa dòng đó vào lại, chỉ khi chiến dịch đang hiện chi tiết đổi; dòng đang thấy trọn thì không cuộn. Chỉ cuộn danh sách:
  // scrollIntoView cuộn cả các khung cha (kể cả khung gốc của app, overflow hidden), làm cả trang dịch lên.
  // Dải trạng thái hẹp hơn các mục (khung tài khoản và khung bên phải cùng mở): cuộn ngang được bằng con lăn, có nút mũi tên ở phía
  // còn mục bị khuất, bấm mục bị khuất một phần thì cuộn cho hiện trọn. Thanh cuộn của dải vẫn ẩn.
  const [statusTabsEl, setStatusTabsEl] = useState<HTMLDivElement | null>(null)
  // Thiếu chỗ thì luôn hiện cả hai nút (nút ở đầu / cuối dải thì mờ), để bề rộng dải không đổi khi cuộn.
  const [statusTabsMore, setStatusTabsMore] = useState({ overflow: false, left: false, right: false })
  const hasDraftTab = campaignDrafts.items.length > 0
  useEffect(() => {
    const el = statusTabsEl
    if (!el) return
    const update = () => {
      const overflow = el.scrollWidth > el.clientWidth + 1
      const left = overflow && el.scrollLeft > 1, right = overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setStatusTabsMore(prev => prev.overflow === overflow && prev.left === left && prev.right === right ? prev : { overflow, left, right })
    }
    const wheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      event.preventDefault()
      el.scrollLeft += event.deltaY
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    Array.from(el.children).forEach(child => observer.observe(child))
    el.addEventListener('scroll', update, { passive: true })
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { observer.disconnect(); el.removeEventListener('scroll', update); el.removeEventListener('wheel', wheel) }
  }, [statusTabsEl, hasDraftTab])
  const scrollStatusTabs = (direction: 1 | -1) => statusTabsEl?.scrollBy({ left: direction * Math.max(80, statusTabsEl.clientWidth * 0.6), behavior: 'smooth' })
  const revealStatusTab = (tab: HTMLElement) => {
    const strip = tab.parentElement
    if (!strip) return
    const view = strip.getBoundingClientRect(), box = tab.getBoundingClientRect()
    if (box.left < view.left) strip.scrollBy({ left: box.left - view.left - 24, behavior: 'smooth' })
    else if (box.right > view.right) strip.scrollBy({ left: box.right - view.right + 24, behavior: 'smooth' })
  }
  const shownSelectionRef = useRef<number | null>(null)
  /** Cuộn danh sách vừa đủ để dòng của chiến dịch hiện trọn; trả false khi danh sách chưa có dòng đó. */
  const revealCampaignRow = (id: number): boolean => {
    const scroller = document.querySelector<HTMLElement>('.campaign-table-scroll')
    const row = scroller?.querySelector<HTMLElement>(`[data-campaign-id="${id}"]`)
    if (!scroller || !row) return false
    const view = scroller.getBoundingClientRect(), box = row.getBoundingClientRect()
    if (box.top < view.top) scroller.scrollTop -= view.top - box.top
    else if (box.bottom > view.bottom) scroller.scrollTop += Math.min(box.bottom - view.bottom, box.top - view.top)
    return true
  }
  // Dòng chiến dịch dùng content-visibility: auto. Danh sách vừa vẽ lại thì các dòng chưa đo đều tạm cao 92px, tới lần vẽ sau mới có
  // chiều cao thật và đẩy dòng đang xem đi. Nên kiểm lại thêm vài khung hình, mỗi lần chỉ cuộn khi dòng chưa hiện trọn.
  const revealCampaignRowSoon = (id: number, onFound?: () => void) => {
    let frames = 0, handle = 0
    const step = () => {
      if (revealCampaignRow(id)) onFound?.()
      if (++frames < 4) handle = window.requestAnimationFrame(step)
    }
    handle = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(handle)
  }
  useEffect(() => {
    const id = detailPaneShown ? selectedCampaignId : null
    if (id === shownSelectionRef.current) return
    shownSelectionRef.current = id
    if (id !== null) revealCampaignRowSoon(id)
  }, [detailPaneShown, selectedCampaignId])
  // "Quay lại chiến dịch …" đổi bộ lọc: danh sách đọc lại xong mới có dòng của chiến dịch đang xem để đưa vào tầm nhìn.
  const [revealSelectionRequest, setRevealSelectionRequest] = useState(0)
  const revealedRequestRef = useRef(0)
  useEffect(() => {
    if (revealSelectionRequest === revealedRequestRef.current || campaignListPending || selectedCampaignId === null) return
    const request = revealSelectionRequest
    return revealCampaignRowSoon(selectedCampaignId, () => { revealedRequestRef.current = request })
  }, [revealSelectionRequest, campaignListPending, campaignDisplayRows, selectedCampaignId])
  const widePane = detailPaneShown && WIDE_DETAIL_TABS.has(detailTab)
  // Chưa kéo lần nào: khung hẹp tự co 380 → 300px để danh sách còn đủ 620px (dòng 4 cột). CSS luôn chừa cho danh sách ít nhất 420px.
  const paneWidth = widePane ? `${Math.max(campaignPaneWidth ?? 380, campaignWidePaneWidth ?? Math.min(760, Math.round(window.innerWidth * 0.46)))}px`
    : campaignPaneWidth !== null ? `${campaignPaneWidth}px` : 'clamp(300px, calc(100% - 628px), 380px)'
  const handlePaneResizeStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    // Bề rộng thật đang hiện (có thể nhỏ hơn số đã lưu khi cửa sổ hẹp), để khung đi theo đúng con trỏ.
    const columns = getComputedStyle(event.currentTarget.closest('.campaign-panel.layout-new')!).gridTemplateColumns.split(' ').map(parseFloat)
    const startWidth = columns[2]
    const room = columns[0] + columns[1] + columns[2] - 428
    const apply = (clientX: number, save: boolean) => {
      const store = useUiLayoutStore.getState()
      const next = clampCampaignPane(Math.min(startWidth + startX - clientX, room))
      if (widePane) store.setCampaignWidePaneWidth(next, save)
      else store.setCampaignPaneWidth(next, save)
    }
    const move = (moveEvent: PointerEvent) => apply(moveEvent.clientX, false)
    const up = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      apply(upEvent.clientX, true)
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const rowViewOf = (campaign: CampaignListItem) => campaignRowView({
    campaign, account: accountById.get(campaign.accountId), note: pendingReasons.displayedNote(campaign),
    limit: limitProgress?.ready && campaign.status !== 'hoàn thành' ? limitProgress.byCampaign.get(campaign.id) : null,
    nextDayStartsAtMs: limitProgress?.nextDayStartsAtMs ?? 0, pending: controlPending[campaign.id] ?? null, nowMs: limitNow
  })
  const campaignMetaText = (campaign: CampaignListItem) => {
    const actionLabel = campaign.actionName || actionById.get(campaign.actionId)?.name || campaign.actionId
    const accountLabel = campaign.accountName || accountById.get(campaign.accountId)?.name
    return [campaignTypeText(campaignPlatformOf(campaign), actionLabel), accountLabel].filter(Boolean).join(' · ')
  }
  const runCampaignMain = (campaign: CampaignListItem, action: CampaignRowMainAction | 'addData') => {
    if (action === 'pause') { void pauseFromRow(campaign); return }
    if (action === 'resume') { void resumeFromRow(campaign); return }
    if (action === 'clone') { void handleClone(campaign); return }
    if (action === 'addData') { void handleOpenAddDataToCurrentCampaignModal(campaign); return }
    if (action !== 'login') return
    const account = accountById.get(campaign.accountId)
    if (account?.flatformType === 'zalo') { void handleZaloLogin(campaign, account); return }
    if (account && onNavigateToBrowser && ['facebook', 'web', 'tiktok'].includes(String(account.flatformType))) { onNavigateToBrowser({ accountId: account.id }); return }
    if (account) onOpenAccountSettings?.(account.id)
    else showAlert('Chưa tải được tài khoản của chiến dịch. Bấm Tải lại danh sách rồi thử lại.', 'info')
  }
  rowActionsRef.current = {
    open: handleRowClick,
    hover: campaign => prefetchCampaignConfig(campaign.id),
    hoverEnd: cancelHoverPrefetch,
    toggleSelect: campaign => toggleSelectOne(campaign.id),
    main: runCampaignMain,
    menu: (campaign, event, fromPointer) => handleCampaignActionMenuToggle(campaign.id, event, fromPointer),
    limits: openCampaignActionsTab,
    ask: handleAskAiAgent,
    askLegacy: (campaign, mode) => handleAskAssistant(campaign, mode)
  }

  const statusTab: CampaignStatusTab | null = attentionOnly ? 'attention' : statusFilters.length === 0 ? 'all'
    : statusFilters.length === 1 ? (statusFilters[0] as CampaignStatusTab) : null
  const pickStatusTab = (key: CampaignStatusTab) => {
    setAttentionOnly(key === 'attention')
    setStatusFilters(key === 'all' || key === 'attention' ? [] : [key])
  }
  // Số trên tab chỉ hiện khi biết chắc: "Tất cả" theo DB; từng trạng thái khi cả danh sách nằm gọn trong một trang.
  const statusCountKey = JSON.stringify({ ...pageFilters, statuses: undefined, sort: undefined })
  if (campaignPage && !campaignQueryPending && !statusFilters.length) {
    const counts: Partial<Record<CampaignStatusTab, number>> = { all: campaignPage.total }
    if (campaignPage.total <= campaignPage.order.length) {
      for (const key of ['đang chạy', 'chờ xử lý', 'tạm dừng', 'hoàn thành'] as const) counts[key] = filteredCampaigns.filter(campaign => campaign.status === key).length
      counts.draft = filteredCampaignDrafts.length
    }
    counts.attention = filteredCampaigns.filter(campaign => attentionIds.has(campaign.id)).length
    statusCountsRef.current = { key: statusCountKey, counts }
  }
  const statusCounts = statusCountsRef.current.key === statusCountKey ? statusCountsRef.current.counts : {}
  const activeFilterCount = [campaignNameSearch.trim() !== '', timePreset !== DEFAULT_CAMPAIGN_TIME_PRESET, statusFilters.length > 1, accountFilters.length > 0, platformFilters.length > 0,
    actionFilters.length > 0, effectiveCampaignSort.by !== 'default'].filter(Boolean).length
  const clearAllFilters = () => {
    setCampaignNameSearch(''); handleTimePresetChange(DEFAULT_CAMPAIGN_TIME_PRESET); setStatusFilters([]); setAccountFilters([]); setPlatformFilters([]); setActionFilters([])
    setCampaignSort(DEFAULT_CAMPAIGN_LIST_SORT)
  }
  const newLayoutTop = isNewLayout ? (
    <div className="campaign-new-top">
      <CampaignTopRow onCreate={() => openCreateForm('full')} onCreateQuick={() => openCreateForm('quick')} onCreateAgent={() => setShowAgentForm(true)}
        onReload={handleReloadCampaigns} reloading={showCampaignTableLoading} onManageActions={canManageCampaignActions ? () => setShowActionManager(true) : undefined}
        listing={webPostEnabled ? { onManual: () => setListingForm({ campaign: null, clone: false }), onSource: () => setListingSourceForm({ campaignId: null, cloneFrom: null }) } : undefined} />
      {renderToday?.(todayActions)}
      {accountStrip}
      <div className="campaign-status-tabs">
        {statusTabsMore.overflow && <button type="button" className="campaign-status-more" aria-label="Xem các mục trạng thái phía trước" title="Xem các mục phía trước" disabled={!statusTabsMore.left} onClick={() => scrollStatusTabs(-1)}><ChevronLeft size={15} aria-hidden="true" /></button>}
        <div role="tablist" aria-label="Lọc theo trạng thái" ref={setStatusTabsEl} className={`${statusTabsMore.left ? 'has-more-left' : ''}${statusTabsMore.right ? ' has-more-right' : ''}`.trim() || undefined}>
          {CAMPAIGN_STATUS_TABS.filter(tab => tab.key !== 'draft' || campaignDrafts.items.length > 0).map(tab => (
            <button key={tab.key} type="button" role="tab" aria-selected={statusTab === tab.key} className={`campaign-status-tab${statusTab === tab.key ? ' is-active' : ''}${tab.key === 'attention' && statusCounts.attention ? ' is-bad' : ''}`}
              title={tab.key === 'attention' ? 'Chiến dịch mất đăng nhập, bị dừng hoặc hết data trong trang đang xem' : undefined} onClick={event => { revealStatusTab(event.currentTarget); pickStatusTab(tab.key) }}>
              {tab.label}{statusCounts[tab.key] !== undefined && <span>{statusCounts[tab.key]}</span>}
            </button>
          ))}
        </div>
        {statusTabsMore.overflow && <button type="button" className="campaign-status-more" aria-label="Xem thêm mục trạng thái" title="Xem thêm mục" disabled={!statusTabsMore.right} onClick={() => scrollStatusTabs(1)}><ChevronRight size={15} aria-hidden="true" /></button>}
        <button type="button" className={`btn btn-ghost btn-sm campaign-filter-toggle${activeFilterCount ? ' has-value' : ''}`} title="Bộ lọc" aria-expanded={showFilters} onClick={() => setShowFilters(value => !value)}>
          <SlidersHorizontal size={13} aria-hidden="true" /> Bộ lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          <span className="campaign-filter-range">{timePreset === 'all' ? 'mọi ngày' : timePreset === 'custom' ? 'khoảng ngày đã chọn' : (CAMPAIGN_TIME_PRESETS.find(option => option.value === timePreset)?.label ?? '').toLowerCase()}</span>
        </button>
        {activeFilterCount > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={clearAllFilters}>Bỏ lọc</button>}
        {(campaignPage?.total ?? 0) > 100 && campaignPager}
      </div>
    </div>
  ) : null

  const renderNewRow = (row: (typeof campaignDisplayRows)[number]): ReactNode => {
    if (row.kind === 'listing-group') {
      const first = row.members[0]
      return (
        <div key={`listing-group:${row.groupId}`} className="listing-group-block" data-testid="listing-group-block">
          <ListingGroupHeader group={row} onEdit={() => { if (first) void handleEdit(first) }} />
          {row.rows.map(renderNewRow)}
        </div>
      )
    }
    if (row.kind === 'draft') {
      const draft = row.item
      return <CampaignDraftListRow key={`draft:${draft.id}`} draft={draft} actionLabel={actionById.get(draft.actionId)?.name || draft.actionId}
        accountLabel={draft.accountIds.map(id => accountById.get(id)?.name || `#${id}`).join(', ')} updatedLabel={formatCompactDateTime(draft.updatedAt)}
        opening={campaignDrafts.opening} onOpen={() => { void campaignDrafts.openDraft(draft.id) }} onDelete={() => campaignDrafts.deleteDraft(draft)} />
    }
    const campaign = row.item
    const view = rowViewOf(campaign)
    const checking = pendingReasons.checkingId === campaign.id
    const fullNote = pendingReasons.displayedNote(campaign) || ''
    const progress = getCampaignInputProgress(campaign)
    const sync = sheetSyncList.items.get(campaign.id)
    const aiProjects = aiProjectsOf(campaign)
    const account = accountById.get(campaign.accountId)
    const platform = campaignPlatformOf(campaign)
    const isSms = platform === 'sms' || account?.flatformType === 'sms'
    const loginStatus = isSms ? '' : (account?.loginStatus || '')
    const loginClass = loginStatus ? getAccountLoginStatusClass(loginStatus) : 'is-muted'
    const limitItem = limitProgress?.ready && campaign.status !== 'hoàn thành' ? limitProgress.byCampaign.get(campaign.id) ?? null : null
    const sortDateValue = campaign[campaignSortDateField(effectiveCampaignSort.by)] || null
    const listingSite = webPostEnabled && isListingPostAction(campaign.actionId) ? getListingSiteByActionId(campaign.actionId) : null
    const actionLabel = campaign.actionName || actionById.get(campaign.actionId)?.name || campaign.actionId
    const platformLabel = PLATFORM_MARK[platform] || ''
    return (
      <CampaignListRow key={campaign.id} campaign={campaign} platformKey={platform} platformLabel={platformLabel}
        actionLabel={platformLabel ? actionLabelWithoutPlatform(actionLabel, platform) : actionLabel}
        onServer={!!account?.isZaloServer && platform === 'zalo'}
        selected={selectedCampaignId === campaign.id && detailPaneShown}
        checked={selectedIds.has(campaign.id)} selectDisabled={campaignSelectionBlocked || selectionLoading || bulkActionLoading}
        statusWord={view.statusWord} statusTone={view.statusTone} statusIcon={view.statusIcon} toggle={view.toggle}
        done={progress.completed} total={progress.total} percent={progress.percentage} updatedLabel={formatCompactDateTime(campaign.updatedAt)}
        hint={checking ? 'Đang kiểm tra vì sao chưa chạy…' : view.hint} hintTone={checking ? 'muted' : view.hintTone}
        hintTitle={[fullNote || view.hint, view.todayText].filter((line, index, lines) => line && lines.indexOf(line) === index).join('\n')}
        limitItem={limitItem} limitNow={limitItem ? limitNow : 0} limitNextDay={limitProgress?.nextDayStartsAtMs ?? 0} limitStale={!!limitProgress?.stale}
        accountName={campaign.accountName || account?.name || '-'}
        secondaryAccountName={campaign.secondaryAccountName || (campaign.secondaryAccountId ? accountById.get(campaign.secondaryAccountId)?.name || `#${campaign.secondaryAccountId}` : '')}
        loginStatus={loginStatus} loginTone={loginClass.replace('is-', '') as CampaignRowLoginTone}
        loginLabel={view.mainAction === 'login' ? view.mainLabel : ''}
        dateLabel={!sortDateValue && effectiveCampaignSort.by === 'last_run' ? CAMPAIGN_LIST_SORT_TEXT.neverRan : formatCompactDateTime(sortDateValue)}
        dateEmpty={!sortDateValue} dateTitle={`${getCampaignListScheduleTypeLabel(campaign.scheduleType)}\n${CAMPAIGN_LIST_SORT_TEXT.schedule}: ${formatCompactDateTime(campaign.schedule)}`}
        scheduleTypeLabel={getCampaignListScheduleTypeLabel(campaign.scheduleType)}
        busy={!!controlPending[campaign.id]} menuOpen={openCampaignActionMenuId === campaign.id}
        aiProjects={aiProjects} chatDot={aiStateOf(campaign, aiProjects)}
        sheetSync={sync ? (sync.status === 'error' || sync.status === 'retry' ? 'error' : 'ok') : null} sheetSyncHours={sync?.everyHours ?? 0}
        runPriority={runPriorityOf(campaign)}
        handlers={rowHandlers}
        extras={listingSite ? (
          <ListingCampaignRowExtras site={listingSite} item={listingIndex.get(campaign.id)} action={listingRowAction(fullNote || null, account?.loginStatus, campaign.status)}
            onEditFee={() => void handleEdit(campaign)} onOpenBrowser={() => openListingBrowser(campaign, listingSite)} onOpenLink={link => openListingBrowser(campaign, listingSite, link)} />
        ) : undefined} />
    )
  }
  const newLayoutTable = isNewLayout ? (
    <div className="campaign-table2">
      <div className="campaign-table2-header">
        <div><label className="campaign-row2-check">{selectAllCheckbox}</label>Chiến dịch</div>
        <div>Trạng thái</div>
        <div title="Số lượt mỗi hành động đã chạy hôm nay so với giới hạn ngày, và số lượt trong khung giờ gần nhất">Giới hạn lượt<small>hôm nay · trong giờ</small></div>
        <div>Hành động</div>
        <div>Tài khoản</div>
        <div>{campaignSortColumn.header}</div>
      </div>
      {showCampaignTableLoading && <div className="campaign-table-loading-row"><RefreshCw size={15} className="spin" /><span>Đang tải danh sách chiến dịch...</span></div>}
      {campaignDisplayRows.map(renderNewRow)}
      {campaignDrafts.loading && <div className="campaign-table-loading-row" role="status"><RefreshCw size={15} className="spin" /><span>Đang tải bản nháp...</span></div>}
      {campaignDrafts.error && <div className="campaign-table-loading-row" role="alert">
        <span>Không tải được bản nháp: {campaignDrafts.error}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={campaignDrafts.refresh}>Thử lại</button>
      </div>}
      {!showCampaignTableLoading && <p className="campaign-table2-hint">Bấm chuột phải vào chiến dịch cũng mở menu thao tác.</p>}
    </div>
  ) : null

  // Mở thông tin của một tài khoản khác lúc còn chọn chiến dịch: khung nói về tài khoản đó, không mang tên và các mục của chiến dịch.
  const accountOnly = isNewLayout && detailTab === 'accountInfo' && !!accountInfoAccount && selectedCampaignSummary?.accountId !== accountInfoAccount.id
  const headCampaign = accountOnly ? null : selectedCampaignSummary
  const newLayoutDetailHeader = detailPaneReady ? (
    <div className="campaign-detail-head">
      <div>
        <strong title={headCampaign?.name ?? accountInfoAccount?.name}>{headCampaign ? headCampaign.name : accountInfoAccount?.name || 'Tài khoản'}</strong>
        <span>{headCampaign ? campaignMetaText(headCampaign) : 'Thông tin tài khoản'}</span>
        {accountOnly && selectedCampaignSummary && (
          <button type="button" className="link-button campaign-detail-back" title={selectedCampaignSummary.name}
            onClick={() => {
              // Trả bộ lọc về như trước lúc bấm đúp tài khoản (lần bấm đầu đã lọc theo tài khoản đó), nếu khách chưa tự đổi bộ lọc sau đó.
              const back = accountInfoReturnRef.current
              accountInfoReturnRef.current = null
              if (back && back.accountId === accountInfoAccount?.id && filterAccountId === back.accountId && back.filterAccountId !== filterAccountId) {
                onRestoreAccountFilter?.(back.filterAccountId)
                setRevealSelectionRequest(value => value + 1)
              }
              setAccountInfoAccountId(selectedCampaignSummary.accountId ?? null); setDetailTab(openTab)
            }}>Quay lại chiến dịch {selectedCampaignSummary.name}</button>
        )}
      </div>
    </div>
  ) : null
  const detailGroup = detailTabItems.find(item => item.key === detailTab)?.group ?? 'overview'
  const detailGroupItems = detailTabItems.filter(item => item.group === detailGroup)
  const newLayoutDetailTabs = isNewLayout && !accountOnly ? (
    <>
      {selectedCampaignSummary && (
        <div className="campaign-detail-groups" role="tablist" aria-label="Chi tiết chiến dịch">
          {DETAIL_GROUPS.map(group => {
            const first = detailTabItems.find(item => item.group === group.key)
            return first && (
              <button key={group.key} type="button" role="tab" aria-selected={detailGroup === group.key} className={detailGroup === group.key ? 'is-active' : ''}
                onMouseEnter={first.onHover} onMouseLeave={first.onHover ? cancelHoverPrefetch : undefined}
                onClick={() => { if (detailGroup !== group.key) selectDetailTab(first) }}>{group.label}</button>
            )
          })}
        </div>
      )}
      {detailGroupItems.length > 1 && (
        <div className="campaign-detail-subtabs">
          {detailGroupItems.map(item => (
            <button key={item.key} type="button" aria-pressed={detailTab === item.key} className={detailTab === item.key ? 'is-active' : ''} onMouseEnter={item.onHover} onMouseLeave={item.onHover ? cancelHoverPrefetch : undefined}
              onClick={() => selectDetailTab(item)}>{item.short || item.label}</button>
          ))}
        </div>
      )}
    </>
  ) : null

  const renderOverview = (campaign: CampaignListItem) => {
    const account = accountById.get(campaign.accountId) ?? null
    const note = pendingReasons.displayedNote(campaign) || null
    const view = rowViewOf(campaign)
    const progress = getCampaignInputProgress(campaign)
    const source = describeDataGroupSource(campaign)
    const editable = canEditCampaign(campaign.status)
    const remaining = Math.max(0, progress.total - progress.completed)
    const repeat = readCampaignRepeat(selectedCampaignConfig?.extraSettings as Record<string, unknown> | undefined)
    const after = [
      repeat.enabled ? `Tự chạy lại sau ${campaignRepeatIntervalLabel(repeat.every ?? 1, repeat.unit ?? 'day')}` : '',
      relatedAutomations.length ? `${relatedAutomations.length} tự động hóa` : ''
    ].filter(Boolean).join(', ') || 'Không làm gì thêm'
    const edit = (part: CampaignOverviewEdit) => {
      if (part === 'data') setDetailTab('data')
      else if (part === 'after') { setDetailTab('automation'); setAutomationDetailRefreshRevision(value => value + 1) }
      else if (part === 'limits') void handleOpenLimitUpdate(campaign)
      else void handleEdit(campaign, part === 'schedule' ? 'schedule' : undefined)
    }
    const login = account?.flatformType === 'sms' ? '' : account?.loginStatus === 'đã đăng nhập' ? 'đang đăng nhập' : account?.loginStatus === 'checkpoint' ? 'cần xác minh' : account?.loginStatus ? 'mất đăng nhập' : ''
    return (
      <CampaignOverviewTab campaign={campaign} config={selectedCampaignConfig ?? null} configFailed={!selectedCampaignConfig && !loadingCampaignConfigIds[campaign.id]}
        account={account} accountLabel={campaign.accountName || account?.name || '—'} accountState={login} view={view} note={note}
        limitItem={limitProgress?.ready ? limitProgress.byCampaign.get(campaign.id) : null}
        dataText={source.usesDataGroup
          ? `Nhóm data "${source.name}", ${source.stopped ? 'đã dừng nhận data mới' : 'đang nhận data mới'}`
          : progress.total > 0 ? `${progress.total} data, còn ${remaining} chưa chạy` : 'Chưa có data'}
        afterText={after} active={isActive && detailPaneShown && detailTab === 'overview'} sessionKey={campaignSourceScope || ''}
        done={progress.completed} total={progress.total} canEdit={editable} onEdit={edit}
        onOpenReport={() => { setReportOpenRevision(value => value + 1); setDetailTab('report') }}
        onOpenLimits={() => setDetailTab('accountActions')}
        onRetryConfig={() => void loadCampaignConfig(campaign.id, { force: true }).catch(() => {})}
        action={(
          <>
            {view.mainUrgent && view.mainAction !== 'none' && <button type="button" className="btn btn-secondary btn-sm" disabled={!!controlPending[campaign.id]} onClick={() => runCampaignMain(campaign, view.mainAction)}>{view.mainLabel}</button>}
            {!note && canCheckCampaignPendingReason(campaign) && (
              <button type="button" className="link-button" disabled={pendingReasons.checkingId !== null} onClick={() => void pendingReasons.check(campaign)}>
                {pendingReasons.checkingId === campaign.id ? 'Đang kiểm tra…' : 'Vì sao chưa chạy?'}
              </button>
            )}
          </>
        )} />
    )
  }

  return (
    <div className={`campaign-panel${isNewLayout ? ` layout-new${listSize}${sideCollapsed ? ' is-side-collapsed' : ''}` : ''}`} style={isNewLayout ? { '--campaign-pane-width': paneWidth } as CSSProperties : undefined}>
      {dataGroupSyncReopenCampaign && (
        <DataGroupSyncReopenDialog
          key={dataGroupSyncReopenCampaign.id}
          scheduleType={dataGroupSyncReopenCampaign.scheduleType || 'daily'}
          scheduleEndDate={dataGroupSyncReopenCampaign.scheduleEndDate}
          onCancel={() => setDataGroupSyncReopenCampaign(null)}
          onConfirm={endDate => confirmDataGroupSyncReopen(dataGroupSyncReopenCampaign, endDate)}
        />
      )}
      {aiChatStart && <AiChatStartModal key={`${aiChatStart.campaign.id}:${aiChatStart.project.id}`} project={aiChatStart.project}
        campaign={{ id: aiChatStart.campaign.id, name: aiChatStart.campaign.name, accountName: aiChatStart.campaign.accountName, status: aiChatStart.campaign.status }}
        onClose={() => setAiChatStart(null)} onOpened={snapshot => handleAiChatOpened(aiChatStart.campaign, snapshot)} />}
      {viewingRelatedAutomation && createPortal(
        <div
          className="automation-modal-backdrop"
          onMouseDown={() => setViewingRelatedAutomation(null)}
        >
          <section
            className="campaign-automation-info-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Chi tiết ${viewingRelatedAutomation.name}`}
            onMouseDown={event => event.stopPropagation()}
          >
            <header>
              <span className="campaign-automation-info-icon"><Zap size={18} /></span>
              <div className="campaign-automation-info-heading">
                <h2>Thông tin tự động hóa</h2>
                <span>{viewingRelatedAutomation.name}</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setViewingRelatedAutomation(null)}
                aria-label="Đóng chi tiết tự động hóa"
              >
                <X size={17} />
              </button>
            </header>
            <div className="campaign-automation-info-list">
              <span>Tên tự động hóa</span><strong>{viewingRelatedAutomation.name}</strong>
              <span>Vai trò chiến dịch</span>
              <strong className={viewingRelatedAutomation.sourceCampaignId === selectedCampaignId ? 'is-a' : 'is-b'}>
                {getCampaignAutomationRoleLabel(viewingRelatedAutomation, selectedCampaignId)}
              </strong>
              <span>Trạng thái</span>
              <strong className={viewingRelatedAutomation.isActive ? 'is-active' : 'is-paused'}>
                {viewingRelatedAutomation.isActive ? 'Đang chạy' : 'Tạm dừng'}
              </strong>
              <span>Chiến dịch liên kết</span>
              <strong className="is-linked">{getCampaignAutomationLinkedCampaignLabel(viewingRelatedAutomation, selectedCampaignId)}</strong>
              <span>Sự kiện kích hoạt</span>
              <strong>{viewingRelatedAutomation.triggerConditions.map(formatAutomationTriggerLabel).join('; ') || 'Mọi kết quả'}</strong>
              <span>Tài khoản</span><strong>{getCampaignAutomationAccountLabel(viewingRelatedAutomation, selectedCampaignId)}</strong>
            </div>
            <footer>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const automation = viewingRelatedAutomation
                  setViewingRelatedAutomation(null)
                  void handleEditRelatedAutomation(automation)
                }}
              >
                <Edit3 size={14} /> Sửa tự động hóa
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setViewingRelatedAutomation(null)}>Đóng</button>
            </footer>
          </section>
        </div>,
        document.body
      )}
      {editingRelatedAutomation && automationEditOptions && (
        <AutomationFormModal
          mode="edit"
          automation={editingRelatedAutomation}
          options={automationEditOptions}
          onClose={() => {
            setEditingRelatedAutomation(null)
            setAutomationEditOptions(null)
          }}
          onSaved={saved => {
            setRelatedAutomations(current => current.map(item => item.id === saved.id ? saved : item))
            setEditingRelatedAutomation(null)
            setAutomationEditOptions(null)
            setAutomationDetailRefreshRevision(value => value + 1)
            showAlert('Đã cập nhật tự động hóa.', 'success')
          }}
        />
      )}
      {screenshotPreview && (
        <div
          className="modal-overlay"
          style={{ zIndex: 2600, padding: 24 }}
          onMouseDown={() => setScreenshotPreview(null)}
        >
          <div
            onMouseDown={event => event.stopPropagation()}
            style={{
              width: 'min(1200px, 96vw)',
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-default)',
              borderRadius: 8,
              overflow: 'hidden',
              boxShadow: 'var(--shadow-lg)'
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 12px',
                borderBottom: '1px solid var(--border-default)'
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {screenshotPreview.title}
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setScreenshotPreview(null)}
                title="Đóng"
              >
                <X size={14} />
              </button>
            </div>
            <div
              style={{
                padding: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'auto',
                background: 'var(--bg-primary)'
              }}
            >
              <img
                src={screenshotPreview.dataUrl}
                alt="Browser screenshot"
                style={{
                  maxWidth: '100%',
                  maxHeight: 'calc(92vh - 74px)',
                  objectFit: 'contain',
                  borderRadius: 4,
                  border: '1px solid var(--border-default)'
                }}
              />
            </div>
          </div>
        </div>
      )}
      {zaloLoginAccount && (
        <div className="campaign-zalo-login-overlay">
          <div className="campaign-zalo-login-modal">
            <div className="campaign-zalo-login-header">
              <div>
                <strong>Đăng nhập Zalo</strong>
                <div>{zaloLoginAccount.name}</div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={handleCloseZaloLogin}>Đóng</button>
            </div>
            <div className="campaign-zalo-login-body">
              {zaloLoginEvent?.qrImage ? (
                <img src={zaloLoginEvent.qrImage} alt="Zalo QR" className="campaign-zalo-login-qr" />
              ) : (
                <div className="campaign-zalo-login-placeholder">
                  {zaloLoginStarting && <RefreshCw size={18} className="spin" />}
                </div>
              )}
              {zaloLoginEvent?.avatarUrl && (
                <img src={zaloLoginEvent.avatarUrl} alt="" className="campaign-zalo-login-avatar" />
              )}
              <div className="campaign-zalo-login-message">
                {zaloLoginEvent?.displayName && <strong>{zaloLoginEvent.displayName}</strong>}
                <span>{zaloLoginEvent?.message || 'Đang chờ trạng thái đăng nhập Zalo...'}</span>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="campaign-panel-top" ref={listTopRef}>
        {isNewLayout ? newLayoutTop : classicHeader}

        {(!isNewLayout || showFilters) && campaignFilterPanel}

        {!campaignSortSupported && (
          <div className="campaign-sort-outdated" role="status">
            <Info size={13} aria-hidden="true" />
            <span>{CAMPAIGN_LIST_SORT_TEXT.serverOutdated}</span>
          </div>
        )}

        {/* Filter indicator */}
        {filterAccountId && !isNewLayout && (
          <div className="campaign-filter-bar">
            <span>Lọc theo: <strong>{filterAccountName}</strong></span>
            <button className="btn-icon" onClick={onClearFilter} title="Bỏ lọc">
              <X size={12} />
            </button>
          </div>
        )}

        {/* Bulk action bar */}
        {selectedIds.size > 0 && (
          <div className="campaign-bulk-action-bar">
            <span>Đã chọn <strong>{selectedIds.size}</strong> chiến dịch</span>
            <div className="bulk-action-buttons">
              <button className="btn btn-secondary btn-sm" disabled={bulkActionLoading || selectionLoading || campaignSelectionBlocked} onClick={handleBulkResume} title="Tiếp tục các chiến dịch đang tạm dừng">
                <Play size={12} /> Tiếp tục
              </button>
              <button className="btn btn-secondary btn-sm" disabled={bulkActionLoading || selectionLoading || campaignSelectionBlocked} onClick={handleBulkPause} title="Tạm dừng các chiến dịch đang chạy/chờ">
                <Pause size={12} /> Tạm dừng
              </button>
              <button className="btn btn-danger btn-sm" disabled={bulkActionLoading || selectionLoading || campaignSelectionBlocked} onClick={handleBulkDelete} title="Xoá các chiến dịch đã chọn">
                <Trash2 size={12} /> Xoá
              </button>
              <button className="btn-icon" onClick={() => { cancelSelectionRead(); setSelectedIds(new Set()) }} title="Bỏ chọn tất cả">
                <X size={12} />
              </button>
            </div>
          </div>
        )}

        {listingForm && <ListingPostFormModal campaign={listingForm.campaign} startAsClone={listingForm.clone} startEdit={listingForm.edit === true}
          onSaved={() => void loadCampaigns({ silent: true })}
          onSwitchToSource={!listingForm.campaign ? () => { setListingForm(null); setListingSourceForm({ campaignId: null, cloneFrom: null }) } : undefined}
          onClose={() => setListingForm(null)} />}
        {listingSourceForm && <ListingSourceFormModal campaignId={listingSourceForm.campaignId} cloneFromCampaignId={listingSourceForm.cloneFrom}
          onSaved={() => void loadCampaigns({ silent: true })}
          onSwitchToManual={!listingSourceForm.campaignId && !listingSourceForm.cloneFrom ? () => { setListingSourceForm(null); setListingForm({ campaign: null, clone: false }) } : undefined}
          onClose={() => setListingSourceForm(null)} />}
        {showAgentForm && <CampaignAgentFormModal campaign={null}
          onOpenGeneralSettings={onOpenGeneralSettings} onOpenContentTemplates={onOpenContentTemplates}
          onClose={() => { setShowAgentForm(false); campaignDrafts.refresh(); void loadCampaigns({ silent: true }) }} />}
        {campaignDrafts.draft && (() => {
          const DraftForm = isAgentDraft(campaignDrafts.draft.payload.values.agentChat) ? CampaignAgentFormModal : CampaignFormModal
          return <DraftForm key={campaignDrafts.draft.id} campaign={null} savedDraft={campaignDrafts.draft}
            onOpenGeneralSettings={onOpenGeneralSettings} onOpenContentTemplates={onOpenContentTemplates}
            onClose={() => { campaignDrafts.closeDraft(); void loadCampaigns({ silent: true }) }} />
        })()}
        {diagnosticRandomAccount && <FacebookRandomRunConfigModal key={diagnosticRandomAccount.id} account={diagnosticRandomAccount} enableAfterSave={false}
          onClose={() => { setDiagnosticRandomAccount(null); onDiagnosticsChanged?.() }} />}
        {diagnosticAccount && <AccountInfoView account={diagnosticAccount} mode="modal" onClose={() => {
          setDiagnosticAccount(null); onDiagnosticsChanged?.()
        }} />}
        {priorityCampaign && <RunPriorityDialog campaignName={priorityCampaign.name} value={runPriorityOf(priorityCampaign)}
          onClose={() => setPriorityCampaign(null)} onSave={value => saveRunPriority(priorityCampaign, value)} />}
        {campaignAccountActions && <AccountInfoModal account={campaignAccountActions.account} campaign={campaignAccountActions.campaign}
          onClose={() => { setCampaignAccountActions(null); setAccountActionsRevision(value => value + 1); setLimitProgressForce(value => value + 1); onDiagnosticsChanged?.() }} />}
        {diagnosticFacebookAccount && <FacebookCredentialsModal account={diagnosticFacebookAccount} onClose={() => {
          setDiagnosticFacebookAccount(null); onDiagnosticsChanged?.(); void loadAccounts()
        }} />}
        {isActive && randomPlanAccount && <FacebookRandomRunPlanModal key={randomPlanAccount.id}
          account={randomPlanAccount} onClose={() => setRandomPlanAccountId(null)} />}
        {showForm && (
          <CampaignFormModal
            key={campaignFormKey}
            initialSection={campaignFormSection}
            initialMode={editingCampaign?.id && !cloneFromId ? campaignFormMode : 'edit'}
            initialNotice={campaignFormNotice}
            initialPausedByForm={campaignFormPausedByForm}
            initialView={!editingCampaign && !cloneFromId ? campaignFormView : 'full'}
            onReloadCampaign={(config, options) => openCampaignForm(config, options.mode, options)}
            campaign={editingCampaign}
            cloneFromId={cloneFromId}
            lockedActionId={campaignFormInitialActionId}
            initialDetails={campaignFormInitialDetails}
            initialDataGroup={campaignFormInitialDataGroup}
            modalZIndex={campaignFormModalZIndex}
            onOpenGeneralSettings={onOpenGeneralSettings}
            onOpenContentTemplates={onOpenContentTemplates}
            onClose={() => {
              const openedFromDataGroup = campaignFormModalZIndex !== undefined
              setShowForm(false)
              setCampaignFormSection(undefined)
              onDiagnosticsChanged?.()
              campaignDrafts.refresh()
              setEditingCampaign(null)
              setCampaignFormMode('edit')
              setCampaignFormNotice(undefined)
              setCampaignFormPausedByForm(false)
              setCampaignFormView('full')
              setCloneFromId(undefined)
              setCampaignFormInitialActionId(undefined)
              setCampaignFormInitialDetails(undefined)
              setCampaignFormInitialDataGroup(undefined)
              setCampaignFormModalZIndex(undefined)
              loadCampaigns()
              if (selectedCampaignId) refreshCampaignInputData(selectedCampaignId)
              if (openedFromDataGroup) {
                window.dispatchEvent(new Event('aka-agent:data-group-campaign-form-closed'))
              }
            }}
          />
        )}

        {limitUpdateCampaign && (
          <CampaignLimitUpdateModal
            campaign={limitUpdateCampaign}
            action={actionById.get(limitUpdateCampaign.actionId)}
            onClose={() => {
              onDiagnosticsChanged?.()
              setLimitUpdateCampaign(null)
              setAccountActionsRevision(value => value + 1)
              setLimitProgressForce(value => value + 1)
              loadCampaigns()
              if (selectedCampaignId) refreshCampaignInputData(selectedCampaignId)
            }}
          />
        )}

        {contentMediaUpdateCampaign && (
          <CampaignContentMediaUpdateModal
            campaign={contentMediaUpdateCampaign}
            action={actionById.get(contentMediaUpdateCampaign.actionId)}
            onOpenContentTemplates={onOpenContentTemplates}
            onClose={() => {
              onDiagnosticsChanged?.()
              setContentMediaUpdateCampaign(null)
              loadCampaigns()
              if (selectedCampaignId) refreshCampaignInputData(selectedCampaignId)
            }}
          />
        )}

        {showAddInputDataModal && (
          <AddInputDataToCampaignModal
            campaigns={campaignCatalog}
            campaignActions={campaignActions}
            selectedCount={selectedInputDataIds.size}
            onLoadCampaigns={loadCampaignCatalog}
            onSubmit={handleAddInputDataToCampaignSubmit}
            onClose={() => setShowAddInputDataModal(false)}
          />
        )}

        {addDataCampaign && (
          <AddDataToCurrentCampaignModal
            campaign={addDataCampaign}
            campaignAction={addDataCampaignAction}
            account={addDataCampaignAccount}
            onSubmit={handleAddDataToCurrentCampaignSubmit}
            onSnapshotDataGroup={async request => {
              return await window.electronAPI.snapshotDataGroupToCampaign(request)
            }}
            onRefresh={async campaignId => {
              await loadCampaigns()
              if (selectedCampaignId === campaignId) {
                await refreshCampaignInputData(campaignId)
              }
            }}
            onClose={() => { setAddDataCampaign(null); onDiagnosticsChanged?.() }}
          />
        )}

        {showActionManager && canManageCampaignActions && (
          <ActionManagerModal onClose={() => {
            setShowActionManager(false)
            loadCampaignActions()
          }} />
        )}

      </div>

      <div className="campaign-work-area" ref={workAreaRef}>
        {/* Campaign Table */}
        <div className="campaign-panel-content campaign-table-scroll" style={{ flex: 1, minHeight: 0 }}>
          {campaignPageError ? (<div className="campaign-table-loading-row" role="alert"><span>{campaignPageError}</span><button className="btn btn-secondary btn-sm" onClick={handleReloadCampaigns}>Thử lại</button></div>) : !showCampaignTableLoading && !campaignDrafts.loading && !campaignDrafts.error
            && (attentionOnly ? campaignDisplayRows.length === 0 : filteredCampaigns.length === 0 && filteredCampaignDrafts.length === 0) ? (
            <div className="empty-state"><div className="empty-state-text">{emptyCampaignText}</div></div>
          ) : isNewLayout ? newLayoutTable : (
            <div className="campaign-table">
              <div className="campaign-table-header">
                <div className="campaign-col col-campaign">
                  <span>Chiến dịch</span>
                </div>
                <div className="campaign-col col-toggle">Dừng/Chạy</div>
                <div className="campaign-col col-progress">Trạng thái</div>
                <div className="campaign-col col-limits" title="Số lượt mỗi hành động đã chạy hôm nay so với giới hạn ngày, và số lượt trong khung giờ gần nhất"><span className="campaign-limit-heading">Giới hạn lượt<small>hôm nay · trong giờ</small></span></div>
                <div className="campaign-col col-actions">Hành động</div>
                <div className="campaign-col col-account">Tài khoản</div>
                <div className="campaign-col col-data-group">Nhóm data</div>
                <div className="campaign-col col-send-date">{campaignSortColumn.header}</div>
              </div>
              {showCampaignTableLoading && (
                <div className="campaign-table-loading-row">
                  <RefreshCw size={15} className="spin" />
                  <span>Đang tải danh sách chiến dịch...</span>
                </div>
              )}
              {campaignDisplayRows.map(function renderCampaignDisplayRow(row): ReactNode {
                if (row.kind === 'listing-group') {
                  const first = row.members[0]
                  return (
                    <div key={`listing-group:${row.groupId}`} className="listing-group-block" data-testid="listing-group-block">
                      <ListingGroupHeader group={row} onEdit={() => { if (first) void handleEdit(first) }} />
                      {row.rows.map(renderCampaignDisplayRow)}
                    </div>
                  )
                }
                if (row.kind === 'draft') {
                  const draft = row.item
                  return <CampaignDraftRow key={`draft:${draft.id}`} draft={draft}
                    actionLabel={actionById.get(draft.actionId)?.name || draft.actionId}
                    accountLabel={draft.accountIds.map(id => accountById.get(id)?.name || `#${id}`).join(', ')}
                    scheduleLabel={formatCompactDateTime(draft.schedule)} updatedLabel={formatCompactDateTime(draft.updatedAt)}
                    dateEmpty={effectiveCampaignSort.by === 'last_run'}
                    dateLabel={effectiveCampaignSort.by === 'last_run' ? CAMPAIGN_LIST_SORT_TEXT.neverRan
                      : formatCompactDateTime(campaignDraftSortDate(draft, effectiveCampaignSort.by))}
                    opening={campaignDrafts.opening} onOpen={() => { void campaignDrafts.openDraft(draft.id) }}
                    onDelete={() => campaignDrafts.deleteDraft(draft)} />
                }
                const campaign = row.item
                const actionLabel = campaign.actionName || actionById.get(campaign.actionId)?.name || campaign.actionId
	                const account = accountById.get(campaign.accountId)
	                const accountLabel = campaign.accountName || account?.name || '-'
	                const secondaryAccount = campaign.secondaryAccountId
	                  ? accountById.get(campaign.secondaryAccountId)
	                  : undefined
	                const secondaryAccountLabel = campaign.secondaryAccountName
	                  || secondaryAccount?.name
	                  || (campaign.secondaryAccountId ? `#${campaign.secondaryAccountId}` : '')
	                const campaignPlatform = normalizeCampaignPlatform(actionById.get(campaign.actionId)?.flatformType)
	                  || normalizeCampaignPlatform(account?.flatformType)
	                  || inferCampaignPlatformFromActionId(campaign.actionId)
	                const isSmsAccount = campaignPlatform === 'sms' || account?.flatformType === 'sms'
	                const accountLoginStatus = isSmsAccount ? '' : (account?.loginStatus || '-')
	                const accountTooltip = [
	                  accountLabel,
	                  secondaryAccountLabel,
	                  accountLoginStatus ? `Trạng thái: ${accountLoginStatus}` : ''
	                ].filter(Boolean).join('\n')
	                const isZaloCampaign = campaignPlatform === 'zalo'
                const scheduleTypeLabel = getCampaignListScheduleTypeLabel(campaign.scheduleType)
                const scheduleTimeLabel = formatCompactDateTime(campaign.schedule)
                // Cột ngày cuối đổi theo cách sắp (Ngày tạo / Chạy gần nhất / Cập nhật / Ngày gửi).
                const sortDateValue = campaign[campaignSortDateField(effectiveCampaignSort.by)] || null
                const sortDateLabel = !sortDateValue && effectiveCampaignSort.by === 'last_run'
                  ? CAMPAIGN_LIST_SORT_TEXT.neverRan : formatCompactDateTime(sortDateValue)
                const updatedLabel = formatCompactDateTime(campaign.updatedAt)
                const progress = getCampaignInputProgress(campaign)
                const {
                  usesDataGroup, stopped: isDataGroupSourceStopped, loading: isDataGroupSourceLoading, baselining: isDataGroupSourceBaselining,
                  failed: hasDataGroupSourceError, badgeLabel: dataGroupSourceBadgeLabel, badgeClass: dataGroupSourceBadgeClass,
                  blockReason: dataGroupSourceReactivateBlockReason, toggleDisabled: dataGroupSourceToggleDisabled, name: dataGroupName, title: dataGroupTitle
                } = describeDataGroupSource(campaign)
                const displayedNote = pendingReasons.displayedNote(campaign)
                const shortReason = campaignShortReason(campaign, account, limitNow)
                const listingSite = webPostEnabled && isListingPostAction(campaign.actionId) ? getListingSiteByActionId(campaign.actionId) : null

                return (
                  <div
                    key={campaign.id}
                    className={`campaign-table-row ${getCampaignStatusClass(campaign.status)} ${selectedCampaignId === campaign.id ? 'selected' : ''} ${selectedIds.has(campaign.id) ? 'multi-selected' : ''}`}
                    onClick={() => handleRowClick(campaign)}
                    onMouseEnter={() => prefetchCampaignConfig(campaign.id)}
                    onMouseLeave={cancelHoverPrefetch}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="campaign-col col-campaign" title={[campaign.name, actionLabel, displayedNote].filter(Boolean).join('\n')}>
                      <div className="campaign-row-select" onClick={e => e.stopPropagation()}>
                        <input
                          className="campaign-list-select-checkbox"
                          aria-label={`Chọn chiến dịch ${campaign.name}`}
                          type="checkbox"
                          checked={selectedIds.has(campaign.id)}
                          disabled={campaignSelectionBlocked || selectionLoading || bulkActionLoading}
                          onChange={() => toggleSelectOne(campaign.id)}
                        />
                      </div>
                      <div className="campaign-main-cell">
                        <div className="campaign-name-line">{campaign.name}{sheetSyncList.items.has(campaign.id) && (() => {
                          const sync = sheetSyncList.items.get(campaign.id)!
                          const failed = sync.status === 'error' || sync.status === 'retry'
                          return <span className={`campaign-sheet-sync-icon${failed ? ' danger' : ''}`} style={{ marginLeft: 6, verticalAlign: 'middle' }}
                            role="img" aria-label={failed ? 'Đồng bộ Google Sheet đang lỗi' : `Đồng bộ Google Sheet mỗi ${sync.everyHours} giờ`}
                            title={failed ? 'Đồng bộ Google Sheet đang lỗi. Mở chi tiết chiến dịch, tab Data để xem.' : `Đồng bộ Google Sheet mỗi ${sync.everyHours} giờ`}>
                            <RefreshCw size={13} aria-hidden="true" /></span>
                        })()}</div>
                        <div className="campaign-meta-line">{runPriorityOf(campaign) !== 0 && <><RunPriorityTag value={runPriorityOf(campaign)} />{' '}</>}{actionLabel}</div>
                        {shortReason && !(shortReason.fromNote && displayedNote) && <span className={`campaign-short-reason tone-${shortReason.tone}`} title={shortReason.text}>{shortReason.text}</span>}
                        {displayedNote ? <div className="campaign-note-line">{displayedNote}</div> : canCheckCampaignPendingReason(campaign) && (
                          <button
                            type="button"
                            className="campaign-pending-reason-button"
                            disabled={pendingReasons.checkingId !== null}
                            onClick={event => { event.stopPropagation(); void pendingReasons.check(campaign) }}
                          >
                            <Search size={12} aria-hidden="true" />
                            {pendingReasons.checkingId === campaign.id ? 'Đang kiểm tra…' : 'Vì sao chưa chạy?'}
                          </button>
                        )}
                        {listingSite ? (
                          <ListingCampaignRowExtras site={listingSite} item={listingIndex.get(campaign.id)}
                            action={listingRowAction(displayedNote, account?.loginStatus, campaign.status)}
                            onEditFee={() => void handleEdit(campaign)}
                            onOpenBrowser={() => openListingBrowser(campaign, listingSite)}
                            onOpenLink={link => openListingBrowser(campaign, listingSite, link)} />
                        ) : null}
                      </div>
                    </div>
                    <div className="campaign-col col-toggle" onClick={e => e.stopPropagation()}>
                      {controlPending[campaign.id] ? (
                        <button className="btn-icon campaign-control-button" disabled title={controlPending[campaign.id] === 'pausing' ? 'Đang dừng…' : 'Đang chạy tiếp…'}>
                          <Loader2 size={14} className="spin" />
                        </button>
                      ) : canPauseCampaign(campaign.status) ? (
                        <button className="btn-icon campaign-control-button" onClick={() => void pauseFromRow(campaign)} title="Tạm dừng chiến dịch">
                          <Pause size={14} />
                        </button>
                      ) : canResumeCampaign(campaign.status) ? (
                        <button className="btn-icon campaign-control-button" onClick={() => void resumeFromRow(campaign)} title="Tiếp tục chiến dịch">
                          <Play size={14} />
                        </button>
                      ) : (
                        <span className="campaign-cell-muted">-</span>
                      )}
                    </div>
                    <div className="campaign-col col-progress" title={`${campaign.status}\n${progress.completed}/${progress.total}\nCập nhật ${updatedLabel}`}>
                      <div className="campaign-status-stack">
                        <span className={`status-badge${controlPending[campaign.id] ? ' is-pending-control' : ''}`}>
                          {controlPending[campaign.id] === 'pausing' ? 'Đang dừng…' : controlPending[campaign.id] === 'resuming' ? 'Đang chạy tiếp…' : campaign.status}
                        </span>
                        <div className="campaign-progress-count">{progress.completed}/{progress.total}</div>
                        <div className="campaign-progress-track" aria-label={`Tiến độ ${progress.completed}/${progress.total}`}>
                          <span className="campaign-progress-fill" style={{ width: `${progress.percentage}%` }} />
                        </div>
                        <small className="campaign-updated-line">Cập nhật {updatedLabel}</small>
                      </div>
                    </div>
                    {(() => {
                      // Chiến dịch đã hoàn thành không theo dõi giới hạn; DB chưa có hàm đọc (V502) thì để trống.
                      const limitItem = limitProgress?.ready && campaign.status !== 'hoàn thành' ? limitProgress.byCampaign.get(campaign.id) : null
                      return <div className={`campaign-col col-limits${limitItem?.actions.length ? '' : ' is-empty'}`} onClick={limitItem?.actions.length ? event => event.stopPropagation() : undefined}>
                        <CampaignLimitCell item={limitItem} now={limitNow} nextDayStartsAt={limitProgress?.nextDayStartsAtMs ?? 0}
                          accountName={accountLabel} muted={campaign.status === 'tạm dừng'} stale={limitProgress?.stale}
                          onOpen={() => openCampaignActionsTab(campaign)} />
                      </div>
                    })()}
                    <div className="campaign-col col-actions" onClick={e => e.stopPropagation()}>
                      {/* Nút "Hỏi đáp" (trước 11/12/2026 tên "Trợ lý aka") nằm chung cột Hành động (11/11/2026); không có agent thì chỉ còn nút Hành động. */}
                      {(() => {
                        // Desktop có nhóm agent riêng; chấm báo chỉ tính hội thoại của các agent trong menu này
                        // (hội thoại hỏi từ Web/iOS thuộc agent khác, vẫn xem được ở Hội thoại gần đây).
                        const aiProjects = aiChatAgents ? aiChatProjectsForCampaign(aiChatAgents, AI_CHAT_DESKTOP_GROUP, { platform: campaign.actionId.split('_')[0], actionId: campaign.actionId }) : []
                        const aiThreads = aiChatAttentionState.items.filter(thread => thread.campaignId === campaign.id && aiProjects.some(project => project.id === thread.projectId))
                        return <CampaignAssistantMenu canDiagnose={/^(facebook|zalo|email)_/.test(campaign.actionId)} onSelect={mode => handleAskAssistant(campaign, mode)}
                          agents={aiProjects}
                          agentState={aiThreads.some(thread => thread.pending) ? 'pending' : aiThreads.some(thread => thread.unread) ? 'unread' : null}
                          onSelectAgent={project => handleAskAiAgent(campaign, project)} />
                      })()}
                      <div className="campaign-action-dropdown">
                        <button
                          className="btn-icon campaign-control-button campaign-label-button campaign-cell-action-button"
                          onClick={event => handleCampaignActionMenuToggle(campaign.id, event)}
                          title="Mở hành động"
                          aria-haspopup="menu"
                          aria-expanded={openCampaignActionMenuId === campaign.id}
                        >
                          <ListTodo size={14} />
                          <span className="campaign-cell-button-label">Hành động</span>
                          <ChevronDown size={12} className="campaign-cell-button-chevron" />
                        </button>
                      </div>
                    </div>
	                    <div className="campaign-col col-account" title={accountTooltip}>
	                      <div className="campaign-two-line-cell">
	                        <div className="campaign-strong-line">{accountLabel}</div>
	                        {secondaryAccountLabel && (
	                          <div className="campaign-meta-line">{secondaryAccountLabel}</div>
	                        )}
	                        {!isSmsAccount && (
	                          <div className={`campaign-account-login-badge ${getAccountLoginStatusClass(accountLoginStatus)}`}>
	                            {accountLoginStatus}
	                          </div>
	                        )}
	                      </div>
	                    </div>
                    <div
                      className="campaign-col col-data-group"
                      title={usesDataGroup
                        ? `${dataGroupTitle}\n${dataGroupSourceBadgeLabel}`
                        : 'Chiến dịch không nhận data từ Nhóm data'}
                    >
                      {usesDataGroup ? (
                        <div className="campaign-data-group-list-cell">
                          <div className={`campaign-strong-line ${campaign.dataGroupIsDelete ? 'is-deleted' : ''}`}>
                            {dataGroupName}
                          </div>
                          <div className="campaign-data-group-intake-row" onClick={event => event.stopPropagation()}>
                            <span className={`campaign-data-group-intake-badge ${dataGroupSourceBadgeClass}`}>
                              {dataGroupSourceBadgeLabel}
                            </span>
                            <button
                              type="button"
                              className={`campaign-data-group-intake-toggle ${
                                hasDataGroupSourceError
                                  ? 'is-retry'
                                  : isDataGroupSourceStopped
                                    ? 'is-enable'
                                    : 'is-disable'
                              }`}
                              onClick={event => void handleToggleCampaignDataGroupSource(campaign, event)}
                              disabled={dataGroupSourceToggleDisabled}
                              aria-label={`${hasDataGroupSourceError ? 'Thử lại trạng thái' : isDataGroupSourceStopped ? 'Bật' : 'Tắt'} nhận data từ nhóm ${dataGroupName}`}
                              title={dataGroupSourceReactivateBlockReason
                                || (hasDataGroupSourceError
                                  ? 'Thử tải lại trạng thái nhận data từ nhóm'
                                  : isDataGroupSourceBaselining
                                    ? 'Nhóm data đang nạp dữ liệu ban đầu'
                                    : isDataGroupSourceStopped
                                      ? 'Bật nhận data mới từ nhóm'
                                      : 'Dừng nhận data mới từ nhóm')}
                            >
                              {isDataGroupSourceLoading
                                ? <RefreshCw size={11} className="spin" />
                                : hasDataGroupSourceError
                                  ? <RefreshCw size={11} />
                                  : isDataGroupSourceStopped
                                    ? <Play size={11} />
                                    : <Pause size={11} />}
                              <span>
                                {isDataGroupSourceLoading
                                  ? '...'
                                  : hasDataGroupSourceError
                                    ? 'Thử lại'
                                    : isDataGroupSourceStopped
                                      ? 'Bật'
                                      : 'Tắt'}
                              </span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="campaign-cell-muted">—</span>
                      )}
                    </div>
                    <div className="campaign-col col-send-date" title={`${scheduleTypeLabel}\n${CAMPAIGN_LIST_SORT_TEXT.schedule}: ${scheduleTimeLabel}`}>
                      <div className="campaign-two-line-cell">
                        <div className={`campaign-send-time-line ${sortDateValue ? '' : 'is-empty'}`}>{sortDateLabel}</div>
                        <div className="campaign-schedule-type-badge">{scheduleTypeLabel}</div>
                      </div>
                    </div>
                  </div>
                )
              })}
              {campaignDrafts.loading && <div className="campaign-table-loading-row" role="status">
                <RefreshCw size={15} className="spin" /><span>Đang tải bản nháp...</span>
              </div>}
              {campaignDrafts.error && <div className="campaign-table-loading-row" role="alert">
                <span>Không tải được bản nháp: {campaignDrafts.error}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={campaignDrafts.refresh}>Thử lại</button>
              </div>}
            </div>
          )}
        </div>

        {isNewLayout && !sideCollapsed && !sideExpanded && (
          <div className="campaign-pane-resize" role="separator" aria-orientation="vertical" aria-label="Đổi bề rộng khung bên phải" title="Kéo để đổi bề rộng" onPointerDown={handlePaneResizeStart} />
        )}

        {/* Chi tiết: khung dưới bảng (giao diện cũ) hoặc mục Chi tiết của khung bên phải (giao diện mới) */}
        <CampaignSidePane enabled={isNewLayout} assistantEnabled={!!aiChatAgents} activity={sidePane}>
        <div
          className={`campaign-detail-dock ${isNewLayout || detailDockOpen ? 'is-open' : 'is-collapsed'}${isNewLayout ? ' is-pane' : ''}`}
          ref={detailDockRef}
          style={!isNewLayout && detailDockOpen && detailDockHeight !== null ? { height: detailDockHeight, flexBasis: detailDockHeight } : undefined}
        >
          {!isNewLayout && detailDockOpen && (
            <div
              className="detail-dock-resize-handle"
              onPointerDown={handleDetailDockResizeStart}
              role="separator"
              aria-orientation="horizontal"
              title="Kéo để thay đổi chiều cao"
            />
          )}
          {isNewLayout ? newLayoutDetailHeader : (
          <div className="detail-dock-header" onClick={() => setDetailDockOpen(!detailDockOpen)}>
            <span className="detail-dock-title">
              {detailTab === 'randomRun'
                ? <>Chạy ngẫu nhiên · <strong>{randomRunAccount?.name}</strong></>
                : detailTab === 'accountInfo'
                ? accountInfoAccount
                  ? <>Tài khoản: <strong>{accountInfoAccount.name}</strong></>
                  : 'Tài khoản'
                : selectedCampaignSummary
                  ? <>Chi tiết: <strong>{selectedCampaignSummary.name || ''}</strong></>
                  : 'Chi tiết chiến dịch'}
            </span>
            <button className="btn-icon">
              {detailDockOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          </div>
          )}

          {(isNewLayout || detailDockOpen) && (
            <div className="detail-dock-body">
              {!selectedCampaignSummary && detailTab !== 'accountInfo' && detailTab !== 'randomRun' ? (
                <div className="campaign-detail-empty-state">Chọn một chiến dịch để xem chi tiết.</div>
              ) : (
                <>
              {/* Tabs */}
              <ZaloTagAutoAddBanner
                campaign={accountOnly ? undefined : selectedCampaignConfig}
                onChanged={() => {
                  if (!selectedCampaignId) return
                  void loadCampaignConfig(selectedCampaignId, { force: true }).catch(() => {})
                  void loadCampaigns({ silent: true })
                }}
              />
              {isNewLayout ? newLayoutDetailTabs : (
                <div className="detail-dock-tabs">
                  {detailTabItems.filter(item => item.key !== 'overview').map(item => (
                    <button key={item.key} className={`detail-dock-tab ${detailTab === item.key ? 'active' : ''}`}
                      onMouseEnter={item.onHover} onMouseLeave={item.onHover ? cancelHoverPrefetch : undefined}
                      onClick={() => selectDetailTab(item)}>
                      {item.label}
                    </button>
                  ))}
                </div>
              )}

              <div className={`detail-dock-tab-content ${detailTab === 'findDataLog' || detailTab === 'postSearchLog' ? 'find-data-log-tab-content' : detailTab === 'foundData' ? 'find-data-result-tab-content' : ''}`}>
              {/* Tab: Báo cáo (V487 qua IPC report:campaign-run); giữ đã tải khi chuyển tab trong cùng chiến dịch */}
              {selectedCampaignSummary && reportCampaignId === selectedCampaignSummary.id && (
                <div hidden={detailTab !== 'report'}>
                  <CampaignRunReportTab
                    key={`${selectedCampaignSummary.id}:${reportOpenRevision}`}
                    campaign={selectedCampaignSummary}
                    active={isActive && detailDockOpen && detailTab === 'report'}
                    sessionKey={campaignSourceScope || ''}
                    onOpenTab={openReportDrillTab}
                    onAddData={campaign => void handleOpenAddDataToCurrentCampaignModal(campaign)}
                  />
                </div>
              )}
              {/* Tab: Tin đăng (chiến dịch đăng tin BĐS) */}
              {detailTab === 'listingPost' && selectedListingSite && selectedCampaignSummary && (
                <ListingCampaignTab key={selectedCampaignSummary.id} name={selectedCampaignSummary.name} site={selectedListingSite}
                  accountName={selectedCampaignSummary.accountName || accountById.get(selectedCampaignSummary.accountId)?.name || ''}
                  listingPostId={selectedListingPostId} item={listingIndex.get(selectedCampaignSummary.id)}
                  onView={() => void handleView(selectedCampaignSummary)} onEdit={() => void handleEdit(selectedCampaignSummary)}
                  onOpenLink={link => openListingBrowser(selectedCampaignSummary, selectedListingSite, link)} />
              )}
              {detailTab === 'overview' && selectedCampaignSummary && renderOverview(selectedCampaignSummary)}
              {/* Tab: Campaign info */}
              {detailTab === 'info' && (
                selectedCampaignConfig ? (
                  <CampaignInfoView
                    campaign={selectedCampaignConfig}
                    account={selectedCampaignAccount}
                    action={selectedCampaignAction}
                    campaigns={infoCampaigns}
                    linkedSourceCampaignIds={currentSourceSnapshot?.ids}
                    accounts={accounts}
                  />
                ) : (
                  <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>
                    {selectedCampaignId && loadingCampaignConfigIds[selectedCampaignId]
                      ? 'Đang tải cấu hình chiến dịch...'
                      : 'Không thể tải cấu hình chiến dịch.'}
                  </div>
                )
              )}

              {detailTab === 'contentPreview' && (
                selectedCampaignConfig && selectedContentPreview ? (
                  <CampaignContentPreviewTab
                    key={selectedCampaignConfig.id}
                    campaign={selectedCampaignConfig}
                    account={selectedCampaignAccount}
                    preview={selectedContentPreview}
                  />
                ) : (
                  <div className="campaign-content-preview-empty" role="status">
                    {selectedCampaignId && loadingCampaignConfigIds[selectedCampaignId]
                      ? 'Đang tải nội dung chiến dịch...'
                      : <>Không thể tải nội dung chiến dịch.
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                          if (selectedCampaignId) void loadCampaignConfig(selectedCampaignId, { force: true }).catch(console.error)
                        }}>Thử lại</button>
                      </>}
                  </div>
                )
              )}

              {/* Tab: Campaign Input Data */}
              {detailTab === 'data' && (
                <>
                  {selectedCampaign && supportsCampaignSheetSync(selectedCampaign.actionId) && (
                    <CampaignSheetSyncCard key={selectedCampaign.id} campaignId={selectedCampaign.id} campaignName={selectedCampaign.name} onChanged={sheetSyncList.refresh} />
                  )}
                  <div className="detail-export-bar detail-filter-bar campaign-data-filter-bar">
                    <div className="campaign-data-filter-fields">
                      {renderDetailFilters(
                        'inputDataTime',
                        'inputDataStatus',
                        inputDataFilters,
                        handleInputDataTimePresetChange,
                        value => setInputDataFilters(prev => ({ ...prev, dateFrom: value })),
                        value => setInputDataFilters(prev => ({ ...prev, dateTo: value })),
                        INPUT_DATA_STATUS_FILTER_OPTIONS,
                        value => setInputDataFilters(prev => ({ ...prev, status: value })),
                        <div className="report-dropdown-field detail-filter-dropdown-field input-data-origin-filter">
                          <span>Nguồn thêm data</span>
                          <button
                            type="button"
                            className={`report-filter-button detail-filter-button ${openDetailDropdown === 'inputDataOrigin' ? 'active' : ''}`}
                            onClick={event => handleDetailDropdownToggle(
                              'inputDataOrigin',
                              event.currentTarget,
                              DETAIL_POPOVER_MIN_WIDTH,
                              getDetailOptionPopoverHeight(INPUT_DATA_ORIGIN_FILTER_OPTIONS.length)
                            )}
                          >
                            <strong>{getInputDataOriginFilterLabel(inputDataOriginFilter)}</strong>
                            <ChevronDown size={14} />
                          </button>
                          {openDetailDropdown === 'inputDataOrigin' && detailPopoverPosition && (
                            <div
                              className="report-filter-popover detail-filter-popover"
                              style={{
                                top: detailPopoverPosition.top ?? 'auto',
                                bottom: detailPopoverPosition.bottom ?? 'auto',
                                left: detailPopoverPosition.left,
                                width: detailPopoverPosition.width
                              }}
                            >
                              <div className="report-option-list">
                                {INPUT_DATA_ORIGIN_FILTER_OPTIONS.map(option => (
                                  <button
                                    key={option.value}
                                    type="button"
                                    className={`report-option-button ${inputDataOriginFilter === option.value ? 'selected' : ''}`}
                                    onClick={() => {
                                      setInputDataOriginFilter(option.value)
                                      closeDetailDropdown()
                                    }}
                                  >
                                    {option.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                      <label className="campaign-input-data-search">
                        <Search size={14} />
                        <input
                          value={inputDataSearch}
                          onChange={event => setInputDataSearch(event.target.value)}
                          placeholder="Tìm tên, UID, SĐT, email, key..."
                        />
                      </label>
                    </div>
                    <div className="campaign-data-toolbar-actions">
                      {renderDetailSort('inputDataSort')}
                      <div className="detail-filter-actions input-data-filter-actions">
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleInputDataBatchStatus('chờ xử lý')}
                          title="Tiếp tục hoặc chạy lại đúng data đã chọn"
                        >
                          <Play size={12} /> Tiếp tục / chạy lại
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleInputDataBatchStatus('tạm dừng')}
                          title="Tạm dừng data đã chọn"
                        >
                          <Pause size={12} /> Tạm dừng
                        </button>
                        <div className="input-data-action-menu" ref={inputDataActionMenuRef}>
                          <button
                            className="btn btn-secondary"
                            onClick={handleInputDataActionMenuToggle}
                            title="Hành động với data đã chọn"
                          >
                            Hành động <ChevronDown size={14} />
                          </button>
                          {openInputDataActionMenu && (
                            <div className="input-data-action-menu-list">
                              <button type="button" onClick={handleCreateCampaignFromInputData}>
                                <Plus size={14} /> Tạo chiến dịch
                              </button>
                              <button type="button" onClick={handleOpenAddInputDataModal}>
                                <Plus size={14} /> Thêm vào chiến dịch
                              </button>
                              {selectedCampaignSummary?.dataTargetSourceMode !== 'data_group' && (
                                <button type="button" onClick={() => void handleOpenAddDataToCurrentCampaignModal(selectedCampaignSummary)}>
                                  <Plus size={14} /> Thêm data
                                </button>
                              )}
                              <button type="button" onClick={() => { setOpenInputDataActionMenu(false); handleExportCampaignInputData() }}>
                                <Download size={14} /> Xuất Excel
                              </button>
                            </div>
                          )}
                        </div>
                        {inputDataActionLoading && (
                          <RefreshCw size={14} className="spin input-data-action-spinner" />
                        )}
                      </div>
                    </div>
                  </div>
                  {loadingCampaignInputData && !campaignInputDataCached ? (
                    <div className="text-center text-secondary" style={{ padding: 16 }}>Đang tải...</div>
                  ) : campaignInputData.length === 0 ? (
                    <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>
                      {hasInputDataQueryFilters ? 'Không có dữ liệu phù hợp bộ lọc' : 'Chưa có dữ liệu nào'}
                    </div>
                  ) : (
                    <table className="campaign-grid" style={{ fontSize: 12 }}>
                      <thead>
                        <tr>
	                          <th style={{ width: 36, minWidth: 36 }}>
                            <input
                              type="checkbox"
                              checked={filteredCampaignInputData.length > 0 && selectedFilteredInputDataCount === filteredCampaignInputData.length}
                              ref={el => {
                                if (el) el.indeterminate = selectedFilteredInputDataCount > 0 && selectedFilteredInputDataCount < filteredCampaignInputData.length
                              }}
                              onChange={toggleSelectAllInputData}
                            />
                          </th>
                          <th className="campaign-grid-index-col">STT</th>
	                          <th style={{ minWidth: 120, whiteSpace: 'nowrap' }}>Tên</th>
	                          {isSelectedMobileManagedSmsCampaign ? (
	                            <>
		                              <th style={{ minWidth: 96, whiteSpace: 'nowrap' }}>SĐT</th>
		                              <th style={{ minWidth: 88, whiteSpace: 'nowrap' }}>Nhà mạng</th>
		                              <th style={{ minWidth: 64, whiteSpace: 'nowrap' }}>Info1</th>
		                              <th style={{ minWidth: 64, whiteSpace: 'nowrap' }}>Info2</th>
		                              <th style={{ minWidth: 64, whiteSpace: 'nowrap' }}>Info3</th>
		                              <th style={{ minWidth: 64, whiteSpace: 'nowrap' }}>Info4</th>
		                              <th style={{ minWidth: 64, whiteSpace: 'nowrap' }}>Info5</th>
		                              <th style={{ minWidth: 160, whiteSpace: 'nowrap' }}>{isSelectedVoiceCallCampaign ? 'Nội dung cuộc gọi' : 'Nội dung SMS'}</th>
		                              <th style={{ minWidth: 120, whiteSpace: 'nowrap' }}>{isSelectedVoiceCallCampaign ? 'Lịch gọi' : 'Lịch gửi'}</th>
	                            </>
	                          ) : (
	                            <>
	                              <th style={{ minWidth: 180, whiteSpace: 'nowrap' }}>UID</th>
	                              <th style={{ minWidth: 96, whiteSpace: 'nowrap' }}>SĐT</th>
	                              <th style={{ minWidth: 160, whiteSpace: 'nowrap' }}>Email</th>
	                            </>
	                          )}
                          {isSelectedZaloMessagePhoneCampaign && (['info1', 'info2', 'info3', 'info4', 'info5'] as const).map((field, index) => (
                            <th key={field} style={{ minWidth: 64, whiteSpace: 'nowrap' }}>Info{index + 1}</th>
                          ))}
		                          <th style={{ minWidth: 96, whiteSpace: 'nowrap' }}>Trạng thái</th>
		                          <th style={{ minWidth: 180, whiteSpace: 'nowrap' }}>Nguồn thêm data</th>
		                          <th style={{ minWidth: 190, whiteSpace: 'nowrap' }}>Được thêm từ tự động hóa</th>
		                          <th style={{ minWidth: 120, whiteSpace: 'nowrap' }}>Ghi chú</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCampaignInputData.map((d, rowIndex) => (
                          <tr key={d.id} className={selectedInputDataIds.has(d.id) ? 'input-data-selected-row' : ''}>
                            <td>
                              <input
                                type="checkbox"
                                checked={selectedInputDataIds.has(d.id)}
                                onChange={() => toggleSelectInputData(d.id)}
                              />
                            </td>
                            <td className="campaign-grid-index-col">{(inputDataPage - 1) * CAMPAIGN_INPUT_DATA_PAGE_SIZE + rowIndex + 1}</td>
	                            <td title={d.name || '-'} style={{ minWidth: 120 }}>{d.name || '-'}</td>
	                            {isSelectedMobileManagedSmsCampaign ? (
	                              <>
		                                <td title={d.phone || '-'} style={{ minWidth: 96 }}>{d.phone || '-'}</td>
		                                <td title={formatInputDataPhoneCarrier(d)} style={{ minWidth: 88 }}>{formatInputDataPhoneCarrier(d)}</td>
		                                <td title={d.info1 || '-'} style={{ minWidth: 64 }}>{d.info1 || '-'}</td>
		                                <td title={d.info2 || '-'} style={{ minWidth: 64 }}>{d.info2 || '-'}</td>
		                                <td title={d.info3 || '-'} style={{ minWidth: 64 }}>{d.info3 || '-'}</td>
		                                <td title={d.info4 || '-'} style={{ minWidth: 64 }}>{d.info4 || '-'}</td>
		                                <td title={d.info5 || '-'} style={{ minWidth: 64 }}>{d.info5 || '-'}</td>
			                                <td title={d.content || '-'} style={{ minWidth: 160, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.content || '-'}</td>
		                                <td title={formatCompactDateTime(d.schedule)} style={{ minWidth: 120, whiteSpace: 'nowrap' }}>{formatCompactDateTime(d.schedule)}</td>
	                              </>
	                            ) : (
	                              <>
	                                <td title={d.uid || '-'} style={{ minWidth: 180, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.uid || '-'}</td>
	                                <td title={d.phone || '-'} style={{ minWidth: 96 }}>{d.phone || '-'}</td>
	                                <td title={d.email || '-'} style={{ minWidth: 160 }}>{d.email || '-'}</td>
	                              </>
	                            )}
                            {isSelectedZaloMessagePhoneCampaign && (['info1', 'info2', 'info3', 'info4', 'info5'] as const).map(field => (
                              <td key={field} title={d[field] || '-'} style={{ minWidth: 64 }}>{d[field] || '-'}</td>
                            ))}
	                            <td title={d.status} style={{ minWidth: 96, whiteSpace: 'nowrap' }}>
	                              <span style={{ color: getStatusColor(d.status) }}>{d.status}</span>
	                            </td>
		                            <td title={formatCampaignInputOrigin(d)} style={{ minWidth: 180, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formatCampaignInputOrigin(d)}</td>
		                            <td style={{ minWidth: 190 }}>
		                              {getCampaignInputAutomationReferences(d).length === 0 ? '—' : (
		                                <div className="campaign-automation-inline-links">
		                                  {getCampaignInputAutomationReferences(d).map(reference => reference.automationId ? (
		                                    <button
		                                      key={reference.automationId}
		                                      type="button"
		                                      className="campaign-automation-link"
		                                      onClick={() => void handleViewAutomationById(reference.automationId!)}
		                                      disabled={automationViewLoadingId === reference.automationId}
		                                      title="Xem thông tin tự động hóa"
		                                    >
		                                      <Zap size={12} />
		                                      {automationViewLoadingId === reference.automationId ? 'Đang tải...' : reference.automationName}
		                                    </button>
		                                  ) : (
		                                    <span key={reference.automationName}>{reference.automationName}</span>
		                                  ))}
		                                </div>
		                              )}
		                            </td>
		                            <td title={d.note || '-'} style={{ minWidth: 120, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.note || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {campaignInputDataTotal > 0 && (
                    <RangeSelectBar
                      className="campaign-input-data-range"
                      total={campaignInputDataTotal}
                      maxRows={RANGE_SELECTION_MAX_ROWS}
                      selectedCount={selectedInputDataIds.size}
                      onAdd={range => handleInputDataRange('add', range)}
                      onRemove={range => handleInputDataRange('remove', range)}
                    />
                  )}
                  <div className="campaign-input-data-pager">
                    <span>Hiển thị {inputDataRangeStart}–{inputDataRangeEnd} / {campaignInputDataTotal} data</span>
                    <div>
                      <button type="button" className="btn-icon" onClick={() => setInputDataPage(page => Math.max(1, page - 1))} disabled={inputDataPage <= 1 || loadingCampaignInputData}><ChevronDown size={14} style={{ transform: 'rotate(90deg)' }} /></button>
                      <span>Trang {inputDataPage}/{inputDataPageCount}</span>
                      <button type="button" className="btn-icon" onClick={() => setInputDataPage(page => Math.min(inputDataPageCount, page + 1))} disabled={inputDataPage >= inputDataPageCount || loadingCampaignInputData}><ChevronDown size={14} style={{ transform: 'rotate(-90deg)' }} /></button>
                    </div>
                  </div>
                </>
              )}

              {/* Tab: Campaign Details (per-milestone log) */}
              {detailTab === 'actions' && (
                <>
                  <div className="detail-export-bar detail-filter-bar campaign-data-filter-bar">
                    <div className="campaign-data-filter-fields">
                      <div className={`report-dropdown-field detail-filter-dropdown-field result-action-field${resultActionView.kind !== 'all' ? ' is-filtered' : ''}`}>
                        <span>Hành động</span>
                        <button
                          type="button"
                          className={`report-filter-button detail-filter-button result-action-button ${openDetailDropdown === 'actionsAction' ? 'active' : ''}`}
                          aria-haspopup="listbox"
                          aria-expanded={openDetailDropdown === 'actionsAction'}
                          aria-label={`Hành động: ${resultActionLabel}`}
                          onClick={event => {
                            if (openDetailDropdown !== 'actionsAction') resultActions.load()
                            handleDetailDropdownToggle('actionsAction', event.currentTarget, 300, 420)
                          }}
                        >
                          {resultMerged && <Merge size={14} aria-hidden="true" />}
                          <strong>{resultActionLabel}</strong>
                          <ChevronDown size={14} />
                        </button>
                        {openDetailDropdown === 'actionsAction' && detailPopoverPosition && (
                          <div
                            className="report-filter-popover detail-filter-popover result-action-popover"
                            style={{
                              top: detailPopoverPosition.top ?? 'auto',
                              bottom: detailPopoverPosition.bottom ?? 'auto',
                              left: detailPopoverPosition.left,
                              width: detailPopoverPosition.width
                            }}
                          >
                            <CampaignResultActionList
                              value={resultActionView}
                              state={resultActions.state}
                              usesInputData={resultUsesInputData}
                              onChoose={changeResultActionView}
                              onRetry={resultActions.load}
                            />
                          </div>
                        )}
                      </div>
                      {renderDetailFilters(
                        'actionsTime',
                        'actionsStatus',
                        actionDetailFilters,
                        handleActionDetailTimePresetChange,
                        value => setActionDetailFilters(prev => ({ ...prev, dateFrom: value })),
                        value => setActionDetailFilters(prev => ({ ...prev, dateTo: value })),
                        actionDetailStatusOptions,
                        value => setActionDetailFilters(prev => ({ ...prev, status: value }))
                      )}
                      {selectedCampaignAccount?.flatformType === 'zalo' && <label className="report-dropdown-field detail-filter-dropdown-field" style={{ width: 180 }}>
                        <span>Tương tác Zalo</span>
                        <select className="report-filter-button detail-filter-button" aria-label="Tương tác Zalo" value={actionDetailFilters.engagementFilter || 'all'} onChange={event => setActionDetailFilters(prev => ({ ...prev, engagementFilter: event.target.value as EngagementFilter }))}>
                          <option value="all">Tất cả</option><option value="received">Đã nhận</option><option value="seen">Đã xem</option><option value="responded">Đã phản hồi</option><option value="reacted">Đã thả cảm xúc</option><option value="friended">Đã kết bạn</option><option value="none">Chưa ghi nhận</option>
                        </select>
                      </label>}
                      <label className="campaign-input-data-search">
                        <Search size={14} />
                        <input
                          value={actionDetailSearch}
                          onChange={event => setActionDetailSearch(event.target.value)}
                          placeholder={resultMerged ? 'Tìm tên, SĐT, UID, trạng thái, nội dung...' : 'Tìm hành động, trạng thái, nội dung, link...'}
                        />
                      </label>
                    </div>
                    <div className="campaign-data-toolbar-actions">
                      {renderDetailSort('actionsSort')}
                      <div className="detail-filter-actions">
                        {resultMerged && mergedExportError && <span className="result-export-error" role="alert">{mergedExportError}</span>}
                        {resultMerged && mergedExportProgress && <span className="result-export-progress" role="status">
                          Đang xuất {mergedExportProgress.done.toLocaleString('vi-VN')}/{mergedExportProgress.total.toLocaleString('vi-VN')}
                        </span>}
                        <button
                          className="btn btn-secondary"
                          onClick={handleLoadCampaignDetails}
                          disabled={resultMerged ? mergedResultState.loading : loadingCampaignDetailPage}
                          title="Tải lại kết quả chạy"
                        >
                          <RefreshCw size={14} className={(resultMerged ? mergedResultState.loading : loadingCampaignDetailPage) ? 'spin' : ''} /> Tải lại
                        </button>
                        {resultMerged && exportingCampaignDetails ? (
                          <button className="btn btn-secondary" onClick={handleExportCampaignDetails} title="Huỷ xuất Excel">
                            <X size={14} /> Huỷ xuất
                          </button>
                        ) : (
                          <button
                            className="btn btn-secondary"
                            onClick={handleExportCampaignDetails}
                            disabled={resultMerged
                              ? exportingCampaignDetails || mergedResultState.total === 0 || mergedResultState.loading || mergedResultState.failed
                              : loadingCampaignDetailPage || exportingCampaignDetails || campaignDetailPageTotal === 0}
                            title={resultMerged ? 'Xuất mỗi data một hàng, kèm sheet Tất cả lượt' : 'Xuất lịch sử hành động ra Excel'}
                          >
                            {exportingCampaignDetails
                              ? <RefreshCw size={14} className="spin" />
                              : <Download size={14} />}
                            {exportingCampaignDetails ? ' Đang xuất...' : ' Xuất Excel'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {resultMerged && <p className="result-merge-hint">
                    <Info size={14} aria-hidden="true" />
                    <span>Mỗi data một dòng. Khoảng thời gian, Trạng thái, Tương tác Zalo và Tìm kiếm chọn những data có ít nhất một lượt khớp; dòng vẫn hiện đủ mọi hành động.</span>
                  </p>}
                  {resultMerged && selectedCampaign ? (
                    <CampaignResultMergedView
                      campaignId={selectedCampaign.id}
                      actionId={selectedCampaign.actionId}
                      platform={selectedCampaignAccount?.flatformType || ''}
                      active={isActive && detailDockOpen && detailTab === 'actions'}
                      query={mergedResultQuery}
                      reloadKey={mergedResultReload}
                      actions={resultActions.state.data?.actions ?? null}
                      hasFilters={resultHasFilters}
                      onState={setMergedResultState}
                      statusColor={getStatusColor}
                      formatTime={formatDisplayDateTime}
                    />
                  ) : <>
                    {loadingCampaignDetailPage && !campaignDetailPageCached ? (
                      <div className="text-center text-secondary" style={{ padding: 16 }}>Đang tải...</div>
                    ) : resultActionCode !== undefined && campaignDetailPageError ? (
                      <div className="result-action-error" role="alert">
                        <span>{campaignDetailPageError.includes(CAMPAIGN_RESULT_ACTIONS_NOT_READY)
                          ? CAMPAIGN_RESULT_ACTIONS_NOT_READY
                          : 'Chưa tải được kết quả chạy. Vui lòng thử lại.'}</span>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => changeResultActionView({ kind: 'all' })}>Xem tất cả</button>
                      </div>
                    ) : campaignDetailPageTotal === 0 ? (
                      <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>
                        {resultHasFilters || resultActionCode !== undefined
                          ? 'Không có kết quả chạy phù hợp bộ lọc'
                          : 'Chưa có hành động nào được ghi nhận'}
                      </div>
                    ) : (
                      <table className="campaign-grid" style={{ fontSize: 12 }}>
                        <thead>
                          {isSelectedVoiceCallCampaign ? (
                            <tr>
                              <th style={{ minWidth: 150, whiteSpace: 'nowrap' }}>Thời gian</th>
                              <th style={{ minWidth: 120, whiteSpace: 'nowrap' }}>SĐT</th>
                              <th style={{ minWidth: 80, whiteSpace: 'nowrap' }}>SIM</th>
                              <th style={{ minWidth: 130, whiteSpace: 'nowrap' }}>Trạng thái</th>
                              <th style={{ minWidth: 160, whiteSpace: 'nowrap' }}>Nội dung cuộc gọi</th>
                              <th style={{ minWidth: 150, whiteSpace: 'nowrap' }}>Xác minh bắt máy</th>
                              <th style={{ minWidth: 190, whiteSpace: 'nowrap' }}>Kích hoạt tự động hóa</th>
                              <th style={{ minWidth: 260, whiteSpace: 'nowrap' }}>Chi tiết</th>
                            </tr>
                          ) : isSelectedSmsCampaign ? (
                            <tr>
                              <th style={{ minWidth: 150, whiteSpace: 'nowrap' }}>Thời gian</th>
                              <th style={{ minWidth: 120, whiteSpace: 'nowrap' }}>SĐT</th>
                              <th style={{ minWidth: 110, whiteSpace: 'nowrap' }}>Nhà mạng</th>
                              <th style={{ minWidth: 80, whiteSpace: 'nowrap' }}>SIM</th>
                              <th style={{ minWidth: 130, whiteSpace: 'nowrap' }}>Trạng thái</th>
                              <th style={{ minWidth: 160, whiteSpace: 'nowrap' }}>Nội dung SMS</th>
                              <th style={{ minWidth: 190, whiteSpace: 'nowrap' }}>Kích hoạt tự động hóa</th>
                              <th style={{ minWidth: 260, whiteSpace: 'nowrap' }}>Chi tiết</th>
                            </tr>
                          ) : (
                            <tr>
                              <th style={{ minWidth: 150, whiteSpace: 'nowrap' }}>Thời gian</th>
                              {campaignDetailTargetColumns.map(column => (
                                <th key={column.key} style={{ minWidth: column.minWidth, whiteSpace: 'nowrap' }}>
                                  {column.label}
                                </th>
                              ))}
                              <th style={{ minWidth: 160, whiteSpace: 'nowrap' }}>Hành động</th>
                              <th style={{ minWidth: 130, whiteSpace: 'nowrap' }}>Trạng thái</th>
                              {selectedCampaignAccount?.flatformType === 'zalo' && <th style={{ minWidth: 210 }}>Tương tác Zalo</th>}
                              <th style={{ minWidth: 190, whiteSpace: 'nowrap' }}>Kích hoạt tự động hóa</th>
                              <th style={{ minWidth: 260, whiteSpace: 'nowrap' }}>Chi tiết</th>
                            </tr>
                          )}
                        </thead>
                        <tbody>
                          {filteredCampaignDetails.map(a => {
                            const createdAtLabel = formatDisplayDateTime(a.createdAt)
                            const statusLabel = pageInboxFailure(a)?.label || a.statusPresentation?.name || getDetailStatusLabel(a.status)
                            const detailLogTitle = getCampaignDetailLogTitle(a)
                            const smsDetail = isSelectedSmsCampaign ? getSmsCampaignDetailInfo(a) : null
                            const voiceDetail = isSelectedVoiceCallCampaign ? getVoiceCallCampaignDetailInfo(a) : null
                            const targetInfo = getCampaignDetailTargetInfo(a)
                            return (
                              <tr key={a.id}>
                                <td title={createdAtLabel} style={{ whiteSpace: 'nowrap' }}>
                                  {createdAtLabel}
                                </td>
                                {isSelectedVoiceCallCampaign ? (
                                  <>
                                    <td title={voiceDetail?.phone || '-'} style={{ whiteSpace: 'nowrap' }}>
                                      {voiceDetail?.phone || '-'}
                                    </td>
                                    <td title={voiceDetail?.simSlot || '-'} style={{ whiteSpace: 'nowrap' }}>
                                      {voiceDetail?.simSlot || '-'}
                                    </td>
                                  </>
                                ) : isSelectedSmsCampaign ? (
                                  <>
                                    <td title={smsDetail?.phone || '-'} style={{ whiteSpace: 'nowrap' }}>
                                      {smsDetail?.phone || '-'}
                                    </td>
                                    <td title={smsDetail?.carrierLabel || '-'} style={{ whiteSpace: 'nowrap' }}>
                                      {smsDetail?.carrierLabel || '-'}
                                    </td>
                                    <td title={smsDetail?.simSlot || '-'} style={{ whiteSpace: 'nowrap' }}>
                                      {smsDetail?.simSlot || '-'}
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    {campaignDetailTargetColumns.map(column => {
                                      const value = targetInfo[column.key]
                                      return (
                                        <td
                                          key={column.key}
                                          className={`campaign-detail-target-cell${column.key === 'phone' ? ' campaign-detail-target-phone-cell' : ''}`}
                                          title={value}
                                        >
                                          {value}
                                        </td>
                                      )
                                    })}
                                    <td title={a.actionName || '-'}>
                                      <strong>{a.actionName}</strong>
                                    </td>
                                  </>
                                )}
                                <td title={statusLabel}>
                                  <span style={{ color: a.statusPresentation?.color || getStatusColor(a.status) }}>
                                    {statusLabel}
                                  </span>
                                  {a.subStatusPresentation && <div style={{ color: a.subStatusPresentation.color || 'var(--text-tertiary)', fontSize: '0.85em' }}>
                                    {a.subStatusPresentation.name}
                                  </div>}
                                </td>
                                {selectedCampaignAccount?.flatformType === 'zalo' && <td style={{ whiteSpace: 'pre-line', minWidth: 210 }} title={a.zaloEngagement ? `Theo dõi đến ${formatDisplayDateTime(a.zaloEngagement.tracking_until)}` : undefined}>
                                  {engagementDisplay(a.zaloEngagement, a.zaloEngagementApplicable ?? (engagementApplicable(a.actionCode) && a.status === 'thành công' && !selectedCampaignAccount.isZaloShowWeb))}
                                </td>}
                                {isSelectedVoiceCallCampaign && (
                                  <>
                                    <td className="campaign-detail-sms-content-cell" title={voiceDetail?.content || '-'}>
                                      {voiceDetail?.content || '-'}
                                    </td>
                                    <td title={voiceDetail?.answerVerified ? 'Đã xác minh bắt máy' : 'Không xác minh bắt máy'}>
                                      {voiceDetail?.answerVerified ? 'Đã xác minh' : 'Không xác minh'}
                                    </td>
                                  </>
                                )}
                                {isSelectedSmsCampaign && (
                                  <td className="campaign-detail-sms-content-cell" title={smsDetail?.content || '-'}>
                                    {smsDetail?.content || '-'}
                                  </td>
                                )}
                                <td style={{ minWidth: 190 }}>
                                  {(a.triggeredAutomations || []).length === 0 ? '—' : (
                                    <div className="campaign-automation-inline-links">
                                      {(a.triggeredAutomations || []).map(trigger => (
                                        <button
                                          key={trigger.automationDetailId}
                                          type="button"
                                          className="campaign-automation-link"
                                          onClick={() => void handleViewAutomationById(trigger.automationId)}
                                          disabled={automationViewLoadingId === trigger.automationId}
                                          title="Xem tự động hóa được kích hoạt bởi kết quả này"
                                        >
                                          <Zap size={12} />
                                          {automationViewLoadingId === trigger.automationId ? 'Đang tải...' : trigger.automationName}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="campaign-detail-log-cell" title={detailLogTitle}>
                                  {renderCampaignDetailLog(a)}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                    <div className="campaign-input-data-pager">
                      <span>Hiển thị {actionDetailRangeStart}–{actionDetailRangeEnd} / {campaignDetailPageTotal} kết quả</span>
                      <div>
                        <button type="button" className="btn-icon" onClick={() => setActionDetailPage(page => Math.max(1, page - 1))} disabled={actionDetailPage <= 1 || loadingCampaignDetailPage}><ChevronDown size={14} style={{ transform: 'rotate(90deg)' }} /></button>
                        <span>Trang {actionDetailPage}/{actionDetailPageCount}</span>
                        <button type="button" className="btn-icon" onClick={() => setActionDetailPage(page => Math.min(actionDetailPageCount, page + 1))} disabled={actionDetailPage >= actionDetailPageCount || loadingCampaignDetailPage}><ChevronDown size={14} style={{ transform: 'rotate(-90deg)' }} /></button>
                      </div>
                    </div>
                  </>}
                </>
              )}

              {detailTab === 'automation' && (
                <div className="campaign-automation-detail-panel">
                  <div className="campaign-automation-toolbar">
                    <p>Danh sách tự động hóa liên quan đến chiến dịch này, kèm vai trò A/B của chiến dịch trong mỗi tự động hóa.</p>
                    <div className="campaign-automation-role-summary">
                      <span className="campaign-automation-summary-badge is-a"><i>A</i>Kích hoạt data · {relatedAutomationSourceCount}</span>
                      <span className="campaign-automation-summary-badge is-b"><i>B</i>Nhận data · {relatedAutomationTargetCount}</span>
                    </div>
                  </div>
                  <div className="campaign-automation-table-scroll">
                    {relatedAutomationsLoading ? (
                      <div className="campaign-automation-empty">Đang tải...</div>
                    ) : relatedAutomations.length === 0 ? (
                      <div className="campaign-automation-empty">Chưa có tự động hóa liên quan đến chiến dịch này.</div>
                    ) : (
                      <table className="campaign-grid campaign-automation-table">
                        <thead>
                          <tr>
                            <th style={{ minWidth: 190 }}>Loại</th>
                            <th style={{ minWidth: 150 }}>Trạng thái tự động hóa</th>
                            <th>Tên tự động hóa</th>
                            <th style={{ minWidth: 150, textAlign: 'right' }}>Hành động</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relatedAutomations.map(automation => {
                            const roles = [
                              automation.sourceCampaignId === selectedCampaignId ? 'A' : '',
                              automation.targetCampaignId === selectedCampaignId ? 'B' : ''
                            ].filter(Boolean)
                            const pairLabel = getCampaignAutomationLinkedCampaignLabel(automation, selectedCampaignId)
                            const eventLabel = automation.triggerConditions.map(formatAutomationTriggerLabel).join('; ') || 'Mọi kết quả'
                            return (
                              <tr key={automation.id}>
                                <td>
                                  <div className="campaign-automation-role-list">
                                    {roles.map(role => (
                                      <span key={role} className={`campaign-automation-row-type is-${role.toLowerCase()}`}>
                                        <i>{role}</i>{role === 'A' ? 'Kích hoạt data' : 'Nhận data'}
                                      </span>
                                    ))}
                                  </div>
                                </td>
                                <td>
                                  <span className={`campaign-automation-state ${automation.isActive ? 'is-active' : 'is-inactive'}`}>
                                    <i />{automation.isActive ? 'Đang chạy' : 'Tạm dừng'}
                                  </span>
                                </td>
                                <td>
                                  <div className="campaign-automation-name-cell">
                                    <button type="button" onClick={() => setViewingRelatedAutomation(automation)}>{automation.name}</button>
                                    <small>{pairLabel} · Sự kiện: {eventLabel}</small>
                                  </div>
                                </td>
                                <td>
                                  <div className="campaign-automation-row-actions">
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => void handleEditRelatedAutomation(automation)}
                                      disabled={automationEditLoadingId === automation.id}
                                    >
                                      {automationEditLoadingId === automation.id
                                        ? <RefreshCw size={13} className="spin" />
                                        : <Edit3 size={13} />}
                                      Sửa
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => setViewingRelatedAutomation(automation)}
                                    >
                                      <Eye size={13} /> Chi tiết
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {detailTab === 'automationActivation' && (
                <div className="campaign-automation-detail-panel">
                  <div className="campaign-automation-history-toolbar">
                    <p>Các tự động hóa được kích hoạt theo từng data, kèm kết quả chạy</p>
                    <label>
                      <span>Kết quả</span>
                      <select
                        value={automationExecutionStatus}
                        onChange={event => setAutomationExecutionStatus(event.target.value as AutomationExecutionStatus | '')}
                      >
                        {AUTOMATION_EXECUTION_STATUS_OPTIONS.map(option => (
                          <option key={option.value || 'all'} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="campaign-automation-table-scroll">
                    {automationExecutionsLoading ? (
                      <div className="campaign-automation-empty">Đang tải...</div>
                    ) : relatedAutomationExecutionTotal === 0 ? (
                      <div className="campaign-automation-empty">
                        {automationExecutionStatus
                          ? 'Không có lần kích hoạt phù hợp bộ lọc.'
                          : 'Chưa có lần kích hoạt tự động hóa nào.'}
                      </div>
                    ) : (
                      <table className="campaign-grid campaign-automation-table is-history">
                        <thead>
                          <tr>
                            <th style={{ minWidth: 150 }}>Thời gian</th>
                            <th style={{ minWidth: 170 }}>Data</th>
                            <th style={{ minWidth: 230 }}>Tự động hóa</th>
                            <th style={{ minWidth: 80 }}>Loại</th>
                            <th style={{ minWidth: 260 }}>Đích đến</th>
                            <th style={{ minWidth: 120 }}>Kết quả chạy</th>
                            <th style={{ minWidth: 220 }}>Chi tiết</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relatedAutomationExecutions.map(execution => {
                            const automation = relatedAutomationById.get(execution.automationId)
                            const automationName = execution.automationName || automation?.name || 'Tự động hóa'
                            const dataDisplay = getAutomationExecutionDataDisplay(execution)
                            const destinations = getAutomationExecutionDestinations(execution)
                            const result = getAutomationExecutionResult(execution)
                            return (
                              <tr key={execution.id}>
                                <td style={{ whiteSpace: 'nowrap' }}>{formatDisplayDateTime(execution.triggeredAt)}</td>
                                <td>
                                  <div className="campaign-automation-history-data">
                                    <strong>{dataDisplay.primary}</strong>
                                    {dataDisplay.secondary && <small>{dataDisplay.secondary}</small>}
                                  </div>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="campaign-automation-link"
                                    onClick={() => automation && setViewingRelatedAutomation(automation)}
                                    disabled={!automation}
                                    title="Xem tự động hóa"
                                  >
                                    <Zap size={12} />{automationName}
                                  </button>
                                </td>
                                <td>
                                  <span className={`campaign-automation-history-type is-${execution.campaignRole === 'source' ? 'a' : 'b'}`}>
                                    {execution.campaignRole === 'source' ? 'A' : 'B'}
                                  </span>
                                </td>
                                <td>
                                  {destinations.length > 0 ? (
                                    <div className="campaign-automation-destination-list">
                                      {destinations.map(destination => (
                                        <span
                                          key={`${destination.kind}:${destination.label}`}
                                          className={`campaign-automation-destination is-${destination.kind}`}
                                          title={destination.label}
                                        >
                                          {destination.kind === 'campaign' ? <Layers size={13} /> : <FolderOpen size={13} />}
                                          <span>{destination.label}</span>
                                        </span>
                                      ))}
                                    </div>
                                  ) : '—'}
                                </td>
                                <td><span className={`campaign-automation-result ${result.tone}`}>{result.label}</span></td>
                                <td className="campaign-automation-history-detail" title={execution.errorMessage || execution.targetDataGroupSyncError || execution.targetResultStatus || ''}>
                                  {execution.errorMessage || execution.targetDataGroupSyncError || execution.targetResultStatus || '—'}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                  {relatedAutomationExecutionTotal > 0 && (
                    <div className="campaign-input-data-pager">
                      <span>Hiển thị {automationExecutionRangeStart}–{automationExecutionRangeEnd} / {relatedAutomationExecutionTotal} lần kích hoạt</span>
                      <div>
                        <button type="button" className="btn-icon" onClick={() => setAutomationExecutionPage(page => Math.max(1, page - 1))} disabled={automationExecutionPage <= 1 || automationExecutionsLoading}><ChevronDown size={14} style={{ transform: 'rotate(90deg)' }} /></button>
                        <span>Trang {automationExecutionPage}/{automationExecutionPageCount}</span>
                        <button type="button" className="btn-icon" onClick={() => setAutomationExecutionPage(page => Math.min(automationExecutionPageCount, page + 1))} disabled={automationExecutionPage >= automationExecutionPageCount || automationExecutionsLoading}><ChevronDown size={14} style={{ transform: 'rotate(-90deg)' }} /></button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Email link tracking */}
              {detailTab === 'emailLinks' && (
                <div className="find-data-log-panel">
                  <div className="detail-export-bar detail-filter-bar find-data-log-toolbar">
                    <div className="find-data-log-toolbar-left">
                      <button
                        className="btn btn-secondary"
                        onClick={handleLoadEmailCampaignLinks}
                        disabled={emailLinkTabLoading}
                        title="Tải lại link email"
                      >
                        <RefreshCw size={14} className={emailLinkTabLoading ? 'spin' : ''} /> Tải lại
                      </button>
                    </div>
                    <div className="detail-filter-actions">
                      <span className="campaign-relation-breakdown-chip success">
                        Tổng click: {formatCount(totalEmailLinkClicks)}
                      </span>
                    </div>
                  </div>
                  {emailLinkTabLoading ? (
                    <div className="find-data-log-empty text-center text-secondary">Đang tải...</div>
                  ) : selectedCampaignEmailLinkTrackings.length === 0 ? (
                    <div className="find-data-log-empty text-center text-muted">Chưa có link email</div>
                  ) : (
                    <table className="campaign-grid" style={{ fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th style={{ width: 48 }}>STT</th>
                          <th>Link</th>
                          <th>Số click</th>
                          <th>Số email</th>
                          <th>Số link</th>
                          <th>Click đầu</th>
                          <th>Click cuối</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedCampaignEmailLinkTrackings.map((item: EmailCampaignLinkTrackingSummary, index: number) => (
                          <tr key={item.url}>
                            <td>{index + 1}</td>
                            <td className="find-data-log-link-cell" title={item.url}>
                              <a
                                className="find-data-log-link"
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {item.url}
                              </a>
                            </td>
                            <td title={formatCount(item.clickCount)}>
                              <strong>{formatCount(item.clickCount)}</strong>
                            </td>
                            <td title={formatCount(item.emailCount)}>{formatCount(item.emailCount)}</td>
                            <td title={formatCount(item.linkCount)}>{formatCount(item.linkCount)}</td>
                            <td title={formatDisplayDateTime(item.firstClickedAt || undefined)} style={{ whiteSpace: 'nowrap' }}>
                              {formatDisplayDateTime(item.firstClickedAt || undefined)}
                            </td>
                            <td title={formatDisplayDateTime(item.lastClickedAt || undefined)} style={{ whiteSpace: 'nowrap' }}>
                              {formatDisplayDateTime(item.lastClickedAt || undefined)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* Tab: Find-data run events */}
              {detailTab === 'findDataLog' && (
                <div className="find-data-log-panel">
                  <div className="detail-export-bar detail-filter-bar find-data-log-toolbar">
                    <div className="find-data-log-toolbar-left">
                      <button
                        className="btn btn-secondary"
                        onClick={handleLoadFindDataLog}
                        disabled={loadingCampaignRunEvents}
                        title="Tải lại log tìm kiếm"
                      >
                        <RefreshCw size={14} className={loadingCampaignRunEvents ? 'spin' : ''} /> Tải lại
                      </button>
                    </div>
                    <div className="detail-filter-actions">
                      {canViewAllFindDataLogs && (
                        <div className="report-dropdown-field detail-filter-dropdown-field find-data-log-scope-field">
                          <button
                            type="button"
                            className={`report-filter-button detail-filter-button ${openDetailDropdown === 'findDataLogScope' ? 'active' : ''}`}
                            onClick={event => handleDetailDropdownToggle(
                              'findDataLogScope',
                              event.currentTarget,
                              180,
                              getDetailOptionPopoverHeight(2)
                            )}
                            disabled={loadingCampaignRunEvents}
                            title="Chọn phạm vi log tìm data"
                          >
                            <strong>{getFindDataLogScopeLabel(findDataLogScope)}</strong>
                            <ChevronDown size={14} />
                          </button>
                          {openDetailDropdown === 'findDataLogScope' && detailPopoverPosition && (
                            <div
                              className="report-filter-popover detail-filter-popover"
                              style={{
                                top: detailPopoverPosition.top ?? 'auto',
                                bottom: detailPopoverPosition.bottom ?? 'auto',
                                left: detailPopoverPosition.left,
                                width: detailPopoverPosition.width
                              }}
                            >
                              <div className="report-option-list">
                                {([
                                  { value: 'visible', label: 'Log tìm kiếm' },
                                  { value: 'all', label: 'Tất cả log' }
                                ] as Array<{ value: FindDataLogScope; label: string }>).map(option => (
                                  <button
                                    key={option.value}
                                    type="button"
                                    className={`report-option-button ${findDataLogScope === option.value ? 'selected' : ''}`}
                                    onClick={() => {
                                      setFindDataLogScope(option.value)
                                      closeDetailDropdown()
                                    }}
                                  >
                                    {option.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                      <button
                        className="btn btn-secondary"
                        onClick={handleExportFindDataLog}
                        disabled={loadingCampaignRunEvents || findDataLogRows.length === 0}
                        title="Xuất log tìm data ra Excel"
                      >
                        <Download size={14} /> Xuất Excel
                      </button>
                    </div>
                  </div>
                  {loadingCampaignRunEvents ? (
                    <div className="find-data-log-empty text-center text-secondary">Đang tải...</div>
                  ) : campaignRunEvents.length === 0 ? (
                    <div className="find-data-log-empty text-center text-muted">Chưa có log tìm data</div>
                  ) : (
                    <div className="find-data-log-table-shell">
                      <div
                        className="find-data-log-table-wrap"
                        ref={findDataLogTableWrapRef}
                        onScroll={handleFindDataLogTableScroll}
                      >
                        <table className="campaign-grid find-data-log-grid" style={{ fontSize: 12 }}>
                          <colgroup>
                            <col className="find-data-log-col-time" />
                            <col className="find-data-log-col-source" />
                            <col className="find-data-log-col-action" />
                          </colgroup>
                          <thead>
                            <tr>
                              <th>Thời gian</th>
                              <th>Nguồn</th>
                              <th>Hành động</th>
                              <th>Trạng thái</th>
                              <th>Số lượng</th>
                              <th>STT</th>
                              <th>Link</th>
                              <th>Tên</th>
                              <th>UID</th>
                              <th>Nội dung</th>
                              <th>SĐT</th>
                              <th>Link Zalo</th>
                              <th>Link post</th>
                              <th>Keyword</th>
                              <th>Chứa keyword</th>
                              <th>Prompt gửi AI</th>
                              <th>Kết quả AI</th>
                              <th>Kiểm tra ý nghĩa AI</th>
                            </tr>
                          </thead>
                          <tbody>
                            {findDataLogRows.map(row => (
                              <tr key={row.key}>
                                <td title={row.timeLabel} style={{ whiteSpace: 'nowrap' }}>{row.timeLabel}</td>
                                <td title={row.source}>{row.source}</td>
                                <td className="find-data-log-cell-text" title={row.action}>{row.action}</td>
                                <td title={row.statusLabel}>
                                  <span style={{ color: row.statusColor }}>{row.statusLabel}</span>
                                </td>
                                <td title={row.elementCount}>{row.elementCount}</td>
                                <td title={row.itemIndex}>{row.itemIndex}</td>
                                <td className="find-data-log-link-cell" title={row.link || '-'}>
                                  {row.link ? (
                                    <a
                                      className="find-data-log-link"
                                      href={row.link}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      {row.link}
                                    </a>
                                  ) : '-'}
                                </td>
                                <td className="find-data-log-cell-text" title={row.name || '-'}>{row.name || '-'}</td>
                                <td className="find-data-log-cell-text" title={row.uid || '-'}>{row.uid || '-'}</td>
                                <td className="find-data-log-content-cell" title={row.contentText || '-'}>{row.contentText || '-'}</td>
                                <td className="find-data-log-cell-text" title={row.phones || '-'}>{row.phones || '-'}</td>
                                <td className="find-data-log-link-cell" title={row.zaloGroupLinks || '-'}>{row.zaloGroupLinks || '-'}</td>
                                <td className="find-data-log-link-cell" title={row.postLinks || '-'}>{row.postLinks || '-'}</td>
                                <td className="find-data-log-cell-text" title={row.keyword || '-'}>{row.keyword || '-'}</td>
                                <td title={row.matchedKeyword}>{row.matchedKeyword}</td>
                                <td className="find-data-log-content-cell" title={row.aiFinalPrompt || '-'}>{row.aiFinalPrompt || '-'}</td>
                                <td className="find-data-log-content-cell" title={row.aiRawResult || '-'}>{row.aiRawResult || '-'}</td>
                                <td className="find-data-log-cell-text" title={row.aiMeaningCheck}>{row.aiMeaningCheck}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div
                        className="find-data-log-x-scroll"
                        ref={findDataLogXScrollRef}
                        onScroll={handleFindDataLogXScroll}
                      >
                        <div className="find-data-log-x-scroll-spacer" />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Comment seeding post-search run events */}
              {detailTab === 'postSearchLog' && (
                <div className="find-data-log-panel">
                  <div className="detail-export-bar detail-filter-bar find-data-log-toolbar">
                    <div className="find-data-log-toolbar-left">
                      <button
                        className="btn btn-secondary"
                        onClick={handleLoadPostSearchLog}
                        disabled={loadingCampaignRunEvents}
                        title={`Tải lại ${postSearchLogLabel.toLowerCase()}`}
                      >
                        <RefreshCw size={14} className={loadingCampaignRunEvents ? 'spin' : ''} /> Tải lại
                      </button>
                    </div>
                    <div className="detail-filter-actions">
                      <button
                        className="btn btn-secondary"
                        onClick={handleExportPostSearchLog}
                        disabled={loadingCampaignRunEvents || postSearchLogRows.length === 0}
                        title={`Xuất ${postSearchLogLabel.toLowerCase()} ra Excel`}
                      >
                        <Download size={14} /> Xuất Excel
                      </button>
                    </div>
                  </div>
                  {loadingCampaignRunEvents ? (
                    <div className="find-data-log-empty text-center text-secondary">Đang tải...</div>
                  ) : postSearchLogRows.length === 0 ? (
                    <div className="find-data-log-empty text-center text-muted">Chưa có {postSearchLogLabel.toLowerCase()}</div>
                  ) : (
                    <div className="find-data-log-table-shell">
                      <div
                        className="find-data-log-table-wrap"
                        ref={findDataLogTableWrapRef}
                        onScroll={handleFindDataLogTableScroll}
                      >
                        <table className="campaign-grid find-data-log-grid" style={{ fontSize: 12 }}>
                          <colgroup>
                            <col className="find-data-log-col-time" />
                            <col className="find-data-log-col-action" />
                          </colgroup>
                          <thead>
                            <tr>
                              <th>Thời gian</th>
                              <th>Hành động</th>
                              <th>Trạng thái</th>
                              <th>STT</th>
                              <th>{postSearchLogLinkLabel}</th>
                              <th>{postSearchLogContentLabel}</th>
                              <th>Keyword</th>
                              <th>Chứa keyword</th>
                              <th>Prompt gửi AI</th>
                              <th>Kết quả AI</th>
                              <th>Kiểm tra ý nghĩa AI</th>
                            </tr>
                          </thead>
                          <tbody>
                            {postSearchLogRows.map(row => (
                              <tr key={row.key}>
                                <td title={row.timeLabel} style={{ whiteSpace: 'nowrap' }}>{row.timeLabel}</td>
                                <td className="find-data-log-cell-text" title={row.action}>{row.action}</td>
                                <td title={row.statusLabel}>
                                  <span style={{ color: row.statusColor }}>{row.statusLabel}</span>
                                </td>
                                <td title={row.itemIndex}>{row.itemIndex}</td>
                                <td className="find-data-log-link-cell" title={row.link || '-'}>
                                  {row.link ? (
                                    <a
                                      className="find-data-log-link"
                                      href={row.link}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      {row.link}
                                    </a>
                                  ) : '-'}
                                </td>
                                <td className="find-data-log-content-cell" title={row.contentText || '-'}>{row.contentText || '-'}</td>
                                <td className="find-data-log-cell-text" title={row.keyword || '-'}>{row.keyword || '-'}</td>
                                <td title={row.matchedKeyword}>{row.matchedKeyword}</td>
                                <td className="find-data-log-content-cell" title={row.aiFinalPrompt || '-'}>{row.aiFinalPrompt || '-'}</td>
                                <td className="find-data-log-content-cell" title={row.aiRawResult || '-'}>{row.aiRawResult || '-'}</td>
                                <td className="find-data-log-cell-text" title={row.aiMeaningCheck}>{row.aiMeaningCheck}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div
                        className="find-data-log-x-scroll"
                        ref={findDataLogXScrollRef}
                        onScroll={handleFindDataLogXScroll}
                      >
                        <div className="find-data-log-x-scroll-spacer" />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Find-data campaigns feeding this campaign */}
              {detailTab === 'findDataCampaigns' && (
                renderCampaignRelationSummaries('Chưa có chiến dịch tìm data liên kết.')
              )}

              {/* Tab: Campaigns receiving data from this find-data campaign */}
              {detailTab === 'sourceCampaigns' && (
                renderCampaignRelationSummaries('Chưa có chiến dịch nguồn liên kết.')
              )}

              {/* Tab: Campaign run history, paged by immutable log ID */}
              {detailTab === 'runLog' && (
                selectedCampaignId && loadingCampaignLogIds[selectedCampaignId] && !selectedCampaignLog ? (
                  <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>Đang tải lịch sử chạy...</div>
                ) : runLogEntries.length === 0 && !loadingCampaignRunEvents ? (
                  <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>Chưa có lịch sử chạy</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {runLogEntries.length > 0 && (
                      <table className="campaign-grid" style={{ fontSize: 12 }}>
                        <thead>
                          <tr>
                            <th>Thời gian</th>
                            <th>Nội dung</th>
                          </tr>
                        </thead>
                        <tbody>
                          {runLogEntries.map(entry => {
                            const screenshotEvent = entry.screenshotEventId
                              ? screenshotEventById.get(entry.screenshotEventId)
                              : undefined
                            const canPreviewScreenshot = !!screenshotEvent && !!getScreenshotPath(screenshotEvent)
                            return (
                              <tr key={entry.key}>
                                <td title={entry.timestamp || '-'} style={{ whiteSpace: 'nowrap' }}>{entry.timestamp || '-'}</td>
                                <td className="campaign-detail-log-cell" title={entry.message || '-'}>
                                  <span>{entry.message}</span>
                                  {screenshotEvent && (
                                    <button
                                      type="button"
                                      className="run-log-screenshot-button"
                                      onClick={() => handlePreviewScreenshot(screenshotEvent)}
                                      disabled={!canPreviewScreenshot}
                                      title={canPreviewScreenshot ? 'Xem ảnh screenshot' : 'Không tìm thấy file ảnh'}
                                    >
                                      Xem
                                    </button>
                                  )}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}

                    {selectedCampaignLog?.hasOlder && selectedCampaignId && (
                      <button type="button" className="btn btn-secondary" disabled={!!loadingCampaignLogIds[selectedCampaignId]}
                        onClick={() => { void loadOlderHistory()
                          .catch(error => showAlert(error instanceof Error ? error.message : 'Không thể tải lịch sử.', 'error')) }}>
                        {loadingCampaignLogIds[selectedCampaignId] ? 'Đang tải...' : 'Tải lịch sử cũ hơn'}
                      </button>
                    )}
                    {loadingCampaignRunEvents && (
                      <div className="text-center text-secondary" style={{ padding: 12, fontSize: 12 }}>Đang tải screenshot...</div>
                    )}
                  </div>
                )
              )}

              {/* Tab: Account info from the latest account or campaign focus */}
              {detailTab === 'randomRun' && randomRunAccount && selectedCampaignSummary && <FacebookRandomRunPanel
                key={`${randomRunAccount.id}:${selectedCampaignSummary.id}`} account={randomRunAccount} campaignId={selectedCampaignSummary.id}
                active={isActive && detailDockOpen && !randomPlanAccount}/>
              }
                {detailTab === 'accountInfo' && (
                accountInfoAccount ? (
                  <AccountInfoView key={accountInfoAccount.id} account={accountInfoAccount} mode="dock" hideTitle={accountOnly} />
                ) : (
                  <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>
                    Không tìm thấy tài khoản
                  </div>
                )
              )}

              {/* Tab: Hành động tài khoản mà chiến dịch đang chọn dùng (chỉ đọc, tải khi mở tab) */}
              {detailTab === 'accountActions' && selectedCampaignSummary && (
                <CampaignAccountActionsTab
                  key={selectedCampaignSummary.id}
                  campaign={selectedCampaignSummary}
                  accountGroupName={selectedCampaignAccount?.accountGroupName}
                  refreshKey={accountActionsRevision}
                  live={selectedCampaignLimitLive}
                  onCount={(campaignId, count) => setAccountActionsCount({ campaignId, count })}
                  onActionsChanged={() => { setLimitProgressForce(value => value + 1); onDiagnosticsChanged?.() }}
                  onEditLimits={canEditCampaign(selectedCampaignSummary.status) ? () => { void handleOpenLimitUpdate(selectedCampaignSummary) } : undefined}
                />
              )}

              {/* Tab: Data tìm được của chiến dịch quét data website (SĐT hiện đầy đủ, anh chốt 21/11/2026) */}
              {detailTab === 'foundData' && isSelectedWebFindDataCampaign && selectedWebScanSite && (
                <>
                  <div className="find-data-export-bar">
                    <div className="find-data-export-options">
                      <span>{webFoundRecords.length.toLocaleString('vi-VN')} SĐT từ {WEB_SCAN_SITE_LABELS[selectedWebScanSite]}</span>
                    </div>
                    <button
                      className="btn btn-secondary btn-sm"
                      disabled={loadingCampaignDetails || webFoundRecords.length === 0}
                      onClick={handleExportWebFoundData}
                    >
                      Xuất Excel
                    </button>
                  </div>
                  {loadingCampaignDetails ? (
                    <div className="empty-state-text">Đang tải data...</div>
                  ) : webFoundRecords.length === 0 ? (
                    <div className="empty-state-text">Chưa có data nào.</div>
                  ) : (
                    <div className="stepper-grid-container">
                      <table className="campaign-grid">
                        <thead>
                          <tr>
                            <th className="campaign-grid-index-col">STT</th>
                            <th>SĐT</th>
                            <th>{selectedWebScanSite === 'yellowpages' ? 'Tên doanh nghiệp' : 'Tên người đăng'}</th>
                            {webFoundColumns.map(column => <th key={column.key}>{column.label}</th>)}
                            <th>Từ khoá</th>
                          </tr>
                        </thead>
                        <tbody>
                          {webFoundRecords.slice(0, 1000).map((record, index) => (
                            <tr key={record.phone}>
                              <td className="campaign-grid-index-col">{index + 1}</td>
                              <td>{record.phone}</td>
                              <td>{record.name || '-'}</td>
                              {webFoundColumns.map(column => (
                                <td key={column.key} title={record.fields[column.key] || ''}>
                                  {column.key === 'link' && record.fields.link
                                    ? <a href={record.fields.link} target="_blank" rel="noreferrer">{record.fields.link}</a>
                                    : (record.fields[column.key] || '-').slice(0, 200)}
                                </td>
                              ))}
                              <td>{record.keyword || '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {webFoundRecords.length > 1000 && (
                        <div className="schedule-hint">Đang hiện 1.000 SĐT đầu tiên; bấm Xuất Excel để lấy đủ {webFoundRecords.length.toLocaleString('vi-VN')} SĐT.</div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Tab: Found data extracted by facebook_find_data_group */}
              {detailTab === 'foundData' && isSelectedTiktokCollectCampaign && selectedTiktokCollect && (
                <>
                  <div className="find-data-export-bar">
                    <div className="find-data-export-options">
                      <span>{tiktokFoundOwners.length.toLocaleString('vi-VN')} tài khoản TikTok đã comment</span>
                    </div>
                    <button
                      className="btn btn-secondary btn-sm"
                      disabled={loadingCampaignDetails || tiktokFoundOwners.length === 0}
                      onClick={handleExportTiktokFoundData}
                    >
                      Xuất Excel
                    </button>
                  </div>
                  {loadingCampaignDetails ? (
                    <div className="empty-state-text">Đang tải data...</div>
                  ) : tiktokFoundOwners.length === 0 ? (
                    <div className="empty-state-text">Chưa có data nào.</div>
                  ) : (
                    <div className="stepper-grid-container">
                      <table className="campaign-grid">
                        <thead>
                          <tr>
                            <th className="campaign-grid-index-col">STT</th>
                            <th>Tài khoản</th>
                            <th>SĐT</th>
                            <th>Email</th>
                            {tiktokFoundColumns(selectedTiktokCollect.fields)
                              .filter(column => column.key !== 'username' && column.key !== 'profileUrl')
                              .map(column => <th key={column.key}>{column.label}</th>)}
                            <th>Số video đã comment</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tiktokFoundOwners.slice(0, 1000).map((owner, index) => {
                            const contacts = extractTiktokBioContacts(owner.bio)
                            return (
                              <tr key={owner.username}>
                                <td className="campaign-grid-index-col">{index + 1}</td>
                                <td><a href={`https://www.tiktok.com/@${owner.username}`} target="_blank" rel="noreferrer">@{owner.username}</a></td>
                                <td>{contacts.phones.join(', ') || '-'}</td>
                                <td>{contacts.emails.join(', ') || '-'}</td>
                                {tiktokFoundColumns(selectedTiktokCollect.fields)
                                  .filter(column => column.key !== 'username' && column.key !== 'profileUrl')
                                  .map(column => {
                                    const value = tiktokCollectFieldValue(owner, column.key)
                                    return (
                                      <td key={column.key} title={value}>
                                        {column.key === 'videoUrl' && value
                                          ? <a href={value} target="_blank" rel="noreferrer">{value}</a>
                                          : (value || '-').slice(0, 200)}
                                      </td>
                                    )
                                  })}
                                <td>{owner.commentCount.toLocaleString('vi-VN')}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                      {tiktokFoundOwners.length > 1000 && (
                        <div className="schedule-hint">Đang hiện 1.000 tài khoản đầu tiên; bấm Xuất Excel để lấy đủ {tiktokFoundOwners.length.toLocaleString('vi-VN')} tài khoản.</div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Tab: Data tìm được của TikTok - Tìm kiếm & tương tác (tài khoản + video, mỗi kết quả một dòng) */}
              {detailTab === 'foundData' && isSelectedTiktokSearchCampaign && (
                <>
                  <div className="find-data-export-bar">
                    <div className="find-data-export-options">
                      <span data-tiktok-search-found-count>
                        {`${tiktokSearchFound.filter(row => row.kind === 'account').length.toLocaleString('vi-VN')} tài khoản, ${tiktokSearchFound.filter(row => row.kind === 'video').length.toLocaleString('vi-VN')} video tìm được`}
                      </span>
                    </div>
                    <button
                      className="btn btn-secondary btn-sm"
                      disabled={loadingCampaignDetails || tiktokSearchFound.length === 0}
                      onClick={handleExportTiktokSearchFound}
                    >
                      Xuất Excel
                    </button>
                  </div>
                  {loadingCampaignDetails ? (
                    <div className="empty-state-text">Đang tải data...</div>
                  ) : tiktokSearchFound.length === 0 ? (
                    <div className="empty-state-text">Chưa có data nào.</div>
                  ) : (
                    <div className="stepper-grid-container">
                      <table className="campaign-grid" data-tiktok-search-found>
                        <thead>
                          <tr>
                            <th className="campaign-grid-index-col">STT</th>
                            {TIKTOK_SEARCH_FOUND_COLUMNS.filter(column => column.key !== 'profileUrl' && column.key !== 'videoCount')
                              .map(column => <th key={column.key}>{column.key === 'username' ? 'Tài khoản' : column.label}</th>)}
                            <th>SĐT</th>
                            <th>Email</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tiktokSearchFound.slice(0, 1000).map((row, index) => {
                            const contacts = extractTiktokBioContacts(row.bio)
                            return (
                              <tr key={`${row.kind}:${row.videoUrl || row.username}`}>
                                <td className="campaign-grid-index-col">{index + 1}</td>
                                {TIKTOK_SEARCH_FOUND_COLUMNS.filter(column => column.key !== 'profileUrl' && column.key !== 'videoCount').map(column => {
                                  const value = tiktokSearchFoundValue(row, column.key)
                                  if (column.key === 'username') {
                                    return <td key={column.key}><a href={`https://www.tiktok.com/@${row.username}`} target="_blank" rel="noreferrer">@{row.username}</a></td>
                                  }
                                  return (
                                    <td key={column.key} title={value}>
                                      {(column.key === 'videoUrl' || column.key === 'bioLink') && value
                                        ? <a href={value.split(' ')[0]} target="_blank" rel="noreferrer">{value}</a>
                                        : (value || '-').slice(0, 200)}
                                    </td>
                                  )
                                })}
                                <td>{contacts.phones.join(', ') || '-'}</td>
                                <td>{contacts.emails.join(', ') || '-'}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                      {tiktokSearchFound.length > 1000 && (
                        <div className="schedule-hint">Đang hiện 1.000 kết quả đầu tiên; bấm Xuất Excel để lấy đủ {tiktokSearchFound.length.toLocaleString('vi-VN')} kết quả.</div>
                      )}
                    </div>
                  )}
                </>
              )}

              {detailTab === 'foundData' && !isSelectedWebFindDataCampaign && !isSelectedTiktokCollectCampaign && !isSelectedTiktokSearchCampaign && (
                <>
                  {foundDataShowsViewPicker && (
                    <fieldset className="find-data-view-picker">
                      <legend>Hiển thị</legend>
                      <label className={`find-data-view-option${!foundDataAdminView ? ' active' : ''}`}>
                        <input
                          type="radio"
                          name="found-data-view"
                          value="groups"
                          checked={!foundDataAdminView}
                          onChange={() => setFoundDataView('groups')}
                        />
                        <span>Danh sách group</span>
                      </label>
                      <label
                        className={`find-data-view-option${foundDataAdminView ? ' active' : ''}${foundDataAdminViewAvailable ? '' : ' disabled'}`}
                        title={foundDataAdminViewAvailable ? undefined : 'Chiến dịch không bật "Lấy thông tin quản trị viên của group"'}
                      >
                        <input
                          type="radio"
                          name="found-data-view"
                          value="admins"
                          checked={foundDataAdminView}
                          disabled={!foundDataAdminViewAvailable}
                          onChange={() => setFoundDataView('admins')}
                        />
                        <span>Danh sách quản trị viên</span>
                      </label>
                      {!foundDataAdminViewAvailable && (
                        <span className="find-data-view-hint">Chiến dịch không bật "Lấy thông tin quản trị viên của group".</span>
                      )}
                    </fieldset>
                  )}
                  <div className="find-data-export-bar">
                    {foundDataAdminView ? (
                      <div className="find-data-admin-summary" role="status">
                        {foundGroupAdmins && foundGroupAdmins.rows.length > 0 ? (
                          <>
                            <span><b>{foundGroupAdmins.rows.length.toLocaleString('vi-VN')}</b> dòng</span>
                            <span><b>{foundGroupAdmins.people.toLocaleString('vi-VN')}</b> quản trị viên</span>
                            <span><b>{foundGroupAdmins.peopleWithPhone.toLocaleString('vi-VN')}</b> người có SĐT</span>
                            <span><b>{foundGroupAdmins.peopleWithEmail.toLocaleString('vi-VN')}</b> người có email</span>
                            <span>từ <b>{foundGroupAdmins.groupsListed.toLocaleString('vi-VN')}</b>/{foundGroupAdmins.groupsScanned.toLocaleString('vi-VN')} group</span>
                          </>
                        ) : null}
                      </div>
                    ) : (
                    <div className="find-data-export-options">
                      {FOUND_DATA_EXPORT_OPTIONS.map(option => (
                        <label key={option.kind} className="schedule-checkbox-label">
                          <input
                            type="checkbox"
                            checked={foundDataExportKinds.has(option.kind)}
                            onChange={() => toggleFoundDataExportKind(option.kind)}
                            disabled={loadingCampaignDetails}
                          />
                          <span>{option.label}</span>
                        </label>
                      ))}
                    </div>
                    )}
                    <button
                      className="btn btn-secondary"
                      onClick={() => { void handleExportFoundData() }}
                      disabled={loadingCampaignDetails || exportingFoundData || (foundDataAdminView
                        ? !foundGroupAdmins || foundGroupAdmins.rows.length === 0
                        : selectedFoundDataItems.length === 0)}
                      title={foundDataAdminView ? 'Xuất toàn bộ quản trị viên ra Excel' : 'Xuất data tìm được ra Excel'}
                    >
                      <Download size={14} /> {exportingFoundData ? 'Đang xuất...' : foundDataAdminView ? 'Xuất Excel danh sách quản trị viên' : 'Xuất Excel'}
                    </button>
                  </div>
                  {!loadingCampaignDetails && foundGroupCardKeys.length > 0 && (
                    foundGroupCardsStatus === 'loading' || foundGroupCardsStatus === 'failed' || foundGroupCards?.truncated
                  ) && (
                    <div className="find-data-cards-note" role="status">
                      {foundGroupCardsStatus === 'loading'
                        ? 'Đang đọc thêm số liệu nhóm (số bài, trạng thái tham gia, bạn bè trong nhóm) từ log chạy...'
                        : foundGroupCardsStatus === 'failed'
                          ? (
                            <>
                              Chưa đọc được log chạy nên một số cột của nhóm còn trống.
                              <button type="button" className="find-data-cards-retry" onClick={retryFoundGroupCards}>Thử lại</button>
                            </>
                          )
                          : 'Log chạy quá dài, một số nhóm cũ có thể thiếu số liệu.'}
                    </div>
                  )}
                  {loadingCampaignDetails ? (
                    <div className="text-center text-secondary" style={{ padding: 16 }}>Đang tải...</div>
                  ) : foundDataAdminView ? (
                    <>
                      {foundGroupAdminNote && <div className="find-data-cards-note">{foundGroupAdminNote}</div>}
                      {!foundGroupAdmins || foundGroupAdmins.rows.length === 0 ? (
                        <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>Chưa có quản trị viên nào</div>
                      ) : (
                        <div className="find-data-result-table-wrap">
                          <table className="campaign-grid find-data-result-grid find-data-result-grid-wide find-data-admin-grid" style={{ fontSize: 12 }}>
                            <thead>
                              <tr>
                                <th>Quản trị viên</th>
                                <th>UID</th>
                                <th>Số điện thoại</th>
                                <th>Email</th>
                                <th title="Đã mở được trang cá nhân để đọc thông tin liên hệ chưa">Trang cá nhân</th>
                                <th>Group</th>
                                <th className="find-data-number-cell" title="Số thành viên của nhóm">Thành viên</th>
                                <th className="find-data-number-cell" title="Số bài viết mỗi ngày Facebook hiển thị">Bài/ngày</th>
                                <th title="Nhóm công khai hay riêng tư">Riêng tư</th>
                                <th title="Tài khoản tìm đã tham gia nhóm chưa">Tham gia</th>
                                <th>Từ khoá</th>
                                <th>Tài khoản</th>
                                <th>Thời gian</th>
                              </tr>
                            </thead>
                            <tbody>
                              {foundGroupAdminTableRows}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  ) : foundDataItems.length === 0 ? (
                    <div className="text-center text-muted" style={{ padding: 16, fontSize: 12 }}>Chưa tìm thấy data nào</div>
                  ) : (
                    <div className="find-data-result-table-wrap">
                    <table
                      className={`campaign-grid find-data-result-grid${foundDataShowsGroupColumns || foundDataShowsProfileColumns || foundDataShowsSearchKeywordColumn ? ' find-data-result-grid-wide' : ''}`}
                      style={{ fontSize: 12 }}
                    >
                      <thead>
                        <tr>
                          <th>Loại data</th>
                          <th>Giá trị</th>
                          <th>Tên</th>
                          {foundDataShowsGroupColumns && (
                            <>
                              <th className="find-data-number-cell" title="Số thành viên của nhóm">Thành viên</th>
                              <th className="find-data-number-cell" title="Số bài viết mỗi ngày Facebook hiển thị">Bài/ngày</th>
                              <th title="Nhóm công khai hay riêng tư">Riêng tư</th>
                              <th title="Tài khoản tìm đã tham gia nhóm chưa">Tham gia</th>
                              <th className="find-data-number-cell" title="Số bài viết chưa đọc trong nhóm đã tham gia">Bài chưa đọc</th>
                              <th title="Tài khoản tìm là thành viên nhóm từ tháng">Tham gia từ</th>
                              <th className="find-data-number-cell" title="Số bạn bè của tài khoản tìm là thành viên nhóm">Bạn bè trong nhóm</th>
                            </>
                          )}
                          {foundDataShowsAdminColumn && (
                            <th title="Quản trị viên của nhóm: tên, số điện thoại, email Facebook hiển thị công khai">Quản trị viên</th>
                          )}
                          {foundDataShowsProfileColumns && (
                            <>
                              <th title="Trang Facebook của người đăng bài, bình luận hoặc thành viên group">Link Facebook</th>
                              <th title="Nơi tìm ra data">Nguồn</th>
                            </>
                          )}
                          <th>Tài khoản</th>
                          <th>{isSelectedFindDataSearchCampaign ? 'Từ khoá' : 'Group'}</th>
                          {foundDataShowsSearchKeywordColumn && <th title="Từ khoá tìm kiếm trong group đã ra data này">Từ khoá tìm</th>}
                          {foundDataShowsSourceColumn && <th title="Bài / comment / group đã ra data này; bấm để xem đủ nguồn">{FIND_DATA_SOURCE_COLUMN_LABEL}</th>}
                          <th>Thời gian</th>
                        </tr>
                      </thead>
                      <tbody>
                        {foundDataTableRows}
                      </tbody>
                    </table>
                    </div>
                  )}
                  {foundSourcePanelItem && foundSourcePanelItem.campaignId === selectedCampaignId && (
                    <FindDataSourcesPanel
                      subtitle={foundSourcePanelItem.label}
                      showCampaign={false}
                      load={foundSourcePanelLoader}
                      onClose={() => setFoundSourcePanelItem(null)}
                    />
                  )}
                </>
              )}
              </div>
                </>
              )}
            </div>
          )}
        </div>
        </CampaignSidePane>
      </div>
      {campaignActionMenu}
    </div>
  )
}
