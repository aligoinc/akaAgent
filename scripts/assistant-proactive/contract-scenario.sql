-- Kịch bản cho contract-smoke.sh: sau phần dữ liệu của v697_tests.sql, tạo đủ loại tin chủ động (A1 lẻ, nhiều A1, A2, A3, A4, hỗn hợp,
-- nhắc lại) và in JSON {notifications, state} để bộ đọc của API / app (akaAgentWebApp control-api) đọc lại.
\set QUIET 1
SELECT fx_mode('{"mode":"all"}');
-- A1 lẻ (601), gửi
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id IN (601, 602, 603);
UPDATE auto_campaigns SET status = 'tạm dừng', note = 'Tài khoản bị Zalo tạm khoá nhắn tin người lạ 0987654321' WHERE id = 601;
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon());
-- nhiều A1 (602, 603) cùng lúc
UPDATE auto_campaigns SET status = 'tạm dừng', note = 'Dừng sau 4 data lỗi liên tiếp' WHERE id IN (602, 603);
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon() + interval '1 minute');
-- A2 + A3 cùng lúc (hỗn hợp)
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 502;
UPDATE auto_accounts SET login_status = 'checkpoint' WHERE id = 502;
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 605; UPDATE auto_campaigns SET status = 'hoàn thành' WHERE id = 605;
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon() + interval '2 minutes');
-- A3 lẻ
UPDATE auto_campaigns SET status = 'hoàn thành', schedule_end_date = now() + interval '9 days', refresh_data = false WHERE id = 606;
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 606; UPDATE auto_campaigns SET status = 'hoàn thành' WHERE id = 606;
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon() + interval '3 minutes');
-- A4 (hai chiến dịch)
INSERT INTO auto_staff_device_presence (instance_id, staff_id, organization_id, device_label, app_version, started_at, last_seen_at, ended_at)
VALUES (gen_random_uuid(), 1, 1, 'Windows', '11.0.0', now() - interval '2 days', fx_noon() - interval '1 day', fx_noon() - interval '1 day');
UPDATE auto_campaigns SET status = 'chờ xử lý' WHERE id = 604;
INSERT INTO auto_campaigns (id, name, action_id, account_id, status, staff_id, organization_id, schedule, schedule_end_date)
VALUES (608, 'Kết bạn mới', 'facebook_add_friend', 502, 'chờ xử lý', 1, 1, fx_noon() - interval '2 hours', fx_noon() + interval '5 days');
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 502;
UPDATE auto_campaigns SET schedule = fx_noon() - interval '1 hour' WHERE id = 604;
SELECT private.aka_agent_proactive_tick(fx_noon() + interval '5 minutes');
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon() + interval '6 minutes');
-- nhắc lại A1 601 sau 25 giờ
SELECT private.aka_agent_proactive_tick(fx_noon() + interval '25 hours');
\set QUIET 0
\pset tuples_only on
\pset format unaligned
SELECT json_build_object(
  'notifications', (SELECT json_agg(json_build_object('id', n.id, 'payload', n.payload, 'content', n.content_snapshot, 'title', n.app_title,
                      'body', n.app_body, 'eventType', n.event_type, 'severity', n.severity) ORDER BY n.id)
                      FROM auto_notifications n WHERE n.event_type = 'assistant.proactive'),
  'state', public.aka_agent_control_assistant_proactive(1, 1, 'state', '{}'));
