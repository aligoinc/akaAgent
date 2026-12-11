import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from './navigation'
import { AlertCircle, ArrowDown, Bot, CalendarClock, Check, FilePenLine, Loader2, Paperclip, Pause, Play, RotateCcw, Send, Sparkles, Square, ThumbsDown, ThumbsUp, Undo2, X } from 'lucide-react'
import {
  AI_ASSISTANT_ATTACHMENT_ACCEPT, AI_ASSISTANT_MAX_TEXT, AI_ASSISTANT_STARTERS, aiAssistantCampaignDraftPath, aiAssistantCommandQuery, aiAssistantErrorMessage, aiAssistantOpenAgent,
  aiAssistantLastExchangeItem, aiAssistantNoticeContent, aiAssistantProactiveNotice, aiAssistantProactiveStarters, isAiAssistantProactiveItem, aiAssistantTimeLabel, aiAssistantWorkStep, aiSchedulePauseLabel, aiScheduleRepeatLabel, ApiError,
  filterAiAssistantCommands, isAiAssistantActive, resolveAiAssistantCommand, type NotificationListItem,
  type AiAssistantAgentCommand, type AiAssistantAttachmentSource, type AiAssistantCampaignDraft, type AiAssistantCommands, type AiAssistantItem, type AiSchedule
} from './contract'
import { controlApi } from './assistantApi'
import { NotificationTypeIcon } from './shims'
import { NotificationSection } from './shims'
import { formatDateTime } from './shims'
import { assistantNoticeAction, notificationTypeLabel, packageRenewalAction } from './shims'
import { useRenewalReminder } from './shims'
import { AssistantAttachmentTray, AssistantMessageAttachments } from './AssistantAttachments'
import { AssistantImages } from './AssistantImages'
import { useAssistantAttachments } from './useAssistantAttachments'
import type { AssistantOutgoingAgent, AssistantStream } from './useAssistantStream'
import { AssistantLinkedText } from './AssistantLinkedText'
import { AssistantAnswerActions } from './AssistantAnswerActions'
import { ProactiveButtons, ProactiveFeedback, ProactiveStrip, useProactiveState } from './AssistantProactive'
import { useOptionalUiFeedback } from './shims'

interface AssistantChatProps {
  stream: AssistantStream
  /** Mở thẻ Hẹn lịch aka ở đúng lịch (Sửa, Xem kết quả). */
  onOpenSchedule(scheduleId: number, mode: 'edit' | 'runs'): void
  /** Đường tới trang Thư viện media của app; `null` khi tài khoản không mở được trang đó (không hiện link). */
  mediaPath?: string | null
  /** Danh bạ agent gọi bằng dấu "/". Bỏ trống hoặc `enabled: false`: ô soạn như trước, không có danh sách sau "/". */
  commands?: AiAssistantCommands
  /** Gõ "/" khi danh bạ chưa tải được: thử tải lại. */
  onNeedCommands?(): void
  /** Mã thông báo cần mở (từ thông báo nổi / link): cuộn tới mục thông báo đó và làm nổi một lúc. */
  focusNotificationId?: number | null
  /** Thẻ Trò chuyện đang hiện. Thẻ bị ẩn (đang ở Hẹn lịch aka) thì không đo được gì: việc cuộn chờ tới lúc hiện lại. */
  visible?: boolean
}

/**
 * Mục "thông báo" (akaAgent V624): một thông báo của trung tâm thông báo chép vào hộp Trợ lý aka. Hiện đủ nội dung như trang chi
 * tiết thông báo (ô số, bảng, ghi chú) và một nút mở đối tượng (chiến dịch, tài khoản, nhóm data, gia hạn gói).
 */
function NoticeCard({ item, focused, onProactiveChanged }: { item: AiAssistantItem; focused: boolean; onProactiveChanged?(): void }) {
  const renewal = useRenewalReminder()
  const feedback = useOptionalUiFeedback()
  const notice = item.notice
  if (!notice) return null
  const content = aiAssistantNoticeContent(notice)
  const headline = content?.headline || notice.title
  // Tin chủ động (akaAgent V697): nút của tin thay "Xem chi tiết", kèm "Hữu ích" / "Đừng báo loại này".
  const proactive = aiAssistantProactiveNotice(notice)
  const notify = (message: string, tone: 'ok' | 'error') => feedback?.showAlert(message, tone === 'ok' ? 'success' : 'info')
  const action = proactive ? null : assistantNoticeAction(notice)
  const renew = packageRenewalAction({ eventType: notice.eventType } as Pick<NotificationListItem, 'eventType'>, renewal)
  return <article className={`assistant-notice severity-${notice.severity}${focused ? ' is-focused' : ''}`} data-notification-id={notice.notificationId}
    aria-label={`Thông báo: ${headline}`}>
    <header className="assistant-notice-head">
      <span className="assistant-notice-icon"><NotificationTypeIcon type={notice.eventType} size={16} /></span>
      <span className="assistant-notice-meta">{notificationTypeLabel(notice.eventType)} · {formatDateTime(notice.occurredAt ?? item.askedAt)}</span>
    </header>
    <h3 className="assistant-notice-title">{headline}</h3>
    {!content?.sections.length && notice.body && <p className="assistant-notice-body">{notice.body}</p>}
    {content?.sections.map((section, index) => <NotificationSection key={`${index}:${section.title}`} section={section} />)}
    {(action || renew) && <div className="assistant-notice-actions">
      {renew && <button type="button" className="btn btn-primary btn-sm" onClick={renew.run}>{renew.label}</button>}
      {action && <Link className="btn btn-secondary btn-sm" to={action.path}>{action.label}</Link>}
    </div>}
    {proactive && <div className="assistant-notice-actions">
      <ProactiveButtons actions={proactive.actions} notificationId={notice.notificationId || null} notify={notify} onDone={onProactiveChanged} />
      {!!notice.notificationId && <ProactiveFeedback notificationId={notice.notificationId} notify={notify} onMuted={onProactiveChanged} />}
    </div>}
  </article>
}

