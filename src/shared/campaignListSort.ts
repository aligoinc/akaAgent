/**
 * Sắp xếp danh sách chiến dịch Desktop (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md mục 3).
 * Thứ tự trang do DB quyết định (V785 `aka_agent_desktop_campaign_page`, phân trang trên DB); file này giữ chữ hiển thị,
 * chiều mặc định, cột ngày theo cách sắp, đọc / ghi cách sắp đã lưu và kiểm giá trị trước khi gửi xuống DB.
 * Chữ hiển thị là bản nháp, chờ anh duyệt (mục 6 của phương án).
 */
import type { DesktopCampaignSort, DesktopCampaignSortBy, DesktopCampaignSortDir } from './desktopUiReads'
import { DESKTOP_CAMPAIGN_SORT_BYS, DESKTOP_CAMPAIGN_SORT_DIRS } from './desktopUiReads'

export const DEFAULT_CAMPAIGN_LIST_SORT: DesktopCampaignSort = { by: 'default', dir: 'desc' }

export interface CampaignListSortOption {
  by: DesktopCampaignSortBy
  /** Tên trong ô Sắp xếp. */
  label: string
  /** Cột ngày mà ô Thời gian lọc theo (câu 5: Mặc định, Lịch gửi, Tên lọc theo lịch gửi). */
  column: string
  /** Tiêu đề cột ngày cuối bảng. */
  header: string
}

export const CAMPAIGN_LIST_SORT_OPTIONS: readonly CampaignListSortOption[] = [
  { by: 'default', label: 'Mặc định', column: 'Lịch gửi', header: 'Ngày gửi' },
  { by: 'created', label: 'Ngày tạo', column: 'Ngày tạo', header: 'Ngày tạo' },
  { by: 'last_run', label: 'Ngày chạy', column: 'Ngày chạy', header: 'Chạy gần nhất' },
  { by: 'updated', label: 'Ngày cập nhật', column: 'Ngày cập nhật', header: 'Cập nhật' },
  { by: 'schedule', label: 'Lịch gửi', column: 'Lịch gửi', header: 'Ngày gửi' },
  { by: 'name', label: 'Tên', column: 'Lịch gửi', header: 'Ngày gửi' }
]

export const CAMPAIGN_LIST_SORT_TEXT = {
  sort: 'Sắp xếp',
  flip: 'Đổi chiều sắp xếp',
  filterBy: 'Lọc theo',
  neverRan: 'Chưa chạy',
  schedule: 'Lịch gửi',
  serverOutdated: 'Cần cập nhật máy chủ để sắp xếp chiến dịch'
} as const

const DIR_LABELS: Record<DesktopCampaignSortBy, Record<DesktopCampaignSortDir, string>> = {
  default: { desc: 'Gần nhất', asc: 'Cũ nhất' },
  created: { desc: 'Gần nhất', asc: 'Cũ nhất' },
  last_run: { desc: 'Gần nhất', asc: 'Cũ nhất' },
  updated: { desc: 'Gần nhất', asc: 'Cũ nhất' },
  schedule: { asc: 'Sớm nhất', desc: 'Muộn nhất' },
  name: { asc: 'A → Z', desc: 'Z → A' }
}

export const campaignSortOption = (by: DesktopCampaignSortBy): CampaignListSortOption =>
  CAMPAIGN_LIST_SORT_OPTIONS.find(option => option.by === by) || CAMPAIGN_LIST_SORT_OPTIONS[0]

/** Chọn cách sắp mới thì về chiều hay dùng nhất: Lịch gửi xem chiến dịch sắp chạy trước, Tên A → Z, ngày còn lại mới nhất trước. */
export const defaultCampaignSortDir = (by: DesktopCampaignSortBy): DesktopCampaignSortDir =>
  by === 'schedule' || by === 'name' ? 'asc' : 'desc'

export const campaignSortDirLabel = (sort: DesktopCampaignSort): string => DIR_LABELS[sort.by][sort.dir]

/** Trường ngày của chiến dịch ứng với cách sắp (cột ngày cuối bảng và ô Thời gian). */
export const campaignSortDateField = (by: DesktopCampaignSortBy): 'createdAt' | 'lastRunAt' | 'updatedAt' | 'schedule' =>
  by === 'created' ? 'createdAt' : by === 'last_run' ? 'lastRunAt' : by === 'updated' ? 'updatedAt' : 'schedule'

/**
 * Ngày của bản nháp ứng với cách sắp: nháp không có ngày tạo / lần chạy riêng, nên Ngày tạo và Ngày cập nhật dùng giờ lưu nháp,
 * Ngày chạy không có (lọc theo Ngày chạy thì nháp không hiện, sắp thì đứng cuối).
 */
export const campaignDraftSortDate = (draft: { schedule?: string | null; updatedAt?: string | null }, by: DesktopCampaignSortBy): string | null =>
  by === 'last_run' ? null : by === 'created' || by === 'updated' ? (draft.updatedAt || null) : (draft.schedule || null)

export const isDesktopCampaignSort = (value: unknown): value is DesktopCampaignSort => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const sort = value as Record<string, unknown>
  return Object.keys(sort).every(key => key === 'by' || key === 'dir')
    && DESKTOP_CAMPAIGN_SORT_BYS.includes(sort.by as DesktopCampaignSortBy)
    && DESKTOP_CAMPAIGN_SORT_DIRS.includes(sort.dir as DesktopCampaignSortDir)
}

/** Câu 6: chỉ lưu cách sắp (cột + chiều), không lưu bộ lọc. */
export const campaignListStorageKey = (organizationId: number | string, staffId: number | string) =>
  `aka.campaignListView.v1:${organizationId}:${staffId}`

export const parseCampaignListSort = (raw: string | null | undefined): DesktopCampaignSort => {
  if (!raw) return { ...DEFAULT_CAMPAIGN_LIST_SORT }
  try {
    const parsed = JSON.parse(raw) as { v?: unknown; sort?: unknown }
    if (parsed?.v === 1 && isDesktopCampaignSort(parsed.sort)) return { by: parsed.sort.by, dir: parsed.sort.dir }
  } catch { /* hỏng thì về mặc định */ }
  return { ...DEFAULT_CAMPAIGN_LIST_SORT }
}

export const serializeCampaignListSort = (sort: DesktopCampaignSort) => JSON.stringify({ v: 1, sort: { by: sort.by, dir: sort.dir } })
