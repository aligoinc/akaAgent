-- V739 (Trung tâm AI) behaviour checks. Chạy bằng scripts/ai-core/v739-smoke.sh (nền pgbase-v739.sh + V739).
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION public.fixture_assert(p_ok boolean, p_message text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', p_message; END IF;
  RETURN 'ok  - ' || p_message;
END $$;
CREATE OR REPLACE FUNCTION public.fx_cfg(p jsonb) RETURNS void LANGUAGE sql AS $$
  UPDATE public.auto_system_settings SET value = p::text WHERE key = 'ai_core.config'
$$;
CREATE OR REPLACE FUNCTION public.fx_vn(p_time time, p_days integer DEFAULT 0) RETURNS timestamptz LANGUAGE sql AS $$
  SELECT ((date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') + make_interval(days => p_days) + p_time) AT TIME ZONE 'Asia/Ho_Chi_Minh')
$$;
CREATE OR REPLACE FUNCTION public.fx_rpc(p_action text, p jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.aka_agent_ai_core(p_action, p)
$$;
CREATE OR REPLACE FUNCTION public.fx_sig(p_staff bigint, p_code text, p_campaign bigint, p_account bigint, p_data jsonb) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO private.auto_assistant_signals (staff_id, organization_id, code, subject_key, campaign_id, account_id, data, status)
  VALUES (p_staff, 1, p_code, CASE WHEN p_campaign IS NOT NULL THEN 'campaign:' || p_campaign WHEN p_account IS NOT NULL THEN 'account:' || p_account
                                   ELSE 'x' END || ':' || gen_random_uuid(), p_campaign, p_account, p_data, 'pending')
  RETURNING id
$$;
-- Nhận việc của vai rồi trả {jobId, role} để các lệnh sau gửi kèm (không có token: dùng nội bộ).
SELECT fixture_assert(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'private' AND table_name LIKE 'ai\_core\_%'
                        AND (column_name ILIKE '%token%' OR column_name ILIKE '%secret%')), 'bảng Trung tâm AI không có cột token / secret');
CREATE OR REPLACE FUNCTION public.fx_take(p_role text, p_kinds text[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  r := public.aka_agent_ai_core('next', jsonb_build_object('role', p_role, 'workerId', 'thu-' || p_role)
        || CASE WHEN p_kinds IS NOT NULL THEN jsonb_build_object('kinds', to_jsonb(p_kinds)) ELSE '{}'::jsonb END);
  IF r -> 'job' IS NULL OR jsonb_typeof(r -> 'job') = 'null' THEN RETURN NULL; END IF;
  IF r -> 'job' ? 'token' THEN RAISE EXCEPTION 'việc trả về còn token'; END IF;
  RETURN jsonb_build_object('jobId', r -> 'job' -> 'jobId', 'role', p_role, 'kind', r -> 'job' ->> 'kind',
           'payload', r -> 'job' -> 'payload', 'owner', r -> 'owner');
END $$;
CREATE OR REPLACE FUNCTION public.fx_reset() RETURNS void LANGUAGE sql AS $$
  DELETE FROM private.ai_core_notices; DELETE FROM private.ai_core_news; DELETE FROM private.ai_core_topic_followers;
  DELETE FROM private.ai_core_topics WHERE NOT is_platform; DELETE FROM private.ai_core_reports; DELETE FROM private.ai_core_memory;
  DELETE FROM private.ai_core_jobs; DELETE FROM private.ai_core_state; DELETE FROM private.ai_core_workers;
  DELETE FROM private.auto_assistant_signals; DELETE FROM private.auto_assistant_signal_prefs;
  DELETE FROM public.auto_notifications WHERE event_type = 'assistant.proactive';
$$;

-- Dữ liệu: tổ chức 1, nhân viên 1 (Hà, admin akaBiz) và 2 (Nam). Thông báo thật, máy iPhone của Hà, hộp Trợ lý aka bật cho mọi người.
UPDATE public.auto_system_settings SET value = 'true' WHERE key = 'notifications.enabled';
UPDATE public.auto_system_settings SET value = 'live' WHERE key = 'notifications.delivery_mode';
UPDATE public.org_staff SET is_admin_akabiz = (id = 1), name = CASE WHEN id = 1 THEN 'Trần Thu Hà' ELSE name END;
ALTER TABLE public.chat_zalo_conversation ADD COLUMN IF NOT EXISTS chat_zalo_account_organization_id bigint,
  ADD COLUMN IF NOT EXISTS last_activity_at timestamptz, ADD COLUMN IF NOT EXISTS is_hidden boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_incoming_at timestamptz, ADD COLUMN IF NOT EXISTS last_outgoing_at timestamptz,
  ADD COLUMN IF NOT EXISTS unhandled_incoming_count integer DEFAULT 0;
INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, staff_id, organization_id, is_zalo_server)
VALUES (501, 'Zalo Lan', 'zalo', 'đã đăng nhập', 1, 1, false), (502, 'FB Hoa 0912345678', 'facebook', 'chưa đăng nhập', 1, 1, false),
       (503, 'Zalo Nam', 'zalo', 'đã đăng nhập', 2, 1, false);
INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, staff_id, organization_id, note, schedule, schedule_end_date, refresh_data, last_run_at)
VALUES (601, 'Chăm khách tháng 11', 'zalo_message_phone', 501, 'tạm dừng', 1, 1, 'Tài khoản bị Zalo tạm khoá nhắn tin người lạ', now(), now() + interval '10 days', false, now() - interval '1 hour'),
       (602, 'Mời hội thảo', 'zalo_message_phone', 501, 'đang chạy', 1, 1, NULL, now(), now() + interval '10 days', false, now() - interval '10 minutes'),
       (603, 'Đăng nhóm', 'facebook_group_post', 502, 'chờ xử lý', 1, 1, NULL, now() - interval '1 hour', now() + interval '10 days', false, now() - interval '3 hours'),
       (604, '[Quy trình] Chào khách', 'zalo_message_phone', 501, 'đang chạy', 1, 1, NULL, now(), now() + interval '10 days', false, now()),
       (607, 'Của Nam', 'zalo_message_phone', 503, 'đang chạy', 2, 1, NULL, now(), now() + interval '5 days', false, now() - interval '1 hour');
-- 602 gửi đều: 100 thành công 24 giờ qua, còn 120 data chờ (1,2 ngày).
INSERT INTO public.auto_campaign_details (campaign_id, action_code, status, is_delete, created_at, account_id)
SELECT 602, 'zalo_message_phone', 'thành công', false, now() - (g || ' minutes')::interval, 501 FROM generate_series(1, 100) g;
INSERT INTO public.auto_campaign_input_data (campaign_id, status) SELECT 602, 'chờ xử lý' FROM generate_series(1, 120);
INSERT INTO public.auto_control_sessions (id, staff_id, organization_id, client_type, expires_at)
VALUES ('00000000-0000-0000-0000-000000000001', 1, 1, 'native', now() + interval '30 days');
INSERT INTO public.auto_notification_devices (staff_id, organization_id, control_session_id, installation_id, platform, bundle_id, provider, push_token,
    apns_environment, permission_status, is_enabled, is_active, app_version)
VALUES (1, 1, '00000000-0000-0000-0000-000000000001', gen_random_uuid(), 'ios', 'net.akabiz.agent', 'apns', repeat('ab', 32), 'production',
    'granted', true, true, '1.4.0');
INSERT INTO public.auto_email_notification_settings (staff_id, organization_id, is_enabled, recipient_emails, verified_emails, push_enabled)
VALUES (1, 1, true, ARRAY['ha@example.com'], ARRAY['ha@example.com'], true)
ON CONFLICT (staff_id) DO UPDATE SET is_enabled = true, recipient_emails = EXCLUDED.recipient_emails, verified_emails = EXCLUDED.verified_emails, push_enabled = true;
\set QUIET 0
\pset tuples_only on
\pset format unaligned

\echo '== cấu trúc và quyền'
SELECT fixture_assert((SELECT value::jsonb ->> 'mode' = 'off' FROM auto_system_settings WHERE key = 'ai_core.config'), 'thiết lập mặc định off');
SELECT fixture_assert(has_function_privilege('service_role', 'public.aka_agent_ai_core(text,jsonb)', 'EXECUTE')
                      AND NOT has_function_privilege('anon', 'public.aka_agent_ai_core(text,jsonb)', 'EXECUTE')
                      AND NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_ai_core(text,jsonb)', 'EXECUTE')
                      AND NOT has_function_privilege('aka_agent_desktop', 'private.ai_core_tick(timestamptz)', 'EXECUTE')
                      AND NOT has_table_privilege('service_role', 'private.ai_core_memory', 'SELECT'), 'RPC chỉ service_role, bảng không ai đọc thẳng');
SELECT fixture_assert((SELECT pg_get_constraintdef(oid) LIKE '%K9%' FROM pg_constraint WHERE conname = 'auto_assistant_signal_prefs_code_check'),
                      'ràng buộc "Đừng báo loại này" nhận K1–K9');

\echo '== off: không sinh việc, AI hỏi việc thì rỗng'
SELECT fx_sig(1, 'A1', 601, NULL, '{"note":"x"}') IS NOT NULL;
SELECT fixture_assert((SELECT count(*) = 0 FROM private.ai_core_jobs), 'off: tín hiệu không sinh việc');
SELECT fixture_assert((fx_rpc('next', '{"role":"xu_ly","workerId":"a"}') ->> 'mode') = 'off' AND fx_take('xu_ly') IS NULL, 'off: next trả rỗng');
SELECT fixture_assert((SELECT status = 'pending' FROM private.auto_assistant_signals), 'off: tín hiệu không bị giữ');
SELECT fixture_assert((private.ai_core_tick(fx_vn('12:00')) ->> 'mode') = 'off', 'off: tick không làm gì');

\echo '== shadow, admin_akabiz: sinh việc kẹt, gom, che dữ liệu'
SELECT fx_reset(); SELECT fx_cfg('{"mode":"shadow","audience":"admin_akabiz"}');
SELECT fx_sig(1, 'A1', 601, NULL, '{"note":"Gửi tới 0912345678 lỗi","toStatus":"tạm dừng"}') IS NOT NULL;
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and(kind = 'viec_ket' AND role = 'xu_ly' AND staff_id = 1 AND priority = 1) FROM private.ai_core_jobs),
                      'A1 của admin: một việc kẹt ưu tiên 1');
SELECT fixture_assert((SELECT payload -> 'signals' -> 0 -> 'data' ->> 'note' NOT LIKE '%0912345678%' FROM private.ai_core_jobs), 'SĐT trong tín hiệu bị che');
SELECT fx_sig(1, 'A2', NULL, 502, '{"accountName":"FB Hoa"}') IS NOT NULL;
SELECT fixture_assert((SELECT count(*) = 1 AND max(jsonb_array_length(payload -> 'signals')) = 2 FROM private.ai_core_jobs),
                      'tín hiệu thứ hai trong 10 phút gom vào việc chưa ai nhận');
SELECT fx_sig(2, 'A1', 607, NULL, '{}') IS NOT NULL;
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_jobs), 'người ngoài nhóm (không admin) không sinh việc');
SELECT fixture_assert((SELECT bool_and(status = 'pending') FROM private.auto_assistant_signals), 'shadow: tín hiệu không bị giữ');
UPDATE private.ai_core_jobs SET available_at = now() - interval '1 second';

