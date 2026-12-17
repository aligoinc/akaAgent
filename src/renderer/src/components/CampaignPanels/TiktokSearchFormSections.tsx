// Các phần riêng của form "TikTok - Tìm kiếm & tương tác" (docs/TIKTOK_SEARCH_CAMPAIGN_PLAN.md, bản thiết kế anh duyệt 17/12/2026):
// Nguồn, danh sách link / từ khoá kèm khung "aka gợi ý từ khoá", Điều kiện tìm kiếm. Kiêm comment, Kiêm nhắn tin, lịch, giới hạn và
// Nhóm data đi cùng CampaignFormModal. Cài đặt lưu ở extra_settings.tiktokSearch; mỗi dòng danh sách là một data đầu vào.
import { useEffect, useMemo, useRef, useState } from 'react'
import { TIKTOK_MAX_VIDEO_AGE_DAYS } from '../../../../shared/tiktok'
import { TIKTOK_MESSAGE_TARGET_REJECTION_TEXT } from '../../../../shared/tiktokMessage'
import {
  TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS, TIKTOK_SEARCH_MAX_PER_KEYWORD, TIKTOK_SEARCH_MAX_SUGGESTIONS, mergeTiktokSearchKeywords,
  parseTiktokSearchRows, type TiktokSearchSettings, type TiktokSearchSource
} from '../../../../shared/tiktokSearch'
import {
  TIKTOK_KEYWORDS_AI_MESSAGES, TIKTOK_KEYWORD_GROUPS, tiktokKeywordsDescriptionIsShort, type TiktokKeywordGroupKey
} from '../../../../shared/tiktokSearchKeywordsAi'

