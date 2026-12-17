// Chỉ đọc dữ liệu của đúng trang TikTok.
const [sel, expected] = __args
const all = name => {
  if (!sel[name]) return []
  const list = document.evaluate(sel[name], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
  return Array.from({ length: list.snapshotLength }, (_, i) => list.snapshotItem(i))
}
const visible = el => {
  const style = window.getComputedStyle(el)
  const rect = el.getBoundingClientRect()
  return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
}
const shown = name => all(name).filter(visible)
const norm = value => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim()
const uidOf = value => {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return ''
  return /^[1-9]\d{0,24}$/.test(String(value)) ? String(value) : ''
}
if (location.origin !== 'https://www.tiktok.com') return { state: 'error_page' }
for (const media of document.querySelectorAll('video, audio')) media.muted = true
if (shown('tiktok_captcha').length || all('TiktokDmChallengeTitle').length) return { state: 'challenge' }
if (/^\/login(?:\/|$)/.test(location.pathname)) return { state: 'logged_out' }
if (shown('TiktokDmErrorPage').length) return { state: 'error_page' }
const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')
let data
try { data = node && JSON.parse(node.textContent).__DEFAULT_SCOPE__ } catch { /* đang tải */ }
const context = data && data['webapp.app-context']
if (!context) return { state: 'pending', blank: document.readyState === 'complete' && !document.body?.childElementCount }
if (!context.user?.uniqueId) return { state: 'logged_out' }
const self = { uid: uidOf(context.user.uid || context.user.id), username: String(context.user.uniqueId).toLowerCase() }
if (!self.uid) return { state: 'error_page' }
