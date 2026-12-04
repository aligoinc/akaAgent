-- Chi phí khoá ngoại khi xoá, đo trong giao dịch rồi ROLLBACK (CHỈ Postgres cục bộ). Chưa có chỉ mục run_step_id.
\set ON_ERROR_STOP 1
\pset pager off
\echo '=== E1: xoá 20 bước cũ nhất (không có sự kiện), CHƯA có chỉ mục run_step_id: SET NULL quét bảng sự kiện cho từng dòng'
BEGIN;
SELECT pg_current_wal_insert_lsn() AS l0 \gset
EXPLAIN (ANALYZE, COSTS OFF, BUFFERS) DELETE FROM public.auto_run_steps WHERE id IN (SELECT id FROM public.auto_run_steps ORDER BY id LIMIT 20);
SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes, pg_size_pretty(pg_relation_size('public.auto_campaign_run_events')) AS heap_su_kien;
ROLLBACK;
\echo '=== E2: xoá 1.000 dòng ai_log cũ nhất (trừ dòng có nhãn intake), bảng intake action CHƯA có chỉ mục ai_log_id'
BEGIN;
SELECT pg_current_wal_insert_lsn() AS l0 \gset
EXPLAIN (ANALYZE, COSTS OFF, BUFFERS) DELETE FROM public.ai_log x WHERE x.id IN (SELECT id FROM public.ai_log ORDER BY id LIMIT 1000)
  AND NOT EXISTS (SELECT 1 FROM retired_customer_intake_live_20260901.aka_customer_intake_review_label r WHERE r.ai_log_id = x.id);
SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes;
ROLLBACK;
\echo '=== E3: như E2 nhưng có chỉ mục nhỏ trên aka_customer_intake_action.ai_log_id'
BEGIN;
CREATE INDEX ON retired_customer_intake_live_20260901.aka_customer_intake_action (ai_log_id);
SELECT pg_current_wal_insert_lsn() AS l0 \gset
EXPLAIN (ANALYZE, COSTS OFF, BUFFERS) DELETE FROM public.ai_log x WHERE x.id IN (SELECT id FROM public.ai_log ORDER BY id LIMIT 1000)
  AND NOT EXISTS (SELECT 1 FROM retired_customer_intake_live_20260901.aka_customer_intake_review_label r WHERE r.ai_log_id = x.id);
SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(), :'l0') AS wal_bytes;
ROLLBACK;