\echo '== nhận việc, sai vai, việc không giữ, một khách một việc'
SELECT fx_rpc('next', '{"role":"trinh_sat","workerId":"ts"}') -> 'job' IS NULL OR jsonb_typeof(fx_rpc('next', '{"role":"trinh_sat","workerId":"ts"}') -> 'job') = 'null';
SELECT fx_take('xu_ly') AS j \gset
SELECT fixture_assert((:'j'::jsonb ->> 'kind') = 'viec_ket' AND (:'j'::jsonb -> 'owner' ->> 'staffId') = '1', 'Bộ xử lý nhận việc kẹt của Hà');
SELECT fixture_assert((fx_rpc('summary', :'j'::jsonb || '{"role":"trinh_sat"}') ->> 'code') = 'wrong_role', 'vai khác gọi bằng việc này bị từ chối');
SELECT fixture_assert((fx_rpc('summary', '{"jobId":999999999,"role":"xu_ly"}') ->> 'code') = 'job_not_held', 'việc không ai đang giữ bị từ chối');
SELECT fixture_assert((fx_rpc('summary', '{"jobId":"abc","role":"xu_ly"}') ->> 'code') = 'invalid_job', 'jobId sai dạng bị từ chối');
SELECT fixture_assert((fx_rpc('summary', (:'j'::jsonb) || '{"token":"00000000-0000-0000-0000-000000000000"}') ->> 'ok') = 'true', 'gửi kèm token cũ vẫn chạy (bỏ qua)');
SELECT fx_rpc('followup', :'j'::jsonb || '{"afterMinutes":5,"note":"Xem lại chiến dịch dừng"}') ->> 'ok' = 'true';
UPDATE private.ai_core_jobs SET available_at = now() - interval '1 second' WHERE kind = 'hen_lai';
SELECT fixture_assert(fx_take('xu_ly') IS NULL, 'khách đang có việc đang làm: việc thứ hai của cùng khách chưa được giao');

