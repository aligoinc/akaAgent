/**
 * Ô "Liên tục đồng bộ data mới từ nhóm vào chiến dịch" + "Ngày kết thúc đồng bộ" của chiến dịch chạy bằng Nhóm data (V723,
 * anh chốt 04/12/2026; docs/DATA_GROUP_SYNC_END_PLAN.md). Dùng chung cho form thường và form Agent: phần giao diện, giá trị
 * thật sự gửi lúc lưu và lời gọi RPC sau khi gắn nguồn / khi sửa. Câu chữ lấy nguyên văn từ src/shared/dataGroupSync.ts.
 */
import { useEffect, useRef, useState } from 'react'
import type { CampaignDataGroupSource } from '../../../../shared/types'
import {
  dataGroupSyncCheckedForSource,
  dataGroupSyncDateBounds,
  dataGroupSyncEndDateError,
  dataGroupSyncTexts,
  dataGroupSyncToday,
  defaultDataGroupSyncEndDate
} from '../../../../shared/dataGroupSync'

const TEXTS = dataGroupSyncTexts('desktop')

/** Hai khoá trong formData của hai form. `dataGroupSyncEndDate` rỗng = dùng ngày đặt sẵn (đổi theo lịch tới khi khách tự chọn). */
export interface DataGroupSyncFormValues {
  dataGroupSyncEnabled?: boolean
  dataGroupSyncEndDate?: string
}

export interface DataGroupSyncChoice {
  enabled: boolean
  /** yyyy-mm-dd; rỗng khi bỏ tích. */
  endDate: string
}

/** Giá trị thật sự gửi lúc lưu. */
export function resolveDataGroupSyncChoice(
  values: DataGroupSyncFormValues,
  schedule: { scheduleType: string; scheduleEndDate?: string | null },
  today: string = dataGroupSyncToday()
): DataGroupSyncChoice {
  const enabled = values.dataGroupSyncEnabled !== false
  if (!enabled) return { enabled: false, endDate: '' }
  return {
    enabled: true,
    endDate: values.dataGroupSyncEndDate
      || defaultDataGroupSyncEndDate({ scheduleType: schedule.scheduleType, scheduleEndDate: schedule.scheduleEndDate, today })
  }
}

/** Lỗi lúc lưu (chỉ khi đang tích); null khi hợp lệ. */
export function dataGroupSyncChoiceError(choice: DataGroupSyncChoice, today: string = dataGroupSyncToday()): string | null {
  return choice.enabled ? dataGroupSyncEndDateError(choice.endDate, today) : null
}

/** Ngay sau khi gắn nguồn lúc tạo (hoặc khi đổi sang nhóm khác ở form Sửa). DB chưa có V723 thì bỏ qua. */
export async function applyDataGroupSyncAfterBind(campaignId: number, choice: DataGroupSyncChoice, requestId: string): Promise<void> {
  await window.electronAPI.setCampaignDataGroupSync({
    campaignId,
    enabled: choice.enabled,
    endDate: choice.enabled ? choice.endDate : null,
    initial: true,
    requestId
  })
}

/** Form Sửa: chỉ gọi khi ô tích hoặc ngày khác trạng thái đã lưu. Chưa đọc được nguồn thì không đụng. */
export function dataGroupSyncEditChanged(choice: DataGroupSyncChoice, source: CampaignDataGroupSource | null): boolean {
  if (!source) return false
  const savedEnabled = dataGroupSyncCheckedForSource(source)
  if (choice.enabled !== savedEnabled) return true
  return choice.enabled && choice.endDate !== (source.syncEndDate || '')
}

export async function applyDataGroupSyncOnEdit(
  campaignId: number,
  choice: DataGroupSyncChoice,
  source: CampaignDataGroupSource | null,
  requestId: string
): Promise<void> {
  if (!dataGroupSyncEditChanged(choice, source)) return
  await window.electronAPI.setCampaignDataGroupSync({
    campaignId,
    enabled: choice.enabled,
    endDate: choice.enabled ? choice.endDate : null,
    initial: false,
    requestId
  })
}

/**
 * Form Sửa chiến dịch Nhóm data: đọc nguồn một lần để ô tích theo trạng thái thật (đang nhận → tích, đã dừng → không tích) và
 * ngày đã lưu (chiến dịch cũ chưa có ngày thì để ô dùng ngày đặt sẵn). `onLoaded` chỉ gọi khi khách chưa tự đổi hai ô.
 */
