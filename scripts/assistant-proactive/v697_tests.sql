-- V697 behaviour checks (Trợ lý aka chủ động, đợt 1). Chạy sau scripts/assistant-proactive/pgbase.sh + V697 (smoke_v697.sh).
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION public.fixture_assert(p_ok boolean, p_message text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', p_message; END IF;
  RETURN 'ok  - ' || p_message;
END $$;
-- Thông báo chiến dịch như trigger capture_campaign tạo (pending, có payload).
CREATE OR REPLACE FUNCTION public.fx_campaign_notice(p_campaign bigint, p_to text, p_note text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE c public.auto_campaigns%ROWTYPE; v integer;
BEGIN
  SELECT * INTO c FROM public.auto_campaigns WHERE id = p_campaign;
  INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, severity, campaign_id, account_id, entity_key, occurred_at,
      deliver_after, dedupe_key, payload)
  VALUES (c.organization_id, c.staff_id, 'campaign.status_changed', 'warning', c.id, c.account_id, 'campaign:' || c.id, now(), now() + interval '30 seconds',
      'fx:' || gen_random_uuid(), jsonb_build_object('campaignId', c.id, 'campaignName', c.name, 'actionId', c.action_id, 'accountId', c.account_id,
        'fromStatus', 'đang chạy', 'toStatus', p_to, 'note', p_note, 'changedAt', now(), 'source', 'desktop'));
  GET DIAGNOSTICS v = ROW_COUNT;
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION public.fx_account_notice(p_account bigint, p_event text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE a public.auto_accounts%ROWTYPE; v integer;
BEGIN
  SELECT * INTO a FROM public.auto_accounts WHERE id = p_account;
  INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, severity, account_id, entity_key, occurred_at, deliver_after,
      dedupe_key, payload)
  VALUES (a.organization_id, a.staff_id, 'account.status_changed', 'critical', a.id, 'account:' || a.id, now(), now() + interval '30 seconds',
      'fxa:' || gen_random_uuid(), jsonb_build_object('accountId', a.id, 'accountName', a.name, 'platform', a.flatform_type, 'kind', 'login',
        'event', p_event, 'changedAt', now(), 'source', 'desktop'));
  GET DIAGNOSTICS v = ROW_COUNT;
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION public.fx_mode(p jsonb) RETURNS void LANGUAGE sql AS $$
  UPDATE public.auto_system_settings SET value = p::text WHERE key = 'ai_assistant.proactive'
$$;
CREATE OR REPLACE FUNCTION public.fx_reset() RETURNS void LANGUAGE sql AS $$
  DELETE FROM private.auto_assistant_signals; DELETE FROM private.auto_assistant_signal_prefs;
  DELETE FROM public.auto_notifications WHERE event_type IN ('assistant.proactive', 'campaign.status_changed', 'account.status_changed');
$$;
-- Giờ giữa trưa hôm nay theo giờ Việt Nam (ngoài giờ yên lặng, khung dò A4, phút chia hết cho 5).
CREATE OR REPLACE FUNCTION public.fx_noon() RETURNS timestamptz LANGUAGE sql AS $$
  SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '12 hours') AT TIME ZONE 'Asia/Ho_Chi_Minh'
$$;
-- Đẩy lùi mốc phát hiện để qua thời gian chờ gom.
CREATE OR REPLACE FUNCTION public.fx_age(p interval) RETURNS void LANGUAGE sql AS $$
  UPDATE private.auto_assistant_signals SET detected_at = public.fx_noon() - p, last_seen_at = public.fx_noon() - p WHERE status IN ('pending', 'shadow')
$$;
CREATE OR REPLACE FUNCTION public.fx_count(p_type text) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.auto_notifications WHERE event_type = p_type
$$;

-- Dữ liệu: tổ chức 1, nhân viên 1 (Hà, admin akaBiz) và 2 (Nam). Bật thông báo thật, máy iPhone, email đã xác minh.
UPDATE public.auto_system_settings SET value = 'true' WHERE key = 'notifications.enabled';
UPDATE public.auto_system_settings SET value = 'live' WHERE key = 'notifications.delivery_mode';
UPDATE public.org_staff SET is_admin_akabiz = (id = 1);
INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, staff_id, organization_id, is_zalo_server)
VALUES (501, 'Zalo Lan', 'zalo', 'đã đăng nhập', 1, 1, false), (502, 'FB Hoa 0912345678', 'facebook', 'chưa đăng nhập', 1, 1, false),
       (503, 'Zalo Server', 'zalo', 'đã đăng nhập', 2, 1, true);
INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, staff_id, organization_id, note, schedule, schedule_end_date, refresh_data)
VALUES (601, 'Chăm khách tháng 11', 'zalo_message_phone', 501, 'tạm dừng', 1, 1, 'Tài khoản bị Zalo tạm khoá nhắn tin người lạ', now(), now() + interval '10 days', false),
       (602, 'Mời hội thảo', 'zalo_message_phone', 501, 'tạm dừng', 1, 1, 'Dừng sau 4 data lỗi liên tiếp', now(), now() + interval '10 days', false),
       (603, 'Nhắn bạn mới', 'zalo_message_friend', 501, 'tạm dừng', 1, 1, 'Mất kết nối', now(), now() + interval '10 days', false),
       (604, 'Đăng nhóm', 'facebook_group_post', 502, 'chờ xử lý', 1, 1, NULL, now() - interval '1 hour', now() + interval '10 days', false),
       (605, 'Hết data', 'zalo_message_phone', 501, 'hoàn thành', 1, 1, NULL, now(), now() + interval '5 days', false),
       (606, 'Làm mới mỗi ngày', 'zalo_message_phone', 501, 'hoàn thành', 1, 1, NULL, now(), now() + interval '5 days', true),
       (607, 'Server', 'zalo_message_phone', 503, 'tạm dừng', 2, 1, 'Zalo báo lỗi', now(), now() + interval '5 days', false);
INSERT INTO public.auto_control_sessions (id, staff_id, organization_id, client_type, expires_at)
VALUES ('00000000-0000-0000-0000-000000000001', 1, 1, 'native', now() + interval '30 days');
INSERT INTO public.auto_notification_devices (staff_id, organization_id, control_session_id, installation_id, platform, bundle_id, provider, push_token,
    apns_environment, permission_status, is_enabled, is_active, app_version)
VALUES (1, 1, '00000000-0000-0000-0000-000000000001', gen_random_uuid(), 'ios', 'net.akabiz.agent', 'apns', repeat('ab', 32), 'production',
    'granted', true, true, '1.2.0');
INSERT INTO public.auto_email_notification_settings (staff_id, organization_id, is_enabled, recipient_emails, verified_emails, push_enabled)
VALUES (1, 1, true, ARRAY['ha@example.com'], ARRAY['ha@example.com'], true)
ON CONFLICT (staff_id) DO UPDATE SET is_enabled = true, recipient_emails = EXCLUDED.recipient_emails, verified_emails = EXCLUDED.verified_emails, push_enabled = true;
\set QUIET 0
\pset tuples_only on
\pset format unaligned

\echo '== cấu trúc và quyền'
SELECT fixture_assert((SELECT pg_get_constraintdef(oid) LIKE '%assistant.proactive%' FROM pg_constraint WHERE conname = 'auto_notifications_event_type_check'), 'loại assistant.proactive');
SELECT fixture_assert((SELECT value = '{"mode":"off"}' FROM auto_system_settings WHERE key = 'ai_assistant.proactive'), 'thiết lập mặc định off');
SELECT fixture_assert(has_function_privilege('service_role', 'public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)', 'EXECUTE')
                      AND NOT has_function_privilege('anon', 'public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)', 'EXECUTE')
                      AND NOT has_function_privilege('aka_agent_desktop', 'private.aka_agent_proactive_tick(timestamptz)', 'EXECUTE')
                      AND NOT has_function_privilege('service_role', 'private.aka_agent_proactive_emit(bigint,bigint,bigint[],text,boolean,boolean,timestamptz)', 'EXECUTE'),
                      'RPC chỉ service_role, hàm nội bộ không ai gọi được');

\echo '== off: không ghi, thông báo cũ đi như trước'
SELECT fixture_assert(fx_campaign_notice(601, 'tạm dừng', 'Tài khoản bị khoá') = 1, 'off: thông báo cũ vẫn được tạo');
SELECT fixture_assert((SELECT count(*) = 0 FROM private.auto_assistant_signals), 'off: không có tín hiệu');
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon()) ->> 'mode') = 'off', 'off: bộ chọn không làm gì');

