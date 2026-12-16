import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FileText, LayoutGrid, Megaphone, Pause, Play, Copy, Edit3, Search, User, Zap } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useCampaignStore } from '../../stores/campaignStore'
import { useCommandPaletteStore } from '../../stores/commandPaletteStore'
import { getAccountPlatformLabel } from '../../utils/accountLabels'
import {
  PALETTE_TEXT, PALETTE_VERBS, paletteVerbAllowed, parsePaletteQuery, rankPalette, type PaletteVerb
} from '../../../../shared/commandPalette'
import type { AutoAccount, CampaignListItem } from '../../../../shared/types'
import './commandPalette.css'

export interface PaletteScreen {
  key: string
  label: string
  /** Từ khác khách hay gõ cho màn này (không dấu cũng được). */
  keywords?: string
  run: () => void
}

interface CommandPaletteProps {
  screens: PaletteScreen[]
  onCreate: (view: 'quick' | 'full') => void
  onOpenAccount: (accountId: number) => void
  /** Chuyển sang trang Chiến dịch trước khi trang đó làm việc khách chọn cho một chiến dịch. */
  onShowCampaigns: () => void
}

interface PaletteEntry {
  key: string
  group: string
  label: string
  sub?: string
  icon: ReactNode
  run: () => void
}

const EMPTY_CAMPAIGNS: CampaignListItem[] = []
const EMPTY_ACCOUNTS: AutoAccount[] = []
const IS_MAC = window.electronAPI?.platform === 'darwin'
const VERB_ICONS: Record<PaletteVerb, ReactNode> = {
  pause: <Pause size={15} />, resume: <Play size={15} />, edit: <Edit3 size={15} />, clone: <Copy size={15} />, open: <Megaphone size={15} />
}
const STATUS_WORDS: Record<string, string> = {
  'đang chạy': 'Đang chạy', 'chờ xử lý': 'Chờ chạy', 'tạm dừng': 'Tạm dừng', 'hoàn thành': 'Hoàn thành', 'lỗi': 'Lỗi'
}
const LOGIN_WORDS: Record<string, string> = { 'đã đăng nhập': 'đã đăng nhập', 'chưa đăng nhập': 'mất đăng nhập', checkpoint: 'cần xác minh' }

/** Có hộp (form, cửa sổ) đang mở thì Ctrl N không mở thêm form tạo chiến dịch. */
const dialogOpen = () => !!document.querySelector('.modal-overlay, .campaign-full-modal, [role="dialog"][aria-modal="true"]')

/**
 * Bảng lệnh Ctrl K / ⌘K: tìm chiến dịch, tài khoản (đang có trong máy, không đọc DB), màn hình; gõ việc "tạm dừng <tên>".
 * Ctrl N / ⌘N mở Tạo nhanh khi không có hộp nào đang mở.
 */
