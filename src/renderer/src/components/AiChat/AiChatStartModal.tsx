import { Loader2, Send, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AI_CHAT_MAX_QUESTION, aiChatErrorCode, aiChatErrorMessage, newAiChatRequestId, validateAiChatIntake, validateAiChatQuestion,
  type AiChatProject, type AiChatSnapshot
} from '../../../../shared/aiChat'
import { aiChatStatusQuestions } from '../../../../shared/aiChatAnswerKinds'
import { AiChatAttachmentList, AiChatImageButton, useAiChatAttachments } from './AiChatImages'
import { useAiChatImageLimit } from './aiChatStore'
import { aiChatTransport } from './aiChatTransport'
import '../../styles/aiChat.css'

interface AiChatStartModalProps {
  project: AiChatProject
  /** `status`: trạng thái chiến dịch lúc mở, để điền sẵn câu hỏi hợp trạng thái (đầu ra theo loại câu hỏi, 07/12/2026). */
  campaign: { id: number; name: string; accountName?: string | null; status?: string | null } | null
  onClose(): void
  /** Hội thoại đã được tạo (hoặc mở lại hội thoại đang chờ): chuyển sang tab Hỏi đáp với đúng ảnh chụp này. */
  onOpened(snapshot: AiChatSnapshot): void
}

