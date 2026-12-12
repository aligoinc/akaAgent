// V771. Giữ quyết định và thao tác bấm của khối V767 đã đối chiếu akachat.
// Lưu riêng số đo tìm kiếm, không đổi searchCheck, kết quả, mã lỗi hoặc chính sách.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, BLOCK: base } = require('./build-v767-sql.cjs')
const BLOCK = { ...base, oldMd5: 'bf38ca1e679545d7d8c54108634a4c99' }
const NAME = 'migration_v771_facebook_page_inbox_observe_48h'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(md5(OLD_CODE), BLOCK.oldMd5)
const marker = 'const fb23StartMs = 1000000000000'

// Chạy cùng lần đọc mà V767 đã chọn match, trước click. Không trả chuỗi lấy từ DOM.
// shadow mô tả điều kiện V768 tại thời điểm đọc, không dự đoán lần đọc tiếp theo.
const observer = `    function measureSearch(items, selected) {
      try {
        function shown(el) {
          if (!isVisible(el) || el.closest('[aria-hidden="true"],[inert]')) return false;
          const win = el.ownerDocument.defaultView;
          for (let node = el; node; node = node.parentElement) {
            if (win.getComputedStyle(node).opacity === '0') return false;
          }
          return !win.frameElement || shown(win.frameElement);
        }
        const inputs = all(payload.observe.inputSelector);
        const containers = all("//*[@class='_7znk']");
        const fields = inputs.filter(shown);
        const roots = containers.filter(shown);
        const sameDocument = fields.length === 1 && roots.length === 1 && fields[0].ownerDocument === roots[0].ownerDocument;
        const inputMatches = fields.length === 1 && fields[0].value === stripEmoji(payload.name);
        const wanted = normalizeText(payload.name);
        const visible = items.filter(shown);
        const matches = visible.filter(el => normalizeText(el.innerText) === wanted);
        const exact = matches.length;
        const nested = matches.filter(el => el.parentElement && el.parentElement.closest('span:not([class])') &&
          matches.includes(el.parentElement.closest('span:not([class])'))).length;
        const generic = /^(messenger user|facebook user|người dùng facebook)$/i.test(wanted);
        const busy = '[role="progressbar"],[aria-busy="true"]';
        const loading = roots.some(root => root.matches(busy) || Array.from(root.querySelectorAll(busy)).some(shown));
        const empty = roots.length === 1 && /^(không tìm thấy kết quả|no results found)[.!]?$/i.test(normalizeText(roots[0].innerText));
        const shadow = !sameDocument || !inputMatches ? 'unreadable'
          : loading ? 'loading' : empty ? 'empty' : exact > 1 ? 'ambiguous'
          : !wanted ? 'unreadable' : exact === 1 ? (generic ? 'generic' : 'match')
          : visible.some(el => normalizeText(el.innerText)) ? 'different' : 'unreadable';
        return { fields: fields.length, roots: roots.length, totalFields: inputs.length, totalRoots: containers.length,
          sameDocument, inputMatches, count: items.length, visible: visible.length, exact, nested,
          selectedVisible: !!selected && matches.includes(selected), loading, empty, generic, shadow };
      } catch (_) { return null; }
    }
    if (action === 'observeSearch') return measureSearch(all(payload.selector), null);

`

const control = `${marker}
const fb23EndMs = fb23StartMs + 48 * 60 * 60 * 1000
const observing = () => Date.now() >= fb23StartMs && Date.now() < fb23EndMs
`
const beforeClick = `  const measure = observing()
  const observation = measure ? { version: 771, first: null, late: [], captureAvailable: typeof helpers.captureInboxSearchMiss === 'function' } : null
  const extra = observation ? { searchObservation: observation } : {}
  const searchArgs = { selector: searchResultXpath, name: customerName }
  if (measure) searchArgs.observe = { inputSelector: searchInputXpath }
  const searchResult = await dom('clickExactSearchResult', searchArgs)
  if (measure && searchResult && searchResult.observed) {
    observation.first = { ...searchResult.observed, elapsedMs: Date.now() - searchStarted }
  }`

