-- Dữ liệu cho bài nối hai phía (WebApp scripts/ai-core/api-db-e2e.mts): tổ chức 1, nhân viên 1 (Hà, admin akaBiz), một tài khoản Zalo,
-- hai chiến dịch, Trung tâm AI bật chế độ shadow cho mọi khách, ba việc sẵn cho ba vai.
\set ON_ERROR_STOP 1
\set QUIET 1
UPDATE public.org_staff SET is_admin_akabiz = (id = 1), name = CASE WHEN id = 1 THEN 'Trần Thu Hà' ELSE name END;
INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, staff_id, organization_id, is_zalo_server)
VALUES (501, 'Zalo Lan', 'zalo', 'đã đăng nhập', 1, 1, false);
INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, staff_id, organization_id, note, schedule, schedule_end_date, refresh_data, last_run_at)
VALUES (601, 'Chăm khách tháng 11', 'zalo_message_phone', 501, 'tạm dừng', 1, 1, 'Tài khoản bị Zalo tạm khoá nhắn tin người lạ', now(), now() + interval '10 days', false, now() - interval '1 hour'),
       (602, 'Mời hội thảo', 'zalo_message_phone', 501, 'đang chạy', 1, 1, NULL, now(), now() + interval '10 days', false, now() - interval '10 minutes');
INSERT INTO public.auto_campaign_details (campaign_id, action_code, status, is_delete, created_at, account_id)
SELECT 602, 'zalo_message_phone', 'thành công', false, now() - (g || ' minutes')::interval, 501 FROM generate_series(1, 100) g;
INSERT INTO public.auto_campaign_input_data (campaign_id, status) SELECT 602, 'chờ xử lý' FROM generate_series(1, 120);
UPDATE public.auto_system_settings SET value = '{"mode":"shadow","audience":"all","organizationIds":[],"producers":{"viec_ket":false,"chay_xong":false,"du_bao":false,"xem_ngay":false,"suc_khoe":false,"danh_gia_tuan":false,"chu_de":false}}'
 WHERE key = 'ai_core.config';
SELECT private.ai_core_enqueue('xu_ly', 'xem_ngay', 1, 1, 601, 501, NULL, 1, '{"reason":"Chiến dịch Chăm khách tháng 11 đang tạm dừng"}'::jsonb,
  'e2e:xu_ly', now(), now() + interval '1 day');
SELECT private.ai_core_enqueue('dieu_hanh', 'bao_dieu_hanh', NULL, NULL, NULL, NULL, NULL, 2, '{"note":"Kiểm thử đầu cuối"}'::jsonb,
  'e2e:dieu_hanh', now(), now() + interval '1 day');