/** Bước xác nhận trước khi hỏi: mô tả agent, chiến dịch được gắn, câu hỏi đầu và các ô thu thêm của agent. */
export function AiChatStartModal({ project, campaign, onClose, onOpened }: AiChatStartModalProps) {
  // Một mã cho cả vòng đời modal: bấm hai lần hoặc gửi lại sau lỗi mạng không tạo hội thoại thứ hai.
  const requestId = useRef(newAiChatRequestId())
  // Câu điền sẵn và câu gợi ý theo trạng thái chiến dịch (đang chạy, hoàn thành, đang dừng), cùng luật với Web và iOS.
  const questions = useMemo(() => aiChatStatusQuestions(project, campaign?.status ?? null), [project, campaign?.status])
  const [question, setQuestion] = useState(questions.prefill)
  const [intake, setIntake] = useState<Record<string, string | boolean>>({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const inFlight = useRef(false)
  const maxImages = useAiChatImageLimit()
  const attachments = useAiChatAttachments(maxImages)
  // Thêm hoặc bỏ ảnh thì lời báo lỗi cũ của form không còn đúng nữa.
  const attachmentCount = attachments.items.length
  useEffect(() => { setError(null) }, [attachmentCount])

  useEffect(() => {
    input.current?.focus()
    input.current?.setSelectionRange(input.current.value.length, input.current.value.length)
  }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !inFlight.current) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = async () => {
    if (inFlight.current || attachments.uploading) return
    if (attachments.failed) { setError('Có ảnh chưa tải lên được. Bỏ ảnh lỗi rồi gửi lại.'); return }
    const images = attachments.urls
    const invalid = validateAiChatQuestion(question, images.length) ?? validateAiChatIntake(project, intake)
    if (invalid) { setError(aiChatErrorMessage(invalid)); return }
    inFlight.current = true
    setSubmitting(true)
    setError(null)
    try {
      onOpened(await aiChatTransport.open({
        requestId: requestId.current, projectId: project.id, campaignId: campaign?.id ?? null, question: question.trim(), intake,
        ...(images.length ? { images } : {})
      }))
    } catch (failure) {
      const code = aiChatErrorCode(failure)
      setError(code ? aiChatErrorMessage(code) : 'Không gửi được câu hỏi. Kiểm tra mạng rồi bấm Gửi câu hỏi lần nữa.')
      inFlight.current = false
      setSubmitting(false)
    }
  }
  const setField = (key: string, value: string | boolean) => setIntake(current => ({ ...current, [key]: value }))

  return createPortal(<div className="modal-overlay" style={{ zIndex: 2200 }} onMouseDown={() => { if (!inFlight.current) onClose() }}>
    <div className="modal ai-chat-start-modal" role="dialog" aria-modal="true" aria-label={project.name} onMouseDown={event => event.stopPropagation()}>
      <div className="modal-header">
        <div className="modal-title ai-chat-start-title"><Sparkles size={16} /><span>{project.name}</span></div>
        <button type="button" className="btn-icon" onClick={onClose} title="Đóng" disabled={submitting}><X size={18} /></button>
      </div>
      <fieldset className="modal-body ai-chat-start-body" disabled={submitting}>
        {project.description && <p className="ai-chat-start-description">{project.description}</p>}
        {campaign && <dl className="ai-chat-start-context">
          <div><dt>Chiến dịch</dt><dd title={campaign.name}>{campaign.name}</dd></div>
          {campaign.accountName && <div><dt>Tài khoản</dt><dd title={campaign.accountName}>{campaign.accountName}</dd></div>}
        </dl>}
        <label className="ai-chat-field">
          <span>Câu hỏi của bạn</span>
          <textarea ref={input} value={question} rows={4} maxLength={AI_CHAT_MAX_QUESTION} placeholder="Nhập điều bạn muốn hỏi về chiến dịch này..."
            onChange={event => { setQuestion(event.target.value); setError(null) }} onPaste={attachments.onPaste}
            onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void submit() } }} />
        </label>
        {attachments.enabled && <div className="ai-chat-attach-row">
          <AiChatImageButton attachments={attachments} maxImages={maxImages} />
          <span>Tối đa {maxImages} ảnh, mỗi ảnh 5 MB. Có thể dán ảnh chụp màn hình vào ô câu hỏi.</span>
        </div>}
        <AiChatAttachmentList attachments={attachments} />
        {questions.suggestions.length > 0 && <div className="ai-chat-suggestions" aria-label="Câu hỏi gợi ý">
          {questions.suggestions.map(item => <button type="button" key={item} className={item === question.trim() ? 'active' : ''}
            onClick={() => { setQuestion(item); setError(null); input.current?.focus() }}>{item}</button>)}
        </div>}
        {questions.wants.length > 0 && <div className="ai-chat-suggestions ai-chat-wants" aria-label="Tôi muốn">
          <span>Tôi muốn…</span>
          {questions.wants.map(item => <button type="button" key={item.label} className={item.question === question.trim() ? 'active' : ''}
            onClick={() => { setQuestion(item.question); setError(null); input.current?.focus() }}>{item.label}</button>)}
        </div>}
        {project.intakeSchema.map(field => field.type === 'checkbox'
          ? <label className="ai-chat-field ai-chat-field-checkbox" key={field.key}>
              <input type="checkbox" checked={intake[field.key] === true} onChange={event => setField(field.key, event.target.checked)} />
              <span>{field.label}{field.required ? ' *' : ''}</span>
            </label>
          : <label className="ai-chat-field" key={field.key}>
              <span>{field.label}{field.required ? ' *' : ''}</span>
              {field.type === 'select'
                ? <select value={String(intake[field.key] ?? '')} onChange={event => setField(field.key, event.target.value)}>
                    <option value="">Chọn...</option>
                    {field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                : field.type === 'textarea'
                  ? <textarea rows={3} maxLength={field.maxLength} placeholder={field.placeholder} value={String(intake[field.key] ?? '')}
                      onChange={event => setField(field.key, event.target.value)} />
                  : <input type="text" maxLength={field.maxLength} placeholder={field.placeholder} value={String(intake[field.key] ?? '')}
                      onChange={event => setField(field.key, event.target.value)} />}
            </label>)}
        {error && <div className="assistant-inline-error" role="alert"><span>{error}</span></div>}
      </fieldset>
      <div className="modal-footer">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>Huỷ</button>
        <button type="button" className="btn btn-primary" onClick={() => void submit()}
          disabled={submitting || attachments.uploading || (!question.trim() && !attachments.urls.length)}
          title={attachments.uploading ? 'Đang tải ảnh lên...' : undefined}>
          {submitting || attachments.uploading ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Gửi câu hỏi
        </button>
      </div>
    </div>
  </div>, document.body)
}
