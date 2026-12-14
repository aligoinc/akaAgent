import { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import {
  keywordBotStateText, keywordBotTargetKey, keywordRulePayload, keywordTemplateRules, type KeywordBotAccountOption, type KeywordBotAccountsResult,
  type KeywordBotSummary, type KeywordBotView
} from '../../../../shared/keywordBot'
import { callKeywordBot, foldKeywordSearch, keywordBotErrorMessage, useMounted, type Remote } from './keywordBotApi'
import { KwAvatar, KwChip, KwError, KwHeader, KwLoading, KwNotice, KwOptionCard, KwPlatform, kwConfirm, kwToast } from './keywordBotUi'

type Filter = 'all' | 'free' | 'other'
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'Tất cả' }, { key: 'free', label: 'Chưa có bot' }, { key: 'other', label: 'Đang dùng bot khác' }
]

/** Hệ quả khi chọn tài khoản đang dùng bot khác (hộp xác nhận và cột tóm tắt). */
export function keywordAccountEffects(chosen: readonly KeywordBotAccountOption[], currentBotId: number | null): string[] {
  return chosen.filter(account => account.botId && account.botId !== currentBotId).map(account => `${account.name} chuyển từ bot “${account.botName ?? ''}”`)
}

export const accountLoginNote = (loginStatus: string | null, channel?: string): string | null =>
  loginStatus === 'đã đăng nhập' ? null : keywordBotStateText(loginStatus === 'checkpoint' ? 'checkpoint' : 'not_logged_in', null, channel)

