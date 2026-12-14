import { useMemo, useState } from 'react'
import { Copy, Plus, Search, Trash2 } from 'lucide-react'
import {
  KEYWORD_BOT_STATE_TONE, keywordBotStateText, keywordBotTargetKey, resolveKeywordBotAccountState,
  type KeywordBotList as KeywordBotListData, type KeywordBotStates, type KeywordBotSummary
} from '../../../../shared/keywordBot'
import { callKeywordBot, foldKeywordSearch, keywordBotErrorMessage, useMounted, type Remote } from './keywordBotApi'
import { KwAccountChip, KwAvatar, KwChip, KwError, KwHeader, KwLoading, KwPlatform, KwToggle, kwConfirm, kwToast, kwToastError, useKwShowPlatform } from './keywordBotUi'
import type { KeywordBotTab } from './KeywordBotDetail'

export const KEYWORD_BOT_NEEDS_UPDATE = 'Cập nhật app để dùng bot này.'

/** Danh sách bot (theo trang Chat Web): mỗi tài khoản dùng một bot; ô tìm nhận cả tên tài khoản. Không tự làm mới theo giờ. */
export function KeywordBotList({ list, states, nowMs, onReload, onOpen, onCreate }: {
  list: Remote<KeywordBotListData>
  states: KeywordBotStates | null
  nowMs: number
  onReload: () => void
  onOpen: (botId: number, tab?: KeywordBotTab) => void
  onCreate: (options?: { copyBotId?: number; accountKey?: string }) => void
}) {
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const mounted = useMounted()

  const bots = useMemo(() => {
    if (list.status !== 'ready') return []
    const term = foldKeywordSearch(query.trim())
    return list.data.bots.map(bot => ({
      bot,
      nameHit: !term || foldKeywordSearch(bot.name).includes(term),
      accountHits: term ? bot.accounts.filter(account => foldKeywordSearch(account.name).includes(term)) : []
    })).filter(item => item.nameHit || item.accountHits.length > 0)
  }, [list, query])

  const toggle = async (bot: KeywordBotSummary): Promise<void> => {
    setBusyId(bot.id)
    try {
      await callKeywordBot('set_enabled', { botId: bot.id, isEnabled: !bot.isEnabled })
      kwToast(bot.isEnabled ? `Đã dừng bot “${bot.name}” trên mọi tài khoản.` : `Đã bật bot “${bot.name}”.`)
      if (mounted.current) onReload()
    } catch (error) {
      kwToastError(`Không đổi được trạng thái bot. ${keywordBotErrorMessage(error, '')}`.trim())
    } finally {
      if (mounted.current) setBusyId(null)
    }
  }

  const remove = async (bot: KeywordBotSummary): Promise<void> => {
    const confirmed = await kwConfirm({
      title: `Xoá bot “${bot.name}”?`,
      body: 'Bot ngừng trả lời trên mọi tài khoản của nó; các tài khoản thành “chưa có bot”. Nhật ký chạy vẫn được giữ.',
      confirmText: 'Xoá bot', cancelText: 'Giữ lại', danger: true
    })
    if (!confirmed || !mounted.current) return
    setBusyId(bot.id)
    try {
      await callKeywordBot('delete', { botId: bot.id })
      kwToast(`Đã xoá bot “${bot.name}”.`)
      if (mounted.current) onReload()
    } catch (error) {
      kwToastError(`Không xoá được bot. ${keywordBotErrorMessage(error, '')}`.trim())
    } finally {
      if (mounted.current) setBusyId(null)
    }
  }

  const ready = list.status === 'ready' ? list.data : null
  // Tổ chức bật TikTok: bot dùng được cho cả tài khoản TikTok (V782).
  const platforms = useKwShowPlatform() ? 'Facebook, TikTok' : 'Facebook'
  return <>
    <KwHeader
      title="Bot từ khoá"
      description={<>Bot trả lời khách bằng chữ và ảnh soạn sẵn khi câu hỏi khớp từ khoá. Mỗi bot dùng cho một hoặc nhiều tài khoản {platforms}; mỗi tài khoản dùng một bot. Bot chỉ trả lời khi app đang mở.</>}
    >
      {ready && <button type="button" className="btn btn-primary" disabled={ready.bots.length >= ready.limits.maxBots} onClick={() => onCreate()}><Plus size={15} aria-hidden="true" />Tạo bot</button>}
    </KwHeader>
    {list.status === 'loading' ? <KwLoading /> : list.status === 'error' ? <KwError message={list.message} onRetry={onReload} /> : <div className="kw-split">
      <section className="kw-main" aria-label="Danh sách bot">
        <div className="kw-row">
          <label className="kw-search kw-grow">
            <Search aria-hidden="true" />
            <input className="kw-input" type="search" value={query} onChange={event => setQuery(event.target.value)}
              placeholder="Tìm bot, hoặc gõ tên tài khoản để biết nó dùng bot nào" aria-label="Tìm bot hoặc tài khoản" />
          </label>
          <span className="kw-muted">{bots.length} bot</span>
        </div>
        {bots.map(({ bot, accountHits }) => {
          const problems = bot.accounts.map(account => ({ channel: account.channel, item: resolveKeywordBotAccountState(account, bot, states, nowMs) }))
            .filter(entry => entry.item !== null && KEYWORD_BOT_STATE_TONE[entry.item.state] === 'red')
          return <article key={bot.id} className="kw-card kw-bot">
            <div className="kw-bot-head">
              <KwToggle checked={bot.isEnabled} label={`Bật bot ${bot.name}`} disabled={busyId === bot.id || (bot.needsUpdate && !bot.isEnabled)} onChange={() => void toggle(bot)} />
              <div className="kw-col">
                <div className="kw-row">
                  <button type="button" className="kw-bot-name" onClick={() => onOpen(bot.id)}>{bot.name}</button>
                  <KwChip tone={bot.isEnabled ? 'green' : 'muted'}>{bot.isEnabled ? 'Đang chạy' : 'Đã tắt'}</KwChip>
                  {problems.slice(0, 1).map(entry => <KwChip key={entry.item!.state} tone="red">{keywordBotStateText(entry.item!.state, null, entry.channel)}</KwChip>)}
                </div>
                <span className="kw-muted">{bot.ruleCount} quy tắc ({bot.enabledRuleCount} đang bật)</span>
                {bot.needsUpdate && <span className="kw-small kw-warn">{KEYWORD_BOT_NEEDS_UPDATE}</span>}
                {accountHits.length > 0 && <span className="kw-small kw-accent">Có tài khoản khớp: {accountHits.map(account => account.name).join(', ')}</span>}
              </div>
            </div>
            <div className="kw-bot-accounts">
              <span className="kw-small">Áp dụng cho {bot.accounts.length} tài khoản</span>
              <div className="kw-row kw-tight">
                {bot.accounts.slice(0, 3).map(account => <KwAccountChip key={keywordBotTargetKey(account)} name={account.name} muted={!account.isEnabled} channel={account.channel} />)}
                {bot.accounts.length > 3 && <button type="button" className="kw-link kw-small" onClick={() => onOpen(bot.id, 'accounts')}>+{bot.accounts.length - 3} tài khoản</button>}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpen(bot.id, 'accounts')}><Plus size={13} aria-hidden="true" />Chọn tài khoản</button>
              </div>
            </div>
            <div className="kw-row kw-tight">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpen(bot.id)}>Mở</button>
              <button type="button" className="btn-icon" aria-label={`Nhân bản bot ${bot.name}`} title="Nhân bản" disabled={bot.needsUpdate || (ready?.bots.length ?? 0) >= (ready?.limits.maxBots ?? 0)} onClick={() => onCreate({ copyBotId: bot.id })}><Copy size={15} aria-hidden="true" /></button>
              <button type="button" className="btn-icon" aria-label={`Xoá bot ${bot.name}`} title="Xoá" disabled={busyId === bot.id} onClick={() => void remove(bot)}><Trash2 size={15} aria-hidden="true" /></button>
            </div>
          </article>
        })}
        {bots.length === 0 && <div className="kw-card kw-empty">
          {query.trim() ? `Không có bot hay tài khoản nào khớp “${query.trim()}”.` : 'Chưa có bot từ khoá nào. Bấm “Tạo bot” để bắt đầu.'}
        </div>}
      </section>
      <aside className="kw-side" aria-label="Tài khoản chưa có bot">
        <section className="kw-card">
          <h2>Chưa có bot từ khoá</h2>
          {list.data.unassignedAccounts.length === 0 && <p className="kw-small">Mọi tài khoản {platforms} của bạn đều đã có bot.</p>}
          {list.data.unassignedAccounts.map(account => <div key={keywordBotTargetKey(account)} className="kw-row kw-nowrap">
            <KwAvatar name={account.name} size={32} />
            <span className="kw-grow kw-col kw-gap2">
              <strong>{account.name}<KwPlatform channel={account.channel} /></strong>
              {account.loginStatus !== 'đã đăng nhập' && <span className="kw-small">{keywordBotStateText(account.loginStatus === 'checkpoint' ? 'checkpoint' : 'not_logged_in', null, account.channel)}</span>}
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCreate({ accountKey: keywordBotTargetKey(account) })}>Tạo bot</button>
          </div>)}
        </section>
      </aside>
    </div>}
  </>
}
