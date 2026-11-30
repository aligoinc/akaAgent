-- V693: block và element của Bot từ khoá trên Messenger (sinh bằng node scripts/build-v693-sql.cjs; không sửa tay).
-- Chỉ thêm dữ liệu: 2 dòng auto_blocks, 4 dòng auto_elements. Không workflow, không sửa block / element có sẵn. Apply sau V692.
-- Element dùng lại: fb_messenger_textbox, FbMessengerContinueButton, FbMessengerCannotAccessChatNotice, FbMessengerFriendsOnlyNotice.
-- Không DDL nên PostgREST không nạp lại schema. Gỡ: migrations/rollback_v693_keyword_bot_blocks.sql.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
DECLARE v_bad text;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v693\_%') THEN
    RAISE EXCEPTION 'v693 already recorded in the migration ledger';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v692\_keyword\_bot%') THEN
    RAISE EXCEPTION 'v693 needs migration_v692_keyword_bot';
  END IF;
  SELECT string_agg(name, ', ') INTO v_bad FROM public.auto_blocks WHERE name IN ('[bot] fb_messenger_listen', '[bot] fb_messenger_reply');
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 blocks already exist: %', v_bad; END IF;
  SELECT string_agg(name, ', ') INTO v_bad FROM public.auto_elements WHERE name IN ('FbMessengerAcceptRequestButton', 'FbMessengerRestoreDialogClose', 'FbMessengerRestoreDialogSkip', 'FbMessengerWaitingLimitNotice');
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 elements already exist: %', v_bad; END IF;
  SELECT string_agg(n, ', ') INTO v_bad FROM unnest(ARRAY['fb_messenger_textbox', 'FbMessengerContinueButton', 'FbMessengerCannotAccessChatNotice', 'FbMessengerFriendsOnlyNotice']) n
  WHERE NOT EXISTS (SELECT 1 FROM public.auto_elements e WHERE e.name = n);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 needs elements: %', v_bad; END IF;
END
$preflight$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES
  ('FbMessengerAcceptRequestButton', '//*[@role=''button'' and (@aria-label=''Chấp nhận'' or @aria-label=''Accept'' or normalize-space(.)=''Chấp nhận'' or normalize-space(.)=''Accept'')][not(ancestor::*[@role=''dialog''])]', 'Bot từ khoá: nút Chấp nhận của tin nhắn chờ', 'facebook', true),
  ('FbMessengerRestoreDialogClose', '//*[@role=''dialog'']//*[@aria-label=''Đóng'' or @aria-label=''Close'']', 'Bot từ khoá: nút đóng hộp Khôi phục đoạn chat', 'facebook', true),
  ('FbMessengerRestoreDialogSkip', '//*[@role=''button'' and @aria-label=''Không khôi phục tin nhắn'' and @tabindex=''0'']', 'Bot từ khoá: nút Không khôi phục tin nhắn', 'facebook', true),
  ('FbMessengerWaitingLimitNotice', '//span//span[contains(., ''Bạn đã đạt giới hạn về số tin nhắn đang chờ'')]', 'Bot từ khoá: câu báo đạt giới hạn tin nhắn đang chờ', 'facebook', true);

