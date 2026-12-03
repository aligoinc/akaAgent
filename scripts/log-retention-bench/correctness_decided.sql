-- Cấu hình anh chốt ngày 03/12/2026: bước 60 ngày, lượt 90 ngày, log chiến dịch 90 ngày; KHÔNG xoá sự kiện, ai_log, lỗi Zalo, nhật ký cron.
-- Chạy trên DB nhỏ vừa seed, có chỉ mục run_step_id. CHỈ Postgres cục bộ.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
CREATE OR REPLACE FUNCTION pg_temp.setting(k text, v text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.auto_system_settings (key, value) VALUES (k, v) ON CONFLICT (key) DO UPDATE SET value = excluded.value, is_active = true
$$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, name text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', name; END IF; RETURN 'PASS ' || name; END $$;
SELECT pg_temp.setting('log_retention.enabled', 'true'), pg_temp.setting('log_retention.pause_ms', '0'),
       pg_temp.setting('log_retention.steps.days', '60'), pg_temp.setting('log_retention.runs.days', '90'),
       pg_temp.setting('log_retention.logs.days', '90'), pg_temp.setting('log_retention.events.days', '0'),
       pg_temp.setting('log_retention.ai_log.days', '0'), pg_temp.setting('log_retention.zalo.days', '0'),
       pg_temp.setting('log_retention.cron.days', '0');
CREATE INDEX idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id);
CREATE TABLE chk_meta AS SELECT now() AS snap;
SELECT snap FROM chk_meta \gset
CREATE TABLE chk_events AS SELECT id, xmin::text AS xm FROM public.auto_campaign_run_events;
CREATE TABLE chk_counts AS SELECT (SELECT count(*) FROM public.auto_campaign_run_events) ev, (SELECT count(*) FROM public.ai_log) ai,
  (SELECT count(*) FROM public.auto_zalo_api_error_logs) za, (SELECT count(*) FROM cron.job_run_details) cr,
  (SELECT count(*) FROM public.auto_run_steps WHERE started_at >= :'snap'::timestamptz - interval '60 days' + interval '1 hour') young_steps,
  (SELECT count(*) FROM public.auto_runs WHERE created_at >= :'snap'::timestamptz - interval '90 days' + interval '1 hour') young_runs,
  (SELECT count(*) FROM public.auto_campaign_logs) logs;
\o /dev/null
SELECT 'CALL private.aka_agent_log_retention_run(2000, false)' FROM generate_series(1, 200) \gexec
\o
SELECT step, last_result FROM private.aka_agent_log_retention_state ORDER BY step;
SELECT pg_temp.check((SELECT bool_and((last_result ->> 'caughtUp')::boolean) FROM private.aka_agent_log_retention_state), 'chot_bat_kip');
SELECT pg_temp.check((SELECT count(*) FROM private.aka_agent_log_retention_state WHERE step IN ('events','ai_log','zalo','cron','steps_lag','runs_lag')) = 0,
  'chot_khong_dung_bang_khong_xoa');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events) = (SELECT ev FROM chk_counts)
  AND (SELECT count(*) FROM public.ai_log) = (SELECT ai FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_zalo_api_error_logs) = (SELECT za FROM chk_counts)
  AND (SELECT count(*) FROM cron.job_run_details) = (SELECT cr FROM chk_counts), 'chot_4_bang_giu_nguyen');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events e JOIN chk_events c USING (id) WHERE e.xmin::text <> c.xm) = 0
  AND (SELECT count(*) FROM public.auto_campaign_run_events WHERE run_step_id IS NULL OR run_id IS NULL) = 0, 'chot_su_kien_khong_bi_update');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps s WHERE s.started_at < :'snap'::timestamptz - interval '60 days' - interval '1 hour'
  AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = s.id)) = 0, 'chot_buoc_qua_60_ngay_da_xoa');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps s WHERE s.started_at < :'snap'::timestamptz - interval '60 days' - interval '1 hour') > 0,
  'chot_buoc_co_su_kien_duoc_giu');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_runs r WHERE r.created_at < :'snap'::timestamptz - interval '90 days' - interval '1 hour'
  AND NOT EXISTS (SELECT 1 FROM public.auto_run_steps s WHERE s.run_id = r.id)
  AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = r.id)) = 0, 'chot_luot_qua_90_ngay_da_xoa');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps WHERE started_at >= :'snap'::timestamptz - interval '60 days' + interval '1 hour') = (SELECT young_steps FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_runs WHERE created_at >= :'snap'::timestamptz - interval '90 days' + interval '1 hour') = (SELECT young_runs FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_campaign_logs) = (SELECT logs FROM chk_counts), 'chot_dong_con_han_va_log_giu_nguyen');
