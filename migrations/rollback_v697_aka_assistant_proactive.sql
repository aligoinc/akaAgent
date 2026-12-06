-- Gỡ V697 (Trợ lý aka chủ động, đợt 1). Xoá tin `assistant.proactive` (mục hộp Trợ lý aka của nó xoá theo khoá ngoại), bảng tín hiệu,
-- trigger, hàm, job, thiết lập; trả ràng buộc loại thông báo về bản 30/11/2026. Thông báo cũ (chiến dịch / tài khoản) đã bị thay
-- bằng tin chủ động trong lúc bật thì không tạo lại.
BEGIN;
SET LOCAL lock_timeout = '3s';
-- Bản vá ngoài kho 06/12/2026 (migrations/snapshots/assistant-proactive-email-20261206/README.md) thêm hai hàm A6 đọc bảng tín hiệu:
-- gỡ bản vá đó trước, không thì hai hàm còn lại trỏ vào bảng đã xoá.
DO $patch$
BEGIN
  IF to_regprocedure('private.aka_agent_proactive_detect_email_loi(timestamptz,integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'gỡ V697: còn bản vá A6 06/12/2026, gỡ trước bằng migrations/snapshots/assistant-proactive-email-20261206/rollback_proactive_email_loi.sql';
  END IF;
END
$patch$;
DO $cron$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    IF to_regclass('cron.job') IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-assistant-proactive') THEN
        PERFORM cron.unschedule('aka-agent-assistant-proactive');
      END IF;
    END IF;
  END IF;
END
$cron$;
DROP TRIGGER IF EXISTS trg_aka_agent_proactive_divert ON public.auto_notifications;
DROP TRIGGER IF EXISTS trg_aka_agent_proactive_campaign ON public.auto_campaigns;
DROP TRIGGER IF EXISTS trg_aka_agent_proactive_account ON public.auto_accounts;
DROP FUNCTION IF EXISTS private.aka_agent_proactive_campaign_changed();
DROP FUNCTION IF EXISTS private.aka_agent_proactive_account_changed();
DROP FUNCTION IF EXISTS public.aka_agent_control_assistant_proactive(bigint, bigint, text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_tick(timestamptz);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_quiet(timestamptz, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_emit(bigint, bigint, bigint[], text, boolean, boolean, timestamptz);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_item(private.auto_assistant_signals);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_clock(timestamptz);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_mask(text, integer);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_detect_desktop(timestamptz, integer);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_divert();
DROP FUNCTION IF EXISTS private.aka_agent_proactive_account_held(bigint, bigint);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_a3_campaign(public.auto_campaigns, timestamptz);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_record(bigint, bigint, text, text, bigint, bigint, jsonb, text, bigint);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_route(bigint, bigint, text);
DROP FUNCTION IF EXISTS private.aka_agent_proactive_config();
DROP TABLE IF EXISTS private.auto_assistant_signal_prefs;
DROP TABLE IF EXISTS private.auto_assistant_signals;
DELETE FROM public.auto_notification_deliveries WHERE notification_id IN (SELECT id FROM public.auto_notifications WHERE event_type = 'assistant.proactive');
DELETE FROM public.auto_notifications WHERE event_type = 'assistant.proactive';
DELETE FROM public.auto_system_settings WHERE key = 'ai_assistant.proactive';
ALTER TABLE public.auto_notifications DROP CONSTRAINT auto_notifications_event_type_check;
ALTER TABLE public.auto_notifications ADD CONSTRAINT auto_notifications_event_type_check CHECK (event_type = ANY (ARRAY[
  'campaign.status_changed'::text, 'account.status_changed'::text, 'report.scheduled'::text, 'data_group.membership_changed'::text,
  'system.test'::text, 'system.verify_email'::text, 'package.expiring'::text, 'assistant.result'::text, 'report.morning'::text]));
COMMIT;
