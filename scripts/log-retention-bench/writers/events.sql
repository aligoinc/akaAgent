-- Sự kiện của bước đang chạy (FK tới bước / lượt / chiến dịch / tài khoản).
SELECT id AS sid, run_id AS rid FROM public.auto_run_steps ORDER BY id DESC LIMIT 1 \gset
\set camp random(1, 20000)
\set acc random(1, 5000)
INSERT INTO public.auto_campaign_run_events (campaign_id, campaign_action_id, account_id, run_id, run_step_id, node_id, event_type, event_name, status, is_user_visible, target_url, message, extracted_data, debug_data) VALUES (:camp, 'facebook_find_data_group', :acc, :rid, :sid, 'n2', 'extract_post_data', 'extract_post_data', 'success', true, 'https://www.facebook.com/groups/1/posts/2', 'Đã lấy dữ liệu bài', jsonb_build_object('data', repeat(md5(random()::text), 20)), jsonb_build_object('rawText', repeat(md5(random()::text), 8)));
