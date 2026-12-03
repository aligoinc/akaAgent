-- Bài kiểm tính đúng của thủ tục mẫu (retention.sql) trên DB nhỏ đã seed. CHỈ Postgres cục bộ. Mỗi ca in "PASS ..." hoặc dừng với lỗi.
-- Mặc định của thủ tục: sự kiện 90, bước 30, lượt 60, ai_log 30, log 60, lỗi Zalo 90, cron 14 ngày.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.setting(k text, v text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.auto_system_settings (key, value) VALUES (k, v) ON CONFLICT (key) DO UPDATE SET value = excluded.value, is_active = true
$$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, name text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', name; END IF; RETURN 'PASS ' || name; END $$;

SELECT pg_temp.setting('log_retention.pause_ms', '0'), pg_temp.setting('log_retention.probe_locks', 'true'),
       pg_temp.setting('log_retention.dependency_margin_hours', '24');

-- Ảnh chụp trước khi xoá. xmin cho biết dòng sự kiện có bị UPDATE (SET NULL) hay không.
CREATE TABLE chk_meta AS SELECT now() AS snap;
SELECT snap FROM chk_meta \gset
CREATE TABLE chk_events AS SELECT id, xmin::text AS xm, run_step_id, run_id, event_type, created_at FROM public.auto_campaign_run_events;
CREATE OR REPLACE FUNCTION pg_temp.young(p_snap timestamptz) RETURNS TABLE (t text, n bigint) LANGUAGE sql AS $$
  SELECT 'events', count(*) FROM public.auto_campaign_run_events WHERE created_at >= p_snap - interval '90 days' + interval '1 hour'
  UNION ALL SELECT 'steps', count(*) FROM public.auto_run_steps WHERE started_at >= p_snap - interval '30 days' + interval '1 hour'
  UNION ALL SELECT 'runs', count(*) FROM public.auto_runs WHERE created_at >= p_snap - interval '60 days' + interval '1 hour'
  UNION ALL SELECT 'ai_log', count(*) FROM public.ai_log WHERE created_at >= p_snap - interval '30 days' + interval '1 hour'
  UNION ALL SELECT 'logs', count(*) FROM public.auto_campaign_logs WHERE created_at >= p_snap - interval '60 days' + interval '1 hour'
  UNION ALL SELECT 'zalo', count(*) FROM public.auto_zalo_api_error_logs WHERE created_at >= p_snap - interval '90 days' + interval '1 hour'
  UNION ALL SELECT 'cron', count(*) FROM cron.job_run_details WHERE start_time >= p_snap - interval '14 days' + interval '1 hour'
$$;
CREATE TABLE chk_young AS SELECT * FROM pg_temp.young(:'snap');
CREATE TABLE chk_expected AS
SELECT 'events' t, count(*) n FROM public.auto_campaign_run_events WHERE created_at < :'snap'::timestamptz - interval '90 days' AND event_type <> 'extract_facebook_group_data'
UNION ALL SELECT 'ai_log', count(*) FROM public.ai_log x WHERE created_at < :'snap'::timestamptz - interval '30 days'
  AND NOT EXISTS (SELECT 1 FROM retired_customer_intake_live_20260901.aka_customer_intake_review_label r WHERE r.ai_log_id = x.id)
UNION ALL SELECT 'logs', count(*) FROM public.auto_campaign_logs WHERE created_at < :'snap'::timestamptz - interval '60 days'
UNION ALL SELECT 'zalo', count(*) FROM public.auto_zalo_api_error_logs WHERE created_at < :'snap'::timestamptz - interval '90 days'
UNION ALL SELECT 'cron', count(*) FROM cron.job_run_details WHERE start_time < :'snap'::timestamptz - interval '14 days';
CREATE TABLE chk_counts AS SELECT (SELECT count(*) FROM public.auto_run_steps) steps, (SELECT count(*) FROM public.auto_runs) runs;
SELECT 'snapshot' AS step, (SELECT count(*) FROM chk_events) events, (SELECT steps FROM chk_counts) steps, (SELECT runs FROM chk_counts) runs,
  (SELECT count(*) FROM public.ai_log) ai_log, (SELECT count(*) FROM public.auto_campaign_logs) logs;

-- 1. Công tắc tắt: không làm gì.
SELECT pg_temp.setting('log_retention.enabled', 'false');
CALL private.aka_agent_log_retention_run(5000, false);
SELECT pg_temp.check((SELECT count(*) FROM private.aka_agent_log_retention_batches) = 0, 'cong_tac_tat_khong_xoa');
SELECT pg_temp.setting('log_retention.enabled', 'true');

-- 2. Dry-run (chưa có chỉ mục run_step_id): đếm đúng số sẽ xoá của các bảng độc lập (±2 dòng ở ranh giới vài giây), không xoá gì.
CALL private.aka_agent_log_retention_run(60000, true);
CREATE TABLE chk_dry AS SELECT step t, sum(deleted) n FROM private.aka_agent_log_retention_batches WHERE step <> '_summary' GROUP BY step;
SELECT t, e.n AS expected, d.n AS dry_run FROM chk_expected e LEFT JOIN chk_dry d USING (t) ORDER BY t;
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM chk_expected e LEFT JOIN chk_dry d USING (t) WHERE abs(coalesce(d.n, 0) - e.n) > 2), 'dry_run_dem_dung');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events) = (SELECT count(*) FROM chk_events), 'dry_run_khong_xoa');

