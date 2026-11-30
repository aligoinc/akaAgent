import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeywordBotList as KeywordBotListData } from '../../../shared/keywordBot'
import { callKeywordBot, keywordBotErrorMessage, useNowMs, type Remote } from '../components/KeywordBot/keywordBotApi'
import { KeywordBotCreate } from '../components/KeywordBot/KeywordBotCreate'
import { KeywordBotDetail, type KeywordBotTab } from '../components/KeywordBot/KeywordBotDetail'
import { KeywordBotList } from '../components/KeywordBot/KeywordBotList'
import { KwToastHost, kwConfirmLeave } from '../components/KeywordBot/keywordBotUi'
import { useKeywordBotStore } from '../stores/keywordBotStore'
import '../styles/keywordBot.css'

type View =
  | { kind: 'list' }
  | { kind: 'create'; copyBotId: number | null; accountKey: string | null }
  | { kind: 'bot'; botId: number; tab: KeywordBotTab }

/**
 * Bot từ khoá (docs/KEYWORD_BOT_FACEBOOK_PLAN.md): danh sách → tạo → trang một bot, theo trang Chat Web. Dữ liệu qua `keyword-bot:call`, trạng thái
 * tài khoản do bộ chạy trong app báo. Đọc danh sách khi mở trang lần đầu và sau mỗi thay đổi, không tự làm mới theo giờ.
 */
export default function KeywordBotPage({ isActive }: { isActive: boolean }) {
  const [opened, setOpened] = useState(false)
  const [view, setView] = useState<View>({ kind: 'list' })
  const [list, setList] = useState<Remote<KeywordBotListData>>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const states = useKeywordBotStore(state => state.states)
  const nowMs = useNowMs(isActive)
  const dirtyRef = useRef(false)

  useEffect(() => { if (isActive) setOpened(true) }, [isActive])
  useEffect(() => {
    if (!opened) return
    let closed = false
    callKeywordBot<KeywordBotListData>('list')
      .then(data => { if (!closed) setList({ status: 'ready', data }) })
      .catch(error => { if (!closed) setList({ status: 'error', message: keywordBotErrorMessage(error, 'Không tải được danh sách bot.') }) })
    return () => { closed = true }
  }, [opened, version])

  const reload = useCallback(() => setVersion(value => value + 1), [])
  const backToList = useCallback(async () => {
    if (dirtyRef.current && !(await kwConfirmLeave('bot đang sửa'))) return
    dirtyRef.current = false
    setView({ kind: 'list' })
    setVersion(value => value + 1)
  }, [])
  const onDirtyChange = useCallback((dirty: boolean) => { dirtyRef.current = dirty }, [])

  if (!opened) return null
  return <div className="kw-root">
    <div className="kw-page">
      {view.kind === 'list' && <KeywordBotList list={list} states={states} nowMs={nowMs}
        onReload={() => { if (list.status === 'error') setList({ status: 'loading' }); reload() }}
        onOpen={(botId, tab = 'rules') => setView({ kind: 'bot', botId, tab })}
        onCreate={options => setView({ kind: 'create', copyBotId: options?.copyBotId ?? null, accountKey: options?.accountKey ?? null })} />}
      {view.kind === 'create' && <KeywordBotCreate bots={list.status === 'ready' ? list.data.bots : []} initialCopyBotId={view.copyBotId} initialAccountKey={view.accountKey}
        onBack={() => void backToList()} onCreated={botId => { reload(); setView({ kind: 'bot', botId, tab: 'rules' }) }} />}
      {view.kind === 'bot' && <KeywordBotDetail key={view.botId} botId={view.botId} initialTab={view.tab} states={states} nowMs={nowMs}
        onBack={() => void backToList()} onDirtyChange={onDirtyChange} />}
    </div>
    {isActive && <KwToastHost />}
  </div>
}