\echo '== dữ liệu cho Bộ xử lý'
SELECT fixture_assert((fx_rpc('summary', :'j'::jsonb) -> 'campaignsByStatus' ->> 'tạm dừng') = '1'
                      AND (fx_rpc('summary', :'j'::jsonb) -> 'accountsNeedLogin' -> 0 ->> 'name') NOT LIKE '%0912345678%', 'tóm tắt khách, tên tài khoản bị che số');
SELECT fixture_assert((fx_rpc('forecast', :'j'::jsonb) -> 'items' -> 0 ->> 'kind') = 'het_data'
                      AND (fx_rpc('forecast', :'j'::jsonb) -> 'items' -> 0 ->> 'campaignId') = '602', 'dự báo: 602 còn 1,2 ngày data');
SELECT fixture_assert((fx_rpc('baseline', :'j'::jsonb || '{"campaignId":602}') -> 'days' -> 0 ->> 'success')::integer > 0, 'mốc so sánh theo ngày');
SELECT fixture_assert((fx_rpc('baseline', :'j'::jsonb || '{"campaignId":607}') ->> 'code') = 'campaign_not_found', 'mốc chiến dịch người khác: không thấy');
SELECT fixture_assert((fx_rpc('memory_write', :'j'::jsonb || '{"key":"ho_so","content":"Bán bất động sản ở Thủ Đức, chạy Zalo"}') ->> 'ok') = 'true', 'ghi trí nhớ');
SELECT fixture_assert((fx_rpc('memory_write', :'j'::jsonb || '{"key":"khach_vip","content":"Khách 0912 345 678 hay hỏi"}') ->> 'code') = 'recipient_data',
                      'trí nhớ có SĐT bị từ chối');
SELECT fixture_assert((fx_rpc('memory_write', :'j'::jsonb || '{"key":"Sai Khoa!","content":"x"}') ->> 'code') = 'invalid_key', 'khoá trí nhớ sai dạng');
SELECT fixture_assert(jsonb_array_length(fx_rpc('memory_read', :'j'::jsonb) -> 'memory') = 1, 'đọc trí nhớ');
SELECT fixture_assert((fx_rpc('chat_waiting', :'j'::jsonb) ->> 'code') = 'akachat_not_allowed', 'akaChat chưa cho phép: không đọc được');

\echo '== kiểm phiếu'
SELECT fixture_assert((fx_rpc('notice_check', :'j'::jsonb || '{"notice":{"code":"K1","title":"Chiến dịch dừng 3 lần","body":"Chiến dịch \"Chăm khách tháng 11\" bị dừng.","evidence":["Dừng lúc 09:12"],"campaignId":601}}')
                       -> 'errors') @> '[{"code":"number_without_evidence"}]', 'số không có trong bằng chứng bị chặn (tên trong ngoặc kép được bỏ qua)');
SELECT fixture_assert(NOT ((fx_rpc('notice_check', :'j'::jsonb || '{"notice":{"code":"K1","title":"Chiến dịch dừng từ sáng","body":"App tắt từ 3:55 ngày 9/12, chiến dịch chưa chạy.","evidence":["App tắt lúc 03:55 ngày 09/12"],"campaignId":601}}')
                       -> 'errors') @> '[{"code":"number_without_evidence"}]'), 'số 0 đứng đầu không làm lệch bằng chứng (3:55 = 03:55, 9/12 = 09/12)');
SELECT fixture_assert((fx_rpc('notice_check', :'j'::jsonb || '{"notice":{"code":"K1","title":"Gửi lỗi","body":"Người nhận 0912 345 678 chặn tin (Z122).","evidence":["Z122"],"campaignId":601}}')
                       -> 'errors') @> '[{"code":"recipient_data"},{"code":"internal_code"}]', 'SĐT người nhận và mã nội bộ bị chặn');
SELECT fixture_assert((fx_rpc('notice_check', :'j'::jsonb || '{"notice":{"code":"K1","title":"Chiến dịch dừng","body":"Chiến dịch của bạn đang dừng.","evidence":["x"],"campaignId":607}}')
                       -> 'errors') @> '[{"code":"not_owned"}]', 'chiến dịch của người khác bị chặn');
SELECT fixture_assert((fx_rpc('notice_check', :'j'::jsonb || '{"notice":{"code":"K1","title":"Chiến dịch dừng","body":"Chiến dịch của bạn đang dừng.","evidence":["x"],"campaignId":601,"actions":[{"kind":"resume_campaign"},{"kind":"open_campaign"},{"kind":"add_data"}]}}')
                       -> 'errors') @> '[{"code":"count"}]', 'quá 2 nút bị chặn');
SELECT fixture_assert((fx_rpc('notice_check', :'j'::jsonb || '{"notice":{"code":"K1","title":"Chiến dịch dừng","body":"Chiến dịch của bạn đang dừng.","evidence":["x"],"campaignId":601,"actions":[{"kind":"delete_campaign"}]}}')
                       -> 'errors') @> '[{"code":"invalid"}]', 'loại nút lạ bị chặn');
SELECT fixture_assert((fx_rpc('notice_check', :'j'::jsonb || '{"notice":{"code":"K1","title":"Chiến dịch dừng","body":"Quý khách bấm chạy tiếp.","evidence":["x"],"campaignId":601}}')
                       -> 'errors') @> '[{"code":"no_address"},{"code":"address"}]', 'phiếu không gọi anh / chị, gọi quý khách bị chặn');
\set good '{"code":"K1","title":"Chiến dịch đang dừng vì Zalo tạm khoá","body":"Chiến dịch “Chăm khách tháng 11” dừng lúc 09:12 vì Zalo tạm khoá nhắn người lạ tới 14:00. Anh / chị bấm chạy tiếp sau 14:00.","evidence":["Chiến dịch dừng lúc 09:12","Zalo khoá tới 14:00"],"campaignId":601,"urgency":"gap","actions":[{"kind":"resume_campaign"},{"kind":"open_campaign"}]}'
SELECT fixture_assert((fx_rpc('notice_check', :'j'::jsonb || jsonb_build_object('notice', :'good'::jsonb)) ->> 'valid') = 'true', 'phiếu đúng qua kiểm');
SELECT fixture_assert((fx_rpc('notice_submit', :'j'::jsonb || jsonb_build_object('notice', :'good'::jsonb)) ->> 'ok') = 'true', 'nộp phiếu');
SELECT fixture_assert((SELECT status = 'cho_gui' AND actions -> 0 ->> 'kind' = 'resume_campaign' AND (actions -> 0 ->> 'campaignId') = '601'
                         AND (actions -> 0 ->> 'confirm') = 'true' FROM private.ai_core_notices WHERE status <> 'tu_choi'), 'phiếu chờ gửi, nút có xác nhận');