export function useDataGroupSyncSource(
  campaignId: number | null | undefined,
  enabled: boolean,
  onLoaded: (values: DataGroupSyncFormValues) => void
): { source: CampaignDataGroupSource | null; loaded: boolean } {
  const [source, setSource] = useState<CampaignDataGroupSource | null>(null)
  const [loaded, setLoaded] = useState(false)
  const onLoadedRef = useRef(onLoaded)
  onLoadedRef.current = onLoaded
  useEffect(() => {
    if (!campaignId || !enabled) return
    let disposed = false
    window.electronAPI.getCampaignDataGroupSource(campaignId).then(row => {
      if (disposed) return
      setSource(row)
      setLoaded(true)
      if (row) {
        onLoadedRef.current({
          dataGroupSyncEnabled: dataGroupSyncCheckedForSource(row),
          dataGroupSyncEndDate: row.syncEndDate || ''
        })
      }
    }).catch(() => {
      if (!disposed) setLoaded(true)
    })
    return () => { disposed = true }
  }, [campaignId, enabled])
  return { source, loaded }
}

export interface DataGroupSyncFieldsProps {
  values: DataGroupSyncFormValues
  scheduleType: string
  scheduleEndDate?: string | null
  /** Lần tạo: bỏ tích hiện câu "chỉ lấy data lúc tạo". Form Sửa: bỏ tích = dừng nhận (không hiện câu đó). */
  isCreating: boolean
  disabled?: boolean
  onChange: (patch: DataGroupSyncFormValues) => void
}

export function DataGroupSyncFields({ values, scheduleType, scheduleEndDate, isCreating, disabled, onChange }: DataGroupSyncFieldsProps) {
  const today = dataGroupSyncToday()
  const bounds = dataGroupSyncDateBounds(today)
  const choice = resolveDataGroupSyncChoice(values, { scheduleType, scheduleEndDate }, today)
  return (
    <div className="data-group-sync-fields" style={{ marginTop: 14 }}>
      <label className="schedule-checkbox-label" style={{ fontWeight: 500 }}>
        <input
          type="checkbox"
          checked={choice.enabled}
          disabled={disabled}
          onChange={e => onChange({ dataGroupSyncEnabled: e.target.checked })}
        />
        <span>{TEXTS.checkbox}</span>
      </label>
      {choice.enabled ? (
        <div className="stepper-form-group schedule-end-date-field" style={{ marginTop: 8 }}>
          <label>{TEXTS.dateLabel}</label>
          <input
            type="date"
            aria-label={TEXTS.dateLabel}
            min={bounds.min}
            max={bounds.max}
            required
            disabled={disabled}
            value={choice.endDate}
            onChange={e => onChange({ dataGroupSyncEndDate: e.target.value })}
            className="stepper-input"
            style={{ maxWidth: 240 }}
          />
        </div>
      ) : isCreating ? (
        <span className="schedule-hint">{TEXTS.onceHint}</span>
      ) : null}
    </div>
  )
}

export interface DataGroupSyncReopenDialogProps {
  scheduleType: string
  scheduleEndDate?: string | null
  onCancel: () => void
  /** Ném lỗi thì hộp giữ nguyên và hiện câu lỗi. */
  onConfirm: (endDate: string) => Promise<void>
}

/** Nút "Nhận data mới trở lại" sau khi đã dừng: bắt chọn ngày kết thúc đồng bộ mới (câu 6 đã chốt). */
export function DataGroupSyncReopenDialog({ scheduleType, scheduleEndDate, onCancel, onConfirm }: DataGroupSyncReopenDialogProps) {
  const today = dataGroupSyncToday()
  const bounds = dataGroupSyncDateBounds(today)
  const [endDate, setEndDate] = useState(() => defaultDataGroupSyncEndDate({ scheduleType, scheduleEndDate, today }))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    const problem = dataGroupSyncEndDateError(endDate, dataGroupSyncToday())
    if (problem) {
      setError(problem)
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await onConfirm(endDate)
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err))
      setSubmitting(false)
    }
  }
  return (
    <div className="modal-overlay" style={{ zIndex: 2200 }} onMouseDown={submitting ? undefined : onCancel}>
      <div className="modal" style={{ maxWidth: 420 }} onMouseDown={event => event.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">{TEXTS.reopenTitle}</div>
        </div>
        <div className="modal-body">
          <p style={{ marginTop: 0 }}>{TEXTS.reopenBody}</p>
          <div className="stepper-form-group">
            <label>{TEXTS.dateLabel}</label>
            <input
              type="date"
              aria-label={TEXTS.dateLabel}
              min={bounds.min}
              max={bounds.max}
              required
              disabled={submitting}
              value={endDate}
              onChange={event => setEndDate(event.target.value)}
              className="stepper-input"
            />
          </div>
          {error && <div className="schedule-hint" style={{ color: 'var(--danger, #dc2626)' }}>{error}</div>}
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onCancel} disabled={submitting}>{TEXTS.reopenCancel}</button>
          <button className="btn btn-primary" onClick={() => void submit()} disabled={submitting}>{TEXTS.reopenConfirm}</button>
        </div>
      </div>
    </div>
  )
}
