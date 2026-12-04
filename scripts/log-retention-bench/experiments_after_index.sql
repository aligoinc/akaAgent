-- Sau khi có chỉ mục run_step_id, đo trong giao dịch rồi ROLLBACK (CHỈ Postgres cục bộ).
\set ON_ERROR_STOP 1
\pset pager off
\echo '=== E4: xoá 5.000 bước cũ nhất không còn sự kiện trỏ tới (có điều kiện giữ, có chỉ mục)'
BEGIN;
SELECT pg_current_wal_insert_lsn() AS l0 \gset
EXPLAIN (ANALYZE, COSTS OFF, BUFFERS) DELETE FROM public.auto_run_steps x WHERE x.id IN (SELECT id FROM public.auto_run_steps ORDER BY id LIMIT 5000)
  AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = x.id);
SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes;
ROLLBACK;
\echo '=== E5: KHÔNG có điều kiện giữ: xoá 5.000 bước đang có sự kiện trỏ tới ⇒ Postgres UPDATE SET NULL trên bảng sự kiện'
BEGIN;
CREATE TEMP TABLE e5_steps ON COMMIT DROP AS
  SELECT DISTINCT run_step_id AS id FROM public.auto_campaign_run_events WHERE created_at < now() - interval '30 days' ORDER BY 1 LIMIT 5000;
SELECT count(*) AS so_su_kien_tro_toi FROM public.auto_campaign_run_events e JOIN e5_steps s ON s.id = e.run_step_id;
SELECT pg_current_wal_insert_lsn() AS l0 \gset
EXPLAIN (ANALYZE, COSTS OFF, BUFFERS) DELETE FROM public.auto_run_steps x USING e5_steps s WHERE x.id = s.id;
SELECT count(*) AS su_kien_bi_update_set_null FROM public.auto_campaign_run_events WHERE run_step_id IS NULL;
SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes;
ROLLBACK;
