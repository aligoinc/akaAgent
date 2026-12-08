-- Một lỗi Zalo API (khi quyền sequence được sửa lại, ~45 nghìn dòng / ngày).
\set a random(1, 5000)
\set c random(1, 20000)
INSERT INTO public.auto_zalo_api_error_logs (staff_id, organization_id, account_id, campaign_id, action_code, action_name, api_name, zalo_error_code, zalo_error_message, normalized_error_code, request_payload, target_payload, raw_error) VALUES (1, 1, :a, :c, 'zalo_message_phone', 'Nhắn tin theo SĐT', 'sendMessage', '112', 'Không thể nhận tin nhắn từ bạn.', 'err_zalo_api_business_failed', jsonb_build_object('p', repeat(md5(random()::text), 24)), jsonb_build_object('t', repeat(md5(random()::text), 9)), jsonb_build_object('e', repeat(md5(random()::text), 20)));
