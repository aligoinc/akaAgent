-- rollback_v798_facebook_page_inbox_fb62_help: trả câu bước tiếp theo của FB62 về bản V797. Sinh bằng scripts/build-v798-sql.cjs.
BEGIN;

DO $pre$
BEGIN
  IF (SELECT count(*) FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND customer_help = 'Vui lòng xem ảnh lỗi ở tab Lịch sử chạy và hộp thư Page trong tab Trình duyệt của tài khoản.') <> 1 THEN
    RAISE EXCEPTION 'Gỡ V798: câu FB62 khác bản V798';
  END IF;
END $pre$;

UPDATE public.auto_error SET customer_help = 'Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục.' WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND customer_help = 'Vui lòng xem ảnh lỗi ở tab Lịch sử chạy và hộp thư Page trong tab Trình duyệt của tài khoản.';
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v798_facebook_page_inbox_fb62_help';

COMMIT;