SELECT fixture_assert((fx_rpc('notice_submit', :'j'::jsonb || jsonb_build_object('notice', :'good'::jsonb)) -> 'errors') @> '[{"code":"duplicate_24h"}]',
                      'phiếu trùng trong 24 giờ bị chặn');
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_notices WHERE status = 'tu_choi'), 'phiếu bị từ chối được lưu để Điều hành chấm');
SELECT fixture_assert((fx_rpc('close', :'j'::jsonb || '{"summary":"Báo khách chiến dịch dừng"}') ->> 'outcome') = 'phieu_bao', 'đóng việc, kết quả tự suy ra phiếu báo');
SELECT fixture_assert((fx_rpc('summary', :'j'::jsonb) ->> 'code') = 'job_not_held', 'việc đã đóng: không gọi tiếp được');

\echo '== shadow: bộ gửi chỉ lưu'
UPDATE private.ai_core_notices SET send_after = fx_vn('11:59') WHERE status = 'cho_gui';
SELECT private.ai_core_dispatch(fx_vn('12:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT status = 'shadow' FROM private.ai_core_notices WHERE status <> 'tu_choi')
                      AND (SELECT count(*) = 0 FROM auto_notifications WHERE event_type = 'assistant.proactive'), 'shadow: phiếu không tới khách');

\echo '== send: phiếu thành thông báo Trợ lý aka + đẩy iPhone'
SELECT fx_cfg('{"mode":"send","audience":"admin_akabiz"}');
UPDATE private.ai_core_notices SET status = 'cho_gui', reason = NULL WHERE status = 'shadow';
SELECT private.ai_core_dispatch(fx_vn('12:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT count(*) = 1 FROM auto_notifications WHERE event_type = 'assistant.proactive' AND payload ->> 'aiCore' = 'true'
                         AND content_status = 'ready' AND payload -> 'codes' = '["K1"]' AND payload ->> 'level' = 'time-sensitive'), 'send: một thông báo assistant.proactive');
SELECT fixture_assert((SELECT count(*) = 1 FROM auto_notification_deliveries d JOIN auto_notifications n ON n.id = d.notification_id
                         WHERE n.event_type = 'assistant.proactive' AND d.channel = 'push' AND d.status = 'pending'), 'gấp: đẩy iPhone');
SELECT fixture_assert((SELECT status = 'da_gui' AND notification_id IS NOT NULL AND pushed FROM private.ai_core_notices WHERE status <> 'tu_choi'), 'phiếu đã gửi');
SELECT fixture_assert((SELECT count(*) >= 1 FROM ai_message m JOIN auto_notifications n ON n.id = m.notification_id WHERE n.payload ->> 'aiCore' = 'true'),
                      'thông báo vào hộp Trợ lý aka (trigger V624)');
SELECT fixture_assert((SELECT sent_count = 1 FROM private.auto_assistant_signal_prefs WHERE staff_id = 1 AND code = 'K1'), 'đếm phiếu đã gửi theo loại');

\echo '== giữ tín hiệu khi AI đang chạy, trả lại khi AI không nhận'
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_workers WHERE role = 'xu_ly'), 'Bộ xử lý đã được ghi nhận');
SELECT fx_sig(1, 'A2', NULL, 502, '{}') AS sig \gset
SELECT fixture_assert((SELECT status = 'shadow' AND reason = 'ai_core' FROM private.auto_assistant_signals WHERE id = :sig), 'send + AI đang chạy: tín hiệu giữ cho AI');
SELECT fx_sig(2, 'A1', 607, NULL, '{}') AS sig2 \gset
SELECT fixture_assert((SELECT status = 'pending' FROM private.auto_assistant_signals WHERE id = :sig2), 'người ngoài nhóm: tín hiệu đi luồng cũ');
UPDATE private.ai_core_jobs SET created_at = now() - interval '25 minutes' WHERE kind = 'viec_ket' AND status = 'cho';
SELECT fixture_assert((private.ai_core_tick(now()) ->> 'fallback')::integer = 1, 'tick trả một việc kẹt về luồng cũ');
SELECT fixture_assert((SELECT status = 'pending' AND reason IS NULL FROM private.auto_assistant_signals WHERE id = :sig), 'AI không nhận trong 20 phút: tín hiệu trả luồng cũ');
SELECT fixture_assert((SELECT status = 'bo' AND note = 'chuyen_quy_tac' FROM private.ai_core_jobs WHERE payload -> 'signals' -> 0 ->> 'signalId' = :'sig'),
                      'việc kẹt bị bỏ, ghi chuyển quy tắc');
UPDATE private.ai_core_workers SET last_seen_at = now() - interval '1 hour';
SELECT fx_sig(1, 'A1', 603, NULL, '{}') AS sig3 \gset
SELECT fixture_assert((SELECT status = 'pending' FROM private.auto_assistant_signals WHERE id = :sig3), 'Bộ xử lý im lặng: không giữ tín hiệu');

\echo '== giờ gửi, giờ yên lặng, trần ngày, việc tự hết, khách tắt loại'
SELECT fixture_assert(private.ai_core_send_after('khi_ranh', fx_vn('12:00')) = fx_vn('14:00')
                      AND private.ai_core_send_after('trong_ngay', fx_vn('21:00')) = fx_vn('08:00', 1)
                      AND private.ai_core_send_after('buoi_sang', fx_vn('08:00')) = fx_vn('08:00')
                      AND private.ai_core_send_after('gap', fx_vn('23:00')) = fx_vn('23:00'), 'khung giờ theo mức gấp');