export default function CommandPalette({ screens, onCreate, onOpenAccount, onShowCampaigns }: CommandPaletteProps) {
  const { open, initialText, show, close, requestCampaign } = useCommandPaletteStore(useShallow(state => ({
    open: state.open, initialText: state.initialText, show: state.show, close: state.close, requestCampaign: state.requestCampaign
  })))
  // Chỉ đọc danh sách khi bảng lệnh mở: đóng thì không vẽ lại theo từng lần danh sách đổi.
  const campaigns = useCampaignStore(state => open ? state.campaigns : EMPTY_CAMPAIGNS)
  const accounts = useCampaignStore(state => open ? state.accounts : EMPTY_ACCOUNTS)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      const target = event.target as HTMLElement | null
      if (target?.closest?.('.monaco-editor')) return
      if (key === 'k') {
        event.preventDefault()
        const state = useCommandPaletteStore.getState()
        if (state.open) state.close()
        else state.show()
      } else if (key === 'n' && !useCommandPaletteStore.getState().open && !dialogOpen()) {
        event.preventDefault()
        onCreate('quick')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCreate, show])

  useEffect(() => {
    if (!open) return
    setQuery(initialText)
    setActive(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open, initialText])

  const entries = useMemo<PaletteEntry[]>(() => {
    if (!open) return []
    const result: PaletteEntry[] = []
    const accountName = new Map(accounts.map(account => [account.id, account.name]))
    const campaignSub = (campaign: CampaignListItem) => [STATUS_WORDS[campaign.status] || campaign.status, campaign.accountId ? accountName.get(campaign.accountId) : '']
      .filter(Boolean).join(' · ')
    const runCampaign = (verb: PaletteVerb, campaignId: number) => () => { onShowCampaigns(); requestCampaign(verb, campaignId) }

    const { verb, rest } = parsePaletteQuery(query)
    if (verb && verb !== 'open') {
      const label = PALETTE_VERBS.find(entry => entry.verb === verb)?.label || ''
      const allowed = campaigns.filter(campaign => paletteVerbAllowed(verb, campaign.status))
      for (const campaign of rankPalette(allowed, rest, campaign => ({ text: campaign.name, keywords: campaignSub(campaign) }), 6)) {
        result.push({ key: `verb:${campaign.id}`, group: 'Việc', label: `${label}: ${campaign.name}`, sub: campaignSub(campaign), icon: VERB_ICONS[verb], run: runCampaign(verb, campaign.id) })
      }
    }
    const search = verb === 'open' ? rest : query
    const creates: PaletteEntry[] = [
      { key: 'create:quick', group: 'Việc', label: 'Tạo chiến dịch', sub: 'Tạo nhanh', icon: <Zap size={15} />, run: () => { close(); onCreate('quick') } },
      { key: 'create:full', group: 'Việc', label: 'Tạo chiến dịch bằng form đầy đủ', icon: <FileText size={15} />, run: () => { close(); onCreate('full') } }
    ]
    result.push(...rankPalette(creates, search, entry => ({ text: entry.label, keywords: 'tao them chien dich moi' }), 2))
    for (const campaign of rankPalette(campaigns, search, campaign => ({ text: campaign.name, keywords: `${campaign.id}` }), search ? 8 : 5)) {
      result.push({ key: `campaign:${campaign.id}`, group: 'Chiến dịch', label: campaign.name, sub: campaignSub(campaign), icon: <Megaphone size={15} />, run: runCampaign('open', campaign.id) })
    }
    if (search) {
      const live = accounts.filter(account => account.isActive !== false)
      for (const account of rankPalette(live, search, account => ({ text: account.name, keywords: getAccountPlatformLabel(account) }), 5)) {
        const login = LOGIN_WORDS[account.loginStatus] || account.loginStatus
        result.push({
          key: `account:${account.id}`, group: 'Tài khoản', label: account.name, sub: [getAccountPlatformLabel(account), login].filter(Boolean).join(' · '),
          icon: <User size={15} />, run: () => { close(); onOpenAccount(account.id) }
        })
      }
    }
    for (const screen of rankPalette(screens, search, screen => ({ text: screen.label, keywords: screen.keywords }), search ? 5 : 8)) {
      result.push({ key: `screen:${screen.key}`, group: 'Màn hình', label: screen.label, icon: <LayoutGrid size={15} />, run: () => { close(); screen.run() } })
    }
    return result
  }, [open, query, campaigns, accounts, screens, onCreate, onOpenAccount, onShowCampaigns, close, requestCampaign])

  useEffect(() => { setActive(0) }, [query])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => entries.length ? (index + 1) % entries.length : 0) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => entries.length ? (index - 1 + entries.length) % entries.length : 0) }
    else if (event.key === 'Enter') { event.preventDefault(); entries[active]?.run() }
  }
  let lastGroup = ''
  return createPortal(
    <div className="command-palette-overlay" onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
      <div className="command-palette" role="dialog" aria-modal="true" aria-label="Tìm và làm nhanh" onKeyDown={onKeyDown}>
        <div className="command-palette-input">
          <Search size={16} aria-hidden="true" />
          <input ref={inputRef} value={query} onChange={event => setQuery(event.target.value)} placeholder={PALETTE_TEXT.placeholder}
            aria-label="Tìm hoặc gõ việc" role="combobox" aria-expanded="true" aria-controls="command-palette-list"
            aria-activedescendant={entries[active] ? `command-palette-item-${active}` : undefined} />
        </div>
        <div className="command-palette-list" id="command-palette-list" role="listbox" ref={listRef}>
          {entries.length === 0 && <div className="command-palette-empty">{PALETTE_TEXT.empty}</div>}
          {entries.map((entry, index) => {
            const heading = entry.group !== lastGroup ? entry.group : ''
            lastGroup = entry.group
            return (
              <div key={entry.key}>
                {heading && <div className="command-palette-group">{heading}</div>}
                <button type="button" id={`command-palette-item-${index}`} data-index={index} role="option" aria-selected={index === active}
                  className={`command-palette-item${index === active ? ' is-active' : ''}`}
                  onMouseMove={() => { if (index !== active) setActive(index) }} onClick={entry.run}>
                  <span className="command-palette-icon" aria-hidden="true">{entry.icon}</span>
                  <span className="command-palette-label">{entry.label}</span>
                  {entry.sub && <span className="command-palette-sub">{entry.sub}</span>}
                </button>
              </div>
            )
          })}
        </div>
        <div className="command-palette-hint">{IS_MAC ? PALETTE_TEXT.hintMac : PALETTE_TEXT.hint}</div>
      </div>
    </div>,
    document.body
  )
}
