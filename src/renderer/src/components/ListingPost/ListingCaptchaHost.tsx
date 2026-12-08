/**
 * Hộp nhập mã an toàn khi chiến dịch đăng tin gặp trang đòi mã (Alonhadat). Bộ chạy ở tiến trình chính gửi ảnh mã; khách gõ rồi "Gửi tin",
 * hoặc "Để sau" (tin giữ lại, app hỏi lại sau). Nhiều chiến dịch cùng hỏi thì hiện lần lượt. Câu chữ là bản nháp chờ anh duyệt.
 */
import { useEffect, useRef, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { LISTING_SITE_LABELS } from '../../../../shared/listingPost'
import type { ListingCaptchaPrompt } from '../../../../shared/listingPostRun'
import './listingCaptcha.css'

export const LISTING_CAPTCHA_TEXT = {
  title: (site: string) => `Nhập mã an toàn ${site}`,
  intro: (campaign: string, account: string, site: string) =>
    `Chiến dịch "${campaign}" (tài khoản ${account}) cần mã an toàn để gửi tin lên ${site}. Gõ các ký tự trong ảnh.`,
  retry: 'Mã vừa nhập chưa đúng, trang đã đổi mã mới.',
  placeholder: 'Mã trong ảnh',
  later: 'Để sau',
  send: 'Gửi tin',
  sending: 'Đang kiểm mã…',
  remaining: (seconds: number) => `Còn ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}, hết giờ thì tin được giữ lại và app hỏi lại sau.`
}

export default function ListingCaptchaHost() {
  const [queue, setQueue] = useState<ListingCaptchaPrompt[]>([])
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const inputRef = useRef<HTMLInputElement>(null)
  const current = queue[0] ?? null

  useEffect(() => {
    const api = window.electronAPI
    if (!api?.onListingCaptcha) return
    const offPrompt = api.onListingCaptcha(prompt => setQueue(old => [...old.filter(item => item.requestId !== prompt.requestId), prompt]))
    const offClose = api.onListingCaptchaClose(requestId => setQueue(old => old.filter(item => item.requestId !== requestId)))
    return () => { offPrompt(); offClose() }
  }, [])

  useEffect(() => {
    setCode('')
    setBusy(false)
    if (current) setTimeout(() => inputRef.current?.focus(), 30)
  }, [current?.requestId])

  useEffect(() => {
    if (!current) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [current?.requestId])

  if (!current) return null
  const site = LISTING_SITE_LABELS[current.site]
  const seconds = Math.max(0, Math.round((current.expiresAt - now) / 1000))

  const answer = async (value: string | null) => {
    setBusy(true)
    try {
      await window.electronAPI.answerListingCaptcha(current.requestId, value)
    } finally {
      setQueue(old => old.filter(item => item.requestId !== current.requestId))
    }
  }

  return (
    <div className="listing-captcha-overlay" data-listing-captcha="overlay">
      <div className="listing-captcha-dialog" role="dialog" aria-modal="true" aria-labelledby="listing-captcha-title">
        <div className="listing-captcha-head">
          <span className="listing-captcha-icon" aria-hidden="true"><KeyRound size={18} /></span>
          <h2 id="listing-captcha-title">{LISTING_CAPTCHA_TEXT.title(site)}</h2>
        </div>
        <p className="listing-captcha-intro">{LISTING_CAPTCHA_TEXT.intro(current.campaignName, current.accountName, site)}</p>
        {current.attempt > 0 && <p className="listing-captcha-retry" role="alert">{LISTING_CAPTCHA_TEXT.retry}</p>}
        <img className="listing-captcha-image" src={current.image} alt={LISTING_CAPTCHA_TEXT.placeholder} />
        <form onSubmit={event => { event.preventDefault(); if (code.trim() && !busy) void answer(code.trim()) }}>
          <input ref={inputRef} className="listing-captcha-input" value={code} maxLength={10} autoComplete="off" spellCheck={false}
            placeholder={LISTING_CAPTCHA_TEXT.placeholder} onChange={event => setCode(event.target.value)} disabled={busy} />
          <p className="listing-captcha-remaining">{LISTING_CAPTCHA_TEXT.remaining(seconds)}</p>
          <div className="listing-captcha-actions">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void answer(null)}>{LISTING_CAPTCHA_TEXT.later}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !code.trim()}>{busy ? LISTING_CAPTCHA_TEXT.sending : LISTING_CAPTCHA_TEXT.send}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
