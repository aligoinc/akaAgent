-- Gỡ V729 (hàm kiểm người bị tài khoản chặn). Dòng data đã "tạm dừng" vì V729 giữ nguyên (ghi chú
-- "Không gửi vì tài khoản đã chặn người này."); khách tự mở lại. Chỉ mục ở file riêng:
-- DROP INDEX CONCURRENTLY IF EXISTS public.idx_zalo_users_account_blocked;  (chạy riêng, ngoài giao dịch)
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP FUNCTION IF EXISTS public.aka_agent_control_campaign_blocked_check(bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_campaign_blocked_check_v1(jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_campaign_blocked_dispatch(bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_campaign_blocked_apply(bigint, bigint, bigint);
DROP FUNCTION IF EXISTS private.aka_agent_campaign_blocked_check_campaign(bigint, bigint, bigint);
DROP FUNCTION IF EXISTS private.aka_agent_campaign_blocked_check(bigint, bigint, bigint[], text[]);
DROP FUNCTION IF EXISTS private.aka_agent_campaign_blocked_account(bigint, bigint, bigint, text[]);
DROP FUNCTION IF EXISTS private.aka_agent_campaign_blocked_mode();
DROP FUNCTION IF EXISTS private.aka_agent_blocked_target_action(text);
COMMIT;
