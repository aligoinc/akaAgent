// "Lấy data đẩy vào Nhóm data" của TikTok - Comment seeding (V758, docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 2.7): chủ các video đã comment vào
// Nhóm data theo từng nơi nhận (tài khoản TikTok, SĐT / email chủ tài khoản ghi trong giới thiệu, link video), kèm thông tin lấy thêm và
// Info1–5. Cài đặt ở extra_settings.tiktokSeeding.collect; bộ chạy đẩy ở cuối mỗi data.
import { useEffect, useState } from 'react'
import type { DataGroup, DataTypeCategoryCode, DataTypeCategoryItem } from '../../../../shared/types'
import {
  TIKTOK_COLLECT_DATA_TYPE, TIKTOK_COLLECT_DESTINATIONS, TIKTOK_COLLECT_FIELDS, TIKTOK_COLLECT_INFO_KEYS, tiktokCollectSaveIssue,
  type TiktokCollectDestination, type TiktokCollectField, type TiktokCollectSettings
} from '../../../../shared/tiktokCollect'
import DataGroupPickerModal from '../DataGroups/DataGroupPickerModal'
import QuickCreateDataGroupDialog from '../DataGroups/QuickCreateDataGroupDialog'

const DESTINATION_TEXT: Record<TiktokCollectDestination, { label: string; typeLabel: string; defaultName: string }> = {
  account: { label: 'Tài khoản TikTok (chủ video)', typeLabel: 'TikTok · Tài khoản', defaultName: 'Tài khoản TikTok đã comment' },
  phone: { label: 'SĐT trong giới thiệu', typeLabel: 'Số điện thoại', defaultName: 'SĐT TikTok' },
  email: { label: 'Email trong giới thiệu', typeLabel: 'Email', defaultName: 'Email TikTok' },
  video: { label: 'Link video đã comment', typeLabel: 'TikTok · Link video', defaultName: 'Video TikTok đã comment' }
}

/** Chữ riêng của chiến dịch "TikTok - Tìm kiếm & tương tác" (câu anh duyệt 17/12/2026): chỉ hai nơi nhận tài khoản / link video. */
export interface TiktokCollectTexts {
  title: string
  hint?: string
  destinations: readonly TiktokCollectDestination[]
  labels: Partial<Record<TiktokCollectDestination, { label: string; hint?: string }>>
}

interface Props {
  settings: TiktokCollectSettings
  disabled?: boolean
  onChange: (next: TiktokCollectSettings) => void
  onNotice?: (message: string, kind: 'success' | 'error') => void
  texts?: TiktokCollectTexts
}

