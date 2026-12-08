#!/usr/bin/env node
// Sinh migration V710 (03/12/2026; anh chốt "không xác định chính xác bài của mình thì không comment, vì khách rất sợ comment nhầm", rồi "Làm bản
// sửa"; docs/ENGINE_V2_FACEBOOK_OWN_COMMENT_EXACT_V710.md). Block "[engine] fb_comment_at_position" (2851; bộ cũ 34 không đổi), chỉ nhánh
// comment "bài của mình" trong vòng comment của đăng nhóm (Comment vào post của mình, và lượt đầu của Comment tất cả):
//   - trước (V572): bấm ô bình luận của bài có mã bài vừa đăng rồi đọc mã bài trên link trang; vẫn gõ khi (1) link không đổi trong 3 giây (không
//     đọc được mã), (2) cú bấm lỗi (bấm lại ô đã đánh dấu rồi gõ, không đọc mã), (3) đang có hộp thoại cũ không có mã theo dõi (chờ 2,4 giây rồi gõ);
//   - nay: chỉ gõ khi link trang là đúng mã bài vừa đăng (chờ tối đa 6 giây), cú bấm lỗi thì bỏ qua, hộp thoại cũ phải đổi thật; đọc lại mã bài
//     ngay trước khi nhấn Enter, khác thì đóng hộp thoại và bỏ qua. Kết quả bước có ownCheck (lý do bỏ qua) / ownPostVerified để đếm.
//   - comment bài khác, comment seeding: y như trước.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), có hiệu lực mọi bản app chạy engine (block đọc từ DB mỗi lượt). Dòng danh mục bước của
// 2851 (id 6) ghi md5 mới, nếu không Desktop hạ bước comment về mức 1. Code block không ghi số migration.
//   node scripts/build-v710-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v710-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v710_engine_facebook_own_comment_exact'
const ROLLBACK_NAME = 'rollback_v710_engine_facebook_own_comment_exact'
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v710-live-20261203.json'), 'utf8'))
const V688 = require('./build-v688-sql.cjs')
const V572 = require('./build-v572-sql.cjs')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const OLD_CODE = V688.NEW_CODE
const OLD_MD5 = md5(OLD_CODE)
if (OLD_MD5 !== LIVE.block.md5) throw new Error(`Code V688 (${OLD_MD5}) khác code production đọc 03/12 (${LIVE.block.md5})`)
if (LIVE.steps.length !== 1 || LIVE.steps[0].commitLevel !== 2 || JSON.stringify(LIVE.steps[0].sendOps) !== '["press:Enter"]'
  || LIVE.steps[0].reviewedMd5 !== OLD_MD5) throw new Error('Fixture: danh mục bước của block comment khác bản đã đọc (mức 2, gửi bằng Enter)')
for (const [name, m] of Object.entries(LIVE.elementMd5)) {
  if (md5(V572.LIVE.elements[name]) !== m) throw new Error(`XPath ${name} production khác bản bài kiểm dùng (V572 fixture)`)
}
const ELEMENTS = V572.LIVE.elements

