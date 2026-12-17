// Chọn Page khi đăng fanpage bằng nhiều nick (docs/FANPAGE_PLAN.md bản 3, việc 1; bản thiết kế DVJFApskTRCAGkHA715TWw, anh đồng ý thực thi
// 04/12/2026): hiện Page của mọi nick đã chọn, nhóm theo nick. Page nhiều nick cùng quản lý chỉ hiện ở nick đứng trước (nick đó đăng).
// Nick chưa có danh sách Page thì có nút lấy danh sách (mở cửa sổ Quét data của nick đó).
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from 'lucide-react'
import type { AutoAccountContact } from '../../../../shared/types'
import { assignPagesToAccounts, pageContactKeys } from '../../../../shared/facebookPagePost'
import RangeSelectBar, { type RangeSelectRange } from '../RangeSelect/RangeSelectBar'
import { addRangeToSelection, rangeSelectionMessage, rangeUnselectMessage, removeRangeFromSelection } from '../../../../shared/rangeSelection'
import { useUiStore } from '../../stores/uiStore'

export interface PagePickerAccount {
  id: number
  name: string
}

interface PagePickerModalProps {
  accounts: PagePickerAccount[]
  /** Danh sách Page đã lấy của từng nick (undefined = đang đọc). */
  pagesByAccount: Map<number, AutoAccountContact[]>
  /** Nick đọc danh sách Page bị lỗi (khác với nick chưa lấy Page). */
  failedAccountIds?: Set<number>
  /** Đọc lại danh sách Page của các nick. */
  onRetry?: () => void
  /** Page đã có trong danh sách data của chiến dịch. */
  existingUids: Set<string>
  zIndex?: number
  onClose: () => void
  onConfirm: (contacts: AutoAccountContact[]) => void
  onScan: (accountId: number) => void
}

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()

