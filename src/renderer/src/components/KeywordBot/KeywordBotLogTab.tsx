import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import {
  KEYWORD_LOG_OUTCOME_TEXT, KEYWORD_LOG_OUTCOME_TONE, KEYWORD_RUN_STATUS_TEXT, KEYWORD_STEP_STATUS_TEXT, isKeywordBotTiktok, keywordBotTargetKey, keywordLogErrorText, keywordLogOutcome, keywordReasonText,
  type KeywordBotLogDetail, type KeywordBotLogItem, type KeywordBotLogOutcome, type KeywordBotLogPage, type KeywordBotView
} from '../../../../shared/keywordBot'
import { callKeywordBot, keywordBotErrorMessage, useMounted } from './keywordBotApi'
import { KwChip, KwDialog, KwError, KwLoading, KwNotice, KwPlatform, kwToast, kwToastError } from './keywordBotUi'

type Preset = 'today' | '7d' | '30d' | 'custom'
const PRESETS: Array<{ id: Preset; label: string; days: number }> = [
  { id: 'today', label: 'Hôm nay', days: 1 }, { id: '7d', label: '7 ngày', days: 7 }, { id: '30d', label: '30 ngày', days: 30 }, { id: 'custom', label: 'Tuỳ chọn', days: 0 }
]
const OUTCOMES: KeywordBotLogOutcome[] = ['sent', 'no_match', 'skipped', 'error', 'pending']
const OUTCOME_HINT: Record<KeywordBotLogOutcome, string> = {
  sent: 'Bot đã trả lời khách',
  no_match: 'Không quy tắc nào khớp câu hỏi',
  skipped: 'Khớp nhưng bot không gửi (nhân viên đã trả lời, loại trừ…)',
  error: keywordLogErrorText(),
  pending: 'Đang xét hoặc đang gửi'
}
/** Bot chỉ có tài khoản TikTok thì câu lỗi ghi TikTok. */
const outcomeHint = (key: KeywordBotLogOutcome, channels: readonly string[]): string =>
  key === 'error' && channels.length > 0 && channels.every(channel => isKeywordBotTiktok(channel)) ? keywordLogErrorText(channels[0]) : OUTCOME_HINT[key]
const PAGE_SIZE = 50
const MAX_DAYS = 90
const DAY = 86_400_000

const two = (value: number): string => String(value).padStart(2, '0')
/** Ngày theo giờ Việt Nam "YYYY-MM-DD". */
export const vietnamDate = (ms: number): string => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10)
const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)
const showDay = (date: string): string => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
const clock = (iso: string, seconds = false): string => {
  const date = new Date(Date.parse(iso) + 7 * 3_600_000)
  return `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}${seconds ? `:${two(date.getUTCSeconds())}` : ''}`
}
const stamp = (iso: string | null): string => (iso ? `${clock(iso)} · ${showDay(vietnamDate(Date.parse(iso)))}` : '')

export function presetRange(preset: Exclude<Preset, 'custom'>, nowMs: number): { from: string; to: string } {
  const to = vietnamDate(nowMs)
  return { from: addDays(to, 1 - PRESETS.find(item => item.id === preset)!.days), to }
}

export function rangeError(from: string, to: string, nowMs: number): string | null {
  const valid = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  if (!valid(from) || !valid(to)) return 'Chọn ngày bắt đầu và ngày kết thúc.'
  if (from > to) return 'Ngày bắt đầu phải trước ngày kết thúc.'
  if (to > vietnamDate(nowMs)) return 'Ngày kết thúc không được ở tương lai.'
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY + 1 > MAX_DAYS) return 'Khoảng thời gian tối đa 90 ngày.'
  return null
}

const OutcomeChip = ({ outcome }: { outcome: KeywordBotLogOutcome }) => <KwChip tone={KEYWORD_LOG_OUTCOME_TONE[outcome]}>{KEYWORD_LOG_OUTCOME_TEXT[outcome]}</KwChip>