export function TiktokCollectSection({ settings, disabled, onChange, onNotice, texts }: Props) {
  const destinations = texts?.destinations ?? TIKTOK_COLLECT_DESTINATIONS
  const labelOf = (destination: TiktokCollectDestination) => texts?.labels[destination]?.label ?? DESTINATION_TEXT[destination].label
  const [types, setTypes] = useState<DataTypeCategoryItem[] | null>(null)
  const [picker, setPicker] = useState<TiktokCollectDestination | null>(null)
  const [creator, setCreator] = useState<TiktokCollectDestination | null>(null)

  useEffect(() => {
    if (!settings.enabled || types) return
    let cancelled = false
    window.electronAPI.listDataTypeCategoryItems()
      .then(items => { if (!cancelled) setTypes(items) })
      .catch(() => { if (!cancelled) setTypes([]) })
    return () => { cancelled = true }
  }, [settings.enabled, types])

  const typeId = (destination: TiktokCollectDestination): number | null =>
    types?.find(item => item.code === TIKTOK_COLLECT_DATA_TYPE[destination] && item.isActive !== false)?.id ?? null
  const setGroup = (destination: TiktokCollectDestination, group: Pick<DataGroup, 'id' | 'name'> | null) => {
    const groups = { ...settings.groups }
    if (group) groups[destination] = { groupId: group.id, groupName: group.name }
    else delete groups[destination]
    onChange({ ...settings, groups })
  }
  const toggleField = (field: TiktokCollectField, checked: boolean) => {
    const fields = checked ? [...settings.fields.filter(item => item !== field), field] : settings.fields.filter(item => item !== field)
    onChange({ ...settings, fields: TIKTOK_COLLECT_FIELDS.map(item => item.key).filter(key => fields.includes(key)) })
  }
  const issue = tiktokCollectSaveIssue(settings)
  const missingType = settings.enabled && types !== null && destinations.some(destination => !typeId(destination))

  return (
    <>
      <div className="stepper-form-group">
        <label className="schedule-checkbox-label">
          <input type="checkbox" checked={settings.enabled} disabled={disabled}
            onChange={event => onChange({ ...settings, enabled: event.target.checked })} />
          <span>{texts ? texts.title : 'Đẩy chủ các video đã comment vào Nhóm data'}</span>
        </label>
        {(texts ? texts.hint : 'SĐT và email chỉ có khi chủ tài khoản tự ghi trong phần giới thiệu.') && (
          <div className="schedule-hint" style={{ marginLeft: 24 }}>
            {texts ? texts.hint : 'SĐT và email chỉ có khi chủ tài khoản tự ghi trong phần giới thiệu.'}
          </div>
        )}
      </div>
      {settings.enabled && (
        <>
          {missingType && <div className="schedule-hint">Máy chủ chưa có loại Nhóm data TikTok. Vui lòng thử lại sau.</div>}
          {destinations.map(destination => {
            const group = settings.groups[destination]
            const hint = texts?.labels[destination]?.hint
            return (
              <div className="stepper-form-group" key={destination} data-tiktok-collect={destination}>
                <label className="stepper-label">{labelOf(destination)}</label>
                {hint && <div className="schedule-hint" style={{ marginBottom: 4 }}>{hint}</div>}
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="schedule-hint" style={{ margin: 0 }}>{group ? `Nhóm "${group.groupName || `#${group.groupId}`}"` : 'Không đẩy'}</span>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || !typeId(destination)}
                    onClick={() => setPicker(destination)}>Chọn nhóm</button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || !typeId(destination)}
                    onClick={() => setCreator(destination)}>Tạo nhóm mới</button>
                  {group && (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => setGroup(destination, null)}>Bỏ chọn</button>
                  )}
                </div>
              </div>
            )
          })}
          {issue && <div className="campaign-form-field-error" role="alert">{issue}</div>}
          <div className="stepper-form-group">
            <label className="stepper-label">Thông tin lấy thêm</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 4 }}>
              {TIKTOK_COLLECT_FIELDS.map(field => (
                <label className="schedule-checkbox-label" key={field.key}>
                  <input type="checkbox" checked={settings.fields.includes(field.key)} disabled={disabled}
                    onChange={event => toggleField(field.key, event.target.checked)} />
                  <span>{field.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="stepper-form-group">
            <label className="stepper-label">Đưa vào cột Info</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
              {TIKTOK_COLLECT_INFO_KEYS.map((key, index) => (
                <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="schedule-hint" style={{ margin: 0 }}>Info{index + 1}</span>
                  <select className="stepper-input" value={settings.infoMap[key]} disabled={disabled} aria-label={`Info${index + 1}`}
                    onChange={event => onChange({ ...settings, infoMap: { ...settings.infoMap, [key]: event.target.value as TiktokCollectField | '' } })}>
                    <option value="">(trống)</option>
                    {TIKTOK_COLLECT_FIELDS.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
        </>
      )}
      {picker && (
        <DataGroupPickerModal ownedOnly
          selectedGroupId={settings.groups[picker]?.groupId ?? null}
          compatibleDataTypeCategoryItemId={typeId(picker)}
          onSelect={group => {
            const id = typeId(picker)
            if (id && group.dataTypeCategoryItemId && group.dataTypeCategoryItemId !== id) {
              onNotice?.('Nhóm data này không đúng loại dữ liệu của ô này.', 'error')
              return
            }
            setGroup(picker, group)
            setPicker(null)
          }}
          onClose={() => setPicker(null)}
        />
      )}
      {creator && (
        <QuickCreateDataGroupDialog
          dataTypeCode={TIKTOK_COLLECT_DATA_TYPE[creator] as DataTypeCategoryCode}
          typeLabel={DESTINATION_TEXT[creator].typeLabel}
          subtitle={`Cho ô "${labelOf(creator)}"`}
          defaultName={`${DESTINATION_TEXT[creator].defaultName} ${new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`}
          onCreated={group => {
            setGroup(creator, group)
            setCreator(null)
            onNotice?.('Đã tạo nhóm data và chọn cho ô này.', 'success')
          }}
          onClose={() => setCreator(null)}
        />
      )}
    </>
  )
}
