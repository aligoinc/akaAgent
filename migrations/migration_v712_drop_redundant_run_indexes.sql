-- V712 (03/12/2026): bỏ 3 chỉ mục thừa. Không đổi dữ liệu, hàm, quyền hay bảng; không làm PostgREST nạp lại schema
-- (pgrst_drop_watch chỉ xét schema / table / view / function / trigger / type / rule, không xét index).
--   public.idx_run_steps_node                   auto_run_steps (run_id, node_id)       4,6 GB
--   public.idx_run_steps_block_name             auto_run_steps (run_id, block_name)    4,35 GB
--   public.idx_campaign_run_events_target_type  auto_campaign_run_events (target_type)  248 MB
-- Giữ public.idx_run_steps_run (run_id), 1,2 GB: mọi câu đọc auto_run_steps của app chỉ lọc theo run_id (Desktop
-- src/main/data/repositories/runV2Repository.ts, WebApp aka-agent-control.assistant.ts, SqlServerDashboard
-- campaign-support-claude-host.ts, hàm aka_agent_engine_trace_v1, câu kiểm khoá ngoại auto_run_steps_run_id_fkey) và EXPLAIN
-- ngày 03/12 của cả năm dạng câu đều chọn idx_run_steps_run. Lượt đọc của hai chỉ mục (run_id, …) đến từ câu điều tra tay có lọc
-- thêm node_id / block_name; sau V712 các câu đó vẫn đúng, đọc theo idx_run_steps_run rồi lọc (chậm hơn vài lần, xem tài liệu).
-- Không ai lọc auto_campaign_run_events theo target_type (1 lượt đọc từ 28/09, ngày 08/10).
-- Số đo, nguồn lượt đọc, cách chạy và cách gỡ: docs/DROP_REDUNDANT_RUN_INDEXES_V712.md.
--
-- KHÔNG chạy cả file một lần: DROP INDEX CONCURRENTLY không chạy trong giao dịch, khối DO hay một lần gửi nhiều câu. Chạy
-- từng phase, mỗi phase một request, bằng scripts/apply-v712-drop-redundant-run-indexes.cjs:
--   --measure                                  đo lại pg_stat_user_indexes + câu lọc node_id / block_name / target_type (chỉ đọc)
--   --apply --expect-scans=<node>,<block>,<tt>  đo lại, dừng nếu số lượt đọc khác số vừa xem; preflight; bỏ từng chỉ mục;
--                                              postflight; ghi sổ (câu ghi tự kiểm lại ba chỉ mục đã bỏ)
-- Chạy ngoài giờ cao điểm. Lệnh bỏ chỉ chờ các giao dịch đang mở bảng kết thúc, không khoá đọc / ghi; bị ngắt giữa chừng thì
-- chỉ mục có thể còn ở dạng INVALID (không dùng để đọc, vẫn tốn ghi): chạy lại --apply (các lệnh bỏ có IF EXISTS).
-- Gỡ: migrations/rollback_v712_drop_redundant_run_indexes.sql (CREATE INDEX CONCURRENTLY đúng định nghĩa cũ).

