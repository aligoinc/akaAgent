-- Màn khách: 100 dòng log mới nhất của một chiến dịch (Lịch sử chạy) và 100 sự kiện hiện cho khách (iOS Các lượt chạy).
\set c random(1, 20000)
SELECT id, log, created_at FROM public.auto_campaign_logs WHERE campaign_id = :c AND id <= 9223372036854775807 ORDER BY id DESC LIMIT 101;
SELECT id, event_type, created_at FROM public.auto_campaign_run_events WHERE campaign_id = :c AND is_user_visible = true ORDER BY created_at DESC, id DESC LIMIT 100;
