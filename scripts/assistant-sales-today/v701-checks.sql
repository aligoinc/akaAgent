-- V701 (A5 "khách hỏi giá chưa được trả lời") behaviour checks. Chạy sau pgbase.sh + V697 + v701-fixture.sql + V700 + V701 (v701-smoke.sh).
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION public.fixture_assert(p_ok boolean, p_message text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', p_message; END IF;
  RETURN 'ok  - ' || p_message;
END $$;
-- Mốc giờ VN hôm nay.
CREATE OR REPLACE FUNCTION public.fx_at(p time) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT (((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + p) AT TIME ZONE 'Asia/Ho_Chi_Minh')
$$;
CREATE OR REPLACE FUNCTION public.fx_a5(p_staff bigint) RETURNS SETOF private.auto_assistant_signals LANGUAGE sql AS $$
  SELECT * FROM private.auto_assistant_signals WHERE staff_id = p_staff AND code = 'A5' ORDER BY id
$$;
-- Một lượt nhắn chiến dịch: khách trả lời lúc p_at (người nhận p_uid, hội thoại p_conv của tài khoản Chat 95100).
CREATE OR REPLACE FUNCTION public.fx_reply(p_id bigint, p_staff bigint, p_org bigint, p_account bigint, p_chat bigint, p_uid text,
  p_name text, p_at timestamptz, p_type text, p_text text, p_conv_type text DEFAULT 'user') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.auto_campaign_input_data (id, campaign_id, status, is_delete, name) OVERRIDING SYSTEM VALUE VALUES (p_id, 7000 + p_staff, 'hoàn thành', false, p_name);
  INSERT INTO public.auto_campaign_details (id, campaign_id, action_code, status, is_delete, created_at, account_id, input_data_id) OVERRIDING SYSTEM VALUE
  VALUES (p_id, 7000 + p_staff, 'zalo_message_stranger', 'thành công', false, p_at - interval '1 hour', p_account, p_id);
  INSERT INTO public.auto_campaign_detail_zalo_engagement (campaign_detail_id, organization_id, staff_id, account_id, account_zalo_uid,
      target_zalo_uid, action_type, sent_at, tracking_until, responded_at) OVERRIDING SYSTEM VALUE
  VALUES (p_id, p_org, p_staff, p_account, 'own', p_uid, 'message', p_at - interval '1 hour', p_at + interval '6 days', p_at);
  INSERT INTO public.chat_zalo_account_conversation OVERRIDING SYSTEM VALUE VALUES (p_id, p_chat, p_uid, p_conv_type);
  INSERT INTO public.chat_zalo_conversation OVERRIDING SYSTEM VALUE VALUES (p_id, p_org, p_id, md5(p_id::text)::uuid);
  IF p_type IS NOT NULL THEN
    INSERT INTO public.chat_zalo_message OVERRIDING SYSTEM VALUE VALUES (p_id * 10, p_org, p_id, p_at, false, p_type, p_text);
  END IF;
END $$;

-- Nhân viên 501 (admin akaBiz, tổ chức 5001, Chat), 502 (tổ chức 5002, Chat, không phải admin), 503 (tổ chức 5003, không Chat).
INSERT INTO public.org_organization (id, name) OVERRIDING SYSTEM VALUE VALUES (5001, 'Tổ chức A'), (5002, 'Tổ chức B'), (5003, 'Tổ chức C'), (5004, 'Tổ chức D');
INSERT INTO public.org_staff (id, organization_id, name, username, password, is_active, is_admin_akabiz) OVERRIDING SYSTEM VALUE VALUES
  (501, 5001, 'NV A', 'a5', 'x', true, true), (502, 5002, 'NV B', 'b5', 'x', true, false), (503, 5003, 'NV C', 'c5', 'x', true, true),
  (504, 5004, 'NV D', 'd5', 'x', true, true);
INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, is_delete, staff_id, organization_id, is_zalo_server) OVERRIDING SYSTEM VALUE
VALUES (5100, 'Zalo A', 'zalo', 'đã đăng nhập', false, 501, 5001, true), (5200, 'Zalo B', 'zalo', 'đã đăng nhập', false, 502, 5002, true),
       (5300, 'Zalo C', 'zalo', 'đã đăng nhập', false, 503, 5003, true),
       (5400, 'Zalo QR D', 'zalo', 'đã đăng nhập', false, 504, 5004, false);
INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, is_delete, staff_id, organization_id, is_zalo_server, is_zalo_show_web)
OVERRIDING SYSTEM VALUE VALUES (5401, 'Zalo trình duyệt D', 'zalo', 'đã đăng nhập', false, 504, 5004, false, true);
INSERT INTO public.chat_zalo_account_organization (id, auto_account_id, chat_zalo_account_id, organization_id, is_active) OVERRIDING SYSTEM VALUE
VALUES (95100, 5100, 95100, 5001, true), (95200, 5200, 95200, 5002, true);
INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, is_delete, staff_id, organization_id) OVERRIDING SYSTEM VALUE
VALUES (7501, 'Nhắn SĐT', 'zalo_message_phone', 5100, 'hoàn thành', false, 501, 5001),
       (7502, 'Nhắn SĐT', 'zalo_message_phone', 5200, 'hoàn thành', false, 502, 5002),
       (7503, 'Nhắn SĐT', 'zalo_message_phone', 5300, 'hoàn thành', false, 503, 5003),
       (7504, 'Nhắn SĐT', 'zalo_message_phone', 5400, 'hoàn thành', false, 504, 5004);

