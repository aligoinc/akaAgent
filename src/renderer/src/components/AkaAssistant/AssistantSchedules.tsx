import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, CalendarClock, ChevronLeft, Pause, Pencil, Play, Plus, RefreshCw, Trash2, Zap } from 'lucide-react'
import {
  AI_ASSISTANT_MAX_TEXT, AI_ASSISTANT_NOT_READY, ApiError, aiAssistantErrorMessage, aiAssistantTimeLabel, aiScheduleErrorMessage,
  aiSchedulePauseLabel, aiScheduleRepeatLabel, isAiAssistantActive, newAiAssistantRequestId, validateAiScheduleInput,
  AI_SCHEDULE_KIND_LABELS as KIND_LABELS, AI_SCHEDULE_TEMPLATES as TEMPLATES, AI_SCHEDULE_WEEKDAY_SHORT as WEEKDAYS,
  aiScheduleEmptyForm as emptyForm, aiScheduleFormOf as formOf, aiScheduleInputOf as inputOf, aiSchedulePreviewKey, type AiScheduleFormState,
  type AiAssistantItem, type AiSchedule, type AiScheduleList, type AiSchedulePreview, type AiScheduleRuns
} from './contract'
import { controlApi } from './assistantApi'
import { useUiFeedback } from './shims'
import { AssistantLinkedText } from './AssistantLinkedText'

export type ScheduleView = { mode: 'list' } | { mode: 'new'; template?: Partial<FormState> } | { mode: 'edit'; scheduleId: number } | { mode: 'runs'; scheduleId: number }

interface AssistantSchedulesProps {
  scope: string
  active: boolean
  view: ScheduleView
  onView(view: ScheduleView): void
  /** Đổi mỗi khi lớp điều phối vừa ghi hay sửa lịch từ hộp hội thoại: đọc lại danh sách. */
  revision: number
  /** Một lượt "Chạy ngay" vừa được tạo: đưa vào hộp hội thoại để theo dõi. */
  onRunStarted(item: AiAssistantItem): void
}

type FormState = AiScheduleFormState
const codeOf = (error: unknown) => error instanceof ApiError ? error.code ?? (error.status === 0 ? 'network_error' : null) : error instanceof TypeError ? 'network_error' : null