SELECT fx_reset(); SELECT fx_cfg('{"mode":"send","audience":"admin_akabiz","dailyCap":2,"urgentExtra":1}');
INSERT INTO private.ai_core_jobs (role, kind, staff_id, organization_id, status) VALUES ('xu_ly', 'xem_ngay', 1, 1, 'xong') RETURNING id AS jx \gset
INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, subject_key, title, body, urgency, status, send_after)
SELECT :jx, 1, 1, 'K3', 'staff:' || g, 'Gợi ý ' || g, 'Thân gợi ý', 'khi_ranh', 'cho_gui', fx_vn('11:00') FROM generate_series(1, 3) g;
SELECT private.ai_core_dispatch(fx_vn('22:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT count(*) = 3 FROM private.ai_core_notices WHERE status = 'cho_gui'), 'giờ yên lặng: chưa gửi');
SELECT private.ai_core_dispatch(fx_vn('12:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT count(*) FILTER (WHERE status = 'da_gui') = 2 AND count(*) FILTER (WHERE status = 'bo' AND reason = 'tran_ngay') = 1
                         FROM private.ai_core_notices), 'trần 2 phiếu thường mỗi ngày');
INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, subject_key, title, body, urgency, status, send_after, campaign_id)
VALUES (:jx, 1, 1, 'K8', 'campaign:602', 'Bất thường', 'Thân', 'gap', 'cho_gui', fx_vn('11:00'), 602);
SELECT private.ai_core_dispatch(fx_vn('12:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT status = 'da_gui' AND NOT pushed FROM private.ai_core_notices WHERE code = 'K8'), 'gấp vượt trần thường: vẫn gửi, không đẩy');
INSERT INTO private.ai_core_jobs (role, kind, staff_id, organization_id, status, payload)
VALUES ('xu_ly', 'viec_ket', 1, 1, 'xong', '{"signals":[{"code":"A1","campaignId":602}]}') RETURNING id AS jk \gset
INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, subject_key, title, body, urgency, status, send_after, campaign_id)
VALUES (:jk, 1, 1, 'K1', 'campaign:602', 'Kẹt', 'Thân', 'gap', 'cho_gui', fx_vn('11:00'), 602);
SELECT private.ai_core_dispatch(fx_vn('12:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT status = 'bo' AND reason = 'da_tu_het' FROM private.ai_core_notices WHERE code = 'K1'), 'chiến dịch đã chạy lại trước lúc gửi: bỏ phiếu');
INSERT INTO private.auto_assistant_signal_prefs (staff_id, code, mode) VALUES (1, 'K5', 'off');
INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, subject_key, title, body, urgency, status, send_after)
VALUES (:jx, 1, 1, 'K5', 'staff', 'Cơ hội', 'Thân', 'gap', 'cho_gui', fx_vn('11:00'));
SELECT private.ai_core_dispatch(fx_vn('12:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT status = 'bo' AND reason = 'khach_tat' FROM private.ai_core_notices WHERE code = 'K5'), 'khách đã tắt loại: bỏ phiếu');
INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, subject_key, title, body, urgency, status, send_after)
VALUES (:jx, 1, 1, 'K4', 'campaign:1', 'Cũ', 'Thân', 'trong_ngay', 'cho_gui', fx_vn('11:00') - interval '13 hours');
SELECT private.ai_core_dispatch(fx_vn('12:00'), private.ai_core_config(), '10 seconds');
SELECT fixture_assert((SELECT status = 'bo' AND reason = 'qua_han' FROM private.ai_core_notices WHERE code = 'K4'), 'quá 12 giờ chưa gửi được: bỏ');

\echo '== chiến dịch chạy xong, việc hằng ngày, dự báo, Điều hành'
SELECT fx_reset(); SELECT fx_cfg('{"mode":"shadow","audience":"admin_akabiz"}');
UPDATE public.auto_campaigns SET status = 'hoàn thành' WHERE id IN (602, 604);
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and(kind = 'chay_xong' AND campaign_id = 602) FROM private.ai_core_jobs),
                      'chạy xong: một việc, bỏ chiến dịch do quy trình quản lý');
UPDATE public.auto_campaigns SET status = 'đang chạy' WHERE id IN (602, 604);
UPDATE private.ai_core_topics SET next_scan_at = fx_vn('06:00'), last_scan_at = NULL;
SELECT private.ai_core_tick(fx_vn('06:40'));
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and(kind = 'lan_dau') FROM private.ai_core_jobs WHERE kind IN ('lan_dau', 'xem_ngay')),
                      'việc hằng ngày: khách chưa có hồ sơ được việc lần đầu (người ngoài nhóm không)');
SELECT private.ai_core_tick(fx_vn('06:41'));
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_jobs WHERE kind IN ('lan_dau', 'xem_ngay')), 'việc hằng ngày không lặp trong ngày');
SELECT private.ai_core_tick(fx_vn('09:05'));
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and(payload -> 'forecast' ->> 'kind' = 'het_data') FROM private.ai_core_jobs WHERE kind = 'du_bao'),
                      'dự báo theo giờ: chiến dịch sắp hết data');
SELECT private.ai_core_tick(fx_vn('11:05'));
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_jobs WHERE kind = 'du_bao'), 'dự báo một việc mỗi mục mỗi ngày');
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_jobs WHERE kind = 'suc_khoe' AND role = 'dieu_hanh'), 'Điều hành: việc sức khoẻ hằng ngày');
SELECT fixture_assert((SELECT count(*) = 2 FROM private.ai_core_jobs WHERE kind = 'tim_tin' AND role = 'trinh_sat'), 'Trinh sát: quét hai chủ đề nền tảng');
UPDATE private.ai_core_jobs SET available_at = fx_vn('10:00') WHERE status = 'cho';
SELECT private.ai_core_tick(fx_vn('10:30'));
SELECT fixture_assert((SELECT count(*) >= 1 FROM private.ai_core_reports WHERE kind = 'bao_quan_tri' AND source = 'he_thong' AND data ->> 'role' = 'xu_ly'),
                      'Bộ xử lý không hỏi việc 15 phút khi có việc chờ: báo quản trị');

\echo '== giao việc cho Trinh sát, tin thị trường'
UPDATE private.ai_core_jobs SET available_at = now() - interval '1 second' WHERE status = 'cho';
SELECT fx_take('xu_ly', ARRAY['lan_dau']) AS j2 \gset
SELECT fixture_assert((fx_rpc('delegate', :'j2'::jsonb || '{"toRole":"trinh_sat","topic":"Căn hộ của Trần Thu Hà"}') ->> 'code') = 'customer_identity',
                      'chủ đề có tên khách bị chặn');
SELECT fixture_assert((fx_rpc('delegate', :'j2'::jsonb || '{"toRole":"trinh_sat","topic":"Căn hộ 0912345678"}') ->> 'code') = 'customer_identity', 'chủ đề có SĐT bị chặn');
SELECT fixture_assert((fx_rpc('delegate', :'j2'::jsonb || '{"toRole":"trinh_sat","topic":"Căn hộ Thủ Đức","region":"TP.HCM","question":"Giá bán mới?"}') ->> 'ok') = 'true',
                      'giao chủ đề hợp lệ');
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_topic_followers f JOIN private.ai_core_topics t ON t.id = f.topic_id WHERE f.staff_id = 1 AND t.name = 'Căn hộ Thủ Đức'),
                      'khách được ghi theo dõi chủ đề');
