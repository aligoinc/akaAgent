-- Gỡ V766: câu dừng của mã 311 về như V764. Muốn gỡ cả V764 thì chạy tệp này trước.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';


DO $sua$
DECLARE n integer;
BEGIN
  UPDATE public.auto_error SET customer_help = 'Hãy sửa ô "Nội dung kết bạn" rồi bấm Tiếp tục.', updated_at = now()
   WHERE error_code = 'err_zalo_add_friend_failed' AND public_code = 'Z311' AND customer_title = 'Zalo từ chối nội dung lời mời kết bạn' AND is_active AND NOT is_delete
     AND customer_help = 'Hãy sửa ô "Nội dung kết bạn" (nên bỏ các chữ như "chương trình", "thông báo", "tài khoản", "chúc mừng") rồi bấm Tiếp tục.';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Gỡ V766: câu của mã 311 khác bản V766 (đổi % dòng, cần 1)', n; END IF;
END $sua$;
DO $so$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v766_zalo_friend_request_word_hint';
  END IF;
END $so$;

COMMIT;
