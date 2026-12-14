/**
 * Ô "Không gửi tin đến Zalo đã bị tài khoản chặn" trong thẻ "Loại trừ gửi cho khách hàng" (V729,
 * docs/ZALO_BLOCKED_BY_ACCOUNT_EXCLUSION_PLAN.md). Ô chỉ báo trước; form bỏ người bị chặn trước khi tạo, tiến trình chính bỏ ở
 * Thêm data và chuyển dòng đang chờ sang "tạm dừng" sau khi lưu bản sửa. Bản Web: akaAgentWebApp CampaignBlockedTargetsOption.tsx.
 * Không kiểm được (DB chưa có hàm, công tắc tắt) thì vẫn hiện ô, không hiện dòng báo.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Ban, RefreshCw, X } from 'lucide-react'
import {
  BLOCKED_TARGETS_LABEL, blockedTargetsAtRunNote, countBlockedRows, describeBlockedPreview, describeBlockedUnchecked,
  type BlockedAccountResult, type BlockedCampaignResult, type BlockedPerson,
} from '../../../../shared/campaignBlockedTargets'
import type { BlockedTargetsCheck, BlockedTargetsIpcRequest } from '../../../../shared/campaignBlockedTargetsIpc'
import './CampaignBlockedTargetsOption.css'

const check = async (request: BlockedTargetsIpcRequest): Promise<BlockedTargetsCheck> => {
  const result = await window.electronAPI.campaignBlockedTargets(request)
  if (!result.ok) throw new Error(result.message)
  return result.data
}

type Props = {
  variant: 'classic' | 'card'
  actionId: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** Zalo gửi tin của chiến dịch (form có thể chọn nhiều tài khoản, mỗi tài khoản một chiến dịch). */
  accounts: Array<{ id: number; name: string }>
  /** Zalo ID của danh sách đang soạn (theo thứ tự dòng). */
  uids: Array<string | null | undefined>
  /** Chia đều danh sách cho các tài khoản (dòng thứ i về tài khoản i % n), như lúc tạo. */
  split?: boolean
  /** Nhắn tin bạn bè "toàn bộ" / "theo tag": danh sách có lúc chạy. */
  atRun?: boolean
  /** Form sửa: đếm dòng đang chờ của chiến dịch đã lưu. */
  campaignId?: number | null
  /** Đọc lại danh sách bạn bè của tài khoản (cờ chặn đi cùng danh sách bạn bè). */
  onRefresh?: (accountId: number) => Promise<void>
  disabled?: boolean
}

type Check = { accounts: BlockedAccountResult[]; campaign: BlockedCampaignResult | null }
type State = { status: 'idle' | 'loading' } | { status: 'ready'; data: Check } | { status: 'unavailable' } | { status: 'error' }

const CHECK_DELAY_MS = 700
const vn = (value: number) => value.toLocaleString('vi-VN')