/** Tab "Nhật ký chạy": mỗi câu hỏi của khách một dòng (kể cả không khớp quy tắc nào), lọc theo kết quả, tài khoản, quy tắc. Giữ 90 ngày. */
export function KeywordBotLogTab({ bot }: { bot: KeywordBotView }) {
  const [nowMs] = useState(() => Date.now())
  const today = vietnamDate(nowMs)
  const [preset, setPreset] = useState<Preset>('7d')
  const [range, setRange] = useState(() => presetRange('7d', nowMs))
  const [custom, setCustom] = useState(range)
  const [outcome, setOutcome] = useState<KeywordBotLogOutcome | ''>('')
  const [accountKey, setAccountKey] = useState('')
  const [ruleId, setRuleId] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  type PageState = { status: 'error'; message: string } | { status: 'ready'; data: KeywordBotLogPage; items: KeywordBotLogItem[] }
  const [loaded, setLoaded] = useState<(PageState & { key: string }) | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  const [selected, setSelected] = useState<KeywordBotLogItem | null>(null)
  const mounted = useMounted()

  const query = (cursor: KeywordBotLogPage['nextCursor']): Record<string, unknown> => ({
    botId: bot.id, from: range.from, to: range.to, limit: PAGE_SIZE,
    ...(outcome ? { outcome } : {}), ...(accountKey ? { accountId: Number(accountKey.split(':')[0]) } : {}), ...(ruleId ? { ruleId: Number(ruleId) } : {}), ...(cursor ? { cursor } : {})
  })

  // Mỗi bộ lọc là một khoá; bản đã tải của khoá cũ coi như đang tải.
  const requestKey = JSON.stringify([bot.id, range.from, range.to, outcome, accountKey, ruleId, reloadKey])
  const page: { status: 'loading' } | PageState = loaded?.key === requestKey ? loaded : { status: 'loading' }

  useEffect(() => {
    let closed = false
    setMoreError(null)
    callKeywordBot<KeywordBotLogPage>('log', query(null))
      .then(data => { if (!closed) setLoaded({ status: 'ready', data, items: data.items, key: requestKey }) })
      .catch(error => { if (!closed) setLoaded({ status: 'error', message: keywordBotErrorMessage(error, 'Không tải được nhật ký.'), key: requestKey }) })
    return () => { closed = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey])

  const loadMore = async (): Promise<void> => {
    if (page.status !== 'ready' || !page.data.nextCursor || loadingMore) return
    setLoadingMore(true)
    setMoreError(null)
    try {
      const data = await callKeywordBot<KeywordBotLogPage>('log', query(page.data.nextCursor))
      if (!mounted.current) return
      setLoaded(current => (current?.key === requestKey && current.status === 'ready'
        ? { status: 'ready', data: { ...data, totals: current.data.totals }, items: [...current.items, ...data.items], key: requestKey } : current))
    } catch (error) {
      if (mounted.current) setMoreError(keywordBotErrorMessage(error, 'Không tải thêm được.'))
    } finally {
      if (mounted.current) setLoadingMore(false)
    }
  }

  const customError = preset === 'custom' ? rangeError(custom.from, custom.to, nowMs) : null
  const totals = page.status === 'ready' ? page.data.totals : null
  const all = totals ? OUTCOMES.reduce((sum, key) => sum + totals[key], 0) : 0

  return <div className="kw-tabpage">
    <section className="kw-card" aria-label="Khoảng thời gian và bộ lọc">
      <div className="kw-row">
        <div className="kw-filters" role="group" aria-label="Khoảng thời gian">
          {PRESETS.map(item => <button key={item.id} type="button" className="kw-filter" aria-pressed={preset === item.id} onClick={() => {
            setPreset(item.id)
            if (item.id === 'custom') setCustom(range)
            else setRange(presetRange(item.id, nowMs))
          }}>{item.label}</button>)}
        </div>
        {preset === 'custom'
          ? <span className="kw-row">
            <label className="kw-row kw-tight">Từ<input className="kw-input kw-auto" type="date" value={custom.from} max={today} aria-invalid={Boolean(customError)} onChange={event => setCustom(current => ({ ...current, from: event.target.value }))} /></label>
            <label className="kw-row kw-tight">đến<input className="kw-input kw-auto" type="date" value={custom.to} max={today} aria-invalid={Boolean(customError)} onChange={event => setCustom(current => ({ ...current, to: event.target.value }))} /></label>
            <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(customError)} onClick={() => setRange(custom)}>Xem</button>
            {customError && <span className="kw-small kw-bad">{customError}</span>}
          </span>
          : <span className="kw-small">{range.from === range.to ? showDay(range.from) : `${showDay(range.from)} – ${showDay(range.to)}`} · giờ Việt Nam</span>}
        <span className="kw-grow" />
        <select className="kw-input kw-auto" aria-label="Lọc theo tài khoản" value={accountKey} onChange={event => setAccountKey(event.target.value)}>
          <option value="">Mọi tài khoản</option>
          {bot.accounts.map(account => <option key={keywordBotTargetKey(account)} value={keywordBotTargetKey(account)}>{account.name}</option>)}
        </select>
        <select className="kw-input kw-auto" aria-label="Lọc theo quy tắc" value={ruleId} onChange={event => setRuleId(event.target.value)}>
          <option value="">Mọi quy tắc</option>
          {bot.rules.map(rule => <option key={rule.id} value={rule.id ?? ''}>{rule.name}</option>)}
        </select>
        <button type="button" className="btn-icon" aria-label="Tải lại nhật ký" title="Tải lại" onClick={() => setReloadKey(value => value + 1)}><RefreshCw size={15} aria-hidden="true" /></button>
      </div>
      <div className="kw-totals" role="group" aria-label="Lọc theo kết quả">
        <button type="button" className="kw-total" aria-pressed={outcome === ''} onClick={() => setOutcome('')}>
          <span className="kw-small">Tất cả câu hỏi</span><strong>{totals ? all.toLocaleString('vi-VN') : '…'}</strong>
        </button>
        {OUTCOMES.map(key => <button key={key} type="button" className="kw-total" aria-pressed={outcome === key} title={outcomeHint(key, bot.accounts.map(account => account.channel))} onClick={() => setOutcome(outcome === key ? '' : key)}>
          <span><OutcomeChip outcome={key} /></span><strong>{totals ? totals[key].toLocaleString('vi-VN') : '…'}</strong>
        </button>)}
      </div>
    </section>

    {page.status === 'loading' ? <KwLoading /> : page.status === 'error'
      ? <KwError message={page.message} onRetry={() => setReloadKey(value => value + 1)} />
      : <section className="kw-card kw-flush" aria-label="Các lần bot chạy">
        <div className="kw-table-wrap">
          <table className="kw-table">
            <thead><tr><th>Lúc</th><th>Tài khoản</th><th>Khách</th><th>Câu hỏi</th><th>Kết quả</th><th>Quy tắc · từ khoá</th></tr></thead>
            <tbody>
              {page.items.map(item => {
                const result = keywordLogOutcome(item.status)
                return <tr key={item.runId} className="kw-clickable" onClick={() => setSelected(item)}>
                  <td className="kw-num kw-nowrap">{stamp(item.createdAt)}</td>
                  <td className="kw-who"><span className="kw-clamp">{item.accountName}<KwPlatform channel={item.channel} /></span></td>
                  <td className="kw-who">{item.customerName ? <span className="kw-clamp">{item.customerName}</span> : <span className="kw-small">Khách</span>}</td>
                  <td className="kw-question"><button type="button" className="kw-link kw-clamp" onClick={event => { event.stopPropagation(); setSelected(item) }}>{item.questionText?.trim() || '(không có chữ)'}</button></td>
                  <td><span className="kw-col kw-gap2 kw-start"><OutcomeChip outcome={result} />
                    {item.reasonCode && result !== 'sent' && <span className="kw-small">{keywordReasonText(item.reasonCode, item.channel)}</span>}</span></td>
                  <td className="kw-why">{item.ruleName ? <strong>{item.ruleName}</strong> : <span className="kw-small">—</span>}
                    {item.matchedKeywords.length > 0 && <span className="kw-small"> · {item.matchedKeywords.join(', ')}</span>}</td>
                </tr>
              })}
            </tbody>
          </table>
        </div>
        {page.items.length === 0 && <p className="kw-small kw-pad">
          Chưa có lần chạy nào trong khoảng này{outcome || accountKey || ruleId ? ' với bộ lọc đang chọn' : ''}. Bot chỉ chạy khi đang bật và khách nhắn tới tài khoản áp dụng.
        </p>}
        {page.data.nextCursor && <div className="kw-row kw-pad kw-center">
          <button type="button" className="btn btn-secondary" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Đang tải…' : 'Tải thêm'}</button>
          {moreError && <span className="kw-small kw-bad">{moreError}</span>}
        </div>}
      </section>}
    <p className="kw-small">Nhật ký giữ 90 ngày. Mỗi dòng là một câu hỏi (các tin khách nhắn liền nhau), kể cả câu không khớp quy tắc nào.</p>

    {selected && <LogDetail item={selected} onClose={() => setSelected(null)} />}
  </div>
}

