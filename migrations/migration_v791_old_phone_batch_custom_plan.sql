-- V791: hàm đọc khách hàng cũ (V780) lập kế hoạch riêng cho từng chiến dịch.
--
-- Vì sao: aka_agent_old_phone_batch_v1 lặp qua từng chiến dịch. Từ chiến dịch thứ 6, PL/pgSQL dùng kế hoạch
-- chung cho câu lấy tin đã gửi; kế hoạch đó đi idx_campaign_details_page (campaign_id, created_at, id), đọc mọi
-- dòng kết quả của chiến dịch (tra số, kết bạn, lỗi…) rồi mới lọc status / action_code. Kế hoạch riêng đi
-- idx_auto_campaign_details_automation_status và chỉ đọc dòng "thành công".
-- Đo trên production 14/12/2026 (chỉ đọc, nhân viên 1368, một lượt 5.000 tin): bảng auto_campaign_details
-- 21.356 → 5.176 khối; lúc dữ liệu đã nằm trong bộ nhớ 1,6 → 1,1 giây; lần đầu đọc từ đĩa 18 giây.
-- Kết quả trả về không đổi.
--
-- Chỉ đổi thiết lập của hàm (ALTER FUNCTION … SET), không đổi thân hàm, quyền, chủ. ALTER FUNCTION làm PostgREST
-- nạp lại schema: apply ngoài giờ làm việc. Gỡ: rollback_v791_old_phone_batch_custom_plan.sql (gỡ V791 trước V780).
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $pre$
DECLARE p pg_proc;
BEGIN
  SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure('public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)');
  IF md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM '3480867c84171ab50a980d998baca20c'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp','statement_timeout=60s','jit=off'] THEN
    RAISE EXCEPTION 'v791_preflight: aka_agent_old_phone_batch_v1 khác bản V780';
  END IF;
END
$pre$;

ALTER FUNCTION public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb) SET plan_cache_mode = force_custom_plan;

DO $post$
DECLARE p pg_proc;
BEGIN
  SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure('public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)');
  IF p.proconfig IS DISTINCT FROM
       ARRAY['search_path=pg_catalog, pg_temp','statement_timeout=60s','jit=off','plan_cache_mode=force_custom_plan']
     OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM '0b43457f41ccae93e5104a89d110b3a4'
     OR p.prosecdef OR p.provolatile<>'s' OR pg_get_userbyid(p.proowner)<>'postgres'
     OR NOT has_function_privilege('aka_agent_desktop',p.oid,'execute')
     OR NOT has_function_privilege('service_role',p.oid,'execute')
     OR has_function_privilege('anon',p.oid,'execute') OR has_function_privilege('authenticated',p.oid,'execute')
     OR has_function_privilege('aka_agent_chat_api',p.oid,'execute') THEN
    RAISE EXCEPTION 'v791_postflight';
  END IF;
END
$post$;

COMMIT;