\echo '== shadow: chỉ ghi'
SELECT fx_reset(); SELECT fx_mode('{"mode":"shadow"}');
SELECT fixture_assert(fx_campaign_notice(601, 'tạm dừng', 'Tài khoản bị khoá') = 1, 'shadow: thông báo cũ vẫn được tạo');
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and(status = 'shadow' AND code = 'A1') FROM private.auto_assistant_signals), 'shadow: một tín hiệu A1 ghi bóng');
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert(fx_count('assistant.proactive') = 0, 'shadow: không gửi tin chủ động');
SELECT fixture_assert((SELECT (public.aka_agent_control_assistant_proactive(1, 1, 'state', '{}') -> 'todo') = '[]'::jsonb), 'shadow: dải việc cần làm rỗng');

\echo '== admin_akabiz: admin gửi, người khác ghi bóng'
SELECT fx_reset(); SELECT fx_mode('{"mode":"admin_akabiz"}');
SELECT fixture_assert(fx_campaign_notice(601, 'tạm dừng', 'Tài khoản bị khoá') = 0, 'admin: thông báo cũ bị thay (không chèn)');
SELECT fixture_assert(fx_campaign_notice(607, 'tạm dừng', 'Zalo báo lỗi') = 1, 'người không phải admin: thông báo cũ vẫn đi');
SELECT fixture_assert((SELECT string_agg(staff_id || ':' || status, ',' ORDER BY staff_id) = '1:pending,2:shadow' FROM private.auto_assistant_signals),
                      'tín hiệu: admin chờ gửi, người kia ghi bóng');

\echo '== gom và chờ gom'
SELECT fx_reset();
SELECT fixture_assert(fx_campaign_notice(601, 'tạm dừng', 'Tài khoản bị khoá nhắn tin người lạ tới 09:45') = 0
                      AND fx_campaign_notice(602, 'tạm dừng', 'Dừng sau 4 data lỗi') = 0 AND fx_campaign_notice(603, 'tạm dừng', 'Mất kết nối') = 0,
                      'ba chiến dịch dừng cùng lúc: cả ba thông báo cũ bị thay');
SELECT fixture_assert(fx_campaign_notice(601, 'tạm dừng', 'Lần hai') = 0, 'cùng chiến dịch dừng lần nữa: thay');
SELECT fixture_assert((SELECT count(*) = 3 FROM private.auto_assistant_signals), 'gộp vào tín hiệu đang mở');
UPDATE private.auto_assistant_signals SET detected_at = fx_noon() - interval '20 seconds';
SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert(fx_count('assistant.proactive') = 0, 'vừa phát hiện (< 60 giây): chưa gửi');
SELECT fx_age('2 minutes');
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon()) ->> 'sent')::integer = 1, 'qua thời gian chờ: gửi đúng một tin');
SELECT fixture_assert((SELECT app_title = '3 chiến dịch đã tạm dừng' AND content_status = 'ready' AND severity = 'critical'
                         AND payload -> 'actions' -> 0 ->> 'kind' = 'open_campaigns' AND jsonb_array_length(payload -> 'actions' -> 0 -> 'campaignIds') = 3
                         AND payload ->> 'level' = 'time-sensitive' AND payload ->> 'group' = 'todo'
                       FROM auto_notifications WHERE event_type = 'assistant.proactive'), 'tin gom: tiêu đề, nút xem 3 chiến dịch, mức khẩn');
SELECT fixture_assert((SELECT count(*) = 3 AND bool_and(status = 'sent' AND notification_id IS NOT NULL) FROM private.auto_assistant_signals), 'ba tín hiệu đã gửi');
SELECT fixture_assert((SELECT count(*) = 1 FROM ai_message m JOIN auto_notifications n ON n.id = m.notification_id WHERE n.event_type = 'assistant.proactive'
                         AND m.answer_json -> 'notice' -> 'content' -> 'actions' -> 0 ->> 'kind' = 'open_campaigns'), 'tin vào hộp Trợ lý aka kèm nút');
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and(status = 'pending' AND channel = 'push') FROM auto_notification_deliveries d
                       JOIN auto_notifications n ON n.id = d.notification_id WHERE n.event_type = 'assistant.proactive'), 'một lượt đẩy tới iPhone, không email');
SELECT fixture_assert((SELECT sent_count = 1 FROM private.auto_assistant_signal_prefs WHERE staff_id = 1 AND code = 'A1'), 'đếm đã gửi');