const SKIP = "{ skip: true, message: __OWN_POST_SKIP_MESSAGE"
const EDITS = [
  {
    why: 'chú thích đầu block',
    from: "const __OWN_POST_SKIP_MESSAGE = 'Chưa thấy bài vừa đăng trên trang nhóm nên bỏ qua comment vào bài của mình'\n",
    to: '// Anh chốt 03/12/2026 (khách sợ comment nhầm): bài của mình chỉ comment khi xác định chính xác đúng bài vừa đăng; không chắc thì bỏ qua.\n'
      + "const __OWN_POST_SKIP_MESSAGE = 'Chưa thấy bài vừa đăng trên trang nhóm nên bỏ qua comment vào bài của mình'\n"
  },
  {
    why: 'chờ link đổi: số lần đọc truyền vào (bài của mình chờ lâu hơn)',
    from: '// Sau cú bấm: mã bài và nhóm của link trang (Facebook đổi link ngay trong cú bấm; chờ thêm tối đa 3 giây).\n'
      + "async function __postAfterClick(beforeId) {\n  let state = { href: '', path: '' }\n  for (let i = 0; i < 15; i++) {\n",
    to: '// Sau cú bấm: mã bài và nhóm của link trang (Facebook đổi link ngay trong cú bấm; chờ thêm tối đa polls × 0,2 giây, mặc định 3 giây).\n'
      + "async function __postAfterClick(beforeId, polls = 15) {\n  let state = { href: '', path: '' }\n  for (let i = 0; i < polls; i++) {\n"
  },
  {
    why: 'hộp thoại cũ không có mã theo dõi: bản chặt không gõ theo thời gian chờ',
    from: 'async function __waitDialogSwitched(token, inputXpath, before) {\n',
    to: 'async function __waitDialogSwitched(token, inputXpath, before, strict = false) {\n'
  },
  {
    why: 'bỏ cách chờ 2,4 giây rồi gõ khi strict',
    from: '    // Hộp thoại cũ không có mã theo dõi: chờ như bộ cũ (khoảng 2,4 giây) rồi gõ.\n'
      + '    if (state && (before.dialogToken ? (state.dialogToken && state.dialogToken !== before.dialogToken) : i >= 12)) return true\n',
    to: '    // Hộp thoại cũ không có mã theo dõi: chờ như bộ cũ (khoảng 2,4 giây) rồi gõ; bài của mình (strict) thì chỉ gõ khi ô nhập cũ đã bị thay.\n'
      + '    if (state && (before.dialogToken ? (state.dialogToken && state.dialogToken !== before.dialogToken) : (!strict && i >= 12))) return true\n'
  },
  {
    why: 'cú bấm: số lần đọc link truyền xuống',
    from: 'async function __clickCandidate(token, inputXpath) {\n',
    to: 'async function __clickCandidate(token, inputXpath, polls) {\n'
  },
  {
    why: 'cú bấm: dùng số lần đọc',
    from: '  const after = await __postAfterClick(beforeId)\n',
    to: '  const after = await __postAfterClick(beforeId, polls)\n'
  },
  {
    why: 'không thấy ô của bài vừa đăng trên trang: ghi lý do',
    from: "  if (picked !== 'marked') return { skip: true, message: __OWN_POST_SKIP_MESSAGE }\n",
    to: "  if (picked !== 'marked') return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: 'not_on_page' }\n"
  },
  {
    why: 'bài của mình: chỉ gõ khi link trang đúng mã bài vừa đăng',
    from: '  const opened = await __clickCandidate(token, inputXpath)\n'
      + "  if (opened.failed) return { xpath: \"//*[@data-aka-comment-target='\" + token + \"']\" }\n"
      + '  await __tagCandidate(token, opened.id)\n'
      + '  if (opened.id && opened.id !== ownId) return { skip: true, message: __OWN_POST_SKIP_MESSAGE }\n'
      + '  if (opened.changed && !(await __waitDialogSwitched(token, inputXpath, opened.before))) return { skip: true, message: __OWN_POST_SKIP_MESSAGE }\n'
      + '  return { opened: true, postId: opened.id || ownId }\n',
    to: '  // Anh chốt 03/12/2026: chỉ gõ khi link trang đã là đúng mã bài vừa đăng. Trước đây link không đổi (không đọc được mã) vẫn gõ, cú bấm lỗi thì\n'
      + '  // bấm lại ô đã đánh dấu rồi gõ không đọc mã, hộp thoại cũ không có mã theo dõi thì chờ 2,4 giây rồi gõ: nay cả ba đều bỏ qua. Chờ link đổi tối\n'
      + '  // đa 6 giây cho máy chậm. ownCheck: lý do bỏ qua, ghi vào kết quả bước để đếm.\n'
      + '  const opened = await __clickCandidate(token, inputXpath, 30)\n'
      + "  if (opened.failed) return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: 'click_failed' }\n"
      + '  await __tagCandidate(token, opened.id)\n'
      + "  if (opened.id !== ownId) return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: opened.id ? 'other_post' : 'no_post_id' }\n"
      + '  if (opened.changed && !(await __waitDialogSwitched(token, inputXpath, opened.before, true))) {\n'
      + "    return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: 'dialog_not_switched' }\n"
      + '  }\n'
      + '  return { opened: true, postId: ownId, ownPost: true }\n'
  },
  {
    why: 'lý do bỏ qua bài của mình trong kết quả bước',
    from: "  return { commented: false, position: pos, text: '', imageCount: 0, ownPostSkipped: true, skipReason: __commentTarget.message }\n",
    to: "  return { commented: false, position: pos, text: '', imageCount: 0, ownPostSkipped: true, skipReason: __commentTarget.message, ownCheck: __commentTarget.ownCheck || '' }\n"
  },
  {
    why: 'đọc lại mã bài ngay trước khi gửi',
    from: "  await page.press('Enter')\n  __rememberCommentedPost(__commentTarget.postId)\n",
    to: '  // Bài của mình: đọc lại mã bài trên link ngay trước khi gửi; khác bài vừa đăng (hộp thoại đã sang bài khác) thì đóng hộp thoại, không gửi.\n'
      + '  if (__commentTarget.ownPost === true && (await __pagePostId()) !== __commentTarget.postId) {\n'
      + "    try { await page.press('Escape') } catch (error) { if (signal.aborted) throw error }\n"
      + '    helpers.log(__OWN_POST_SKIP_MESSAGE)\n'
      + "    return { commented: false, position: pos, text: '', imageCount: 0, ownPostSkipped: true, skipReason: __OWN_POST_SKIP_MESSAGE, ownCheck: 'changed_before_send' }\n"
      + '  }\n'
      + "  await page.press('Enter')\n  __rememberCommentedPost(__commentTarget.postId)\n"
  },
  {
    why: 'comment bài của mình đã xác nhận đúng bài (kết quả bước)',
    from: "commentPostId: __commentTarget.postId || '', commentTarget }\n",
    to: "commentPostId: __commentTarget.postId || '', commentTarget, ownPostVerified: __commentTarget.ownPost === true }\n"
  }
]
if (EDITS.some(e => /V710|v710/.test(e.to))) throw new Error('Code block không được ghi số migration')

