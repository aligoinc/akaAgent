#!/usr/bin/env node
'use strict'
// V747: bộ trường Guland trong DB (private.auto_listing_site_specs) theo bản trong code: tiêu đề không được có đường dẫn / link, "Thời gian đã xây"
// chỉ nhận số nguyên 1–50 (đúng luật trang kiểm lúc bấm Đăng tin, đọc code trang 09/12/2026), để form chặn lúc lưu thay vì chạy rồi mới lỗi.
// App cũ bỏ qua khoá mới (noLink, integer) nên vẫn đọc được bộ trường; khoảng 1–50 thì mọi bản app đều kiểm.
// Ghi file: node scripts/build-v747-sql.cjs; so file: --check.
const fs = require('node:fs')
const path = require('node:path')
const S = require('./listing-post/spec-fix-sql.cjs')

const VERSION = 'V747'
const NAME = 'migration_v747_listing_post_guland_spec'
const ROLLBACK = 'rollback_v747_listing_post_guland_spec'
const GENERATOR = 'scripts/build-v747-sql.cjs'
const fix = S.specFixSql(VERSION)
if (!fix.changed.length) throw new Error('bộ trường trong code không khác bản đang chạy')

const fieldLines = fix.changed.flatMap(item => {
  const before = new Map(item.from.fields.map(field => [field.key, JSON.stringify(field)]))
  return item.to.fields.filter(field => before.get(field.key) !== JSON.stringify(field)).map(field => `--   ${item.site}.${field.key}: ${field.label}`)
})
const header = title => [
  `-- ${title} SINH TỪ ${GENERATOR}, không sửa tay.`,
  `-- Bộ trường đổi (private.auto_listing_site_specs): ${fix.changed.map(item => item.site).join(', ')}. Ô thêm / sửa:`,
  ...fieldLines,
  '-- Chỉ dữ liệu, không DDL nên PostgREST không nạp lại schema. App đọc bộ trường lúc đăng nhập: có hiệu lực ở lần đăng nhập sau.'
].join('\n')
const SQL = `${header(`${VERSION} LISTING POST GULAND SPEC.`)}
-- Gỡ: ${ROLLBACK}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${NAME}') THEN
      RAISE EXCEPTION '${VERSION} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
${fix.pre}
END $pre$;

${fix.body}

DO $post$
BEGIN
${fix.post}
END $post$;
COMMIT;
`
const ROLLBACK_SQL = `${header(`GỠ ${VERSION}: trả bộ trường về bản đang chạy trước ${VERSION}.`)}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${fix.rollbackPre}
END $pre$;

${fix.rollbackBody}

DO $post$
BEGIN
${fix.rollbackPost}
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $post$;
COMMIT;
`
module.exports = { NAME, ROLLBACK, SQL, ROLLBACK_SQL, changed: fix.changed }

if (require.main === module) {
  const target = path.join(__dirname, '..', 'migrations', `${NAME}.sql`)
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(target) && fs.readFileSync(target, 'utf8') === SQL
    console.log(same ? `${NAME}.sql khớp bộ sinh` : `${NAME}.sql KHÁC bộ sinh`)
    process.exit(same ? 0 : 1)
  }
  fs.writeFileSync(target, SQL)
  fs.writeFileSync(path.join(__dirname, '..', 'migrations', `${ROLLBACK}.sql`), ROLLBACK_SQL)
  console.log(`${NAME}.sql md5 ${S.md5(SQL)} (${(SQL.length / 1024).toFixed(1)} KB)`)
}