\echo '== dải "Cần bạn xử lý"'
SELECT fixture_assert((SELECT jsonb_array_length(public.aka_agent_control_assistant_proactive(1, 1, 'state', '{}') -> 'todo') = 3), 'dải có 3 việc');
SELECT fixture_assert((SELECT x -> 'actions' -> 0 ->> 'kind' = 'resume_campaign' AND (x ->> 'assistantItemId') IS NOT NULL
                       FROM jsonb_array_elements(public.aka_agent_control_assistant_proactive(1, 1, 'state', '{}') -> 'todo') x
                       WHERE (x ->> 'campaignId')::bigint = 601), 'mục từng chiến dịch có nút Tiếp tục và mã mục hộp');
UPDATE auto_campaigns SET status = 'chờ xử lý' WHERE id = 602;
SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert((SELECT status = 'resolved' FROM private.auto_assistant_signals WHERE campaign_id = 602), 'chiến dịch chạy lại: việc tự hết');
SELECT fixture_assert((SELECT jsonb_array_length(public.aka_agent_control_assistant_proactive(1, 1, 'state', '{}') -> 'todo') = 2), 'dải còn 2 việc');

\echo '== việc tự hết trước khi gửi'
SELECT fx_reset(); SELECT fx_mode('{"mode":"all"}');
UPDATE auto_campaigns SET status = 'tạm dừng' WHERE id = 602;
SELECT fx_campaign_notice(602, 'tạm dừng', 'x'); SELECT fx_age('5 minutes');
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 602;
SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert(fx_count('assistant.proactive') = 0 AND (SELECT status = 'dropped' FROM private.auto_assistant_signals), 'đã chạy lại trước khi gửi: không gửi');
UPDATE auto_campaigns SET status = 'tạm dừng' WHERE id = 602;

\echo '== giờ yên lặng'
SELECT fx_reset();
SELECT fx_campaign_notice(601, 'tạm dừng', 'x'); SELECT fx_age('5 minutes');
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon() + interval '10 hours') ->> 'quiet')::boolean
                      AND fx_count('assistant.proactive') = 0, '22:00: giữ lại');
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon() + interval '19 hours') ->> 'sent')::integer = 1, '07:00 hôm sau: gửi');

\echo '== không đẩy lặp trong 24 giờ, trần mỗi ngày, 5 tin chưa đọc'
UPDATE auto_campaigns SET status = 'chờ xử lý' WHERE id = 601;
SELECT private.aka_agent_proactive_tick(fx_noon());
UPDATE auto_campaigns SET status = 'tạm dừng' WHERE id = 601;
SELECT fx_campaign_notice(601, 'tạm dừng', 'lần hai'); SELECT fx_age('5 minutes');
SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert((SELECT count(*) = 2 FROM auto_notifications WHERE event_type = 'assistant.proactive'), 'dừng lại lần hai: vẫn vào hộp');
SELECT fixture_assert((SELECT count(*) = 1 FROM auto_notification_deliveries d JOIN auto_notifications n ON n.id = d.notification_id
                       WHERE n.event_type = 'assistant.proactive' AND d.status = 'pending'), 'lần hai trong 24 giờ: không đẩy lại');
SELECT fx_reset(); SELECT fx_mode('{"mode":"all","dailyCap":0,"stuckExtra":0}');
SELECT fx_campaign_notice(603, 'tạm dừng', 'x'); SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert(fx_count('assistant.proactive') = 1 AND NOT EXISTS (SELECT 1 FROM auto_notification_deliveries d JOIN auto_notifications n ON n.id = d.notification_id
                       WHERE n.event_type = 'assistant.proactive'), 'hết trần: vào hộp, không đẩy');
SELECT fx_mode('{"mode":"all"}');