-- 3. Thiếu chỉ mục run_step_id: bỏ qua bước + lượt, các bảng khác vẫn xoá đủ.
TRUNCATE private.aka_agent_log_retention_batches;
CALL private.aka_agent_log_retention_run(60000, false);
SELECT pg_temp.check((SELECT locks::jsonb -> 'steps' ->> 'skipped' FROM private.aka_agent_log_retention_batches WHERE step = '_summary')
  = 'missing_run_step_id_index', 'thieu_chi_muc_bo_qua_buoc');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps) = (SELECT steps FROM chk_counts)
  AND (SELECT count(*) FROM public.auto_runs) = (SELECT runs FROM chk_counts), 'thieu_chi_muc_khong_xoa_buoc_luot');
SELECT pg_temp.check(NOT EXISTS (
  SELECT 1 FROM chk_expected e LEFT JOIN (SELECT step t, sum(deleted) n FROM private.aka_agent_log_retention_batches WHERE step <> '_summary' GROUP BY step) d USING (t)
   WHERE abs(coalesce(d.n, 0) - e.n) > 2), 'xoa_du_bang_doc_lap');

-- 4. Có chỉ mục: nhiều lượt nhỏ (ngân sách 300 ms, trần dòng nhỏ) tới khi mọi bước bắt kịp ⇒ kiểm con trỏ + thứ tự phụ thuộc.
CREATE INDEX idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id);
SELECT pg_temp.setting('log_retention.steps.max_rows', '3000'), pg_temp.setting('log_retention.runs.max_rows', '400'),
       pg_temp.setting('log_retention.events.max_rows', '2000');
\o /dev/null
SELECT 'CALL private.aka_agent_log_retention_run(300, false)' FROM generate_series(1, 400) \gexec
\o
SELECT step, next_id, last_result ->> 'deleted' AS last_deleted, last_result ->> 'caughtUp' AS caught_up FROM private.aka_agent_log_retention_state ORDER BY step;
SELECT pg_temp.check((SELECT bool_and((last_result ->> 'caughtUp')::boolean) FROM private.aka_agent_log_retention_state), 'nhieu_luot_bat_kip');

-- 5. Bất biến sau khi xoá.
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events e JOIN chk_events c USING (id) WHERE e.xmin::text <> c.xm) = 0,
  'khong_co_update_set_null_tren_su_kien');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events WHERE run_step_id IS NULL OR run_id IS NULL) = 0, 'su_kien_con_du_khoa_ngoai');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events
  WHERE created_at < :'snap'::timestamptz - interval '90 days' - interval '1 hour' AND event_type <> 'extract_facebook_group_data') = 0, 'su_kien_cu_da_xoa');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_run_events WHERE event_type = 'extract_facebook_group_data')
  = (SELECT count(*) FROM chk_events WHERE event_type = 'extract_facebook_group_data'), 'the_nhom_giu_nguyen');
-- Bước cũ hơn 30 ngày không còn sự kiện trỏ tới phải hết, trừ vùng 90–92 ngày (mất sự kiện sau khi con trỏ chính đi qua, chờ quét bám).
SELECT pg_temp.check((SELECT count(*) FROM public.auto_run_steps s WHERE s.started_at < :'snap'::timestamptz - interval '30 days' - interval '1 hour'
  AND NOT (s.started_at BETWEEN :'snap'::timestamptz - interval '92 days' - interval '1 hour' AND :'snap'::timestamptz - interval '90 days' + interval '1 hour')
  AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = s.id)) = 0, 'buoc_cu_khong_con_su_kien_da_xoa');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_runs r WHERE r.created_at < :'snap'::timestamptz - interval '60 days' - interval '1 hour'
  AND NOT (r.created_at BETWEEN :'snap'::timestamptz - interval '92 days' - interval '1 hour' AND :'snap'::timestamptz - interval '90 days' + interval '1 hour')
  AND NOT EXISTS (SELECT 1 FROM public.auto_run_steps s WHERE s.run_id = r.id)
  AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = r.id)) = 0, 'luot_cu_khong_con_buoc_su_kien_da_xoa');
SELECT pg_temp.check((SELECT count(*) FROM public.ai_log x WHERE x.created_at < :'snap'::timestamptz - interval '30 days' - interval '1 hour'
  AND NOT EXISTS (SELECT 1 FROM retired_customer_intake_live_20260901.aka_customer_intake_review_label r WHERE r.ai_log_id = x.id)) = 0, 'ai_log_cu_da_xoa');
