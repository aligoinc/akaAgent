-- migration_v734_engine_facebook_group_post_frequency_english: đăng nhóm, Facebook ghi giới hạn tần suất bằng tiếng Anh (câu 11890 của hộp thư lỗi, anh bảo "Làm cả hai" 08/12/2026;
-- docs/ENGINE_V2_FACEBOOK_GROUP_POST_FREQUENCY_ENGLISH_V734.md). Sinh bằng scripts/build-v734-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v734-live-20261208.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Element GroupPostFrequencyLimitNotice (1823, chỉ block 2871 đọc) nhận thêm câu tiếng Anh "We limit how often you can post…" bên cạnh câu tiếng Việt.
--     Block 2871 thấy chữ 2 vòng liền thì báo FB02 như hiện nay với câu tiếng Việt (chính sách FB02 không đổi).
--   * Không đổi block, không đổi GroupPostFrequencyLimitError (1710), không đổi mã / chính sách / dấu hiệu.
-- Gỡ: rollback_v734_engine_facebook_group_post_frequency_english.sql.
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
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND name = '[engine] fb_verify_group_post_form_closed' AND md5(code) = '9345a22bb8817271980987dbc9225aaf'
                   AND position('GroupPostFrequencyLimitNotice' in code) > 0) THEN
    RAISE EXCEPTION 'V734: block 2871 khác bản đã đọc (md5 9345a22bb8817271980987dbc9225aaf)';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name = 'GroupPostFrequencyLimitNotice' AND is_builtin AND staff_id IS NULL AND organization_id IS NULL
     AND md5(xpath) = '8826e8339e483da28ba74ce958bfbef3';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V734: element GroupPostFrequencyLimitNotice khác bản đã đọc (md5 XPath 8826e8339e483da28ba74ce958bfbef3)'; END IF;
END $pre$;

UPDATE public.auto_elements
   SET xpath = '//*[@role=''dialog'' or self::form]//text()[contains(., ''giới hạn tần suất bạn đăng bài'') or contains(., ''We limit how often you can post'')][not(ancestor::*[@contenteditable=''true''])]/..',
       description = 'V673 + V734: chữ đỏ Facebook ghi trong hộp Tạo bài viết khi giới hạn tần suất đăng bài (FB02); block 2871 dò trong lúc chờ form đóng. Tiếng Việt "giới hạn tần suất bạn đăng bài", tiếng Anh "We limit how often you can post…" (V734, ảnh + DOM 08/12/2026). Chỉ trong hộp, bỏ ô soạn; GroupPostFrequencyLimitError (cả trang) vẫn dùng khi hết giờ.',
       updated_at = now()
 WHERE name = 'GroupPostFrequencyLimitNotice' AND md5(xpath) = '8826e8339e483da28ba74ce958bfbef3';

DO $post$
BEGIN
  IF (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'GroupPostFrequencyLimitNotice') IS DISTINCT FROM 'dddb59c074c390f10c88c8e33acbfe92' THEN
    RAISE EXCEPTION 'V734 postflight: XPath element GroupPostFrequencyLimitNotice không ra md5 dddb59c074c390f10c88c8e33acbfe92';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '9345a22bb8817271980987dbc9225aaf') THEN
    RAISE EXCEPTION 'V734 postflight: block 2871 đã đổi';
  END IF;
END $post$;
COMMIT;
