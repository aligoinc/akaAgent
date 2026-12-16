import { useLayoutEffect, useRef, useState, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowDown } from 'lucide-react'
import './campaignFormIssues.css'

export interface CampaignFormIssueFix {
  label: string
  run: () => void
}

/** Một chỗ phải sửa trước khi lưu. `section` là mã mục của form (STEPS). */
export interface CampaignFormIssue {
  section: string
  message: string
  fix?: CampaignFormIssueFix
  /** Do máy chủ trả lời lúc bấm lưu: quét lại tại máy không xoá được, chỉ lần lưu kế mới xoá. */
  server?: boolean
}

/** Nơi nhận câu báo trong lúc quét form; không có nơi nhận thì câu báo hiện thành hộp thoại như cũ. */
export interface CampaignFormIssueSink {
  silent: boolean
  push: (message: string) => void
  setFix: (fix: CampaignFormIssueFix) => void
}

export function sameFormIssues(a: CampaignFormIssue[], b: CampaignFormIssue[]): boolean {
  return a.length === b.length && a.every((issue, index) => (
    issue.section === b[index].section && issue.message === b[index].message && issue.fix?.label === b[index].fix?.label
  ))
}

/** Số chỗ sai của từng mục, để cột bên trái hiện cạnh tên mục. */
export function countIssuesBySection(issues: CampaignFormIssue[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const issue of issues) counts[issue.section] = (counts[issue.section] || 0) + 1
  return counts
}

interface CampaignFormIssueBarProps {
  issues: CampaignFormIssue[]
  titleOf: (section: string) => string
  onGo: (section: string) => void
  /** Tăng mỗi lần bấm Lưu mà còn chỗ sai (kể cả khi danh sách không đổi): bài kiểm giao diện đọc để biết lần lưu đã bị chặn. */
  revision?: number
}

/** Dải đỏ trên đầu form: có bao nhiêu chỗ phải sửa, bấm để đi lần lượt từng chỗ. */
export function CampaignFormIssueBar({ issues, titleOf, onGo, revision = 0 }: CampaignFormIssueBarProps) {
  const nextRef = useRef(1)
  if (issues.length === 0) return null
  const sections = [...new Set(issues.map(issue => issue.section))]
  const goNext = () => {
    const section = sections[nextRef.current % sections.length]
    nextRef.current += 1
    onGo(section)
  }
  return (
    <div className="campaign-form-issue-bar" role="alert" data-revision={revision} title={issues.map(issue => issue.message).join('\n')}>
      <AlertTriangle size={18} aria-hidden="true" />
      <div className="campaign-form-issue-bar-text">
        <strong>Còn {issues.length} chỗ cần sửa</strong>
        <span>
          {sections.map(section => (
            <button key={section} type="button" className="campaign-form-issue-link" onClick={() => onGo(section)}>{titleOf(section)}</button>
          ))}
        </span>
      </div>
      <button type="button" className="btn btn-primary campaign-form-issue-next" onClick={goNext}>
        <ArrowDown size={14} /> {sections.length > 1 ? 'Đi tới chỗ tiếp theo' : 'Đi tới chỗ cần sửa'}
      </button>
    </div>
  )
}

interface CampaignFormSectionIssuesProps {
  issues: CampaignFormIssue[]
  sectionRefs: MutableRefObject<Record<string, HTMLDivElement | null>>
  onFix: (fix: CampaignFormIssueFix) => void
}

/** Câu hướng dẫn đặt ngay dưới tên mục đang sai (chèn vào chính khung của mục đó, không phải sửa từng mục của form). */
export function CampaignFormSectionIssues({ issues, sectionRefs, onFix }: CampaignFormSectionIssuesProps) {
  const [, redraw] = useState(0)
  const sections = [...new Set(issues.map(issue => issue.section))]
  const key = sections.join('|')
  useLayoutEffect(() => {
    const marked: HTMLDivElement[] = []
    for (const section of sections) {
      const element = sectionRefs.current[section]
      if (!element) continue
      element.dataset.formIssue = 'error'
      marked.push(element)
    }
    // Mục vừa được dựng trong cùng lần vẽ: lần vẽ này chưa có khung để chèn.
    redraw(value => value + 1)
    return () => { for (const element of marked) delete element.dataset.formIssue }
  }, [key])
  return <>{sections.map(section => {
    const element = sectionRefs.current[section]
    if (!element) return null
    return createPortal(
      <ul className="campaign-form-section-issues">
        {issues.filter(issue => issue.section === section).map(issue => (
          <li key={issue.message}>
            <span>{issue.message}</span>
            {issue.fix && <button type="button" className="btn btn-secondary" onClick={() => onFix(issue.fix!)}>{issue.fix.label}</button>}
          </li>
        ))}
      </ul>,
      element,
      `form-issue-${section}`
    )
  })}</>
}
