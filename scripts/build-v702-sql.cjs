#!/usr/bin/env node
// Sinh migration V702 (01/12/2026; câu 17235 của bộ kiểm lỗi, anh chốt "sau 3 giây rồi sau 10 giây"; docs/ENGINE_V2_FACEBOOK_SHARE_PICKER_RETRY_V702.md).
// Block "[engine] fb_select_native_share_group" (2920; bộ cũ 2835 không đổi), chỉ đoạn mở hộp chọn nhóm của chiến dịch đăng nhóm bật "chia sẻ bài
// nguồn" (workflow 321):
//   - trước: bấm Chia sẻ → "Chia sẻ lên nhóm" một lần rồi chờ ô tìm nhóm 10 giây; hộp chia sẻ tự đóng (9/9 ảnh + DOM) thì FB44, đóng data, cộng chuỗi;
//   - nay: hộp chia sẻ đóng thì nghỉ 3 giây, mở lại bài nguồn làm lại; lần nữa thì nghỉ 10 giây; tối đa 3 lần. Cả 3 lần đóng, hay hộp vẫn mở mà không
//     có ô tìm: đúng câu lỗi như trước. Chưa gửi gì ở bước này nên không đăng trùng. Kết quả bước ghi pickerRetries khi có lần phải làm lại.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), có hiệu lực mọi bản app chạy engine (block đọc từ DB mỗi lượt). Block này không có dòng
// danh mục bước nên không có md5 đã duyệt phải đổi. Code block không ghi số migration.
//   node scripts/build-v702-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v702-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v702_engine_facebook_share_picker_retry'
const ROLLBACK_NAME = 'rollback_v702_engine_facebook_share_picker_retry'
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v702-live-20261201.json'), 'utf8'))
const FRAGMENT = fs.readFileSync(path.join(ROOT, 'scripts/engine-v2-facebook/v702-share-picker.fragment.js'), 'utf8').replace(/\n+$/, '\n')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const BLOCK = { id: LIVE.block.id, name: LIVE.block.name }
const SOURCE = LIVE.source
const OLD_CODE = LIVE.block.code
const OLD_MD5 = md5(OLD_CODE)
if (OLD_MD5 !== LIVE.block.md5) throw new Error(`Fixture: md5 code ${OLD_MD5} khác md5 đã đọc ${LIVE.block.md5}`)
if (LIVE.steps !== 0 || LIVE.copy.source_block_id !== SOURCE.id || JSON.stringify(LIVE.workflows) !== '[321]') throw new Error('Fixture: block 2920 khác bản đã đọc')

const EDITS = [
  {
    why: 'mở hộp chọn nhóm: hộp chia sẻ tự đóng thì làm lại, tối đa 3 lần',
    from: 'await page.navigate(vars.groupShareSourceUrl);\n'
      + 'await helpers.sleep(stepMs + 2000, signal);\n'
      + 'await page.waitForSelector(shareXPath, { timeout: 10000 });\n'
      + 'await clickUnique(shareXPath);\n'
      + 'await helpers.sleep(stepMs + 2000, signal);\n'
      + 'await page.waitForSelector(toGroupXPath, { timeout: 10000 });\n'
      + 'await clickUnique(toGroupXPath);\n'
      + 'await page.waitForSelector(searchXPath, { timeout: 10000 });\n'
      + 'signal.throwIfAborted();\n',
    to: FRAGMENT
  },
  {
    why: 'ghi các lần làm lại vào kết quả bước (chọn được nhóm)',
    from: '  return { selected: true, groupName: target.name };\n',
    to: '  return { selected: true, groupName: target.name, ...(pickerRetries.length ? { pickerRetries } : {}) };\n'
  },
  {
    why: 'ghi các lần làm lại vào kết quả bước (không tìm thấy nhóm)',
    from: "return { selected: false, actionResult: { actionCode: 'fb_post_group',\n",
    to: "return { selected: false, ...(pickerRetries.length ? { pickerRetries } : {}), actionResult: { actionCode: 'fb_post_group',\n"
  }
]