const AGENT_PLACEHOLDER = 'Mô tả chiến dịch: gửi cho ai, nội dung gì, chạy lúc nào…'

/** Thời gian bắt đầu của bản nháp ("2026-11-21T08:00") thành "08:00 ngày 21/11/2026". */
function draftStart(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(value)
  return match ? `${match[4]} ngày ${match[3]}/${match[2]}/${match[1]}` : ''
}

/** Kết quả tạo chiến dịch bằng lời: bản nháp mở trên form Agent để xem lại, sửa tiếp và lưu. */
function CampaignDraftCard({ draft }: { draft: AiAssistantCampaignDraft }) {
  const start = draftStart(draft.schedule)
  return <div className="assistant-campaign-card" role="group" aria-label={`Bản nháp chiến dịch ${draft.name}`}>
    <div className="assistant-campaign-card-head">
      <FilePenLine size={16} aria-hidden="true" />
      <strong>{draft.name || 'Chiến dịch mới'}</strong>
      <span className="assistant-chip is-quiet">Bản nháp</span>
    </div>
    <p className="assistant-campaign-card-meta">
      {[draft.actionName, draft.accountNames.length ? `Tài khoản: ${draft.accountNames.join(', ')}` : '', start ? `Bắt đầu ${start}` : ''].filter(Boolean).join(' · ')}
    </p>
    {!!draft.onForm.length && <p className="assistant-campaign-card-todo">Còn làm trên form: {draft.onForm.join(' ')}</p>}
    <div className="assistant-campaign-card-actions">
      <Link className="btn btn-secondary btn-sm" to={aiAssistantCampaignDraftPath(draft.draftId)}><FilePenLine size={13} aria-hidden="true" /> Sửa chiến dịch trên form</Link>
    </div>
  </div>
}

const STEPS = ['Hiểu yêu cầu', 'Đang làm', 'Kiểm tra lại']

function clock(iso: string, nowMs: number): string {
  return aiAssistantTimeLabel(iso, nowMs).replace(' hôm nay', '')
}

function ScheduleCard({ schedule, nowMs, onChange, onOpen }: { schedule: AiSchedule; nowMs: number; onChange(next: AiSchedule): void; onOpen: AssistantChatProps['onOpenSchedule'] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: () => Promise<AiSchedule>) => {
    setBusy(true); setError(null)
    try { onChange(await action()) } catch (reason) { setError(aiAssistantErrorMessage(reason instanceof ApiError ? reason.code : 'network_error')) } finally { setBusy(false) }
  }
  if (schedule.isDeleted) {
    return <div className="assistant-schedule-card is-removed" role="group" aria-label={`Lịch ${schedule.name} đã bỏ`}>
      <span>Đã bỏ lịch “{schedule.name}”.</span>
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(() => controlApi.aiAssistant.scheduleAction(schedule.id, 'restore'))}>Đặt lại</button>
      {error && <p className="assistant-inline-error" role="alert">{error}</p>}
    </div>
  }
  return <div className="assistant-schedule-card" role="group" aria-label={`Lịch ${schedule.name}`}>
    <div className="assistant-schedule-card-head">
      <CalendarClock size={16} aria-hidden="true" />
      <strong>{schedule.name}</strong>
      <span className={`assistant-chip ${schedule.isPaused ? 'is-paused' : 'is-on'}`}>{schedule.isPaused ? 'Tạm dừng' : 'Đang bật'}</span>
    </div>
    <p className="assistant-schedule-card-meta">
      {aiScheduleRepeatLabel(schedule, nowMs)}
      {schedule.isPaused ? ` · ${aiSchedulePauseLabel(schedule.pauseReason)}` : schedule.nextRunAt ? ` · Lượt kế tiếp ${aiAssistantTimeLabel(schedule.nextRunAt, nowMs)}` : ''}
    </p>
    <div className="assistant-schedule-card-actions">
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpen(schedule.id, 'edit')}>Sửa</button>
      {schedule.isPaused
        ? <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void run(() => controlApi.aiAssistant.scheduleAction(schedule.id, 'resume'))}><Play size={13} aria-hidden="true" /> Bật lại</button>
        : <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void run(() => controlApi.aiAssistant.scheduleAction(schedule.id, 'pause'))}><Pause size={13} aria-hidden="true" /> Tạm dừng</button>}
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(() => controlApi.aiAssistant.deleteSchedule(schedule.id))}><Undo2 size={13} aria-hidden="true" /> Hoàn tác</button>
    </div>
    {error && <p className="assistant-inline-error" role="alert">{error}</p>}
  </div>
}