/** Tạo bot: tên, tài khoản áp dụng, cách bắt đầu. Bot mới mặc định tắt để thêm quy tắc trước. */
export function KeywordBotCreate({ bots, initialCopyBotId, initialAccountKey, onBack, onCreated }: {
  bots: KeywordBotSummary[]
  initialCopyBotId: number | null
  initialAccountKey: string | null
  onBack: () => void
  onCreated: (botId: number) => void
}) {
  const copyable = useMemo(() => bots.filter(bot => !bot.needsUpdate), [bots])
  const [options, setOptions] = useState<Remote<KeywordBotAccountOption[]>>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initialAccountKey ? [initialAccountKey] : []))
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [start, setStart] = useState<'empty' | 'copy' | 'template'>(initialCopyBotId ? 'copy' : 'empty')
  const [copyBotId, setCopyBotId] = useState<number | null>(initialCopyBotId ?? copyable[0]?.id ?? null)
  const [startNow, setStartNow] = useState(false)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const mounted = useMounted()

  useEffect(() => {
    let closed = false
    setOptions({ status: 'loading' })
    callKeywordBot<{ accounts: KeywordBotAccountOption[] }>('account_options')
      .then(data => { if (!closed) setOptions({ status: 'ready', data: data.accounts }) })
      .catch(error => { if (!closed) setOptions({ status: 'error', message: keywordBotErrorMessage(error, 'Không tải được danh sách tài khoản.') }) })
    return () => { closed = true }
  }, [version])

  const all = useMemo(() => (options.status === 'ready' ? options.data : []), [options])
  const counts = { all: all.length, free: all.filter(option => !option.botId).length, other: all.filter(option => option.botId).length }
  const visible = useMemo(() => {
    const term = foldKeywordSearch(query.trim())
    return all
      .filter(option => filter === 'all' || (filter === 'free') === !option.botId)
      .filter(option => !term || foldKeywordSearch(option.name).includes(term))
      .sort((left, right) => Number(Boolean(left.botId)) - Number(Boolean(right.botId)))
  }, [all, filter, query])
  const chosen = all.filter(option => picked.has(keywordBotTargetKey(option)))
  const effects = keywordAccountEffects(chosen, null)
  const trimmed = name.trim()
  const error = !trimmed ? 'Đặt tên cho bot.' : chosen.length === 0 ? 'Chọn ít nhất một tài khoản.' : start === 'copy' && !copyBotId ? 'Chọn bot để sao chép.' : null

  const toggle = (key: string): void => setPicked(current => {
    const next = new Set(current)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  const submit = async (): Promise<void> => {
    setTried(true)
    if (error || saving) return
    if (effects.length) {
      const confirmed = await kwConfirm({
        title: `Tạo bot cho ${chosen.length} tài khoản?`,
        body: `Các thay đổi sau sẽ được áp dụng khi tạo bot:\n${effects.map(effect => `• ${effect}`).join('\n')}`,
        confirmText: 'Tạo bot', cancelText: 'Quay lại'
      })
      if (!confirmed || !mounted.current) return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const result = await callKeywordBot<{ bot: KeywordBotView; accounts: KeywordBotAccountsResult }>('create', {
        name: trimmed,
        isEnabled: startNow,
        accounts: chosen.map(({ accountId, channel, endpointKey }) => ({ accountId, channel, endpointKey, isEnabled: true })),
        ...(start === 'copy' ? { startFrom: { kind: 'copy', botId: copyBotId } } : start === 'template' ? { rules: keywordTemplateRules().map(keywordRulePayload) } : {})
      })
      kwToast(`Đã tạo bot “${result.bot.name}” cho ${result.bot.accounts.length} tài khoản.`)
      if (mounted.current) onCreated(result.bot.id)
    } catch (failure) {
      if (!mounted.current) return
      setSaveError(keywordBotErrorMessage(failure, 'Không tạo được bot.'))
      setSaving(false)
    }
  }

  return <>
    <KwHeader title="Tạo bot từ khoá" onBack={onBack} backLabel="Danh sách bot" />
    {options.status === 'loading' ? <KwLoading /> : options.status === 'error' ? <KwError message={options.message} onRetry={() => setVersion(value => value + 1)} /> : <div className="kw-split">
      <div className="kw-main">
        <section className="kw-card" aria-labelledby="kw-step-1">
          <div className="kw-row"><span className="kw-step" aria-hidden="true">1</span><h2 id="kw-step-1">Đặt tên bot</h2></div>
          <input className="kw-input" value={name} maxLength={200} onChange={event => setName(event.target.value)} aria-label="Tên bot" aria-invalid={tried && !trimmed}
            placeholder="Ví dụ: Bán hàng ngoài giờ, Chăm sóc sau bán" />
        </section>

        <section className="kw-card" aria-labelledby="kw-step-2">
          <div className="kw-row">
            <span className="kw-step" aria-hidden="true">2</span>
            <h2 id="kw-step-2" className="kw-grow">Chọn tài khoản áp dụng</h2>
            <span className="kw-small">Chọn một hoặc nhiều tài khoản; đổi được bất cứ lúc nào</span>
          </div>
          <div className={`kw-picked ${chosen.length ? 'has' : ''}`}>
            <span className="kw-picked-label">{chosen.length ? `Đã chọn ${chosen.length}:` : 'Chưa chọn tài khoản nào'}</span>
            {chosen.map(option => <span key={keywordBotTargetKey(option)} className="kw-keyword">
              {option.name}<KwPlatform channel={option.channel} />
              <button type="button" aria-label={`Bỏ chọn ${option.name}`} onClick={() => toggle(keywordBotTargetKey(option))}><X aria-hidden="true" /></button>
            </span>)}
            {chosen.length > 0 && <button type="button" className="btn btn-ghost btn-sm kw-right" onClick={() => setPicked(new Set())}>Bỏ chọn tất cả</button>}
          </div>
          <div className="kw-row">
            <label className="kw-search kw-grow">
              <Search aria-hidden="true" />
              <input className="kw-input" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm tài khoản" aria-label="Tìm tài khoản" />
            </label>
            <div className="kw-filters" role="group" aria-label="Lọc tài khoản">
              {FILTERS.map(item => <button key={item.key} type="button" className="kw-filter" aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}>{item.label} · {counts[item.key]}</button>)}
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(current => {
              const next = new Set(current)
              all.forEach(option => { if (!option.botId) next.add(keywordBotTargetKey(option)) })
              return next
            })}>Chọn mọi tài khoản chưa có bot</button>
          </div>
          <KeywordAccountGrid options={visible} picked={picked} currentBotId={null} onToggle={toggle} />
          {visible.length === 0 && <p className="kw-small">Không có tài khoản nào khớp.</p>}
          <p className="kw-small">Mỗi tài khoản dùng một bot từ khoá. Tài khoản đang dùng bot khác sẽ chuyển sang bot này khi tạo.</p>
        </section>

        <section className="kw-card" aria-labelledby="kw-step-3">
          <div className="kw-row"><span className="kw-step" aria-hidden="true">3</span><h2 id="kw-step-3">Bắt đầu từ</h2></div>
          <div className="kw-pick-grid" role="radiogroup" aria-label="Bắt đầu từ">
            <KwOptionCard selected={start === 'empty'} onSelect={() => setStart('empty')} title="Bot trống" description="Tự thêm quy tắc từ đầu." />
            <KwOptionCard selected={start === 'copy'} onSelect={() => setStart('copy')} disabled={copyable.length === 0}
              title="Sao chép từ bot khác" description="Lấy nguyên quy tắc và ảnh của một bot có sẵn, rồi sửa." />
            <KwOptionCard selected={start === 'template'} onSelect={() => setStart('template')}
              title="Mẫu gợi ý" description="Khung sẵn: Hỏi giá, Xin dùng thử, Thông tin chuyển khoản (đang tắt, tự điền nội dung trả lời)." />
          </div>
          {start === 'copy' && <label className="kw-field kw-field-narrow">
            <span className="kw-label">Sao chép quy tắc của</span>
            <select className="kw-input" value={copyBotId ?? ''} onChange={event => setCopyBotId(Number(event.target.value) || null)}>
              {copyable.map(bot => <option key={bot.id} value={bot.id}>{bot.name} ({bot.ruleCount} quy tắc)</option>)}
            </select>
          </label>}
        </section>
      </div>

      <aside className="kw-side kw-sticky" aria-label="Tóm tắt">
        <section className="kw-card">
          <h2>Tóm tắt</h2>
          <div><div className="kw-small">Tên bot</div><strong className={trimmed ? '' : 'kw-muted'}>{trimmed || 'Chưa đặt tên'}</strong></div>
          <div><div className="kw-small">Áp dụng cho</div><strong className="kw-big">{chosen.length} tài khoản</strong></div>
          {effects.length > 0 && <ul className="kw-effects">{effects.map(effect => <li key={effect}>{effect}</li>)}</ul>}
          <label className="kw-check">
            <input type="checkbox" checked={startNow} onChange={event => setStartNow(event.target.checked)} />
            <span className="kw-col kw-gap2">Bật bot ngay khi tạo<span className="kw-small">Nên để tắt: thêm quy tắc và thử với tin mẫu trước, rồi bật.</span></span>
          </label>
          {tried && error && <span role="alert" className="kw-field-error">{error}</span>}
          {saveError && <KwNotice tone="red">{saveError}</KwNotice>}
          <button type="button" className="btn btn-primary kw-submit" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Đang tạo…' : chosen.length ? `Tạo bot cho ${chosen.length} tài khoản` : 'Tạo bot'}
          </button>
        </section>
      </aside>
    </div>}
  </>
}

