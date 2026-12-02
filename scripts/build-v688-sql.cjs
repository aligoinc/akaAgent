#!/usr/bin/env node
// Sinh migration V688 (30/11/2026; câu 17364 của bộ kiểm lỗi, anh: "Viết bản sửa"; docs/ENGINE_V2_FACEBOOK_COMMENT_SEEDING_POST_V688.md).
// Block "[engine] fb_comment_at_position" (2851; bộ cũ 34 không đổi), chỉ nhánh comment seeding (workflow 316, lượt có link bài đã chọn):
//   - trước: bấm "ô bình luận thứ N" của cả trang, N = thứ tự khung bài do block 2859 đếm. Bài lướt qua nhanh có khung mà chưa có ô bình luận nên hai
//     danh sách lệch nhau: comment rơi vào bài khác (26–30/11: 210 / 999 comment so được mã bài), hết ô thì FB41 (205 / 261 lượt);
//   - nay: bấm ô trong đúng khung bài, chỉ gõ khi link trang đổi trong cú bấm sang đúng mã bài đã chọn, hộp thoại đã đổi và chữ bài khớp; không thì mở
//     thẳng link bài đã chọn; không ra đúng bài thì FB41 như cũ (không gõ). Link ra trang xác minh / đăng nhập: trả FB04 / FB43 chưa gửi.
//   - bài chọn không có link, vòng comment của đăng nhóm: y như trước.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), có hiệu lực mọi bản app chạy engine (block đọc từ DB mỗi lượt). Dòng danh mục bước của
// 2851 (id 6) ghi md5 mới, nếu không Desktop hạ bước comment về mức 1. Code block không ghi số migration.
//   node scripts/build-v688-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v688-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v688_engine_facebook_comment_seeding_post'
const ROLLBACK_NAME = 'rollback_v688_engine_facebook_comment_seeding_post'
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v688-live-20261130.json'), 'utf8'))
const FRAGMENT = fs.readFileSync(path.join(ROOT, 'scripts/engine-v2-facebook/v688-seeding-post.fragment.js'), 'utf8').replace(/\n+$/, '\n')
const V572 = require('./build-v572-sql.cjs')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const OLD_CODE = V572.NEW_CODE
const OLD_MD5 = md5(OLD_CODE)
if (OLD_MD5 !== LIVE.block.md5) throw new Error(`Code V572 (${OLD_MD5}) khác code production đọc 30/11 (${LIVE.block.md5})`)
if (LIVE.steps.length !== 1 || LIVE.steps[0].commitLevel !== 2 || JSON.stringify(LIVE.steps[0].sendOps) !== '["press:Enter"]'
  || LIVE.steps[0].reviewedMd5 !== OLD_MD5) throw new Error('Fixture: danh mục bước của block comment khác bản đã đọc (mức 2, gửi bằng Enter)')

