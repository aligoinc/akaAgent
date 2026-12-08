#!/usr/bin/env node
// Sinh migration V734 (anh bảo "Làm cả hai" 08/12/2026, câu 11890 của hộp thư lỗi; docs/ENGINE_V2_FACEBOOK_GROUP_POST_FREQUENCY_ENGLISH_V734.md):
// đăng nhóm bằng tài khoản giao diện tiếng Anh, Facebook ghi chữ đỏ "We limit how often you can post, comment or do other things in a given amount of
// time in order to help protect the community from spam. You can try again later." dưới nút Post (ảnh + DOM yêu cầu 78, tổ chức 1756, 3/3 lượt) mà
// element chỉ có chữ tiếng Việt "giới hạn tần suất bạn đăng bài", nên block 2871 không nhận ra và báo FB42 "Form đăng bài chưa đóng sau 60 giây"
// (data đóng, cộng chuỗi) thay vì FB02 (dừng chiến dịch ngay, data về hàng đợi, không tính lượt).
// Chỉ thêm câu tiếng Anh vào element GroupPostFrequencyLimitNotice (1823; chỉ block 2871 đọc, trong hộp Tạo bài viết, bỏ ô soạn). Không đổi block,
// không đổi GroupPostFrequencyLimitError (1710; khớp cả trang và còn được 6 block comment đọc). Chỉ dữ liệu, không DDL, không cần phát hành app.
//   node scripts/build-v734-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v734-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v734_engine_facebook_group_post_frequency_english'
const ROLLBACK_NAME = 'rollback_v734_engine_facebook_group_post_frequency_english'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v734-live-20261208.json'), 'utf8'))

const BLOCK = { id: 2871, name: '[engine] fb_verify_group_post_form_closed', md5: '9345a22bb8817271980987dbc9225aaf' }
const VI_TEXT = 'giới hạn tần suất bạn đăng bài'
const EN_TEXT = 'We limit how often you can post'
const OLD = {
  name: 'GroupPostFrequencyLimitNotice',
  xpath: `//*[@role='dialog' or self::form]//text()[contains(., '${VI_TEXT}')][not(ancestor::*[@contenteditable='true'])]/..`,
  description: 'V673: chữ đỏ Facebook ghi trong hộp Tạo bài viết khi giới hạn tần suất đăng bài (FB02); block 2871 dò trong lúc chờ form đóng. Chỉ trong hộp, bỏ ô soạn; GroupPostFrequencyLimitError (cả trang) vẫn dùng khi hết giờ. Thêm bản tiếng Anh bằng | khi có mẫu.'
}
const NEW = {
  xpath: `//*[@role='dialog' or self::form]//text()[contains(., '${VI_TEXT}') or contains(., '${EN_TEXT}')][not(ancestor::*[@contenteditable='true'])]/..`,
  description: 'V673 + V734: chữ đỏ Facebook ghi trong hộp Tạo bài viết khi giới hạn tần suất đăng bài (FB02); block 2871 dò trong lúc chờ form đóng. Tiếng Việt "giới hạn tần suất bạn đăng bài", tiếng Anh "We limit how often you can post…" (V734, ảnh + DOM 08/12/2026). Chỉ trong hộp, bỏ ô soạn; GroupPostFrequencyLimitError (cả trang) vẫn dùng khi hết giờ.'
}
const OLD_MD5 = md5(OLD.xpath)
const NEW_MD5 = md5(NEW.xpath)

const live = LIVE.elements.find(e => e.name === OLD.name)
if (!live || live.id !== 1823 || live.xpath !== OLD.xpath || live.xpath_md5 !== OLD_MD5 || live.description !== OLD.description || !live.is_builtin
  || live.staff_id !== null || live.organization_id !== null) throw new Error('Fixture element 1823 lệch')
if (LIVE.block2871Md5 !== BLOCK.md5) throw new Error('Fixture block 2871 lệch')
const readers = LIVE.usedBy.filter(b => b.n1823).map(b => b.id)
if (JSON.stringify(readers) !== JSON.stringify([BLOCK.id])) throw new Error(`Element 1823 có block khác đọc: ${readers}`)
if (!NEW.xpath.includes(OLD.xpath.slice(0, 60)) || NEW.xpath === OLD.xpath) throw new Error('XPath mới sai')

