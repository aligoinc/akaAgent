import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from './navigation'
import { AlertCircle, Loader2 } from 'lucide-react'
import {
  AI_ASSISTANT_PROACTIVE_CODE_HINTS, AI_ASSISTANT_PROACTIVE_CODE_LABELS, AI_ASSISTANT_PROACTIVE_EMPTY,
  AI_ASSISTANT_PROACTIVE_PREFS_NOTE, AI_ASSISTANT_PROACTIVE_TODO_LIMIT, aiAssistantChatConversationUrl, withAiAssistantProactivePref,
  type AiAssistantProactiveAction, type AiAssistantProactiveCode, type AiAssistantProactiveState, type AiAssistantProactiveTodo
} from './contract'
import { controlApi } from './assistantApi'
import { confirmAsync } from './shims'

/**
 * Trợ lý aka chủ động trên Web (akaAgent V697, docs/AKA_ASSISTANT_PROACTIVE.md): dải "Cần bạn xử lý" trên hộp hội thoại, nút
 * trên mục tin chủ động, "Hữu ích" / "Đừng báo loại này". Cùng hợp đồng và cùng nút với iOS.
 */

/** Trang Web của một nút (nút chỉ mở trang có sẵn; Tiếp tục chiến dịch là lệnh ghi, xử lý riêng). */
export function proactiveActionPath(action: AiAssistantProactiveAction): string | null {
  switch (action.kind) {
    case 'open_campaign':
    case 'add_data':
      return action.campaignId ? `/campaigns?campaign=${action.campaignId}` : null
    case 'open_campaigns':
      return action.campaignIds.length === 1 ? `/campaigns?campaign=${action.campaignIds[0]}` : '/campaigns'
    case 'relogin_account':
      return action.accountId ? `/accounts?accountId=${action.accountId}` : null
    case 'open_notification_settings':
      // Tin "email nhận thông báo đang lỗi" (A6): mở Cài đặt → Nhận thông báo, nơi sửa địa chỉ email.
      return '/settings?menu=emailNotifications'
    default:
      return null
  }
}

/** `ok`: thông báo nhỏ tự tắt; `error`: hộp báo khách cần đọc. */
type Notify = (message: string, tone: 'ok' | 'error') => void

export function useProactiveRunner(notify: Notify) {
  const navigate = useNavigate()
  return useCallback(async (action: AiAssistantProactiveAction, notificationId: number | null): Promise<boolean> => {
    const acted = () => { if (notificationId) void controlApi.aiAssistant.proactiveActed(notificationId, action.kind).catch(() => undefined) }
    if (action.kind === 'resume_campaign') {
      if (!action.campaignId) return false
      if (!await confirmAsync('Tiếp tục chạy chiến dịch? Chiến dịch sẽ chạy tiếp từ data chưa gửi. Nếu lý do dừng chưa được xử lý, chiến dịch có thể dừng lại.', { confirmText: 'Tiếp tục' })) return false
      try {
        const result = await controlApi.updateCampaignStatus([action.campaignId], 'chờ xử lý')
        if (result.skippedIds.includes(action.campaignId)) {
          notify('Chưa tiếp tục được chiến dịch này. Bạn mở chiến dịch để xem lý do.', 'error')
          return false
        }
        acted()
        notify('Đã cho chiến dịch chạy tiếp.', 'ok')
        return true
      } catch {
        notify('Chưa tiếp tục được chiến dịch. Bạn thử lại sau.', 'error')
        return false
      }
    }
    if (action.kind === 'open_chat') {
      // Hội thoại Chat mở ở trang Chat Web (tab mới), như nút "Mở hội thoại" của câu trả lời Trợ lý aka.
      const url = action.conversationId ? aiAssistantChatConversationUrl(action.conversationId) : null
      if (!url) return false
      acted()
      navigate(url)
      return true
    }
    const path = proactiveActionPath(action)
    if (!path) return false
    acted()
    navigate(path)
    return true
  }, [navigate, notify])
}

export function ProactiveButtons({ actions, notificationId, notify, onDone, small = true }: {
  actions: AiAssistantProactiveAction[]; notificationId: number | null; notify: Notify; onDone?(): void; small?: boolean
}) {
  const run = useProactiveRunner(notify)
  const [busy, setBusy] = useState<string | null>(null)
  if (!actions.length) return null
  return <>
    {actions.slice(0, 2).map((action, index) => <button key={`${action.kind}:${index}`} type="button" disabled={busy !== null}
      className={`btn ${index === 0 ? 'btn-primary' : 'btn-secondary'}${small ? ' btn-sm' : ''}`}
      onClick={async () => {
        setBusy(action.kind)
        try { if (await run(action, notificationId)) onDone?.() } finally { setBusy(null) }
      }}>
      {busy === action.kind && <Loader2 size={13} className="spin" aria-hidden="true" />} {action.label}
    </button>)}
  </>
}

/** "Hữu ích" / "Đừng báo loại này" dưới một tin chủ động. */
export function ProactiveFeedback({ notificationId, notify, onMuted }: { notificationId: number; notify: Notify; onMuted?(): void }) {
  const [sent, setSent] = useState<'useful' | 'mute' | null>(null)
  const send = (value: 'useful' | 'mute') => {
    if (sent) return
    setSent(value)
    void controlApi.aiAssistant.proactiveFeedback(notificationId, value).then(() => {
      if (value === 'mute') { notify('Trợ lý sẽ không báo loại này nữa. Bật lại trong Cài đặt thông báo.', 'ok'); onMuted?.() }
    }, () => { setSent(null); notify('Chưa lưu được. Bạn thử lại sau.', 'error') })
  }
  if (sent === 'useful') return <span className="assistant-proactive-feedback">Cảm ơn bạn.</span>
  if (sent === 'mute') return <span className="assistant-proactive-feedback">Đã tắt loại tin này.</span>
  return <span className="assistant-proactive-feedback">
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => send('useful')}>Hữu ích</button>
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => send('mute')}>Đừng báo loại này</button>
  </span>
}