SELECT fixture_assert((fx_rpc('close', :'j2'::jsonb || '{"summary":"Lập hồ sơ","outcome":"phieu_bao"}') ->> 'code') = 'outcome_without_act',
                      'đóng việc phieu_bao khi chưa nộp phiếu bị chặn');
SELECT fixture_assert((fx_rpc('close', :'j2'::jsonb || '{"summary":"Lập hồ sơ"}') ->> 'outcome') = 'giao_vai', 'đóng việc lần đầu');
UPDATE private.ai_core_jobs SET available_at = now() - interval '1 second' WHERE status = 'cho';
SELECT fx_take('trinh_sat', ARRAY['tim_tin']) AS t1 \gset
SELECT fixture_assert((:'t1'::jsonb -> 'owner') IS NULL OR jsonb_typeof(:'t1'::jsonb -> 'owner') = 'null', 'việc Trinh sát không kèm khách');
SELECT fixture_assert((fx_rpc('topic_known', :'t1'::jsonb) ->> 'ok') = 'true', 'Trinh sát đọc tin đã biết');
SELECT fixture_assert((fx_rpc('summary', :'t1'::jsonb) ->> 'code') = 'wrong_role', 'Trinh sát không gọi được công cụ của Bộ xử lý');
SELECT fixture_assert((fx_rpc('news_submit', :'t1'::jsonb || jsonb_build_object('news', jsonb_build_object('summary', 'Tin cũ đã lâu lắm rồi', 'url', 'https://a.vn/1',
                         'kind', 'gia', 'certainty', 'cao', 'publishedOn', (current_date - 30)::text))) ->> 'code') = 'too_old_or_future', 'tin cũ hơn 14 ngày bị chặn');
SELECT fx_rpc('news_submit', :'t1'::jsonb || jsonb_build_object('news', jsonb_build_object('summary', 'Bảng giá mới tăng 5% từ tháng 12', 'url', 'https://a.vn/2',
         'kind', 'gia', 'certainty', 'cao', 'publishedOn', current_date::text))) AS nr \gset
SELECT fixture_assert((:'nr'::jsonb ->> 'ok') = 'true', 'nộp tin mới');
SELECT fixture_assert((fx_rpc('news_submit', :'t1'::jsonb || jsonb_build_object('news', jsonb_build_object('summary', 'Bảng giá mới tăng 5% từ tháng 12', 'url', 'https://a.vn/2',
                         'kind', 'gia', 'certainty', 'cao', 'publishedOn', current_date::text))) ->> 'duplicate') = 'true', 'tin trùng link: bỏ qua');
SELECT fixture_assert((fx_rpc('close', :'t1'::jsonb || '{"summary":"Quét xong"}') ->> 'ok') = 'true', 'đóng việc Trinh sát');
SELECT fixture_assert((SELECT count(*) FROM private.ai_core_jobs WHERE kind = 'tin_nen_tang') + (SELECT count(*) FROM private.ai_core_jobs WHERE kind = 'tin_thi_truong') = 1,
                      'tin đi đúng đích: nền tảng → Điều hành, chủ đề khách → Bộ xử lý');

\echo '== Điều hành'
UPDATE private.ai_core_jobs SET available_at = now() - interval '1 second' WHERE status = 'cho';
SELECT fx_take('dieu_hanh', ARRAY['suc_khoe']) AS d1 \gset
SELECT fixture_assert((fx_rpc('overview', :'d1'::jsonb) -> 'jobs') IS NOT NULL AND (fx_rpc('overview', :'d1'::jsonb) ->> 'mode') = 'shadow', 'toàn cảnh');
SELECT fixture_assert(jsonb_typeof(fx_rpc('notice_sample', :'d1'::jsonb || '{"n":5}') -> 'sample') = 'array', 'mẫu phiếu');
SELECT fixture_assert((fx_rpc('report_write', :'d1'::jsonb || '{"kind":"bao_quan_tri","content":"Tỉ lệ đọc phiếu K3 giảm một nửa"}') ->> 'ok') = 'true', 'báo quản trị');
SELECT fixture_assert((fx_rpc('report_write', :'d1'::jsonb || '{"kind":"bai_hoc","content":"Gộp phiếu K3 vào nhật báo"}') ->> 'ok') = 'true', 'bài học chờ duyệt');
SELECT fixture_assert((fx_rpc('memory_read', :'d1'::jsonb) ->> 'code') = 'wrong_role', 'Điều hành không đọc trí nhớ khách');
SELECT fixture_assert(jsonb_array_length(fx_rpc('alerts_pending', '{}') -> 'alerts') >= 2, 'API lấy báo quản trị chờ gửi Lark');
SELECT fx_rpc('alert_mark', jsonb_build_object('id', (SELECT min(id) FROM private.ai_core_reports WHERE kind = 'bao_quan_tri'), 'sent', true));
SELECT fixture_assert((SELECT count(*) = 1 FROM private.ai_core_reports WHERE status = 'da_bao'), 'đánh dấu đã báo');
SELECT fixture_assert((fx_rpc('admin_lesson', jsonb_build_object('id', (SELECT id FROM private.ai_core_reports WHERE kind = 'bai_hoc'), 'status', 'da_duyet', 'by', 'admin')) ->> 'ok') = 'true',
                      'duyệt bài học');
SELECT fixture_assert((fx_rpc('report_list', :'d1'::jsonb || '{"reportKind":"bai_hoc"}') -> 'items' -> 0 ->> 'status') = 'da_duyet'
                      AND (fx_rpc('report_list', :'d1'::jsonb || '{"reportKind":"bai_hoc"}') -> 'items' -> 0 ->> 'content') = 'Gộp phiếu K3 vào nhật báo',
                      'Điều hành đọc lại bài học đã ghi, thấy đã duyệt');
SELECT fixture_assert(jsonb_array_length(fx_rpc('report_list', :'d1'::jsonb || '{"limit":1}') -> 'items') = 1
                      AND jsonb_array_length(fx_rpc('report_list', :'d1'::jsonb) -> 'items') >= 3, 'đọc báo cáo đã ghi: giới hạn số mục');
SELECT fixture_assert((fx_rpc('report_list', :'d1'::jsonb || '{"reportKind":"khac"}') ->> 'code') = 'invalid_kind', 'đọc báo cáo: loại lạ bị chặn');
SELECT fixture_assert((fx_rpc('report_list', :'j'::jsonb) ->> 'code') IN ('wrong_role', 'job_not_held'), 'Bộ xử lý không đọc báo cáo của Điều hành');

