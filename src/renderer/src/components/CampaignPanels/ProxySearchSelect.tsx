import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Search } from 'lucide-react'
import type { AutoProxy } from '../../../../shared/types'
import { matchesSearchWords, normalizeSearchWords } from '../../../../shared/rangeSelection'
import { COLLEAGUE_PROXY_LABEL, isColleagueProxy, proxyMatchesSearch } from './proxySearch'
import './ProxySearchSelect.css'

/** Proxy đang gắn của tài khoản (lấy từ tài khoản, dùng khi proxy không còn trong danh sách). */
export interface ProxySearchSelectCurrent {
  id: number
  name?: string | null
  protocol?: string | null
  host?: string | null
  port?: number | null
}

interface Props {
  id?: string
  /** Mọi proxy của tổ chức đã tải (gồm cả proxy đang tắt). Chỉ proxy đang bật mới nằm ở "Sẵn sàng dùng". */
  proxies: AutoProxy[]
  value: number | null
  onChange: (proxyId: number | null) => void
  currentStaffId?: number
  /** Proxy đang gắn của tài khoản đang sửa (để hiện đúng tên khi proxy đã tắt hoặc không còn trong danh sách). */
  current?: ProxySearchSelectCurrent | null
  disabled?: boolean
}

type ProxyOption =
  | { key: string; kind: 'none'; value: null; label: string }
  | { key: string; kind: 'proxy'; value: number; label: string; detail: string; colleague: boolean; proxy: AutoProxy | null; note: string }

const NONE_LABEL = 'Không dùng proxy'
const READY_HEADING = 'Sẵn sàng dùng'
const CAUTION_HEADING = 'Cần lưu ý'
const POPOVER_MAX_HEIGHT = 340
const POPOVER_MIN_WIDTH = 300

const proxyAddress = (protocol?: string | null, host?: string | null, port?: number | null) =>
  host ? `${protocol || 'http'}://${host}${port ? `:${port}` : ''}` : ''

/**
 * Ô chọn proxy có tìm (thay danh sách xổ xuống ở form thêm / sửa tài khoản). Mẫu theo InputDuplicateAccountPicker.
 * Hai nhóm: "Sẵn sàng dùng" (proxy đang bật) và "Cần lưu ý" (proxy đang gắn nhưng đã tắt / không còn trong danh sách,
 * chỉ hiện để thấy đúng giá trị đang lưu). Giá trị trả ra y như danh sách cũ: mã proxy hoặc null.
 */
