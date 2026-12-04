-- Gỡ V712: dựng lại 3 chỉ mục đúng định nghĩa cũ (pg_get_indexdef đọc ngày 03/12/2026), rồi xoá dòng sổ V712.
-- Chỉ cần khi câu điều tra tay lọc theo (run_id, node_id) / (run_id, block_name) / target_type chậm quá mức chấp nhận: code app
-- không dùng ba chỉ mục này.
--
-- Chạy từng phase, MỖI PHASE MỘT LẦN GỬI, ngoài giao dịch (CREATE INDEX CONCURRENTLY không chạy trong giao dịch / khối DO).
-- Không khoá ghi nhưng quét heap hai lượt: auto_run_steps heap 52 GB, ~82 triệu dòng (03/12) cho hai chỉ mục 4,6 GB + 4,35 GB;
-- auto_campaign_run_events heap 18 GB, ~25 triệu dòng cho 248 MB. Phiên `supabase db query --linked` (Management API) có
-- statement_timeout = 2min (đo 03/12): lệnh dựng dài hơn bị cắt và để lại chỉ mục INVALID vẫn tốn ghi. Vì vậy chạy các phase
-- create_* trong phiên gửi được `SET statement_timeout = 0;` trước (ví dụ psql tới DB akachat: là kết nối mới, phải được anh
-- đồng ý hoặc anh tự chạy), ngoài giờ cao điểm, từng chỉ mục một.
-- Lệnh dựng bị cắt giữa chừng: kiểm `pg_stat_progress_create_index` (không còn chạy), rồi
-- `DROP INDEX CONCURRENTLY IF EXISTS public.<tên>;` và chạy lại phase đó (IF NOT EXISTS sẽ bỏ qua bản INVALID còn sót).
-- Không thêm COMMENT ON INDEX: pgrst_ddl_watch nạp lại schema khi gặp COMMENT; CREATE INDEX thì không.

-- @phase preflight
DO $v712_undo_pre$
DECLARE
  r record;
  v_oid oid;
BEGIN
  IF to_regclass('public.auto_run_steps') IS NULL OR to_regclass('public.auto_campaign_run_events') IS NULL THEN
    RAISE EXCEPTION 'Gỡ V712: thiếu bảng auto_run_steps / auto_campaign_run_events';
  END IF;
  FOR r IN
    SELECT * FROM (VALUES
      ('idx_run_steps_node', 'CREATE INDEX idx_run_steps_node ON public.auto_run_steps USING btree (run_id, node_id)'),
      ('idx_run_steps_block_name', 'CREATE INDEX idx_run_steps_block_name ON public.auto_run_steps USING btree (run_id, block_name)'),
      ('idx_campaign_run_events_target_type',
       'CREATE INDEX idx_campaign_run_events_target_type ON public.auto_campaign_run_events USING btree (target_type)')
    ) AS t(index_name, def)
  LOOP
    v_oid := to_regclass('public.' || r.index_name);
    CONTINUE WHEN v_oid IS NULL; -- chưa có: phase create_* dựng
    IF pg_get_indexdef(v_oid) IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION 'Gỡ V712: đã có % nhưng khác định nghĩa cũ: %', r.index_name, pg_get_indexdef(v_oid);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = v_oid AND x.indisvalid AND x.indisready AND x.indislive) THEN
      RAISE EXCEPTION 'Gỡ V712: % đang INVALID (lần dựng trước bị ngắt): DROP INDEX CONCURRENTLY IF EXISTS public.% rồi chạy lại',
        r.index_name, r.index_name;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p
              WHERE p.relid IN (to_regclass('public.auto_run_steps')::oid, to_regclass('public.auto_campaign_run_events')::oid)) THEN
    RAISE EXCEPTION 'Gỡ V712: đang có lệnh dựng chỉ mục trên auto_run_steps / auto_campaign_run_events, chờ xong rồi chạy lại';
  END IF;
END $v712_undo_pre$;

-- @phase create_run_steps_node
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_run_steps_node ON public.auto_run_steps USING btree (run_id, node_id);

-- @phase create_run_steps_block_name
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_run_steps_block_name ON public.auto_run_steps USING btree (run_id, block_name);

-- @phase create_run_events_target_type
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_campaign_run_events_target_type ON public.auto_campaign_run_events USING btree (target_type);

-- @phase postflight
DO $v712_undo_post$
DECLARE
  r record;
  v_oid oid;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('idx_run_steps_node', 'CREATE INDEX idx_run_steps_node ON public.auto_run_steps USING btree (run_id, node_id)'),
      ('idx_run_steps_block_name', 'CREATE INDEX idx_run_steps_block_name ON public.auto_run_steps USING btree (run_id, block_name)'),
      ('idx_campaign_run_events_target_type',
       'CREATE INDEX idx_campaign_run_events_target_type ON public.auto_campaign_run_events USING btree (target_type)')
    ) AS t(index_name, def)
  LOOP
    v_oid := to_regclass('public.' || r.index_name);
    IF v_oid IS NULL OR pg_get_indexdef(v_oid) IS DISTINCT FROM r.def
       OR NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = v_oid AND x.indisvalid AND x.indisready AND x.indislive) THEN
      RAISE EXCEPTION 'Gỡ V712 chưa xong: % chưa có, khác định nghĩa cũ hoặc INVALID', r.index_name;
    END IF;
  END LOOP;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v712_drop_redundant_run_indexes';
  END IF;
END $v712_undo_post$;