/** Trạng thái chủ động: đọc khi trang hiện và khi có tin chủ động mới (`refreshKey`), không hỏi theo nhịp. */
export function useProactiveState(visible: boolean, refreshKey: string): [AiAssistantProactiveState, () => void] {
  const [state, setState] = useState<AiAssistantProactiveState>(AI_ASSISTANT_PROACTIVE_EMPTY)
  const seq = useRef(0)
  const load = useCallback(() => {
    const mine = ++seq.current
    // Promise.resolve() trước: lỗi đồng bộ (bản client cũ, bản giả của bài kiểm) cũng thành trạng thái rỗng, không làm hỏng hộp hội thoại.
    void Promise.resolve().then(() => controlApi.aiAssistant.proactiveState())
      .then(next => { if (mine === seq.current) setState(next) }, () => undefined)
  }, [])
  useEffect(() => { if (visible) load() }, [visible, refreshKey, load])
  return [state, load]
}

export function ProactiveStrip({ todo, notify, onChanged }: { todo: AiAssistantProactiveTodo[]; notify: Notify; onChanged(): void }) {
  const [expanded, setExpanded] = useState(false)
  if (!todo.length) return null
  const shown = expanded ? todo.slice(0, AI_ASSISTANT_PROACTIVE_TODO_LIMIT) : todo.slice(0, 1)
  return <section className="assistant-proactive-strip" aria-label={`Cần bạn xử lý: ${todo.length} việc`}>
    <header>
      <AlertCircle size={16} aria-hidden="true" />
      <strong>Cần bạn xử lý{todo.length > 1 ? ` (${todo.length})` : ''}</strong>
      {todo.length > 1 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded(value => !value)}>{expanded ? 'Thu gọn' : 'Xem tất cả'}</button>}
    </header>
    <ul>
      {shown.map(item => <li key={item.signalId}>
        <div><strong>{item.title}</strong><p>{item.line}</p></div>
        <div className="assistant-proactive-actions">
          <ProactiveButtons actions={item.actions.slice(0, 1)} notificationId={item.notificationId} notify={notify} onDone={onChanged} />
        </div>
      </li>)}
    </ul>
  </section>
}

/**
 * Khối "Trợ lý aka nhắc việc" trong Cài đặt thông báo: bật / tắt từng loại tin chủ động (cũng là chỗ bật lại loại đã chọn
 * "Đừng báo loại này"). Lưu ngay khi bấm, không đi qua nút Lưu của trang. Chỉ hiện khi người này đang nhận tin chủ động;
 * máy chủ chưa có V697 hoặc lỗi đọc thì không hiện gì.
 */
export function ProactivePrefsSection({ onError }: { onError(message: string): void }) {
  const [state, setState] = useState<AiAssistantProactiveState | null>(null)
  const [busy, setBusy] = useState<AiAssistantProactiveCode | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    void Promise.resolve().then(() => controlApi.aiAssistant.proactiveState())
      .then(next => { if (alive.current) setState(next) }, () => undefined)
    return () => { alive.current = false }
  }, [])
  if (!state?.enabled) return null
  const change = async (code: AiAssistantProactiveCode, on: boolean) => {
    if (busy) return
    const previous = state
    const mode = on ? 'on' : 'off'
    setState(withAiAssistantProactivePref(state, code, mode))
    setBusy(code)
    try {
      const next = await controlApi.aiAssistant.proactivePref(code, mode)
      if (alive.current) setState(next.enabled ? next : withAiAssistantProactivePref(previous, code, mode))
    } catch {
      if (!alive.current) return
      setState(previous)
      onError('Chưa lưu được cài đặt Trợ lý aka nhắc việc. Bạn thử lại sau.')
    } finally {
      if (alive.current) setBusy(null)
    }
  }
  return <section className="content-template-editor notification-settings-block" aria-labelledby="assistant-proactive-prefs-title">
    <div className="content-template-title" id="assistant-proactive-prefs-title">Trợ lý aka nhắc việc</div>
    <div className="notification-customize">
      <p className="notification-block-hint">Trợ lý aka tự nhắn trong hộp Trợ lý aka khi có việc cần bạn xử lý: chiến dịch dừng hoặc chưa chạy, khách chờ trả lời, email nhận thông báo lỗi.</p>
      {state.prefCodes.map(code => <label key={code} className="schedule-checkbox-label assistant-proactive-pref">
        <input type="checkbox" checked={state.prefs[code] !== 'off'} disabled={busy !== null}
          aria-label={`Trợ lý aka nhắc: ${AI_ASSISTANT_PROACTIVE_CODE_LABELS[code]}`}
          onChange={event => { void change(code, event.target.checked) }} />
        <span><strong>{AI_ASSISTANT_PROACTIVE_CODE_LABELS[code]}</strong><br /><span className="notification-block-hint">{AI_ASSISTANT_PROACTIVE_CODE_HINTS[code]}</span></span>
      </label>)}
      <p className="notification-block-hint">{AI_ASSISTANT_PROACTIVE_PREFS_NOTE}</p>
    </div>
  </section>
}