export default function ProxySearchSelect({ id, proxies, value, onChange, currentStaffId, current, disabled = false }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [position, setPosition] = useState<CSSProperties | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const { ready, caution } = useMemo(() => {
    const toOption = (proxy: AutoProxy, note: string): ProxyOption => ({
      key: `proxy-${proxy.id}`, kind: 'proxy', value: proxy.id, label: proxy.name,
      detail: proxyAddress(proxy.protocol, proxy.host, proxy.port),
      colleague: isColleagueProxy(proxy, currentStaffId), proxy, note
    })
    const readyOptions = proxies.filter(proxy => proxy.isActive && !proxy.isDelete).map(proxy => toOption(proxy, ''))
    const readyIds = new Set(readyOptions.map(option => option.value))
    // "Cần lưu ý": proxy đang gắn của tài khoản (và giá trị đang chọn) khi không còn bật; vẫn chọn lại được sau khi đã đổi.
    const cautionIds = Array.from(new Set([current?.id ?? null, value].filter((id): id is number => id !== null && !readyIds.has(id))))
    const cautionOptions: ProxyOption[] = cautionIds.map(proxyId => {
      const known = proxies.find(proxy => proxy.id === proxyId)
      if (known) return toOption(known, known.isDelete ? 'không còn trong danh sách' : 'đang tắt')
      const fromAccount = current && current.id === proxyId ? current : null
      return {
        key: `proxy-${proxyId}`, kind: 'proxy', value: proxyId,
        label: fromAccount?.name || `Proxy #${proxyId}`,
        detail: proxyAddress(fromAccount?.protocol, fromAccount?.host, fromAccount?.port),
        colleague: false, proxy: null, note: 'không còn trong danh sách'
      }
    })
    return { ready: readyOptions, caution: cautionOptions }
  }, [proxies, value, current, currentStaffId])

  const searching = normalizeSearchWords(query) !== ''
  const matches = (option: ProxyOption) => {
    if (!searching || option.kind === 'none') return true
    if (option.proxy) return proxyMatchesSearch(option.proxy, query, option.colleague)
    return matchesSearchWords(query, option.label, option.detail)
  }
  const noneOption: ProxyOption = { key: 'none', kind: 'none', value: null, label: NONE_LABEL }
  const visibleReady = ready.filter(matches)
  const visibleCaution = caution.filter(matches)
  const sections = [
    { key: 'none', heading: null as string | null, options: [noneOption] },
    { key: 'ready', heading: READY_HEADING, options: visibleReady },
    { key: 'caution', heading: CAUTION_HEADING, options: visibleCaution }
  ].filter(section => section.options.length > 0)
  const flat = sections.flatMap(section => section.options)
  const safeActiveIndex = Math.max(0, Math.min(activeIndex, flat.length - 1))
  const noMatch = searching && visibleReady.length === 0 && visibleCaution.length === 0

  const selected = [...ready, ...caution].find(option => option.value === value) || null
  const triggerLabel = value === null ? NONE_LABEL : selected
    ? `${selected.label}${selected.kind === 'proxy' && selected.detail ? ` (${selected.detail})` : ''}`
    : `Proxy #${value}`
  const triggerNote = selected?.kind === 'proxy'
    ? [selected.colleague ? COLLEAGUE_PROXY_LABEL : '', selected.note].filter(Boolean).join(' · ')
    : ''

  const close = (focusTrigger = true) => {
    setOpen(false)
    setQuery('')
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true })
  }
  const openPopover = () => {
    if (disabled) return
    setQuery('')
    const index = flat.findIndex(option => option.value === value)
    setActiveIndex(index >= 0 ? index : 0)
    setOpen(true)
  }
  const choose = (option: ProxyOption) => {
    onChange(option.value)
    close()
  }

  // Đặt ô nổi ngay dưới (hoặc trên, khi thiếu chỗ) nút chọn; ô nổi nằm ở body nên không bị khung form cắt.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const trigger = triggerRef.current
      if (!trigger) return
      const box = trigger.getBoundingClientRect()
      const width = Math.min(Math.max(box.width, POPOVER_MIN_WIDTH), window.innerWidth - 16)
      const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8))
      const below = window.innerHeight - box.bottom - 12
      const above = box.top - 12
      const placeAbove = below < 220 && above > below
      const maxHeight = Math.max(160, Math.min(POPOVER_MAX_HEIGHT, placeAbove ? above : below))
      setPosition(placeAbove
        ? { left, width, maxHeight, bottom: window.innerHeight - box.top + 4 }
        : { left, width, maxHeight, top: box.bottom + 4 })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      close(false)
    }
    document.addEventListener('mousedown', onPointerDown, true)
    return () => document.removeEventListener('mousedown', onPointerDown, true)
  }, [open])

  // Đổi chữ tìm: chọn sẵn kết quả khớp đầu tiên (bỏ "Không dùng proxy") để Enter chọn đúng proxy vừa tìm.
  useEffect(() => {
    if (!open) return
    setActiveIndex(searching && flat.length > 1 ? 1 : 0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const option = flat[safeActiveIndex]
    if (!option) return
    popoverRef.current?.querySelector(`[data-option-key="${option.key}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [safeActiveIndex, open])

  const onSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (flat.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((safeActiveIndex + step + flat.length) % flat.length)
    } else if (event.key === 'Home' || event.key === 'End') {
      if (!event.altKey && !event.ctrlKey && !event.metaKey && query === '') {
        event.preventDefault()
        setActiveIndex(event.key === 'Home' ? 0 : flat.length - 1)
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const option = flat[safeActiveIndex]
      if (option) choose(option)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (query) setQuery('')
      else close()
    } else if (event.key === 'Tab') {
      close(false)
    }
  }

  const activeOption = flat[safeActiveIndex]
  const activeDescendant = open && activeOption ? `${listId}-${activeOption.key}` : undefined

  return (
    <>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        className="stepper-input proxy-search-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        data-proxy-value={value === null ? '' : String(value)}
        onClick={() => (open ? close() : openPopover())}
        onKeyDown={event => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            openPopover()
          }
        }}
      >
        <span className="proxy-search-select-value">
          <span className="proxy-search-select-label">{triggerLabel}</span>
          {triggerNote && <span className="proxy-search-select-note"> · {triggerNote}</span>}
        </span>
        <ChevronDown size={16} aria-hidden="true" className={open ? 'is-open' : undefined} />
      </button>
      {open && position && createPortal(
        <div ref={popoverRef} className="proxy-search-select-popover" style={position}
          onMouseDown={event => event.stopPropagation()}>
          <label className="proxy-search-select-search">
            <Search size={14} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              className="stepper-input"
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder="Tìm proxy theo tên, địa chỉ, ghi chú"
              aria-label="Tìm proxy theo tên, địa chỉ, ghi chú"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeDescendant}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </label>
          <div id={listId} className="proxy-search-select-list" role="listbox" aria-label="Proxy">
            {sections.map(section => (
              <div key={section.key} role="group" aria-label={section.heading || NONE_LABEL} className="proxy-search-select-group">
                {section.heading && <div className="proxy-search-select-heading" aria-hidden="true">{section.heading}</div>}
                {section.options.map(option => {
                  const index = flat.indexOf(option)
                  const isSelected = option.value === value
                  return (
                    <div
                      key={option.key}
                      id={`${listId}-${option.key}`}
                      data-option-key={option.key}
                      role="option"
                      aria-selected={isSelected}
                      className={`proxy-search-select-option${index === safeActiveIndex ? ' is-active' : ''}${isSelected ? ' is-selected' : ''}`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => choose(option)}
                    >
                      <span className="proxy-search-select-option-name">{option.label}</span>
                      {option.kind === 'proxy' && (option.detail || option.colleague || option.note) && (
                        <span className="proxy-search-select-option-detail">
                          {[option.detail, option.colleague ? COLLEAGUE_PROXY_LABEL : '', option.note].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
            {noMatch && (
              <div className="proxy-search-select-empty" role="status">
                <span>Không tìm thấy proxy nào khớp.</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
                  setQuery('')
                  searchRef.current?.focus()
                }}>Xoá tìm kiếm</button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