\echo '== lease hết hạn, trả việc, hẹn lại'
UPDATE private.ai_core_jobs SET available_at = now() - interval '1 second' WHERE status = 'cho';
SELECT fx_take('xu_ly') AS j3 \gset
UPDATE private.ai_core_jobs SET lease_until = now() - interval '1 second' WHERE id = (:'j3'::jsonb ->> 'jobId')::bigint;
SELECT private.ai_core_tick(now());
SELECT fixture_assert((SELECT status = 'cho' AND lease_until IS NULL AND worker_id IS NOT NULL FROM private.ai_core_jobs WHERE id = (:'j3'::jsonb ->> 'jobId')::bigint), 'lease hết hạn: việc về hàng');
SELECT fixture_assert((fx_rpc('summary', :'j3'::jsonb) ->> 'code') = 'job_not_held', 'phiên quá lease gọi tiếp: việc không còn giữ');
UPDATE private.ai_core_jobs SET available_at = now() - interval '1 second' WHERE id = (:'j3'::jsonb ->> 'jobId')::bigint;
SELECT fx_take('xu_ly') AS j4 \gset
SELECT fixture_assert((fx_rpc('followup', :'j4'::jsonb || '{"afterMinutes":2,"note":"x"}') ->> 'code') = 'invalid_after_minutes', 'hẹn dưới 5 phút bị chặn');
SELECT fixture_assert((fx_rpc('release', :'j4'::jsonb || '{"reason":"Thiếu dữ liệu"}') ->> 'ok') = 'true', 'trả việc');
SELECT fixture_assert((fx_rpc('next', '{"role":"xu_ly","workerId":"bad id!"}') ->> 'code') = 'invalid_worker', 'mã máy sai dạng bị chặn');
SELECT fixture_assert((fx_rpc('pending_counts', '{}') -> 'roles' -> 'xu_ly' ->> 'waiting')::integer >= 0, 'đếm hàng việc cho API chờ dài');
\echo '== quản trị (dashboard)'
SELECT fixture_assert((fx_rpc('admin_state', '{"hours":48}') ->> 'ok') = 'true' AND (fx_rpc('admin_state', '{}') -> 'overview' -> 'jobs') IS NOT NULL
                      AND (fx_rpc('admin_state', '{}') -> 'cron' ->> 'exists') = 'false' AND (fx_rpc('admin_state', '{}') -> 'tick' ->> 'at') IS NOT NULL
                      AND (fx_rpc('admin_state', '{}') -> 'open' ->> 'waiting') IS NOT NULL, 'trạng thái: toàn cảnh, lần chạy job cuối, việc mở');
SELECT fixture_assert((fx_rpc('admin_config_set', '{"patch":{"mode":"bat"}}') ->> 'code') = 'invalid_config', 'thiết lập: mode lạ bị chặn');
SELECT fixture_assert((fx_rpc('admin_config_set', '{"patch":{"dailyCap":50,"abc":1}}') -> 'errors') @> '["dailyCap phải là số nguyên từ 1 đến 20.","Không có thiết lập abc."]',
                      'thiết lập: số ngoài khoảng, khoá lạ bị chặn, báo từng lỗi');
SELECT fixture_assert((fx_rpc('admin_config_set', '{"patch":{"quietStart":"25:00","producers":{"x":true}}}') ->> 'code') = 'invalid_config', 'thiết lập: giờ sai, bộ sinh lạ bị chặn');
SELECT fixture_assert((fx_rpc('admin_config_set', '{"patch":{"audience":"orgs"}}') ->> 'code') = 'invalid_config', 'thiết lập: nhóm orgs thiếu mã tổ chức bị chặn');
SELECT fixture_assert((fx_rpc('admin_config_set', '{"patch":{"dailyCap":3,"producers":{"chu_de":false},"chatOrganizationIds":[5,"5",7]},"by":"staff:9"}') ->> 'changed') = 'true',
                      'thiết lập: lưu được');
SELECT fixture_assert((private.ai_core_config() ->> 'dailyCap') = '3' AND (private.ai_core_config() -> 'producers' ->> 'chu_de') = 'false'
                      AND (private.ai_core_config() -> 'producers' ->> 'xem_ngay') = 'true' AND (private.ai_core_config() -> 'chatOrganizationIds') = '[5,7]'
                      AND (private.ai_core_config() ->> 'mode') = 'shadow', 'thiết lập: gộp vào bản đang lưu, bỏ mã trùng, giữ khoá khác');
SELECT fixture_assert((fx_rpc('admin_config_set', '{"patch":{"dailyCap":3}}') ->> 'changed') = 'false', 'thiết lập: không đổi thì không ghi');
SELECT fixture_assert(jsonb_array_length(fx_rpc('admin_state', '{}') -> 'configHistory') = 1
                      AND (fx_rpc('admin_state', '{}') -> 'configHistory' -> 0 ->> 'by') = 'staff:9'
                      AND jsonb_array_length(fx_rpc('admin_state', '{}') -> 'configHistory' -> 0 -> 'changes') = 3, 'thiết lập: lịch sử ghi người sửa và từng khoá');
UPDATE private.ai_core_state SET updated_at = now() - interval '30 days' WHERE key = 'giu:config_history';
SELECT private.ai_core_tick(now());
SELECT fixture_assert(jsonb_array_length(fx_rpc('admin_state', '{}') -> 'configHistory') = 1, 'thiết lập: lịch sử không bị job dọn');
SELECT fixture_assert((SELECT bool_and(x ->> 'role' = 'xu_ly') FROM jsonb_array_elements(fx_rpc('admin_jobs', '{"role":"xu_ly"}') -> 'items') x)
                      AND jsonb_array_length(fx_rpc('admin_jobs', '{"limit":2}') -> 'items') = 2, 'danh sách việc: lọc theo vai, giới hạn');
SELECT fx_rpc('admin_jobs', '{"limit":1}') -> 'items' -> 0 AS first_job \gset
SELECT fixture_assert(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(fx_rpc('admin_jobs', jsonb_build_object('before', :'first_job'::jsonb -> 'id')) -> 'items') x
                                   WHERE (x ->> 'id')::bigint >= (:'first_job'::jsonb ->> 'id')::bigint), 'danh sách việc: trang sau theo mã');
SELECT fixture_assert((fx_rpc('admin_job', jsonb_build_object('id', (SELECT min(id) FROM private.ai_core_jobs WHERE role = 'xu_ly'))) -> 'job' -> 'payload') IS NOT NULL
                      AND jsonb_typeof(fx_rpc('admin_job', jsonb_build_object('id', (SELECT min(id) FROM private.ai_core_jobs WHERE role = 'xu_ly'))) -> 'notices') = 'array',
                      'chi tiết việc');
