// Các phần riêng của form "TikTok - Comment seeding" (V758, docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 2.2, 2.4, 2.5): Comment theo, danh sách
// tài khoản / từ khoá, ô video của "Điều kiện tìm kiếm video". Phần chung (tài khoản, nội dung, lịch, giới hạn) đi cùng nhánh comment seeding
// của CampaignFormModal. Cài đặt lưu ở extra_settings.tiktokSeeding; mỗi dòng danh sách là một data đầu vào.
import { useMemo } from 'react'
import {
  TIKTOK_MAX_ACCOUNTS_PER_KEYWORD, TIKTOK_MAX_VIDEO_AGE_DAYS, parseTiktokTargetRows, tiktokSourceUsesKeywords,
  type TiktokSeedingSettings, type TiktokSeedingSource, type TiktokTargetRejection
} from '../../../../shared/tiktok'

/** Nguồn chạy được ở bản này (form không hiện tính năng chưa chạy); "Tìm tài khoản" thêm 11/12/2026. */
export const TIKTOK_SOURCES_READY: readonly TiktokSeedingSource[] = ['accounts', 'keyword_accounts', 'keyword_videos']

const clampInt = (value: string, min: number, max: number, fallback: number): number => {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

const REJECTION_TEXT: Record<TiktokTargetRejection, string> = {
  empty: 'dòng trống',
  short_link: 'link rút gọn, hãy dán link trang tài khoản',
  not_tiktok: 'không phải link TikTok',
  invalid: 'không đọc được tài khoản TikTok'
}

interface SourceProps {
  source: TiktokSeedingSource
  disabled?: boolean
  onChange: (next: TiktokSeedingSource) => void
}

/** "Comment theo" (mục 2.2). */
export function TiktokSourceSettings({ source, disabled, onChange }: SourceProps) {
  const usesKeywords = tiktokSourceUsesKeywords(source)
  // Bấm "Tìm theo từ khoá" thì chọn sẵn "Tìm tài khoản …" như bản vẽ mục 2.2 (bản chưa có nguồn này thì "Tìm video").
  const keywordSource: TiktokSeedingSource = usesKeywords ? source : TIKTOK_SOURCES_READY.includes('keyword_accounts') ? 'keyword_accounts' : 'keyword_videos'
  // Bị khoá (sửa chiến dịch) thì nút tròn chọn / không chọn gần như giống nhau trên nền tối: làm mờ dòng không được chọn.
  const dim = (selected: boolean) => disabled && !selected ? { opacity: 0.4 } : undefined
  return (
    <div className="stepper-form-group">
      <label className="schedule-checkbox-label" style={dim(!usesKeywords)}>
        <input type="radio" name="tiktok-seeding-source" checked={!usesKeywords} disabled={disabled} onChange={() => onChange('accounts')} />
        <span>Bài mới của danh sách tài khoản</span>
      </label>
      <div className="schedule-hint" style={{ marginLeft: 24, marginBottom: 8, ...dim(!usesKeywords) }}>
        Mỗi dòng một tài khoản TikTok. App comment các video mới nhất của từng tài khoản.
      </div>
      <label className="schedule-checkbox-label" style={dim(usesKeywords)}>
        <input type="radio" name="tiktok-seeding-source" checked={usesKeywords} disabled={disabled} onChange={() => onChange(keywordSource)} />
        <span>Tìm theo từ khoá</span>
      </label>
      {usesKeywords && (
        <div style={{ marginLeft: 24, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {TIKTOK_SOURCES_READY.includes('keyword_accounts') && (
            <label className="schedule-checkbox-label" style={dim(source === 'keyword_accounts')}>
              <input type="radio" name="tiktok-seeding-keyword-source" checked={source === 'keyword_accounts'} disabled={disabled}
                onChange={() => onChange('keyword_accounts')} />
              <span>Tìm tài khoản, rồi comment video mới nhất của họ</span>
            </label>
          )}
          {source === 'keyword_accounts' && (
            <div className="schedule-hint" style={{ marginLeft: 24 }}>
              App tìm tài khoản theo từng từ khoá, rồi làm như nguồn "Bài mới của danh sách tài khoản" với các tài khoản tìm được.
            </div>
          )}
          <label className="schedule-checkbox-label" style={dim(source === 'keyword_videos')}>
            <input type="radio" name="tiktok-seeding-keyword-source" checked={source === 'keyword_videos'} disabled={disabled}
              onChange={() => onChange('keyword_videos')} />
            <span>Tìm video, rồi comment vào video đó</span>
          </label>
          <div className="schedule-hint">Mỗi dòng một từ khoá.</div>
        </div>
      )}
    </div>
  )
}

interface TargetProps {
  source: TiktokSeedingSource
  value: string
  onChange: (next: string) => void
}

/** Danh sách tài khoản TikTok / danh sách từ khoá (mục 2.4): mỗi dòng một data, chuẩn hoá và bỏ trùng như lúc lưu. */
export function TiktokTargetInput({ source, value, onChange }: TargetProps) {
  const usesKeywords = tiktokSourceUsesKeywords(source)
  const parsed = useMemo(() => parseTiktokTargetRows(source, value), [source, value])
  return (
    <div className="stepper-form-group">
      <label>{usesKeywords ? 'Từ khoá' : 'Tài khoản TikTok'}</label>
      <textarea
        className="stepper-textarea"
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={usesKeywords ? 'quán ăn quận 7\nreview mỹ phẩm' : '@shopabc\nhttps://www.tiktok.com/@shopxyz'}
        rows={6}
        data-tiktok-targets
      />
      {parsed.rejected.length > 0 && (
        <div className="schedule-hint" data-tiktok-rejected style={{ color: 'var(--accent-error)', marginTop: 4 }}>
          {parsed.rejected.slice(0, 5).map(item => (
            <div key={item.line}>Dòng {item.line} "{item.text.length > 60 ? `${item.text.slice(0, 60)}…` : item.text}": {REJECTION_TEXT[item.reason]}</div>
          ))}
          {parsed.rejected.length > 5 && <div>… và {parsed.rejected.length - 5} dòng khác</div>}
        </div>
      )}
    </div>
  )
}

interface VideoSearchProps {
  settings: TiktokSeedingSettings
  onChange: (next: TiktokSeedingSettings) => void
}

/** Ô video của "Điều kiện tìm kiếm video" (mục 2.5); phần điều kiện nội dung video do form vẽ (dùng chung ô của Facebook). */
export function TiktokVideoSearchSettings({ settings, onChange }: VideoSearchProps) {
  const set = (patch: Partial<TiktokSeedingSettings>) => onChange({ ...settings, ...patch })
  const usesKeywords = tiktokSourceUsesKeywords(settings.source)
  return (
    <>
      <div className="stepper-form-row">
        <div className="stepper-form-group half">
          <label>Chỉ video đăng trong … ngày (0 = không giới hạn)</label>
          <div className="stepper-input-unit-wrap">
            <input
              type="number"
              className="stepper-input stepper-input-with-unit"
              min={0}
              max={TIKTOK_MAX_VIDEO_AGE_DAYS}
              value={settings.maxVideoAgeDays}
              onChange={event => set({ maxVideoAgeDays: clampInt(event.target.value, 0, TIKTOK_MAX_VIDEO_AGE_DAYS, 0) })}
            />
            <span className="stepper-input-unit">ngày</span>
          </div>
        </div>
        {settings.source === 'keyword_videos' && (
          <div className="stepper-form-group half">
            <label>Lượt xem tối thiểu</label>
            <input
              type="number"
              className="stepper-input"
              min={0}
              value={settings.minViews}
              onChange={event => set({ minViews: clampInt(event.target.value, 0, 1_000_000_000_000, 0) })}
            />
          </div>
        )}
        {settings.source === 'keyword_accounts' && (
          <div className="stepper-form-group half">
            <label>Số tài khoản lấy trên mỗi từ khoá</label>
            <input
              type="number"
              className="stepper-input"
              min={1}
              max={TIKTOK_MAX_ACCOUNTS_PER_KEYWORD}
              value={settings.accountsPerKeyword}
              onChange={event => set({ accountsPerKeyword: clampInt(event.target.value, 1, TIKTOK_MAX_ACCOUNTS_PER_KEYWORD, 5) })}
            />
            <div className="schedule-hint" style={{ marginTop: 4 }}>Lấy tài khoản chưa xét ở lượt trước.</div>
          </div>
        )}
      </div>
      {!usesKeywords || settings.source === 'keyword_accounts' ? (
        <div className="stepper-form-group">
          <label className="schedule-checkbox-label">
            <input type="checkbox" checked={settings.skipPinned} onChange={event => set({ skipPinned: event.target.checked })} />
            <span>Bỏ qua video ghim</span>
          </label>
        </div>
      ) : null}
      <div className="schedule-hint">
        Không comment trùng lặp: trong chiến dịch này, video nào tài khoản đã comment thì tài khoản đó không comment lại.
      </div>
    </>
  )
}
