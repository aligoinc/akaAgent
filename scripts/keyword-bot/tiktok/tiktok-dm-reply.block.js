// Bot từ khoá TikTok: mở đoạn chat với khách theo uid, đọc lại tin cuối, gửi chữ rồi ảnh, kiểm tin đã đi. Chỉ bộ chạy bot của app gọi.
// input: { uid, render(name) => chữ, files: [đường dẫn ảnh], questionText, replyWhenStaffAnswered, botTexts: [chữ bot vừa gửi], botImages: số ảnh bot vừa gửi }
// vars.phase cho biết đang ở đâu khi bị ngắt: opening | ready | text_commit | text_done | image_commit | done. Từ *_commit trở đi có thể đã gửi.
// Trả { outcome: 'sent'|'partial'|'failed'|'unknown'|'staff_answered', reason, customerName, steps, route }.
// Mở bằng tiktok.com/messages?u=<uid> (không bấm chọn trong danh sách: bấm chọn làm khách thấy "Đã xem" trước khi bot biết có gửi hay không).
vars.phase = 'opening'
const result = { outcome: 'failed', reason: null, customerName: null, steps: [], route: { accepted: false, trace: [] } }
// App đọc vars.result khi block bị ngắt giữa chừng.
vars.result = result
const finish = (outcome, reason) => { result.outcome = outcome; result.reason = reason || null; return result }

const textbox = await helpers.element('TiktokDmTextbox')
const acceptButton = await helpers.element('TiktokDmAcceptButton')
const mediaButton = await helpers.element('TiktokDmMediaButton')
const mediaSendButton = await helpers.element('TiktokDmMediaSendButton')
const blockedNotice = await helpers.element('TiktokDmBlockedNotice')
const suspendedNotice = await helpers.element('TiktokDmSuspendedNotice')
const cannotNotice = await helpers.element('TiktokDmCannotMessageNotice')
const captcha = await helpers.element('tiktok_captcha')

const readState = async () => await page.evaluate(`
  const visible = el => {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const all = xpath => {
    const out = [];
    try {
      const found = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < found.snapshotLength; i += 1) out.push(found.snapshotItem(i));
    } catch (e) { /* chỗ tìm hỏng */ }
    return out;
  };
  let own = '';
  try {
    const user = JSON.parse(document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__').textContent).__DEFAULT_SCOPE__['webapp.app-context'].user;
    own = user && user.uniqueId ? String(user.uniqueId).toLowerCase() : '';
  } catch (e) { own = ''; }
  for (const media of document.querySelectorAll('video, audio')) { media.muted = true; media.volume = 0; }
  const rows = [];
  for (const item of document.querySelectorAll('[data-e2e="dm-new-chat-item"]')) {
    const link = item.querySelector('a[href^="/@"]');
    let who = '';
    try { who = link ? decodeURIComponent((link.getAttribute('href') || '').slice(2).split(/[/?#]/)[0]).toLowerCase() : ''; } catch (e) { who = ''; }
    const idNode = item.querySelector('[id^="more-action-icon-msg-"]');
    const id = idNode ? idNode.id.slice('more-action-icon-msg-'.length) : '';
    const text = item.querySelector('[data-e2e="dm-new-message-text"]');
    const warn = item.querySelector('[data-e2e="dm-warning"]');
    rows.push({
      id: /^\\d+$/.test(id) ? id : '', own: own !== '' && who === own, who,
      text: text ? (text.innerText || '').normalize('NFC').replace(/\\s+/g, ' ').trim().slice(0, 300) : null,
      warn: warn ? (warn.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200) : ''
    });
  }
  let box = null;
  for (const node of all(__args[0])) {
    if (visible(node)) { box = { text: (node.innerText || '').trim() }; break; }
  }
  const selected = document.querySelector('[data-e2e="dm-new-conversation-item"][aria-selected="true"]');
  const name = document.querySelector('[data-e2e="dm-new-chat-nickname"]');
  const shown = list => all(list).some(visible);
  return {
    href: location.href, own, conv: selected ? selected.getAttribute('data-conv-id') : null,
    name: name ? (name.innerText || '').trim().slice(0, 200) : null, rows: rows.slice(-60), box,
    accept: shown(__args[1]), challenge: shown(__args[2]) || /captcha|xác minh để tiếp tục/i.test(document.title || ''),
    blocked: shown(__args[3]), suspended: shown(__args[4]), cannot: shown(__args[5]), sendMedia: shown(__args[6])
  };
`, textbox, acceptButton, captcha, blockedNotice, suspendedNotice, cannotNotice, mediaSendButton)

const squash = value => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim()
const sameText = (a, b) => { const x = squash(a).slice(0, 80); const y = squash(b).slice(0, 80); return x !== '' && x === y }
const uid = String(input.uid)
// Đúng đoạn chat 1-1 với khách: mã đoạn chat "0:1:<uid>:<uid>" có uid khách.
const rightChat = state => !!state && typeof state.conv === 'string' && /^0:1:\d+:\d+$/.test(state.conv) && state.conv.split(':').slice(2).includes(uid)