function WorkBubble({ item, nowMs, stream, scheduleName, onOpen, mediaPath, onPrefillAgent }: {
  item: AiAssistantItem; nowMs: number; stream: AssistantStream; scheduleName: string | null; onOpen: AssistantChatProps['onOpenSchedule']; mediaPath: string | null
  onPrefillAgent?(campaignType: string, prompt: string): boolean
}) {
  const [stopError, setStopError] = useState<string | null>(null)
  const step = aiAssistantWorkStep(item)
  const title = item.brief?.title || item.question
  const isSchedule = item.scheduleId !== null
  const heading = isSchedule
    ? <div className="assistant-work-source"><CalendarClock size={14} aria-hidden="true" /> Hẹn lịch{scheduleName ? ` · ${scheduleName}` : ''}{item.brief?.runLabel ? ` · ${item.brief.runLabel.slice(0, 5)}` : ''}</div>
    : null

  if (isAiAssistantActive(item.status)) {
    return <div className="assistant-bubble assistant-bubble-work" role="status" aria-label={`Đang làm: ${title}`}>
      {heading}
      <p className="assistant-work-title">{title}</p>
      {(item.brief?.image || !!item.brief?.attachments?.length) && <div className="assistant-work-tags">
        {!!item.brief?.attachments?.length && <span className="assistant-chip is-quiet">Dùng {item.brief.attachments.length} tệp bạn gửi</span>}
        {item.brief?.image && <span className="assistant-chip is-quiet">Kèm {item.brief.image.count} ảnh</span>}
      </div>}
      {!!item.brief?.assumptions.length && <p className="assistant-work-assumptions">Tôi đang hiểu là: {item.brief.assumptions.join('; ')}.</p>}
      <ol className="assistant-steps" aria-label="Tiến độ">
        {STEPS.map((label, index) => {
          const done = index === 0 || step > index
          const current = !done && (index === 1 ? step <= 1 : step === 2)
          return <li key={label} className={done ? 'is-done' : current ? 'is-current' : ''}>
            {done ? <Check size={13} aria-hidden="true" /> : current ? <Loader2 size={13} className="assistant-spin" aria-hidden="true" /> : <span className="assistant-step-dot" aria-hidden="true" />}
            {index === 1 && current && item.progressNote ? item.progressNote : label}
          </li>
        })}
      </ol>
      {/* Ảnh xong trước phần chữ thì hiện ngay trong thẻ này. */}
      <AssistantImages images={item.images} mediaPath={mediaPath} doneOnly />
      <div className="assistant-work-foot">
        <span>Thường mất một đến ba phút. Bạn có thể nhắn tiếp trong lúc chờ.</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={async () => setStopError(await stream.cancelWork(item.id))}><Square size={12} aria-hidden="true" /> Dừng</button>
      </div>
      {stopError && <p className="assistant-inline-error" role="alert">{stopError}</p>}
    </div>
  }
  if (item.status === 'đã hủy') {
    return <p className="assistant-note">Đã dừng việc “{title}”.</p>
  }
  if (item.status === 'lỗi') {
    // Phần chữ lỗi nhưng ảnh đã có (hoặc còn đang tạo): vẫn hiện ảnh dưới câu báo lỗi.
    return <div className={`assistant-bubble assistant-bubble-error${item.images.some(image => image.status !== 'đã hủy') ? ' has-images' : ''}`} role="alert">
      {heading}
      <AlertCircle size={16} aria-hidden="true" />
      <div>
        <p>{item.errorMessage || 'Trợ lý chưa làm được việc này.'}</p>
        <AssistantImages images={item.images} mediaPath={mediaPath} />
        {!isSchedule && <button type="button" className="btn btn-secondary btn-sm" onClick={() => stream.send(item.question)}><RotateCcw size={13} aria-hidden="true" /> Làm lại</button>}
      </div>
    </div>
  }
  return <div className="assistant-bubble assistant-bubble-answer">
    {heading}
    {isSchedule && item.review?.verdict === 'nothing_new' && <span className="assistant-chip is-quiet">Không có gì mới</span>}
    <AssistantLinkedText text={item.answer ?? ''} />
    {item.review?.askUser && <p className="assistant-answer-ask">{item.review.askUser}</p>}
    {item.campaign && <CampaignDraftCard draft={item.campaign} />}
    <AssistantImages images={item.images} mediaPath={mediaPath} />
    {!!item.actions?.length && <AssistantAnswerActions actions={item.actions} onPrefillAgent={onPrefillAgent} />}
    <div className="assistant-answer-foot">
      <span>{item.completedAt ? clock(item.completedAt, nowMs) : ''}</span>
      {isSchedule && item.scheduleId && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(item.scheduleId!, 'runs')}>Xem các lượt trước</button>}
      <span className="assistant-rating">
        <button type="button" className={item.rating === 1 ? 'active' : ''} aria-label="Câu trả lời hữu ích" aria-pressed={item.rating === 1} onClick={() => void stream.rateWork(item.id, item.rating === 1 ? null : 1)}><ThumbsUp size={14} /></button>
        <button type="button" className={item.rating === -1 ? 'active down' : ''} aria-label="Câu trả lời chưa đúng ý" aria-pressed={item.rating === -1} onClick={() => void stream.rateWork(item.id, item.rating === -1 ? null : -1)}><ThumbsDown size={14} /></button>
      </span>
    </div>
  </div>
}

