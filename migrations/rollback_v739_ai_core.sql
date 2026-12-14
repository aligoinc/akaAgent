-- Gỡ V739 (Trung tâm AI). Xoá job pg_cron, ba trigger, RPC, các hàm private.ai_core_*, chín bảng, dòng thiết lập; trả ràng buộc mã
-- của auto_assistant_signal_prefs về A1–A6 (xoá dòng K1–K9 trước). Thông báo đã gửi (auto_notifications assistant.proactive có
-- payload.aiCore) giữ nguyên. Tín hiệu đang bị giữ cho AI (status shadow, reason ai_core) được trả về pending để Trợ lý aka chủ
-- động xử lý như trước khi có V739.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $cron$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL AND to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'aka-agent-ai-core';
  END IF;
END
$cron$;

DROP TRIGGER IF EXISTS trg_aka_agent_ai_core_signal_hold ON private.auto_assistant_signals;
DROP TRIGGER IF EXISTS trg_aka_agent_ai_core_signal_job ON private.auto_assistant_signals;
DROP TRIGGER IF EXISTS trg_aka_agent_ai_core_campaign_done ON public.auto_campaigns;

UPDATE private.auto_assistant_signals SET status = 'pending', reason = NULL, updated_at = clock_timestamp()
 WHERE status = 'shadow' AND reason = 'ai_core' AND detected_at > clock_timestamp() - interval '24 hours';
UPDATE private.auto_assistant_signals SET status = 'dropped', reason = 'expired', resolved_at = clock_timestamp(), updated_at = clock_timestamp()
 WHERE status = 'shadow' AND reason = 'ai_core';

DROP FUNCTION IF EXISTS public.aka_agent_ai_core(text, jsonb);
DROP FUNCTION IF EXISTS private.ai_core_admin(text, jsonb, jsonb, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_config_history();
DROP FUNCTION IF EXISTS private.ai_core_fold(text);
DROP FUNCTION IF EXISTS private.ai_core_phone_digits(text);
DROP FUNCTION IF EXISTS private.ai_core_config_patch(jsonb);
DROP FUNCTION IF EXISTS private.ai_core_admin_report_row(private.ai_core_reports);
DROP FUNCTION IF EXISTS private.ai_core_admin_notice_row(private.ai_core_notices);
DROP FUNCTION IF EXISTS private.ai_core_admin_job_row(private.ai_core_jobs, boolean);
DROP FUNCTION IF EXISTS private.ai_core_staff_label(bigint, bigint);
DROP FUNCTION IF EXISTS private.ai_core_tick(timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_dispatch(timestamptz, jsonb, interval);
DROP FUNCTION IF EXISTS private.ai_core_emit(bigint, boolean, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_produce_daily(timestamptz, jsonb, interval);
DROP FUNCTION IF EXISTS private.ai_core_produce_forecast(timestamptz, jsonb, interval);
DROP FUNCTION IF EXISTS private.ai_core_produce_ops(timestamptz, jsonb);
DROP FUNCTION IF EXISTS private.ai_core_overview(integer, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_held(jsonb, text[]);
DROP FUNCTION IF EXISTS private.ai_core_job_view(private.ai_core_jobs);
DROP FUNCTION IF EXISTS private.ai_core_notice_validate(private.ai_core_jobs, jsonb, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_act(bigint, text, integer);
DROP FUNCTION IF EXISTS private.ai_core_fail(text);
DROP FUNCTION IF EXISTS private.ai_core_has_customer_identity(text, bigint, bigint);
DROP FUNCTION IF EXISTS private.ai_core_numbers(text);
DROP FUNCTION IF EXISTS private.ai_core_send_after(text, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_default_urgency(text);
DROP FUNCTION IF EXISTS private.ai_core_code_label(text);
DROP FUNCTION IF EXISTS private.ai_core_chat_read(bigint, bigint, text, integer, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_chat_waiting(bigint, bigint, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_notices_recent(bigint, integer, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_baseline(bigint, bigint, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_forecast(bigint, bigint, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_summary(bigint, bigint, timestamptz);
DROP FUNCTION IF EXISTS private.ai_core_campaign_done();
DROP FUNCTION IF EXISTS private.ai_core_signal_job();
DROP FUNCTION IF EXISTS private.ai_core_signal_hold();
DROP FUNCTION IF EXISTS private.ai_core_signal_label(text);
DROP FUNCTION IF EXISTS private.ai_core_enqueue(text, text, bigint, bigint, bigint, bigint, bigint, integer, jsonb, text, timestamptz, timestamptz, bigint);
DROP FUNCTION IF EXISTS private.ai_core_state_set(text, jsonb);
DROP FUNCTION IF EXISTS private.ai_core_state_get(text);
DROP FUNCTION IF EXISTS private.ai_core_at(date, time);
DROP FUNCTION IF EXISTS private.ai_core_mask_obj(jsonb);
DROP FUNCTION IF EXISTS private.ai_core_mask(text, integer);
DROP FUNCTION IF EXISTS private.ai_core_chat_allowed(bigint, jsonb);
DROP FUNCTION IF EXISTS private.ai_core_in_audience(bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS private.ai_core_time(jsonb, text, time);
DROP FUNCTION IF EXISTS private.ai_core_int(jsonb, text, integer, integer, integer);
DROP FUNCTION IF EXISTS private.ai_core_producer(jsonb, text);
DROP FUNCTION IF EXISTS private.ai_core_active(jsonb);
DROP FUNCTION IF EXISTS private.ai_core_config();

DROP TABLE IF EXISTS private.ai_core_topic_followers, private.ai_core_news, private.ai_core_topics, private.ai_core_notices,
  private.ai_core_memory, private.ai_core_reports, private.ai_core_workers, private.ai_core_state, private.ai_core_jobs;

DELETE FROM private.auto_assistant_signal_prefs WHERE code IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9');
ALTER TABLE private.auto_assistant_signal_prefs DROP CONSTRAINT auto_assistant_signal_prefs_code_check;
ALTER TABLE private.auto_assistant_signal_prefs ADD CONSTRAINT auto_assistant_signal_prefs_code_check CHECK (code = ANY (ARRAY[
  'A1'::text, 'A2'::text, 'A3'::text, 'A4'::text, 'A5'::text, 'A6'::text]));

DELETE FROM public.auto_system_settings WHERE key = 'ai_core.config';

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE (n.nspname = 'private' AND p.proname LIKE 'ai\_core\_%') OR (n.nspname = 'public' AND p.proname = 'aka_agent_ai_core')) THEN
    RAISE EXCEPTION 'gỡ V739: còn hàm ai_core';
  END IF;
END
$post$;
COMMIT;