function ScheduleForm({ schedule, template, list, nowMs, onDone, onCancel }: {
  schedule: AiSchedule | null; template?: Partial<FormState>; list: AiScheduleList | null; nowMs: number; onDone(saved: AiSchedule): void; onCancel(): void
}) {
  const [form, setForm] = useState<FormState>(() => schedule ? formOf(schedule, nowMs) : { ...emptyForm(nowMs), ...template })
  const [preview, setPreview] = useState<AiSchedulePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const requestId = useRef(newAiAssistantRequestId())
  const minInterval = list?.limits.minIntervalMinutes ?? 60
  const input = useMemo(() => inputOf(form), [form])
  const problem = validateAiScheduleInput(input, { minIntervalMinutes: minInterval, nowIso: nowMs })
  const repeatKey = aiSchedulePreviewKey(input)

  // Lượt kế tiếp do máy chủ tính: hỏi lại 500 ms sau lần đổi cách lặp cuối cùng, không hỏi khi form còn thiếu.
  useEffect(() => {
    setPreview(null)
    if (problem) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void controlApi.aiAssistant.previewSchedule({ ...input, prompt: input.prompt || 'x' }, schedule?.id, controller.signal).then(setPreview, () => { /* Xem trước là phụ. */ })
    }, 500)
    return () => { controller.abort(); window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeatKey, schedule?.id])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => { setForm(current => ({ ...current, [key]: value })); setError(null) }
  const toggleDay = (day: number) => set('weekdays', form.weekdays.includes(day) ? form.weekdays.filter(item => item !== day) : [...form.weekdays, day])
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (problem) { setError(problem); return }
    setSaving(true); setError(null)
    try {
      onDone(schedule ? await controlApi.aiAssistant.updateSchedule(schedule.id, schedule.revision, input) : await controlApi.aiAssistant.createSchedule(requestId.current, input))
    } catch (reason) {
      const code = codeOf(reason)
      setError(code?.startsWith('ai_schedule_') ? aiScheduleErrorMessage(code, list?.limits) : aiAssistantErrorMessage(code))
    } finally { setSaving(false) }
  }
  const limitMessage = preview?.limitCode ? aiScheduleErrorMessage(preview.limitCode, list?.limits) : null

  return <form className="assistant-schedule-form" onSubmit={submit} aria-label={schedule ? 'Sửa hẹn lịch' : 'Thêm hẹn lịch'}>
    <div className="assistant-form-head">
      <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}><ChevronLeft size={14} aria-hidden="true" /> Danh sách</button>
      <h2>{schedule ? 'Sửa hẹn lịch' : 'Thêm hẹn lịch'}</h2>
    </div>
    <label className="assistant-field">
      <span>Việc trợ lý cần làm mỗi lượt</span>
      <textarea value={form.prompt} rows={4} maxLength={AI_ASSISTANT_MAX_TEXT} onChange={event => set('prompt', event.target.value)}
        placeholder="Ví dụ: Tóm tắt kết quả gửi tin của tôi trong ngày hôm qua" />
      <small>Viết như đang nhờ một người: muốn nhận về cái gì, về chiến dịch hay chủ đề nào.</small>
    </label>
    <label className="assistant-field">
      <span>Tên lịch <em>(không bắt buộc)</em></span>
      <input type="text" value={form.name} maxLength={120} onChange={event => set('name', event.target.value)} placeholder="Để trống thì lấy theo việc cần làm" />
    </label>
    <fieldset className="assistant-field">
      <legend>Lặp lại</legend>
      <div className="assistant-segmented" role="radiogroup" aria-label="Cách lặp">
        {KIND_LABELS.map(option => <button key={option.kind} type="button" role="radio" aria-checked={form.kind === option.kind}
          className={form.kind === option.kind ? 'is-active' : ''} onClick={() => set('kind', option.kind)}>{option.label}</button>)}
      </div>
    </fieldset>
    <div className="assistant-field-row">
      {form.kind === 'weekly' && <fieldset className="assistant-field">
        <legend>Các ngày</legend>
        <div className="assistant-days">
          {WEEKDAYS.map((label, index) => <button key={label} type="button" aria-pressed={form.weekdays.includes(index + 1)}
            className={form.weekdays.includes(index + 1) ? 'is-active' : ''} onClick={() => toggleDay(index + 1)}>{label}</button>)}
        </div>
      </fieldset>}
      {form.kind === 'monthly' && <label className="assistant-field assistant-field-narrow">
        <span>Ngày trong tháng</span>
        <input type="number" min={1} max={28} value={form.monthDay} onChange={event => set('monthDay', Number(event.target.value))} />
      </label>}
      {(form.kind === 'daily' || form.kind === 'weekly' || form.kind === 'monthly') && <label className="assistant-field assistant-field-narrow">
        <span>Giờ chạy</span>
        <input type="time" value={form.time} onChange={event => set('time', event.target.value)} />
      </label>}
      {form.kind === 'interval' && <label className="assistant-field assistant-field-narrow">
        <span>Mỗi (giờ)</span>
        <input type="number" min={Math.max(1, Math.ceil(minInterval / 60))} max={168} value={form.everyHours} onChange={event => set('everyHours', Number(event.target.value))} />
      </label>}
      {form.kind === 'once' && <>
        <label className="assistant-field assistant-field-narrow"><span>Ngày</span><input type="date" value={form.onceDate} onChange={event => set('onceDate', event.target.value)} /></label>
        <label className="assistant-field assistant-field-narrow"><span>Giờ</span><input type="time" value={form.onceTime} onChange={event => set('onceTime', event.target.value)} /></label>
      </>}
      {form.kind !== 'once' && <label className="assistant-field assistant-field-narrow">
        <span>Ngày kết thúc <em>(không bắt buộc)</em></span>
        <input type="date" value={form.endAt} onChange={event => set('endAt', event.target.value)} />
      </label>}
    </div>
    <fieldset className="assistant-field">
      <legend>Khi có kết quả</legend>
      <label className="assistant-check">
        <input type="checkbox" checked={form.notifyOn} onChange={event => set('notifyOn', event.target.checked)} />
        <span>Báo cho tôi trong hộp thông báo và trên điện thoại</span>
      </label>
      <label className="assistant-check">
        <input type="checkbox" checked={form.notifyOn && form.notifyEmail} disabled={!form.notifyOn} onChange={event => set('notifyEmail', event.target.checked)} />
        <span>Gửi thêm qua email</span>
      </label>
      <small>Điện thoại nhận khi app akaBiz trên iPhone đã bật thông báo. Email gửi tới địa chỉ đã xác minh ở Cài đặt → Thông báo. Lượt không có gì mới thì không báo.</small>
    </fieldset>
    <p className="assistant-preview" role="status">
      {problem ? 'Điền đủ thông tin để xem lượt chạy kế tiếp.'
        : !preview ? 'Đang tính lượt chạy kế tiếp…'
          : preview.nextRunAt ? <>Lượt kế tiếp: <strong>{aiAssistantTimeLabel(preview.nextRunAt, preview.serverTime)}</strong>{preview.following.length ? ` · sau đó ${preview.following.slice(0, 2).map(at => aiAssistantTimeLabel(at, preview.serverTime)).join(', ')}` : ''}</>
            : 'Lịch này không còn lượt chạy nào trong tương lai.'}
      <span className="assistant-preview-zone"> Giờ Việt Nam.</span>
    </p>
    {limitMessage && !error && <p className="assistant-inline-error" role="alert">{limitMessage}</p>}
    {error && <p className="assistant-inline-error" role="alert">{error}</p>}
    <div className="assistant-form-actions">
      <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>Hủy</button>
      <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu…' : schedule ? 'Lưu thay đổi' : 'Lưu lịch'}</button>
    </div>
  </form>
}

