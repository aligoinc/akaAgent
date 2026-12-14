import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Search, Trash2 } from 'lucide-react'
import {
  KEYWORD_BOT_STATE_TONE, KEYWORD_BOT_WAIT_DEFAULT, KEYWORD_BOT_WAIT_MAX, KEYWORD_BOT_WAIT_MIN, formatReplyDelay, keywordBotStateText, keywordBotTargetKey,
  resolveKeywordBotAccountState,
  type KeywordBotAccount, type KeywordBotAccountOption, type KeywordBotAccountsResult, type KeywordBotExclusion, type KeywordBotStates, type KeywordBotView
} from '../../../../shared/keywordBot'
import { callKeywordBot, foldKeywordSearch, isKeywordBotConflict, keywordBotErrorMessage, useMounted, type Remote } from './keywordBotApi'
import { KwAvatar, KwChip, KwDialog, KwError, KwLoading, KwNotice, KwPlatform, KwSaveBar, KwToggle, kwConfirm, kwToast, kwToastError } from './keywordBotUi'
import { KeywordAccountGrid, keywordAccountEffects } from './KeywordBotCreate'

/** Một dòng đang sửa: tài khoản đã có (`saved`) hoặc vừa chọn thêm (`option`, chưa lưu). */
interface Row {
  key: string
  accountId: number
  channel: string
  endpointKey: string
  name: string
  isEnabled: boolean
  wait: string
  saved: KeywordBotAccount | null
  option: KeywordBotAccountOption | null
}

const rowOf = (account: KeywordBotAccount): Row => ({
  key: keywordBotTargetKey(account), accountId: account.accountId, channel: account.channel, endpointKey: account.endpointKey, name: account.name,
  isEnabled: account.isEnabled, wait: String(account.waitSeconds), saved: account, option: null
})

const waitError = (value: string): string | null => {
  const number = Number(value)
  return /^\d+$/.test(value.trim()) && number >= KEYWORD_BOT_WAIT_MIN && number <= KEYWORD_BOT_WAIT_MAX
    ? null : `${KEYWORD_BOT_WAIT_MIN}–${KEYWORD_BOT_WAIT_MAX.toLocaleString('vi-VN')} giây`
}