const clampInt = (value: string, min: number, max: number, fallback: number): number => {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

const BIG = 1_000_000_000_000

interface SourceProps {
  settings: TiktokSearchSettings
  disabled?: boolean
  onSource: (next: TiktokSearchSource) => void
  onChange: (next: TiktokSearchSettings) => void
}

/** Mục "Nguồn": Link có sẵn / Tìm theo từ khoá (+ Tìm gì). */
export function TiktokSearchSourceSettings({ settings, disabled, onSource, onChange }: SourceProps) {
  const isKeywords = settings.source === 'keywords'
  const dim = (selected: boolean) => disabled && !selected ? { opacity: 0.4 } : undefined
  return (
    <div className="stepper-form-group" data-tiktok-search-source>
      <label className="schedule-checkbox-label" style={dim(!isKeywords)}>
        <input type="radio" name="tiktok-search-source" checked={!isKeywords} disabled={disabled} onChange={() => onSource('links')} />
        <span>Link có sẵn</span>
      </label>
      <div className="schedule-hint" style={{ marginLeft: 24, marginBottom: 8, ...dim(!isKeywords) }}>
        Mỗi dòng một link tài khoản hoặc link video TikTok.
      </div>
      <label className="schedule-checkbox-label" style={dim(isKeywords)}>
        <input type="radio" name="tiktok-search-source" checked={isKeywords} disabled={disabled} onChange={() => onSource('keywords')} />
        <span>Tìm theo từ khoá</span>
      </label>
      <div className="schedule-hint" style={{ marginLeft: 24, ...dim(isKeywords) }}>
        App tìm tài khoản, video trên TikTok theo từng từ khoá.
      </div>
      {isKeywords && (
        <div style={{ marginLeft: 24, marginTop: 8 }}>
          <label className="stepper-label">Tìm gì</label>
          <div style={{ display: 'flex', gap: 16 }}>
            <label className="schedule-checkbox-label">
              <input type="checkbox" checked={settings.findAccounts} data-tiktok-search-find="accounts"
                onChange={event => onChange({ ...settings, findAccounts: event.target.checked })} />
              <span>Tài khoản</span>
            </label>
            <label className="schedule-checkbox-label">
              <input type="checkbox" checked={settings.findVideos} data-tiktok-search-find="videos"
                onChange={event => onChange({ ...settings, findVideos: event.target.checked })} />
              <span>Video</span>
            </label>
          </div>
          {!settings.findAccounts && !settings.findVideos && (
            <div className="campaign-form-field-error" role="alert">Chọn ít nhất một loại.</div>
          )}
        </div>
      )}
    </div>
  )
}

interface TargetProps {
  settings: TiktokSearchSettings
  value: string
  onChange: (next: string) => void
  onSettings: (next: TiktokSearchSettings) => void
  /** Khung aka có cấu hình AI cho loại chiến dịch này (V805); không có thì chỉ hiện ô mô tả (vẫn dùng cho AI lọc). */
  aiAvailable: boolean
}

/** Danh sách link / từ khoá. Nguồn từ khoá có khung "aka gợi ý từ khoá" và ô "Tìm thêm theo gợi ý của TikTok". */
export function TiktokSearchTargetInput({ settings, value, onChange, onSettings, aiAvailable }: TargetProps) {
  const parsed = useMemo(() => parseTiktokSearchRows(settings.source, value), [settings.source, value])
  if (settings.source === 'links') {
    return (
      <div className="stepper-form-group">
        <label>Link TikTok</label>
        <textarea
          className="stepper-textarea"
          value={value}
          onChange={event => onChange(event.target.value)}
          placeholder={'https://www.tiktok.com/@shopabc\nhttps://www.tiktok.com/@shopabc/video/7350192837465012345\n@shopxyz'}
          rows={7}
          data-tiktok-search-targets
        />
        <div className="schedule-hint" data-tiktok-search-summary>
          Mỗi dòng một link{parsed.rows.length > 0 ? ` · ${parsed.accounts} tài khoản · ${parsed.videos} video` : ''}
        </div>
        <RejectedRows rejected={parsed.rejected} />
      </div>
    )
  }
  return (
    <>
      <TiktokKeywordAi settings={settings} keywordsText={value} onKeywords={onChange} onSettings={onSettings} aiAvailable={aiAvailable} />
      <div className="stepper-form-group">
        <label>Từ khoá</label>
        <textarea
          className="stepper-textarea"
          value={value}
          onChange={event => onChange(event.target.value)}
          placeholder={'quán cà phê đà lạt\ntiệm bánh đà lạt'}
          rows={6}
          data-tiktok-search-targets
        />
        <div className="schedule-hint" data-tiktok-search-summary>Mỗi dòng một từ khoá · {parsed.rows.length} từ khoá</div>
      </div>
      <div className="stepper-form-group">
        <label>Tìm thêm theo gợi ý của TikTok</label>
        <div className="stepper-input-unit-wrap" style={{ maxWidth: 220 }}>
          <input
            type="number"
            className="stepper-input stepper-input-with-unit"
            min={0}
            max={TIKTOK_SEARCH_MAX_SUGGESTIONS}
            value={settings.suggestCount}
            data-tiktok-search-suggest
            onChange={event => onSettings({ ...settings, suggestCount: clampInt(event.target.value, 0, TIKTOK_SEARCH_MAX_SUGGESTIONS, 3) })}
          />
          <span className="stepper-input-unit">từ / từ khoá</span>
        </div>
        <div className="schedule-hint" style={{ marginTop: 4 }}>
          Là các từ TikTok gợi ý khi gõ từ khoá vào ô tìm kiếm, ví dụ “quán cà phê đà lạt view đẹp”. Đặt 0 để không tìm thêm.
        </div>
      </div>
    </>
  )
}

function RejectedRows({ rejected }: { rejected: ReturnType<typeof parseTiktokSearchRows>['rejected'] }) {
  if (rejected.length === 0) return null
  return (
    <div className="schedule-hint" data-tiktok-search-rejected style={{ color: 'var(--accent-error)', marginTop: 4 }}>
      {rejected.slice(0, 5).map(item => (
        <div key={item.line}>
          Dòng {item.line} "{item.text.length > 60 ? `${item.text.slice(0, 60)}…` : item.text}": {TIKTOK_MESSAGE_TARGET_REJECTION_TEXT[item.reason]}
        </div>
      ))}
      {rejected.length > 5 && <div>… và {rejected.length - 5} dòng khác</div>}
    </div>
  )
}

type AkaState =
  | { kind: 'open' }
  | { kind: 'loading'; requestId: string }
  | { kind: 'question'; question: string; options: [string, string] }
  | { kind: 'results'; groups: Record<TiktokKeywordGroupKey, string[]>; off: Record<string, boolean> }
  | { kind: 'error'; message: string; retry: () => void }
  | { kind: 'allExisting' }
  | { kind: 'added'; count: number }

interface AkaProps {
  settings: TiktokSearchSettings
  keywordsText: string
  onKeywords: (next: string) => void
  onSettings: (next: TiktokSearchSettings) => void
  aiAvailable: boolean
}

const chipStyle = (on: boolean, existing: boolean): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 999, fontSize: 13, cursor: existing ? 'default' : 'pointer',
  border: `1px solid ${on && !existing ? 'var(--accent-primary)' : 'var(--border-default)'}`,
  background: on && !existing ? 'var(--bg-accent-subtle)' : 'transparent',
  color: existing ? 'var(--text-tertiary)' : on ? 'var(--text-primary)' : 'var(--text-secondary)',
  textDecoration: !on && !existing ? 'line-through' : undefined
})

