// Đăng fanpage nhiều nick, bước lưu (docs/FANPAGE_PLAN.md bản 3, việc 1; anh chốt 04/12/2026): mỗi nick chỉ nhận Page có trong danh sách Page
// đã lấy của nick đó; Page nhiều nick cùng quản lý giao cho nick đứng trước trong ô Tài khoản; Page không thuộc nick nào thì hỏi trước khi bỏ.
// Dùng chung cho form thường và form Agent.
import type { AutoAccountContact, CampaignInputData } from '../../../../shared/types'
import { assignPagesToAccounts, normalizePageUid, pageContactKeys, unassignedPagesMessage } from '../../../../shared/facebookPagePost'

export type PagePostAssignmentResult =
  | { kind: 'ok'; rowsByAccount: Map<number, Partial<CampaignInputData>[]> }
  | { kind: 'error'; message: string }
  | { kind: 'confirm'; title: string; message: string; confirmText: string; signature: string }
  | { kind: 'aborted' }

export async function resolvePagePostAssignment(input: {
  accountIds: readonly number[]
  rows: readonly Partial<CampaignInputData>[]
  nameOf: (accountId: number) => string
  /** Lựa chọn khách đã đồng ý ở lần lưu trước (signature của hộp hỏi). */
  acceptedSignature: string | null
  signal?: AbortSignal
  listPages?: (accountId: number) => Promise<AutoAccountContact[]>
}): Promise<PagePostAssignmentResult> {
  // Một nick: không chia, giữ nguyên mọi dòng như trước (kiểm thử lặp 04/12: data thật có Page khách tự gõ, nick chưa lấy danh sách Page).
  if (input.accountIds.length <= 1) {
    return { kind: 'ok', rowsByAccount: new Map(input.accountIds.map(accountId => [accountId, [...input.rows]])) }
  }
  const listPages = input.listPages ?? (accountId => window.electronAPI.listContacts(accountId, 'page'))
  const lists = await Promise.all(input.accountIds.map(async accountId => {
    try {
      return { accountId, pages: (await listPages(accountId)) as AutoAccountContact[] | null }
    } catch {
      return { accountId, pages: null }
    }
  }))
  if (input.signal?.aborted) return { kind: 'aborted' }
  const unreadable = lists.find(list => !Array.isArray(list.pages))
  if (unreadable) return { kind: 'error', message: `Không đọc được danh sách Page của nick "${input.nameOf(unreadable.accountId)}". Vui lòng thử lại.` }
  const pagesByAccount = new Map(lists.map(list => [list.accountId,
    new Set((list.pages || []).filter(contact => contact && contact.contactType === 'page').flatMap(contact => pageContactKeys(contact)))]))
  const notScanned = input.accountIds.find(accountId => (pagesByAccount.get(accountId)?.size ?? 0) === 0)
  if (notScanned !== undefined) {
    return { kind: 'error', message: `Nick "${input.nameOf(notScanned)}" chưa có danh sách Page. Bấm "Chọn page" để lấy danh sách Page của nick này rồi lưu lại.` }
  }
  const assignment = assignPagesToAccounts(input.rows, input.accountIds, pagesByAccount)
  if (assignment.unassigned.length === input.rows.length) {
    return { kind: 'error', message: 'Không Page nào trong danh sách thuộc nick đã chọn. Thêm nick quản lý các Page này vào ô Tài khoản.' }
  }
  const emptyNicks = input.accountIds.filter(accountId => (assignment.rowsByAccount.get(accountId) || []).length === 0)
  const signature = JSON.stringify([assignment.unassigned.map(row => normalizePageUid(row.uid)).sort(), emptyNicks])
  if ((assignment.unassigned.length > 0 || emptyNicks.length > 0) && input.acceptedSignature !== signature) {
    const parts: string[] = []
    let title = 'Có nick không quản lý Page nào'
    if (assignment.unassigned.length > 0) {
      const notice = unassignedPagesMessage(assignment.unassigned.map(row => String(row.name || row.uid || '')), input.accountIds.map(input.nameOf))
      title = notice.title
      parts.push(notice.message)
    }
    if (emptyNicks.length > 0) {
      const nicks = emptyNicks.map(accountId => `"${input.nameOf(accountId)}"`).join(', ')
      parts.push(emptyNicks.length > 1
        ? `Các nick ${nicks} không quản lý Page nào trong danh sách nên không tạo chiến dịch cho các nick này.`
        : `Nick ${nicks} không quản lý Page nào trong danh sách nên không tạo chiến dịch cho nick này.`)
    }
    return { kind: 'confirm', title, message: parts.join('\n\n'), confirmText: assignment.unassigned.length > 0 ? 'Bỏ Page và lưu' : 'Vẫn lưu', signature }
  }
  return { kind: 'ok', rowsByAccount: assignment.rowsByAccount }
}
