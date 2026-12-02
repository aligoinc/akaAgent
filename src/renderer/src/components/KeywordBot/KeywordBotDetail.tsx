import { useCallback, useEffect, useState } from 'react'
import { Square } from 'lucide-react'
import { KEYWORD_BOT_STATE_TONE, keywordBotTargetKey, resolveKeywordBotAccountState, type KeywordBotStates, type KeywordBotView } from '../../../../shared/keywordBot'
import { callKeywordBot, keywordBotErrorMessage, useMounted, type Remote } from './keywordBotApi'
import { KwAvatar, KwChip, KwError, KwHeader, KwLoading, KwNotice, kwConfirm, kwConfirmLeave, kwToast, kwToastError, type KwTone } from './keywordBotUi'
import { KeywordBotAccountsTab } from './KeywordBotAccountsTab'
import { KeywordBotLogTab } from './KeywordBotLogTab'
import { KeywordBotRulesTab } from './KeywordBotRulesTab'
import { KEYWORD_BOT_NEEDS_UPDATE } from './KeywordBotList'

export type KeywordBotTab = 'rules' | 'accounts' | 'log'

/** Trang một bot: tên, tài khoản áp dụng, "Dừng bot ngay", ba tab Quy tắc · Tài khoản áp dụng · Nhật ký chạy. */
export function KeywordBotDetail({ botId, initialTab, states, nowMs, onBack, onDirtyChange }: {
  botId: number
  initialTab: KeywordBotTab
  states: KeywordBotStates | null
  nowMs: number
  onBack: () => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const [tab, setTab] = useState<KeywordBotTab>(initialTab)
  const [bot, setBot] = useState<Remote<KeywordBotView>>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [stopping, setStopping] = useState(false)
  const mounted = useMounted()

  useEffect(() => {
    let closed = false
    callKeywordBot<KeywordBotView>('get', { botId })
      .then(data => { if (!closed) setBot({ status: 'ready', data }) })
      .catch(error => { if (!closed) setBot({ status: 'error', message: keywordBotErrorMessage(error, 'Không tải được bot.') }) })
    return () => { closed = true }
  }, [botId, version])

  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange(false), [onDirtyChange])

  const reload = useCallback(() => setVersion(value => value + 1), [])
  const saved = useCallback((view: KeywordBotView) => setBot({ status: 'ready', data: view }), [])

  const openTab = async (next: KeywordBotTab): Promise<void> => {
    if (next === tab) return
    if (dirty && !(await kwConfirmLeave('tab đang sửa'))) return
    if (!mounted.current) return
    setDirty(false)
    setTab(next)
  }

  const stop = async (): Promise<void> => {
    if (bot.status !== 'ready') return
    const confirmed = await kwConfirm({
      title: `Dừng bot “${bot.data.name}” ngay?`,
      body: 'Bot ngừng trả lời trên mọi tài khoản; tin bot còn chờ gửi bị huỷ (chắc chắn chưa gửi). Bật lại ở tab Quy tắc.',
      confirmText: 'Dừng bot', danger: true
    })
    if (!confirmed || !mounted.current) return
    setStopping(true)
    try {
      await callKeywordBot('set_enabled', { botId, isEnabled: false })
      kwToast('Đã dừng bot.')
      if (mounted.current) {
        setDirty(false)
        reload()
      }
    } catch (error) {
      kwToastError(`Không dừng được bot. ${keywordBotErrorMessage(error, '')}`.trim())
    } finally {
      if (mounted.current) setStopping(false)
    }
  }

  const view = bot.status === 'ready' ? bot.data : null
  const enabledRuleCount = view ? view.rules.filter(rule => rule.isEnabled).length : 0
  const problems = view ? view.accounts.filter(account => {
    const item = resolveKeywordBotAccountState(account, { isEnabled: view.isEnabled, enabledRuleCount: view.needsUpdate ? view.ruleCount : enabledRuleCount }, states, nowMs)
    return item !== null && KEYWORD_BOT_STATE_TONE[item.state] === 'red'
  }).length : 0
  const total = view?.accounts.length ?? 0
  const tabs: Array<{ id: KeywordBotTab; label: string; badge?: { text: string; tone: KwTone } }> = [
    { id: 'rules', label: 'Quy tắc', ...(view && !view.needsUpdate ? { badge: { text: `${enabledRuleCount}/${view.rules.length}`, tone: 'muted' as const } } : {}) },
    { id: 'accounts', label: 'Tài khoản áp dụng', ...(view ? { badge: { text: problems ? `${total} · ${problems} cần xử lý` : String(total), tone: problems ? 'red' as const : 'blue' as const } } : {}) },
    { id: 'log', label: 'Nhật ký chạy' }
  ]

  return <>
    <KwHeader
      title={view?.name ?? 'Bot từ khoá'}
      description={view ? <span className="kw-row kw-tight"><KwChip tone={view.isEnabled ? 'green' : 'muted'}>{view.isEnabled ? 'Đang chạy' : 'Đã tắt'}</KwChip>
        Bot từ khoá · {total} tài khoản · {view.ruleCount} quy tắc</span> : undefined}
      onBack={onBack}
      backLabel="Danh sách bot"
    >
      {view && <button type="button" className="btn btn-secondary" onClick={() => void openTab('accounts')} aria-label={`Xem ${total} tài khoản áp dụng`}>
        <span className="kw-stack" aria-hidden="true">{view.accounts.slice(0, 3).map(account => <KwAvatar key={keywordBotTargetKey(account)} name={account.name} size={22} />)}</span>
        Áp dụng cho {total} tài khoản
      </button>}
      {view && <button type="button" className="btn kw-danger-outline" disabled={stopping || !view.isEnabled} onClick={() => void stop()}><Square size={13} aria-hidden="true" />Dừng bot ngay</button>}
    </KwHeader>
    {bot.status === 'loading' ? <KwLoading /> : bot.status === 'error' ? <KwError message={bot.message} onRetry={reload} /> : <>
      <nav className="kw-tabs" aria-label="Trang của bot">
        {tabs.map(item => <button key={item.id} type="button" className="kw-tab" aria-current={tab === item.id ? 'page' : undefined} onClick={() => void openTab(item.id)}>
          {item.label}{item.badge && <KwChip tone={item.badge.tone}>{item.badge.text}</KwChip>}
        </button>)}
      </nav>
      {tab === 'rules' && (bot.data.needsUpdate
        ? <KwNotice tone="amber">{KEYWORD_BOT_NEEDS_UPDATE}</KwNotice>
        : <KeywordBotRulesTab key={`${bot.data.id}:${bot.data.revision}:${version}`} bot={bot.data} states={states} nowMs={nowMs}
          onSaved={saved} onReload={reload} onDirty={setDirty} onOpenAccounts={() => void openTab('accounts')} />)}
      {tab === 'accounts' && <KeywordBotAccountsTab bot={bot.data} states={states} nowMs={nowMs} onSaved={saved} onReload={reload} onDirty={setDirty} />}
      {tab === 'log' && <KeywordBotLogTab bot={bot.data} />}
    </>}
  </>
}
