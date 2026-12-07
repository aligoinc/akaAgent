-- rollback_v728_notification_events: gỡ V728 (ghi tương tác thông báo). Mất toàn bộ tương tác đã ghi.
-- Trước khi gỡ: API Web / app máy tính bản có gọi aka_agent_notification_event* vẫn chạy bình thường (gọi không chờ, lỗi thì
-- bỏ); trang aka noti app của dashboard tự coi như chưa có bảng (to_regclass). Muốn tạm ngừng ghi mà không gỡ: đặt
-- auto_system_settings 'notifications.events_enabled' = 'false'.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DROP FUNCTION IF EXISTS public.aka_agent_notification_event_desktop(bigint, bigint, text, text, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_notification_event(bigint, bigint, text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_notification_event_record(bigint, bigint, text, jsonb);
DROP TABLE IF EXISTS public.auto_notification_events;
DELETE FROM public.auto_system_settings WHERE key = 'notifications.events_enabled';
COMMIT;
