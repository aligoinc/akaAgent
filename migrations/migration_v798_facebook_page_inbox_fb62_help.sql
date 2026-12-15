-- migration_v798_facebook_page_inbox_fb62_help: đổi câu bước tiếp theo của FB62 "Hộp thư Page trên máy không tìm được khách" (nối vào ghi chú khi chiến dịch tự dừng sau 4 khách liền).
-- Anh chốt 15/12/2026 qua hộp chọn sau khi tìm ra nguyên nhân ca 77118 (cửa sổ chạy ngầm quá thấp; tắt mở lại app không chữa được).
-- Sinh bằng scripts/build-v798-sql.cjs, không sửa tay. Chỉ dữ liệu: một dòng auto_error, không đổi khối, chính sách, tiêu đề.
-- Câu cũ: Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục.
-- Câu mới: Vui lòng xem ảnh lỗi ở tab Lịch sử chạy và hộp thư Page trong tab Trình duyệt của tài khoản.
BEGIN;

DO $pre$
DECLARE v_n int;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v798\_%') THEN
    RAISE EXCEPTION 'V798: sổ migration đã có V798, không chạy lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v797_facebook_page_inbox_search_reload') THEN
    RAISE EXCEPTION 'V798: chưa có V797';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_error
  WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND public_code = 'FB62' AND customer_title = 'Hộp thư Page trên máy không tìm được khách' AND customer_help = 'Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục.' AND is_active;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V798: dòng FB62 khác bản V797 (% dòng khớp)', v_n; END IF;
END $pre$;

UPDATE public.auto_error SET customer_help = 'Vui lòng xem ảnh lỗi ở tab Lịch sử chạy và hộp thư Page trong tab Trình duyệt của tài khoản.'
WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND customer_help = 'Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục.' AND customer_title = 'Hộp thư Page trên máy không tìm được khách';

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND customer_help = 'Vui lòng xem ảnh lỗi ở tab Lịch sử chạy và hộp thư Page trong tab Trình duyệt của tài khoản.' AND customer_title = 'Hộp thư Page trên máy không tìm được khách') <> 1 THEN
    RAISE EXCEPTION 'V798 postflight: câu FB62 chưa đổi';
  END IF;
END $post$;

COMMIT;
