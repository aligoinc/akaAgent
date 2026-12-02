import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { KeywordBotCallResult, KeywordBotStates, KeywordBotUiAction } from '../../../../shared/keywordBot'
import { useKeywordBotStore } from '../../stores/keywordBotStore'

export class KeywordBotCallError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message)
  }
}

/** Gọi một thao tác của trang; lỗi ném ra kèm câu cho khách. */
export async function callKeywordBot<T>(action: KeywordBotUiAction, payload: Record<string, unknown> = {}): Promise<T> {
  let result: KeywordBotCallResult<T> | null = null
  try {
    result = await window.electronAPI.keywordBotCall(action, payload) as KeywordBotCallResult<T>
  } catch {
    throw new KeywordBotCallError('network', 'Không kết nối được máy chủ. Vui lòng thử lại.')
  }
  if (!result?.ok) throw new KeywordBotCallError(result?.code ?? 'unknown', result?.message || 'Có lỗi xảy ra.')
  return result.data
}

export const keywordBotErrorMessage = (error: unknown, fallback: string): string =>
  error instanceof KeywordBotCallError && error.message ? error.message : fallback

export const isKeywordBotConflict = (error: unknown): boolean =>
  error instanceof KeywordBotCallError && (error.code === 'revision_conflict' || error.code === 'accounts_conflict')

export type Remote<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string }

/** Nghe trạng thái bộ chạy suốt phiên đăng nhập (menu + trang). Không hẹn giờ, không gọi máy chủ. */
export function useKeywordBotStatesSubscription(sessionKey: string | null): void {
  const setStates = useKeywordBotStore(state => state.setStates)
  useEffect(() => {
    if (!sessionKey || !window.electronAPI?.onKeywordBotStates) {
      setStates(null)
      return
    }
    let closed = false
    let received = false
    const off = window.electronAPI.onKeywordBotStates((states: KeywordBotStates) => {
      received = true
      if (!closed) setStates(states)
    })
    callKeywordBot<KeywordBotStates>('states')
      .then(states => { if (!closed && !received) setStates(states) })
      .catch(() => undefined)
    return () => {
      closed = true
      off()
      setStates(null)
    }
  }, [sessionKey, setStates])
}

/** Giờ hiện tại, tự tăng mỗi 30 giây khi đang hiển thị (câu "chạy lại lúc" hết hạn thì tự đổi). */
export function useNowMs(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

/** Bỏ dấu để tìm: "Lê Đăng" khớp "le dang". */
export function foldKeywordSearch(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
}

/** Còn gắn trên trang hay không (kết quả về sau khi đóng thì bỏ). */
export function useMounted(): MutableRefObject<boolean> {
  const ref = useRef(true)
  useEffect(() => {
    ref.current = true
    return () => { ref.current = false }
  }, [])
  return ref
}