const openChat = async () => await page.navigate('https://www.tiktok.com/messages?lang=vi-VN&u=' + encodeURIComponent(uid))
await openChat()

let ready = null
let acceptedAt = 0
let acceptClicks = 0
let reopens = 0
const openedAt = Date.now()
let deadline = openedAt + 30000
const mark = step => { if (result.route.trace.length < 20) result.route.trace.push(Math.round((Date.now() - openedAt) / 1000) + ' ' + step) }
let last = null
while (Date.now() < deadline) {
  if (signal.aborted) throw new Error('Block bị huỷ')
  last = await readState().catch(() => null)
  if (last && last.challenge) { mark('captcha'); return finish('failed', 'conversation_unavailable') }
  if (last && rightChat(last) && last.box) { ready = last; mark('box'); break }
  if (last && rightChat(last) && last.accept && acceptClicks < 3 && Date.now() - acceptedAt >= 4000) {
    // Tin chờ của người lạ: phải Chấp nhận mới có ô nhập. Nút còn hiện sau 4 giây là cú bấm trước chưa ăn: bấm lại.
    mark('accept')
    await page.click(acceptButton)
    acceptClicks += 1
    result.route.accepted = true
    if (!acceptedAt) deadline = Date.now() + 45000
    acceptedAt = Date.now()
    await helpers.sleep(1000, signal)
  } else if (acceptedAt && reopens < 3 && Date.now() - acceptedAt >= 6000 + reopens * 12000) {
    // Đã chấp nhận mà chưa có ô nhập (Messenger từng bị vậy, V695): mở lại đoạn chat. Chưa gõ gì nên không thể gửi trùng.
    mark('reopen')
    reopens += 1
    await openChat().catch(() => null)
  }
  await helpers.sleep(500, signal)
}
if (!ready) {
  mark('timeout ' + (last ? String(last.conv || '-') : '?'))
  if (last && last.suspended) return finish('failed', 'recipient_suspended')
  if (last && last.cannot) return finish('failed', 'cannot_message')
  if (!last || !rightChat(last)) return finish('failed', 'conversation_unavailable')
  return finish('failed', 'no_textbox')
}
result.customerName = ready.name || null

// Tin cũ hiện sau ô nhập một lúc: chờ tới khi thấy tin khách hỏi (tối đa 6 giây).
const isQuestion = row => !row.own && sameText(row.text, input.questionText)
const historyAt = Date.now()
while (!ready.rows.some(isQuestion) && Date.now() - historyAt < 6000) {
  await helpers.sleep(500, signal)
  const next = await readState().catch(() => null)
  if (next && rightChat(next)) ready = next
}

if (!input.replyWhenStaffAnswered) {
  let anchor = -1
  ready.rows.forEach((row, index) => { if (isQuestion(row)) anchor = index })
  if (anchor < 0) ready.rows.forEach((row, index) => { if (!row.own) anchor = index })
  if (anchor >= 0) {
    let images = 0
    const staff = ready.rows.slice(anchor + 1).some(row => {
      if (!row.own) return false
      if (row.text === null) { images += 1; return images > Number(input.botImages || 0) }
      return !(input.botTexts || []).some(text => sameText(text, row.text))
    })
    if (staff) return finish('staff_answered', 'staff_answered')
  }
}

const text = String(input.render(result.customerName) || '').trim()
const files = Array.isArray(input.files) ? input.files : []
vars.phase = 'ready'
if (!text && files.length === 0) return finish('failed', 'media_failed')

const ownIds = state => new Set(state.rows.filter(row => row.own && row.id).map(row => row.id))
// Tin mới của mình sau lần đọc trước: đã có mã tin máy chủ (đã lên máy chủ) và không có cảnh báo dưới tin.
const confirm = async (before, accept, timeoutMs) => {
  const seen = ownIds(before)
  const startedAt = Date.now()
  let state = null
  while (Date.now() - startedAt < timeoutMs) {
    await helpers.sleep(700, signal)
    state = await readState().catch(() => null)
    if (!state || !rightChat(state)) continue
    const fresh = state.rows.filter(row => row.own && !seen.has(row.id) && accept(row))
    if (fresh.some(row => row.warn) || state.blocked) return { status: 'failed', state }
    if (fresh.some(row => row.id)) return { status: 'sent', state }
  }
  return { status: 'unknown', state }
}
const failReason = state => state && state.blocked ? 'blocked_by_tiktok' : state && state.suspended ? 'recipient_suspended'
  : state && state.cannot ? 'cannot_message' : 'send_failed'
const guard = async () => {
  const now = await readState()
  return rightChat(now) && now.box && !now.challenge ? now : null
}

