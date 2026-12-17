// "Chỉ giữ từ … đến …" / "Xoá từ … đến …" cho danh sách người nhận trong form tạo chiến dịch (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md
// mục 4, ý 3): có hộp xác nhận và Hoàn tác. Hoàn tác trả lại đúng mảng dòng trước khi cắt (cùng đối tượng dòng, kể cả ô đã sửa tay)
// và danh sách mã dòng chờ xoá như trước.
import { useRef, useState, type Dispatch, type KeyboardEvent, type SetStateAction } from 'react'
import {
  RANGE_SELECTION_TO_LABEL,
  dropRows,
  formatRangeCount,
  keepRows,
  rangeTrimConfirmMessage,
  rangeTrimDoneMessage,
  resolveRangeSelection
} from '../../../../shared/rangeSelection'
import { useUiStore } from '../../stores/uiStore'
import { showToast, useToastStore } from '../../stores/toastStore'
import type { RangeSelectRange } from './RangeSelectBar'
import './RangeSelect.css'

export type RangeTrimMode = 'keep' | 'drop'

interface RangeTrimOptions<Row extends { id?: number }> {
  rows: Row[]
  setRows: Dispatch<SetStateAction<Row[]>>
  deletedIds: number[]
  setDeletedIds: Dispatch<SetStateAction<number[]>>
  /** Chạy sau khi cắt và sau khi hoàn tác (vd về trang 1). */
  onChanged?: () => void
}

/** Cắt danh sách theo khoảng STT: hỏi lại, cắt, báo kèm Hoàn tác. */
export function useRangeTrim<Row extends { id?: number }>({ rows, setRows, deletedIds, setDeletedIds, onChanged }: RangeTrimOptions<Row>) {
  const showAlert = useUiStore(state => state.showAlert)
  const showConfirm = useUiStore(state => state.showConfirm)
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const deletedIdsRef = useRef(deletedIds)
  deletedIdsRef.current = deletedIds
  const changedRef = useRef(onChanged)
  changedRef.current = onChanged

  return (mode: RangeTrimMode, range: RangeSelectRange) => {
    const total = rowsRef.current.length
    const kept = mode === 'keep' ? range.end - range.start + 1 : total - (range.end - range.start + 1)
    const removedCount = total - kept
    if (removedCount <= 0) {
      showAlert('Không có người nhận nào bị bỏ.', 'info')
      return
    }
    const from = formatRangeCount(range.start)
    const to = formatRangeCount(range.end)
    showConfirm(rangeTrimConfirmMessage(mode, removedCount), () => {
      const before = rowsRef.current
      const beforeDeleted = deletedIdsRef.current
      const next = mode === 'keep' ? keepRows(before, range) : dropRows(before, range)
      const keptSet = new Set<Row>(next)
      const removedIds = before
        .filter(row => !keptSet.has(row) && typeof row.id === 'number')
        .map(row => row.id as number)
      setRows(next)
      if (removedIds.length > 0) setDeletedIds(current => Array.from(new Set([...current, ...removedIds])))
      changedRef.current?.()
      const undo = () => {
        if (rowsRef.current !== next) {
          showAlert('Danh sách đã thay đổi sau khi cắt nên không hoàn tác được.', 'info')
          return
        }
        setRows(before)
        setDeletedIds(beforeDeleted)
        changedRef.current?.()
      }
      const message = rangeTrimDoneMessage(mode, range, next.length)
      if (useToastStore.getState().hosts > 0) {
        showToast({ tone: 'ok', message, actionLabel: 'Hoàn tác', onAction: undo, durationMs: 10000 })
      } else {
        showAlert(message, 'success', { extraAction: { label: 'Hoàn tác', onClick: () => { undo() } } })
      }
    }, {
      title: mode === 'keep' ? `Chỉ giữ từ STT ${from} đến ${to}?` : `Xoá từ STT ${from} đến ${to}?`,
      confirmText: mode === 'keep' ? 'Chỉ giữ' : 'Xoá',
      variant: 'danger'
    })
  }
}

interface RangeTrimBarProps {
  total: number
  disabled?: boolean
  onTrim: (mode: RangeTrimMode, range: RangeSelectRange) => void
  className?: string
}

/** Hai ô STT + "Chỉ giữ" / "Xoá" cho danh sách trong form. */
export default function RangeTrimBar({ total, disabled, onTrim, className }: RangeTrimBarProps) {
  const showAlert = useUiStore(state => state.showAlert)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')

  const run = (mode: RangeTrimMode) => {
    if (disabled) return
    const result = resolveRangeSelection({ start, end, total })
    if (!result.ok) {
      showAlert(result.message, 'error')
      return
    }
    setStart(String(result.start))
    setEnd(String(result.end))
    onTrim(mode, { start: result.start, end: result.end })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.preventDefault()
  }

  return (
    <div className={`range-select-bar range-trim-bar${className ? ` ${className}` : ''}`} role="group" aria-label="Chỉ giữ hoặc xoá theo STT">
      <span>Từ STT</span>
      <input
        className="range-select-input"
        type="text"
        inputMode="numeric"
        value={start}
        onChange={event => setStart(event.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        aria-label="Từ STT"
        placeholder="1"
      />
      <span>{RANGE_SELECTION_TO_LABEL}</span>
      <input
        className="range-select-input"
        type="text"
        inputMode="numeric"
        value={end}
        onChange={event => setEnd(event.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        aria-label="Đến STT"
        placeholder={total > 0 ? formatRangeCount(total) : ''}
      />
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => run('keep')} disabled={disabled || !(total > 0)}
        title="Chỉ giữ người nhận trong khoảng STT này">
        Chỉ giữ
      </button>
      <button type="button" className="btn btn-secondary btn-sm range-trim-drop" onClick={() => run('drop')} disabled={disabled || !(total > 0)}
        title="Xoá người nhận trong khoảng STT này">
        Xoá
      </button>
    </div>
  )
}