/** Tab "Tài khoản áp dụng": mỗi tài khoản có công tắc riêng và thời gian "khách ngừng nhắn"; thêm tài khoản đang dùng bot khác là chuyển sang bot này. */
export function KeywordBotAccountsTab({ bot, states, nowMs, onSaved, onReload, onDirty }: {
  bot: KeywordBotView
  states: KeywordBotStates | null
  nowMs: number
  onSaved: (bot: KeywordBotView) => void
  onReload: () => void
  onDirty: (dirty: boolean) => void
}) {
  const [rows, setRows] = useState<Row[]>(() => bot.accounts.map(rowOf))
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pickerOpen, setPickerOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [resuming, setResuming] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const mounted = useMounted()

  // Danh sách vừa tải lại (lưu xong, hoặc bấm Tải lại): dựng lại bản sửa. Chỉ đổi trạng thái tạm dừng thì giữ bản đang sửa.
  const savedText = JSON.stringify(bot.accounts.map(account => [keywordBotTargetKey(account), account.name, account.isEnabled, account.waitSeconds]))
  const loadedRef = useRef(savedText)
  useEffect(() => {
    if (loadedRef.current === savedText) return
    loadedRef.current = savedText
    setRows(bot.accounts.map(rowOf))
    setSelected(new Set())
    setConflict(false)
    setSaveError(null)
  }, [savedText, bot.accounts])

  const removed = bot.accounts.filter(account => !rows.some(row => row.key === keywordBotTargetKey(account)))
  const added = rows.filter(row => row.option)
  const changed = rows.filter(row => row.saved && (row.isEnabled !== row.saved.isEnabled || row.wait.trim() !== String(row.saved.waitSeconds)))
  const dirty = removed.length > 0 || added.length > 0 || changed.length > 0
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])

  const badWait = rows.find(row => waitError(row.wait))
  const blocked = badWait
    ? `Thời gian khách ngừng nhắn của ${badWait.name} phải từ ${KEYWORD_BOT_WAIT_MIN} tới ${KEYWORD_BOT_WAIT_MAX.toLocaleString('vi-VN')} giây.`
    : rows.length === 0 ? 'Bot cần ít nhất một tài khoản. Muốn bỏ hết, hãy xoá bot ở danh sách bot.' : null

  const edit = (key: string, change: Partial<Row>): void => setRows(current => current.map(row => (row.key === key ? { ...row, ...change } : row)))
  const bulk = (change: Partial<Row> | 'remove'): void => {
    setRows(current => change === 'remove' ? current.filter(row => !selected.has(row.key)) : current.map(row => (selected.has(row.key) ? { ...row, ...change } : row)))
    setSelected(new Set())
  }

  const save = async (): Promise<void> => {
    if (saving) return
    const effects = keywordAccountEffects(added.map(row => row.option!), bot.id)
    if (removed.length) effects.push(`Bỏ ${removed.map(account => account.name).join(', ')} khỏi bot`)
    if (effects.length) {
      const confirmed = await kwConfirm({ title: 'Lưu tài khoản áp dụng?', body: effects.map(effect => `• ${effect}`).join('\n'), confirmText: 'Lưu' })
      if (!confirmed || !mounted.current) return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const result = await callKeywordBot<{ bot: KeywordBotView; accounts: KeywordBotAccountsResult }>('save_accounts', {
        botId: bot.id,
        expected: bot.accounts.map(account => keywordBotTargetKey(account)),
        accounts: rows.map(row => ({ accountId: row.accountId, channel: row.channel, endpointKey: row.endpointKey, isEnabled: row.isEnabled, waitSeconds: Number(row.wait.trim()) }))
      })
      const parts = [
        result.accounts.added ? `thêm ${result.accounts.added}` : '',
        result.accounts.removed ? `bỏ ${result.accounts.removed}` : '',
        result.accounts.movedFrom.length ? `chuyển ${result.accounts.movedFrom.length} từ bot khác` : ''
      ].filter(Boolean)
      kwToast(parts.length ? `Đã lưu: ${parts.join(', ')} tài khoản.` : 'Đã lưu tài khoản áp dụng.')
      if (mounted.current) onSaved(result.bot)
    } catch (error) {
      if (!mounted.current) return
      if (isKeywordBotConflict(error)) setConflict(true)
      else setSaveError(keywordBotErrorMessage(error, 'Không lưu được.'))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const resume = async (row: Row): Promise<void> => {
    setResuming(row.key)
    try {
      await callKeywordBot('resume', { accountId: row.accountId, channel: row.channel, endpointKey: row.endpointKey })
      if (mounted.current) onReload()
    } catch (error) {
      kwToastError(keywordBotErrorMessage(error, 'Không chạy lại được.'))
    } finally {
      if (mounted.current) setResuming(null)
    }
  }

  const savedRules = { isEnabled: bot.isEnabled, enabledRuleCount: bot.needsUpdate ? bot.ruleCount : bot.rules.filter(rule => rule.isEnabled).length }
  const allSelected = rows.length > 0 && rows.every(row => selected.has(row.key))

  return <div className="kw-tabpage">
    {conflict && <KwNotice tone="red">Danh sách tài khoản của bot vừa thay đổi ở nơi khác. <button type="button" className="btn btn-secondary btn-sm" onClick={() => { loadedRef.current = ''; onReload() }}>Tải lại</button></KwNotice>}
    <section className="kw-card kw-flush" aria-label="Tài khoản áp dụng">
      <div className="kw-row kw-pad">
        <div className="kw-grow kw-col kw-gap2">
          <strong>{rows.length} tài khoản dùng bot này</strong>
          <span className="kw-small">Bot trả lời sau khi khách ngừng nhắn đủ thời gian đặt ở mỗi tài khoản.</span>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setPickerOpen(true)}><Plus size={15} aria-hidden="true" />Thêm tài khoản</button>
      </div>
      {selected.size > 0 && <div className="kw-bulk" role="toolbar" aria-label="Thao tác với tài khoản đã chọn">
        <strong>Đã chọn {selected.size}</strong>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => bulk({ isEnabled: true })}>Bật bot</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => bulk({ isEnabled: false })}>Tạm dừng</button>
        <button type="button" className="btn btn-sm kw-danger-outline" onClick={() => bulk('remove')}>Bỏ khỏi bot</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Bỏ chọn</button>
      </div>}
      <div className="kw-table-wrap">
        <table className="kw-table">
          <thead><tr>
            <th className="kw-th-check"><input type="checkbox" aria-label="Chọn mọi tài khoản" checked={allSelected} disabled={rows.length === 0}
              onChange={event => setSelected(event.target.checked ? new Set(rows.map(row => row.key)) : new Set())} /></th>
            <th>Tài khoản</th><th>Bot trên tài khoản</th><th>Khách ngừng nhắn (giây)</th><th>Bot trả lời sau</th><th aria-label="Bỏ khỏi bot" />
          </tr></thead>
          <tbody>
            {rows.map(row => {
              const error = waitError(row.wait)
              // Trạng thái lấy theo bản vừa tải (tạm dừng đổi mà không dựng lại dòng đang sửa).
              const live = bot.accounts.find(account => keywordBotTargetKey(account) === row.key)
              const item = live ? resolveKeywordBotAccountState(live, savedRules, states, nowMs) : null
              return <tr key={row.key} className={selected.has(row.key) ? 'selected' : ''}>
                <td><input type="checkbox" aria-label={`Chọn ${row.name}`} checked={selected.has(row.key)} onChange={event => setSelected(current => {
                  const next = new Set(current)
                  if (event.target.checked) next.add(row.key)
                  else next.delete(row.key)
                  return next
                })} /></td>
                <td>
                  <span className="kw-row kw-nowrap">
                    <KwAvatar name={row.name} size={30} />
                    <span className="kw-col kw-gap2">
                      <strong>{row.name}<KwPlatform channel={row.channel} /></strong>
                      {row.option && <span className="kw-small kw-warn">Mới thêm, chưa lưu{row.option.botId && row.option.botId !== bot.id ? ` · chuyển từ “${row.option.botName ?? ''}”` : ''}</span>}
                      {item && <span className="kw-row kw-tight">
                        <KwChip tone={KEYWORD_BOT_STATE_TONE[item.state]}>{keywordBotStateText(item.state, item.until, row.channel)}</KwChip>
                        {item.state === 'restricted' && <button type="button" className="btn btn-secondary btn-sm" disabled={resuming === row.key} onClick={() => void resume(row)}>Chạy lại ngay</button>}
                      </span>}
                    </span>
                  </span>
                </td>
                <td>
                  <span className="kw-row kw-nowrap kw-tight">
                    <KwToggle checked={row.isEnabled} label={`Bật bot cho ${row.name}`} onChange={value => edit(row.key, { isEnabled: value })} />
                    <span className="kw-small">{row.isEnabled ? 'Đang bật' : 'Tạm dừng'}</span>
                  </span>
                </td>
                <td>
                  <span className="kw-col kw-gap2">
                    <input className="kw-input kw-idle" inputMode="numeric" aria-label={`Thời gian khách ngừng nhắn của ${row.name}`} aria-invalid={Boolean(error)}
                      value={row.wait} onChange={event => edit(row.key, { wait: event.target.value })} />
                    {error && <span className="kw-small kw-bad">{error}</span>}
                  </span>
                </td>
                <td className="kw-num">{error ? '—' : `~${formatReplyDelay(Number(row.wait))}`}{!bot.isEnabled && <span className="kw-small"> (bot đang tắt)</span>}</td>
                <td><button type="button" className="btn-icon kw-bad" aria-label={`Bỏ ${row.name} khỏi bot`} title="Bỏ khỏi bot" onClick={() => {
                  setRows(current => current.filter(other => other.key !== row.key))
                  setSelected(current => {
                    const next = new Set(current)
                    next.delete(row.key)
                    return next
                  })
                }}><Trash2 size={15} aria-hidden="true" /></button></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="kw-small kw-pad">Chưa có tài khoản nào. Bấm “Thêm tài khoản”.</p>}
    </section>
    {removed.length > 0 && <KwNotice tone="amber">Khi lưu sẽ bỏ {removed.map(account => account.name).join(', ')} khỏi bot.</KwNotice>}

    <KeywordBotExclusions accounts={bot.accounts} />

    <KwSaveBar dirty={dirty} saving={saving} blockedReason={blocked} error={saveError}
      dirtyNote="Áp dụng ngay sau khi lưu. Câu hỏi đang chờ của tài khoản bị bỏ sẽ không được trả lời."
      onDiscard={() => { setRows(bot.accounts.map(rowOf)); setSelected(new Set()); setSaveError(null) }}
      onSave={() => void save()} />

    {pickerOpen && <AccountPicker botId={bot.id} exclude={new Set(rows.map(row => row.key))} onClose={() => setPickerOpen(false)} onPick={options => {
      setRows(current => [...current, ...options.map((option): Row => {
        const saved = bot.accounts.find(account => keywordBotTargetKey(account) === keywordBotTargetKey(option))
        return saved ? rowOf(saved) : {
          key: keywordBotTargetKey(option), accountId: option.accountId, channel: option.channel, endpointKey: option.endpointKey, name: option.name,
          isEnabled: true, wait: String(KEYWORD_BOT_WAIT_DEFAULT), saved: null, option
        }
      })])
      setPickerOpen(false)
    }} />}
  </div>
}

/** Hộp chọn thêm tài khoản; tài khoản đã có trong bảng không hiện. */
function AccountPicker({ botId, exclude, onClose, onPick }: {
  botId: number
  exclude: ReadonlySet<string>
  onClose: () => void
  onPick: (options: KeywordBotAccountOption[]) => void
}) {
  const [options, setOptions] = useState<Remote<KeywordBotAccountOption[]>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')

  useEffect(() => {
    let closed = false
    setOptions({ status: 'loading' })
    callKeywordBot<{ accounts: KeywordBotAccountOption[] }>('account_options')
      .then(data => { if (!closed) setOptions({ status: 'ready', data: data.accounts }) })
      .catch(error => { if (!closed) setOptions({ status: 'error', message: keywordBotErrorMessage(error, 'Không tải được danh sách tài khoản.') }) })
    return () => { closed = true }
  }, [attempt])

  const list = useMemo(() => {
    if (options.status !== 'ready') return []
    const needle = foldKeywordSearch(query.trim())
    const order = (option: KeywordBotAccountOption): number => (option.botId && option.botId !== botId ? 1 : 0)
    return options.data
      .filter(option => !exclude.has(keywordBotTargetKey(option)))
      .filter(option => !needle || foldKeywordSearch(option.name).includes(needle))
      .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'vi'))
  }, [options, query, exclude, botId])
  const chosen = options.status === 'ready' ? options.data.filter(option => picked.has(keywordBotTargetKey(option))) : []
  const effects = keywordAccountEffects(chosen, botId)

  return <KwDialog size="lg" title="Thêm tài khoản vào bot" description="Mỗi tài khoản dùng một bot từ khoá." onClose={onClose} footer={<>
    <span className="kw-small kw-grow">{chosen.length ? `Đã chọn ${chosen.length} tài khoản` : 'Chưa chọn tài khoản nào'}</span>
    <button type="button" className="btn btn-secondary" onClick={onClose}>Huỷ</button>
    <button type="button" className="btn btn-primary" disabled={chosen.length === 0} onClick={() => onPick(chosen)}>Thêm {chosen.length || ''} tài khoản</button>
  </>}>
    {options.status === 'loading' ? <KwLoading /> : options.status === 'error' ? <KwError message={options.message} onRetry={() => setAttempt(value => value + 1)} /> : <>
      <label className="kw-search"><Search aria-hidden="true" />
        <input className="kw-input" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm tài khoản" aria-label="Tìm tài khoản" /></label>
      <KeywordAccountGrid options={list} picked={picked} currentBotId={botId} onToggle={key => setPicked(current => {
        const next = new Set(current)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })} />
      {list.length === 0 && <p className="kw-small">Không còn tài khoản nào để thêm.</p>}
      {effects.length > 0 && <ul className="kw-effects">{effects.map(effect => <li key={effect}>{effect}</li>)}</ul>}
    </>}
  </KwDialog>
}

