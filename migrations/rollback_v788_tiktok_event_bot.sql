-- Gỡ V788 (Bot sự kiện TikTok): job dọn, hàm, 4 bảng (mất cài đặt, quy tắc, nhật ký của bot TikTok). Không đụng V672 / V758.
-- App Desktop đang chạy gặp PGRST202 thì bộ chạy tự tắt; trang Web báo "đang được cập nhật".
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-tiktok-event-bot-maintenance') THEN
    PERFORM cron.unschedule('aka-agent-tiktok-event-bot-maintenance');
  END IF;
END
$cron$;

DROP FUNCTION IF EXISTS public.aka_agent_control_tiktok_event_bot(bigint, bigint, text, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint, uuid, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_desktop_tiktok_event_bot_claim_v1(text, bigint[], integer);
DROP FUNCTION IF EXISTS public.aka_agent_desktop_tiktok_event_bot_comments_v1(bigint, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_desktop_tiktok_event_bot_sync_v1();
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_save(bigint, bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_close_pending(bigint, text, bigint[], boolean);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_rule_normalize(jsonb, integer);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_get(bigint, bigint, bigint);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_owned_account(bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_exclusions_json(bigint);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_account_json(bigint);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_error_message(text);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_fail(text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_maintenance();
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_since(timestamptz);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_runner_account(bigint, bigint);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_gap_hit(bigint, text, integer);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_excluded(bigint, text, text);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_config_norm(jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_tiktok_event_bot_access(bigint, bigint);

DROP TABLE IF EXISTS public.auto_tiktok_event_bot_exclusions;
DROP TABLE IF EXISTS public.auto_tiktok_event_bot_jobs;
DROP TABLE IF EXISTS public.auto_tiktok_event_bot_rules;
DROP TABLE IF EXISTS public.auto_tiktok_event_bot_settings;

COMMIT;