function LogDetail({ item, onClose }: { item: KeywordBotLogItem; onClose: () => void }) {
  const [detail, setDetail] = useState<KeywordBotLogDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [excluding, setExcluding] = useState(false)
  const mounted = useMounted()

  useEffect(() => {
    let closed = false
    callKeywordBot<KeywordBotLogDetail>('log_detail', { runId: item.runId })
      .then(data => { if (!closed) { setDetail(data); setError(null) } })
      .catch(loadError => { if (!closed) setError(keywordBotErrorMessage(loadError, 'Chưa tải được chi tiết. Thử lại.')) })
    return () => { closed = true }
  }, [item.runId, attempt])

  const shown = detail ?? item
  const outcome = keywordLogOutcome(shown.status)
  const statusText = KEYWORD_RUN_STATUS_TEXT[shown.status]
  const exclude = async (): Promise<void> => {
    setExcluding(true)
    try {
      const result = await callKeywordBot<{ run: KeywordBotLogDetail }>('exclusion_add', { runId: item.runId })
      kwToast(`Bot sẽ không trả lời ${shown.customerName ?? 'khách này'} nữa.`)
      if (mounted.current) setDetail(result.run)
    } catch (failure) {
      kwToastError(keywordBotErrorMessage(failure, 'Không lưu được.'))
    } finally {
      if (mounted.current) setExcluding(false)
    }
  }

  return <KwDialog title={shown.customerName ?? 'Khách'} description={`${stamp(shown.createdAt)} · ${shown.accountName}`} onClose={onClose} footer={<>
    {detail?.customerKey && !detail.excluded && <button type="button" className="btn kw-danger-outline" disabled={excluding} onClick={() => void exclude()}>Không trả lời khách này nữa</button>}
    <span className="kw-grow" />
    <button type="button" className="btn btn-secondary" onClick={onClose}>Đóng</button>
  </>}>
    <dl className="kw-dl">
      <dt>Kết quả</dt>
      <dd><OutcomeChip outcome={outcome} />
        {statusText && statusText !== KEYWORD_LOG_OUTCOME_TEXT[outcome] && <span className="kw-small"> {statusText}</span>}
        {shown.reasonCode && outcome !== 'sent' && <span> · {keywordReasonText(shown.reasonCode, shown.channel)}</span>}
        {shown.reasonCode && shown.status === 'partial' && <span> · {keywordReasonText(shown.reasonCode, shown.channel)}</span>}</dd>
      <dt>Quy tắc</dt>
      <dd>{shown.ruleName ? <strong>{shown.ruleName}</strong> : '—'}{shown.matchedKeywords.length > 0 && <span className="kw-small"> · khớp: {shown.matchedKeywords.join(', ')}</span>}</dd>
      {detail?.questionLastAt && <><dt>Khách nhắn cuối</dt><dd>{clock(detail.questionLastAt, true)}</dd></>}
      {detail && <><dt>Bot xét lúc</dt><dd>{clock(detail.createdAt, true)}</dd></>}
      {detail?.sentAt && <><dt>Gửi xong lúc</dt><dd>{clock(detail.sentAt, true)}</dd></>}
    </dl>

    {error && <KwNotice tone="red">{error} <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt(value => value + 1)}>Thử lại</button></KwNotice>}
    {!detail && !error && <KwLoading text="Đang tải chi tiết…" />}

    {detail && <>
      <section className="kw-col">
        <strong>Câu hỏi</strong>
        <div className="kw-bubble">{detail.questionText?.trim() ? detail.questionText : '(không có chữ)'}</div>
      </section>
      {detail.steps.length > 0 && <section className="kw-col">
        <strong>Bot gửi</strong>
        <ol className="kw-steps">
          {detail.steps.map((step, index) => <li key={index}>
            {step.kind === 'text' ? 'Tin chữ' : step.fileName ? `Ảnh ${step.fileName}` : 'Ảnh'} · <span className={step.status === 'failed' ? 'kw-bad' : step.status === 'sent' ? '' : 'kw-small'}>{KEYWORD_STEP_STATUS_TEXT[step.status] ?? ''}</span>
            {step.kind === 'text' && step.text && <div className="kw-bubble kw-bubble-own">{step.text}</div>}
          </li>)}
        </ol>
      </section>}
    </>}
  </KwDialog>
}
