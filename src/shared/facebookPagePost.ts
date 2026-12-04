// Đăng bài fanpage (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026): giới hạn video, quy cách Reels, chia Page theo nick.
// Dùng chung cho form (renderer) và bộ chạy (main). Đổi số ở đây phải build Desktop; block "[engine] fb_page_post_api" đọc
// vars.pageVideoMaxBytes do bộ chạy truyền vào, không có thì dùng cùng số 100 MB.

/** Video đăng fanpage tối đa 100 MB (anh chốt 04/12: "Giới hạn video 100 Mb là tối đa"). Chỉ áp cho đăng fanpage chế độ API. */
export const FACEBOOK_PAGE_VIDEO_MAX_BYTES = 100 * 1024 * 1024

/** Quy cách Reels của Facebook (Graph API v27.0, đọc 04/12/2026): 3–90 giây, tối thiểu 540×960, khung hình từ 16:9 tới 9:16. */
export const FACEBOOK_PAGE_REELS_MIN_SECONDS = 3
export const FACEBOOK_PAGE_REELS_MAX_SECONDS = 90
export const FACEBOOK_PAGE_REELS_MIN_SHORT_SIDE = 540
export const FACEBOOK_PAGE_REELS_MIN_LONG_SIDE = 960

/** "48,6" cho 48,6 MB (1 chữ số thập phân, dấu phẩy). */
export function formatPageVideoMegabytes(bytes: number): string {
  const mb = Math.max(0, Number(bytes) || 0) / (1024 * 1024)
  const rounded = mb >= 100 ? Math.round(mb) : Math.round(mb * 10) / 10
  return String(rounded).replace('.', ',')
}

export function pageVideoTooLargeMessage(name: string, bytes: number): string {
  const label = String(name || '').trim() || 'video'
  return `Video "${label}" nặng ${formatPageVideoMegabytes(bytes)} MB. Video đăng fanpage tối đa 100 MB.`
}

/** "2:15" cho 135 giây. */
export function formatVideoDuration(seconds: number): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const minutes = Math.floor(total / 60)
  return `${minutes}:${String(total % 60).padStart(2, '0')}`
}

export interface PageReelsVideoMeta {
  durationSeconds: number
  width: number
  height: number
}

export const PAGE_REELS_REQUIREMENT_TEXT = 'Reels cần: dài 3–90 giây, tối thiểu 540×960, khung hình từ 16:9 tới 9:16, tối đa 100 MB.'

/**
 * Kiểm video cho Reels trước khi thêm vào bài (anh chốt 04/12 câu 11.2.3): chặn khi Facebook chắc chắn từ chối (thời lượng, độ phân giải,
 * khung hình), chỉ nhắc khi video không dọc 9:16. Không đọc được thông tin video (codec lạ) thì không chặn, để Facebook kiểm.
 */
export function checkPageReelsVideo(meta: PageReelsVideoMeta | null, name: string): { error: string | null; warning: string | null } {
  if (!meta) return { error: null, warning: null }
  const label = String(name || '').trim() || 'video'
  const duration = Number(meta.durationSeconds)
  const width = Math.round(Number(meta.width))
  const height = Math.round(Number(meta.height))
  if (Number.isFinite(duration) && duration > 0) {
    if (duration < FACEBOOK_PAGE_REELS_MIN_SECONDS - 0.05 || duration > FACEBOOK_PAGE_REELS_MAX_SECONDS + 0.5) {
      return { error: `Video "${label}" dài ${formatVideoDuration(duration)}. Reels chỉ nhận video dài 3–90 giây.`, warning: null }
    }
  }
  if (width > 0 && height > 0) {
    const shortSide = Math.min(width, height)
    const longSide = Math.max(width, height)
    if (shortSide < FACEBOOK_PAGE_REELS_MIN_SHORT_SIDE || longSide < FACEBOOK_PAGE_REELS_MIN_LONG_SIDE) {
      return { error: `Video "${label}" có kích thước ${width}×${height}. Reels cần video tối thiểu 540×960.`, warning: null }
    }
    const ratio = width / height
    if (ratio < 9 / 16 - 0.01 || ratio > 16 / 9 + 0.01) {
      return { error: `Video "${label}" có khung hình ${width}×${height}. Reels chỉ nhận khung hình từ 16:9 tới 9:16.`, warning: null }
    }
    if (Math.abs(ratio - 9 / 16) > 0.02) {
      return { error: null, warning: 'Video ngang vẫn đăng Reels được. Reels hiện đẹp nhất với video dọc 9:16.' }
    }
  }
  return { error: null, warning: null }
}

