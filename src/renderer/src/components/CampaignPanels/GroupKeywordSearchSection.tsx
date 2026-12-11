import {
  GROUP_SEARCH_KEYWORD_MAX,
  getGroupSearchPostYearOptions,
  normalizeGroupSearchPostYear,
  parseGroupSearchKeywords
} from '../../../../shared/groupSearchKeywords'

interface GroupKeywordSearchSectionProps {
  enabled: boolean
  keywordsText: string
  recentOnly: boolean
  postYear: string
  maxPostsPerKeyword: number
  disabledByNewInteractors: boolean
  onToggleEnabled: (checked: boolean) => void
  onChangeKeywordsText: (value: string) => void
  onChangeRecentOnly: (checked: boolean) => void
  onChangePostYear: (value: string) => void
  agentChanged?: (field: string) => boolean | undefined
}

const YEAR_OPTIONS = getGroupSearchPostYearOptions()

export default function GroupKeywordSearchSection({
  enabled,
  keywordsText,
  recentOnly,
  postYear,
  maxPostsPerKeyword,
  disabledByNewInteractors,
  onToggleEnabled,
  onChangeKeywordsText,
  onChangeRecentOnly,
  onChangePostYear,
  agentChanged
}: GroupKeywordSearchSectionProps) {
  const keywords = parseGroupSearchKeywords(keywordsText)
  const normalizedYear = normalizeGroupSearchPostYear(postYear)
  const safeMaxPosts = Math.max(1, Number(maxPostsPerKeyword) || 1)

  const handleRemoveKeyword = (removeIndex: number) => {
    const next = keywords.filter((_, index) => index !== removeIndex)
    onChangeKeywordsText(next.join(', '))
  }

  const handleDedupe = () => {
    onChangeKeywordsText(keywords.join(', '))
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 12,
        marginBottom: 14,
        borderRadius: 10,
        border: enabled
          ? '1px solid color-mix(in srgb, var(--accent-primary, #2563eb) 45%, var(--border-color, #334155))'
          : '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
        background: enabled
          ? 'color-mix(in srgb, var(--accent-primary, #2563eb) 6%, transparent)'
          : 'transparent'
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <label className="schedule-checkbox-label" style={{ opacity: disabledByNewInteractors ? 0.6 : 1 }}>
          <input
            type="checkbox"
            checked={enabled}
            disabled={disabledByNewInteractors}
            data-agent-field="isFindInGroupByKeywords"
            data-agent-filled={agentChanged?.('isFindInGroupByKeywords')}
            onChange={e => onToggleEnabled(e.target.checked)}
          />
          <span style={{ fontWeight: 600 }}>Tìm kiếm bài viết theo từ khóa trong group</span>
        </label>
        <div className="schedule-hint" style={{ marginLeft: 24 }}>
          {disabledByNewInteractors
            ? 'Không dùng đồng thời với "Những người tương tác mới". Bỏ chọn "Những người tương tác mới" ở bước Cấu hình tìm kiếm để bật tính năng này.'
            : 'Vào từng group, lần lượt nhập từng từ khóa vào ô tìm kiếm của group trên Facebook rồi mới quét bài viết và bình luận trả về.'}
        </div>
      </div>

      {enabled && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 8, borderTop: '1px solid var(--border-color, rgba(148, 163, 184, 0.2))' }}>
          <div className="stepper-form-group" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
              <label style={{ marginBottom: 0 }}>
                Danh sách từ khóa tìm trong group <span style={{ color: 'var(--accent-error, #ef4444)' }}>*</span>
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                <span style={{ color: keywords.length > 0 && keywords.length <= GROUP_SEARCH_KEYWORD_MAX ? 'var(--accent-primary, #3b82f6)' : 'var(--accent-error, #ef4444)', fontWeight: 600 }}>
                  {keywords.length > GROUP_SEARCH_KEYWORD_MAX ? `${keywords.length}/${GROUP_SEARCH_KEYWORD_MAX} từ khóa` : `${keywords.length} từ khóa hợp lệ`}
                </span>
                {keywords.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDedupe}
                    style={{
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, rgba(148, 163, 184, 0.35))',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer'
                    }}
                  >
                    Làm sạch / bỏ trùng
                  </button>
                )}
              </div>
            </div>
            <textarea
              className="stepper-textarea"
              rows={3}
              value={keywordsText}
              data-agent-field="groupSearchKeywords"
              data-agent-filled={agentChanged?.('groupSearchKeywords')}
              onChange={e => onChangeKeywordsText(e.target.value)}
              placeholder="Nhập các từ khóa cần tìm trong group, cách nhau bằng dấu phẩy (,), chấm phẩy (;) hoặc xuống dòng, tối đa 20 từ khóa&#10;Ví dụ: cần mua căn hộ, tìm nguồn sỉ, báo giá thi công"
            />
            {keywords.length === 0 ? (
              <div className="schedule-hint" style={{ color: 'var(--accent-error, #ef4444)', marginTop: 4 }}>
                Vui lòng nhập ít nhất 1 từ khóa khi bật tìm kiếm trong group.
              </div>
            ) : keywords.length > GROUP_SEARCH_KEYWORD_MAX ? (
              <div className="schedule-hint" style={{ color: 'var(--accent-error, #ef4444)', marginTop: 4 }}>
                Chỉ nhập tối đa {GROUP_SEARCH_KEYWORD_MAX} từ khóa (đang có {keywords.length}).
              </div>
            ) : (
              <div className="schedule-hint" style={{ marginTop: 4 }}>
                Phân tách bằng dấu phẩy (,), chấm phẩy (;) hoặc xuống dòng, tối đa {GROUP_SEARCH_KEYWORD_MAX} từ khóa. Tối đa {keywords.length} từ khóa × {safeMaxPosts} bài = {keywords.length * safeMaxPosts} bài / group (tự bỏ bài trùng giữa các từ khóa).
              </div>
            )}
            {keywords.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {keywords.map((kw, index) => (
                  <span
                    key={`${kw.toLowerCase()}-${index}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      padding: '2px 8px',
                      borderRadius: 6,
                      border: '1px solid color-mix(in srgb, var(--accent-primary, #3b82f6) 35%, transparent)',
                      background: 'color-mix(in srgb, var(--accent-primary, #3b82f6) 10%, transparent)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    <span style={{ opacity: 0.65, fontSize: 11 }}>#{index + 1}</span>
                    <span>{kw}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveKeyword(index)}
                      title="Xóa từ khóa"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        padding: 0,
                        lineHeight: 1,
                        fontSize: 13
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="stepper-form-row" style={{ alignItems: 'flex-end' }}>
            <div className="stepper-form-group half" style={{ marginBottom: 0 }}>
              <label className="schedule-checkbox-label" style={{ minHeight: 36 }}>
                <input
                  type="checkbox"
                  checked={recentOnly}
                  data-agent-field="groupSearchRecentOnly"
                  data-agent-filled={agentChanged?.('groupSearchRecentOnly')}
                  onChange={e => onChangeRecentOnly(e.target.checked)}
                />
                <span>Mới đây nhất</span>
              </label>
            </div>
            <div className="stepper-form-group half" style={{ marginBottom: 0 }}>
              <label>Ngày đăng (theo năm)</label>
              <select
                className="stepper-input"
                value={normalizedYear}
                data-agent-field="groupSearchPostYear"
                data-agent-filled={agentChanged?.('groupSearchPostYear')}
                onChange={e => onChangePostYear(e.target.value)}
              >
                {YEAR_OPTIONS.map(option => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="schedule-hint">
            Áp dụng cho group có bộ lọc này; với group Mua và bán thuần, hệ thống tự bật &quot;Xem bài viết&quot; để đọc đầy đủ bài post và bình luận.
          </div>
        </div>
      )}
    </div>
  )
}
