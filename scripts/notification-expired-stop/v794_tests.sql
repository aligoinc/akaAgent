-- Kiểm hành vi V794 (tổ chức không còn gói nào còn hạn thì thôi nhận thông báo). Chỉ chạy trên cụm Postgres tạm, sau
-- setup.sql + V457/V465/V466/V467/V520 + v621_fixture.sql + V621 + V794 (xem smoke_v794.sh). Không chạm DB thật.
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION public.fixture_assert(p_ok boolean, p_message text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', p_message; END IF;
  RETURN 'ok  - ' || p_message;
END $$;
-- 12:00 giờ Việt Nam của một ngày.
CREATE OR REPLACE FUNCTION public.v794_noon(p_day date) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
  SELECT (p_day + time '12:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'
$$;
CREATE OR REPLACE FUNCTION public.v794_set(p_key text, p_value text) RETURNS void LANGUAGE sql AS $$
  UPDATE public.auto_system_settings SET value = p_value, is_active = true WHERE key = p_key
$$;
-- Đặt lại lịch rồi chạy lập lịch tại p_now; trả số tin hàm báo + danh sách nhân viên được tạo tin.
CREATE OR REPLACE FUNCTION public.v794_run_reports(p_now timestamptz) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_count integer; v_staff text;
BEGIN
  DELETE FROM public.auto_notifications WHERE staff_id BETWEEN 9100 AND 9199;
  UPDATE public.auto_notification_subscriptions SET next_run_at = p_now - interval '1 minute', last_run_at = NULL
   WHERE staff_id BETWEEN 9100 AND 9199;
  v_count := private.aka_agent_notification_schedule_reports(p_now);
  SELECT coalesce(string_agg(staff_id::text, ',' ORDER BY staff_id), '') INTO v_staff
    FROM public.auto_notifications WHERE staff_id BETWEEN 9100 AND 9199 AND event_type = 'report.morning';
  RETURN v_count || '|' || v_staff;
END $$;
-- Tạo một tin đã dựng xong rồi chia lượt gửi; trả kết quả fanout.
CREATE OR REPLACE FUNCTION public.v794_fanout(p_staff bigint, p_org bigint, p_type text, p_key text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, entity_key, dedupe_key, content_status, app_title, app_body, email_subject, payload)
  VALUES (p_org, p_staff, p_type, 'v794:' || p_key, 'v794:' || p_key, 'ready', 'Tiêu đề', 'Nội dung', '[akaBiz] Thử', p_payload)
  RETURNING id INTO v_id;
  RETURN private.aka_agent_notification_fanout(v_id);
END $$;
\pset tuples_only on
\pset format unaligned

-- Mốc cố định cho phần lập lịch: 10:00 giờ Việt Nam ngày 14/12/2026.
\set now0 '''2026-12-14 03:00:00+00''::timestamptz'
\set day0 '''2026-12-14''::date'

DELETE FROM public.auto_notification_deliveries;
DELETE FROM public.auto_notifications;
DELETE FROM public.auto_notification_subscriptions;
UPDATE public.auto_system_settings SET value = 'live' WHERE key = 'notifications.delivery_mode';

-- ---------------------------------------------------------------- Dữ liệu
-- Phần lập lịch (so với mốc cố định): tổ chức 9001..9010, nhân viên = tổ chức + 100.
INSERT INTO public.org_organization (id, name) SELECT g, 'Tổ chức thử ' || g FROM generate_series(9001, 9010) g;
INSERT INTO public.org_staff (id, organization_id, name, username, is_active)
SELECT g + 100, g, 'NV ' || g, 'nv' || g, g <> 9010 FROM generate_series(9001, 9010) g;
INSERT INTO public.org_organization_product (organization_id, product_name, expiration_date, is_deleted) VALUES
  (9001, 'còn hạn 10 ngày', v794_noon(:day0 + 10), false),
  (9002, 'hết hạn hôm qua', v794_noon(:day0 - 1), false),
  (9003, 'hết hạn 3 ngày', v794_noon(:day0 - 3), false),
  (9004, 'hết hạn 4 ngày', v794_noon(:day0 - 4), false),
  (9005, 'gói cũ hết hạn 40 ngày', v794_noon(:day0 - 40), false),
  (9005, 'gói khác còn 1 ngày', v794_noon(:day0 + 1), false),
  (9006, 'gói còn hạn nhưng đã xoá', v794_noon(:day0 + 30), true),
  (9006, 'gói hết hạn 10 ngày', v794_noon(:day0 - 10), false),
  -- 9007: không có dòng gói nào
  (9008, 'hết hạn đúng hôm nay', v794_noon(:day0), false),
  (9009, 'còn hạn, is_deleted NULL', v794_noon(:day0 + 5), NULL),
  (9010, 'còn hạn, nhân viên đã khoá', v794_noon(:day0 + 10), false);
INSERT INTO public.auto_email_notification_settings (staff_id, organization_id, is_enabled, recipient_emails, verified_emails)
SELECT g + 100, g, true, ARRAY['nv' || g || '@example.vn'], ARRAY['nv' || g || '@example.vn'] FROM generate_series(9001, 9010) g;
INSERT INTO public.auto_notification_subscriptions (staff_id, organization_id, event_type, scope, is_enabled, email_enabled, schedule_times)
SELECT g + 100, g, 'report.morning', 'own', true, true, ARRAY['07:00'::time] FROM generate_series(9001, 9010) g
ON CONFLICT (staff_id, event_type, scope) DO UPDATE SET is_enabled = true, email_enabled = true, schedule_times = EXCLUDED.schedule_times;

-- Phần chia lượt gửi (hàm dùng giờ thật): tổ chức 9201..9203, nhân viên = tổ chức + 100, cách mốc 10 ngày nên không sát nửa đêm.
INSERT INTO public.org_organization (id, name) SELECT g, 'Tổ chức thử ' || g FROM generate_series(9201, 9203) g;
INSERT INTO public.org_staff (id, organization_id, name, username, is_active)
SELECT g + 100, g, 'NV ' || g, 'nv' || g, g <> 9203 FROM generate_series(9201, 9203) g;
INSERT INTO public.org_organization_product (organization_id, product_name, expiration_date, is_deleted) VALUES
  (9201, 'còn hạn', now() + interval '10 days', false),
  (9202, 'hết hạn', now() - interval '10 days', false),
  (9203, 'hết hạn, nhân viên đã khoá', now() - interval '10 days', false);
INSERT INTO public.auto_email_notification_settings (staff_id, organization_id, is_enabled, recipient_emails, verified_emails)
SELECT g + 100, g, true, ARRAY['nv' || g || '@example.vn'], ARRAY['nv' || g || '@example.vn'] FROM generate_series(9201, 9203) g;
INSERT INTO public.auto_notification_subscriptions (staff_id, organization_id, event_type, scope, is_enabled, email_enabled)
SELECT g + 100, g, t, 'own', true, true FROM generate_series(9201, 9203) g, unnest(ARRAY['campaign.status_changed', 'report.morning']) t
ON CONFLICT (staff_id, event_type, scope) DO UPDATE SET is_enabled = true, email_enabled = true;  -- trigger cài đặt có thể đã gieo sẵn

\echo '== sau khi áp: công tắc tắt, hành vi như trước V794'
SELECT fixture_assert((SELECT value FROM auto_system_settings WHERE key = 'notifications.expired_stop') = 'off'
                      AND (SELECT value FROM auto_system_settings WHERE key = 'notifications.expired_grace_days') = '3',
                      'hai dòng cài đặt: expired_stop = off, expired_grace_days = 3');
SELECT fixture_assert(NOT has_function_privilege('anon', 'private.aka_agent_notification_org_active(bigint,timestamptz)', 'EXECUTE')
                      AND NOT has_function_privilege('authenticated', 'private.aka_agent_notification_org_active(bigint,timestamptz)', 'EXECUTE')
                      AND NOT has_function_privilege('service_role', 'private.aka_agent_notification_org_active(bigint,timestamptz)', 'EXECUTE'),
                      'hàm mới chỉ chủ hàm gọi được');
SELECT fixture_assert(v794_run_reports(:now0) = '9|9101,9102,9103,9104,9105,9106,9107,9108,9109',
                      'tắt: mọi nhân viên đang hoạt động được lập Chào ngày mới, kể cả tổ chức hết hạn / không có gói');
SELECT fixture_assert((v794_fanout(9302, 9202, 'campaign.status_changed', 'off-expired') ->> 'email')::int = 1,
                      'tắt: tổ chức hết hạn vẫn được chia lượt gửi email');

\echo '== bật, ân hạn 3 ngày: lập Chào ngày mới'
SELECT v794_set('notifications.expired_stop', 'on') \g /dev/null
SELECT fixture_assert(v794_run_reports(:now0) = '6|9101,9102,9103,9105,9108,9109',
                      'bật: còn hạn / hết hạn 1 và 3 ngày / còn một gói / hết hạn hôm nay / is_deleted NULL được lập; hết hạn 4 ngày, chỉ còn gói đã xoá, không có gói thì không');
SELECT fixture_assert((SELECT count(*) FROM auto_notification_subscriptions WHERE staff_id BETWEEN 9100 AND 9199 AND next_run_at > :now0) = 10,
                      'lịch của người bị chặn vẫn nhảy sang mốc sau (không dồn tin khi gia hạn lại)');
SELECT fixture_assert((SELECT count(*) FROM auto_notifications WHERE staff_id IN (9104, 9106, 9107, 9110)) = 0,
                      'không có dòng tin nào cho tổ chức hết hạn quá ân hạn và nhân viên đã khoá');

\echo '== ân hạn 0 / 7 / giá trị sai'
SELECT v794_set('notifications.expired_grace_days', '0') \g /dev/null
SELECT fixture_assert(v794_run_reports(:now0) = '4|9101,9105,9108,9109', 'ân hạn 0: hết hạn hôm qua đã dừng, hết hạn đúng hôm nay vẫn nhận');
SELECT v794_set('notifications.expired_grace_days', '7') \g /dev/null
SELECT fixture_assert(v794_run_reports(:now0) = '7|9101,9102,9103,9104,9105,9108,9109', 'ân hạn 7: hết hạn 4 ngày vẫn nhận, hết hạn 10 ngày thì không');
SELECT v794_set('notifications.expired_grace_days', 'ba ngày') \g /dev/null
SELECT fixture_assert(v794_run_reports(:now0) = '6|9101,9102,9103,9105,9108,9109', 'ân hạn không phải số: dùng mặc định 3');
SELECT v794_set('notifications.expired_grace_days', '-1') \g /dev/null
SELECT fixture_assert(v794_run_reports(:now0) = '6|9101,9102,9103,9105,9108,9109', 'ân hạn âm: dùng mặc định 3');
SELECT v794_set('notifications.expired_grace_days', '9999') \g /dev/null
SELECT fixture_assert(private.aka_agent_notification_org_active(9005, v794_noon(:day0 + 1 + 365))
                      AND NOT private.aka_agent_notification_org_active(9005, v794_noon(:day0 + 1 + 366)),
                      'ân hạn quá lớn: chặn trên ở 365 ngày');
SELECT v794_set('notifications.expired_grace_days', '3') \g /dev/null

\echo '== gia hạn lại, hết hạn giữa chừng'
UPDATE org_organization_product SET expiration_date = v794_noon(:day0 + 30) WHERE organization_id = 9004;
SELECT fixture_assert(v794_run_reports(:now0) = '7|9101,9102,9103,9104,9105,9108,9109', 'gia hạn xong: nhận lại ngay ở mốc kế tiếp');
UPDATE org_organization_product SET is_deleted = true WHERE organization_id = 9001;
SELECT fixture_assert(v794_run_reports(:now0) = '6|9102,9103,9104,9105,9108,9109', 'gói duy nhất bị xoá: dừng');
UPDATE org_organization_product SET is_deleted = false WHERE organization_id = 9001;
UPDATE org_organization_product SET expiration_date = v794_noon(:day0 - 4) WHERE organization_id = 9004;

\echo '== ngày tính theo giờ Việt Nam'
-- Gói hết hạn 03:00 ngày 11/12 giờ Việt Nam (20:00 ngày 10/12 UTC): ngày hết hạn là 11/12.
INSERT INTO public.org_organization (id, name) VALUES (9020, 'Tổ chức thử múi giờ');
INSERT INTO public.org_organization_product (organization_id, product_name, expiration_date, is_deleted)
VALUES (9020, 'hết hạn 03:00 11/12 giờ VN', '2026-12-10 20:00:00+00', false);
SELECT v794_set('notifications.expired_grace_days', '0') \g /dev/null
SELECT fixture_assert(private.aka_agent_notification_org_active(9020, '2026-12-11 16:30:00+00')
                      AND NOT private.aka_agent_notification_org_active(9020, '2026-12-11 17:30:00+00'),
                      'ân hạn 0: 23:30 ngày 11/12 giờ VN còn nhận, 00:30 ngày 12/12 giờ VN thì dừng');
SELECT v794_set('notifications.expired_grace_days', '3') \g /dev/null
SELECT fixture_assert(private.aka_agent_notification_org_active(9020, '2026-12-14 16:30:00+00')
                      AND NOT private.aka_agent_notification_org_active(9020, '2026-12-14 17:30:00+00'),
                      'ân hạn 3: nhận tới hết ngày 14/12 giờ VN, sang 15/12 thì dừng');

\echo '== các giá trị của công tắc'
SELECT fixture_assert(NOT private.aka_agent_notification_org_active(9007, :now0), 'on: tổ chức không có gói bị chặn');
SELECT v794_set('notifications.expired_stop', ' ON ') \g /dev/null
SELECT fixture_assert(NOT private.aka_agent_notification_org_active(9007, :now0), 'công tắc " ON " (hoa, có khoảng trắng) vẫn là bật');
SELECT v794_set('notifications.expired_stop', 'true') \g /dev/null
SELECT fixture_assert(NOT private.aka_agent_notification_org_active(9007, :now0), 'công tắc true cũng là bật');
SELECT v794_set('notifications.expired_stop', 'off') \g /dev/null
SELECT fixture_assert(private.aka_agent_notification_org_active(9007, :now0), 'off: không chặn');
SELECT v794_set('notifications.expired_stop', 'bật') \g /dev/null
SELECT fixture_assert(private.aka_agent_notification_org_active(9007, :now0), 'giá trị lạ: không chặn');
UPDATE auto_system_settings SET value = NULL WHERE key = 'notifications.expired_stop';
SELECT fixture_assert(private.aka_agent_notification_org_active(9007, :now0), 'giá trị NULL: không chặn');
UPDATE auto_system_settings SET value = 'on', is_active = false WHERE key = 'notifications.expired_stop';
SELECT fixture_assert(private.aka_agent_notification_org_active(9007, :now0), 'dòng cài đặt tắt (is_active = false): không chặn');
DELETE FROM auto_system_settings WHERE key = 'notifications.expired_stop';
SELECT fixture_assert(private.aka_agent_notification_org_active(9007, :now0), 'mất dòng cài đặt: không chặn');
INSERT INTO auto_system_settings (key, value, is_secret, is_active) VALUES ('notifications.expired_stop', 'on', false, true);
SELECT fixture_assert(private.aka_agent_notification_org_active(NULL, :now0), 'không biết tổ chức (NULL): không chặn');
SELECT fixture_assert(private.aka_agent_notification_org_active(9201, NULL) AND NOT private.aka_agent_notification_org_active(9202, NULL),
                      'không truyền giờ: dùng giờ hiện tại');

\echo '== bật: chia lượt gửi email / đẩy'
-- Kiểm dòng ở câu lệnh riêng: câu gọi fanout không thấy dòng do chính nó vừa ghi.
SELECT fixture_assert(v794_fanout(9301, 9201, 'campaign.status_changed', 'on-active') @> '{"ok": true, "email": 1}'::jsonb,
                      'tổ chức còn hạn: fanout chia 1 lượt email');
SELECT fixture_assert((SELECT count(*) FROM auto_notification_deliveries d JOIN auto_notifications n ON n.id = d.notification_id
                        WHERE n.dedupe_key = 'v794:on-active' AND d.channel = 'email' AND d.status = 'pending'
                          AND d.destination = 'nv9201@example.vn') = 1,
                      'tổ chức còn hạn: 1 lượt email chờ gửi tới địa chỉ đã xác nhận');
SELECT fixture_assert(v794_fanout(9302, 9202, 'campaign.status_changed', 'on-expired') = '{"ok": true, "email": 0, "push": 0, "skipped": "package_expired"}'::jsonb,
                      'tổ chức hết hạn: fanout trả skipped = package_expired');
SELECT fixture_assert((SELECT email_state = 'skipped' AND push_state = 'skipped' AND last_error = 'package_expired' AND content_status = 'ready'
                         FROM auto_notifications WHERE dedupe_key = 'v794:on-expired')
                      AND (SELECT count(*) FROM auto_notification_deliveries d JOIN auto_notifications n ON n.id = d.notification_id
                            WHERE n.dedupe_key = 'v794:on-expired') = 0,
                      'tin vẫn nằm trong app (ready), hai kênh skipped, không có lượt gửi');
SELECT fixture_assert(v794_fanout(9302, 9202, 'report.morning', 'on-expired-morning') ->> 'skipped' = 'package_expired',
                      'Chào ngày mới đã tạo trước lúc bật cho tổ chức hết hạn: không gửi');
SELECT fixture_assert((v794_fanout(9302, 9202, 'system.verify_email', 'on-expired-verify', '{"email": "moi@example.vn"}') ->> 'email')::int = 1,
                      'thư xác nhận địa chỉ vẫn đi dù tổ chức hết hạn');
SELECT fixture_assert((SELECT d.destination FROM auto_notification_deliveries d JOIN auto_notifications n ON n.id = d.notification_id
                        WHERE n.dedupe_key = 'v794:on-expired-verify') = 'moi@example.vn',
                      'thư xác nhận tới đúng địa chỉ đang chờ xác nhận');
SELECT fixture_assert((v794_fanout(9302, 9202, 'system.test', 'on-expired-test', '{"channel": "email"}') ->> 'email')::int = 1,
                      'thư gửi thử vẫn đi dù tổ chức hết hạn');
SELECT fixture_assert(v794_fanout(9303, 9203, 'campaign.status_changed', 'on-locked') ->> 'skipped' = 'staff_not_allowed',
                      'nhân viên đã khoá: vẫn là staff_not_allowed (xét trước package_expired)');
UPDATE org_organization_product SET expiration_date = now() + interval '30 days' WHERE organization_id = 9202;
SELECT fixture_assert((v794_fanout(9302, 9202, 'campaign.status_changed', 'on-renewed') ->> 'email')::int = 1,
                      'gia hạn xong: tin mới được gửi email ngay');
UPDATE org_organization_product SET expiration_date = now() - interval '10 days' WHERE organization_id = 9202;
SELECT v794_set('notifications.expired_stop', 'off') \g /dev/null
SELECT fixture_assert((v794_fanout(9302, 9202, 'campaign.status_changed', 'off-again') ->> 'email')::int = 1,
                      'tắt công tắc: tổ chức hết hạn nhận lại ngay, không cần gỡ migration');

\echo '== dọn'
DELETE FROM auto_notification_deliveries WHERE staff_id >= 9000;
DELETE FROM auto_notifications WHERE staff_id >= 9000;
DELETE FROM auto_notification_subscriptions WHERE staff_id >= 9000;
DELETE FROM auto_email_notification_settings WHERE staff_id >= 9000;
DELETE FROM org_organization_product WHERE organization_id >= 9000;
DELETE FROM org_staff WHERE id >= 9000;
DELETE FROM org_organization WHERE id >= 9000;
DROP FUNCTION public.v794_noon(date), public.v794_set(text, text), public.v794_run_reports(timestamptz),
  public.v794_fanout(bigint, bigint, text, text, jsonb);