export default function CampaignBlockedTargetsOption({ variant, actionId, checked, onChange, accounts, uids, split, atRun, campaignId, onRefresh, disabled }: Props) {
  const inputId = useId()
  const [state, setState] = useState<State>({ status: 'idle' })
  const [reload, setReload] = useState(0)
  const [refreshing, setRefreshing] = useState<number | null>(null)
  const [viewing, setViewing] = useState<BlockedAccountResult | null>(null)
  const accountIds = useMemo(() => accounts.map(account => account.id), [accounts])
  const accountKey = accountIds.join(',')
  const uidKey = useMemo(() => uids.map(uid => uid ?? '').join('\n'), [uids])
  const uidsRef = useRef(uids)
  uidsRef.current = uids

  useEffect(() => {
    if (accountIds.length === 0 && !campaignId) { setState({ status: 'idle' }); return }
    const controller = new AbortController()
    setState({ status: 'loading' })
    const timer = window.setTimeout(() => {
      const values = atRun ? [] : uidsRef.current.filter((uid): uid is string => typeof uid === 'string' && uid.trim() !== '')
      // Bọc trong then để lỗi gọi (kể cả lỗi đồng bộ) đều về nhánh catch: ô chỉ báo trước, không được làm hỏng form.
      const accountsCall = Promise.resolve().then(() => accountIds.length > 0
        ? check({ actionId, accountIds, uids: values }) : null)
      const campaignCall = Promise.resolve().then(() => campaignId && !atRun
        ? check({ campaignId }) : null)
      Promise.all([accountsCall, campaignCall]).then(([byAccount, byCampaign]) => {
        if (controller.signal.aborted) return
        if (!byAccount?.available && !byCampaign?.available) { setState({ status: 'unavailable' }); return }
        setState({ status: 'ready', data: { accounts: byAccount?.available ? byAccount.accounts : [], campaign: byCampaign?.available ? byCampaign.campaign : null } })
      }).catch(() => { if (!controller.signal.aborted) setState({ status: 'error' }) })
    }, CHECK_DELAY_MS)
    return () => { window.clearTimeout(timer); controller.abort() }
    // uidKey đại diện cho danh sách; accountKey cho tài khoản.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionId, accountKey, uidKey, atRun, campaignId, reload])

  const refresh = async (accountId: number) => {
    if (!onRefresh || refreshing) return
    setRefreshing(accountId)
    try { await onRefresh(accountId) } finally { setRefreshing(null); setReload(value => value + 1) }
  }

  const rowsFor = (accountId: number) => {
    const index = accountIds.indexOf(accountId)
    const rows = uids.map(uid => ({ uid }))
    return split && accountIds.length > 1 && index >= 0 ? rows.filter((_, i) => i % accountIds.length === index) : rows
  }
  const data = state.status === 'ready' ? state.data : null
  const lines = (data?.accounts ?? []).map(account => {
    const rows = atRun ? 0 : countBlockedRows(rowsFor(account.accountId), account.blockedUids)
    return { account, rows, text: describeBlockedPreview(account, rows, atRun) }
  })
  const totalRows = lines.reduce((sum, line) => sum + line.rows, 0)
  const pendingRows = data?.campaign?.blockedRows ?? 0
  const pendingPeople = data?.campaign?.account?.blocked ?? []

  return <div className={`blocked-option blocked-option-${variant}${checked ? ' is-checked' : ''}`}>
    <label className="blocked-option-head" htmlFor={inputId}>
      <input id={inputId} type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span className="blocked-option-icon" aria-hidden="true"><Ban size={14} /></span>
      <span className="blocked-option-title">{BLOCKED_TARGETS_LABEL}</span>
    </label>
    <div className="blocked-option-body" aria-live="polite">
      {atRun && <p className="blocked-option-note">{blockedTargetsAtRunNote(actionId)}</p>}
      {state.status === 'loading' && <p className="blocked-option-muted">Đang kiểm người bị chặn…</p>}
      {state.status === 'error' && <p className="blocked-option-muted">Chưa kiểm được người bị chặn. <button type="button" className="exclusion-link" onClick={() => setReload(value => value + 1)}>Thử lại</button></p>}
      {lines.map(({ account, rows, text }) => <p key={account.accountId} className="blocked-option-line">
        <span>{text}</span>
        {rows > 0 && account.blocked.length > 0 && <button type="button" className="exclusion-link" onClick={() => setViewing(account)}>Xem {vn(account.blocked.length)} người</button>}
        {onRefresh && <button type="button" className="exclusion-link blocked-option-refresh" disabled={refreshing !== null}
          onClick={() => void refresh(account.accountId)} aria-label={`Cập nhật danh sách chặn của ${account.accountName || account.accountId}`}>
          <RefreshCw size={12} className={refreshing === account.accountId ? 'is-spinning' : undefined} />{refreshing === account.accountId ? 'Đang cập nhật…' : 'Cập nhật'}
        </button>}
      </p>)}
      {pendingRows > 0 && <p className="blocked-option-line">
        <span>{checked
          ? `${vn(pendingRows)} người đang chờ gửi đã bị tài khoản chặn. Khi lưu, các dòng này chuyển sang Tạm dừng.`
          : `${vn(pendingRows)} người đang chờ gửi đã bị tài khoản chặn và vẫn sẽ nhận tin.`}</span>
        {pendingPeople.length > 0 && data?.campaign?.account && <button type="button" className="exclusion-link"
          onClick={() => setViewing(data.campaign!.account!)}>Xem</button>}
      </p>}
      {!checked && totalRows > 0 && <p className="blocked-option-warn">{describeBlockedUnchecked(totalRows)}</p>}
    </div>
    {viewing && <BlockedPeopleDialog account={viewing} onClose={() => setViewing(null)} />}
  </div>
}

function BlockedPeopleDialog({ account, onClose }: { account: BlockedAccountResult; onClose: () => void }) {
  const titleId = useId(), dialog = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.querySelector<HTMLElement>('input, button:not(.exclusion-close)')?.focus()
    const handle = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopImmediatePropagation(); onClose() } }
    document.addEventListener('keydown', handle, true)
    return () => { document.removeEventListener('keydown', handle, true); previous?.focus() }
  }, [onClose])
  const needle = query.trim().toLocaleLowerCase('vi')
  const people: BlockedPerson[] = needle
    ? account.blocked.filter(person => person.name.toLocaleLowerCase('vi').includes(needle) || person.uid.includes(needle))
    : account.blocked
  return createPortal(<div className="exclusion-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="exclusion-modal blocked-people-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialog}>
      <header className="exclusion-header"><div className="exclusion-heading-copy">
        <h3 id={titleId}>Người tài khoản {account.accountName || `#${account.accountId}`} đã chặn</h3>
        <p>{vn(account.blocked.length)} người trong danh sách nhận tin. Bỏ chặn trên Zalo rồi bấm Cập nhật nếu muốn gửi cho họ.</p>
      </div>
        <button type="button" className="exclusion-close" aria-label="Đóng" onClick={onClose}><X size={16} /></button>
      </header>
      <div className="exclusion-modal-body">
        {account.blocked.length > 8 && <input className="blocked-people-search" type="search" placeholder="Tìm theo tên hoặc Zalo ID" value={query} onChange={event => setQuery(event.target.value)} />}
        <ul className="blocked-people-list">
          {people.map(person => <li key={person.uid}><span>{person.name || 'Chưa có tên'}</span><small>{person.uid}</small></li>)}
          {people.length === 0 && <li className="blocked-people-empty">Không có ai khớp.</li>}
        </ul>
      </div>
      <footer><button type="button" onClick={onClose}>Đóng</button></footer>
    </div>
  </div>, document.body)
}
