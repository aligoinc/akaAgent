#!/usr/bin/env node
// V757: "Tìm kiếm data trong group" (Facebook) ghi tên group vào nguồn data khi group được nhập bằng link (10/12/2026, anh: "sửa luôn mấy chỗ nhỏ").
// Dòng data nhập bằng link không có tên nên nguồn data (V755) hiện link group thay cho tên. Block mở group (luồng feed) và block tìm từ khóa
// đọc tên trên trang ngay sau khi mở: tiêu đề tab của trang group / trang tìm kiếm trong group là "(N) <tên group> | Facebook"; trang không phải
// /groups/… thì bỏ. Tên giữ ở vars.findDataResults.groupName (object chia sẻ, vòng lặp từ khóa copy nông vars); block lọc bài, tải comment
// ghi vào containerName của nguồn, block tổng kết ghi vào thẻ group của lượt. Dòng data có tên thì giữ tên đó.
//
// Chỉ đổi code 5 block engine của workflow 318 (2860, 2863, 2864, 2866 và "[engine] fb_open_group_keyword_search" của V752), không đổi workflow,
// không đổi bộ cũ. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST); Desktop nạp block khi mở lượt.
// Code cũ: scripts/find-data-group-keyword-search/v752/ (bản V752 đã apply, md5 trùng production đọc 10/12 19:5x VN); code mới: blocks/.
// Code block không ghi số migration. Số chỉ thật sự giữ được khi đã có dòng trong sổ: kiểm lại sổ ngay trước khi apply.
// Chạy: node scripts/build-v757-sql.cjs (ghi migration + bản gỡ); --check: so với file đang có, không ghi.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { checkBlockCode } = require('./build-v752-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const OLD_DIR = path.join(ROOT, 'scripts/find-data-group-keyword-search/v752')
const NEW_DIR = path.join(ROOT, 'scripts/find-data-group-keyword-search/blocks')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const sqlText = value => `'${String(value).replace(/'/g, "''")}'`

const NAME = 'migration_v757_find_data_group_name_from_page'
const ROLLBACK_NAME = 'rollback_v757_find_data_group_name_from_page'
const TAG = '$v757_block$'
// Block đổi code: md5 cũ phải trùng production (đọc 10/12/2026 19:5x VN, ngay sau V752).
const BLOCKS = [
  { id: 2860, file: 'fb_open_group_discussion.js', liveMd5: '9f3853f97a32fc29226cabd71af96539' },
  { id: 2863, file: 'fb_extract_data_from_group_posts.js', liveMd5: '38ef61d88cc9ee9d26eb178dd4420848' },
  { id: 2864, file: 'fb_collect_group_comments.js', liveMd5: '7cf9bad96d20dced730275dcdb55bd60' },
  { id: 2866, file: 'fb_find_group_data_summary.js', liveMd5: 'e922fd11435a913ca57a93ae17211a4b' },
  { id: null, file: 'fb_open_group_keyword_search.js', liveMd5: 'ec91406f58b1d6d2a03fde00d8b20ac0' }
].map(item => {
  const name = '[engine] ' + item.file.replace(/\.js$/, '')
  const oldCode = fs.readFileSync(path.join(OLD_DIR, item.file), 'utf8')
  const code = fs.readFileSync(path.join(NEW_DIR, item.file), 'utf8')
  if (md5(oldCode) !== item.liveMd5) throw new Error(`${name}: bản v752/ không trùng md5 production ${item.liveMd5}`)
  if (code === oldCode) throw new Error(`${name}: code mới trùng code đang chạy`)
  if (code.includes(TAG) || oldCode.includes(TAG)) throw new Error(`${name}: chứa thẻ dollar-quote`)
  checkBlockCode(name, code)
  return { ...item, name, oldCode, oldMd5: item.liveMd5, code, md5: md5(code) }
})
const where = block => block.id ? `id = ${block.id} AND name = ${sqlText(block.name)}` : `name = ${sqlText(block.name)} AND kind = 'js'`