function ScheduleRuns({ scheduleId, nowMs, onBack }: { scheduleId: number; nowMs: number; onBack(): void }) {
  const [runs, setRuns] = useState<AiScheduleRuns | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  useEffect(() => {
    setRuns(null); setError(null)
    const controller = new AbortController()
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      void controlApi.aiAssistant.scheduleRuns(scheduleId, undefined, controller.signal).then(result => {
        setRuns(result)
        // Đã mở kết quả: lịch không còn bị tính là "chưa ai xem".
        if (result.schedule.hasNewResult) void controlApi.aiAssistant.scheduleAction(scheduleId, 'read').catch(() => undefined)
      }, reason => { if (!controller.signal.aborted) setError(aiAssistantErrorMessage(codeOf(reason))) })
    })
    return () => { cancelled = true; controller.abort() }
  }, [scheduleId])
  const more = async () => {
    if (!runs?.items.length) return
    setLoadingMore(true)
    try {
      const next = await controlApi.aiAssistant.scheduleRuns(scheduleId, runs.items[runs.items.length - 1]!.id)
      setRuns({ ...next, items: [...runs.items, ...next.items] })
    } catch { /* Giữ phần đã có. */ } finally { setLoadingMore(false) }
  }
  return <div className="assistant-runs">
    <div className="assistant-form-head">
      <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}><ChevronLeft size={14} aria-hidden="true" /> Danh sách</button>
      <h2>{runs ? `Kết quả · ${runs.schedule.name}` : 'Kết quả'}</h2>
    </div>
    {error && <p className="assistant-inline-error" role="alert">{error}</p>}
    {!runs && !error && <p className="assistant-note" role="status">Đang tải kết quả…</p>}
    {runs && !runs.items.length && <p className="assistant-note">Lịch này chưa chạy lượt nào.</p>}
    {runs?.items.map(item => <article key={item.id} className="assistant-run">
      <header>
        <strong>{aiAssistantTimeLabel(item.askedAt, nowMs)}</strong>
        {item.brief?.manual && <span className="assistant-chip is-quiet">Chạy tay</span>}
        {isAiAssistantActive(item.status) && <span className="assistant-chip is-on">Đang làm</span>}
        {item.status === 'lỗi' && <span className="assistant-chip is-error">Chưa làm được</span>}
        {item.review?.verdict === 'nothing_new' && <span className="assistant-chip is-quiet">Không có gì mới</span>}
      </header>
      {item.status === 'hoàn thành' && <AssistantLinkedText text={item.answer ?? ''} />}
      {item.status === 'lỗi' && <p className="assistant-note">{item.errorMessage}</p>}
      {isAiAssistantActive(item.status) && <p className="assistant-note">Trợ lý đang làm lượt này. Kết quả sẽ hiện ở thẻ Trò chuyện.</p>}
    </article>)}
    {runs?.hasMore && <button type="button" className="btn btn-secondary btn-sm" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? 'Đang tải…' : 'Xem lượt cũ hơn'}</button>}
  </div>
}

