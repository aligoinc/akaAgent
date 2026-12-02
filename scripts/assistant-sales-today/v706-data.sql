-- Dữ liệu thử V706 (chạy sau v701-checks.sql): nhân viên 601 (admin akaBiz, tổ chức 6001, tài khoản Zalo 6100 có Chat 96100).
--  * m1..m50: mỗi người 7 dòng tương tác đã trả lời trong 72 giờ (350 dòng): bản cũ lấy 300 dòng rồi mới gộp nên đếm thiếu.
--  * sys1: "câu trả lời" duy nhất là tin hệ thống Chat "Bạn vừa kết bạn với …" (webchat, msginfo.actionlist): không phải khách chờ.
--  * sys2: tin hệ thống trước, 30 giây sau khách hỏi giá thật: bản cũ đọc tin hệ thống nên không nhắc A5; bản mới nhắc.
--  * auto1: tin chào tự động của shop bên kia (bản cũ coi là hỏi giá, nhắc A5 nhầm).
INSERT INTO public.org_organization (id, name) OVERRIDING SYSTEM VALUE VALUES (6001, 'Tổ chức V706');
INSERT INTO public.org_staff (id, organization_id, name, username, password, is_active, is_admin_akabiz) OVERRIDING SYSTEM VALUE
VALUES (601, 6001, 'NV V706', 'v706', 'x', true, true);
INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, is_delete, staff_id, organization_id, is_zalo_server) OVERRIDING SYSTEM VALUE
VALUES (6100, 'Zalo V706', 'zalo', 'đã đăng nhập', false, 601, 6001, true);
INSERT INTO public.chat_zalo_account_organization (id, auto_account_id, chat_zalo_account_id, organization_id, is_active) OVERRIDING SYSTEM VALUE
VALUES (96100, 6100, 96100, 6001, true);
INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, is_delete, staff_id, organization_id) OVERRIDING SYSTEM VALUE
VALUES (7601, 'Nhắn SĐT V706', 'zalo_message_phone', 6100, 'hoàn thành', false, 601, 6001);
INSERT INTO public.auto_campaign_input_data (id, campaign_id, status, is_delete, name) OVERRIDING SYSTEM VALUE
SELECT 600000 + g, 7601, 'hoàn thành', false, 'Khách ' || g FROM generate_series(1, 400) g;
INSERT INTO public.auto_campaign_details (id, campaign_id, action_code, status, is_delete, created_at, account_id, input_data_id) OVERRIDING SYSTEM VALUE
SELECT 600000 + g, 7601, 'zalo_message_stranger', 'thành công', false, now() - interval '30 hours', 6100, 600000 + g FROM generate_series(1, 400) g;
-- m1..m50, 7 dòng mỗi người (dòng 1..350), trả lời trong 1–20 giờ qua.
INSERT INTO public.auto_campaign_detail_zalo_engagement (campaign_detail_id, organization_id, staff_id, account_id, account_zalo_uid,
    target_zalo_uid, action_type, sent_at, tracking_until, responded_at) OVERRIDING SYSTEM VALUE
SELECT 600000 + g, 6001, 601, 6100, 'own6', 'm' || (1 + (g - 1) / 7), 'message', now() - interval '30 hours', now() + interval '5 days',
       now() - interval '1 hour' - make_interval(mins => g)
  FROM generate_series(1, 350) g;
-- sys1, sys2, auto1 (dòng 351..353): trả lời lúc 09:00 VN hôm nay.
CREATE OR REPLACE FUNCTION pg_temp.fx_conv(p_id bigint, p_uid text, p_at timestamptz) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.auto_campaign_detail_zalo_engagement (campaign_detail_id, organization_id, staff_id, account_id, account_zalo_uid,
      target_zalo_uid, action_type, sent_at, tracking_until, responded_at) OVERRIDING SYSTEM VALUE
  VALUES (p_id, 6001, 601, 6100, 'own6', p_uid, 'message', p_at - interval '1 hour', p_at + interval '6 days', p_at);
  INSERT INTO public.chat_zalo_account_conversation OVERRIDING SYSTEM VALUE VALUES (p_id, 96100, p_uid, 'user');
  INSERT INTO public.chat_zalo_conversation OVERRIDING SYSTEM VALUE VALUES (p_id, 6001, p_id, md5(p_id::text)::uuid);
END $$;
SELECT pg_temp.fx_conv(600351, 'sys1', fx_at('09:00'));
SELECT pg_temp.fx_conv(600352, 'sys2', fx_at('09:00'));
SELECT pg_temp.fx_conv(600353, 'auto1', fx_at('09:00'));
INSERT INTO public.chat_zalo_message (id, organization_id, chat_zalo_conversation_id, zalo_sent_at, is_self, message_type, content_text, media_action)
VALUES (6003510, 6001, 600351, fx_at('09:00'), false, 'webchat', 'Bạn vừa kết bạn với Khách 351', 'msginfo.actionlist'),
       (6003520, 6001, 600352, fx_at('09:00'), false, 'webchat', 'Bạn vừa kết bạn với Khách 352', 'msginfo.actionlist'),
       (6003521, 6001, 600352, fx_at('09:00') + interval '30 seconds', false, 'webchat', 'Căn 2 phòng ngủ giá bao nhiêu em?', NULL),
       (6003530, 6001, 600353, fx_at('09:00'), false, 'webchat', 'Chào bạn, bạn cần tư vấn gì ạ?', NULL);
