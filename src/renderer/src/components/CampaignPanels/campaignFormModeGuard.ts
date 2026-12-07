import { useEffect, useRef, type DragEvent, type KeyboardEvent, type SyntheticEvent } from 'react'

/**
 * Chế độ "Xem chiến dịch" của form (docs/CAMPAIGN_VIEW_THEN_EDIT_PLAN.md mục 5.2): chặn mọi thao tác trong thân form ở pha đầu,
 * trừ phần tử điều hướng. Mặc định chặn: quên đánh dấu một nút thì khách chỉ không bấm được nút đó, không có chiều ngược lại.
 *
 * Được bấm: phần tử có `data-view-allow`, thanh các bước bên trái, tiêu đề mục (thu gọn / mở rộng; nút nằm trong tiêu đề vẫn chặn).
 * Bôi đen và chép chữ vẫn được: không chặn nhấn chuột vào ô chữ, chỉ chặn gõ, dán, cắt, kéo thả.
 *
 * Ở chế độ sửa, cùng các sự kiện đó báo "khách đã đụng vào form" (`onTouch`), để mốc so "có đổi không" thôi cập nhật theo các
 * phần form tự nạp sau khi mở.
 */
const ALLOWED = '[data-view-allow], .stepper-sidebar'
const SECTION_HEADER = '.stepper-section-header'
const CONTROL = 'button, a[href], input, select, textarea, label, [role="button"], [role="checkbox"], [role="switch"], [role="tab"], [role="option"], [contenteditable="true"], [contenteditable=""]'
const EDITABLE = 'input, select, textarea, [contenteditable="true"], [contenteditable=""]'
/** Phím không đổi nội dung: di chuyển, chọn, chép. */
const NAVIGATION_KEYS = new Set(['Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])

const elementOf = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target : target instanceof Node ? target.parentElement : null

export function campaignFormTargetAllowed(target: EventTarget | null): boolean {
  const element = elementOf(target)
  if (!element) return false
  if (element.closest(ALLOWED)) return true
  const header = element.closest(SECTION_HEADER)
  if (!header) return false
  const control = element.closest(CONTROL)
  return !control || !header.contains(control)
}

const isCopyShortcut = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) && !event.altKey && ['c', 'a', 'C', 'A', 'Insert'].includes(event.key)

export function useCampaignFormModeGuard(options: { view: boolean; onTouch?: () => void }) {
  const { view } = options
  const onTouch = useRef(options.onTouch)
  onTouch.current = options.onTouch
  const viewRef = useRef(view)
  viewRef.current = view
  const container = useRef<HTMLDivElement>(null)

  const block = (event: SyntheticEvent | Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const mutation = (event: SyntheticEvent) => {
    if (campaignFormTargetAllowed(event.target)) return
    if (viewRef.current) block(event)
    else onTouch.current?.()
  }

  // Nhập liệu không qua phím / dán (gợi ý của hệ điều hành, xoá bằng menu chuột phải) chỉ có ở `beforeinput` gốc.
  useEffect(() => {
    const element = container.current
    if (!element) return
    const listener = (event: Event) => {
      if (campaignFormTargetAllowed(event.target)) return
      if (viewRef.current) block(event)
      else onTouch.current?.()
    }
    element.addEventListener('beforeinput', listener, true)
    return () => element.removeEventListener('beforeinput', listener, true)
  }, [])

  return {
    ref: container,
    className: view ? 'campaign-form-view-mode' : undefined,
    onClickCapture: mutation,
    onDoubleClickCapture: mutation,
    onPasteCapture: mutation,
    onCutCapture: mutation,
    onDropCapture: mutation,
    onDragStartCapture: mutation,
    onDragOverCapture: (event: DragEvent) => {
      if (viewRef.current && !campaignFormTargetAllowed(event.target)) block(event)
    },
    onChangeCapture: mutation,
    onInputCapture: mutation,
    onMouseDownCapture: (event: SyntheticEvent) => {
      // Danh sách chọn gốc mở ngay khi nhấn chuột (trước sự kiện bấm).
      const element = elementOf(event.target)
      if (viewRef.current && element?.closest('select') && !campaignFormTargetAllowed(event.target)) block(event)
    },
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (NAVIGATION_KEYS.has(event.key) || isCopyShortcut(event) || campaignFormTargetAllowed(event.target)) return
      const element = elementOf(event.target)
      // Enter / Space trên nút, ô tích cũng là thao tác.
      if (!element?.closest(EDITABLE) && !element?.closest(CONTROL)) return
      if (viewRef.current) block(event)
      else onTouch.current?.()
    },
  }
}