/** Thẻ Hẹn lịch aka: danh sách lịch của chính nhân viên, form thêm / sửa, kết quả từng lượt. Không tự hỏi lại theo chu kỳ. */
export function AssistantSchedules({ scope, active, view, onView, revision, onRunStarted }: AssistantSchedulesProps) {
  const { showAlert, showConfirm } = useUiFeedback()
  const [list, setList] = useState<AiScheduleList | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error' | 'unavailable'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [undo, setUndo] = useState<AiSchedule | null>(null)
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const loadedFor = useRef('')

  const load = useCallback(() => {
    const expected = scopeRef.current
    setStatus(current => current === 'ready' ? current : 'loading')
    void controlApi.aiAssistant.schedules().then(result => {
      if (scopeRef.current !== expected) return
      setList(result); setStatus('ready'); setError(null)
    }, reason => {
      if (scopeRef.current !== expected) return
      const code = codeOf(reason)
      setStatus(code === AI_ASSISTANT_NOT_READY || code === 'ai_assistant_access_denied' ? 'unavailable' : 'error')
      setError(aiAssistantErrorMessage(code))
    })
  }, [])

  // Đọc danh sách khi thẻ được mở lần đầu và mỗi khi hộp hội thoại vừa ghi lịch; không đọc khi thẻ đang ẩn.
  useEffect(() => {
    if (!scope) { setList(null); setStatus('idle'); loadedFor.current = ''; return }
    if (!active) return
    const key = `${scope}:${revision}`
    if (loadedFor.current === key) return
    loadedFor.current = key
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) load() })
    return () => { cancelled = true; if (loadedFor.current === key && status === 'idle') loadedFor.current = '' }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, active, revision, load])

  const nowMs = list ? Date.parse(list.serverTime) : Date.now()
  const replace = (schedule: AiSchedule) => setList(current => current ? {
    ...current, items: schedule.isDeleted ? current.items.filter(item => item.id !== schedule.id)
      : current.items.some(item => item.id === schedule.id) ? current.items.map(item => item.id === schedule.id ? schedule : item) : [schedule, ...current.items]
  } : current)
  const act = async (schedule: AiSchedule, action: () => Promise<AiSchedule>, done?: string) => {
    setBusyId(schedule.id)
    try {
      const next = await action()
      replace(next)
      if (done) showAlert(done, 'success')
      load()
      return next
    } catch (reason) {
      const code = codeOf(reason)
      showAlert(code?.startsWith('ai_schedule_') ? aiScheduleErrorMessage(code, list?.limits) : aiAssistantErrorMessage(code), 'error')
      return null
    } finally { setBusyId(null) }
  }
  const remove = (schedule: AiSchedule) => showConfirm(
    `Xóa lịch “${schedule.name}”? Trợ lý sẽ không chạy lịch này nữa. Các kết quả đã có vẫn giữ trong cuộc trò chuyện.`,
    async () => {
      const removed = await act(schedule, () => controlApi.aiAssistant.deleteSchedule(schedule.id))
      if (removed) setUndo(removed)
    }, { title: 'Xóa hẹn lịch', confirmText: 'Xóa lịch', variant: 'danger' })
  const runNow = async (schedule: AiSchedule) => {
    setBusyId(schedule.id)
    try {
      const result = await controlApi.aiAssistant.runScheduleNow(schedule.id)
      replace(result.schedule)
      onRunStarted(result.item)
      showAlert('Trợ lý đang chạy lịch này. Kết quả sẽ hiện ở thẻ Trò chuyện.', 'success')
    } catch (reason) {
      const code = codeOf(reason)
      showAlert(code?.startsWith('ai_schedule_') ? aiScheduleErrorMessage(code, list?.limits) : aiAssistantErrorMessage(code), 'error')
    } finally { setBusyId(null) }
  }

  if (status === 'unavailable') return <div className="assistant-empty" role="status"><CalendarClock size={22} aria-hidden="true" /><p>{error}</p></div>
  const editing = view.mode === 'edit' ? list?.items.find(item => item.id === view.scheduleId) ?? null : null
  if (view.mode === 'runs') return <section className="assistant-schedules" aria-label="Hẹn lịch aka"><ScheduleRuns scheduleId={view.scheduleId} nowMs={nowMs} onBack={() => onView({ mode: 'list' })} /></section>
  if (view.mode === 'new' || (view.mode === 'edit' && editing)) {
    return <section className="assistant-schedules" aria-label="Hẹn lịch aka">
      <ScheduleForm key={view.mode === 'edit' ? `edit-${view.scheduleId}` : 'new'} schedule={editing} template={view.mode === 'new' ? view.template : undefined} list={list} nowMs={nowMs}
        onCancel={() => onView({ mode: 'list' })}
        onDone={saved => { replace(saved); load(); onView({ mode: 'list' }); showAlert(editing ? 'Đã lưu thay đổi của lịch.' : 'Đã lưu lịch.', 'success') }} />
    </section>
  }

  const atLimit = !!list && list.activeCount >= list.limits.maxActive
  return <section className="assistant-schedules" aria-label="Hẹn lịch aka">
    <div className="assistant-schedules-head">
      <div>
        <h2>Hẹn lịch aka</h2>
        <p>Việc bạn hẹn giờ để trợ lý tự làm và báo lại.{list ? ` Đang bật ${list.activeCount}/${list.limits.maxActive} lịch.` : ''}</p>
      </div>
      <div className="assistant-schedules-tools">
        <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={status === 'loading'} aria-label="Tải lại danh sách lịch"><RefreshCw size={14} aria-hidden="true" /></button>
        <button type="button" className="btn btn-primary" onClick={() => onView({ mode: 'new' })}><Plus size={15} aria-hidden="true" /> Thêm hẹn lịch</button>
      </div>
    </div>
    {list && !list.enabled && <p className="assistant-banner" role="status">Hẹn lịch aka đang tạm tắt. Các lịch đã đặt được giữ nguyên và sẽ chạy lại khi tính năng bật.</p>}
    {undo && <p className="assistant-banner" role="status">Đã xóa lịch “{undo.name}”.
      <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { const restored = await act(undo, () => controlApi.aiAssistant.scheduleAction(undo.id, 'restore')); if (restored) setUndo(null) }}>Hoàn tác</button>
    </p>}
    {status === 'error' && !list && <div className="assistant-bubble assistant-bubble-error" role="alert"><AlertCircle size={16} aria-hidden="true" /><div><p>{error}</p><button type="button" className="btn btn-secondary btn-sm" onClick={load}>Thử lại</button></div></div>}
    {status === 'loading' && !list && <p className="assistant-note" role="status">Đang tải danh sách lịch…</p>}
    {list && !list.items.length && <div className="assistant-empty">
      <CalendarClock size={22} aria-hidden="true" />
      <h2>Chưa có lịch nào</h2>
      <p>Chọn một lịch mẫu để sửa lại theo ý bạn, hoặc nhắn thẳng cho trợ lý: “8 giờ sáng mỗi ngày báo kết quả hôm qua”.</p>
      <div className="assistant-templates">
        {TEMPLATES.map(template => <button key={template.key} type="button" className="assistant-template" onClick={() => onView({ mode: 'new', template: template.form })}>
          <strong>{template.title}</strong><span>{template.detail}</span>
        </button>)}
      </div>
    </div>}
    {!!list?.items.length && <ul className="assistant-schedule-list">
      {list.items.map(schedule => <li key={schedule.id} className={`assistant-schedule-row${schedule.isPaused ? ' is-paused' : ''}`}>
        <div className="assistant-schedule-main">
          <div className="assistant-schedule-title">
            <strong>{schedule.name}</strong>
            <span className={`assistant-chip ${schedule.isPaused ? 'is-paused' : 'is-on'}`}>{schedule.isPaused ? 'Tạm dừng' : 'Đang bật'}</span>
            {schedule.hasNewResult && <span className="assistant-chip is-new">Có kết quả mới</span>}
          </div>
          {schedule.prompt.trim() !== schedule.name.trim() && <p className="assistant-schedule-prompt">{schedule.prompt}</p>}
          <dl className="assistant-schedule-facts">
            <div><dt>Lặp lại</dt><dd>{aiScheduleRepeatLabel(schedule, nowMs)}</dd></div>
            <div><dt>Lượt kế tiếp</dt><dd>{schedule.isPaused ? aiSchedulePauseLabel(schedule.pauseReason) : schedule.nextRunAt ? aiAssistantTimeLabel(schedule.nextRunAt, nowMs) : '—'}</dd></div>
            <div><dt>Lượt gần nhất</dt><dd>{schedule.lastRunAt ? `${aiAssistantTimeLabel(schedule.lastRunAt, nowMs)}${schedule.lastStatus === 'lỗi' ? ' · chưa làm được' : schedule.lastSummary ? ` · ${schedule.lastSummary}` : ''}` : 'Chưa chạy'}</dd></div>
            <div><dt>Nguồn</dt><dd>{schedule.createdBy === 'assistant' ? 'Trợ lý tạo từ câu hỏi' : 'Bạn tạo'}</dd></div>
          </dl>
        </div>
        <div className="assistant-schedule-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onView({ mode: 'runs', scheduleId: schedule.id })}>Xem kết quả</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busyId === schedule.id} onClick={() => void runNow(schedule)}><Zap size={13} aria-hidden="true" /> Chạy ngay</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onView({ mode: 'edit', scheduleId: schedule.id })}><Pencil size={13} aria-hidden="true" /> Sửa</button>
          {schedule.isPaused
            ? <button type="button" className="btn btn-secondary btn-sm" disabled={busyId === schedule.id || (atLimit && schedule.pauseReason !== 'expired')} title={atLimit ? 'Đã đủ số lịch đang bật' : undefined}
              onClick={() => void act(schedule, () => controlApi.aiAssistant.scheduleAction(schedule.id, 'resume'), 'Đã bật lại lịch.')}><Play size={13} aria-hidden="true" /> Bật lại</button>
            : <button type="button" className="btn btn-secondary btn-sm" disabled={busyId === schedule.id}
              onClick={() => void act(schedule, () => controlApi.aiAssistant.scheduleAction(schedule.id, 'pause'), 'Đã tạm dừng lịch.')}><Pause size={13} aria-hidden="true" /> Tạm dừng</button>}
          <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === schedule.id} onClick={() => remove(schedule)} aria-label={`Xóa lịch ${schedule.name}`}><Trash2 size={13} aria-hidden="true" /> Xóa</button>
        </div>
      </li>)}
    </ul>}
  </section>
}