\echo '== A2 tài khoản mất đăng nhập (qua trigger capture production, người có đăng ký thông báo tài khoản)'
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 502;
SELECT fx_reset();
INSERT INTO auto_notification_subscriptions (staff_id, organization_id, event_type, scope, is_enabled)
VALUES (1, 1, 'account.status_changed', 'own', true);
UPDATE auto_accounts SET login_status = 'chưa đăng nhập' WHERE id = 502;
SELECT fixture_assert(fx_count('account.status_changed') = 0 AND (SELECT status = 'pending' FROM private.auto_assistant_signals WHERE code = 'A2'),
                      'đăng xuất: thông báo cũ bị thay, có tín hiệu A2');
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert((SELECT app_title = 'Tài khoản mất đăng nhập' AND app_body LIKE '%giữ 1 chiến dịch%' AND app_body NOT LIKE '%0912345678%'
                         AND payload -> 'actions' -> 0 ->> 'kind' = 'relogin_account' AND (payload -> 'actions' -> 0 ->> 'accountId')::bigint = 502
                       FROM auto_notifications WHERE event_type = 'assistant.proactive'), 'tin A2: nút đăng nhập lại, che số điện thoại, đếm chiến dịch bị giữ');
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 502;
SELECT fixture_assert(fx_count('account.status_changed') = 1, 'đăng nhập lại sau khi đã báo: thông báo đăng nhập vẫn đi');
SELECT fixture_assert((SELECT status = 'resolved' FROM private.auto_assistant_signals WHERE code = 'A2'), 'A2 tự hết khi đăng nhập lại');
SELECT fx_reset();
UPDATE auto_accounts SET login_status = 'chưa đăng nhập' WHERE id = 502;
UPDATE auto_accounts SET login_status = 'checkpoint' WHERE id = 502;
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and(data ->> 'event' = 'checkpoint') FROM private.auto_assistant_signals WHERE code = 'A2'),
                      'đăng xuất rồi checkpoint: một tín hiệu, cập nhật lý do');
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 502;
SELECT fixture_assert(fx_count('account.status_changed') = 0, 'đăng nhập lại khi tin chưa gửi: bỏ thông báo đăng nhập');
SELECT fixture_assert((SELECT status = 'dropped' FROM private.auto_assistant_signals WHERE code = 'A2'), 'và bỏ tín hiệu');

\echo '== A2 với người chưa bật thông báo tài khoản (trigger trên auto_accounts)'
SELECT fx_reset(); DELETE FROM auto_notification_subscriptions WHERE event_type = 'account.status_changed';
UPDATE auto_accounts SET login_status = 'checkpoint' WHERE id = 502;
SELECT fixture_assert((SELECT status = 'pending' AND data ->> 'event' = 'checkpoint' AND account_id = 502 FROM private.auto_assistant_signals WHERE code = 'A2'),
                      'không đăng ký thông báo: vẫn có tín hiệu A2');
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert((SELECT app_title = 'Tài khoản cần xác minh' FROM auto_notifications WHERE event_type = 'assistant.proactive'), 'tin A2 checkpoint');
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 502;
SELECT fixture_assert((SELECT status = 'resolved' FROM private.auto_assistant_signals WHERE code = 'A2'), 'đăng nhập lại: tự hết');
SELECT fx_reset();
INSERT INTO auto_accounts (id, name, flatform_type, login_status, staff_id, organization_id) VALUES (504, 'FB rảnh', 'facebook', 'đã đăng nhập', 1, 1);
UPDATE auto_accounts SET login_status = 'chưa đăng nhập' WHERE id = 504;
SELECT fixture_assert(NOT EXISTS (SELECT 1 FROM private.auto_assistant_signals), 'tài khoản không giữ chiến dịch nào: không báo');
INSERT INTO auto_notification_subscriptions (staff_id, organization_id, event_type, scope, is_enabled)
VALUES (1, 1, 'account.status_changed', 'own', true);
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 504;
UPDATE auto_accounts SET login_status = 'chưa đăng nhập' WHERE id = 504;
SELECT fixture_assert((SELECT count(*) = 1 FROM auto_notifications WHERE event_type = 'account.status_changed' AND payload ->> 'event' = 'logout')
                      AND NOT EXISTS (SELECT 1 FROM private.auto_assistant_signals), 'không giữ chiến dịch, có đăng ký: thông báo cũ đi như trước');
DELETE FROM auto_notification_subscriptions WHERE event_type = 'account.status_changed';
SELECT fx_reset(); UPDATE auto_accounts SET is_delete = true WHERE id = 504;