/** Khách không trả lời của một tài khoản: thêm từ Nhật ký chạy, gỡ ở đây. */
function KeywordBotExclusions({ accounts }: { accounts: KeywordBotAccount[] }) {
  const [accountKey, setAccountKey] = useState('')
  const [items, setItems] = useState<Remote<KeywordBotExclusion[]>>({ status: 'loading' })
  const [busy, setBusy] = useState<string | null>(null)
  const mounted = useMounted()
  const account = accounts.find(item => keywordBotTargetKey(item) === accountKey) ?? accounts[0] ?? null
  const key = account ? keywordBotTargetKey(account) : ''
  const keyRef = useRef(key)
  keyRef.current = key

  const call = useCallback(async (action: 'exclusions' | 'exclusion_remove', extra: Record<string, unknown> = {}) => {
    const [accountId, channel, ...endpoint] = key.split(':')
    return callKeywordBot<{ items: KeywordBotExclusion[] }>(action, { accountId: Number(accountId), channel, endpointKey: endpoint.join(':'), ...extra })
  }, [key])

  const load = useCallback(() => {
    if (!key) return
    setItems({ status: 'loading' })
    call('exclusions')
      .then(data => { if (mounted.current && keyRef.current === key) setItems({ status: 'ready', data: data.items }) })
      .catch(error => { if (mounted.current && keyRef.current === key) setItems({ status: 'error', message: keywordBotErrorMessage(error, 'Không tải được danh sách khách.') }) })
  }, [call, key, mounted])
  useEffect(() => { load() }, [load])

  if (!account) return null
  const remove = async (item: KeywordBotExclusion): Promise<void> => {
    setBusy(item.value)
    try {
      const data = await call('exclusion_remove', { value: item.value })
      kwToast(`Bot sẽ trả lời lại ${item.name ?? 'khách này'}.`)
      if (mounted.current && keyRef.current === key) setItems({ status: 'ready', data: data.items })
    } catch (error) {
      kwToastError(keywordBotErrorMessage(error, 'Không lưu được.'))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }
  return <section className="kw-card" aria-label="Khách không trả lời">
    <div className="kw-row">
      <div className="kw-grow kw-col kw-gap2">
        <h2>Khách không trả lời{items.status === 'ready' ? ` (${items.data.length})` : ''}</h2>
        <span className="kw-small">Bot bỏ qua những khách này trên tài khoản đã chọn. Thêm khách từ Nhật ký chạy.</span>
      </div>
      <select className="kw-input kw-auto" aria-label="Tài khoản" value={key} onChange={event => setAccountKey(event.target.value)}>
        {accounts.map(item => <option key={keywordBotTargetKey(item)} value={keywordBotTargetKey(item)}>{item.name}</option>)}
      </select>
    </div>
    {items.status === 'loading' ? <KwLoading /> : items.status === 'error' ? <KwError message={items.message} onRetry={load} /> : items.data.length > 0 && <ul className="kw-list">
      {items.data.map(item => <li key={item.value} className="kw-row">
        <KwAvatar name={item.name ?? 'Khách'} size={26} /><span className="kw-grow">{item.name ?? 'Khách'}</span>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy === item.value} onClick={() => void remove(item)}>Trả lời lại</button>
      </li>)}
    </ul>}
  </section>
}
