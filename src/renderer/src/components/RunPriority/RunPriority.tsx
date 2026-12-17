import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import {
  RUN_PRIORITY_HELP, RUN_PRIORITY_LABEL, RUN_PRIORITY_LIMIT_HELP, RUN_PRIORITY_MENU, RUN_PRIORITY_OPTIONS,
  runPriorityTag, type RunPriorityValue,
} from '../../../../shared/accountCampaignLoadView'
import { useEscapeToClose } from '../../lib/escapeStack'
import './RunPriority.css'

/**
 * Ô "Mức ưu tiên" (V807, mục 3 của docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md ở WebApp). Chỉ hiện khi DB báo runPriorityEnabled
 * và loại chiến dịch không phải SMS / gọi tự động. Câu chữ dùng chung với Web (src/shared/accountCampaignLoadView.ts).
 */
export function RunPriorityField({ value, onChange, disabled = false }: {
  value: RunPriorityValue
  onChange: (value: RunPriorityValue) => void
  disabled?: boolean
}) {
  const id = useId()
  return <div className="stepper-form-group run-priority-field">
    <span className="run-priority-label" id={`${id}-label`}>{RUN_PRIORITY_LABEL}</span>
    <div className="run-priority-options" role="radiogroup" aria-labelledby={`${id}-label`}>
      {RUN_PRIORITY_OPTIONS.map(option => <label key={option.value}
        className={`run-priority-option${value === option.value ? ' is-active' : ''}${option.value === 1 ? ' is-high' : option.value === -1 ? ' is-low' : ''}`}>
        <input type="radio" name={`${id}-priority`} value={option.value} checked={value === option.value} disabled={disabled}
          onChange={() => onChange(option.value)} />
        <span>{option.label}</span>
      </label>)}
    </div>
    <p className="schedule-hint">{RUN_PRIORITY_HELP}</p>
    <p className="schedule-hint">{RUN_PRIORITY_LIMIT_HELP}</p>
  </div>
}

/** Nhãn "Ưu tiên cao" / "Ưu tiên thấp" trên dòng chiến dịch; Bình thường không hiện gì. */
export function RunPriorityTag({ value }: { value: RunPriorityValue | undefined }) {
  const label = runPriorityTag(value)
  if (!label) return null
  return <span className={`run-priority-tag ${value === 1 ? 'is-high' : 'is-low'}`}>{label}</span>
}

/** Hộp "Đặt mức ưu tiên" của menu Hành động: đổi được cả khi chiến dịch đang chạy (không dừng giữa chừng). */
export function RunPriorityDialog({ campaignName, value, onClose, onSave }: {
  campaignName: string
  value: RunPriorityValue
  onClose: () => void
  onSave: (value: RunPriorityValue) => Promise<void>
}) {
  const titleId = useId()
  const [picked, setPicked] = useState<RunPriorityValue>(value)
  const [saving, setSaving] = useState(false)
  const close = () => { if (!saving) onClose() }
  useEscapeToClose(close, true)
  const save = async () => {
    if (picked === value) { onClose(); return }
    setSaving(true)
    try {
      await onSave(picked)
    } finally {
      setSaving(false)
    }
  }
  return createPortal(<div className="modal-overlay run-priority-overlay" onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
    <div className="campaign-full-modal run-priority-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={event => event.stopPropagation()}>
      <div className="campaign-modal-top run-priority-dialog-top">
        <h2 className="section-title run-priority-dialog-title" id={titleId}>{RUN_PRIORITY_MENU}</h2>
        <button type="button" className="btn-icon" onClick={close} title="Đóng" aria-label="Đóng" disabled={saving}><X size={18} /></button>
      </div>
      <div className="campaign-modal-body run-priority-dialog-body">
        <div className="run-priority-dialog-name" title={campaignName}>{campaignName}</div>
        <RunPriorityField value={picked} onChange={setPicked} disabled={saving} />
      </div>
      <div className="modal-footer run-priority-dialog-footer">
        <button type="button" className="btn btn-ghost" onClick={close} disabled={saving}>Hủy</button>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </div>
  </div>, document.body)
}