const migration = `-- V757: "Tìm kiếm data trong group" ghi tên group vào nguồn data khi group nhập bằng link (dòng data không có tên): block mở group / tìm từ khóa
-- đọc tên group từ tiêu đề tab ngay sau khi mở trang group, block lọc bài / tải comment / tổng kết dùng tên đó. Dòng data có tên thì giữ tên đó.
-- Chỉ đổi code 5 block engine của workflow 318 (${BLOCKS.map(block => block.id || 'block tìm từ khóa').join(', ')}), không đổi workflow, không đổi bộ cũ.
-- SINH TỪ scripts/build-v757-sql.cjs (code cũ: scripts/find-data-group-keyword-search/v752/, mới: blocks/), không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Desktop nạp block khi mở lượt. Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${BLOCKS.map(block => `  IF (SELECT count(*) FROM public.auto_blocks WHERE ${where(block)} AND md5(code) = '${block.oldMd5}') <> 1 THEN
    RAISE EXCEPTION 'V757: block "${block.name}" khác bản đã đọc (md5 ${block.oldMd5}), đọc lại và sinh lại';
  END IF;`).join('\n')}
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps s JOIN public.auto_blocks b ON b.id = s.block_id
              WHERE ${BLOCKS.map(block => `(b.${where(block).replace(/ AND /g, ' AND b.')})`).join(' OR ')}) THEN
    RAISE EXCEPTION 'V757: block tìm data group đã có dòng danh mục bước, xem lại trước khi chạy';
  END IF;
END $pre$;

${BLOCKS.map(block => `UPDATE public.auto_blocks SET code = ${TAG}${block.code}${TAG}, updated_at = now()
 WHERE ${where(block)} AND md5(code) = '${block.oldMd5}';`).join('\n')}

DO $post$
BEGIN
${BLOCKS.map(block => `  IF (SELECT count(*) FROM public.auto_blocks WHERE ${where(block)} AND md5(code) = '${block.md5}') <> 1 THEN
    RAISE EXCEPTION 'V757 postflight: block "${block.name}" không phải bản mới (md5 ${block.md5})';
  END IF;`).join('\n')}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V757: 5 block engine tìm data group về code V752 (không đọc tên group trên trang). Chỉ chạy khi các block đang đúng bản V757
-- (đã ai sửa sau V757 thì dừng, không ghi đè). SINH TỪ scripts/build-v757-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${BLOCKS.map(block => `  IF (SELECT count(*) FROM public.auto_blocks WHERE ${where(block)} AND md5(code) = '${block.md5}') <> 1 THEN
    RAISE EXCEPTION 'Gỡ V757: block "${block.name}" không phải bản V757 (md5 ${block.md5}), không ghi đè';
  END IF;`).join('\n')}
END $pre$;

${BLOCKS.map(block => `UPDATE public.auto_blocks SET code = ${TAG}${block.oldCode}${TAG}, updated_at = now()
 WHERE ${where(block)} AND md5(code) = '${block.md5}';`).join('\n')}

DO $post$
BEGIN
${BLOCKS.map(block => `  IF (SELECT count(*) FROM public.auto_blocks WHERE ${where(block)} AND md5(code) = '${block.oldMd5}') <> 1 THEN
    RAISE EXCEPTION 'Gỡ V757 postflight: block "${block.name}" chưa về code V752';
  END IF;`).join('\n')}
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, BLOCKS, migration, rollback }
if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) { console.error(`${file} khác bản sinh, chạy lại bộ sinh`); process.exit(1) }
    }
    console.log('V757: migration / bản gỡ khớp bộ sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    console.log(`V757: ${BLOCKS.map(block => `${block.id || 'kw'} ${block.oldMd5.slice(0, 8)} → ${block.md5.slice(0, 8)}`).join(', ')}; migration ${md5(migration)}, rollback ${md5(rollback)}`)
  }
}
