/**
 * Hỏi sửa riêng chiến dịch đang mở hay cả nhóm (các chiến dịch tạo cùng lúc từ một tin), kèm bảng chiến dịch của nhóm và chiến dịch nào đổi theo
 * khi sửa cả nhóm (bản thiết kế "Sửa chiến dịch"). Câu hỏi giữ nguyên câu anh duyệt 09/12/2026.
 */
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock, X } from 'lucide-react'
import { LISTING_SITE_LABELS, type ListingEditScope, type ListingGroupInfo } from '../../../../shared/listingPost'

interface Props {
  group: ListingGroupInfo
  accountName: (id: number) => string
  onPick: (scope: ListingEditScope) => void
  onClose: () => void
}

export function ListingEditScopeModal({ group, accountName, onPick, onClose }: Props) {
  const [scope, setScope] = useState<ListingEditScope>('one')
  const total = group.members.length
  const editable = group.members.filter(member => member.state === 'editable').length
  return createPortal(
    <div className="modal-overlay listing-preview-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="listing-scope-modal" role="dialog" aria-label="Sửa tin đăng">
        <div className="modal-header">
          <span className="modal-title">Sửa tin đăng</span>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng"><X size={18} /></button>
        </div>
        <div className="listing-scope-body">
          <p className="listing-scope-question">
            Tin này đăng lên {total} trang (mỗi trang một chiến dịch). Sửa riêng chiến dịch này hay cả {total} chiến dịch?
          </p>
          <div className="listing-options listing-scope-options">
            <label className={`listing-option${scope === 'one' ? ' is-selected' : ''}`}>
              <input type="radio" name="listing-edit-scope" checked={scope === 'one'} onChange={() => setScope('one')} />
              <span>Chỉ chiến dịch này</span>
            </label>
            <label className={`listing-option${scope === 'group' ? ' is-selected' : ''}`}>
              <input type="radio" name="listing-edit-scope" checked={scope === 'group'} onChange={() => setScope('group')} />
              <span>Cả {total} chiến dịch</span>
            </label>
          </div>
          <table className="listing-scope-table">
            <thead>
              <tr><th>Chiến dịch</th><th>Trạng thái</th><th>Khi sửa cả nhóm</th></tr>
            </thead>
            <tbody>
              {group.members.map(member => (
                <tr key={member.campaignId} className={member.campaignId === group.campaignId ? 'is-current' : ''}>
                  <td>
                    <strong>{LISTING_SITE_LABELS[member.site]}</strong>
                    <span className="listing-muted"> · {accountName(member.accountId)}</span>
                  </td>
                  <td>{member.status ? member.status.charAt(0).toUpperCase() + member.status.slice(1) : ''}</td>
                  <td>
                    {member.state === 'editable' ? 'Đổi theo' : (
                      <span className="listing-scope-locked" title={member.reason || undefined}><Lock size={12} /> Không đổi</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {editable < total ? (
            <span className="listing-muted">{total - editable} chiến dịch đã chạy tin hoặc đang đăng nên không đổi theo.</span>
          ) : null}
        </div>
        <div className="listing-post-footer">
          <div className="listing-post-blockers" />
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Hủy</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onPick(scope)}>
            {scope === 'one' ? 'Sửa chiến dịch này' : `Sửa cả ${total} chiến dịch`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
