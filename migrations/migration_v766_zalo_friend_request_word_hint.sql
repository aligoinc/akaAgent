-- V766 (12/12/2026): câu dừng khi Zalo từ chối lời mời kết bạn (311, V764) chỉ thêm các chữ nên bỏ. Anh duyệt nguyên câu 12/12/2026:
--   Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Zalo từ chối nội dung lời mời kết bạn (Z311). Hãy sửa ô "Nội dung kết bạn" (nên bỏ các chữ như
--   "chương trình", "thông báo", "tài khoản", "chúc mừng") rồi bấm Tiếp tục.
-- Lý do: sau V764 khách đọc câu dừng, sửa nội dung 3 lần trong 10 phút nhưng bỏ nhầm chữ nên vẫn bị từ chối.
-- Chỉ một ô dữ liệu (auto_error.customer_help), không thay hàm, không đổi cách chạy; PostgREST không nạp lại schema. Ghi chú đã lưu của chiến dịch
-- đang dừng giữ câu cũ. Số V765 thuộc nhánh sửa Z114. Gỡ: rollback_v766_zalo_friend_request_word_hint.sql (gỡ trước V764).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v766\_%') THEN
      RAISE EXCEPTION 'V766 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $sua$
DECLARE n integer;
BEGIN
  UPDATE public.auto_error SET customer_help = 'Hãy sửa ô "Nội dung kết bạn" (nên bỏ các chữ như "chương trình", "thông báo", "tài khoản", "chúc mừng") rồi bấm Tiếp tục.', updated_at = now()
   WHERE error_code = 'err_zalo_add_friend_failed' AND public_code = 'Z311' AND customer_title = 'Zalo từ chối nội dung lời mời kết bạn' AND is_active AND NOT is_delete
     AND customer_help = 'Hãy sửa ô "Nội dung kết bạn" rồi bấm Tiếp tục.';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V766: câu của mã 311 khác bản V764 (đổi % dòng, cần 1)', n; END IF;
END $sua$;

COMMIT;
