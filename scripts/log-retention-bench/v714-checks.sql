-- Bài kiểm V714 (thủ tục chính thức) trên DB nhỏ đã seed, đã apply p1 + p2. CHỈ Postgres cục bộ. Mỗi ca in "PASS ..." hoặc dừng.
-- Thiết lập mặc định do migration ghi: bước 60, lượt 90, log 90 ngày; công tắc tắt.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
CREATE OR REPLACE FUNCTION pg_temp.setting(k text, v text) RETURNS void LANGUAGE sql AS $$
  UPDATE public.auto_system_settings SET value = v, updated_at = now() WHERE key = k
$$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, name text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', name; END IF; RETURN 'PASS ' || name; END $$;

-- 0. Quyền và job (postflight đã kiểm, kiểm lại cho rõ).
SELECT pg_temp.check(NOT has_function_privilege('anon', 'private.aka_agent_log_retention_run(integer,boolean)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'private.aka_agent_log_retention_run(integer,boolean)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'private.aka_agent_log_retention_run(integer,boolean)', 'EXECUTE')
  AND NOT has_table_privilege('anon', 'private.aka_agent_log_retention_state', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'private.aka_agent_log_retention_runs', 'SELECT'), 'v714_quyen_hep');
SELECT pg_temp.check(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-log-retention' AND schedule = '*/5 19-21 * * *'
  AND command = 'CALL private.aka_agent_log_retention_run(80000, false)'), 'v714_job_pg_cron');
SELECT pg_temp.check((SELECT value FROM public.auto_system_settings WHERE key = 'log_retention.enabled') = 'false', 'v714_cong_tac_tat_mac_dinh');

-- Ảnh chụp.
CREATE TABLE chk_meta AS SELECT now() AS snap;
SELECT snap FROM chk_meta \gset
CREATE TABLE chk_events AS SELECT id, xmin::text AS xm FROM public.auto_campaign_run_events;
CREATE TABLE chk_counts AS SELECT
  (SELECT count(*) FROM public.auto_campaign_run_events) ev, (SELECT count(*) FROM public.ai_log) ai,
  (SELECT count(*) FROM public.auto_zalo_api_error_logs) za, (SELECT count(*) FROM cron.job_run_details) cr,
  (SELECT count(*) FROM public.auto_run_steps) steps_all, (SELECT count(*) FROM public.auto_runs) runs_all, (SELECT count(*) FROM public.auto_campaign_logs) logs_all,
  (SELECT count(*) FROM public.auto_run_steps WHERE started_at >= :'snap'::timestamptz - interval '60 days' + interval '1 hour') young_steps,
  (SELECT count(*) FROM public.auto_runs WHERE created_at >= :'snap'::timestamptz - interval '90 days' + interval '1 hour') young_runs,
  (SELECT count(*) FROM public.auto_run_steps s WHERE s.started_at < :'snap'::timestamptz - interval '60 days'
     AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = s.id)) steps_exp,
  (SELECT count(*) FROM public.auto_runs r WHERE r.created_at < :'snap'::timestamptz - interval '90 days'
     AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = r.id)) runs_exp,
  (SELECT count(*) FROM public.auto_campaign_logs WHERE created_at < :'snap'::timestamptz - interval '90 days') logs_exp;
SELECT * FROM chk_counts;

-- 1. Công tắc tắt: lượt thật không làm gì, không ghi gì.
CALL private.aka_agent_log_retention_run(5000, false);
SELECT pg_temp.check((SELECT count(*) FROM private.aka_agent_log_retention_state) = 0
  AND (SELECT count(*) FROM private.aka_agent_log_retention_runs) = 0
  AND (SELECT count(*) FROM public.auto_run_steps) = (SELECT steps_all FROM chk_counts), 'v714_tat_khong_lam_gi');

-- 2. Dry-run khi công tắc tắt: cộng dồn qua nhiều lượt nhỏ, đếm đúng, không xoá gì.
SELECT pg_temp.setting('log_retention.pause_ms', '0');
\o /dev/null
SELECT 'CALL private.aka_agent_log_retention_run(1000, true)' FROM generate_series(1, 60) \gexec
\o
SELECT step, next_id, last_result ->> 'total' AS total, last_result ->> 'caughtUp' AS caught_up FROM private.aka_agent_log_retention_state ORDER BY step;
SELECT pg_temp.check((SELECT bool_and((last_result ->> 'caughtUp')::boolean) FROM private.aka_agent_log_retention_state WHERE step LIKE 'dry\_%')
  AND (SELECT count(*) FROM private.aka_agent_log_retention_state WHERE step NOT LIKE 'dry\_%') = 0, 'v714_dry_run_bat_kip');
