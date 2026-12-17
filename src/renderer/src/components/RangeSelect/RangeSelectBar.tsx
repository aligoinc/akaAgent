// Thanh "Chọn từ STT … đến … / Tích chọn / Bỏ chọn" (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 4).
// Luật kiểm khoảng và câu chữ ở src/shared/rangeSelection.ts (chép nguyên văn từ WebApp). Thanh chỉ nhận số, kiểm khoảng
// rồi gọi onAdd / onRemove; màn gọi tự đọc thêm trang (nếu cần), cộng / bỏ vào phần đã chọn và báo kết quả.
import { useRef, useState, type KeyboardEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import {
  RANGE_SELECTION_ADD_LABEL,
  RANGE_SELECTION_LABEL,
  RANGE_SELECTION_REMOVE_LABEL,
  RANGE_SELECTION_TO_LABEL,
  formatRangeCount,
  resolveRangeSelection
} from '../../../../shared/rangeSelection'
import { useUiStore } from '../../stores/uiStore'
import './RangeSelect.css'

export interface RangeSelectRange {
  start: number
  end: number
}

interface RangeSelectBarProps {
  /** Tổng số dòng theo bộ lọc và cách sắp xếp đang xem. */
  total: number
  /** Trần số dòng một lần chọn (danh sách phải đọc thêm trang từ máy chủ). */
  maxRows?: number
  disabled?: boolean
  /** Màn gọi đang bận (vd đang tải trang): khoá nút nhưng không hiện "Đang đọc". */
  busy?: boolean
  /** Số dòng đang chọn (hiện cuối thanh khi > 0). */
  selectedCount?: number
  onAdd: (range: RangeSelectRange) => void | Promise<void>
  onRemove?: (range: RangeSelectRange) => void | Promise<void>
  className?: string
}

export default function RangeSelectBar({
  total, maxRows, disabled, busy, selectedCount, onAdd, onRemove, className
}: RangeSelectBarProps) {
  const showAlert = useUiStore(state => state.showAlert)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [pending, setPending] = useState(false)
  const runningRef = useRef(false)
  const locked = disabled || busy || pending

  const run = async (mode: 'add' | 'remove') => {
    if (runningRef.current || disabled || busy) return
    const handler = mode === 'add' ? onAdd : onRemove
    if (!handler) return
    const result = resolveRangeSelection({ start, end, total, maxRows })
    if (!result.ok) {
      showAlert(result.message, 'error')
      return
    }
    setStart(String(result.start))
    setEnd(String(result.end))
    runningRef.current = true
    setPending(true)
    try {
      await handler({ start: result.start, end: result.end })
    } finally {
      runningRef.current = false
      setPending(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    void run('add')
  }

  return (
    <div className={`range-select-bar${className ? ` ${className}` : ''}`} role="group" aria-label={RANGE_SELECTION_LABEL} aria-busy={pending}>
      <span>{RANGE_SELECTION_LABEL}</span>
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
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void run('add')} disabled={locked || !(total > 0)}>
        {RANGE_SELECTION_ADD_LABEL}
      </button>
      {onRemove && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void run('remove')} disabled={locked || !(total > 0)}>
          {RANGE_SELECTION_REMOVE_LABEL}
        </button>
      )}
      {pending && (
        <span className="range-select-pending" role="status">
          <LoaderCircle size={13} className="spin" /> Đang đọc data…
        </span>
      )}
      {!pending && selectedCount !== undefined && selectedCount > 0 && (
        <span className="range-select-count">Đã chọn {formatRangeCount(selectedCount)}</span>
      )}
    </div>
  )
}