-- @phase measure_indexes
-- Đo lại ngay trước khi apply. Mốc 03/12/2026 17:23 VN (bộ đếm tính từ lần khởi động 28/09 22:33 VN). idx_scan_delta > 0 ở ba
-- chỉ mục sẽ bỏ = có câu mới đọc chúng sau mốc: tìm nguồn (phase measure_statements chỉ giữ câu vài phút gần nhất) trước khi apply.
SELECT b.index_name,
       to_regclass('public.' || b.index_name) IS NOT NULL AS present,
       x.indisvalid AS valid,
       pg_relation_size(to_regclass('public.' || b.index_name)) AS bytes,
       b.idx_scan_20261203 AS idx_scan_baseline,
       s.idx_scan AS idx_scan_now,
       s.idx_scan - b.idx_scan_20261203 AS idx_scan_delta,
       to_char(s.last_idx_scan AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS last_idx_scan_vn,
       to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS measured_at_vn
  FROM (VALUES (1, 'idx_run_steps_node', 315236::bigint),
               (2, 'idx_run_steps_block_name', 156373::bigint),
               (3, 'idx_campaign_run_events_target_type', 1::bigint),
               (4, 'idx_run_steps_run', 58885::bigint)) AS b(ord, index_name, idx_scan_20261203)
  LEFT JOIN pg_stat_user_indexes s ON s.schemaname = 'public' AND s.indexrelname = b.index_name
  LEFT JOIN pg_index x ON x.indexrelid = s.indexrelid
 ORDER BY b.ord;

-- @phase measure_statements
-- Câu cấp trên cùng (pg_stat_statements.track = top: câu bên trong hàm không hiện) chạm hai bảng và có nhắc node_id / block_name /
-- target_type, trừ câu ghi (INSERT của PostgREST, DDL). Câu điều tra tay qua Management API có đuôi "-- source: POST /v1/projects/...".
-- Câu chạy ít lần bị đẩy ra sau vài phút (dealloc 570 → 573 trong 25 phút lúc 17:00 VN 03/12): bảng này chỉ thấy câu vừa chạy.
SELECT s.calls,
       round(s.total_exec_time) AS total_ms,
       r.rolname,
       left(regexp_replace(s.query, '\s+', ' ', 'g'), 400) AS query
  FROM pg_stat_statements s
  LEFT JOIN pg_roles r ON r.oid = s.userid
 WHERE s.query ~* '(auto_run_steps|auto_campaign_run_events)'
   AND s.query ~* '(node_id|block_name|target_type)'
   AND s.query !~* 'INSERT INTO "public"\."(auto_run_steps|auto_campaign_run_events)"'
   AND s.query !~* '^\s*(CREATE|ALTER|DROP|INSERT|COMMENT|ANALYZE|VACUUM|DO)\M'
   AND s.query !~* '(pg_stat_statements|pg_stat_user_indexes)'
 ORDER BY s.calls DESC
 LIMIT 50;

-- @phase preflight
DO $v712_pre$
DECLARE
  r record;
  v_oid oid;
  v_def text;
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v712\_%') THEN
      RAISE EXCEPTION 'V712 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  -- Đường đọc thay thế phải còn nguyên trước khi bỏ bất cứ chỉ mục nào.
  SELECT pg_get_indexdef(x.indexrelid) INTO v_def
    FROM pg_index x
   WHERE x.indexrelid = to_regclass('public.idx_run_steps_run') AND x.indisvalid AND x.indisready AND x.indislive;
  IF v_def IS DISTINCT FROM 'CREATE INDEX idx_run_steps_run ON public.auto_run_steps USING btree (run_id)' THEN
    RAISE EXCEPTION 'V712: idx_run_steps_run không hợp lệ hoặc khác định nghĩa đã đọc (%), không bỏ chỉ mục nào', coalesce(v_def, 'không có');
  END IF;
  FOR r IN
    SELECT * FROM (VALUES
      ('idx_run_steps_node', 'public.auto_run_steps',
       'CREATE INDEX idx_run_steps_node ON public.auto_run_steps USING btree (run_id, node_id)'),
      ('idx_run_steps_block_name', 'public.auto_run_steps',
       'CREATE INDEX idx_run_steps_block_name ON public.auto_run_steps USING btree (run_id, block_name)'),
      ('idx_campaign_run_events_target_type', 'public.auto_campaign_run_events',
       'CREATE INDEX idx_campaign_run_events_target_type ON public.auto_campaign_run_events USING btree (target_type)')
    ) AS t(index_name, table_name, def)
  LOOP
    v_oid := to_regclass('public.' || r.index_name);
    CONTINUE WHEN v_oid IS NULL; -- đã bỏ ở lần chạy trước
    v_def := pg_get_indexdef(v_oid);
    IF v_def IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION 'V712: % khác định nghĩa đã đọc: %', r.index_name, v_def;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_index x
                WHERE x.indexrelid = v_oid
                  AND (x.indisunique OR x.indisprimary OR x.indisexclusion OR x.indisreplident OR x.indisclustered
                       OR x.indrelid IS DISTINCT FROM to_regclass(r.table_name)::oid)) THEN
      RAISE EXCEPTION 'V712: % là chỉ mục duy nhất / khoá / replica identity / cluster, hoặc không thuộc %', r.index_name, r.table_name;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = v_oid) THEN
      RAISE EXCEPTION 'V712: có ràng buộc dựa vào %', r.index_name;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = v_oid) THEN
      RAISE EXCEPTION 'V712: có đối tượng phụ thuộc %', r.index_name;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p
              WHERE p.relid IN (to_regclass('public.auto_run_steps')::oid, to_regclass('public.auto_campaign_run_events')::oid)) THEN
    RAISE EXCEPTION 'V712: đang có lệnh dựng chỉ mục trên auto_run_steps / auto_campaign_run_events, chờ xong rồi chạy lại';
  END IF;
END $v712_pre$;

-- @phase drop_run_steps_node
DROP INDEX CONCURRENTLY IF EXISTS public.idx_run_steps_node;

-- @phase drop_run_steps_block_name
DROP INDEX CONCURRENTLY IF EXISTS public.idx_run_steps_block_name;

-- @phase drop_run_events_target_type
DROP INDEX CONCURRENTLY IF EXISTS public.idx_campaign_run_events_target_type;

-- @phase postflight
DO $v712_post$
DECLARE
  v_def text;
BEGIN
  IF to_regclass('public.idx_run_steps_node') IS NOT NULL OR to_regclass('public.idx_run_steps_block_name') IS NOT NULL
     OR to_regclass('public.idx_campaign_run_events_target_type') IS NOT NULL THEN
    RAISE EXCEPTION 'V712 chưa xong: còn chỉ mục chưa bỏ (có thể INVALID sau lệnh bị ngắt), chạy lại --apply';
  END IF;
  SELECT pg_get_indexdef(x.indexrelid) INTO v_def
    FROM pg_index x
   WHERE x.indexrelid = to_regclass('public.idx_run_steps_run') AND x.indisvalid AND x.indisready AND x.indislive;
  IF v_def IS DISTINCT FROM 'CREATE INDEX idx_run_steps_run ON public.auto_run_steps USING btree (run_id)' THEN
    RAISE EXCEPTION 'V712 sau khi bỏ: idx_run_steps_run không hợp lệ (%)', coalesce(v_def, 'không có');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_index x
              WHERE x.indrelid IN (to_regclass('public.auto_run_steps')::oid, to_regclass('public.auto_campaign_run_events')::oid)
                AND NOT x.indisvalid) THEN
    RAISE EXCEPTION 'V712 sau khi bỏ: còn chỉ mục INVALID trên auto_run_steps / auto_campaign_run_events';
  END IF;
END $v712_post$;
