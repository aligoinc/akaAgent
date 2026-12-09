#!/usr/bin/env node
'use strict'
// V742: sửa code block "[engine] web_post_*" sau khi thử bằng app thật trên trang thật 09/12/2026 (V740 đã apply nên không sửa file V740):
//   - Batdongsan: phần sau của form (tiêu đề, mô tả…) không đợi ô "Pháp lý" (thuê văn phòng / phòng trọ không có ô này); danh sách quận /
//     phường còn đang tải thì đợi tối đa 3 giây rồi mới báo "không có địa chỉ" (lần đầu báo nhầm "Quận Cầu Giấy", đóng luôn tin).
//   - Nhà Tốt: cú bấm vào ô địa chỉ bị mất (trang đang dựng lại sau khi đổi loại BĐS) thì bấm lại, tối đa 3 lần; nhận cả hộp chọn từng cấp.
// Chỉ dữ liệu (auto_blocks.code), không DDL. Bộ sinh: so code mới (scripts/listing-post/blocks, qua build-v740-sql.cjs) với md5 code V740 đã
// apply (đọc từ chốt postflight của migrations/migration_v740_listing_post_runner.sql); block nào đổi thì UPDATE có kiểm md5 trước / sau.
// Ghi file: node scripts/build-v742-sql.cjs; so file với bộ sinh: --check.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const quote = text => `'${String(text).replace(/'/g, "''")}'`
const NAME = 'migration_v742_listing_post_block_fixes'
const ROLLBACK = 'rollback_v742_listing_post_block_fixes'
const V740_FILE = path.join(ROOT, 'migrations/migration_v740_listing_post_runner.sql')
const V740_FILE_MD5 = '89d6fbe1f80b363365a358ecfdaff8e5'
const TAG = 'wpfix'

const v740Text = fs.readFileSync(V740_FILE, 'utf8')
if (md5(v740Text) !== V740_FILE_MD5) throw new Error(`migration V740 khác bản đã apply (md5 ${md5(v740Text)}), không dựng V742 trên file đã sửa`)
const APPLIED = {}
for (const match of v740Text.matchAll(/IF \(SELECT md5\(code\) FROM public\.auto_blocks WHERE name = '([^']+)'\) IS DISTINCT FROM '([0-9a-f]{32})'/g)) {
  APPLIED[match[1]] = match[2]
}
// Code V740 đã apply của từng block (để bản gỡ trả lại đúng): đọc từ câu INSERT của file V740.
const APPLIED_CODE = {}
for (const match of v740Text.matchAll(/INSERT INTO public\.auto_blocks \([^)]*\)\s*VALUES \('([^']+)',[\s\S]*?\$wpblock\$([\s\S]*?)\$wpblock\$/g)) {
  APPLIED_CODE[match[1]] = match[2]
}

const V = require('./build-v740-sql.cjs')
const CHANGED = []
for (const block of V.BLOCKS) {
  const applied = APPLIED[block.name]
  if (!applied) throw new Error(`${block.name}: không thấy md5 V740`)
  const old = APPLIED_CODE[block.name]
  if (old === undefined || md5(old) !== applied) throw new Error(`${block.name}: không đọc được code V740 (md5 ${old && md5(old)} / ${applied})`)
  if (block.md5 !== applied) CHANGED.push({ name: block.name, from: applied, to: block.md5, code: block.code, old })
}
if (!CHANGED.length) throw new Error('không có block nào đổi so với V740')
for (const block of CHANGED) {
  if (block.code.includes(`$${TAG}$`) || block.old.includes(`$${TAG}$`)) throw new Error(`${block.name}: chứa thẻ dollar-quote`)
}
const dq = text => `$${TAG}$${text}$${TAG}$`

const header = title => `-- ${title} SINH TỪ scripts/build-v742-sql.cjs, không sửa tay.
-- Block đổi (md5 code trước → sau):
${CHANGED.map(block => `--   ${block.name}: ${block.from} → ${block.to}`).join('\n')}
-- Chỉ dữ liệu (auto_blocks.code), không DDL nên PostgREST không nạp lại schema. Phải apply sau V740.`

const guard = (label, md5Of) => CHANGED.map(block => `  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = ${quote(block.name)}) IS DISTINCT FROM ${quote(md5Of(block))} THEN
    RAISE EXCEPTION '${label} ${block.name}';
  END IF;`).join('\n')

const SQL = `${header('V742 LISTING POST BLOCK FIXES.')}
-- Gỡ: ${ROLLBACK}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${quote(NAME)}) THEN
      RAISE EXCEPTION 'V742 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
${guard('V742: code khác bản V740 đã đọc:', block => block.from)}
END $pre$;

${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${dq(block.code)}, updated_at = now()
 WHERE name = ${quote(block.name)} AND md5(code) = ${quote(block.from)};`).join('\n\n')}

DO $post$
BEGIN
${guard('V742 postflight: code', block => block.to)}
END $post$;
COMMIT;
`

const ROLLBACK_SQL = `${header('GỠ V742: trả code block về bản V740.')}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${guard('Gỡ V742: code khác bản V742:', block => block.to)}
END $pre$;

${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${dq(block.old)}, updated_at = now()
 WHERE name = ${quote(block.name)} AND md5(code) = ${quote(block.to)};`).join('\n\n')}

DO $post$
BEGIN
${guard('Gỡ V742 postflight: code', block => block.from)}
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = ${quote(NAME)};
  END IF;
END $post$;
COMMIT;
`

module.exports = { NAME, ROLLBACK, SQL, ROLLBACK_SQL, CHANGED, APPLIED }

if (require.main === module) {
  const target = path.join(ROOT, 'migrations', `${NAME}.sql`)
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(target) && fs.readFileSync(target, 'utf8') === SQL
    console.log(same ? `${NAME}.sql khớp bộ sinh` : `${NAME}.sql KHÁC bộ sinh`)
    process.exit(same ? 0 : 1)
  }
  fs.writeFileSync(target, SQL)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK}.sql`), ROLLBACK_SQL)
  console.log(`${NAME}.sql md5 ${md5(SQL)} (${(SQL.length / 1024).toFixed(1)} KB)`)
  for (const block of CHANGED) console.log(`  ${block.name}: ${block.from} → ${block.to}`)
}