SELECT public.fx_reply(51001, 501, 5001, 5100, 95100, 'u1', 'Lan Anh', fx_at('07:00'), 'webchat', 'Giá căn 2 phòng ngủ bao nhiêu vậy em?');
SELECT public.fx_reply(51002, 501, 5001, 5100, 95100, 'u2', 'Đã Gửi Lại', fx_at('05:00'), 'webchat', 'Cho mình xin thông tin');
INSERT INTO public.chat_zalo_message OVERRIDING SYSTEM VALUE VALUES (510021, 5001, 51002, fx_at('05:30'), true, 'webchat', 'Dạ em gửi ạ');
SELECT public.fx_reply(51003, 501, 5001, 5100, 95100, 'u3', 'Mới Trả Lời', fx_at('09:00'), 'webchat', 'giá bao nhiêu');
SELECT public.fx_reply(51004, 501, 5001, 5100, 95100, 'u4', 'Từ Chối', fx_at('06:00'), 'webchat', 'Không cần đâu, đừng nhắn nữa');
SELECT public.fx_reply(51005, 501, 5001, 5100, 95100, 'u5', 'Hôm Qua', fx_at('10:00') - interval '26 hours', 'webchat', 'giá sao em');
SELECT public.fx_reply(51006, 501, 5001, 5100, 95100, 'u6', 'Kết Bạn Trước', fx_at('06:30'), 'chat.ecard', NULL);
INSERT INTO public.chat_zalo_message OVERRIDING SYSTEM VALUE VALUES (510061, 5001, 51006, fx_at('06:30') + interval '5 seconds', false, 'webchat', 'ship về Hà Nội được không 0912345678');
SELECT public.fx_reply(51007, 501, 5001, 5100, 95100, 'g7', 'Nhóm', fx_at('07:00'), 'webchat', 'giá bao nhiêu', 'group');
SELECT public.fx_reply(51008, 501, 5001, 5100, 95100, 'u8', 'Cảm Ơn', fx_at('07:10'), 'webchat', 'ok');
SELECT public.fx_reply(52001, 502, 5002, 5200, 95200, 'v1', 'Khách B', fx_at('07:00'), 'webchat', 'còn hàng không shop');
-- 504 không Chat (Zalo QR): app máy tính ghi loại câu trả lời / mốc nhắn lại (V700). n1 hỏi giá chưa nhắn lại, n2 đã nhắn lại,
-- n3 app cũ chưa phân loại, n4 từ chối, z1 Zalo trình duyệt (không theo dõi).
CREATE OR REPLACE FUNCTION public.fx_app_reply(p_id bigint, p_account bigint, p_uid text, p_name text, p_at timestamptz, p_kind text,
  p_followed timestamptz) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.auto_campaign_input_data (id, campaign_id, status, is_delete, name) OVERRIDING SYSTEM VALUE VALUES (p_id, 7504, 'hoàn thành', false, p_name);
  INSERT INTO public.auto_campaign_details (id, campaign_id, action_code, status, is_delete, created_at, account_id, input_data_id)
  OVERRIDING SYSTEM VALUE VALUES (p_id, 7504, 'zalo_message_stranger', 'thành công', false, p_at - interval '1 hour', p_account, p_id);
  INSERT INTO public.auto_campaign_detail_zalo_engagement (campaign_detail_id, organization_id, staff_id, account_id, account_zalo_uid,
      target_zalo_uid, action_type, sent_at, tracking_until, responded_at, reply_kind, followed_up_at)
  OVERRIDING SYSTEM VALUE VALUES (p_id, 5004, 504, p_account, 'own4', p_uid, 'message', p_at - interval '1 hour', p_at + interval '6 days', p_at, p_kind, p_followed);