/** Khung "aka gợi ý từ khoá" (câu chữ anh duyệt 17/12/2026). Câu mô tả lưu ở settings.description, dùng cả cho AI lọc kết quả. */
function TiktokKeywordAi({ settings, keywordsText, onKeywords, onSettings, aiAvailable }: AkaProps) {
  const [state, setState] = useState<AkaState>({ kind: 'open' })
  const [addedTotal, setAddedTotal] = useState(0)
  const flight = useRef<string | null>(null)
  useEffect(() => () => {
    if (flight.current) void window.electronAPI.cancelTiktokSearchKeywordsAi(flight.current).catch(() => undefined)
  }, [])

  const existingKeys = useMemo(
    () => new Set(parseTiktokSearchRows('keywords', keywordsText).rows.map(row => row.name.toLowerCase())),
    [keywordsText]
  )
  const description = settings.description
  const short = description.trim().length > 0 && tiktokKeywordsDescriptionIsShort(description)

  const generate = async (options: { answer?: string; skipQuestion?: boolean; more?: boolean } = {}) => {
    const text = description.trim()
    if (!text) return
    const requestId = crypto.randomUUID()
    flight.current = requestId
    setState({ kind: 'loading', requestId })
    const retry = () => { void generate(options) }
    try {
      const result = await window.electronAPI.generateTiktokSearchKeywordsAi({
        requestId, description: text,
        existing: parseTiktokSearchRows('keywords', keywordsText).rows.map(row => row.name).slice(0, 200),
        answer: options.answer ?? '', skipQuestion: options.skipQuestion === true, more: options.more === true
      })
      if (flight.current !== requestId) return
      flight.current = null
      if (!result.ok) {
        if (result.code === 'cancelled') { setState({ kind: 'open' }); return }
        setState(result.code === 'unclear' || result.code === 'unsupported'
          ? { kind: 'error', message: TIKTOK_KEYWORDS_AI_MESSAGES.short, retry }
          : { kind: 'error', message: TIKTOK_KEYWORDS_AI_MESSAGES.unavailable, retry })
        return
      }
      if (result.patch.kind === 'question') {
        setState({ kind: 'question', question: result.patch.question, options: result.patch.options })
        return
      }
      const all = TIKTOK_KEYWORD_GROUPS.flatMap(group => result.patch.kind === 'groups' ? result.patch.groups[group.key] : [])
      if (all.length > 0 && all.every(keyword => existingKeys.has(keyword.toLowerCase()))) {
        setState({ kind: 'allExisting' })
        return
      }
      setState({ kind: 'results', groups: result.patch.groups, off: {} })
    } catch {
      if (flight.current !== requestId) return
      flight.current = null
      setState({ kind: 'error', message: TIKTOK_KEYWORDS_AI_MESSAGES.unavailable, retry })
    }
  }

  const cancel = () => {
    if (state.kind === 'loading') void window.electronAPI.cancelTiktokSearchKeywordsAi(state.requestId).catch(() => undefined)
    flight.current = null
    setState({ kind: 'open' })
  }

  const chosen = state.kind === 'results'
    ? TIKTOK_KEYWORD_GROUPS.flatMap(group => state.groups[group.key]).filter(keyword => !state.off[keyword] && !existingKeys.has(keyword.toLowerCase()))
    : []

  const addChosen = () => {
    const merged = mergeTiktokSearchKeywords(keywordsText, chosen)
    onKeywords(merged.text)
    const total = addedTotal + merged.added
    setAddedTotal(total)
    setState({ kind: 'added', count: total })
  }

  return (
    <div className="stepper-form-group" data-tiktok-search-aka
      style={{ border: '1px solid var(--border-default)', borderRadius: 10, padding: 12, background: 'var(--bg-secondary)' }}>
      <label style={{ fontWeight: 600 }}>aka gợi ý từ khoá</label>
      {state.kind === 'added' ? (
        <div data-tiktok-search-aka-added>
          <div>Đã thêm {state.count} từ khoá aka gợi ý</div>
          <div className="schedule-hint" style={{ marginTop: 2 }}>Mô tả: {description}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {aiAvailable && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { void generate({ more: true }) }}>Gợi ý thêm</button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setState({ kind: 'open' })}>Sửa mô tả</button>
          </div>
        </div>
      ) : (
        <>
          <div className="schedule-hint" style={{ marginBottom: 6 }}>
            Mô tả khách hàng bạn muốn tìm trên TikTok, aka chuyển thành từ khoá để tìm và dùng mô tả này để lọc kết quả.
          </div>
          <textarea
            className="stepper-textarea"
            rows={3}
            maxLength={TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS}
            value={description}
            disabled={state.kind === 'loading'}
            placeholder="Chủ quán cà phê, tiệm bánh nhỏ ở Đà Lạt, đang đăng video giới thiệu quán để kéo khách du lịch"
            onChange={event => onSettings({ ...settings, description: event.target.value })}
            data-tiktok-search-description
          />
          {short && state.kind === 'open' && (
            <div className="schedule-hint" style={{ marginTop: 4 }}>{TIKTOK_KEYWORDS_AI_MESSAGES.short}</div>
          )}
          {aiAvailable && state.kind === 'open' && (
            <div style={{ marginTop: 8 }}>
              <button type="button" className="btn btn-primary btn-sm" disabled={!description.trim()} onClick={() => { void generate() }}
                data-tiktok-search-aka-generate>
                Gợi ý từ khoá
              </button>
            </div>
          )}
          {state.kind === 'loading' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }} data-tiktok-search-aka-loading>
              <span>aka đang gợi ý từ khoá…</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={cancel}>Huỷ</button>
            </div>
          )}
          {state.kind === 'question' && (
            <div style={{ marginTop: 8 }} data-tiktok-search-aka-question>
              <div>{state.question}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                {state.options.map(option => (
                  <button key={option} type="button" className="btn btn-secondary btn-sm" onClick={() => { void generate({ answer: option }) }}>
                    {option}
                  </button>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { void generate({ skipQuestion: true }) }}>
                  Bỏ qua, gợi ý luôn
                </button>
              </div>
            </div>
          )}
          {state.kind === 'error' && (
            <div style={{ marginTop: 8 }} data-tiktok-search-aka-error>
              <div className="schedule-hint" style={{ color: 'var(--accent-error)' }}>{state.message}</div>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 6 }}
                onClick={state.message === TIKTOK_KEYWORDS_AI_MESSAGES.short ? () => setState({ kind: 'open' }) : state.retry}>
                {state.message === TIKTOK_KEYWORDS_AI_MESSAGES.short ? 'Sửa mô tả' : 'Thử lại'}
              </button>
            </div>
          )}
          {state.kind === 'allExisting' && (
            <div style={{ marginTop: 8 }} data-tiktok-search-aka-all-existing>
              <div className="schedule-hint">{TIKTOK_KEYWORDS_AI_MESSAGES.allExisting}</div>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => { void generate({ more: true }) }}>
                Gợi ý từ khoá khác
              </button>
            </div>
          )}
          {state.kind === 'results' && (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }} data-tiktok-search-aka-results>
              {TIKTOK_KEYWORD_GROUPS.map(group => state.groups[group.key].length > 0 && (
                <div key={group.key}>
                  <div style={{ fontSize: 13 }}>
                    <strong>{group.title}</strong> <span className="schedule-hint" style={{ margin: 0 }}>· {group.hint}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    {state.groups[group.key].map(keyword => {
                      const existing = existingKeys.has(keyword.toLowerCase())
                      const on = !state.off[keyword]
                      return (
                        <button key={keyword} type="button" aria-pressed={on && !existing} disabled={existing} style={chipStyle(on, existing)}
                          onClick={() => setState({ ...state, off: { ...state.off, [keyword]: on } })}>
                          {keyword}{existing ? ' · đã có' : ''}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-primary btn-sm" disabled={chosen.length === 0} onClick={addChosen} data-tiktok-search-aka-add>
                  Thêm {chosen.length} từ khoá vào danh sách
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setState({ kind: 'open' })}>Huỷ</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

interface ConditionProps {
  settings: TiktokSearchSettings
  onChange: (next: TiktokSearchSettings) => void
}

/** Mục "Điều kiện tìm kiếm" (chỉ nguồn từ khoá; ô theo loại kết quả đã chọn ở "Tìm gì"). */
export function TiktokSearchConditions({ settings, onChange }: ConditionProps) {
  const set = (patch: Partial<TiktokSearchSettings>) => onChange({ ...settings, ...patch })
  return (
    <>
      {settings.findAccounts && (
        <div className="stepper-form-group" data-tiktok-search-cond="accounts">
          <label className="stepper-label" style={{ fontWeight: 600 }}>Tài khoản</label>
          <div className="stepper-form-row">
            <div className="stepper-form-group half">
              <label>Số tài khoản lấy trên mỗi từ khoá</label>
              <div className="stepper-input-unit-wrap">
                <input type="number" className="stepper-input stepper-input-with-unit" min={1} max={TIKTOK_SEARCH_MAX_PER_KEYWORD}
                  value={settings.accountsPerKeyword}
                  onChange={event => set({ accountsPerKeyword: clampInt(event.target.value, 1, TIKTOK_SEARCH_MAX_PER_KEYWORD, 10) })} />
                <span className="stepper-input-unit">tài khoản</span>
              </div>
            </div>
            <div className="stepper-form-group half">
              <label>Người theo dõi tối thiểu</label>
              <div className="stepper-input-unit-wrap">
                <input type="number" className="stepper-input stepper-input-with-unit" min={0} value={settings.minFollowers}
                  onChange={event => set({ minFollowers: clampInt(event.target.value, 0, BIG, 0) })} />
                <span className="stepper-input-unit">người</span>
              </div>
            </div>
          </div>
        </div>
      )}
      {settings.findVideos && (
        <div className="stepper-form-group" data-tiktok-search-cond="videos">
          <label className="stepper-label" style={{ fontWeight: 600 }}>Video</label>
          <div className="stepper-form-row">
            <div className="stepper-form-group half">
              <label>Chỉ video đăng trong … ngày (0 = không giới hạn)</label>
              <div className="stepper-input-unit-wrap">
                <input type="number" className="stepper-input stepper-input-with-unit" min={0} max={TIKTOK_MAX_VIDEO_AGE_DAYS}
                  value={settings.maxVideoAgeDays}
                  onChange={event => set({ maxVideoAgeDays: clampInt(event.target.value, 0, TIKTOK_MAX_VIDEO_AGE_DAYS, 0) })} />
                <span className="stepper-input-unit">ngày</span>
              </div>
            </div>
            <div className="stepper-form-group half">
              <label>Số video lấy trên mỗi từ khoá</label>
              <div className="stepper-input-unit-wrap">
                <input type="number" className="stepper-input stepper-input-with-unit" min={1} max={TIKTOK_SEARCH_MAX_PER_KEYWORD}
                  value={settings.videosPerKeyword}
                  onChange={event => set({ videosPerKeyword: clampInt(event.target.value, 1, TIKTOK_SEARCH_MAX_PER_KEYWORD, 10) })} />
                <span className="stepper-input-unit">video</span>
              </div>
            </div>
          </div>
          <div className="stepper-form-row">
            <div className="stepper-form-group half">
              <label>Lượt xem tối thiểu</label>
              <div className="stepper-input-unit-wrap">
                <input type="number" className="stepper-input stepper-input-with-unit" min={0} value={settings.minViews}
                  onChange={event => set({ minViews: clampInt(event.target.value, 0, BIG, 0) })} />
                <span className="stepper-input-unit">lượt</span>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="stepper-form-group" data-tiktok-search-cond="content">
        <label className="stepper-label" style={{ fontWeight: 600 }}>Điều kiện nội dung</label>
        <label className="schedule-checkbox-label">
          {/* Chưa có mô tả thì AI không lọc: khoá ô (giữ lựa chọn đã lưu, có mô tả lại thì hiện như cũ). */}
          <input type="checkbox" checked={settings.aiFilter && settings.description.trim().length > 0} disabled={!settings.description.trim()}
            onChange={event => set({ aiFilter: event.target.checked })} data-tiktok-search-ai-filter />
          <span>Bỏ kết quả không đúng mô tả (dùng AI)</span>
        </label>
        <div className="schedule-hint" style={{ marginLeft: 24 }}>
          aka đọc caption video và phần giới thiệu tài khoản, so với mô tả ở mục “aka gợi ý từ khoá”. Chưa có mô tả thì không lọc.
        </div>
        {settings.findVideos && (
          <div className="stepper-form-group" style={{ marginTop: 8 }}>
            <label>Caption phải chứa 1 trong các từ khoá (cách nhau dấu phẩy)</label>
            <input type="text" className="stepper-input" value={settings.captionKeywords}
              onChange={event => set({ captionKeywords: event.target.value })} data-tiktok-search-caption />
            <div className="schedule-hint">Để trống nếu không lọc.</div>
          </div>
        )}
      </div>
      <div className="schedule-hint">
        Không làm trùng: trong chiến dịch này, mỗi video chỉ comment một lần, mỗi người chỉ nhắn một lần.
      </div>
    </>
  )
}

/**
 * Mô tả khách hàng khi không có ô nhập danh sách (sửa chiến dịch đã lưu, chạy bằng Nhóm data): chỉ sửa mô tả dùng cho AI lọc kết quả.
 * Câu chữ anh duyệt 17/12/2026.
 */
export function TiktokSearchDescriptionField({ settings, onChange }: { settings: TiktokSearchSettings; onChange: (next: TiktokSearchSettings) => void }) {
  return (
    <div className="stepper-form-group" data-tiktok-search-description-only>
      <label>Mô tả khách hàng</label>
      <textarea
        className="stepper-textarea"
        rows={3}
        maxLength={TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS}
        value={settings.description}
        placeholder="Chủ quán cà phê, tiệm bánh nhỏ ở Đà Lạt, đang đăng video giới thiệu quán để kéo khách du lịch"
        onChange={event => onChange({ ...settings, description: event.target.value })}
        data-tiktok-search-description
      />
      <div className="schedule-hint" style={{ marginTop: 4 }}>aka dùng mô tả này để lọc kết quả.</div>
    </div>
  )
}
