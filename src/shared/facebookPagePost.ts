// Đăng bài fanpage (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026; bỏ video 07/12/2026): chia Page theo nick, workflow cho bộ chạy cũ.
// Dùng chung cho form (renderer) và bộ chạy (main).

/**
 * Bộ chạy cũ (tài khoản bật "Chạy ngẫu nhiên") đăng fanpage bằng API: chạy bản "[engine]" của workflow đăng fanpage (bản chép 1:1 của workflow
 * bộ cũ, chỉ khác block "[engine] fb_page_post_api": dùng lại mã Business, báo "Nick không quản lý Page", ảnh lỗi mạng trước bước đăng bài về
 * hàng đợi). Làm 04/12/2026 cho video; anh bỏ video 07/12 nhưng giữ việc mượn này. Block bộ cũ trong DB giữ nguyên vì máy khách chạy bản app cũ
 * còn đọc nó. Không dùng bản "[engine]" khi: đăng trên giao diện (chế độ "ui"), nhân viên bật chế độ workflow test, hoặc chưa đọc được danh
 * mục engine (khi đó chạy workflow cũ như trước).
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
