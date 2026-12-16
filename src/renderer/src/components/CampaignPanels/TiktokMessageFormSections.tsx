// Phần riêng của form "TikTok - Nhắn tin" (docs/tiktok-dm-campaign/design.md mục 3): danh sách người nhận nhận cả link tài khoản lẫn link
// video (app nhắn cho chủ video). Phần chung (tài khoản, nội dung, lịch, giới hạn) đi cùng nhánh nhắn tin của CampaignFormModal.
import { useMemo } from 'react'
import {
  TIKTOK_MESSAGE_TARGET_REJECTION_TEXT, parseTiktokMessageTargetRows, type TiktokMessageTargetRows
} from '../../../../shared/tiktokMessage'

/** Bỏ dòng trống: ô nhập cho phép dòng trống giữa các link, không tính là dòng sai. */
export function parseTiktokMessageTargetInput(text: unknown): TiktokMessageTargetRows {
  const parsed = parseTiktokMessageTargetRows(text)
  return { ...parsed, rejected: parsed.rejected.filter(item => item.reason !== 'empty' && item.raw.trim() !== '') }
}

interface TargetProps {
  value: string
  onChange: (next: string) => void
  disabled?: boolean
}

/** Danh sách người nhận: mỗi dòng một link tài khoản hoặc link video, chuẩn hoá và bỏ trùng như lúc lưu. */
export function TiktokMessageTargetInput({ value, onChange, disabled }: TargetProps) {
  const parsed = useMemo(() => parseTiktokMessageTargetInput(value), [value])
  const accounts = parsed.rows.filter(row => row.kind === 'account').length
  const videos = parsed.rows.length - accounts
  return (
    <div className="stepper-form-group">
      <label>Link tài khoản hoặc link video TikTok</label>
      <textarea
        className="stepper-textarea"
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={'@shopabc\nhttps://www.tiktok.com/@shopabc\nhttps://www.tiktok.com/@shopabc/video/7350192837465012345'}
        rows={7}
        disabled={disabled}
        data-tiktok-message-targets
      />
      <div className="schedule-hint" data-tiktok-message-summary>
        Mỗi dòng một link. Với link video, app mở video và nhắn cho chủ video.
        {parsed.rows.length > 0 && (
          <> {' '}Đang có {parsed.rows.length} người nhận ({accounts} tài khoản, {videos} video)
            {parsed.duplicates > 0 ? `, bỏ ${parsed.duplicates} dòng trùng` : ''}.</>
        )}
      </div>
      {parsed.rejected.length > 0 && (
        <div className="schedule-hint" data-tiktok-message-rejected style={{ color: 'var(--accent-error)', marginTop: 4 }}>
          {parsed.rejected.slice(0, 5).map(item => (
            <div key={item.line}>
              Dòng {item.line} "{item.raw.length > 60 ? `${item.raw.slice(0, 60)}…` : item.raw}": {TIKTOK_MESSAGE_TARGET_REJECTION_TEXT[item.reason]}
            </div>
          ))}
          {parsed.rejected.length > 5 && <div>… và {parsed.rejected.length - 5} dòng khác</div>}
        </div>
      )}
    </div>
  )
}

/** Ô "Không nhắn lại người đã nhắn trong chiến dịch" (bật sẵn). Bật: mỗi tài khoản nhắn mỗi người một lần trong chiến dịch,
 *  kể cả link tài khoản và link video cùng một chủ. Tắt: người đã nhắn vẫn được nhắn lại khi khách thêm lại data. */
export function TiktokMessageSkipMessagedOption({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="stepper-form-group" style={{ marginTop: 8 }}>
      <label className="schedule-checkbox-label">
        <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} data-tiktok-message-skip-messaged />
        <span>Không nhắn lại người đã nhắn trong chiến dịch</span>
      </label>
    </div>
  )
}
