import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { emailSuppressionReasonLabel, type EmailSuppressionPage } from '../../../../shared/emailSuppressions'
import { formatOptOutDate } from './MessageOptOutCustomersSettings'

/** Email không nhận được thư của tổ chức (V694): app không gửi tới các email này nữa; gỡ thì lần sau gửi lại. */
export default function EmailSuppressionsSettings({ revision }: { revision: number }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [localRevision, setLocalRevision] = useState(0)
  const [result, setResult] = useState<EmailSuppressionPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    let ignored = false
    setLoading(true)
    setError('')
    const timer = setTimeout(() => {
      void window.electronAPI.listEmailSuppressions({ search: search.trim(), page })
        .then(data => { if (!ignored) setResult(data) })
        .catch(() => { if (!ignored) setError('Không thể tải danh sách email không nhận được thư. Vui lòng thử lại.') })
        .finally(() => { if (!ignored) setLoading(false) })
    }, search.trim() ? 300 : 0)
    return () => { ignored = true; clearTimeout(timer) }
  }, [search, page, revision, localRevision])

  const reload = () => setLocalRevision(value => value + 1)
  const remove = async (id: number) => {
    setRemoving(id)
    setActionError('')
    try {
      await window.electronAPI.removeEmailSuppression(id)
      reload()
    } catch (err) {
      setActionError(err instanceof Error && err.message ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Không gỡ được email. Vui lòng thử lại.')
    } finally {
      setRemoving(null)
    }
  }
  const currentPage = result?.page || 1
  const totalPages = Math.max(1, Math.ceil((result?.total || 0) / (result?.pageSize || 50)))
  return <div className="message-opt-out-settings">
    <p className="email-suppression-hint">
      App tự ghi email không tồn tại hoặc bị máy chủ thư trả lại, và không gửi tới các email này nữa (áp dụng cho cả tổ chức).
      Gỡ một email thì lần sau chiến dịch sẽ gửi lại.
    </p>
    <label className="message-opt-out-search">
      <Search size={16} aria-hidden="true" />
      <input aria-label="Tìm email không nhận được thư" placeholder="Tìm email, chiến dịch…"
        maxLength={200} value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} />
    </label>
    {actionError && <div className="email-suppression-error" role="alert">{actionError}</div>}
    <div className="message-opt-out-table-wrap" aria-busy={loading}>
      <table className="message-opt-out-table email-suppression-table" aria-label="Email không nhận được thư">
        <thead><tr>
          {['STT', 'Email', 'Lý do', 'Ghi nhận lần đầu', 'Lần gần nhất', 'Từ chiến dịch', ''].map((label, index) => <th scope="col" key={index}>{label}</th>)}
        </tr></thead>
        <tbody>
          {loading ? <tr><td colSpan={7} className="message-opt-out-empty" role="status">Đang tải...</td></tr>
            : error ? <tr><td colSpan={7} className="message-opt-out-empty">
              <div role="alert">{error}</div><button type="button" className="btn btn-secondary" onClick={reload}>Thử lại</button>
            </td></tr>
              : !result?.items.length ? <tr><td colSpan={7} className="message-opt-out-empty">{search.trim() ? 'Không tìm thấy email phù hợp.' : 'Chưa có email nào không nhận được thư.'}</td></tr>
                : result.items.map((item, index) => <tr key={item.id}>
                  <td>{(currentPage - 1) * result.pageSize + index + 1}</td>
                  <td>{item.email}</td>
                  <td title={item.detail || undefined}>{emailSuppressionReasonLabel(item.reason)}</td>
                  <td className="message-opt-out-nowrap">{formatOptOutDate(item.firstSeenAt)}</td>
                  <td className="message-opt-out-nowrap">{formatOptOutDate(item.lastSeenAt)}</td>
                  <td>{item.sourceCampaignName || '—'}</td>
                  <td><button type="button" className="btn btn-secondary" disabled={removing !== null}
                    onClick={() => void remove(item.id)}>{removing === item.id ? 'Đang gỡ…' : 'Gỡ'}</button></td>
                </tr>)}
        </tbody>
      </table>
    </div>
    <div className="message-opt-out-pagination">
      <span>{error || loading ? '—' : `${result?.total || 0} email`}</span>
      <div>
        <button type="button" className="btn-icon" aria-label="Trang trước" disabled={loading || !!error || currentPage <= 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} /></button>
        <span>Trang {currentPage}/{totalPages}</span>
        <button type="button" className="btn-icon" aria-label="Trang sau" disabled={loading || !!error || currentPage >= totalPages} onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} /></button>
      </div>
    </div>
  </div>
}
