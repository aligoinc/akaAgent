import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { UiSnapshot } from '../../../../shared/uiSpeed'
import { campaignShortReason } from '../../../../shared/campaignShortReason'

/** Ảnh chụp danh sách lần trước của tài khoản đang tự đăng nhập (null khi không có). Chỉ đọc tệp trên máy, không gọi DB. */
export function useStartupSnapshot(enabled: boolean): UiSnapshot | null {
  const [snapshot, setSnapshot] = useState<UiSnapshot | null>(null)
  useEffect(() => {
    if (!enabled || !window.electronAPI?.uiSnapshot) return
    let alive = true
    void window.electronAPI.uiSnapshot({ action: 'peek' }).then(result => {
      if (alive && result?.ok && result.snapshot?.data?.campaignPage) setSnapshot(result.snapshot)
    }, () => undefined)
    return () => { alive = false }
  }, [enabled])
  return snapshot
}

const savedAtParts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', hour12: false })
/** "HH:MM DD/MM" (ICU vi-VN in ngày dạng "16-12"). */
function formatSavedAt(date: Date): string {
  const part = (type: string) => savedAtParts.formatToParts(date).find(item => item.type === type)?.value ?? ''
  return `${part('hour')}:${part('minute')} ${part('day')}/${part('month')}`
}

/**
 * Hiện danh sách lần trước trong lúc app đang đăng nhập và dọn việc dở (mục A4). Chỉ để xem: không có nút ghi nào,
 * đăng nhập xong thì thay bằng trang thật.
 */
export default function StartupSnapshotPreview({ snapshot, statusText }: { snapshot: UiSnapshot; statusText: string }) {
  const page = snapshot.data.campaignPage!
  const accounts = useMemo(() => snapshot.data.accounts ?? [], [snapshot])
  const accountById = useMemo(() => new Map(accounts.map(account => [account.id, account])), [accounts])
  const savedAt = new Date(snapshot.savedAt)
  const now = Date.now()
  return (
    <div className="startup-snapshot" aria-busy="true">
      <div className="startup-snapshot-banner" role="status">
        <Loader2 size={14} className="spin" aria-hidden="true" />
        <span>{statusText}</span>
        <span className="startup-snapshot-time">Danh sách lần trước, cập nhật lúc {formatSavedAt(savedAt)}. Chưa bấm được cho tới khi có dữ liệu mới.</span>
      </div>
      <div className="startup-snapshot-body">
        <aside className="startup-snapshot-accounts" aria-label="Tài khoản">
          <div className="startup-snapshot-title">Tài khoản ({accounts.length})</div>
          {accounts.map(account => (
            <div key={account.id} className="startup-snapshot-account">
              <span className={`startup-snapshot-dot${account.loginStatus === 'đã đăng nhập' ? ' is-on' : ''}`} aria-hidden="true" />
              <span className="startup-snapshot-name">{account.name}</span>
            </div>
          ))}
        </aside>
        <section className="startup-snapshot-campaigns" aria-label="Chiến dịch">
          <div className="startup-snapshot-title">Chiến dịch ({page.campaignTotal ?? page.total})</div>
          <div className="startup-snapshot-table">
            {page.items.map(item => {
              const reason = campaignShortReason(item, accountById.get(item.accountId) ?? null, now)
              const total = item.inputDataTotalCount || 0
              const done = item.inputDataCompletedCount || 0
              return (
                <div key={item.id} className="startup-snapshot-row">
                  <div className="startup-snapshot-cell-main">
                    <div className="startup-snapshot-name">{item.name}</div>
                    <div className="startup-snapshot-meta">{[item.actionName, item.accountName || accountById.get(item.accountId)?.name].filter(Boolean).join(' · ')}</div>
                    {reason && <span className={`campaign-short-reason tone-${reason.tone}`}>{reason.text}</span>}
                  </div>
                  <div className="startup-snapshot-cell-status">
                    <span className="status-badge">{item.status}</span>
                    <span className="startup-snapshot-meta">{done}/{total}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}