\echo '== A1 / A3 với người chưa bật loại đó (trigger trên auto_campaigns)'
SELECT fx_reset(); UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 603;
UPDATE auto_campaigns SET status = 'tạm dừng', note = 'Dừng sau 4 data lỗi liên tiếp' WHERE id = 603;
SELECT fixture_assert(fx_count('campaign.status_changed') = 0 AND (SELECT code = 'A1' AND status = 'pending' AND data ->> 'note' = 'Dừng sau 4 data lỗi liên tiếp'
                         FROM private.auto_assistant_signals), 'hệ thống tạm dừng: có A1 dù không bật thông báo tạm dừng');
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 603;
SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fx_reset();
UPDATE auto_campaigns SET status = 'tạm dừng', note = NULL WHERE id = 603;
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 603;
UPDATE auto_campaigns SET status = 'tạm dừng', note = 'Đang chờ tạm dừng sau data hiện tại' WHERE id = 603;
SELECT fixture_assert(NOT EXISTS (SELECT 1 FROM private.auto_assistant_signals), 'khách tự tạm dừng (ghi chú trống / câu chờ): không A1');
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 605;
UPDATE auto_campaigns SET status = 'hoàn thành' WHERE id = 605;
SELECT fixture_assert((SELECT code = 'A3' FROM private.auto_assistant_signals), 'chạy hết data: A3 qua trigger chiến dịch');
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 606;
UPDATE auto_campaigns SET status = 'hoàn thành' WHERE id = 606;
SELECT fixture_assert((SELECT count(*) = 1 FROM private.auto_assistant_signals), 'làm mới data: không A3');
SELECT fx_mode('{"mode":"off"}');
UPDATE auto_campaigns SET status = 'đang chạy' WHERE id = 602; UPDATE auto_campaigns SET status = 'tạm dừng' WHERE id = 602;
SELECT fixture_assert((SELECT count(*) = 1 FROM private.auto_assistant_signals), 'off: trigger chiến dịch không ghi');
SELECT fx_mode('{"mode":"all"}');
UPDATE auto_campaigns SET status = 'tạm dừng', note = 'Dừng sau 4 data lỗi liên tiếp' WHERE id = 603;

\echo '== A3 hết data khi lịch còn ngày'
SELECT fx_reset();
SELECT fixture_assert(fx_campaign_notice(605, 'hoàn thành', NULL) = 0, 'hết data: thông báo hoàn thành bị thay');
SELECT fixture_assert((SELECT code = 'A3' FROM private.auto_assistant_signals), 'hết data: A3');
SELECT fixture_assert(fx_campaign_notice(606, 'hoàn thành', NULL) = 1, 'làm mới data mỗi ngày: không A3, thông báo cũ đi');
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon());
SELECT fixture_assert((SELECT payload -> 'actions' -> 0 ->> 'kind' = 'add_data' AND payload ->> 'level' = 'active' FROM auto_notifications
                       WHERE event_type = 'assistant.proactive'), 'tin A3: nút thêm data, mức thường');

\echo '== A4 app máy tính chưa mở'
SELECT fx_reset();
UPDATE auto_accounts SET login_status = 'đã đăng nhập' WHERE id = 502;
INSERT INTO auto_staff_device_presence (instance_id, staff_id, organization_id, device_label, app_version, started_at, last_seen_at, ended_at)
VALUES (gen_random_uuid(), 1, 1, 'Windows', '11.0.0', now() - interval '2 days', fx_noon() - interval '1 day', fx_noon() - interval '1 day');
UPDATE auto_campaigns SET schedule = fx_noon() - interval '1 hour' WHERE id = 604;
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon()) ->> 'detected')::integer = 1, 'dò thấy một người');
SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon() + interval '5 minutes');
SELECT fixture_assert((SELECT app_title = 'App máy tính chưa mở' AND app_body LIKE '%Đăng nhóm%'
                         AND payload -> 'actions' -> 0 ->> 'kind' = 'open_campaign' AND (payload -> 'actions' -> 0 ->> 'campaignId')::bigint = 604
                         AND payload ->> 'category' = 'aka.proactive.open_campaign'
                       FROM auto_notifications WHERE event_type = 'assistant.proactive'), 'tin A4: nút xem chiến dịch');
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon() + interval '10 minutes') ->> 'detected')::integer = 0, 'không báo lại trong ngày');
INSERT INTO auto_staff_device_presence (instance_id, staff_id, organization_id, device_label, app_version, started_at, last_seen_at)
VALUES (gen_random_uuid(), 1, 1, 'Windows', '11.0.0', fx_noon() + interval '11 minutes', fx_noon() + interval '12 minutes');
SELECT private.aka_agent_proactive_tick(fx_noon() + interval '13 minutes');
SELECT fixture_assert((SELECT status = 'resolved' FROM private.auto_assistant_signals WHERE code = 'A4'), 'mở app: A4 tự hết');