SELECT pg_temp.check(abs((SELECT (last_result ->> 'total')::bigint FROM private.aka_agent_log_retention_state WHERE step = 'dry_steps') - (SELECT steps_exp FROM chk_counts)) <= 2
  AND abs((SELECT (last_result ->> 'total')::bigint FROM private.aka_agent_log_retention_state WHERE step = 'dry_runs') - (SELECT runs_exp FROM chk_counts)) <= 2
  AND (SELECT (last_result ->> 'total')::bigint FROM private.aka_agent_log_retention_state WHERE step = 'dry_logs') = (SELECT logs_exp FROM chk_counts),
  'v714_dry_run_dem_dung');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps) = (SELECT steps_all FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_runs) = (SELECT runs_all FROM chk_counts)
  AND (SELECT count(*) FROM private.aka_agent_log_retention_runs WHERE dry_run) > 0, 'v714_dry_run_khong_xoa');

-- 3. Bật, nhiều lượt nhỏ (ngân sách 300 ms, trần dòng nhỏ) tới khi bắt kịp.
SELECT pg_temp.setting('log_retention.enabled', 'true'), pg_temp.setting('log_retention.steps.max_rows', '3000'),
       pg_temp.setting('log_retention.runs.max_rows', '400');
\o /dev/null
SELECT 'CALL private.aka_agent_log_retention_run(300, false)' FROM generate_series(1, 600) \gexec
\o
SELECT step, next_id, last_result ->> 'total' AS total, last_result ->> 'caughtUp' AS caught_up FROM private.aka_agent_log_retention_state ORDER BY step;
SELECT pg_temp.check((SELECT bool_and((last_result ->> 'caughtUp')::boolean) FROM private.aka_agent_log_retention_state WHERE step IN ('steps', 'runs', 'logs'))
  AND (SELECT count(*) FROM private.aka_agent_log_retention_state WHERE step IN ('steps', 'runs', 'logs')) = 3, 'v714_bat_kip');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events) = (SELECT ev FROM chk_counts)
  AND (SELECT count(*) FROM public.ai_log) = (SELECT ai FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_zalo_api_error_logs) = (SELECT za FROM chk_counts)
  AND (SELECT count(*) FROM cron.job_run_details) = (SELECT cr FROM chk_counts), 'v714_4_bang_giu_nguyen');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events e JOIN chk_events c USING (id) WHERE e.xmin::text <> c.xm) = 0
  AND (SELECT count(*) FROM public.auto_campaign_run_events WHERE run_step_id IS NULL OR run_id IS NULL) = 0, 'v714_su_kien_khong_bi_update');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps s WHERE s.started_at < :'snap'::timestamptz - interval '60 days' - interval '1 hour'
  AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = s.id)) = 0
  AND (SELECT count(*) FROM public.auto_run_steps s WHERE s.started_at < :'snap'::timestamptz - interval '60 days' - interval '1 hour') > 0, 'v714_buoc');
SELECT pg_temp.check(abs((SELECT steps_all FROM chk_counts) - (SELECT count(*) FROM public.auto_run_steps)
  - (SELECT (last_result ->> 'total')::bigint FROM private.aka_agent_log_retention_state WHERE step = 'steps')) = 0
  AND abs((SELECT (last_result ->> 'total')::bigint FROM private.aka_agent_log_retention_state WHERE step = 'steps') - (SELECT steps_exp FROM chk_counts)) <= 2,
  'v714_so_buoc_xoa_khop_dry_run');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_runs r WHERE r.created_at < :'snap'::timestamptz - interval '90 days' - interval '1 hour'
  AND NOT EXISTS (SELECT 1 FROM public.auto_run_steps s WHERE s.run_id = r.id)
  AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = r.id)) = 0
  AND abs((SELECT (last_result ->> 'total')::bigint FROM private.aka_agent_log_retention_state WHERE step = 'runs') - (SELECT runs_exp FROM chk_counts)) <= 2,
  'v714_luot');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps WHERE started_at >= :'snap'::timestamptz - interval '60 days' + interval '1 hour') = (SELECT young_steps FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_runs WHERE created_at >= :'snap'::timestamptz - interval '90 days' + interval '1 hour') = (SELECT young_runs FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_campaign_logs) = (SELECT logs_all FROM chk_counts) - (SELECT logs_exp FROM chk_counts), 'v714_dong_con_han_giu_nguyen');
SELECT pg_temp.check((SELECT count(*) FROM private.aka_agent_log_retention_runs WHERE NOT dry_run) > 0
  AND (SELECT count(*) FROM private.aka_agent_log_retention_runs WHERE NOT dry_run AND (result -> 'steps' ->> 'rows')::bigint > 0) > 0, 'v714_bang_tom_tat');