const ANCHOR = '// Read only after comment submit/settle and the existing frequency-limit check.\n'
const EDITS = [
  {
    why: 'chú thích đầu block',
    from: 'khớp, gõ khi hộp thoại chưa đổi xong thì rơi vào bài cũ: một bài bị comment 2 lần. Comment seeding giữ như bộ cũ.\n',
    to: 'khớp, gõ khi hộp thoại chưa đổi xong thì rơi vào bài cũ: một bài bị comment 2 lần. Comment seeding: xem __openChosenSeedingPost.\n'
  },
  { why: 'hàm mở đúng bài đã chọn của comment seeding', from: ANCHOR, to: FRAGMENT + '\n' + ANCHOR },
  {
    why: 'lượt trước đã gặp trang xác minh / đăng nhập: không mở thêm bài nào của data này',
    from: 'const __commentTarget = await __resolveCommentTarget(pos)\n',
    to: "if (vars.__akaSeedingPageState === true) return { commented: false, position: pos, text: '', imageCount: 0 }\n"
      + 'const __commentTarget = await __resolveCommentTarget(pos)\n'
  },
  {
    why: 'cách mở bài của lượt này (ghi vào kết quả bước để theo dõi)',
    from: 'let imageCount = 0\n\ntry {\n',
    to: "let imageCount = 0\nlet commentTarget = ''\n\ntry {\n"
  },
  {
    why: 'comment seeding có link bài: mở đúng bài đã chọn thay cho ô thứ N',
    from: '  if (__commentTarget.opened !== true) {\n'
      + "    const boxXpath = __commentTarget.xpath || await helpers.elementWith('fb_comment_box_at_n', { n: pos })\n",
    to: '  const chosenPost = __commentTarget.opened === true || __commentTarget.xpath ? null : __chosenSeedingPost(item)\n'
      + '  if (chosenPost) {\n'
      + '    commentTarget = await __openChosenSeedingPost(chosenPost, pos)\n'
      + '    __commentTarget.postId = chosenPost.id\n'
      + '  } else if (__commentTarget.opened !== true) {\n'
      + "    const boxXpath = __commentTarget.xpath || await helpers.elementWith('fb_comment_box_at_n', { n: pos })\n"
  },
  {
    why: 'link bài ra trang xác minh / đăng nhập: trả mã FB04 / FB43 chưa gửi',
    from: '  if (message.includes(commentFrequencyLimitMessage)) throw e\n',
    to: '  if (message.includes(commentFrequencyLimitMessage)) throw e\n'
      + '  if (e && e.akaPageState) {\n'
      + '    vars.__akaSeedingPageState = true\n'
      + "    helpers.log('⚠️ ' + message)\n"
      + '    return {\n'
      + '      commented: false, commentFailed: true, position: pos, text: text, imageCount: imageCount, error: message,\n'
      + '      actionResult: {\n'
      + "        actionCode: 'fb_comment', statusCode: 'campaign_detail_error', errorCode: e.akaPageState.errorCode,\n"
      + "        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message,\n"
      + "        data: { reason: e.akaPageState.reason, url: String(e.akaPageState.url || '').slice(0, 300), source: 'fb_comment_at_position' }\n"
      + '      }\n'
      + '    }\n'
      + '  }\n'
  },
  {
    why: 'cách mở bài trong kết quả bước',
    from: "commentPostId: __commentTarget.postId || '' }\n",
    to: "commentPostId: __commentTarget.postId || '', commentTarget }\n"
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
if (/V688|v688/.test(FRAGMENT)) throw new Error('Code block không được ghi số migration')

const BLOCK = LIVE.block
const STEP = LIVE.steps[0]
const lit = value => `'${String(value).replace(/'/g, "''")}'`
const TAG = '$v688$'
if (EDITS.some(e => e.from.includes(TAG) || e.to.includes(TAG))) throw new Error('Đoạn sửa chứa thẻ dollar-quote')
const quote = text => `${TAG}${text}${TAG}`
const nested = (pairs, base) => pairs.reduce((sql, [a, b]) => `replace(\n    ${sql},\n    ${quote(a)},\n    ${quote(b)})`, base)
const forward = nested(EDITS.map(e => [e.from, e.to]), 'code')
const backward = nested([...EDITS].reverse().map(e => [e.to, e.from]), 'code')

const migration = `-- V688: engine v2 Facebook, block "${BLOCK.name}" (${BLOCK.id}): comment seeding comment đúng bài đã chọn (câu 17364 của bộ kiểm lỗi, 30/11/2026).
-- Trước: bấm ô bình luận thứ N của cả trang nên comment rơi vào bài khác / báo FB41 khi có bài lướt qua chưa hiện nội dung. Nay: bấm ô trong đúng
-- khung bài, chỉ gõ khi đúng mã bài đã chọn, không thì mở thẳng link bài. Chỉ sửa code block engine + md5 đã duyệt của danh mục bước; bộ cũ
-- (block ${LIVE.source.id}) và vòng comment của đăng nhóm không đổi. SINH TỪ scripts/build-v688-sql.cjs, không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v688_%') THEN
      RAISE EXCEPTION 'V688 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
   WHERE b.id = ${BLOCK.id} AND b.name = ${lit(BLOCK.name)} AND c.source_block_id = ${LIVE.source.id} AND md5(b.code) = '${OLD_MD5}';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V688: block ${BLOCK.id} không còn đúng bản đã đọc (md5 ${OLD_MD5}), đọc lại và sinh lại'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id}
      AND commit_level = ${STEP.commitLevel} AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${OLD_MD5}') THEN
    RAISE EXCEPTION 'V688: danh mục bước của block ${BLOCK.id} khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${LIVE.source.id} AND md5(code) = '${LIVE.source.md5}') THEN
    RAISE EXCEPTION 'V688: block bộ cũ ${LIVE.source.id} khác bản đã đọc';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = ${forward}
 WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${OLD_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V688 postflight: code block ${BLOCK.id} không phải bản mới (md5 ${NEW_MD5})';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V688 postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 bản mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${LIVE.source.id} AND md5(code) = '${LIVE.source.md5}') THEN
    RAISE EXCEPTION 'V688 postflight: block bộ cũ ${LIVE.source.id} đã đổi (không được đụng bộ cũ)';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V688: trả block "${BLOCK.name}" (${BLOCK.id}) và md5 đã duyệt của danh mục bước về bản trước V688. Chỉ chạy khi block đang đúng bản V688
-- (đã ai sửa sau V688 thì dừng, không ghi đè). SINH TỪ scripts/build-v688-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V688: block ${BLOCK.id} không phải bản V688 (md5 ${NEW_MD5}), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = ${backward}
 WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${OLD_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V688 postflight: code block ${BLOCK.id} chưa về bản trước V688';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${OLD_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V688 postflight: danh mục bước của block ${BLOCK.id} chưa về md5 trước V688';
  END IF;
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, LIVE, EDITS, OLD_CODE, NEW_CODE, OLD_MD5, NEW_MD5, migration, rollback }
if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) throw new Error(`${file} khác bộ sinh`)
    console.log('Khớp bộ sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    console.log(`V688: block ${BLOCK.id} ${OLD_MD5} → ${NEW_MD5}; migration ${md5(migration)} (${Buffer.byteLength(migration)} byte), bản gỡ ${md5(rollback)}`)
  }
}
