import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, CircleHelp, MessageCircleQuestion, Sparkles, Stethoscope } from 'lucide-react'
import { CAMPAIGN_SUPPORT_QUESTION, type CampaignAssistantMode } from '../../../../shared/campaignSupport'
import type { AiChatProject } from '../../../../shared/aiChat'

type LegacyAssistantMode = Exclude<CampaignAssistantMode, 'agent'>

// Menu Trợ lý chỉ còn các agent Hỏi đáp AI (chốt 10/11/2026, cùng Web `campaignAssistantVisibility.ts`).
// Chẩn đoán, Hỏi AI và hai câu hỗ trợ soạn sẵn ẩn khỏi menu, code và tab vẫn giữ: đổi `false` thành `true` là hiện lại.
// Hai script smoke giao diện (scripts/*-ui-smoke.cjs) bật lại lúc build bằng esbuild `define` để vẫn kiểm được phần cũ.
declare const __AKA_LEGACY_CAMPAIGN_ASSISTANT__: boolean | undefined
const LEGACY_CAMPAIGN_ASSISTANT_VISIBLE: boolean = typeof __AKA_LEGACY_CAMPAIGN_ASSISTANT__ !== 'undefined'
  ? __AKA_LEGACY_CAMPAIGN_ASSISTANT__ === true
  : false

export default function CampaignAssistantMenu({ onSelect, canDiagnose = false, agents = [], agentState = null, onSelectAgent }: {
  onSelect: (mode: LegacyAssistantMode) => void
  canDiagnose?: boolean
  /** Agent hỏi đáp AI (V488) áp dụng cho chiến dịch này; rỗng thì không hiện nút khi các mục cũ đang ẩn. */
  agents?: AiChatProject[]
  /** Chiến dịch có hội thoại đang chờ trả lời / có câu trả lời chưa xem. */
  agentState?: 'pending' | 'unread' | null
  onSelectAgent?: (project: AiChatProject) => void
}) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return
    const anchor = button.current.getBoundingClientRect()
    const rect = menu.current.getBoundingClientRect()
    setPosition({
      left: Math.max(8, Math.min(anchor.right - rect.width, window.innerWidth - rect.width - 8)),
      top: anchor.bottom + rect.height + 8 <= window.innerHeight ? anchor.bottom + 6 : Math.max(8, anchor.top - rect.height - 6)
    })
    menu.current.querySelector<HTMLButtonElement>('button')?.focus()
  }, [open, agents.length])
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      if (!button.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false)
    }
    const close = () => setOpen(false)
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); button.current?.focus() }
      if (event.key === 'Tab') setOpen(false)
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
        const current = items.findIndex(item => item === document.activeElement)
        items[(current + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
      }
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', key)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', key)
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])
  const select = (mode: LegacyAssistantMode) => { setOpen(false); button.current?.focus(); onSelect(mode) }
  const legacy = LEGACY_CAMPAIGN_ASSISTANT_VISIBLE
  // Nút nằm chung cột Hành động của danh sách chiến dịch: không có mục nào thì không vẽ gì.
  if (!legacy && agents.length === 0) return null
  return <>
    <button ref={button} type="button" className="btn-icon assistant campaign-control-button campaign-label-button campaign-cell-assistant-button"
      aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)} title="Hỏi đáp chiến dịch">
      <MessageCircleQuestion size={14} /><span className="campaign-cell-button-label">Hỏi đáp</span>
      {agentState && <span className={`ai-chat-dot ${agentState}`} title={agentState === 'pending' ? 'Đang chờ trợ lý trả lời' : 'Có câu trả lời mới'} />}
      <ChevronDown size={12} className="campaign-cell-button-chevron" />
    </button>
    {open && createPortal(<div ref={menu} role="menu" aria-label="Hỏi đáp chiến dịch" className="campaign-assistant-menu" style={position}
      onClick={event => event.stopPropagation()}>
      {legacy && canDiagnose && <button type="button" role="menuitem" onClick={() => select('diagnostics')}><Stethoscope size={15} />Chẩn đoán</button>}
      {legacy && <button type="button" role="menuitem" onClick={() => select('ask')}><MessageCircleQuestion size={15} />Hỏi AI</button>}
      {legacy && <button type="button" role="menuitem" onClick={() => select('campaign_support')}><CircleHelp size={15} />{CAMPAIGN_SUPPORT_QUESTION}</button>}
      {legacy && <button type="button" role="menuitem" onClick={() => select('campaign_support_dsh')}><CircleHelp size={15} />{CAMPAIGN_SUPPORT_QUESTION} (2)</button>}
      {agents.length > 0 && <div className="campaign-assistant-menu-label" role="presentation">Hỏi đáp AI</div>}
      {agents.map(project => <button type="button" role="menuitem" key={project.id} title={project.description} onClick={() => {
        setOpen(false)
        button.current?.focus()
        onSelectAgent?.(project)
      }}><Sparkles size={15} />{project.name}</button>)}
    </div>, document.body)}
  </>
}
