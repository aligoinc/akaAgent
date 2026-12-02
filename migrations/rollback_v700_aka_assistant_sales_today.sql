-- Gỡ V700 (Trợ lý aka "việc bán hàng hôm nay"). Chạy SAU rollback_v701_aka_assistant_reply_waiting.sql (V701 dùng
-- private.aka_agent_reply_kind và chỉ mục responded_v700). Gỡ là mất hồ sơ kinh doanh đã lưu và hai cột followed_up_at /
-- reply_kind (dữ liệu app đã ghi). Không xoá dòng sổ migration (sổ giữ lịch sử).
-- Hai chỉ mục CONCURRENTLY chạy riêng từng lệnh, ngoài giao dịch, SAU khi giao dịch dưới đây xong:
--   DROP INDEX CONCURRENTLY IF EXISTS public.auto_campaign_engagement_responded_v700;
--   DROP INDEX CONCURRENTLY IF EXISTS public.auto_campaign_engagement_friended_v700;
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regprocedure('private.aka_agent_proactive_detect_replies(timestamptz)') IS NOT NULL THEN
    RAISE EXCEPTION 'Gỡ V701 trước (rollback_v701_aka_assistant_reply_waiting.sql)';
  END IF;
END
$pre$;

DROP FUNCTION IF EXISTS public.aka_agent_assistant_sales_today_v1(bigint, bigint);
DROP FUNCTION IF EXISTS public.aka_agent_assistant_business_profile_v1(text, bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_followup_campaign_engagement(bigint, bigint, text, jsonb, text, text);
DROP FUNCTION IF EXISTS private.aka_agent_reply_kind(text, text);
DROP TABLE IF EXISTS private.auto_assistant_business_profiles;
ALTER TABLE public.auto_campaign_detail_zalo_engagement
  DROP COLUMN IF EXISTS followed_up_at,
  DROP COLUMN IF EXISTS reply_kind;
DELETE FROM public.auto_system_settings WHERE key = 'ai_assistant.sales_today';

COMMIT;