/** Mỗi bài đăng fanpage qua API là nhiều ảnh hoặc đúng 1 video (Facebook không nhận ảnh cùng video). */
export function pagePostMediaCompositionError(imageCount: number, videoCount: number): string | null {
  if (videoCount > 1) return 'Mỗi bài đăng fanpage chỉ có 1 video.'
  if (videoCount === 1 && imageCount > 0) return 'Facebook không cho đăng ảnh cùng video trong một bài fanpage.'
  return null
}

/**
 * Bộ chạy cũ (tài khoản bật "Chạy ngẫu nhiên") đăng fanpage bằng API: chạy bản "[engine]" của workflow đăng fanpage (bản chép 1:1 của workflow
 * bộ cũ, chỉ khác block "[engine] fb_page_post_api" có video / Reels / dùng lại mã Business), để bật "Chạy ngẫu nhiên" vẫn đăng được video
 * (anh bảo "Làm đi" 04/12/2026). Block bộ cũ trong DB giữ nguyên vì máy khách chạy bản app cũ còn đọc nó. Không dùng bản "[engine]" khi:
 * đăng trên giao diện (chế độ "ui"), nhân viên bật chế độ workflow test, hoặc chưa đọc được danh mục engine (khi đó chạy workflow cũ, chỉ ảnh).
 */
export function resolveLegacyPagePostWorkflow(input: {
  actionId: string
  pagePostMode: unknown
  useTestWorkflow: boolean
  legacyWorkflowId: number | undefined
  engineWorkflowId: number | null | undefined
}): { workflowId: number | undefined; engineCopy: boolean } {
  const engineId = Number(input.engineWorkflowId)
  const apiMode = input.actionId === 'facebook_page_post' && String(input.pagePostMode || 'api') === 'api'
  if (!apiMode || input.useTestWorkflow || !input.legacyWorkflowId || !Number.isSafeInteger(engineId) || engineId <= 0) {
    return { workflowId: input.legacyWorkflowId, engineCopy: false }
  }
  return { workflowId: engineId, engineCopy: true }
}

/**
 * Bài có video mà lượt này không chạy được block mới (bộ chạy cũ chưa đọc được danh mục engine nên dùng workflow cũ, chỉ có nhánh ảnh):
 * báo câu có sẵn của engine khi chưa tải được workflow, không gửi video vào bước tải ảnh.
 */
export function pagePostVideoRunnerError(videoCount: number, runsNewBlock: boolean): string | null {
  return videoCount > 0 && !runsNewBlock ? 'Chưa tải được workflow chạy chiến dịch này, vui lòng thử lại sau' : null
}

export interface PageAssignmentRow {
  uid?: string | null
  name?: string | null
}

export interface PageAssignment<T extends PageAssignmentRow> {
  /** Nick đăng từng dòng (theo uid đã chuẩn hoá); không có = không nick nào đã chọn quản lý Page này. */
  ownerByUid: Map<string, number>
  /** Các nick khác (đã chọn) cũng quản lý Page, theo uid. */
  alsoManagedBy: Map<string, number[]>
  /** Dòng giao cho từng nick, giữ thứ tự dòng. */
  rowsByAccount: Map<number, T[]>
  /** Dòng không thuộc nick nào đã chọn. */
  unassigned: T[]
}

const FACEBOOK_HOST_RE = /(^|\.)(facebook|fb)\.com$/i
const NON_PAGE_PATH_RE = /^(groups|people|watch|story\.php|permalink\.php|photo|photo\.php|reel|share|events|marketplace)$/i