-- 4. 0 ngày = không xoá; 1–6 ngày tính là 7.
SELECT pg_temp.setting('log_retention.steps.days', '0');
CALL private.aka_agent_log_retention_run(5000, false);
SELECT pg_temp.check((SELECT result -> 'steps' ->> 'skipped' FROM private.aka_agent_log_retention_runs ORDER BY id DESC LIMIT 1) = 'disabled', 'v714_0_ngay_khong_xoa');
SELECT pg_temp.setting('log_retention.steps.days', '60');
SELECT count(*) AS logs_7 FROM public.auto_campaign_logs WHERE created_at >= now() - interval '7 days' + interval '1 hour' \gset
SELECT pg_temp.setting('log_retention.logs.days', '3'), pg_temp.setting('log_retention.logs.max_rows', '10000000');
\o /dev/null
SELECT 'CALL private.aka_agent_log_retention_run(5000, false)' FROM generate_series(1, 20) \gexec
\o
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_logs WHERE created_at >= now() - interval '7 days' + interval '1 hour') >= :logs_7
  AND (SELECT count(*) FROM public.auto_campaign_logs WHERE created_at < now() - interval '7 days' - interval '1 hour') = 0
  AND (SELECT (last_result ->> 'days')::int FROM private.aka_agent_log_retention_state WHERE step = 'logs') = 7, 'v714_san_7_ngay');
SELECT pg_temp.setting('log_retention.logs.days', '90');

-- 5. Thiếu chỉ mục run_step_id: bỏ qua bước dọn auto_run_steps; lượt không tiến vì chờ con trỏ bước.
DROP INDEX public.idx_campaign_run_events_run_step;
CALL private.aka_agent_log_retention_run(5000, false);
SELECT pg_temp.check((SELECT result -> 'steps' ->> 'skipped' FROM private.aka_agent_log_retention_runs ORDER BY id DESC LIMIT 1) = 'missing_run_step_id_index',
  'v714_thieu_chi_muc_bo_qua');
CREATE INDEX idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id);

-- 6. Ngưỡng WAL chưa archive: có việc mà WAL chưa archive vượt ngưỡng thì dừng trước lô đầu.
SELECT pg_switch_wal();
DO $$ BEGIN FOR i IN 1..50 LOOP PERFORM pg_sleep(0.2); EXIT WHEN (SELECT last_archived_wal FROM pg_stat_archiver) IS NOT NULL; END LOOP; END $$;
CREATE TABLE chk_wal AS SELECT g FROM generate_series(1, 20000) g;
SELECT private.aka_agent_log_retention_wal_backlog() AS wal_backlog_bytes;
SELECT pg_temp.setting('log_retention.wal_backlog_limit_mb', '0'), pg_temp.setting('log_retention.runs.days', '7');
SELECT count(*) AS runs_before FROM public.auto_runs \gset
CALL private.aka_agent_log_retention_run(5000, false);
SELECT pg_temp.check((SELECT stop_reason FROM private.aka_agent_log_retention_runs ORDER BY id DESC LIMIT 1) = 'wal_backlog'
  AND (SELECT count(*) FROM public.auto_runs) = :runs_before, 'v714_nguong_wal');
SELECT pg_temp.setting('log_retention.wal_backlog_limit_mb', '6144'), pg_temp.setting('log_retention.runs.days', '90');

-- 7. statement_timeout cắt cả câu CALL (như trần 120 giây của pg_cron); các lô đã COMMIT vẫn giữ.
-- Cho lượt đủ việc: đưa con trỏ bước về 0 ⇒ quét lại ~10 lô 5.000 id (dòng đã xoá / bước còn sự kiện), mỗi lô nghỉ 400 ms.
UPDATE private.aka_agent_log_retention_state SET next_id = 0 WHERE step = 'steps';
SELECT pg_temp.setting('log_retention.steps.max_rows', '10000000'), pg_temp.setting('log_retention.pause_ms', '400');
SET statement_timeout = '1500ms';
\set ON_ERROR_STOP 0
CALL private.aka_agent_log_retention_run(10000, false);
\set ON_ERROR_STOP 1
RESET statement_timeout;
SELECT pg_temp.check(:'LAST_ERROR_SQLSTATE' = '57014', 'v714_statement_timeout_cat_ca_call');
SELECT pg_temp.check((SELECT next_id FROM private.aka_agent_log_retention_state WHERE step = 'steps') > 0, 'v714_lo_da_commit_van_giu');
SELECT pg_advisory_unlock_all();
SELECT pg_temp.setting('log_retention.pause_ms', '100'), pg_temp.setting('log_retention.steps.max_rows', '300000');
