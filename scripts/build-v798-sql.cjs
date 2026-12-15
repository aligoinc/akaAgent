#!/usr/bin/env node
// Sinh V798: đổi câu bước tiếp theo của FB62 (nối vào ghi chú khi chiến dịch tự dừng). Anh chốt 15/12/2026 qua hộp chọn sau khi tìm ra nguyên nhân
// ca 77118 (cửa sổ chạy ngầm quá thấp, không phải trang kẹt): bỏ câu bảo khách tắt hẳn app, chỉ bảo khách xem ảnh lỗi và hộp thư Page.
// Chỉ dữ liệu (một dòng auto_error), không đổi khối, chính sách hay tiêu đề. Dựng trên V797 đã apply.
//   node scripts/build-v798-sql.cjs           ghi migration + bản gỡ
//   node scripts/build-v798-sql.cjs --check   so với tệp
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const V797 = require('./build-v797-sql.cjs')

const NAME = 'migration_v798_facebook_page_inbox_fb62_help'
const ROLLBACK_NAME = 'rollback_v798_facebook_page_inbox_fb62_help'
const CODE = V797.FB62.code
const TITLE = V797.FB62.title
const OLD_HELP = V797.FB62.help
const NEW_HELP = 'Vui lòng xem ảnh lỗi ở tab Lịch sử chạy và hộp thư Page trong tab Trình duyệt của tài khoản.'
const q = text => `'${String(text).replace(/'/g, "''")}'`

// Thân đổi câu, dùng chung cho migration và bài kiểm (bài kiểm chạy sau CODES_POLICIES_SQL của V797).
const UPDATE_SQL = `UPDATE public.auto_error SET customer_help = ${q(NEW_HELP)}
WHERE error_code = ${q(CODE)} AND customer_help = ${q(OLD_HELP)} AND customer_title = ${q(TITLE)};`

const migration = `-- ${NAME}: đổi câu bước tiếp theo của FB62 "${TITLE}" (nối vào ghi chú khi chiến dịch tự dừng sau 4 khách liền).
-- Anh chốt 15/12/2026 qua hộp chọn sau khi tìm ra nguyên nhân ca 77118 (cửa sổ chạy ngầm quá thấp; tắt mở lại app không chữa được).
-- Sinh bằng scripts/build-v798-sql.cjs, không sửa tay. Chỉ dữ liệu: một dòng auto_error, không đổi khối, chính sách, tiêu đề.
-- Câu cũ: ${OLD_HELP}
-- Câu mới: ${NEW_HELP}
BEGIN;

DO $pre$
DECLARE v_n int;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v798\\_%') THEN
    RAISE EXCEPTION 'V798: sổ migration đã có V798, không chạy lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${q(V797.NAME)}) THEN
    RAISE EXCEPTION 'V798: chưa có V797';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_error
  WHERE error_code = ${q(CODE)} AND public_code = 'FB62' AND customer_title = ${q(TITLE)} AND customer_help = ${q(OLD_HELP)} AND is_active;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V798: dòng FB62 khác bản V797 (% dòng khớp)', v_n; END IF;
END $pre$;

${UPDATE_SQL}

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.auto_error WHERE error_code = ${q(CODE)} AND customer_help = ${q(NEW_HELP)} AND customer_title = ${q(TITLE)}) <> 1 THEN
    RAISE EXCEPTION 'V798 postflight: câu FB62 chưa đổi';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- ${ROLLBACK_NAME}: trả câu bước tiếp theo của FB62 về bản V797. Sinh bằng scripts/build-v798-sql.cjs.
BEGIN;

DO $pre$
BEGIN
  IF (SELECT count(*) FROM public.auto_error WHERE error_code = ${q(CODE)} AND customer_help = ${q(NEW_HELP)}) <> 1 THEN
    RAISE EXCEPTION 'Gỡ V798: câu FB62 khác bản V798';
  END IF;
END $pre$;

UPDATE public.auto_error SET customer_help = ${q(OLD_HELP)} WHERE error_code = ${q(CODE)} AND customer_help = ${q(NEW_HELP)};
DELETE FROM supabase_migrations.schema_migrations WHERE name = ${q(NAME)};

COMMIT;
`

const files = [[path.join(__dirname, '..', 'migrations', NAME + '.sql'), migration], [path.join(__dirname, '..', 'migrations', ROLLBACK_NAME + '.sql'), rollback]]
if (require.main === module) {
  const check = process.argv.includes('--check')
  for (const [file, body] of files) {
    if (check) {
      if (fs.readFileSync(file, 'utf8') !== body) { console.error('khác tệp: ' + file); process.exit(1) }
    } else fs.writeFileSync(file, body)
  }
  const md5 = text => crypto.createHash('md5').update(text).digest('hex')
  console.log('V798', md5(migration), md5(rollback))
}

module.exports = { NAME, ROLLBACK_NAME, CODE, TITLE, OLD_HELP, NEW_HELP, UPDATE_SQL, migration, rollback }
