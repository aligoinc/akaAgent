import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ACCOUNT_CAMPAIGN_LOAD_MAX_ACCOUNTS, type AccountCampaignLoadAccount } from '../../../shared/accountCampaignLoad'

export type AccountCampaignLoadMap = ReadonlyMap<number, AccountCampaignLoadAccount>

export type RunPriorityValue = -1 | 0 | 1

/**
 * Mức ưu tiên đọc kèm lượt tình trạng nick (V807): DB có bật ô "Mức ưu tiên" cho phiên này không và các chiến dịch của
 * nhân viên đang khác Bình thường. Giữ một bản cho cả cửa sổ để danh sách chiến dịch hiện nhãn mà không đọc thêm.
 */
export interface RunPriorityMeta {
  scope: string
  enabled: boolean
  priorities: ReadonlyMap<number, RunPriorityValue>
}

let runPriorityMeta: RunPriorityMeta | null = null
const runPriorityListeners = new Set<() => void>()

function publishRunPriorityMeta(next: RunPriorityMeta | null) {
  runPriorityMeta = next
  for (const listener of runPriorityListeners) listener()
}

function subscribeRunPriority(listener: () => void) {
  runPriorityListeners.add(listener)
  return () => { runPriorityListeners.delete(listener) }
}

/** Đổi mức của một chiến dịch ngay sau khi lưu được (menu "Đặt mức ưu tiên", form), không chờ lượt đọc sau. */
export function setStoredRunPriority(scope: string | null, campaignId: number, value: RunPriorityValue) {
  if (!scope || !runPriorityMeta || runPriorityMeta.scope !== scope) return
  const priorities = new Map(runPriorityMeta.priorities)
  if (value === 0) priorities.delete(campaignId)
  else priorities.set(campaignId, value)
  publishRunPriorityMeta({ ...runPriorityMeta, priorities })
}

/** DB chưa có V807 / tắt / phiên khác: null hoặc `enabled` false. Ô và mục menu chỉ hiện khi `enabled`. */
export function useRunPriorityMeta(scope: string | null): RunPriorityMeta | null {
  const meta = useSyncExternalStore(subscribeRunPriority, () => runPriorityMeta, () => null)
  return meta && scope && meta.scope === scope ? meta : null
}

/** Khoảng cách tối thiểu giữa hai lượt đọc cùng tập nick (danh sách Desktop tự tải lại mỗi ~30 giây). */
export const ACCOUNT_CAMPAIGN_LOAD_MIN_INTERVAL_MS = 60_000

/**
 * Số chiến dịch của từng nick (IPC `account:campaign-load`, bản Desktop của POST /accounts/campaign-load).
 * Đọc khi tập nick đổi, khi `force` đổi (vừa lưu / xoá / tạm dừng chiến dịch, mở form) thì đọc ngay; `revision`
 * đổi (dấu trạng thái chiến dịch đổi) thì đọc lại nhưng tối đa một lượt/60 giây cho cùng tập nick. Không có bộ hẹn
 * giờ gọi mạng riêng, không tự thử lại. DB chưa có hàm, lỗi hay khuôn sai: trả null để ẩn nhãn, mọi thứ khác chạy
 * như cũ. Đổi phiên (`scope`) thì bỏ dữ liệu và phản hồi muộn của phiên cũ.
 */
export function useAccountCampaignLoad(accountIds: readonly number[], options: {
  scope: string | null
  revision?: unknown
  force?: unknown
  excludeCampaignId?: number | null
  enabled?: boolean
}): AccountCampaignLoadMap | null {
  const { scope, revision, force, excludeCampaignId = null, enabled = true } = options
  const [state, setState] = useState<{ key: string; value: AccountCampaignLoadMap } | null>(null)
  const ids = [...new Set(accountIds.filter(id => Number.isSafeInteger(id) && id > 0))].sort((a, b) => a - b)
  const idsKey = ids.join(',')
  const key = `${scope ?? ''}|${excludeCampaignId ?? ''}|${idsKey}`
  const idsRef = useRef(ids)
  idsRef.current = ids
  const last = useRef<{ key: string; force: unknown; at: number } | null>(null)
  // Lượt đọc mới nhất; lượt bị bỏ qua vì chưa đủ 60 giây không được hủy lượt đang chờ của cùng tập nick.
  const latest = useRef(0)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!enabled || !scope || !idsKey || !window.electronAPI?.getAccountCampaignLoad) return
    const previous = last.current
    if (previous && previous.key === key && previous.force === force
      && Date.now() - previous.at < ACCOUNT_CAMPAIGN_LOAD_MIN_INTERVAL_MS) return
    const seq = ++latest.current
    // Gửi ở microtask: lượt dựng/hủy thử của StrictMode không gửi lượt đọc nào.
    queueMicrotask(() => {
      if (!mounted.current || seq !== latest.current) return
      last.current = { key, force, at: Date.now() }
      const all = [...idsRef.current]
      const chunks: number[][] = []
      for (let i = 0; i < all.length; i += ACCOUNT_CAMPAIGN_LOAD_MAX_ACCOUNTS) chunks.push(all.slice(i, i + ACCOUNT_CAMPAIGN_LOAD_MAX_ACCOUNTS))
      void Promise.resolve()
        .then(() => Promise.all(chunks.map(chunk => window.electronAPI.getAccountCampaignLoad({ accountIds: chunk, excludeCampaignId }))))
        .then(results => {
          if (!mounted.current || seq !== latest.current) return
          const map = new Map<number, AccountCampaignLoadAccount>()
          for (const result of results) {
            if (!result.ok) throw new Error(result.code)
            for (const account of result.data.accounts) map.set(account.accountId, account)
          }
          setState({ key, value: map })
          // Danh sách chiến dịch có ưu tiên tính theo nhân viên, giống nhau ở mọi lô: lấy lô đầu.
          const first = results[0]
          if (first?.ok && scope) {
            const priorities = new Map<number, RunPriorityValue>()
            for (const item of first.data.priorityCampaigns ?? []) {
              if (item.runPriority === 1 || item.runPriority === -1) priorities.set(item.id, item.runPriority)
            }
            publishRunPriorityMeta({ scope, enabled: first.data.runPriorityEnabled === true, priorities })
          }
        })
        .catch(() => {
          if (!mounted.current || seq !== latest.current) return
          // Lượt sau được đọc lại ngay khi có thay đổi, không chờ đủ 60 giây.
          last.current = null
          setState(current => current && current.key === key ? current : null)
        })
    })
  }, [enabled, scope, idsKey, key, excludeCampaignId, revision, force])
  return enabled && state && state.key === key ? state.value : null
}