SELECT fixture_assert((fx_rpc('admin_job', '{"id":"x"}') ->> 'code') = 'invalid_id' AND (fx_rpc('admin_job', '{"id":999999999}') ->> 'code') = 'not_found', 'chi tiết việc: mã sai');
SELECT fixture_assert(jsonb_typeof(fx_rpc('admin_notices', '{}') -> 'items') = 'array'
                      AND (SELECT bool_and(x ->> 'code' = 'K1') FROM jsonb_array_elements(fx_rpc('admin_notices', '{"code":"K1"}') -> 'items') x) IS NOT FALSE,
                      'danh sách phiếu');
SELECT fixture_assert((fx_rpc('admin_reports', '{"kind":"bai_hoc"}') -> 'items' -> 0 ->> 'status') = 'da_duyet', 'danh sách báo cáo theo loại');
UPDATE private.ai_core_reports SET status = 'loi_bao', attempts = 5 WHERE id = (SELECT min(id) FROM private.ai_core_reports WHERE kind = 'bao_quan_tri');
SELECT fixture_assert((fx_rpc('admin_alert_retry', jsonb_build_object('id', (SELECT min(id) FROM private.ai_core_reports WHERE kind = 'bao_quan_tri'))) ->> 'ok') = 'true',
                      'báo Lark lỗi: gửi lại');
SELECT fixture_assert((SELECT status = 'moi' AND attempts = 0 FROM private.ai_core_reports WHERE id = (SELECT min(id) FROM private.ai_core_reports WHERE kind = 'bao_quan_tri')),
                      'báo Lark lỗi: về hàng gửi');
SELECT fixture_assert(jsonb_array_length(fx_rpc('admin_topics', '{}') -> 'items') >= 1 AND jsonb_typeof(fx_rpc('admin_news', '{}') -> 'items') = 'array', 'chủ đề, tin');
SELECT fixture_assert((fx_rpc('admin_topic', jsonb_build_object('id', (SELECT min(id) FROM private.ai_core_topics), 'isActive', false, 'scanNow', true)) ->> 'ok') = 'true',
                      'chủ đề: tắt, quét ngay');
SELECT fixture_assert((SELECT NOT is_active AND next_scan_at > now() - interval '1 minute' FROM private.ai_core_topics WHERE id = (SELECT min(id) FROM private.ai_core_topics))
                      AND (fx_rpc('admin_topic', jsonb_build_object('id', (SELECT min(id) FROM private.ai_core_topics), 'scanEveryHours', 3)) ->> 'code') = 'invalid_input',
                      'chủ đề: đã tắt, chặn chu kỳ sai');
SELECT fixture_assert((fx_rpc('admin_staff_find', '{"q":"Thu Hà"}') -> 'items' -> 0 ->> 'staffId') = '1'
                      AND (fx_rpc('admin_staff_find', '{"q":"Thu Hà"}') -> 'items' -> 0 ->> 'inAudience') = 'true'
                      AND (fx_rpc('admin_staff_find', '{"q":"x"}') ->> 'code') = 'invalid_query'
                      AND (fx_rpc('admin_staff_find', '{"q":"%_"}') ->> 'ok') = 'true', 'tìm khách');
SELECT fixture_assert((fx_rpc('admin_customer', '{"staffId":1}') ->> 'ok') = 'true' AND (fx_rpc('admin_customer', '{"staffId":1}') ->> 'dailyCap') = '3'
                      AND jsonb_typeof(fx_rpc('admin_customer', '{"staffId":1}') -> 'memory') = 'array'
                      AND (fx_rpc('admin_customer', '{"staffId":1}') -> 'staff' ->> 'staffName') = 'Trần Thu Hà', 'theo khách: trí nhớ, việc, phiếu');
SELECT fixture_assert((fx_rpc('admin_enqueue', '{"kind":"xem_ngay","staffId":2}') ->> 'code') = 'ngoai_nhom'
                      AND (fx_rpc('admin_enqueue', '{"kind":"xem_ngay","staffId":1,"campaignId":607}') ->> 'code') = 'campaign_not_found'
                      AND (fx_rpc('admin_enqueue', '{"kind":"xx"}') ->> 'code') = 'invalid_kind', 'giao việc thử: chặn khách ngoài nhóm, chiến dịch người khác');
SELECT fx_rpc('admin_enqueue', '{"kind":"xem_ngay","staffId":1,"campaignId":601,"by":"staff:9"}') ->> 'jobId' AS tay_id \gset
SELECT fixture_assert((SELECT role = 'xu_ly' AND campaign_id = 601 AND status = 'cho' AND payload ->> 'quanTri' = 'true' FROM private.ai_core_jobs WHERE id = :'tay_id'::bigint),
                      'giao việc thử cho Bộ xử lý');
SELECT fixture_assert((fx_rpc('admin_enqueue', '{"kind":"xem_ngay","staffId":1,"campaignId":601}') ->> 'code') = 'duplicate', 'giao việc thử: chặn bấm trùng trong một phút');
SELECT fixture_assert((fx_rpc('admin_enqueue', '{"kind":"suc_khoe"}') ->> 'ok') = 'true', 'giao việc thử cho Điều hành');
SELECT fixture_assert((fx_rpc('admin_job_drop', jsonb_build_object('id', :'tay_id'::bigint, 'by', 'staff:9')) ->> 'ok') = 'true', 'bỏ việc');
SELECT fixture_assert((SELECT status = 'bo' AND note = 'quan_tri:staff:9' FROM private.ai_core_jobs WHERE id = :'tay_id'::bigint)
                      AND (fx_rpc('admin_job_drop', jsonb_build_object('id', :'tay_id'::bigint)) ->> 'code') = 'not_open', 'bỏ việc: ghi người bỏ, bỏ lần hai bị chặn');
SELECT fixture_assert((fx_rpc('admin_x', '{}') ->> 'code') = 'invalid_action', 'hành động quản trị lạ');
SELECT fixture_assert(NOT has_function_privilege('anon', 'private.ai_core_admin(text,jsonb,jsonb,timestamptz)', 'EXECUTE')
                      AND NOT has_function_privilege('authenticated', 'private.ai_core_config_patch(jsonb)', 'EXECUTE'), 'hàm quản trị không lộ quyền');
SELECT fx_rpc('admin_config_set', '{"patch":{"mode":"off"}}');
SELECT fixture_assert((fx_rpc('admin_enqueue', '{"kind":"suc_khoe"}') ->> 'code') = 'mode_off', 'tắt thì không giao việc thử');
\echo 'PASS'
