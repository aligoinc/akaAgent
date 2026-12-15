// V799 (15/12/2026). Dựng trên V796 (đang chạy trên production từ 16:53 VN 15/12) ở khối 2885. Chỉ dữ liệu. Anh chốt 15/12: "chuyển mã đó lên bước
// tìm đầu và cái này sẽ có 1 checkbox để cho khách tích chọn xem có cho gửi người cùng tên ko".
// Tới V796, ô tìm kiếm ra từ 2 người trùng nguyên tên mà không xác định được ai là khách (không có số của mã cuộc trò chuyện, quá 6 người, không
// ai khớp) thì khối bấm người ĐẦU TIÊN và gửi; mã trùng tên FB61 chỉ xét ở bước chọn dòng phía sau, nơi gần như không còn gặp trùng tên (0 lượt
// từ V795). Số đo 20 phút đầu sau V796: 34 / 171 lượt gặp trùng tên ở ô tìm kiếm, 33 lượt vẫn gửi cho người đầu.
// V799: chiến dịch có ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" (extra_settings.pageInboxSendSameName), app đưa vào lượt bằng biến
// `pageInboxSendSameName` (true / false).
// - false (không tích): ở cả ba lần tìm (tên đầy đủ, tên rút gọn, sau khi tải lại hộp thư), từ 2 người đang hiện trùng nguyên tên mà không xác
//   định được ai là khách thì không bấm ai, không gõ, không gửi; trả thẳng mã FB61 có sẵn (câu, chính sách không đổi). Xác định được nhờ số của
//   khách (V796) thì vẫn bấm đúng người và gửi. Tên rút gọn / sau tải lại trước đây ra FB23 ở trường hợp này, nay ra FB61.
// - true (tích): y như V796.
// - không có biến (bản app chưa có ô): theo LEGACY_SENDS bên dưới. Anh chốt 15/12/2026: cách 2, bản app cũ giữ như cũ (LEGACY_SENDS = true).
// Bước chọn dòng (FB61 khi còn từ 2 dòng Messenger trùng tên) không đổi.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, NEW_MD5: OLD_MD5, BLOCK: base } = require('./build-v796-sql.cjs')
const BLOCK = { ...base, oldMd5: OLD_MD5 }
const NAME = 'migration_v799_facebook_page_inbox_same_name_stop'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(OLD_MD5, 'f30be95b7623693a23012d2d4c56af81')

// Bản app chưa có ô chọn không đưa biến vào lượt. true: các máy đó chạy y như V796 (bấm người đầu) tới khi cập nhật app. false: chặn ngay ở mọi
// bản app (khoảng 1/5 lượt đang gửi được thành chưa gửi, và máy bản cũ chưa có ô để bật lại).
const LEGACY_SENDS = true

const blockedRule = LEGACY_SENDS
  ? String.raw`  // Bản app chưa có ô này không đưa biến: chạy như trước.
  const sameNameBlocked = vars.pageInboxSendSameName === false`
  : String.raw`  // Bản app chưa có ô này không đưa biến: coi như không tích.
  const sameNameBlocked = vars.pageInboxSendSameName !== true`