/** Hộp hội thoại duy nhất: lượt trao đổi, việc đang làm, kết quả hẹn lịch nối nhau theo thứ tự thời gian. */
export function AssistantChat({ stream, onOpenSchedule, mediaPath = null, commands, onNeedCommands, focusNotificationId = null, visible = true }: AssistantChatProps) {
  const { state } = stream
  const feedback = useOptionalUiFeedback()
  // Trợ lý aka chủ động (akaAgent V697): đọc lại khi trang hiện và khi có tin chủ động mới.
  const latestProactive = useMemo(() => {
    for (let index = state.items.length - 1; index >= 0; index -= 1) if (isAiAssistantProactiveItem(state.items[index])) return state.items[index]!.id
    return 0
  }, [state.items])
  const [proactive, reloadProactive] = useProactiveState(visible, String(latestProactive))
  const proactiveStarters = aiAssistantProactiveStarters(proactive.todo)
  const [draft, setDraft] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)
  // Agent khách vừa chọn bằng dấu "/" cho một phiên MỚI. Phiên đang mở lấy từ mục mới nhất của hộp hội thoại.
  const [pickedAgent, setPickedAgent] = useState<AiAssistantAgentCommand | null>(null)
  const [menuIndex, setMenuIndex] = useState(0)
  const [menuClosed, setMenuClosed] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  // Ảnh và tệp gửi kèm: chỉ có khi máy chủ báo nhận được tệp (số tệp mỗi tin lớn hơn 0).
  const maxAttachments = state.limits?.maxAttachmentsPerMessage ?? 0
  const attachments = useAssistantAttachments(maxAttachments)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const picker = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const previousHeight = useRef(0)
  // Nút xuống cuối: hiện khi đã cuộn lên xa tin mới nhất; đổi màu khi có tin mới ở cuối lúc khách đang đọc phía trên.
  const [away, setAway] = useState(false)
  const [fresh, setFresh] = useState(false)
  // Đang trên đường cuộn về cuối sau khi bấm nút: các mốc cuộn giữa đường không làm nút hiện lại.
  const jumping = useRef(false)
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const firstId = state.items[0]?.id ?? 0
  const nowMs = Date.now() + state.serverOffsetMs
  const lastItem = state.items[state.items.length - 1]
  // Lượt trao đổi cuối (bỏ qua thông báo tới sau): lựa chọn bấm nhanh của câu hỏi cuối không mất khi có thông báo mới.
  const exchangeItem = aiAssistantLastExchangeItem(state.items)
  const scheduleNames = new Map<number, string>()
  for (const item of state.items) for (const schedule of item.result?.schedules ?? []) scheduleNames.set(schedule.id, schedule.name)
  for (const item of state.items) if (item.scheduleId && item.brief?.title && !scheduleNames.has(item.scheduleId)) scheduleNames.set(item.scheduleId, item.brief.title)

  // Bám đáy khi có mục mới (nếu người dùng đang ở đáy); tải mục cũ thì giữ nguyên chỗ đang đọc.
  // Ảnh của mục cuối vừa tới cũng tính là "có mục mới" (ô ảnh thêm dòng liên kết bên dưới).
  const signature = `${state.items.length}:${lastItem?.id ?? 0}:${lastItem?.status ?? ''}:${lastItem?.images.map(image => image.status).join('|') ?? ''}:${state.outgoing.length}:${state.outgoing.map(entry => entry.state).join('')}`
  const firstIdRef = useRef(firstId)
  // Mục cuối và đã xong hay chưa: đổi là "có tin mới ở cuối" (lời đáp mới, việc vừa có câu trả lời, thông báo mới).
  // Việc khách tự bấm Dừng (đã hủy) không phải tin mới: tính như đang làm.
  const lastKey = lastItem ? `${lastItem.id}:${isAiAssistantActive(lastItem.status) || lastItem.status === 'đã hủy' ? 'working' : 'done'}` : ''
  const lastKeyRef = useRef(lastKey)
  const knownOutgoing = useRef<Set<string> | null>(null)
  // Có mục mới lúc thẻ đang ẩn: mã mục cuối vừa đổi (xét câu dài khi hiện lại), hoặc 0 khi chỉ cần về cuối.
  const hiddenChange = useRef<number | null>(null)
  /** Đang bám đáy: về cuối; mục `revealId` cao hơn khung nhìn thì dừng ở đầu mục đó (đọc từ trên xuống) và thôi bám đáy. */
  const pinToEnd = (element: HTMLDivElement, revealId: number | null) => {
    const card = revealId ? element.querySelector<HTMLElement>(`[data-item-id="${revealId}"]`) : null
    if (card && card.offsetHeight > element.clientHeight - 32) {
      // Đang trên đường cuộn về cuối thì thôi lượt đó, không thì mốc cuộn kế tiếp lại tính là đang bám đáy.
      settleJump()
      element.scrollTop = Math.max(0, card.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop - 8)
      pinned.current = false
    } else {
      element.scrollTop = element.scrollHeight
    }
  }
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const previousLast = lastKeyRef.current
    lastKeyRef.current = lastKey
    // Khách vừa gửi một tin (kể cả "Làm lại", "Gửi lại" không tính vì cùng mã): về cuối để thấy tin đó, dù đang đọc ở đâu.
    const known = knownOutgoing.current
    knownOutgoing.current = new Set(state.outgoing.map(entry => entry.requestId))
    if (known && state.outgoing.some(entry => !known.has(entry.requestId))) {
      pinned.current = true
      setAway(false)
      setFresh(false)
    }
    const changedLast = !!previousLast && !!lastItem && previousLast !== lastKey
    if (firstIdRef.current !== firstId && firstIdRef.current !== 0 && firstId !== 0 && firstId < firstIdRef.current) {
      element.scrollTop += element.scrollHeight - previousHeight.current
    } else if (pinned.current && (!visible || !element.clientHeight)) {
      // Thẻ đang ẩn: khung cao 0 nên mọi mục đều "dài hơn khung". Nhớ lại, hiện ra thì mới cuộn.
      if (changedLast) hiddenChange.current = lastItem!.id
      else hiddenChange.current ??= 0
    } else if (pinned.current) {
      // Câu trả lời dài vừa tới: dừng ở đầu câu để đọc từ trên xuống, không dừng ở cuối câu.
      pinToEnd(element, changedLast ? lastItem!.id : null)
    } else if (changedLast) {
      // Mục mới đã nằm trong khung nhìn (đang cách đáy một chút) thì khách thấy rồi, không báo.
      const card = element.querySelector<HTMLElement>(`[data-item-id="${lastItem!.id}"]`)
      if (!card || card.getBoundingClientRect().top >= element.getBoundingClientRect().bottom) setFresh(true)
    }
    firstIdRef.current = firstId
    previousHeight.current = element.scrollHeight
  }, [signature, firstId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Thẻ hiện lại sau khi có mục mới lúc ẩn: về cuối như khi đang xem (câu dài thì dừng ở đầu câu).
  useLayoutEffect(() => {
    const element = scroller.current
    const change = hiddenChange.current
    if (!visible || !element || change === null) return
    hiddenChange.current = null
    if (pinned.current) pinToEnd(element, change || null)
    previousHeight.current = element.scrollHeight
  }, [visible])
  useEffect(() => () => { if (jumpTimer.current) clearTimeout(jumpTimer.current) }, [])
  useEffect(() => { if (state.status === 'ready') pinned.current = true }, [state.status])
  // Mở từ thông báo: cuộn tới thẻ của thông báo đó (một lần cho mỗi mã), thôi bám đáy để không bị kéo xuống ngay.
  const focusedOnce = useRef<number | null>(null)
  const focusPresent = !!focusNotificationId && state.items.some(item => item.notice?.notificationId === focusNotificationId)
  useLayoutEffect(() => {
    if (!focusNotificationId || !focusPresent || focusedOnce.current === focusNotificationId) return
    const card = scroller.current?.querySelector<HTMLElement>(`[data-notification-id="${focusNotificationId}"]`)
    if (!card) return
    focusedOnce.current = focusNotificationId
    pinned.current = false
    card.scrollIntoView?.({ block: 'start' })
  }, [focusNotificationId, focusPresent])

  const settleJump = () => {
    if (jumpTimer.current) clearTimeout(jumpTimer.current)
    jumpTimer.current = null
    jumping.current = false
  }
  const onScroll = () => {
    const element = scroller.current
    if (!element) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    if (distance < 48) settleJump()
    pinned.current = distance < 48 || jumping.current
    setAway(!jumping.current && distance > 200)
    if (distance < 48) setFresh(false)
    if (element.scrollTop < 80) stream.loadOlder()
  }
  const jumpToLatest = () => {
    const element = scroller.current
    if (!element) return
    settleJump()
    jumping.current = true
    pinned.current = true
    setAway(false)
    setFresh(false)
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (typeof element.scrollTo === 'function') element.scrollTo({ top: element.scrollHeight, behavior: reduce ? 'auto' : 'smooth' })
    else element.scrollTop = element.scrollHeight
    // Lượt cuộn bị ngắt giữa chừng: tính lại theo chỗ đang đứng.
    jumpTimer.current = setTimeout(() => {
      jumpTimer.current = null
      jumping.current = false
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight
      pinned.current = distance < 48
      setAway(distance > 200)
    }, 900)
  }
  // Agent của ô soạn: agent vừa chọn (phiên mới), hoặc phiên đang mở (mục mới nhất là lượt của agent, kể cả tin đang gửi đi).
  const lastOutgoingAgent = state.outgoing.length ? state.outgoing[state.outgoing.length - 1]!.agent ?? null : null
  const openAgent = useMemo(() => aiAssistantOpenAgent(state.items), [state.items])
  const continuing: AssistantOutgoingAgent | null = state.outgoing.length
    ? (lastOutgoingAgent ? { code: lastOutgoingAgent.code, name: lastOutgoingAgent.name, mode: 'continue' } : null)
    : openAgent ? { code: openAgent.code, name: openAgent.name, mode: 'continue' } : null
  const composerAgent: AssistantOutgoingAgent | null = pickedAgent ? { code: pickedAgent.code, name: pickedAgent.name, mode: 'new' } : continuing
  const agentCommandName = pickedAgent?.command || commands?.agents.find(agent => agent.code === composerAgent?.code)?.command || openAgent?.command || ''
  // Danh sách sau dấu "/": chỉ khi "/" là ký tự đầu ô soạn và chưa có khoảng trắng.
  const query = commands?.enabled && !menuClosed ? aiAssistantCommandQuery(draft) : null
  const menuSections = useMemo(() => (query === null || !commands ? [] : filterAiAssistantCommands(commands, query)), [commands, query])
  const menuAgents = menuSections.flatMap(section => section.agents)
  const menuOpen = query !== null
  const activeIndex = menuAgents.length ? Math.min(menuIndex, menuAgents.length - 1) : 0
  const pickAgent = (agent: AiAssistantAgentCommand, rest = '') => {
    setPickedAgent(agent)
    setDraft(rest)
    setMenuIndex(0)
    setInputError(null)
    input.current?.focus()
  }
  /** Nút "Tạo chiến dịch" trên câu trả lời: chọn agent "/" của đúng loại rồi điền câu gợi ý; khách sửa rồi tự gửi. */
  const prefillAgent = (campaignType: string, prompt: string): boolean => {
    const agent = commands?.enabled ? commands.agents.find(entry => entry.code === `tao-chien-dich-${campaignType}`) : undefined
    if (!agent) return false
    pickAgent(agent, prompt)
    return true
  }
  const leaveAgent = async () => {
    if (pickedAgent) { setPickedAgent(null); return }
    if (openAgent && !state.outgoing.length) setInputError(await stream.leaveAgent(openAgent.threadId))
  }
  const onDraftChange = (value: string) => {
    if (inputError) setInputError(null)
    setMenuClosed(false)
    // Gõ đúng tên lệnh rồi dấu cách: chọn xong agent, phần gõ tiếp là mô tả.
    const resolved = commands?.enabled ? resolveAiAssistantCommand(commands, value) : null
    if (resolved) { pickAgent(resolved.agent, resolved.rest); return }
    if (value.startsWith('/') && commands && !commands.enabled) onNeedCommands?.()
    setDraft(value)
    setMenuIndex(0)
  }
  const submit = (text: string) => {
    const problem = stream.send(text, [], composerAgent)
    setInputError(problem)
    if (!problem) { setDraft(''); setPickedAgent(null); pinned.current = true }
  }
  /** Gửi tin trong ô nhập kèm các tệp trong khay. Tệp chưa lên kho hoặc đang lỗi thì chưa gửi, khay và chữ giữ nguyên. */
  const submitDraft = () => {
    if (!attachments.items.length) { submit(draft); return }
    if (attachments.busy) { setInputError('Chờ ảnh và tệp tải xong rồi gửi nhé.'); return }
    if (attachments.failed) { setInputError('Có tệp chưa tải được. Bạn thử lại hoặc bỏ tệp đó rồi gửi nhé.'); return }
    const text = draft.trim()
    if (text.length > AI_ASSISTANT_MAX_TEXT) { setInputError(`Nội dung tối đa ${AI_ASSISTANT_MAX_TEXT} ký tự.`); return }
    const files = attachments.take()
    if (!files) return
    const problem = stream.send(text, files, composerAgent)
    setInputError(problem)
    if (!problem) { setDraft(''); setPickedAgent(null); pinned.current = true }
  }
  const onSubmit = (event: FormEvent) => { event.preventDefault(); if (!menuOpen) submitDraft() }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menuOpen && !event.nativeEvent.isComposing) {
      // Danh sách đang mở: mũi tên để chọn, Enter hoặc Tab để lấy agent, Esc để đóng (chữ đang gõ giữ nguyên).
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (menuAgents.length) setMenuIndex((activeIndex + (event.key === 'ArrowDown' ? 1 : menuAgents.length - 1)) % menuAgents.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        if (menuAgents[activeIndex]) pickAgent(menuAgents[activeIndex]!)
        return
      }
      if (event.key === 'Escape') { event.preventDefault(); setMenuClosed(true); return }
    }
    // Ô trống mà bấm xóa lùi: bỏ agent vừa chọn (chưa gửi gì).
    if (event.key === 'Backspace' && !draft && pickedAgent) { event.preventDefault(); setPickedAgent(null); return }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submitDraft() }
  }
  const addFiles = (list: FileList | readonly File[] | null | undefined, source: AiAssistantAttachmentSource) => {
    const files = list ? Array.from(list) : []
    if (!files.length || maxAttachments <= 0) return
    setInputError(null)
    attachments.add(files, source)
    pinned.current = true
  }
  // Dán ảnh chụp màn hình thẳng vào ô nhập. Dán chữ thì để trình duyệt xử lý như thường.
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData?.files ?? [])
    if (!files.length || maxAttachments <= 0) return
    event.preventDefault()
    addFiles(files, 'paste')
  }
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')
  const onDragEnter = (event: DragEvent) => {
    if (maxAttachments <= 0 || !hasFiles(event)) return
    event.preventDefault()
    dragDepth.current += 1
    setDragging(true)
  }
  const onDragOver = (event: DragEvent) => { if (maxAttachments > 0 && hasFiles(event)) event.preventDefault() }
  const onDragLeave = (event: DragEvent) => {
    if (maxAttachments <= 0 || !hasFiles(event)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (!dragDepth.current) setDragging(false)
  }
  const onDrop = (event: DragEvent) => {
    if (maxAttachments <= 0 || !hasFiles(event)) return
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    addFiles(event.dataTransfer?.files, 'drop')
  }

  if (state.status === 'unavailable') {
    return <div className="assistant-empty" role="status"><Sparkles size={22} aria-hidden="true" /><p>{state.error}</p></div>
  }
  const empty = state.status === 'ready' && !state.items.length && !state.outgoing.length
  const waiting = state.outgoing.some(entry => entry.state !== 'failed')
  // Lựa chọn bấm nhanh chỉ hiện cho câu hỏi cuối cùng và khi khách chưa gõ gì tiếp.
  // Nút trả lời nhanh thuộc câu hỏi trước đó: ẩn khi khách vừa chọn agent cho phiên mới (bấm sẽ gửi nhầm cho agent).
  const options = exchangeItem?.kind === 'turn' && !state.outgoing.length && !pickedAgent ? exchangeItem.options : []

  const canSubmit = state.status !== 'loading' && !menuOpen && (attachments.items.length ? attachments.canSend : !!draft.trim())

  return <section className={`assistant-chat${dragging ? ' is-dragging' : ''}`} aria-label="Trò chuyện với Trợ lý aka"
    onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
    {dragging && <div className="assistant-drop" aria-hidden="true"><Paperclip size={20} /><span>Thả ảnh hoặc tệp vào đây</span></div>}
    <ProactiveStrip todo={proactive.todo} notify={(message, tone) => feedback?.showAlert(message, tone === 'ok' ? 'success' : 'info')} onChanged={reloadProactive} />
    <div className="assistant-chat-viewport">
    <div className="assistant-chat-scroll" ref={scroller} onScroll={onScroll} onWheel={settleJump} onTouchStart={settleJump} onMouseDown={settleJump} onKeyDown={settleJump}>
      {state.status === 'loading' && <p className="assistant-note" role="status">Đang tải cuộc trò chuyện…</p>}
      {state.status === 'error' && <div className="assistant-bubble assistant-bubble-error" role="alert">
        <AlertCircle size={16} aria-hidden="true" />
        <div><p>{state.error}</p><button type="button" className="btn btn-secondary btn-sm" onClick={stream.reload}>Thử lại</button></div>
      </div>}
      {state.loadingOlder && <p className="assistant-note" role="status">Đang tải tin cũ hơn…</p>}
      {empty && <div className="assistant-empty">
        <Sparkles size={22} aria-hidden="true" />
        <h2>Bạn cần tôi làm gì?</h2>
        <p>Nhờ tôi viết nội dung, xem kết quả gửi tin, hỏi cách dùng akaBiz, hoặc hẹn giờ để tôi tự làm và báo lại cho bạn.{commands?.enabled ? ' Gõ / để tạo chiến dịch bằng lời.' : ''}</p>
        <div className="assistant-starters">
          {proactiveStarters.map(text => <button key={text} type="button" className="assistant-starter is-proactive" onClick={() => submit(text)}>{text}</button>)}
          {AI_ASSISTANT_STARTERS.map(starter => <button key={starter.label} type="button" className="assistant-starter" onClick={() => submit(starter.text)}>{starter.label}</button>)}
        </div>
      </div>}
      {state.items.map(item => item.kind === 'notice'
        ? <div key={item.id} className="assistant-item" data-item-id={item.id}>
          <NoticeCard item={item} focused={!!focusNotificationId && item.notice?.notificationId === focusNotificationId} onProactiveChanged={reloadProactive} />
        </div>
        : item.kind === 'turn'
        ? <div key={item.id} className="assistant-turn" data-item-id={item.id}>
          <AssistantMessageAttachments files={(item.attachments ?? []).map(file => ({ id: file.id, kind: file.kind, name: file.name, sizeBytes: file.sizeBytes, url: file.url,
            imageSrc: file.kind === 'image' ? file.url : null }))} />
          {/* Tin chỉ có tệp được lưu dưới dạng "[Gửi 2 ảnh]": các tệp ở trên đã nói điều đó, không hiện thêm bong bóng chữ. */}
          {!(item.attachments?.length && /^\[Gửi [^\]]+\]$/.test(item.question)) && <div className="assistant-bubble assistant-bubble-user">{item.question}</div>}
          {item.agent && <p className="assistant-agent-label"><Bot size={13} aria-hidden="true" /> {item.agent.name}{item.agent.command ? ` · /${item.agent.command}` : ''}</p>}
          <div className={`assistant-bubble assistant-bubble-reply${item.action === 'blocked' ? ' is-blocked' : ''}`}>{item.answer}</div>
          {item.campaign && <CampaignDraftCard draft={item.campaign} />}
          {item.result?.schedules.map(schedule => <ScheduleCard key={schedule.id} schedule={schedule} nowMs={nowMs} onChange={stream.applySchedule} onOpen={onOpenSchedule} />)}
        </div>
        : <div key={item.id} className="assistant-item" data-item-id={item.id}>
          <WorkBubble item={item} nowMs={nowMs} stream={stream} scheduleName={item.scheduleId ? scheduleNames.get(item.scheduleId) ?? null : null} onOpen={onOpenSchedule} mediaPath={mediaPath}
            onPrefillAgent={prefillAgent} />
        </div>)}
      {state.outgoing.map(entry => <div key={entry.requestId} className="assistant-turn">
        <AssistantMessageAttachments failed={entry.state === 'failed'} files={(entry.attachments ?? []).map(file => ({ id: file.id, kind: file.kind, name: file.name,
          sizeBytes: file.sizeBytes, url: null, imageSrc: file.kind === 'image' ? file.previewUrl : null }))} />
        {entry.text && <div className={`assistant-bubble assistant-bubble-user${entry.state === 'failed' ? ' is-failed' : ''}`}>{entry.text}</div>}
        {entry.state === 'failed' && <div className="assistant-bubble assistant-bubble-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <div>
            <p>{entry.error}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => stream.retry(entry.requestId)}><RotateCcw size={13} aria-hidden="true" /> Gửi lại</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
              // Bỏ tin thì bỏ luôn tệp của tin đó trên máy chủ. Tin thật ra đã được ghi (mất lời đáp) thì máy chủ từ chối, không sao.
              for (const file of entry.attachments ?? []) void controlApi.aiAssistant.removeAttachment(file.id).catch(() => undefined)
              stream.discard(entry.requestId)
            }}>Bỏ tin này</button>
          </div>
        </div>}
      </div>)}
      {waiting && <div className="assistant-bubble assistant-bubble-thinking" role="status"><Loader2 size={14} className="assistant-spin" aria-hidden="true" /> Đang hiểu yêu cầu…</div>}
    </div>
    {away && <button type="button" className={`assistant-jump${fresh ? ' is-fresh' : ''}`} onClick={jumpToLatest}
      aria-label={fresh ? 'Có tin mới, bấm để xuống cuối' : 'Xuống tin mới nhất'} title={fresh ? 'Có tin mới' : 'Xuống tin mới nhất'}>
      <ArrowDown size={18} aria-hidden="true" />
      {fresh && <span className="assistant-jump-dot" aria-hidden="true" />}
    </button>}
    </div>
    {!!options.length && <div className="assistant-options" role="group" aria-label="Trả lời nhanh">
      {options.map(option => <button key={option} type="button" className="assistant-option" onClick={() => submit(option)}>{option}</button>)}
    </div>}
    <AssistantAttachmentTray attachments={attachments} />
    {menuOpen && <div className="assistant-command-menu" role="listbox" id="assistant-command-menu" aria-label="Chọn agent">
      {!menuAgents.length && <p className="assistant-command-empty">Không có agent nào khớp “/{query}”. Xóa bớt chữ để xem cả danh sách.</p>}
      {menuSections.map(section => <div key={section.title} className="assistant-command-section" role="group" aria-label={section.title}>
        <p className="assistant-command-title">{section.title}</p>
        {section.agents.map(agent => {
          const index = menuAgents.indexOf(agent)
          return <button key={agent.code} type="button" role="option" id={`assistant-command-${agent.code}`} aria-selected={index === activeIndex}
            className={`assistant-command${index === activeIndex ? ' is-active' : ''}`} onMouseEnter={() => setMenuIndex(index)} onClick={() => pickAgent(agent)}>
            <span className="assistant-command-name">{agent.name}</span>
            <span className="assistant-command-code">/{agent.command}</span>
            {agent.description && <span className="assistant-command-description">{agent.description}</span>}
          </button>
        })}
      </div>)}
    </div>}
    {composerAgent && <div className="assistant-agent-bar" role="status">
      <Bot size={14} aria-hidden="true" />
      <span>{composerAgent.mode === 'new' ? 'Tạo chiến dịch với agent' : 'Đang làm việc với agent'} <strong>{composerAgent.name}</strong>{agentCommandName ? ` · /${agentCommandName}` : ''}</span>
      {(pickedAgent || (openAgent && !state.outgoing.length)) && <button type="button" className="assistant-agent-leave" onClick={() => void leaveAgent()}
        aria-label={`Thôi làm việc với agent ${composerAgent.name}`} title="Thôi làm việc với agent này"><X size={14} aria-hidden="true" /></button>}
    </div>}
    <form className="assistant-composer" onSubmit={onSubmit}>
      {maxAttachments > 0 && <>
        <input ref={picker} type="file" className="sr-only" multiple accept={AI_ASSISTANT_ATTACHMENT_ACCEPT} tabIndex={-1} aria-hidden="true"
          onChange={event => { addFiles(event.target.files, 'picker'); event.target.value = '' }} />
        <button type="button" className="btn btn-ghost assistant-attach" onClick={() => picker.current?.click()} disabled={state.status === 'loading' || attachments.items.length >= maxAttachments}
          aria-label="Đính kèm ảnh hoặc tệp" title={attachments.items.length >= maxAttachments ? `Mỗi tin gửi kèm tối đa ${maxAttachments} ảnh và tệp` : 'Đính kèm ảnh hoặc tệp'}>
          <Paperclip size={18} aria-hidden="true" />
        </button>
      </>}
      <label className="sr-only" htmlFor="assistant-composer-input">Nhắn cho Trợ lý aka</label>
      <textarea id="assistant-composer-input" ref={input} value={draft} rows={2} maxLength={AI_ASSISTANT_MAX_TEXT}
        placeholder={composerAgent ? AGENT_PLACEHOLDER : attachments.items.length ? 'Bạn muốn tôi làm gì với tệp này?' : commands?.enabled ? 'Nhắn cho trợ lý, hoặc gõ /' : 'Nhắn cho trợ lý…'}
        onChange={event => onDraftChange(event.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} disabled={state.status === 'loading'}
        role={commands?.enabled ? 'combobox' : undefined} aria-expanded={commands?.enabled ? menuOpen : undefined} aria-controls={menuOpen ? 'assistant-command-menu' : undefined}
        aria-activedescendant={menuOpen && menuAgents[activeIndex] ? `assistant-command-${menuAgents[activeIndex]!.code}` : undefined}
        aria-describedby={inputError ? 'assistant-composer-error' : undefined} />
      <button type="submit" className="btn btn-primary assistant-send" disabled={!canSubmit} aria-label="Gửi"><Send size={16} aria-hidden="true" /><span>Gửi</span></button>
    </form>
    {inputError && <p id="assistant-composer-error" className="assistant-inline-error" role="alert">{inputError}</p>}
  </section>
}