let textStatus = null
if (text) {
  const before = await guard()
  if (!before) {
    result.steps.push({ kind: 'text', status: 'failed', text })
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish('failed', 'conversation_unavailable')
  }
  // Enter (cả Shift+Enter, thử thật 14/12/2026) là gửi, nên không gõ xuống dòng bằng phím. Một dòng: gõ bằng bàn phím của trình duyệt (insertText;
  // chèn bằng script làm sập ô Draft.js của TikTok). Nhiều dòng: dán cả đoạn (Draft.js tự tách dòng); dán không ăn thì xoá ô rồi gõ bản gộp một dòng.
  const lineKey = value => String(value || '').normalize('NFC').split(/\r?\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const joined = lines.join(' ')
  const clearBox = async () => {
    await page.focus(textbox)
    await page.sendKey('SelectAll')
    await page.sendKey('Backspace')
    await helpers.sleep(300, signal)
    const now = await readState().catch(() => null)
    return !!now && !!now.box && now.box.text.trim() === ''
  }
  let sendText = text
  await page.focus(textbox)
  await helpers.sleep(200, signal)
  if (lines.length > 1) {
    await page.paste(textbox, lines.join('\n')).catch(() => null)
    await helpers.sleep(600, signal)
    const pasted = await readState().catch(() => null)
    result.route.multiline = pasted && pasted.box && lineKey(pasted.box.text) === lineKey(text) ? 'paste' : 'joined'
    if (result.route.multiline === 'joined') {
      if (pasted && pasted.box && pasted.box.text.trim() !== '' && !(await clearBox())) {
        mark('clear failed')
        result.steps.push({ kind: 'text', status: 'failed', text })
        files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
        return finish('failed', 'no_textbox')
      }
      sendText = joined
      await page.focus(textbox)
      await page.insertText(joined)
    }
  } else {
    sendText = joined || text
    await page.insertText(sendText)
  }
  await helpers.sleep(700, signal)
  const typed = await guard().catch(() => null)
  if (!typed || !typed.box || lineKey(typed.box.text) !== lineKey(sendText)) {
    mark('typed ' + (typed && typed.box ? squash(typed.box.text).slice(0, 40) : '-'))
    if (typed && typed.box && typed.box.text.trim() !== '') await clearBox().catch(() => false)
    result.steps.push({ kind: 'text', status: 'failed', text })
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish('failed', typed ? 'no_textbox' : 'conversation_unavailable')
  }
  await page.focus(textbox)
  vars.phase = 'text_commit'
  await page.sendKey('Enter')
  const check = await confirm(before, row => sameText(row.text, sendText), 20000)
  if (check.status === 'unknown' && check.state && check.state.box && sameText(check.state.box.text, sendText)) {
    // Chữ còn nguyên trong ô nhập, không có tin mới: Enter không gửi đi.
    textStatus = 'failed'
  } else textStatus = check.status
  result.steps.push({ kind: 'text', status: textStatus, text: sendText })
  vars.phase = 'text_done'
  if (textStatus !== 'sent') {
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    if (textStatus === 'unknown') return finish('unknown', 'send_unknown')
    return finish('failed', failReason(check.state))
  }
}

// Ảnh: nút gửi tệp chỉ mở hộp chọn tệp với cú bấm thật (page.chooseFiles); TikTok cho chọn tối đa 9 tệp một lần.
let sentImages = 0
for (let start = 0; start < files.length; start += 9) {
  const batch = files.slice(start, start + 9)
  const before = await guard().catch(() => null)
  if (!before) {
    files.slice(start).forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish(textStatus === 'sent' || sentImages > 0 ? 'partial' : 'failed', 'conversation_unavailable')
  }
  const chosen = await page.chooseFiles(mediaButton, batch).catch(() => ({ fileCount: 0 }))
  const count = Number(chosen && chosen.fileCount) || 0
  let dialog = null
  const shownAt = Date.now()
  while (count > 0 && Date.now() - shownAt < 10000) {
    dialog = await readState().catch(() => null)
    if (dialog && dialog.sendMedia) break
    await helpers.sleep(500, signal)
  }
  if (count === 0 || !dialog || !dialog.sendMedia) {
    files.slice(start).forEach(() => result.steps.push({ kind: 'image', status: 'failed' }))
    return finish(textStatus === 'sent' || sentImages > 0 ? 'partial' : 'failed', 'media_failed')
  }
  vars.phase = 'image_commit'
  await page.click(mediaSendButton)
  const check = await confirm(before, row => row.text === null, 45000 + batch.length * 5000)
  batch.forEach((_file, index) => result.steps.push({ kind: 'image', status: index < count ? check.status : 'failed' }))
  vars.phase = 'done'
  if (check.status === 'unknown') return finish('unknown', 'send_unknown')
  if (check.status === 'failed') return finish(textStatus === 'sent' || sentImages > 0 ? 'partial' : 'failed', failReason(check.state))
  sentImages += count
  if (count < batch.length) return finish('partial', 'media_failed')
}
vars.phase = 'done'
return finish('sent', null)