let code = OLD_CODE
for (const edit of EDITS) {
  const count = code.split(edit.from).length - 1
  if (count !== 1) throw new Error(`Sửa "${edit.why}": tìm thấy ${count} chỗ, cần đúng 1`)
  code = code.replace(edit.from, () => edit.to)
}
const NEW_CODE = code
const NEW_MD5 = md5(NEW_CODE)
// Gỡ lần lượt từ cuối phải ra đúng code cũ (mỗi đoạn mới xuất hiện đúng một lần).
let back = NEW_CODE
for (const edit of [...EDITS].reverse()) {
  if (back.split(edit.to).length - 1 !== 1) throw new Error(`Gỡ "${edit.why}": đoạn mới không xuất hiện đúng một lần`)
  back = back.replace(edit.to, () => edit.from)
}
if (back !== OLD_CODE) throw new Error('Gỡ các chỗ sửa không ra đúng code cũ')
for (const match of NEW_CODE.matchAll(/String\.raw`([\s\S]*?)`/g)) {
  if (match[1].includes('${')) throw new Error('Script trong trang của block comment có ${')
}
try {
  new Function('page', 'helpers', 'vars', 'input', 'signal', `return (async () => {\n${NEW_CODE}\n})`)
} catch (error) {
  throw new Error(`Code block mới không hợp lệ: ${error.message}`)
}

