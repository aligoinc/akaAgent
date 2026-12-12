// Inbox Page, 12/12/2026. Khối 2885 trên akachat trùng từng byte với bản V690 (đã gỡ V709).
// Chỉ sửa vùng xác minh, checksum bước 20 và câu cho khách. Không thay cách bắt mã qua facebook.error_signs.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { OLD_CODE, BLOCK, STEP } = require('./build-v709-sql.cjs')
const NAME = 'migration_v767_facebook_page_inbox_recipient'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(md5(OLD_CODE), '060031f3fb3c622b00db614169865a56')

const start = OLD_CODE.indexOf('  await helpers.sleep(stepMs + 4000, signal)\n\n  const headerMatchesCustomer')
const end = OLD_CODE.indexOf("  if (typeof helpers.prepareCampaignContent === 'function') {", start)
assert.ok(start > 0 && end > start)
const edits = [
  [`    function firstVisible(selector) {
      return all(selector).find(el => {
        if (!el.isConnected || typeof el.getClientRects !== 'function' || el.getClientRects().length === 0) return false;
        const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
        const style = win.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      }) || null;
    }`,
  String.raw`    function isVisible(el) {
      if (!el.isConnected || typeof el.getClientRects !== 'function' || el.getClientRects().length === 0) return false;
      const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      const style = win.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    }

    function firstVisible(selector) {
      return all(selector).find(isVisible) || null;
    }

    function readHeader(selector) {
      const names = all(selector).filter(isVisible);
      const loading = !!firstVisible("//*[@data-pagelet='BizInboxDetailSectionWrapper']//*[@role='progressbar' or @aria-busy='true']");
      const text = names.length === 1 ? String(names[0].innerText || '').replace(/\\s+/g, ' ').trim() : '';
      return { ok: !!text, text, loading, ambiguous: names.length > 1 };
    }

    function changedHeader() {
      const current = readHeader(payload.headerSelector);
      return current.ok && !current.loading && current.text === payload.expectedName ? null : { changed: current };
    }`],
  // Cùng một lần đọc tiêu đề và vùng tải. Vòng tải danh sách khách bên trái không liên quan.
  [`    if (action === 'readText') {
      const el = first(payload.selector);
      return { ok: !!el, text: el ? String(el.innerText || el.textContent || '').trim() : '' };
    }`,
  `    if (action === 'readText') return readHeader(payload.selector);`],
  // Kiểm ngay tại chỗ thao tác. Chỉ đọc lại, không mở lại hoặc nhập lại khi đã đổi hội thoại.
  [`    if (action === 'setMessageText') {`,
  `    if (action === 'setMessageText' || action === 'firstAvailableInputSelector' || action === 'clickSend') {
      const changed = changedHeader();
      if (changed) return changed;
    }

    if (action === 'setMessageText') {`],
  [`      await sleep(500);
      doc.execCommand('selectAll', false, null);`,
  `      await sleep(500);
      const changed = changedHeader();
      if (changed) return changed;
      if (!el.isConnected) return { found: false };
      doc.execCommand('selectAll', false, null);`],
  [`      await deleteContent(el);
      dispatchPaste(el, payload.text || '');`,
  `      const cleared = await deleteContent(el);
      if (cleared !== true) return cleared;
      const changed = changedHeader();
      if (changed) return changed;
      if (!el.isConnected) return { found: false };
      dispatchPaste(el, payload.text || '');`],
  [OLD_CODE.slice(start, end),
  `  // Một hạn từ khi đã xóa ô tìm kiếm. Chỉ đọc, không bấm lại kết quả hoặc mở lại trang.
  const started = Date.now()
  const deadline = started + 15000
  const headerCheck = { elapsedMs: 0, reads: 0, state: 'empty', loading: false, recovered: false }
  vars.pageInboxHeaderCheck = headerCheck
  let next = started + stepMs + 4000
  let openedName = ''
  let verified = false
  function recordHeader(header) {
    openedName = header && header.ok === true ? normalizeInboxName(header.text) : ''
    const generic = /^(messenger user|facebook user|người dùng facebook)$/i.test(openedName)
    headerCheck.loading = !!(header && header.loading)
    headerCheck.state = header && header.ambiguous ? 'ambiguous' : !openedName ? 'empty' : generic ? 'generic'
      : isSameInboxName(openedName, customerName) ? 'match' : 'different'
  }
  while (Date.now() < deadline) {
    throwIfCancelled()
    const delay = Math.min(next, deadline) - Date.now()
    if (delay > 0) await helpers.sleep(delay, signal)
    throwIfCancelled()
    if (Date.now() >= deadline || next >= deadline) break
    const header = await dom('readText', { selector: headerNameXpath })
    throwIfCancelled()
    headerCheck.reads++
    const now = Date.now()
    if (now > deadline) break
    recordHeader(header)
    if (!headerCheck.loading) {
      if (headerCheck.state === 'match') {
        verified = true
        break
      }
      if (headerCheck.state === 'different' && headerCheck.reads >= 2) break
    }
    // Giữ hai khoảng chờ cũ. Chừa 50 ms cho lần đọc cuối, bỏ mốc bị trễ.
    next = headerCheck.reads === 1 ? now + stepMs + 1000
      : now >= deadline - 50 ? deadline : Math.min(now + 1000, deadline - 50)
  }
  throwIfCancelled()
  headerCheck.elapsedMs = Date.now() - started
  headerCheck.recovered = verified && headerCheck.reads > 2
  function stopUnverified(changed) {
    if (changed) {
      recordHeader(changed)
      if (headerCheck.loading) throw new Error('Hội thoại đang tải lại trước khi gửi')
    }
    if (headerCheck.state === 'ambiguous') throw new Error('Hội thoại đang hiển thị nhiều tên')
    if (!openedName || headerCheck.state === 'match') {
      if (changed) throw new Error('Không đọc được tên khách trong inbox page để xác minh người nhận')
      throw new Error(headerCheck.loading ? 'Hội thoại chưa tải xong sau 15 giây' : 'Không xác minh được người nhận sau 15 giây')
    }
    return {
      error: 'Không tìm thấy đúng khách hàng trong inbox page',
      reason: 'wrong_conversation',
      customerName,
      customerPsid,
      openedName,
      headerCheck
    }
  }
  if (!verified) return stopUnverified()

  function guardedDom(action, payload) {
    throwIfCancelled()
    return dom(action, { ...payload, headerSelector: headerNameXpath, expectedName: normalizeInboxName(customerName) })
  }

`],
  ["const typed = await dom('setMessageText'", "const typed = await guardedDom('setMessageText'"],
  ["  if (!typed || typed.found !== true) {",
  `  throwIfCancelled()
  if (typed && typed.changed) return stopUnverified(typed.changed)
  if (!typed || typed.found !== true) {`],
  ["const inputSelector = await dom('firstAvailableInputSelector'", "const inputSelector = await guardedDom('firstAvailableInputSelector'"],
  ['    const dropSelector = String(inputSelector.selector || messageInputXpath)',
  `    throwIfCancelled()
    if (inputSelector && inputSelector.changed) return stopUnverified(inputSelector.changed)
    const dropSelector = String(inputSelector.selector || messageInputXpath)`],
  ["  const sent = await dom('clickSend', { selector: sendButtonXpath })",
  `  const sent = await guardedDom('clickSend', { selector: sendButtonXpath })
  if (sent && sent.changed) return stopUnverified(sent.changed)`],
  ['return { ok: true, customerName, customerPsid, imageCount: images.length }',
    'return { ok: true, customerName, customerPsid, imageCount: images.length, headerCheck }']
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần')
  return s.replace(from, () => to)
}, code)
const reverse = [...edits].reverse().map(([from, to]) => [to, from])
const NEW_CODE = apply(OLD_CODE, edits)
const NEW_MD5 = md5(NEW_CODE)
assert.equal(apply(NEW_CODE, reverse), OLD_CODE)
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)

