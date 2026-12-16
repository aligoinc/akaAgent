import { useEffect, useRef } from 'react'

/**
 * Esc đóng hộp trên cùng (phương án tốc độ, mục E). Chỉ hộp tự đăng ký mới được đóng bằng Esc: hộp báo, hộp xác nhận
 * (= Huỷ), hộp chỉ xem. Form đang nhập dở không đăng ký, Esc không làm mất gì.
 * Một lần bấm chỉ đóng một hộp: hộp mở sau cùng nhận phím, các nơi nghe Esc khác không nhận nữa.
 */
const stack: Array<{ id: number; close: () => void }> = []
let nextId = 0
let listening = false

const onKeyDown = (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.defaultPrevented || stack.length === 0) return
  const top = stack[stack.length - 1]
  event.preventDefault()
  event.stopImmediatePropagation()
  top.close()
}

export function useEscapeToClose(close: () => void, active = true): void {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!active) return
    const entry = { id: ++nextId, close: () => closeRef.current() }
    stack.push(entry)
    if (!listening) { window.addEventListener('keydown', onKeyDown, true); listening = true }
    return () => {
      const index = stack.findIndex(item => item.id === entry.id)
      if (index >= 0) stack.splice(index, 1)
      if (stack.length === 0 && listening) { window.removeEventListener('keydown', onKeyDown, true); listening = false }
    }
  }, [active])
}