END $$;
SELECT public.fx_app_reply(54001, 5400, 'n1', 'Khách Máy Tính', fx_at('07:00'), 'interest', NULL);
SELECT public.fx_app_reply(54002, 5400, 'n2', 'Đã Nhắn', fx_at('06:00'), 'interest', fx_at('06:30'));
SELECT public.fx_app_reply(54003, 5400, 'n3', 'App Cũ', fx_at('07:30'), NULL, NULL);
SELECT public.fx_app_reply(54004, 5400, 'n4', 'Không Cần', fx_at('07:00'), 'refusal', NULL);
SELECT public.fx_app_reply(54005, 5401, 'z1', 'Trình Duyệt', fx_at('07:00'), 'interest', NULL);
-- 503 không có liên kết Chat, app chưa phân loại: không tìm được hội thoại.
INSERT INTO public.auto_campaign_detail_zalo_engagement (campaign_detail_id, organization_id, staff_id, account_id, account_zalo_uid,
    target_zalo_uid, action_type, sent_at, tracking_until, responded_at) OVERRIDING SYSTEM VALUE
VALUES (53001, 5003, 503, 5300, 'own', 'w1', 'message', fx_at('06:00'), fx_at('06:00') + interval '6 days', fx_at('07:00'));

-- 1. Tắt / ngoài giờ.
UPDATE public.auto_system_settings SET value = '{"mode":"off"}' WHERE key = 'ai_assistant.proactive';
INSERT INTO public.auto_system_settings (key, value, is_active, is_secret) SELECT 'ai_assistant.proactive', '{"mode":"off"}', true, false
 WHERE NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'ai_assistant.proactive');
SELECT fixture_assert(private.aka_agent_proactive_detect_replies(fx_at('10:00')) ->> 'mode' = 'off', 'tắt: không dò');
UPDATE public.auto_system_settings SET value = '{"mode":"all"}' WHERE key = 'ai_assistant.proactive';
SELECT fixture_assert((private.aka_agent_proactive_detect_replies(fx_at('21:00')) ->> 'outside')::boolean
  AND NOT EXISTS (SELECT 1 FROM private.auto_assistant_signals WHERE code = 'A5'), 'ngoài 08:00–20:00: không ghi');
UPDATE public.auto_system_settings SET value = '{"mode":"all","signals":{"A5":false}}' WHERE key = 'ai_assistant.proactive';
SELECT fixture_assert((private.aka_agent_proactive_detect_replies(fx_at('10:00')) ->> 'outside')::boolean
  AND NOT EXISTS (SELECT 1 FROM private.auto_assistant_signals WHERE code = 'A5'), 'tắt riêng A5 trong cấu hình: không ghi');
UPDATE public.auto_system_settings SET value = '{"mode":"all"}' WHERE key = 'ai_assistant.proactive';

-- 2. Dò lúc 10:00 (công tắc bán hàng V700 mặc định admin_akabiz).
SELECT fixture_assert((private.aka_agent_proactive_detect_replies(fx_at('10:00')) ->> 'recorded')::integer = 2,
  'ghi 501 (Chat) và 504 (app máy tính); 502 không phải admin, 503 không có dữ liệu');
SELECT fixture_assert((SELECT count(*) FROM fx_a5(501)) = 1 AND (SELECT count(*) FROM fx_a5(502)) = 0 AND (SELECT count(*) FROM fx_a5(503)) = 0,
  'một tín hiệu A5 cho 501');
SELECT fixture_assert((SELECT (data ->> 'count')::integer = 1 AND data ->> 'source' = 'app' AND data -> 'people' -> 0 ->> 'name' = 'Khách Máy Tính'
  FROM fx_a5(504)), 'không Chat: chỉ lượt app đã phân loại hỏi giá, chưa nhắn lại (bỏ: đã nhắn lại, app cũ, từ chối, Zalo trình duyệt)');