SELECT pg_temp.check((SELECT count(*) FROM retired_customer_intake_live_20260901.aka_customer_intake_review_label) = 200, 'nhan_intake_con_nguyen');
SELECT pg_temp.check((SELECT count(*) FROM public.auto_campaign_logs WHERE created_at < :'snap'::timestamptz - interval '60 days' - interval '1 hour') = 0
  AND (SELECT count(*) FROM public.auto_zalo_api_error_logs WHERE created_at < :'snap'::timestamptz - interval '90 days' - interval '1 hour') = 0
  AND (SELECT count(*) FROM cron.job_run_details WHERE start_time < :'snap'::timestamptz - interval '14 days' - interval '1 hour') = 0, 'log_zalo_cron_cu_da_xoa');
SELECT y.t, y.n AS truoc, a.n AS sau FROM chk_young y JOIN pg_temp.young(:'snap') a USING (t) ORDER BY t;
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM chk_young y JOIN pg_temp.young(:'snap') a USING (t) WHERE a.n <> y.n), 'dong_con_han_khong_bi_xoa');

-- 6. Khoá giữ trong lô đầu tiên có xoá của mỗi bước (pg_locks ngay sau DELETE, trước COMMIT).
SELECT step, locks FROM private.aka_agent_log_retention_batches WHERE id IN (
  SELECT min(id) FROM private.aka_agent_log_retention_batches WHERE deleted > 0 AND step <> '_summary' AND locks IS NOT NULL GROUP BY step) ORDER BY step;

-- 7. Ngưỡng WAL: dừng trước lô đầu, không xoá gì.
SELECT pg_temp.setting('log_retention.events.days', '1'), pg_temp.setting('log_retention.wal_limit_mb', '0');
TRUNCATE private.aka_agent_log_retention_batches;
CALL private.aka_agent_log_retention_run(5000, false);
SELECT pg_temp.check((SELECT locks::jsonb ->> 'stop' FROM private.aka_agent_log_retention_batches WHERE step = '_summary') = 'wal'
  AND (SELECT count(*) FROM private.aka_agent_log_retention_batches WHERE step <> '_summary') = 0, 'nguong_wal_dung');
SELECT pg_temp.setting('log_retention.wal_limit_mb', '6144');

-- 8. Ngân sách: lượt có ngân sách 500 ms (mỗi lô nghỉ 50 ms) kết thúc dưới 1 giây.
SELECT pg_temp.setting('log_retention.pause_ms', '50'), pg_temp.setting('log_retention.events.max_rows', '1000000');
SELECT clock_timestamp() AS t0 \gset
CALL private.aka_agent_log_retention_run(500, false);
SELECT round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz) * 1000) AS budget_call_ms,
       pg_temp.check(clock_timestamp() - :'t0'::timestamptz < interval '1 second', 'ngan_sach_500ms') AS r;

-- 9. statement_timeout cắt cả câu CALL (như trần 120 s của pg_cron); các lô đã COMMIT trước đó vẫn giữ.
-- Cho lượt đủ việc: log chiến dịch giữ 1 ngày ⇒ nhiều lô 10.000 dòng, mỗi lô nghỉ 400 ms.
SELECT pg_temp.setting('log_retention.logs.days', '1');
SELECT next_id AS before_next FROM private.aka_agent_log_retention_state WHERE step = 'logs' \gset
SELECT pg_temp.setting('log_retention.pause_ms', '400');
SET statement_timeout = '1500ms';
\set ON_ERROR_STOP 0
CALL private.aka_agent_log_retention_run(10000, false);
\set ON_ERROR_STOP 1
RESET statement_timeout;
SELECT :'LAST_ERROR_SQLSTATE' AS timeout_state, :'LAST_ERROR_MESSAGE' AS timeout_msg;
SELECT pg_temp.check(:'LAST_ERROR_SQLSTATE' = '57014', 'statement_timeout_cat_ca_call');
SELECT pg_temp.check((SELECT next_id FROM private.aka_agent_log_retention_state WHERE step = 'logs') > :before_next, 'lo_da_commit_van_giu');
SELECT pg_advisory_unlock_all();

-- 10. Postgres cấm COMMIT trong thủ tục SECURITY DEFINER hoặc có mệnh đề SET.
CREATE PROCEDURE pg_temp.p_secdef() SECURITY DEFINER LANGUAGE plpgsql AS $$ BEGIN COMMIT; END $$;
CREATE PROCEDURE pg_temp.p_set() SET search_path = '' LANGUAGE plpgsql AS $$ BEGIN COMMIT; END $$;
\set ON_ERROR_STOP 0
CALL pg_temp.p_secdef();
SELECT :'LAST_ERROR_SQLSTATE' AS secdef_state \gset
CALL pg_temp.p_set();
SELECT :'LAST_ERROR_SQLSTATE' AS set_state \gset
\set ON_ERROR_STOP 1
SELECT pg_temp.check(:'secdef_state' = '2D000' AND :'set_state' = '2D000', 'security_definer_va_set_khong_commit_duoc');