\echo '== nhắc lại sau 24 giờ kèm email'
SELECT fx_reset();
SELECT fx_campaign_notice(601, 'tạm dừng', 'x'); SELECT fx_age('5 minutes'); SELECT private.aka_agent_proactive_tick(fx_noon());
UPDATE private.auto_assistant_signals SET sent_at = fx_noon() - interval '25 hours';
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon()) ->> 'reminded')::integer = 1, 'nhắc lại một lần');
SELECT fixture_assert((SELECT app_title LIKE 'Vẫn chưa xử lý%' FROM auto_notifications WHERE dedupe_key LIKE 'proactive:remind:%')
                      AND EXISTS (SELECT 1 FROM auto_notification_deliveries d JOIN auto_notifications n ON n.id = d.notification_id
                                   WHERE n.dedupe_key LIKE 'proactive:remind:%' AND d.channel = 'email' AND d.status = 'pending'), 'tin nhắc có email');
SELECT fixture_assert((private.aka_agent_proactive_tick(fx_noon()) ->> 'reminded')::integer = 0, 'không nhắc lần hai');

\echo '== phản hồi và cài đặt'
SELECT fixture_assert((SELECT (public.aka_agent_control_assistant_proactive(1, 1, 'acted', jsonb_build_object('notificationId', id, 'action', 'resume_campaign')) ->> 'ok')::boolean
                       FROM auto_notifications WHERE dedupe_key LIKE 'proactive:new:%'), 'bấm nút: ok');
SELECT fixture_assert((SELECT acted_action = 'resume_campaign' FROM private.auto_assistant_signals WHERE campaign_id = 601)
                      AND (SELECT read_at IS NOT NULL FROM auto_notifications WHERE dedupe_key LIKE 'proactive:new:%'), 'bấm nút: ghi việc đã làm và đánh đã đọc');
SELECT fixture_assert((SELECT public.aka_agent_control_assistant_proactive(2, 1, 'feedback', jsonb_build_object('notificationId', id, 'value', 'mute')) ->> 'code'
                       FROM auto_notifications WHERE dedupe_key LIKE 'proactive:new:%') = 'notification_not_found', 'tin của người khác: từ chối');
SELECT fixture_assert((SELECT (public.aka_agent_control_assistant_proactive(1, 1, 'feedback', jsonb_build_object('notificationId', id, 'value', 'mute')) ->> 'ok')::boolean
                       FROM auto_notifications WHERE dedupe_key LIKE 'proactive:new:%'), 'đừng báo loại này');
SELECT fixture_assert((public.aka_agent_control_assistant_proactive(1, 1, 'state', '{}') -> 'prefs' ->> 'A1') = 'off', 'cài đặt A1 tắt');
SELECT fixture_assert(fx_campaign_notice(602, 'tạm dừng', 'x') = 1, 'A1 đã tắt: thông báo cũ đi như trước');
SELECT fixture_assert((public.aka_agent_control_assistant_proactive(1, 1, 'set_pref', '{"code":"A1","mode":"on"}') -> 'prefs' ->> 'A1') = 'on', 'bật lại');
SELECT fixture_assert((public.aka_agent_control_assistant_proactive(1, 1, 'nope', '{}') ->> 'code') = 'invalid_action'
                      AND (public.aka_agent_control_assistant_proactive(1, 2, 'state', '{}') ->> 'code') = 'staff_not_found', 'lệnh sai / sai tổ chức');

\echo '== an toàn'
INSERT INTO auto_notifications (organization_id, staff_id, event_type, severity, campaign_id, entity_key, occurred_at, deliver_after, dedupe_key, payload)
VALUES (1, 1, 'campaign.status_changed', 'info', 9999, 'campaign:9999', now(), now(), 'fx-missing', '{"toStatus":"hoàn thành"}');
SELECT fixture_assert((SELECT count(*) = 1 FROM auto_notifications WHERE dedupe_key = 'fx-missing'), 'chiến dịch không có: thông báo cũ đi, không lỗi');
SELECT fx_mode('{"mode":"all","signals":{"A1":false}}');
SELECT fixture_assert(fx_campaign_notice(603, 'tạm dừng', 'x') = 1, 'tắt riêng A1 trong thiết lập: thông báo cũ đi');
UPDATE auto_system_settings SET value = 'not json' WHERE key = 'ai_assistant.proactive';
SELECT fixture_assert(fx_campaign_notice(603, 'tạm dừng', 'y') = 1 AND (private.aka_agent_proactive_tick(fx_noon()) ->> 'mode') = 'off', 'thiết lập hỏng: coi như off');
\echo 'DONE'