/** Thẻ chọn tài khoản, dùng chung trang tạo bot và hộp "Thêm tài khoản". */
export function KeywordAccountGrid({ options, picked, currentBotId, onToggle }: {
  options: readonly KeywordBotAccountOption[]
  picked: ReadonlySet<string>
  currentBotId: number | null
  onToggle: (key: string) => void
}) {
  return <div className="kw-pick-grid">
    {options.map(option => {
      const key = keywordBotTargetKey(option)
      const isPicked = picked.has(key)
      const own = currentBotId !== null && option.botId === currentBotId
      const other = Boolean(option.botId) && !own
      const login = accountLoginNote(option.loginStatus, option.channel)
      return <label key={key} className={`kw-pick ${isPicked ? 'selected' : ''}`}>
        <input type="checkbox" checked={isPicked} onChange={() => onToggle(key)} />
        <KwAvatar name={option.name} size={34} />
        <span className="kw-pick-body">
          <strong>{option.name}<KwPlatform channel={option.channel} /></strong>
          <KwChip tone={other ? 'amber' : 'green'}>{own ? 'Vừa bỏ khỏi bot này' : other ? `Đang dùng “${option.botName ?? ''}”` : 'Chưa có bot'}</KwChip>
          {other && <span className={`kw-small ${isPicked ? 'kw-warn' : ''}`}>{currentBotId === null && isPicked ? 'Sẽ chuyển sang bot này' : 'Chọn thì chuyển sang bot này'}</span>}
          {login && <span className="kw-small">{login}</span>}
        </span>
      </label>
    })}
  </div>
}