const BLOCK = LIVE.block
const STEP = LIVE.steps[0]
const lit = value => `'${String(value).replace(/'/g, "''")}'`
const TAG = '$v710$'
if (EDITS.some(e => e.from.includes(TAG) || e.to.includes(TAG))) throw new Error('Đoạn sửa chứa thẻ dollar-quote')
const quote = text => `${TAG}${text}${TAG}`
const nested = (pairs, base) => pairs.reduce((sql, [a, b]) => `replace(\n    ${sql},\n    ${quote(a)},\n    ${quote(b)})`, base)
const forward = nested(EDITS.map(e => [e.from, e.to]), 'code')
const backward = nested([...EDITS].reverse().map(e => [e.to, e.from]), 'code')

const migration = `-- V710: engine v2 Facebook, block "${BLOCK.name}" (${BLOCK.id}): comment "bài của mình" chỉ khi xác định chính xác bài vừa đăng
-- (anh chốt 03/12/2026, khách sợ comment nhầm). Trước: link trang không đổi sau cú bấm / cú bấm lỗi / hộp thoại cũ không có mã theo dõi thì vẫn gõ mà
-- chưa đọc được đúng mã bài. Nay: chỉ gõ khi link trang là đúng mã bài vừa đăng (chờ tối đa 6 giây), đọc lại ngay trước khi gửi, không chắc thì bỏ
-- qua. Chỉ sửa code block engine + md5 đã duyệt của danh mục bước; bộ cũ (block ${LIVE.source.id}), comment bài khác và comment seeding không đổi.
-- SINH TỪ scripts/build-v710-sql.cjs, không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v710_%') THEN
      RAISE EXCEPTION 'V710 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
   WHERE b.id = ${BLOCK.id} AND b.name = ${lit(BLOCK.name)} AND c.source_block_id = ${LIVE.source.id} AND md5(b.code) = '${OLD_MD5}';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V710: block ${BLOCK.id} không còn đúng bản đã đọc (md5 ${OLD_MD5}), đọc lại và sinh lại'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id}
      AND commit_level = ${STEP.commitLevel} AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${OLD_MD5}') THEN
    RAISE EXCEPTION 'V710: danh mục bước của block ${BLOCK.id} khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${LIVE.source.id} AND md5(code) = '${LIVE.source.md5}') THEN
    RAISE EXCEPTION 'V710: block bộ cũ ${LIVE.source.id} khác bản đã đọc';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = ${forward}
 WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${OLD_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V710 postflight: code block ${BLOCK.id} không phải bản mới (md5 ${NEW_MD5})';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V710 postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 bản mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${LIVE.source.id} AND md5(code) = '${LIVE.source.md5}') THEN
    RAISE EXCEPTION 'V710 postflight: block bộ cũ ${LIVE.source.id} đã đổi (không được đụng bộ cũ)';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V710: trả block "${BLOCK.name}" (${BLOCK.id}) và md5 đã duyệt của danh mục bước về bản trước V710. Chỉ chạy khi block đang đúng bản V710
-- (đã ai sửa sau V710 thì dừng, không ghi đè). SINH TỪ scripts/build-v710-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V710: block ${BLOCK.id} không phải bản V710 (md5 ${NEW_MD5}), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = ${backward}
 WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${OLD_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V710 postflight: code block ${BLOCK.id} chưa về bản trước V710';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${OLD_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V710 postflight: danh mục bước của block ${BLOCK.id} chưa về md5 trước V710';
  END IF;
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, LIVE, ELEMENTS, EDITS, OLD_CODE, NEW_CODE, OLD_MD5, NEW_MD5, migration, rollback }
if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) throw new Error(`${file} khác bộ sinh`)
    console.log('Khớp bộ sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    console.log(`V710: block ${BLOCK.id} ${OLD_MD5} → ${NEW_MD5}; migration ${md5(migration)} (${Buffer.byteLength(migration)} byte), bản gỡ ${md5(rollback)}`)
  }
}
