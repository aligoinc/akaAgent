-- Gỡ V692 (Bot từ khoá). XOÁ toàn bộ bot, quy tắc, tài khoản áp dụng, nhật ký và danh sách khách không trả lời.
-- Không đụng bảng / hàm nào khác. Gỡ V693 (block, element) riêng. Một giao dịch; DDL nên chạy buổi tối.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '2min';

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-keyword-bot-maintenance') THEN
      PERFORM cron.unschedule('aka-agent-keyword-bot-maintenance');
    END IF;
  END IF;
END
$cron$;

DROP FUNCTION IF EXISTS public.aka_agent_desktop_keyword_bot(text, jsonb);
DO $fns$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'private' AND p.proname LIKE 'aka\_agent\_keyword\_bot%' LOOP
    EXECUTE format('DROP FUNCTION %s', f);
  END LOOP;
END
$fns$;
DROP TABLE IF EXISTS public.auto_keyword_bot_exclusions;
DROP TABLE IF EXISTS public.auto_keyword_bot_runs;
DROP TABLE IF EXISTS public.auto_keyword_bot_rule_media;
DROP TABLE IF EXISTS public.auto_keyword_bot_rules;
DROP TABLE IF EXISTS public.auto_keyword_bot_targets;
DROP TABLE IF EXISTS public.auto_keyword_bots;
DELETE FROM public.auto_system_settings WHERE key = 'keyword_bot';
COMMIT;