/**
 * Khoá so khớp một Page (kiểm thử lặp 04/12/2026: data thật có cả link Page, tên Page dạng chữ). Số Page giữ nguyên; link Facebook của Page
 * (www / m / web / mbasic, có / không "https://", "/" cuối, ?ref=…, profile.php?id=<số>, /pages/<tên>/<số>) ra số hoặc tên Page; tên Page
 * dạng chữ so không phân biệt hoa thường. Link nhóm / bài viết / link ngoài Facebook giữ nguyên chữ (không khớp Page nào).
 * Chỉ dùng để so khớp; dòng data vẫn giữ mã khách nhập.
 */
export function normalizePageUid(value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (/^\d+$/.test(text)) return text
  const looksLikeUrl = /^(https?:)?\/\//i.test(text) || /^(www\.|m\.|web\.|mbasic\.)?(facebook|fb)\.com\//i.test(text)
  if (!looksLikeUrl) return text.toLowerCase()
  let url: URL
  try {
    url = new URL(/^https?:/i.test(text) ? text : 'https://' + text.replace(/^\/\//, ''))
  } catch {
    return text.toLowerCase()
  }
  if (!FACEBOOK_HOST_RE.test(url.hostname)) return text.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)
  const id = url.searchParams.get('id')
  if (parts.length === 1 && /^profile\.php$/i.test(parts[0]) && id && /^\d+$/.test(id)) return id
  if (parts[0] && parts[0].toLowerCase() === 'pages') {
    const last = parts[parts.length - 1]
    return /^\d+$/.test(last) ? last : (parts[1] || '').toLowerCase()
  }
  if (!parts[0] || NON_PAGE_PATH_RE.test(parts[0])) return text.toLowerCase()
  return parts[0].toLowerCase()
}

/** Các khoá của một Page trong danh sách Page đã lấy của nick (mã và link). */
export function pageContactKeys(contact: { uid?: unknown; url?: unknown } | null | undefined): string[] {
  if (!contact) return []
  return Array.from(new Set([normalizePageUid(contact.uid), normalizePageUid(contact.url)].filter(Boolean)))
}

/**
 * Chia Page cho các nick đã chọn (việc 1, anh chốt 04/12): mỗi nick chỉ nhận Page nó quản lý (danh sách Page đã quét của nick);
 * Page do nhiều nick cùng quản lý giao cho nick đứng trước trong ô Tài khoản, không đăng hai lần.
 */
export function assignPagesToAccounts<T extends PageAssignmentRow>(
  rows: readonly T[], accountIds: readonly number[], pagesByAccount: ReadonlyMap<number, ReadonlySet<string>>
): PageAssignment<T> {
  const ownerByUid = new Map<string, number>()
  const alsoManagedBy = new Map<string, number[]>()
  const rowsByAccount = new Map<number, T[]>(accountIds.map(id => [id, []]))
  const unassigned: T[] = []
  for (const row of rows) {
    const uid = normalizePageUid(row.uid)
    const managers = uid ? accountIds.filter(id => pagesByAccount.get(id)?.has(uid)) : []
    if (managers.length === 0) {
      unassigned.push(row)
      continue
    }
    ownerByUid.set(uid, managers[0])
    if (managers.length > 1) alsoManagedBy.set(uid, managers.slice(1))
    rowsByAccount.get(managers[0])?.push(row)
  }
  return { ownerByUid, alsoManagedBy, rowsByAccount, unassigned }
}

export function unassignedPagesMessage(pageNames: readonly string[], accountNames: readonly string[]): { title: string; message: string } {
  // Data trùng dòng (cùng Page nhập hai lần) chỉ nêu một lần.
  const names = Array.from(new Set(pageNames.map(name => String(name || '').trim() || 'Page')))
  const shown = names.slice(0, 3).map(name => `"${name}"`).join(', ') + (names.length > 3 ? ` và ${names.length - 3} Page khác` : '')
  const nicks = accountNames.join(', ')
  return {
    title: `${names.length} Page không thuộc nick nào đã chọn`,
    message: `${shown} không có trong danh sách Page của ${nicks} nên sẽ bị bỏ ra. Muốn giữ Page này, thêm nick quản lý nó vào ô Tài khoản.`
  }
}