-- staff_id / organization_id như các block "[engine]" (chủ là quản trị akaBiz).
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin, staff_id, organization_id) VALUES
  ('[bot] fb_messenger_listen', 'Bot từ khoá: đoạn nghe tin nhắn mới trong trang Messenger.', 'MessageSquare', 'facebook', 'js', $kwbot0$// Bot từ khoá: đoạn nghe tin chạy trong trang Messenger. App đọc một lần rồi chạy các đoạn này bằng executeJavaScript.
// Sửa khi Facebook đổi kênh hoặc danh sách chat: giữ nguyên khuôn trả về { version, url, install, drain, probe }.
return {
  version: 1,
  url: 'https://www.facebook.com/messages/',
  install: "(() => {\n  // Nghe kênh nội bộ của Messenger trong trang (không sửa code Facebook). Chạy lại nhiều lần vẫn chỉ một kênh.\n  if (window.__akaKeywordBot && window.__akaKeywordBot.version === 1) return { installed: true, again: true };\n  const state = { version: 1, queue: [], packets: 0, dropped: 0, errors: 0 };\n  const channel = new BroadcastChannel('maw_cache_service_broadcast');\n  channel.onmessage = event => {\n    try {\n      const data = event.data;\n      if (!data || data.namespace !== 'snippets' || !Array.isArray(data.cache)) return;\n      state.packets += 1;\n      for (const entry of data.cache) {\n        if (!Array.isArray(entry)) continue;\n        const key = String(entry[0]);\n        if (!/^\\d+@msgr$/.test(key)) continue;\n        const value = entry[1] && entry[1].value;\n        const snippet = value && value.snippet;\n        if (!snippet || !value.snippetMsgId) continue;\n        const params = snippet.snippetParams;\n        const strings = params && Array.isArray(params.strings) ? params.strings.filter(item => typeof item === 'string') : [];\n        if (state.queue.length >= 3000) { state.queue.shift(); state.dropped += 1; }\n        state.queue.push({\n          uid: key.split('@')[0],\n          from: String(snippet.snippetSenderContactId || '').split('@')[0],\n          type: String(snippet.snippetType || ''),\n          text: strings.join(' ').slice(0, 4000),\n          id: String(value.snippetMsgId),\n          source: String(data.source || '')\n        });\n      }\n    } catch (error) { state.errors += 1; }\n  };\n  state.channel = channel;\n  window.__akaKeywordBot = state;\n  return { installed: true };\n})()\n",
  drain: "(() => {\n  const state = window.__akaKeywordBot;\n  const base = { href: location.href, ready: document.readyState };\n  if (!state || state.version !== 1) return Object.assign(base, { installed: false, packets: 0, items: [] });\n  return Object.assign(base, { installed: true, packets: state.packets, dropped: state.dropped, errors: state.errors, items: state.queue.splice(0, 500) });\n})()\n",
  probe: "(() => {\n  // Đối chiếu với danh sách chat: đoạn chat 1-1 mã hoá đang chưa đọc + dấu vân tay của dòng xem trước (không trả chữ về app).\n  const marker = /^(Tin nhắn chưa đọc|Unread message):?$/i;\n  const hash = text => { let value = 2166136261; for (let i = 0; i < text.length; i += 1) { value ^= text.charCodeAt(i); value = Math.imul(value, 16777619); } return (value >>> 0).toString(36); };\n  const rows = [];\n  const seen = new Set();\n  for (const link of document.querySelectorAll('a[href*=\"/messages/e2ee/t/\"]')) {\n    let path = '';\n    try { path = new URL(link.getAttribute('href') || '', location.href).pathname; } catch (error) { continue; }\n    if (!/^\\/messages\\/e2ee\\/t\\/\\d+\\/?$/.test(path) || seen.has(path)) continue;\n    seen.add(path);\n    if (/^(Nhóm chat|Group chat)/i.test((link.getAttribute('aria-label') || '').normalize('NFC'))) continue;\n    const leaves = [];\n    for (const node of link.querySelectorAll('div, span')) {\n      if (node.childElementCount === 0) { const text = (node.textContent || '').trim(); if (text) leaves.push(text); }\n    }\n    const at = leaves.findIndex(text => marker.test(text));\n    if (at >= 0) rows.push({ path: path.replace(/\\/$/, ''), hash: hash(leaves[at + 1] || '') });\n    if (rows.length >= 40) break;\n  }\n  return { href: location.href, threads: seen.size, unread: rows };\n})()\n"
}
$kwbot0$, '[]'::jsonb, '[{"name":"install","type":"string","label":"Đoạn nghe"},{"name":"drain","type":"string","label":"Đoạn lấy tin"},{"name":"probe","type":"string","label":"Đoạn đối chiếu"}]'::jsonb, '{}'::jsonb, true, 1, 1),
  ('[bot] fb_messenger_reply', 'Bot từ khoá: mở đoạn chat với khách, gửi câu trả lời và kiểm tin đã đi.', 'MessageSquare', 'facebook', 'js', $kwbot1$// Bot từ khoá: mở đoạn chat với khách, đọc lại tin cuối, gửi chữ rồi ảnh, kiểm tin đã đi. Chỉ bộ chạy bot của app gọi.
// input: { uid, render(name) => chữ, files: [đường dẫn ảnh], questionText, replyWhenStaffAnswered, botTexts: [chữ bot vừa gửi], botImages: số ảnh bot vừa gửi }
// vars.phase cho biết đang ở đâu khi bị ngắt: opening | ready | text_commit | text_done | image_commit | done. Từ *_commit trở đi có thể đã gửi.
// Trả { outcome: 'sent'|'partial'|'failed'|'unknown'|'staff_answered', reason, customerName, steps, route }.
vars.phase = 'opening'
const result = { outcome: 'failed', reason: null, customerName: null, steps: [], route: { accepted: false, continueClicks: 0 } }
// App đọc vars.result khi block bị ngắt giữa chừng.
vars.result = result
const finish = (outcome, reason) => { result.outcome = outcome; result.reason = reason || null; return result }

const readState = async () => await page.evaluate(`
  const own = /^(Bạn|You)$/;
  const main = document.querySelector('[role="main"]') || document.body;
  const rows = [];
  for (const node of main.querySelectorAll('div[aria-label]')) {
    if (node.getAttribute('role')) continue;
    const label = (node.getAttribute('aria-label') || '').normalize('NFC');
    const match = label.match(/^Lúc ([^,]*(?:, \\d{4})?), ([^:]+?)(?:: ([\\s\\S]*))?$/) || label.match(/^At ([^:]*:\\d\\d[^,]*), ([^:,]+?)(?:: ([\\s\\S]*))?$/);
    if (!match) continue;
    rows.push({ label: label.slice(0, 300), own: own.test(match[2].trim()), from: match[2].trim(), text: match[3] === undefined ? null : match[3].replace(/\\s+/g, ' ').trim().slice(0, 300) });
  }
  // Chữ trạng thái dưới tin cuối của mình. Bỏ mọi chữ trùng nguyên nội dung một tin (khách nhắn "Đã gửi 500k" không phải trạng thái).
  const bodies = new Set(rows.map(row => row.text).filter(Boolean));
  const status = [];
  for (const node of main.querySelectorAll('span, div, img')) {
    // Khách đã xem thì Messenger thay chữ bằng ảnh đại diện nhỏ có nhãn "… đã xem".
    const hint = (node.tagName === 'IMG' ? node.getAttribute('alt') : node.getAttribute('title')) || '';
    if (hint && hint.length < 120 && /(đã xem|seen by|seen at)/i.test(hint.normalize('NFC'))) { status.push('ok'); continue; }
    if (node.childElementCount !== 0) continue;
    const text = (node.textContent || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
    if (!text || text.length > 60 || bodies.has(text)) continue;
    if (/^(Đã gửi|Đã nhận|Đã xem|Sent|Delivered|Seen)( (\\d|vài|một|vừa|lúc|bởi|just|a |an |at |by ).*)?$/.test(text)) status.push('ok');
    else if (/^(Đang gửi|Sending)/.test(text)) status.push('sending');
    else if (/^(Không gửi được|Không thể gửi|Couldn't send|Couldn’t send)/.test(text)) status.push('failed');
  }
  let box = null;
  for (const node of document.querySelectorAll('[role="textbox"][contenteditable="true"]')) {
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      // Emoji trong ô nhập có thể là ảnh có nhãn: tính cả nhãn, để câu chỉ có emoji không bị coi là ô trống.
      const emoji = Array.from(node.querySelectorAll('img')).map(img => img.getAttribute('alt') || '').join('');
      box = { label: (node.getAttribute('aria-label') || '').normalize('NFC'), text: ((node.innerText || '') + emoji).trim() };
      break;
    }
  }
  return { href: location.href, page: document.cookie.includes('i_user='), loggedIn: document.cookie.includes('c_user='), rows: rows.slice(-60), status, box };
`)
const squash = value => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim()
const letters = value => squash(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 60)
const threadOf = href => { const match = String(href || '').match(/\/messages\/(?:e2ee\/)?t\/(\d+)/); return match ? match[1] : null }
const sameText = (a, b) => { const x = squash(a).slice(0, 80); const y = squash(b).slice(0, 80); return x !== '' && x === y }
const visible = async xpath => await page.evaluate(`
  const found = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
  for (let i = 0; i < found.snapshotLength; i += 1) {
    const node = found.snapshotItem(i);
    if (!node || node.nodeType !== 1) continue;
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return true;
  }
  return false;
`, xpath).catch(() => false)

const box = await helpers.element('fb_messenger_textbox')
const continueButton = await helpers.element('FbMessengerContinueButton')
const acceptButton = await helpers.element('FbMessengerAcceptRequestButton')
const restoreClose = await helpers.element('FbMessengerRestoreDialogClose')
const restoreSkip = await helpers.element('FbMessengerRestoreDialogSkip')
const limitNotice = await helpers.element('FbMessengerWaitingLimitNotice')
const cannotAccessNotice = await helpers.element('FbMessengerCannotAccessChatNotice')
const friendsOnlyNotice = await helpers.element('FbMessengerFriendsOnlyNotice')

await page.navigate('https://www.facebook.com/messages/t/' + encodeURIComponent(String(input.uid)))

let ready = null
let lastContinueAt = 0
const openedAt = Date.now()
while (Date.now() - openedAt < 30000) {
  if (signal.aborted) throw new Error('Block bị huỷ')
  const now = await readState().catch(() => null)
  if (now && now.box) { ready = now; break }
  if (await visible(restoreClose)) {
    await page.click(restoreClose)
    await helpers.sleep(1500, signal)
    if (await visible(restoreSkip)) { await page.click(restoreSkip); await helpers.sleep(1500, signal) }
  } else if (!result.route.accepted && await visible(acceptButton)) {
    await page.click(acceptButton)
    result.route.accepted = true
    await helpers.sleep(1000, signal)
  } else if (result.route.continueClicks < 3 && Date.now() - lastContinueAt >= 4000 && await visible(continueButton)) {
    await page.click(continueButton)
    result.route.continueClicks += 1
    lastContinueAt = Date.now()
  }
  await helpers.sleep(500, signal)
}
if (!ready) {
  if (await visible(limitNotice)) return finish('failed', 'request_limit')
  if (await visible(cannotAccessNotice)) return finish('failed', 'recipient_cannot_access')
  if (await visible(friendsOnlyNotice)) return finish('failed', 'friends_only')
  const last = await readState().catch(() => null)
  if (!last || !/\/messages\//.test(last.href) || (result.route.continueClicks > 0 && await visible(continueButton))) return finish('failed', 'conversation_unavailable')
  return finish('failed', 'no_textbox')
}
if (ready.page || !ready.loggedIn) return finish('failed', 'conversation_unavailable')

// Tin cũ hiện sau ô nhập một lúc: chờ tới khi thấy tin khách hỏi (tối đa 6 giây).
const isQuestion = row => !row.own && (sameText(row.text, input.questionText) || (letters(row.text) !== '' && letters(row.text) === letters(input.questionText)))
const historyAt = Date.now()
while (!ready.rows.some(isQuestion) && Date.now() - historyAt < 6000) {
  await helpers.sleep(500, signal)
  ready = (await readState().catch(() => null)) || ready
}
// Phải chắc đang ở đúng đoạn chat của khách: địa chỉ mang UID khách, hoặc (Messenger đã chuyển sang mã đoạn chat khác) thấy đúng tin khách vừa hỏi.
const thread = threadOf(ready.href)
if (thread === null || (thread !== String(input.uid) && !ready.rows.some(isQuestion))) return finish('failed', 'conversation_unavailable')
const customerRow = ready.rows.slice().reverse().find(row => !row.own)
const named = ready.box && ready.box.label.match(/^(?:Viết cho|Nhắn tin cho|Write to|Message)\s+(.+)$/i)
result.customerName = named ? named[1].trim().slice(0, 200) : (customerRow ? customerRow.from.slice(0, 200) : null)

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

// Đã có thêm tin của mình sau lần đọc trước hay chưa, và tin đó đã đi chưa.
const progress = (before, after) => {
  const ownBefore = before.rows.filter(row => row.own).length
  const ownAfter = after.rows.filter(row => row.own).length
  const lastLabel = before.rows.length ? before.rows[before.rows.length - 1].label : null
  let tail = 0
  if (lastLabel !== null) {
    let at = -1
    after.rows.forEach((row, index) => { if (row.label === lastLabel) at = index })
    if (at >= 0) tail = after.rows.slice(at + 1).filter(row => row.own).length
  }
  const appeared = Math.max(ownAfter - ownBefore, tail) > 0
  const lastRow = after.rows[after.rows.length - 1]
  const answeredAfter = appeared && lastRow && !lastRow.own
  const lastStatus = after.status.length ? after.status[after.status.length - 1] : null
  const failures = state => state.status.filter(item => item === 'failed').length
  return { appeared, failed: failures(after) > failures(before), sent: appeared && (answeredAfter || lastStatus === 'ok') }
}
const confirm = async (before, timeoutMs) => {
  const startedAt = Date.now()
  let last = null
  let sentReads = 0
  while (Date.now() - startedAt < timeoutMs) {
    await helpers.sleep(700, signal)
    const after = await readState().catch(() => null)
    if (!after) continue
    last = { after, ...progress(before, after) }
    if (last.failed) break
    // Hai lần đọc liền đều thấy "Đã gửi": lúc tin vừa hiện, chữ trạng thái của tin trước có thể còn trên trang.
    sentReads = last.sent ? sentReads + 1 : 0
    if (sentReads >= 2) break
  }
  return last
}
const guard = async () => {
  const now = await readState()
  return now.page || !now.loggedIn || !now.box || threadOf(now.href) !== thread ? null : now
}

let textStatus = null
if (text) {
  await page.click(box)
  await helpers.sleep(300, signal)
  await page.fill(box, text)
  await helpers.sleep(800, signal)
  let before = await guard()
  if (before && !before.box.text) {
    await page.fill(box, text)
    await helpers.sleep(1200, signal)
    before = await guard()
  }
  if (!before || !before.box.text) {
    // Không để lại bản nháp trong đoạn chat đang mở.
    await page.fill(box, '').catch(() => {})
    result.steps.push({ kind: 'text', status: 'failed', text })
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish('failed', before ? 'no_textbox' : 'conversation_unavailable')
  }
  vars.phase = 'text_commit'
  await page.press('Enter')
  const check = await confirm(before, 20000)
  if (check && check.failed) textStatus = 'failed'
  else if (check && check.sent) textStatus = 'sent'
  else if (check && !check.appeared && check.after.box && (sameText(check.after.box.text, text) || sameText(check.after.box.text, before.box.text))) {
    // Chữ còn nguyên trong ô nhập: Enter không gửi đi. Xoá chữ để không để lại bản nháp.
    textStatus = 'failed'
    await page.fill(box, '').catch(() => {})
  } else textStatus = 'unknown'
  result.steps.push({ kind: 'text', status: textStatus, text })
  vars.phase = 'text_done'
  if (textStatus !== 'sent') {
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    if (textStatus === 'unknown') return finish('unknown', 'send_unknown')
    return finish('failed', await visible(limitNotice) ? 'request_limit' : 'send_failed')
  }
}

if (files.length > 0) {
  const before = await guard()
  if (!before) {
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish(textStatus === 'sent' ? 'partial' : 'failed', 'conversation_unavailable')
  }
  const dropped = await page.dropFile(box, files)
  const count = Number(dropped && dropped.fileCount) || 0
  if (count === 0) {
    files.forEach(() => result.steps.push({ kind: 'image', status: 'failed' }))
    return finish(textStatus === 'sent' ? 'partial' : 'failed', 'media_failed')
  }
  await helpers.sleep(Math.max(3000, count * 1500), signal)
  // Trả lời chỉ có ảnh thì ô nhập chưa được chọn (cú bấm giả lập không đặt con trỏ): Enter phải vào đúng ô nhập.
  await page.evaluate(`
    for (const node of document.querySelectorAll('[role="textbox"][contenteditable="true"]')) {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) { node.focus(); return true; }
    }
    return false;
  `)
  await helpers.sleep(300, signal)
  vars.phase = 'image_commit'
  await page.press('Enter')
  const check = await confirm(before, 45000)
  const status = check && check.failed ? 'failed' : check && check.sent ? 'sent' : 'unknown'
  files.forEach((_file, index) => result.steps.push({ kind: 'image', status: index < count ? status : 'failed' }))
  vars.phase = 'done'
  if (status === 'unknown') return finish('unknown', 'send_unknown')
  if (status === 'failed') return finish(textStatus === 'sent' ? 'partial' : 'failed', await visible(limitNotice) ? 'request_limit' : 'send_failed')
  if (count < files.length) return finish('partial', 'media_failed')
}
vars.phase = 'done'
return finish('sent', null)
$kwbot1$, '[{"name":"uid","type":"string","label":"UID khách","required":true}]'::jsonb, '[{"name":"outcome","type":"string","label":"Kết quả"},{"name":"reason","type":"string","label":"Lý do"}]'::jsonb, '{}'::jsonb, true, 1, 1);

DO $postflight$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(t.name, ', ') INTO v_bad FROM (VALUES ('[bot] fb_messenger_listen', '4fa65e389704d4ee0e0ccfc9b42bdcab'), ('[bot] fb_messenger_reply', '614996ddd9497de91c19441f69c017de')) AS t(name, code_md5)
  WHERE NOT EXISTS (SELECT 1 FROM public.auto_blocks b WHERE b.name = t.name AND md5(b.code) = t.code_md5);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 postflight blocks: %', v_bad; END IF;
END
$postflight$;

COMMIT;
