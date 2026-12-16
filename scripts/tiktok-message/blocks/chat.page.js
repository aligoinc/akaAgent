// Kiểm tra lại cả hai đầu của cuộc trò chuyện ngay cả khi đã gõ xong.
if (!/^\/messages\/?$/.test(location.pathname)) return { state: 'pending' }
if (expected.selfUid && self.uid !== expected.selfUid) return { state: 'logged_out' }
const uid = expected.uid
const selected = document.querySelector('[data-e2e="dm-new-conversation-item"][aria-selected="true"]')
const conv = selected?.getAttribute('data-conv-id')
const rightChat = uid && uid !== self.uid && (conv === '0:1:' + uid + ':' + self.uid || conv === '0:1:' + self.uid + ':' + uid)
const pending = { state: 'pending', chatPage: true }
if (!rightChat && (selected || new URLSearchParams(location.search).get('u') !== uid)) return pending

// Các XPath V782 nhận cả nội dung trong tin nhắn. Không dùng tin cũ hoặc tin khách làm thông báo của TikTok.
const notice = name => shown(name).filter(el => !el.closest('[data-e2e="dm-new-message-text"],[data-e2e="dm-new-conversation-item"]'))
if (notice('TiktokDmSuspendedNotice').length) return { state: 'suspended' }
if (notice('TiktokDmCannotMessageNotice').length && !expected.confirm) return { state: 'not_allowed' }
if (!rightChat) return pending
const box = shown('TiktokDmTextbox')[0]
if (!box && !expected.confirm) return pending
const buttons = shown('TiktokDmMediaSendButton')
const send = buttons.length === 1 ? buttons[0] : null
const count = send?.innerText.match(/\((\d+)\)/)
const sendMedia = Boolean(send && !send.disabled && send.getAttribute('aria-disabled') !== 'true')
// Đánh dấu đúng nút của lần chọn tệp này. Không đưa tên hay đường dẫn tệp vào trang.
const prepared = Symbol.for('akaAgent.tiktokDm.prepared')
if (expected.bindMedia && sendMedia && Number(count?.[1]) === expected.bindMedia.count) {
  send[prepared] = expected.bindMedia.token
}

const rows = []
if (expected.track) {
  const itemSelector = '[data-e2e="dm-new-chat-item"]'
  // Chỉ dùng cảnh báo trong chính bong bóng, tuyệt đối không gán toast ngoài trang cho lượt gửi.
  const owners = name => new Set(notice(name).map(el => el.closest(itemSelector)).filter(Boolean))
  const blocked = owners('TiktokDmBlockedNotice')
  const limited = owners('TiktokDmRateLimitedNotice')
  let pastAnchor = !expected.anchor
  for (const item of document.querySelectorAll(itemSelector)) {
    const id = item.querySelector('[id^="more-action-icon-msg-"]')?.id.slice('more-action-icon-msg-'.length)
    // Giữ thứ tự toàn bộ lịch sử, kể cả tin đến và tin khác nội dung. Không chuyển nội dung tin cũ ra khỏi trang.
    const row = { id: uidOf(id), match: false }
    rows.push(row)
    if (!expected.confirm) continue
    if (!pastAnchor) {
      if (row.id === expected.anchor) pastAnchor = true
      continue
    }
    const link = item.querySelector('a[href^="/@"]')
    const username = link?.getAttribute('href')?.slice(2).split(/[/?#]/)[0]
    if (!username || username.toLowerCase() !== self.username) continue
    const text = item.querySelector('[data-e2e="dm-new-message-text"]')
    if (expected.track === 'text') {
      // TikTok có thể hiển thị các dòng trong cùng một đoạn và gộp khoảng trắng.
      row.match = Boolean(text && norm(text.innerText) === norm(expected.text))
    } else if (!text && !item.querySelector('video, audio')) {
      // Không nhận ảnh đại diện, biểu tượng hay hình xem trước của bài chia sẻ là ảnh đã gửi.
      const pictures = Array.from(item.querySelectorAll('img')).filter(pic =>
        visible(pic) && !pic.closest('a,button,[data-e2e="chat-avatar"],[data-e2e*="sticker"],[data-e2e*="emoji"],[data-e2e*="share"],[data-e2e="dm-warning"]'))
      row.match = pictures.length === 1
    }
    const warning = item.querySelector('[data-e2e="dm-warning"]')
    row.warn = Boolean(norm(warning?.innerText)) || blocked.has(item) || limited.has(item)
    if (blocked.has(item) !== limited.has(item)) row.rejection = limited.has(item) ? 'rate_limited' : 'blocked'
  }
}
const view = {
  state: 'ready', selfUid: self.uid, nickname: norm(document.querySelector('[data-e2e="dm-new-chat-nickname"]')?.innerText),
  text: (box?.innerText || '').trim(), focused: box && document.activeElement === box, rows,
  anchor: rows.length ? rows[rows.length - 1].id || null : '',
  mediaDialog: buttons.length > 0, mediaCount: count ? Number(count[1]) : null,
  sendMedia, boundMedia: Boolean(expected.mediaToken && send?.[prepared] === expected.mediaToken)
}