const missed = `    if (measure && observing() && !(signal && signal.aborted)) {
      // V767 đã quyết định FB23. Không dùng kết quả đọc thêm để bấm hay gửi lại.
      for (const atMs of [6000, 8000, 10000]) {
        const due = searchStarted + atMs
        const delay = due - Date.now()
        if (delay <= 0) continue
        if (due >= fb23EndMs || (signal && signal.aborted)) break
        try {
          await helpers.sleep(delay, signal)
          if (!observing() || (signal && signal.aborted)) break
          const row = await dom('observeSearch', searchArgs)
          if (row) observation.late.push({ ...row, atMs, elapsedMs: Date.now() - searchStarted })
        } catch (_) { break }
      }
      if (observation.captureAvailable && observing() && !(signal && signal.aborted)) {
        try { await helpers.captureInboxSearchMiss() } catch (_) { /* không thay kết quả */ }
      }
    }
`
const insert = (anchor, prefix) => [anchor, prefix + anchor]
const edits = [
  insert("    if (action === 'clickExactSearchResult') {", observer),
  insert('      const clickResult = clickSearchResult(match);',
    '      const observed = payload.observe ? measureSearch(items, match) : null;\n'),
  ['      return { ok: clickResult.ok, found: !!match,', '      return { observed, ok: clickResult.ok, found: !!match,'],
  insert('let searchNeedsCleanup = true', control),
  insert('  await helpers.sleep(stepMs + 3000, signal)', '  const searchStarted = Date.now()\n'),
  ["  const searchResult = await dom('clickExactSearchResult', { selector: searchResultXpath, name: customerName })", beforeClick],
  ["    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid }",
    missed + "    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid, ...extra }"],
  insert('      openedName,\n      headerCheck', '      ...extra,\n'),
  ['        error: failureMessage, customerName, customerPsid,', '        error: failureMessage, customerName, customerPsid, ...extra,'],
  ...['upload_timeout', 'send_failed'].map(reason => {
    const head = "reason: '" + reason + "', customerName, customerPsid,"
    return [head, head + ' ...extra,']
  }),
  ['imageCount: images.length, headerCheck }', 'imageCount: images.length, headerCheck, ...extra }']
]
const apply = (src, changes) => changes.reduce((code, [from, to]) => {
  assert.equal(code.split(from).length, 2, 'Đoạn thay phải có đúng một bản: ' + from.slice(0, 75))
  assert.ok(!from.includes('$v771$') && !to.includes('$v771$'))
  return code.replace(from, () => to)
}, src)
const reverse = [...edits].reverse().map(([before, after]) => [after, before])
const template = apply(OLD_CODE, edits)
assert.equal(apply(template, reverse), OLD_CODE)
assert.equal(template.split(marker).length, 2)
function codeAt(startMs) {
  assert.ok(Number.isSafeInteger(startMs) && /^[0-9]{13}$/.test(String(startMs)))
  return template.replace(marker, 'const fb23StartMs = ' + startMs)
}
const templateMd5 = md5(template)
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', template)

// Cửa sổ chung do giờ DB cấp. Chuẩn hoá đúng hằng thời gian trước khi so checksum.
// Bản gỡ từ chối mọi thay đổi khác, kể cả khi checksum bước đã bị sửa theo.
function sql(undo) {
  const change = (undo ? reverse : edits).reduce((expr, [from, to]) =>
    `replace(${expr},\n$v771$${from}$v771$,\n$v771$${to}$v771$)`, 'v_code')
  return `-- ${undo ? 'Gỡ ' : ''}V771. Sinh bằng scripts/build-v771-sql.cjs. Chỉ dữ liệu, không đổi policy hoặc RPC.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
DECLARE
  v_code text;
  v_before text;
  v_after text;
  v_marker text;
BEGIN
  SELECT b.code INTO v_code
    FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
    JOIN public.auto_blocks orig ON orig.id=c.source_block_id
    WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message'
      AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c;
  v_before := md5(v_code);
  IF v_code IS NULL OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND is_active
      AND reviewed_code_md5=v_before FOR UPDATE)
    THEN RAISE EXCEPTION 'V771: block hoặc bước đã thay đổi'; END IF;
  ${undo ? `v_marker := substring(v_code from 'const fb23StartMs = [0-9]{13}');
  IF v_marker IS NULL OR md5(replace(v_code, v_marker, '${marker}')) IS DISTINCT FROM '${templateMd5}'
    THEN RAISE EXCEPTION 'V771: sai bản quan sát'; END IF;
  v_code := replace(v_code, v_marker, '${marker}');` : `IF v_before IS DISTINCT FROM '${BLOCK.oldMd5}'
    THEN RAISE EXCEPTION 'V771: sai bản V767'; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v771\\_%')
      THEN RAISE EXCEPTION 'V771 đã có trong sổ'; END IF;
  END IF;`}

  v_code := ${change};
  IF md5(v_code) IS DISTINCT FROM '${undo ? BLOCK.oldMd5 : templateMd5}'
    THEN RAISE EXCEPTION 'V771: sai checksum sau khi thay'; END IF;
  ${undo ? '' : `v_marker := 'const fb23StartMs = ' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint::text;
  v_code := replace(v_code, '${marker}', v_marker);
  IF substring(v_code from 'const fb23StartMs = [0-9]{13}') IS DISTINCT FROM v_marker
    THEN RAISE EXCEPTION 'V771: thiếu mốc thời gian'; END IF;`}
  v_after := md5(v_code);
  UPDATE public.auto_blocks SET updated_at=now(), code=v_code WHERE id=2885 AND md5(code)=v_before;
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5=v_after
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5=v_before;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)=v_after AND s.reviewed_code_md5=v_after)
    THEN RAISE EXCEPTION 'V771: hậu kiểm không khớp'; END IF;${undo ? `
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
  console.log('V771', templateMd5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, codeAt, templateMd5, BLOCK, migration, rollback }