const edits = [
  // Trong trang: chiến dịch không cho gửi người trùng tên thì từ 2 người đúng nguyên tên đang hiện là không bấm ai (sau nhánh bấm theo mã người,
  // nên đã biết người nào là khách thì vẫn bấm). Lần "không chọn ai khi trùng tên" của tên rút gọn / sau tải lại trả thêm số người để ghi số đo.
  [String.raw`      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {`,
   String.raw`      // Chiến dịch không cho gửi người trùng tên: từ hai người đúng nguyên tên mà chưa biết ai là khách thì không chọn ai.
      if (payload.stopSameName && same.length >= 2) return { ok: false, found: false, ambiguous: true, people: same.length, count: items.length, itemBefore, noResultText };
      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {`],
  [String.raw`        if (people.length === 0 || people.some(el => el !== person(match))) return { ok: false, found: false, ambiguous: true, count: items.length, itemBefore, noResultText };`,
   String.raw`        if (people.length === 0 || people.some(el => el !== person(match))) return { ok: false, found: false, ambiguous: true, people: same.length, count: items.length, itemBefore, noResultText };`],
  // Lần tìm đầu: chiến dịch không cho gửi người trùng tên thì không bấm người đầu khi có từ 2 người trùng nguyên tên.
  [String.raw`  const knownPerson = customerThread
    ? await resolveSameName('search', await dom('clickExactSearchResult', { ...searchQuery, listSameName: true }).catch(() => null))
    : ''
  let searchResult = await dom('clickExactSearchResult', knownPerson ? { ...searchQuery, personUid: knownPerson } : searchQuery)`,
   String.raw`  // Ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" của chiến dịch, app đưa vào lượt (true / false). Không tích: ô tìm kiếm ra từ 2 người
  // trùng nguyên tên mà không xác định được ai là khách thì không bấm ai, không gửi. Tích: bấm người đầu như trước.
${blockedRule}
  const knownPerson = customerThread
    ? await resolveSameName('search', await dom('clickExactSearchResult', { ...searchQuery, listSameName: true }).catch(() => null))
    : ''
  let searchResult = await dom('clickExactSearchResult',
    { ...searchQuery, ...(knownPerson ? { personUid: knownPerson } : {}), ...(sameNameBlocked ? { stopSameName: true } : {}) })`],
  // Trước khi báo "không tìm thấy khách": lần tìm cuối cùng ra nhiều người trùng tên mà không chọn ai thì trả mã trùng tên.
  [String.raw`  if (!searchResult || searchResult.found !== true) {
    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
    throwIfCancelled()
    const sample = evidenceSample()`,
   String.raw`  // Nhiều người trùng nguyên tên mà không xác định được ai là khách, chiến dịch không cho gửi người trùng tên: không bấm ai, không đọc khung chat,
  // không gửi. Trả mã trùng tên thẳng như bước chọn dòng, không qua dấu hiệu lỗi. Chưa nhập hay gửi gì.
  if (sameNameBlocked && searchResult && searchResult.found !== true && searchResult.ambiguous === true && Number(searchResult.people) >= 2) {
    const stopStage = searchExtra.searchReload ? 'reload' : searchExtra.searchRetry ? 'retry' : 'search'
    const sameNameInfo = searchExtra.sameName = searchExtra.sameName || {}
    const stopInfo = sameNameInfo[stopStage] = sameNameInfo[stopStage] || { people: Number(searchResult.people) || 0 }
    stopInfo.stopped = true
    const sameNameMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    // Ảnh phải thấy những người trùng tên ở ô tìm kiếm: giữ ô tìm kiếm. Lượt sau tự xoá ô này trước khi tìm.
    searchNeedsCleanup = false
    return {
      ...evidenceSample(), error: sameNameMessage, reason: 'duplicate_name', customerName, customerPsid, ...searchExtra,
      actionResult: {
        actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_inbox_duplicate_name',
        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: sameNameMessage,
        data: { source: 'fb_send_page_inbox_message', reason: 'duplicate_name', stage: stopStage, sameName: sameNameInfo }
      }
    }
  }
  if (!searchResult || searchResult.found !== true) {
    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
    throwIfCancelled()
    const sample = evidenceSample()`]
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v799$'))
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
    `replace(${expr},\n$v799$${from}$v799$,\n$v799$${to}$v799$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V799. Sinh bằng scripts/build-v799-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema. Dựng trên V796.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v799\\_%') THEN
      RAISE EXCEPTION 'V799 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V799: block hoặc bước đã thay đổi (cần V796 trước)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code='err_fb_page_inbox_duplicate_name' AND public_code='FB61' AND is_active AND NOT is_delete)
    THEN RAISE EXCEPTION 'V799: thiếu mã trùng tên FB61 (V776)'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V799: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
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
  console.log('V799', NEW_MD5, md5(migration), md5(rollback), 'LEGACY_SENDS=' + LEGACY_SENDS)
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, LEGACY_SENDS, edits, migration, rollback }