SELECT fixture_assert((SELECT x ->> 'line' LIKE 'Khách Máy Tính hỏi giá, hỏi thông tin lúc %, trợ lý chưa thấy bạn nhắn lại.'
  AND x -> 'actions' -> 0 ->> 'kind' = 'open_campaign' AND (x -> 'actions' -> 0 ->> 'campaignId')::bigint = 7504
  FROM (SELECT private.aka_agent_proactive_item(s) x FROM fx_a5(504) s) t), 'không Chat: câu "chưa thấy" và nút Xem chiến dịch');
SELECT fixture_assert((SELECT data ->> 'source' = 'chat' AND private.aka_agent_proactive_item(s) ->> 'line' LIKE '%mà chưa được nhắn lại.'
  FROM fx_a5(501) s), 'có Chat: câu "chưa được nhắn lại"');
UPDATE public.auto_campaign_detail_zalo_engagement SET followed_up_at = fx_at('10:02') WHERE campaign_detail_id = 54001;
SELECT private.aka_agent_proactive_detect_replies(fx_at('10:03'));
SELECT fixture_assert((SELECT status = 'dropped' AND reason = 'answered' FROM fx_a5(504)), 'không Chat: app ghi đã nhắn lại thì tin nhắc đóng');
SELECT fixture_assert((SELECT status = 'pending' AND subject_key = 'staff:' || (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date || ':am'
  FROM fx_a5(501)), 'tín hiệu chờ gửi, chủ đề nửa ngày sáng');
SELECT fixture_assert((SELECT (data ->> 'count')::integer = 2 FROM fx_a5(501)),
  'đếm 2 khách: hỏi giá chưa nhắn lại + thẻ kết bạn rồi hỏi (bỏ: đã nhắn lại, dưới 2 giờ, từ chối, quá 24 giờ, nhóm, chỉ "ok")');
SELECT fixture_assert((SELECT data -> 'people' -> 0 ->> 'name' = 'Kết Bạn Trước' AND data -> 'people' -> 1 ->> 'name' = 'Lan Anh'
  AND data -> 'people' -> 0 ->> 'conversationId' = md5('51006')::uuid::text AND (data -> 'people' -> 0 ->> 'chatConversationId')::bigint = 51006
  FROM fx_a5(501)), 'người xếp theo giờ trả lời, kèm mã hội thoại Chat');
SELECT fixture_assert((SELECT x ->> 'title' = '2 khách đang chờ bạn trả lời' AND x ->> 'level' = 'active'
  AND x -> 'actions' -> 0 ->> 'kind' = 'open_chat' AND x -> 'actions' -> 0 ->> 'label' = 'Trả lời người đầu tiên'
  AND x -> 'actions' -> 0 ->> 'conversationId' = md5('51006')::uuid::text AND x ->> 'line' LIKE 'Kết Bạn Trước và 1 người khác hỏi giá%'
  FROM (SELECT private.aka_agent_proactive_item(s) x FROM fx_a5(501) s) t), 'câu và nút Trả lời khách');
SELECT fixture_assert(private.aka_agent_proactive_detect_replies(fx_at('10:05')) IS NOT NULL AND (SELECT count(*) FROM fx_a5(501)) = 1,
  'dò lại: không tạo tín hiệu trùng');

-- 3. Bộ chọn gửi: loại assistant.proactive, nút trên thông báo đẩy aka.proactive.open_chat.
UPDATE private.auto_assistant_signals SET detected_at = fx_at('09:50') WHERE code = 'A5';
SELECT private.aka_agent_proactive_tick(fx_at('10:06'));
SELECT fixture_assert((SELECT status = 'sent' FROM fx_a5(501)), 'bộ chọn gửi tín hiệu A5');
SELECT fixture_assert(EXISTS (SELECT 1 FROM public.auto_notifications n WHERE n.staff_id = 501 AND n.event_type = 'assistant.proactive'
  AND n.payload ->> 'category' = 'aka.proactive.open_chat' AND n.payload -> 'codes' ? 'A5'), 'thông báo loại assistant.proactive, category open_chat');

-- 4. RPC Trợ lý aka: dải việc cần làm, cài đặt từng loại.
SELECT fixture_assert((SELECT r -> 'todo' -> 0 ->> 'code' = 'A5' AND r -> 'prefs' ? 'A5'
  FROM (SELECT public.aka_agent_control_assistant_proactive(501, 5001, 'state') r) t), 'state: A5 trong dải việc cần làm và trong cài đặt');
SELECT fixture_assert((public.aka_agent_control_assistant_proactive(502, 5002, 'set_pref', '{"code":"A5","mode":"off"}') ->> 'ok')::boolean,
  'set_pref nhận A5');
SELECT fixture_assert((public.aka_agent_control_assistant_proactive(502, 5002, 'set_pref', '{"code":"A6","mode":"off"}') ->> 'code') = 'invalid_pref',
  'set_pref từ chối mã lạ');

-- 5. Khách đã được nhắn lại hết: tin nhắc đóng, không báo lại trong nửa ngày.
INSERT INTO public.chat_zalo_message OVERRIDING SYSTEM VALUE VALUES (510011, 5001, 51001, fx_at('10:20'), true, 'webchat', 'Dạ em gửi giá'),
  (510062, 5001, 51006, fx_at('10:21'), true, 'webchat', 'Dạ được ạ'), (510031, 5001, 51003, fx_at('10:22'), true, 'webchat', 'Dạ giá là');
SELECT private.aka_agent_proactive_detect_replies(fx_at('10:30'));
SELECT fixture_assert((SELECT status = 'resolved' AND reason = 'answered' FROM fx_a5(501)), 'đã nhắn lại hết: tin nhắc đóng');
SELECT public.fx_reply(51009, 501, 5001, 5100, 95100, 'u9', 'Khách Mới', fx_at('08:00'), 'webchat', 'cho xin báo giá');
SELECT private.aka_agent_proactive_detect_replies(fx_at('10:40'));
SELECT fixture_assert((SELECT count(*) FROM fx_a5(501)) = 1, 'cùng nửa ngày đã đóng: không báo lại');

-- 6. Nửa ngày chiều: dò lại từ đầu.
SELECT private.aka_agent_proactive_detect_replies(fx_at('14:00'));
SELECT fixture_assert((SELECT count(*) FROM fx_a5(501) WHERE status = 'pending' AND subject_key LIKE '%:pm' AND (data ->> 'count')::integer = 1) = 1,
  'nửa ngày chiều: một tin mới cho khách mới');
SELECT fixture_assert((SELECT x ->> 'title' = 'Khách đang chờ bạn trả lời' AND x -> 'actions' -> 0 ->> 'label' = 'Trả lời khách'
  FROM (SELECT private.aka_agent_proactive_item(s) x FROM fx_a5(501) s WHERE s.status = 'pending') t), 'một khách: câu số ít');

-- 7. Công tắc bán hàng mở cho mọi người: 502 được ghi nhưng đã tắt A5 nên chỉ ghi bóng; công tắc hỏng = tắt.
UPDATE public.auto_system_settings SET value = '{"audience":"all"}' WHERE key = 'ai_assistant.sales_today';
SELECT private.aka_agent_proactive_detect_replies(fx_at('14:10'));
SELECT fixture_assert((SELECT count(*) FROM fx_a5(502) WHERE status = 'shadow') = 1, '502 đã tắt A5: ghi bóng, không gửi');
UPDATE public.auto_system_settings SET value = 'khong-phai-json' WHERE key = 'ai_assistant.sales_today';
SELECT fixture_assert(NOT private.aka_agent_sales_today_allowed(501), 'công tắc hỏng: tắt');
UPDATE public.auto_system_settings SET value = '{"audience":"admin_akabiz"}' WHERE key = 'ai_assistant.sales_today';

-- 8. Mã che SĐT trên màn hình khoá, ràng buộc, quyền.
UPDATE private.auto_assistant_signals SET data = jsonb_set(data, '{people,0,name}', '"Anh 0912345678"') WHERE staff_id = 501 AND status = 'pending' AND code = 'A5';
SELECT fixture_assert((SELECT private.aka_agent_proactive_item(s) ->> 'line' LIKE 'Anh ••• hỏi giá%' FROM fx_a5(501) s WHERE s.status = 'pending'),
  'tên có số điện thoại được che');
DO $$ BEGIN
  INSERT INTO private.auto_assistant_signals (staff_id, organization_id, code, subject_key, status) VALUES (501, 5001, 'A6', 'x', 'shadow');
  RAISE EXCEPTION 'FAIL: ràng buộc nhận A6';
EXCEPTION WHEN check_violation THEN NULL;
END $$;
SELECT fixture_assert(true, 'ràng buộc chỉ nhận A1–A5');
SELECT fixture_assert(NOT has_function_privilege('anon', 'private.aka_agent_proactive_detect_replies(timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('aka_agent_desktop', 'private.aka_agent_sales_today_allowed(bigint)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)', 'EXECUTE'), 'quyền');
SELECT 'DONE';
