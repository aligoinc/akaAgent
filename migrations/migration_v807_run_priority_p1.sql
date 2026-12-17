-- V807 p1. Giữ khoá DDL trong giao dịch ngắn, kiểm dữ liệu ở giao dịch sau.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';
ALTER TABLE public.auto_campaigns
  ADD COLUMN run_priority smallint NOT NULL DEFAULT 0,
  ADD CONSTRAINT auto_campaigns_run_priority_check CHECK (run_priority IN (-1,0,1)) NOT VALID;
GRANT INSERT(run_priority), UPDATE(run_priority) ON public.auto_campaigns TO aka_agent_desktop;
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE public.auto_campaigns VALIDATE CONSTRAINT auto_campaigns_run_priority_check;
INSERT INTO public.auto_system_settings(key, value, description)
VALUES ('campaign.run_priority', '{"audience":"off"}', 'Mức ưu tiên chiến dịch');
COMMIT;
