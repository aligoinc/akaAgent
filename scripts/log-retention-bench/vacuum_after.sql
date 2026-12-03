-- VACUUM từng bảng sau một checkpoint, giới hạn tốc độ như autovacuum production (cost_delay 2 ms, cost_limit 200). CHỈ cục bộ.
\set ON_ERROR_STOP 1
SET vacuum_cost_delay = '2ms';
SET vacuum_cost_limit = 200;
CHECKPOINT;
\set t 'public.auto_run_steps'
SELECT pg_current_wal_insert_lsn() AS l0, clock_timestamp() AS t0 \gset
VACUUM public.auto_run_steps;
SELECT 'auto_run_steps' AS bang, pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz)::numeric, 1) AS giay;
SELECT pg_current_wal_insert_lsn() AS l0, clock_timestamp() AS t0 \gset
VACUUM public.auto_campaign_run_events;
SELECT 'auto_campaign_run_events' AS bang, pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz)::numeric, 1) AS giay;
SELECT pg_current_wal_insert_lsn() AS l0, clock_timestamp() AS t0 \gset
VACUUM public.auto_runs;
SELECT 'auto_runs' AS bang, pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz)::numeric, 1) AS giay;
SELECT pg_current_wal_insert_lsn() AS l0, clock_timestamp() AS t0 \gset
VACUUM public.ai_log;
SELECT 'ai_log' AS bang, pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz)::numeric, 1) AS giay;
SELECT pg_current_wal_insert_lsn() AS l0, clock_timestamp() AS t0 \gset
VACUUM public.auto_campaign_logs;
SELECT 'auto_campaign_logs' AS bang, pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz)::numeric, 1) AS giay;
SELECT pg_current_wal_insert_lsn() AS l0, clock_timestamp() AS t0 \gset
VACUUM public.auto_zalo_api_error_logs;
SELECT 'auto_zalo_api_error_logs' AS bang, pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz)::numeric, 1) AS giay;
SELECT pg_current_wal_insert_lsn() AS l0, clock_timestamp() AS t0 \gset
VACUUM cron.job_run_details;
SELECT 'cron.job_run_details' AS bang, pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, round(extract(epoch FROM clock_timestamp() - :'t0'::timestamptz)::numeric, 1) AS giay;