const messages = [
  ['err_fb_page_inbox_customer_not_found', 'Không tồn tại', 'Không tìm thấy tên khách trong hộp thư Page'],
  ['err_fb_page_inbox_wrong_conversation', 'Không tìm đúng cuộc trò chuyện với khách này trên Page', 'Chưa xác minh được người nhận trên Page']
]
function sql(undo) {
  const [before, after] = undo ? [NEW_MD5, BLOCK.oldMd5] : [BLOCK.oldMd5, NEW_MD5]
  const change = (undo ? reverse : edits).reduce((expr, [from, to]) =>
    `replace(${expr},\n$v767$${from}$v767$,\n$v767$${to}$v767$)`, 'code')
  const pairs = messages.map(([key, old, title]) =>
    `('${key}', '${undo ? title : old}', '${undo ? old : title}')`).join(',\n    ')
  return `-- ${undo ? 'Gỡ ' : ''}V767. Sinh bằng scripts/build-v767-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
DECLARE
  m record;
  n integer;
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v767\\_%') THEN
      RAISE EXCEPTION 'V767 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V767: block hoặc bước đã thay đổi'; END IF;

  FOR m IN SELECT * FROM (VALUES
    ${pairs}
  ) AS t(code, old_text, new_text) LOOP
    UPDATE public.auto_error SET customer_title=m.new_text, updated_at=now()
      WHERE error_code=m.code AND is_active AND NOT is_delete AND customer_title=m.old_text;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'V767: mã lỗi % khác bản đã đọc', m.code; END IF;
    UPDATE public.auto_outcome_policies SET log_template=m.new_text, campaign_note_template=m.new_text
      WHERE error_code=m.code AND source='v559_fb_draft' AND is_active AND NOT is_delete AND action_code IS NULL
        AND campaign_action_id IS NULL AND runtime_target IS NULL
        AND log_template=m.old_text AND campaign_note_template=m.old_text;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 OR (SELECT count(*) FROM public.auto_outcome_policies WHERE error_code=m.code AND is_active AND NOT is_delete) <> 1
      OR NOT EXISTS (SELECT 1 FROM public.auto_error e JOIN public.auto_outcome_policies p USING (error_code)
        WHERE e.error_code=m.code AND e.customer_title=m.new_text AND p.is_active AND NOT p.is_delete
          AND p.log_template=m.new_text AND p.campaign_note_template=m.new_text)
      THEN RAISE EXCEPTION 'V767: chính sách % khác bản đã đọc', m.code; END IF;
  END LOOP;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V767: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name='${NAME}';
  END IF;` : ''}
END $patch$;
COMMIT;
`.replace(/\n +\n/g, '\n\n')
}

const migration = sql(false)
const rollback = sql(true)
if (require.main === module) {
  for (const [name, body] of [[NAME, migration], [ROLLBACK_NAME, rollback]]) {
    const file = path.join(__dirname, '..', 'migrations', name + '.sql')
    if (process.argv.includes('--check')) assert.equal(fs.readFileSync(file, 'utf8'), body)
    else fs.writeFileSync(file, body)
  }
  console.log('V767', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, STEP, migration, rollback, messages }
