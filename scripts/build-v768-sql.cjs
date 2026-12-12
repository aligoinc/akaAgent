// V768. Mã nguồn V767 đã đối chiếu từng byte với khối 2885 trên akachat ngày 12/12/2026.
// Chỉ thay phần tìm kiếm, giữ bước xác minh V767 và mọi thao tác gửi.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, BLOCK: previous } = require('./build-v767-sql.cjs')
const BLOCK = { ...previous, oldMd5: 'bf38ca1e679545d7d8c54108634a4c99' }
const NAME = 'migration_v768_facebook_page_inbox_search'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(md5(OLD_CODE), BLOCK.oldMd5)

function between(start, end) {
  const from = OLD_CODE.indexOf(start)
  const to = OLD_CODE.indexOf(end, from)
  assert.ok(from >= 0 && to > from)
  return OLD_CODE.slice(from, to)
}

// Dùng chính vùng kết quả của XPath 1555. Không đọc thông báo hay vòng tải ở khung hội thoại.
const searchDom = String.raw`    if (action === 'inspectSearch' || action === 'clickExactSearchResult') {
      function shown(el) {
        if (!isVisible(el) || el.closest('[aria-hidden="true"],[inert]')) return false;
        const win = el.ownerDocument.defaultView;
        for (let node = el; node; node = node.parentElement) {
          if (win.getComputedStyle(node).opacity === '0') return false;
        }
        return !win.frameElement || shown(win.frameElement);
      }
      const fields = all(payload.inputSelector).filter(shown);
      const unknown = { state: 'unreadable', count: 0, visible: 0, exact: 0 };
      if (fields.length !== 1) return unknown;
      if (fields[0].value !== stripEmoji(payload.name)) return { ...unknown, invalidInput: true };
      const roots = all(payload.resultsRoot).filter(shown);
      if (roots.length !== 1 || roots[0].ownerDocument !== fields[0].ownerDocument) return unknown;
      const root = roots[0];
      const busy = '[role="progressbar"],[aria-busy="true"]';
      const loading = root.matches(busy) || Array.from(root.querySelectorAll(busy)).some(shown);
      const wanted = normalizeText(payload.name);
      const items = all(payload.selector).filter(el => root.contains(el));
      const visible = items.filter(shown);
      const matches = visible.filter(el => normalizeText(el.innerText) === wanted);
      const empty = /^(không tìm thấy kết quả|no results found)[.!]?$/i.test(normalizeText(root.innerText));
      const generic = /^(messenger user|facebook user|người dùng facebook)$/i.test(wanted);
      const state = loading ? 'loading' : empty ? 'empty' : matches.length > 1 ? 'ambiguous'
        : !wanted ? 'unreadable' : matches.length === 1 ? (generic ? 'generic' : 'match')
        : visible.some(el => normalizeText(el.innerText)) ? 'different' : 'unreadable';
      const info = { state, count: items.length, visible: visible.length, exact: matches.length };
      if (action !== 'clickExactSearchResult' || state !== 'match') return info;
      if (!(performance.timeOrigin + performance.now() < payload.until)) return unknown;
      return { ...info, clicked: clickSearchResult(matches[0]).ok };
    }

`

const searchLoop = `  const startedSearch = Date.now()
  const deadlineSearch = startedSearch + 10000
  const query = { selector: searchResultXpath, inputSelector: searchInputXpath, name: customerName,
    resultsRoot: "//*[@class='_7znk']", until: searched.until }
  const searchCheck = { state: 'unreadable', count: 0, visible: 0, exact: 0, reads: 0, elapsedMs: 0, foundAtMs: null }
  const recordSearch = row => {
    searchCheck.state = row.state
    searchCheck.count = row.count
    searchCheck.visible = row.visible
    searchCheck.exact = row.exact
  }
  let nextSearch = startedSearch + Math.min(9500, stepMs + 3000)
  let selected = false
  while (Date.now() < deadlineSearch) {
    throwIfCancelled()
    const delay = Math.min(nextSearch, deadlineSearch) - Date.now()
    if (delay > 0) await helpers.sleep(delay, signal)
    throwIfCancelled()
    if (Date.now() >= deadlineSearch) break
    const row = await dom('inspectSearch', query)
    throwIfCancelled()
    if (Date.now() >= deadlineSearch || !row) {
      recordSearch({ state: 'unreadable', count: 0, visible: 0, exact: 0 })
      break
    }
    searchCheck.reads++
    recordSearch(row)
    if (row.invalidInput) break
    if (row.state === 'match') {
      // Kiểm lại trong cùng lệnh DOM với cú bấm. Không bấm lần thứ hai.
      const pick = await dom('clickExactSearchResult', query)
      throwIfCancelled()
      if (pick && pick.clicked && Date.now() < deadlineSearch) {
        recordSearch(pick)
        searchCheck.foundAtMs = Date.now() - startedSearch
        selected = true
      } else {
        recordSearch(pick && pick.state !== 'match' && Date.now() < deadlineSearch
          ? pick : { state: 'unreadable', count: 0, visible: 0, exact: 0 })
      }
      break
    }
    const now = Date.now()
    nextSearch = nextSearch >= deadlineSearch - 50 ? deadlineSearch : Math.min(now + 1000, deadlineSearch - 50)
  }
  searchCheck.elapsedMs = Date.now() - startedSearch
  if (!selected) {
    throwIfCancelled()
    if (typeof helpers.captureInboxSearchMiss === 'function') {
      try { await helpers.captureInboxSearchMiss() } catch { /* thiếu ảnh không đổi kết quả */ }
    }
    throwIfCancelled()
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid, searchCheck }
  }
`
const edits = [
  [between("    if (action === 'searchTextMatches')", "    if (action === 'setSearchText')"), searchDom],
  [between("    if (action === 'clickExactSearchResult')", "    if (action === 'setMessageText'"), '    // Đã kiểm tra ô tìm và chọn đúng tên ở trên.\n\n'],
  [`      setText(el, stripEmoji(payload.text || ''));
      return { ok: true, found: true };`, `      setText(el, stripEmoji(payload.text || ''));
      return { ok: true, found: true, until: performance.timeOrigin + performance.now() + 10000 };`],
  [between('  await helpers.sleep(stepMs + 3000, signal)', '  await helpers.sleep(3000, signal)'), searchLoop],
  ['      openedName,\n      headerCheck', '      openedName,\n      searchCheck,\n      headerCheck'],
  ['imageCount: images.length, headerCheck }', 'imageCount: images.length, searchCheck, headerCheck }']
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

function sql(undo) {
  const [before, after] = undo ? [NEW_MD5, BLOCK.oldMd5] : [BLOCK.oldMd5, NEW_MD5]
  const change = (undo ? reverse : edits).reduce((expr, [from, to]) =>
    `replace(${expr},\n$v768$${from}$v768$,\n$v768$${to}$v768$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V768. Sinh bằng scripts/build-v768-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v768\\_%') THEN
      RAISE EXCEPTION 'V768 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V768: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V768: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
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
  console.log('V768', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, migration, rollback }