export default function PagePickerModal({ accounts, pagesByAccount, failedAccountIds, onRetry, existingUids, zIndex, onClose, onConfirm, onScan }: PagePickerModalProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<number | 'all'>('all')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const nameOf = (id: number) => accounts.find(account => account.id === id)?.name || `Tài khoản ${id}`

  const accountIds = accounts.map(account => account.id)
  const { groups, contactByUid, alsoManagedBy } = useMemo(() => {
    const contactByUid = new Map<string, AutoAccountContact>()
    const rows: Array<{ uid: string; name: string }> = []
    const sets = new Map<number, Set<string>>()
    for (const id of accountIds) {
      const uids = new Set<string>()
      for (const contact of pagesByAccount.get(id) || []) {
        // Khoá chính: mã Page; không có mã thì link. Mọi khoá của Page (mã và link) đều tính là nick quản lý Page đó.
        const keys = pageContactKeys(contact)
        const uid = keys[0]
        if (!uid) continue
        for (const key of keys) uids.add(key)
        if (!contactByUid.has(uid)) {
          contactByUid.set(uid, contact)
          rows.push({ uid, name: String(contact.name || uid) })
        }
      }
      sets.set(id, uids)
    }
    const assignment = assignPagesToAccounts(rows, accountIds, sets)
    return { groups: assignment.rowsByAccount, contactByUid, alsoManagedBy: assignment.alsoManagedBy }
  }, [accountIds.join(','), pagesByAccount])

  const matches = (row: { uid: string; name: string }) => {
    const q = fold(query.trim())
    return !q || fold(row.name).includes(q) || row.uid.includes(q)
  }
  const toggle = (uid: string) => setSelected(current => {
    const next = new Set(current)
    if (next.has(uid)) next.delete(uid)
    else next.add(uid)
    return next
  })
  // Chọn theo khoảng STT (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 4): STT chạy liên tục qua các nick đang hiện, theo ô tìm và nút lọc nick.
  // Page đã có trong danh sách data không chọn được: bỏ qua và báo.
  const showAlert = useUiStore(state => state.showAlert)
  const visibleRows = accountIds.filter(id => filter === 'all' || filter === id).flatMap(id => {
    const list = pagesByAccount.get(id)
    if (!list || list.length === 0 || failedAccountIds?.has(id)) return []
    return (groups.get(id) || []).filter(matches)
  })
  const sttByUid = new Map(visibleRows.map((row, index) => [row.uid, index + 1]))
  const selectRange = (range: RangeSelectRange) => {
    const result = addRangeToSelection(visibleRows, range, selected, row => row.uid, row => !existingUids.has(row.uid))
    setSelected(result.next)
    showAlert(rangeSelectionMessage(range.end - range.start + 1 - result.skipped, result.skipped), 'success')
  }
  const unselectRange = (range: RangeSelectRange) => {
    const result = removeRangeFromSelection(visibleRows, range, selected, row => row.uid)
    setSelected(result.next)
    showAlert(rangeUnselectMessage(result.removed), 'success')
  }
  const selectedByAccount = accountIds.map(id => ({ id, count: (groups.get(id) || []).filter(row => selected.has(row.uid)).length }))
  const total = selected.size

  return createPortal(
    <div className="modal-overlay" style={zIndex ? { zIndex } : undefined} role="dialog" aria-label="Chọn page">
      <div className="modal" style={{ width: 640, maxHeight: '82vh' }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">Chọn page</div>
            <div className="schedule-hint" style={{ marginTop: 4 }}>
              Page của {accounts.length} nick đã chọn: {accounts.map(account => account.name).join(', ')}
            </div>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} title="Đóng"><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="stepper-input" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Search size={14} />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm tên hoặc ID Page"
              style={{ border: 'none', outline: 'none', background: 'transparent', flex: 1, color: 'inherit' }} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['all', ...accountIds] as Array<number | 'all'>).map(value => (
              <button key={String(value)} type="button" className={`btn ${filter === value ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setFilter(value)}>
                {value === 'all' ? 'Tất cả' : nameOf(value)}
              </button>
            ))}
          </div>
          {visibleRows.length > 0 && (
            <RangeSelectBar className="picker-range" total={visibleRows.length} onAdd={selectRange} onRemove={unselectRange} />
          )}
          {accountIds.filter(id => filter === 'all' || filter === id).map(id => {
            const loaded = pagesByAccount.has(id)
            const scanned = (pagesByAccount.get(id) || []).length > 0
            const rows = (groups.get(id) || []).filter(matches)
            const all = groups.get(id) || []
            const selectable = all.filter(row => !existingUids.has(row.uid))
            const allSelected = selectable.length > 0 && selectable.every(row => selected.has(row.uid))
            return (
              <div key={id} data-page-picker-account={id} style={{ border: '1px solid var(--border-default)', borderRadius: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px',
                  borderBottom: '1px solid var(--border-default)', background: 'var(--bg-tertiary, transparent)' }}>
                  <strong>{nameOf(id)}</strong>
                  {scanned ? (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span className="schedule-hint">{all.filter(row => selected.has(row.uid)).length}/{all.length} đã chọn</span>
                      {selectable.length > 0 && (
                        <button type="button" className="btn btn-secondary" style={{ padding: '2px 8px', fontSize: 12 }}
                          onClick={() => setSelected(current => {
                            const next = new Set(current)
                            for (const row of selectable) {
                              if (allSelected) next.delete(row.uid)
                              else next.add(row.uid)
                            }
                            return next
                          })}>
                          {allSelected ? 'Bỏ chọn hết' : 'Chọn hết'}
                        </button>
                      )}
                    </span>
                  ) : null}
                </div>
                {!loaded ? (
                  <div className="schedule-hint" style={{ padding: '10px 12px' }}>Đang đọc danh sách Page…</div>
                ) : failedAccountIds?.has(id) ? (
                  <div style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span className="schedule-hint">Không đọc được danh sách Page của nick này.</span>
                    {onRetry && <button type="button" className="btn btn-secondary" onClick={onRetry}>Thử lại</button>}
                  </div>
                ) : !scanned ? (
                  <div style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span className="schedule-hint">Nick này chưa có danh sách Page.</span>
                    <button type="button" className="btn btn-secondary" onClick={() => onScan(id)}>Lấy danh sách Page</button>
                  </div>
                ) : rows.length === 0 ? (
                  <div className="schedule-hint" style={{ padding: '10px 12px' }}>
                    {all.length === 0 ? 'Các Page của nick này đã thuộc nick đứng trước.' : 'Không có Page khớp.'}
                  </div>
                ) : rows.map(row => {
                  const exists = existingUids.has(row.uid)
                  const others = alsoManagedBy.get(row.uid) || []
                  return (
                    <label key={row.uid} className="schedule-checkbox-label"
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderTop: '1px solid var(--border-subtle, transparent)' }}>
                      <span className="range-select-stt">{sttByUid.get(row.uid)}</span>
                      <input type="checkbox" checked={exists || selected.has(row.uid)} disabled={exists} onChange={() => toggle(row.uid)} />
                      <span style={{ display: 'flex', flexDirection: 'column' }}>
                        <span>{row.name}</span>
                        <span className="schedule-hint">
                          {row.uid}
                          {exists ? ' · Đã có trong danh sách' : ''}
                          {others.length > 0 ? ` · ${others.map(nameOf).join(', ')} cũng quản lý · đăng bằng ${nameOf(id)}` : ''}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
            )
          })}
        </div>
        <div className="modal-footer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span className="schedule-hint">
            Đã chọn {total} Page{total > 0 ? ` · ${selectedByAccount.filter(entry => entry.count > 0).map(entry => `${nameOf(entry.id)} ${entry.count}`).join(', ')}` : ''}
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Huỷ</button>
            <button type="button" className="btn btn-primary" disabled={total === 0}
              onClick={() => onConfirm(Array.from(selected).map(uid => contactByUid.get(uid)).filter((c): c is AutoAccountContact => !!c))}>
              Thêm {total} Page
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body
  )
}