function migration() {
  return `-- ${NAME}: đăng nhóm, Facebook ghi giới hạn tần suất bằng tiếng Anh (câu 11890 của hộp thư lỗi, anh bảo "Làm cả hai" 08/12/2026;
-- docs/ENGINE_V2_FACEBOOK_GROUP_POST_FREQUENCY_ENGLISH_V734.md). Sinh bằng scripts/build-v734-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v734-live-20261208.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Element GroupPostFrequencyLimitNotice (1823, chỉ block 2871 đọc) nhận thêm câu tiếng Anh "${EN_TEXT}…" bên cạnh câu tiếng Việt.
--     Block 2871 thấy chữ 2 vòng liền thì báo FB02 như hiện nay với câu tiếng Việt (chính sách FB02 không đổi).
--   * Không đổi block, không đổi GroupPostFrequencyLimitError (1710), không đổi mã / chính sách / dấu hiệu.
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v734_%') THEN
      RAISE EXCEPTION 'V734: sổ migration đã có migration_v734_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.md5}'
                   AND position('GroupPostFrequencyLimitNotice' in code) > 0) THEN
    RAISE EXCEPTION 'V734: block ${BLOCK.id} khác bản đã đọc (md5 ${BLOCK.md5})';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name = ${lit(OLD.name)} AND is_builtin AND staff_id IS NULL AND organization_id IS NULL
     AND md5(xpath) = '${OLD_MD5}';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V734: element ${OLD.name} khác bản đã đọc (md5 XPath ${OLD_MD5})'; END IF;
END $pre$;

UPDATE public.auto_elements
   SET xpath = ${lit(NEW.xpath)},
       description = ${lit(NEW.description)},
       updated_at = now()
 WHERE name = ${lit(OLD.name)} AND md5(xpath) = '${OLD_MD5}';

DO $post$
BEGIN
  IF (SELECT md5(xpath) FROM public.auto_elements WHERE name = ${lit(OLD.name)}) IS DISTINCT FROM '${NEW_MD5}' THEN
    RAISE EXCEPTION 'V734 postflight: XPath element ${OLD.name} không ra md5 ${NEW_MD5}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.md5}') THEN
    RAISE EXCEPTION 'V734 postflight: block ${BLOCK.id} đã đổi';
  END IF;
END $post$;
COMMIT;
`
}

function rollback() {
  return `-- Gỡ ${NAME}: trả XPath và mô tả element ${OLD.name} về bản trước V734 (chỉ câu tiếng Việt). Chỉ chạy khi element đang đúng bản
-- V734 (đã ai sửa sau V734 thì dừng, không ghi đè). Sinh bằng scripts/build-v734-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(OLD.name)} AND md5(xpath) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V734: element ${OLD.name} khác bản V734 (md5 XPath ${NEW_MD5})';
  END IF;
END $pre$;

UPDATE public.auto_elements
   SET xpath = ${lit(OLD.xpath)},
       description = ${lit(OLD.description)},
       updated_at = now()
 WHERE name = ${lit(OLD.name)} AND md5(xpath) = '${NEW_MD5}';

DO $post$
BEGIN
  IF (SELECT md5(xpath) FROM public.auto_elements WHERE name = ${lit(OLD.name)}) IS DISTINCT FROM '${OLD_MD5}' THEN
    RAISE EXCEPTION 'Gỡ V734 postflight: XPath element ${OLD.name} không về md5 ${OLD_MD5}';
  END IF;
END $post$;
COMMIT;
`
}

module.exports = { NAME, ROLLBACK_NAME, BLOCK, OLD, NEW, OLD_MD5, NEW_MD5, VI_TEXT, EN_TEXT, LIVE, migration, rollback }

if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration()], [`migrations/${ROLLBACK_NAME}.sql`, rollback()]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) throw new Error(`${file} khác bộ sinh`)
    }
    console.log('khớp bộ sinh')
  } else {
    for (const [file, text] of files) {
      fs.writeFileSync(path.join(ROOT, file), text)
      console.log(`${file} md5 ${md5(text)}`)
    }
    console.log(`XPath ${OLD_MD5} → ${NEW_MD5}`)
  }
}
