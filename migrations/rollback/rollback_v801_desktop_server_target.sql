-- Gỡ V801: xoá RPC công tắc máy chủ Desktop. Desktop bản có công tắc gọi hàm không còn thì nhận 404 = không rõ,
-- nên giữ máy đang dùng (không chuyển). Không xoá dòng 'desktop.server.target' (dữ liệu, gỡ tay nếu cần).
-- Xoá hàm nên PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF to_regprocedure('public.aka_agent_desktop_server_target()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.aka_agent_desktop_server_target()'))) <> 'f4a68a37b4856e5ef94eb3088080176d' THEN
    RAISE EXCEPTION 'Gỡ V801: thân hàm đã khác bản V801, kiểm tra trước khi xoá';
  END IF;
END $pre$;
DROP FUNCTION IF EXISTS public.aka_agent_desktop_server_target();
COMMIT;
