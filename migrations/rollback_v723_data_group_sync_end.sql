-- Gỡ V723 (ngày kết thúc đồng bộ Nhóm data). Gỡ cả hai cột: mất ngày đồng bộ khách đã đặt; nguồn đang nhận quay về nhận mãi
-- như trước V723. Nguồn đã dừng vì hết ngày / chỉ lấy một lần giữ nguyên trạng thái "stopped" (stop_reason sync_ended /
-- sync_once). Gỡ trước khi đưa app về bản cũ không có ô này cũng được: app mới gọi RPC thiếu thì ẩn ô.
BEGIN;
SET LOCAL lock_timeout = '3s';

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'aka-agent-data-group-sync-end';

DROP PROCEDURE IF EXISTS private.aka_agent_data_group_sync_end_run(integer, integer);
DROP FUNCTION IF EXISTS private.aka_agent_data_group_sync_log_prefix(bigint);
DROP FUNCTION IF EXISTS public.aka_agent_set_campaign_data_group_sync(bigint,bigint,bigint,boolean,date,boolean,text,text,text);
DROP FUNCTION IF EXISTS public.aka_agent_set_campaign_data_group_sync(bigint,bigint,bigint,boolean,date,boolean,text);
DROP TRIGGER IF EXISTS trg_aka_agent_data_group_source_sync_reopen ON public.auto_campaign_data_group_sources;
DROP FUNCTION IF EXISTS private.aka_agent_data_group_source_sync_reopen();
DROP FUNCTION IF EXISTS private.aka_agent_data_group_route_pending(bigint);
DROP INDEX IF EXISTS public.idx_auto_campaign_data_group_sources_sync_end;
ALTER TABLE public.auto_campaign_data_group_sources
  DROP COLUMN IF EXISTS sync_once,
  DROP COLUMN IF EXISTS sync_end_date;
DROP FUNCTION IF EXISTS private.aka_agent_vn_today();

DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v723_data_group_sync_end';

COMMIT;
