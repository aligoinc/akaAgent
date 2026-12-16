import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FileText, LayoutGrid, Megaphone, Pause, Play, Copy, Edit3, Search, User, Zap } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useCampaignStore } from '../../stores/campaignStore'
import { useCommandPaletteStore } from '../../stores/commandPaletteStore'
import { getAccountPlatformLabel } from '../../utils/accountLabels'
import { PALETTE_TEXT, buildPaletteItems, type PaletteItem, type PaletteVerb } from '../../../../shared/commandPalette'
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
    const accountName = new Map(accounts.map(account => [account.id, account.name]))
    const campaignSub = (campaign: CampaignListItem) => [STATUS_WORDS[campaign.status] || campaign.status, campaign.accountId ? accountName.get(campaign.accountId) : '']
      .filter(Boolean).join(' · ')
    const runCampaign = (verb: PaletteVerb, campaignId: number) => () => { onShowCampaigns(); requestCampaign(verb, campaignId) }
    const items = buildPaletteItems(query, {
      campaigns: campaigns.map(campaign => ({ id: campaign.id, name: campaign.name, status: campaign.status, sub: campaignSub(campaign) })),
      accounts: accounts.map(account => ({
        id: account.id, name: account.name, isActive: account.isActive, keywords: getAccountPlatformLabel(account),
        sub: [getAccountPlatformLabel(account), LOGIN_WORDS[account.loginStatus] || account.loginStatus].filter(Boolean).join(' · ')
      })),
      screens
    })
    const screenRun = new Map(screens.map(screen => [screen.key, screen.run]))
    const toEntry = (item: PaletteItem): PaletteEntry => {
      switch (item.kind) {
        case 'verb': return { ...item, icon: VERB_ICONS[item.verb!], run: runCampaign(item.verb!, item.campaignId!) }
        case 'create': return { ...item, icon: item.createView === 'full' ? <FileText size={15} /> : <Zap size={15} />, run: () => { close(); onCreate(item.createView!) } }
        case 'campaign': return { ...item, icon: <Megaphone size={15} />, run: runCampaign('open', item.campaignId!) }
        case 'account': return { ...item, icon: <User size={15} />, run: () => { close(); onOpenAccount(item.accountId!) } }
        default: return { ...item, icon: <LayoutGrid size={15} />, run: () => { close(); screenRun.get(item.screenKey!)?.() } }
      }
    }
    return items.map(toEntry)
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