let code = OLD_CODE
for (const edit of EDITS) {
  const count = code.split(edit.from).length - 1
  if (count !== 1) throw new Error(`Sửa "${edit.why}": tìm thấy ${count} chỗ, cần đúng 1`)
  code = code.replace(edit.from, () => edit.to)
}
const NEW_CODE = code
const NEW_MD5 = md5(NEW_CODE)
let back = NEW_CODE
for (const edit of [...EDITS].reverse()) {
  if (back.split(edit.to).length - 1 !== 1) throw new Error(`Gỡ "${edit.why}": đoạn mới không xuất hiện đúng một lần`)
  back = back.replace(edit.to, () => edit.from)
}
if (back !== OLD_CODE) throw new Error('Gỡ các chỗ sửa không ra đúng code cũ')
try {
  new Function('page', 'helpers', 'vars', 'input', 'signal', `return (async () => {\n${NEW_CODE}\n})`)
} catch (error) {
  throw new Error(`Code block mới không hợp lệ: ${error.message}`)
}
for (const match of NEW_CODE.matchAll(/page\.evaluate\(`([\s\S]*?)`/g)) {
  if (match[1].includes('${') || match[1].includes('\\')) throw new Error('Script trong trang có ${ hoặc dấu \\ (template literal nuốt mất)')
}
if (/v702/i.test(NEW_CODE)) throw new Error('Code block không được ghi số migration')

const lit = value => `'${String(value).replace(/'/g, "''")}'`
const TAG = '$v702$'
if (EDITS.some(e => e.from.includes(TAG) || e.to.includes(TAG))) throw new Error('Đoạn sửa chứa thẻ dollar-quote')
const quote = text => `${TAG}${text}${TAG}`
const nested = (pairs, base) => pairs.reduce((sql, [a, b]) => `replace(\n    ${sql},\n    ${quote(a)},\n    ${quote(b)})`, base)
const forward = nested(EDITS.map(e => [e.from, e.to]), 'code')
const backward = nested([...EDITS].reverse().map(e => [e.to, e.from]), 'code')

const migration = `-- V702: engine v2 Facebook, block "${BLOCK.name}" (${BLOCK.id}): hộp chia sẻ tự đóng mà hộp chọn nhóm không mở thì làm lại, tối đa 3 lần
-- (nghỉ 3 giây rồi 10 giây; câu 17235 của bộ kiểm lỗi, 01/12/2026). Chưa gửi gì ở bước này nên không đăng trùng; cả 3 lần hỏng thì câu lỗi như cũ (FB44).
-- Chỉ sửa code block engine; bộ cũ (block ${SOURCE.id}), element, chính sách không đổi. SINH TỪ scripts/build-v702-sql.cjs, không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v702_%') THEN
      RAISE EXCEPTION 'V702 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
   WHERE b.id = ${BLOCK.id} AND b.name = ${lit(BLOCK.name)} AND c.source_block_id = ${SOURCE.id} AND md5(b.code) = '${OLD_MD5}';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V702: block ${BLOCK.id} không còn đúng bản đã đọc (md5 ${OLD_MD5}), đọc lại và sinh lại'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id}) THEN
    RAISE EXCEPTION 'V702: block ${BLOCK.id} đã có dòng danh mục bước, đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${SOURCE.id} AND md5(code) = '${SOURCE.md5}') THEN
    RAISE EXCEPTION 'V702: block bộ cũ ${SOURCE.id} khác bản đã đọc';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = ${forward}
 WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V702 postflight: code block ${BLOCK.id} không phải bản mới (md5 ${NEW_MD5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${SOURCE.id} AND md5(code) = '${SOURCE.md5}') THEN
    RAISE EXCEPTION 'V702 postflight: block bộ cũ ${SOURCE.id} đã đổi (không được đụng bộ cũ)';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V702: trả block "${BLOCK.name}" (${BLOCK.id}) về bản trước V702. Chỉ chạy khi block đang đúng bản V702 (đã ai sửa sau V702 thì dừng, không
-- ghi đè). SINH TỪ scripts/build-v702-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V702: block ${BLOCK.id} không phải bản V702 (md5 ${NEW_MD5}), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = ${backward}
 WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V702 postflight: code block ${BLOCK.id} chưa về bản trước V702';
  END IF;
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, LIVE, BLOCK, SOURCE, EDITS, OLD_CODE, NEW_CODE, OLD_MD5, NEW_MD5, migration, rollback }
if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) throw new Error(`${file} khác bộ sinh`)
    console.log('Khớp bộ sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    console.log(`V702: block ${BLOCK.id} ${OLD_MD5} → ${NEW_MD5}; migration ${md5(migration)} (${Buffer.byteLength(migration)} byte), bản gỡ ${md5(rollback)}`)
  }
}
