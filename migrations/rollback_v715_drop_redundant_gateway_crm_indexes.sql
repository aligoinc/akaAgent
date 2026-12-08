-- Gỡ V715: dựng lại 3 chỉ mục đúng định nghĩa cũ (pg_get_indexdef đọc ngày 03/12/2026), rồi xoá dòng sổ V715.
-- Ba chỉ mục INVALID (idx_messages_shop_staff_date, idx_messages_shop_sender_date, idx_messages_shop_zalo_conversation_date) không
-- dựng lại: trước V715 chúng chưa từng dùng được (lệnh dựng dừng ở bước đầu, 0 byte). Báo cáo nào cần thì dựng mới bằng
-- CREATE INDEX CONCURRENTLY.
--
-- Chạy từng phase, MỖI PHASE MỘT LẦN GỬI, ngoài giao dịch (CREATE INDEX CONCURRENTLY không chạy trong giao dịch / khối DO).
-- Không khoá ghi nhưng quét heap hai lượt: messages heap 34 GB, 53,5 triệu dòng (03/12) cho idx_messages_unique 9,7 GB; contacts
-- 462 MB; message_gom 520 MB (HNSW trên 123 nghìn dòng có embedding). Phiên `supabase db query --linked` (Management API) có
-- statement_timeout = 2min: lệnh dựng dài hơn bị cắt và để lại chỉ mục INVALID vẫn tốn ghi. Vì vậy chạy các phase create_* trong
-- phiên gửi được `SET statement_timeout = 0;` trước: psql tới DB akachat (kết nối mới, phải được anh đồng ý hoặc anh tự chạy), hoặc
-- cách job pg_cron một lần như V714 p1 (migrations/snapshots/log-retention-v714/). Ngoài giờ cao điểm, từng chỉ mục một.
-- Lệnh dựng bị cắt giữa chừng: kiểm `pg_stat_progress_create_index` (không còn chạy), rồi
-- `DROP INDEX CONCURRENTLY IF EXISTS public.<tên>;` và chạy lại phase đó (IF NOT EXISTS sẽ bỏ qua bản INVALID còn sót).
-- Không thêm COMMENT ON INDEX: pgrst_ddl_watch nạp lại schema khi gặp COMMENT; CREATE INDEX thì không.

-- @phase preflight
DO $v715_undo_pre$
DECLARE
  r record;
  v_oid oid;
BEGIN
  IF to_regclass('public.messages') IS NULL OR to_regclass('public.contacts') IS NULL OR to_regclass('public.message_gom') IS NULL THEN
    RAISE EXCEPTION 'Gỡ V715: thiếu bảng messages / contacts / message_gom';
  END IF;
  FOR r IN
    SELECT * FROM (VALUES
      ('idx_messages_unique',
       'CREATE UNIQUE INDEX idx_messages_unique ON public.messages USING btree (shop_id, uid_from, date_action, type) WHERE ((shop_id IS NOT NULL) AND (uid_from IS NOT NULL) AND (date_action IS NOT NULL) AND (type IS NOT NULL))'),
      ('idx_contacts_last_updated_time',
       'CREATE INDEX idx_contacts_last_updated_time ON public.contacts USING btree (last_updated_time DESC)'),
      ('idx_message_gom_question_embedding',
       'CREATE INDEX idx_message_gom_question_embedding ON public.message_gom USING hnsw (question_embedding vector_cosine_ops) WHERE (question_embedding IS NOT NULL)')
    ) AS t(index_name, def)
  LOOP
    v_oid := to_regclass('public.' || r.index_name);
    CONTINUE WHEN v_oid IS NULL; -- chưa có: phase create_* dựng
    IF pg_get_indexdef(v_oid) IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION 'Gỡ V715: đã có % nhưng khác định nghĩa cũ: %', r.index_name, pg_get_indexdef(v_oid);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = v_oid AND x.indisvalid AND x.indisready AND x.indislive) THEN
      RAISE EXCEPTION 'Gỡ V715: % đang INVALID (lần dựng trước bị ngắt): DROP INDEX CONCURRENTLY IF EXISTS public.% rồi chạy lại',
        r.index_name, r.index_name;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p
              WHERE p.relid IN (to_regclass('public.messages')::oid, to_regclass('public.contacts')::oid, to_regclass('public.message_gom')::oid)) THEN
    RAISE EXCEPTION 'Gỡ V715: đang có lệnh dựng chỉ mục trên messages / contacts / message_gom, chờ xong rồi chạy lại';
  END IF;
END $v715_undo_pre$;

-- @phase create_messages_unique
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_messages_unique ON public.messages USING btree (shop_id, uid_from, date_action, type)
  WHERE ((shop_id IS NOT NULL) AND (uid_from IS NOT NULL) AND (date_action IS NOT NULL) AND (type IS NOT NULL));

-- @phase create_contacts_last_updated_time
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_contacts_last_updated_time ON public.contacts USING btree (last_updated_time DESC);

-- @phase create_message_gom_question_embedding
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_message_gom_question_embedding ON public.message_gom
  USING hnsw (question_embedding public.vector_cosine_ops) WHERE (question_embedding IS NOT NULL);

-- @phase postflight
DO $v715_undo_post$
DECLARE
  r record;
  v_oid oid;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('idx_messages_unique',
       'CREATE UNIQUE INDEX idx_messages_unique ON public.messages USING btree (shop_id, uid_from, date_action, type) WHERE ((shop_id IS NOT NULL) AND (uid_from IS NOT NULL) AND (date_action IS NOT NULL) AND (type IS NOT NULL))'),
      ('idx_contacts_last_updated_time',
       'CREATE INDEX idx_contacts_last_updated_time ON public.contacts USING btree (last_updated_time DESC)'),
      ('idx_message_gom_question_embedding',
       'CREATE INDEX idx_message_gom_question_embedding ON public.message_gom USING hnsw (question_embedding vector_cosine_ops) WHERE (question_embedding IS NOT NULL)')
    ) AS t(index_name, def)
  LOOP
    v_oid := to_regclass('public.' || r.index_name);
    IF v_oid IS NULL OR pg_get_indexdef(v_oid) IS DISTINCT FROM r.def
       OR NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = v_oid AND x.indisvalid AND x.indisready AND x.indislive) THEN
      RAISE EXCEPTION 'Gỡ V715 chưa xong: % chưa có, khác định nghĩa cũ hoặc INVALID', r.index_name;
    END IF;
  END LOOP;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v715_drop_redundant_gateway_crm_indexes';
  END IF;
END $v715_undo_post$;
