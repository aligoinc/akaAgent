-- V715 (03/12/2026): bỏ 6 chỉ mục thừa ở bảng gateway chat cũ / CRM, theo yêu cầu của anh ngày 03/12/2026 ("bỏ các chỉ mục thừa
-- gateway crm luôn đi"). Không đổi dữ liệu, ràng buộc, hàm, quyền hay bảng; không làm PostgREST nạp lại schema (pgrst_drop_watch
-- không xét index).
--   public.idx_messages_shop_staff_date              messages, INVALID, 0 byte: lệnh dựng chưa từng xong, không đọc / ghi
--   public.idx_messages_shop_sender_date             messages, INVALID, 0 byte
--   public.idx_messages_shop_zalo_conversation_date  messages, INVALID, 0 byte
--   public.idx_messages_unique                       messages, UNIQUE (shop_id, uid_from, date_action, type) WHERE cả 4 cột NOT
--                                                    NULL, 9,7 GB, 0 lượt đọc từ 28/09. idx_messages_unique_full (UNIQUE trên
--                                                    đúng 4 cột, không điều kiện, NULL coi là khác nhau) chặn trùng trên đúng các
--                                                    dòng đó, nên không nới ràng buộc nào. akachat_ingest_messages_v2 bắt
--                                                    unique_violation theo tên và nhận cả hai tên.
--   public.idx_contacts_last_updated_time            contacts (last_updated_time DESC), 741 MB, 0 lượt đọc
--   public.idx_message_gom_question_embedding        message_gom HNSW (question_embedding), 921 MB, 0 lượt đọc; hàm dùng nó
--                                                    (search_gom_history / _v2) không ai gọi
-- Chưa bỏ (chờ chủ xác nhận): idx_messages_shop_id, idx_messages_customer_id, idx_messages_agent_qa_cache_id, idx_messages_source.
-- Số đo, EXPLAIN khi ẩn chỉ mục, file gateway / CRM còn tạo các chỉ mục này: docs/CHAT_GATEWAY_CRM_REDUNDANT_INDEXES_20261203.md.
--
-- KHÔNG chạy cả file một lần: DROP INDEX CONCURRENTLY không chạy trong giao dịch, khối DO hay một lần gửi nhiều câu. Chạy từng
-- phase, mỗi phase một request, bằng scripts/apply-v715-drop-redundant-gateway-crm-indexes.cjs:
--   --measure                       đo lại pg_stat_user_indexes và giao dịch đang giữ khoá trên ba bảng (chỉ đọc)
--   --apply --expect-scans=<6 số>   đo lại, dừng nếu số lượt đọc khác số vừa xem; preflight; trước mỗi lệnh bỏ chạy gate của
--                                   bảng đó; postflight; ghi sổ (câu ghi tự kiểm lại sáu chỉ mục đã bỏ)
-- Gate: DROP INDEX CONCURRENTLY chờ mọi giao dịch đang giữ khoá trên bảng kết thúc, và trong lúc chờ nó giữ khoá SHARE UPDATE
-- EXCLUSIVE. Một lệnh LOCK TABLE … IN SHARE ROW EXCLUSIVE MODE đến lúc đó (fn_kcd_apply_v2 / _v3 của CRM khoá contacts, messages)
-- sẽ xếp sau nó, và mọi lệnh ghi bảng xếp sau lệnh LOCK. Vì vậy gate dừng khi có giao dịch khác giữ khoá trên bảng quá 5 giây, hoặc
-- đang có vacuum / lệnh dựng chỉ mục trên bảng; script thử lại gate rồi mới bỏ.
-- Lệnh bỏ bị ngắt giữa chừng có thể để lại chỉ mục ở dạng INVALID: chạy lại --apply (các lệnh bỏ có IF EXISTS).
-- Gỡ: migrations/rollback_v715_drop_redundant_gateway_crm_indexes.sql.

-- @phase measure_indexes
-- Đo lại ngay trước khi apply. Mốc 03/12/2026 21:00 VN (bộ đếm tính từ lần khởi động 28/09 22:33 VN): sáu chỉ mục sẽ bỏ đều 0 lượt
-- đọc. idx_scan_delta > 0 = có câu mới đọc chỉ mục đó: tìm nguồn trước khi apply. Dòng cuối là chỉ mục duy nhất còn giữ.
SELECT b.index_name,
       b.table_name,
       to_regclass('public.' || b.index_name) IS NOT NULL AS present,
       x.indisvalid AS valid,
       pg_relation_size(to_regclass('public.' || b.index_name)) AS bytes,
       b.idx_scan_20261203 AS idx_scan_baseline,
       s.idx_scan AS idx_scan_now,
       s.idx_scan - b.idx_scan_20261203 AS idx_scan_delta,
       to_char(s.last_idx_scan AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS last_idx_scan_vn,
       to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS measured_at_vn
  FROM (VALUES (1, 'idx_messages_shop_staff_date', 'messages', 0::bigint),
               (2, 'idx_messages_shop_sender_date', 'messages', 0::bigint),
               (3, 'idx_messages_shop_zalo_conversation_date', 'messages', 0::bigint),
               (4, 'idx_messages_unique', 'messages', 0::bigint),
               (5, 'idx_contacts_last_updated_time', 'contacts', 0::bigint),
               (6, 'idx_message_gom_question_embedding', 'message_gom', 0::bigint),
               (7, 'idx_messages_unique_full', 'messages', 26952::bigint)) AS b(ord, index_name, table_name, idx_scan_20261203)
  LEFT JOIN pg_stat_user_indexes s ON s.schemaname = 'public' AND s.indexrelname = b.index_name
  LEFT JOIN pg_index x ON x.indexrelid = s.indexrelid
 ORDER BY b.ord;

-- @phase measure_activity
-- Giao dịch khác đang giữ khoá trên ba bảng quá 2 giây, vacuum và lệnh dựng chỉ mục đang chạy trên ba bảng. Chỉ đọc.
SELECT 'lock' AS kind,
       l.relation::regclass::text AS rel,
       l.mode,
       a.pid,
       round(extract(epoch FROM clock_timestamp() - a.xact_start)) AS xact_s,
       coalesce(nullif(a.application_name, ''), a.backend_type) AS who,
       left(regexp_replace(a.query, '\s+', ' ', 'g'), 120) AS query
  FROM pg_locks l
  JOIN pg_stat_activity a ON a.pid = l.pid
 WHERE l.locktype = 'relation'
   AND l.relation IN (to_regclass('public.messages')::oid, to_regclass('public.contacts')::oid, to_regclass('public.message_gom')::oid)
   AND a.pid <> pg_backend_pid()
   AND a.xact_start < clock_timestamp() - interval '2 seconds'
UNION ALL
SELECT 'vacuum', p.relid::regclass::text, p.phase, p.pid, NULL, NULL, NULL
  FROM pg_stat_progress_vacuum p
 WHERE p.relid IN (to_regclass('public.messages')::oid, to_regclass('public.contacts')::oid, to_regclass('public.message_gom')::oid)
UNION ALL
SELECT 'create_index', p.relid::regclass::text, p.phase, p.pid, NULL, NULL, NULL
  FROM pg_stat_progress_create_index p
 WHERE p.relid IN (to_regclass('public.messages')::oid, to_regclass('public.contacts')::oid, to_regclass('public.message_gom')::oid);

-- @phase preflight
DO $v715_pre$
DECLARE
  r record;
  v_oid oid;
  v_def text;
  v_bad text;
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v715\_%') THEN
      RAISE EXCEPTION 'V715 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.messages') IS NULL OR to_regclass('public.contacts') IS NULL OR to_regclass('public.message_gom') IS NULL THEN
    RAISE EXCEPTION 'V715: thiếu bảng messages / contacts / message_gom';
  END IF;
  -- Chỉ mục duy nhất còn giữ phải còn nguyên: nó chặn trùng trên đúng các dòng idx_messages_unique đang chặn.
  SELECT pg_get_indexdef(x.indexrelid) INTO v_def
    FROM pg_index x
   WHERE x.indexrelid = to_regclass('public.idx_messages_unique_full')
     AND x.indisvalid AND x.indisready AND x.indislive AND x.indisunique AND x.indimmediate AND x.indpred IS NULL;
  IF v_def IS DISTINCT FROM 'CREATE UNIQUE INDEX idx_messages_unique_full ON public.messages USING btree (shop_id, uid_from, date_action, type)' THEN
    RAISE EXCEPTION 'V715: idx_messages_unique_full không hợp lệ hoặc khác định nghĩa đã đọc (%), không bỏ chỉ mục nào', coalesce(v_def, 'không có');
  END IF;
  -- Hàm nhắc tên idx_messages_unique (akachat_ingest_messages_v2 bắt unique_violation theo tên) phải nhắc nó trong danh sách có cả
  -- idx_messages_unique_full; sau khi bỏ, dòng trùng báo tên idx_messages_unique_full.
  SELECT string_agg(f.fn, ', ') INTO v_bad
    FROM (SELECT p.oid::regprocedure::text AS fn,
                 regexp_count(p.prosrc, 'idx_messages_unique(?!_full)') AS n_name,
                 (length(p.prosrc) - length(replace(p.prosrc, '(''idx_messages_unique'', ''idx_messages_unique_full'')', '')))
                   / length('(''idx_messages_unique'', ''idx_messages_unique_full'')') AS n_list
            FROM pg_proc p
           WHERE p.prosrc ~ 'idx_messages_unique(?!_full)') f
   WHERE f.n_name <> f.n_list;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'V715: hàm % nhắc idx_messages_unique mà không kèm idx_messages_unique_full, đọc lại hàm trước khi bỏ', v_bad;
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_bad
    FROM pg_proc p
   WHERE p.prosrc ~ '(idx_messages_shop_staff_date|idx_messages_shop_sender_date|idx_messages_shop_zalo_conversation_date|idx_contacts_last_updated_time|idx_message_gom_question_embedding)';
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'V715: hàm % nhắc tên chỉ mục sẽ bỏ, đọc lại hàm trước khi bỏ', v_bad;
  END IF;
  FOR r IN
    SELECT * FROM (VALUES
      ('idx_messages_shop_staff_date', 'public.messages', false,
       'CREATE INDEX idx_messages_shop_staff_date ON public.messages USING btree (shop_id, staff_id, date_action) WHERE (sender_type = ''ADMIN''::text)'),
      ('idx_messages_shop_sender_date', 'public.messages', false,
       'CREATE INDEX idx_messages_shop_sender_date ON public.messages USING btree (shop_id, sender_type, date_action)'),
      ('idx_messages_shop_zalo_conversation_date', 'public.messages', false,
       'CREATE INDEX idx_messages_shop_zalo_conversation_date ON public.messages USING btree (shop_id, zalo_conversation_uid, date_action DESC)'),
      ('idx_messages_unique', 'public.messages', true,
       'CREATE UNIQUE INDEX idx_messages_unique ON public.messages USING btree (shop_id, uid_from, date_action, type) WHERE ((shop_id IS NOT NULL) AND (uid_from IS NOT NULL) AND (date_action IS NOT NULL) AND (type IS NOT NULL))'),
      ('idx_contacts_last_updated_time', 'public.contacts', false,
       'CREATE INDEX idx_contacts_last_updated_time ON public.contacts USING btree (last_updated_time DESC)'),
      ('idx_message_gom_question_embedding', 'public.message_gom', false,
       'CREATE INDEX idx_message_gom_question_embedding ON public.message_gom USING hnsw (question_embedding vector_cosine_ops) WHERE (question_embedding IS NOT NULL)')
    ) AS t(index_name, table_name, is_unique, def)
  LOOP
    v_oid := to_regclass('public.' || r.index_name);
    CONTINUE WHEN v_oid IS NULL; -- đã bỏ ở lần chạy trước
    v_def := pg_get_indexdef(v_oid);
    IF v_def IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION 'V715: % khác định nghĩa đã đọc: %', r.index_name, v_def;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_index x
                WHERE x.indexrelid = v_oid
                  AND (x.indisunique IS DISTINCT FROM r.is_unique OR x.indisprimary OR x.indisexclusion OR x.indisreplident
                       OR x.indisclustered OR x.indrelid IS DISTINCT FROM to_regclass(r.table_name)::oid)) THEN
      RAISE EXCEPTION 'V715: % là khoá / exclusion / replica identity / cluster, đổi kiểu duy nhất, hoặc không thuộc %', r.index_name, r.table_name;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = v_oid) THEN
      RAISE EXCEPTION 'V715: có ràng buộc dựa vào %', r.index_name;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = v_oid) THEN
      RAISE EXCEPTION 'V715: có đối tượng phụ thuộc %', r.index_name;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p
              WHERE p.relid IN (to_regclass('public.messages')::oid, to_regclass('public.contacts')::oid, to_regclass('public.message_gom')::oid)) THEN
    RAISE EXCEPTION 'V715: đang có lệnh dựng chỉ mục trên messages / contacts / message_gom, chờ xong rồi chạy lại';
  END IF;
END $v715_pre$;

-- @phase gate_messages
DO $v715_gate_messages$
DECLARE
  v_who text;
BEGIN
  SELECT string_agg(format('pid %s %s %ss: %s', a.pid, coalesce(nullif(a.application_name, ''), a.backend_type),
                           round(extract(epoch FROM clock_timestamp() - a.xact_start)), left(regexp_replace(a.query, '\s+', ' ', 'g'), 80)), '; ')
    INTO v_who
    FROM pg_locks l
    JOIN pg_stat_activity a ON a.pid = l.pid
   WHERE l.locktype = 'relation' AND l.relation = to_regclass('public.messages')::oid
     AND a.pid <> pg_backend_pid() AND a.xact_start < clock_timestamp() - interval '5 seconds';
  IF v_who IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_locks l WHERE l.locktype = 'relation' AND l.relation = to_regclass('public.messages')::oid AND l.pid IS NULL)
     OR EXISTS (SELECT 1 FROM pg_stat_progress_vacuum p WHERE p.relid = to_regclass('public.messages')::oid)
     OR EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = to_regclass('public.messages')::oid) THEN
    RAISE EXCEPTION 'V715 gate messages: chưa bỏ, còn giao dịch giữ khoá lâu / vacuum / giao dịch prepared / lệnh dựng chỉ mục trên messages (%)',
      coalesce(v_who, 'không phải giao dịch thường');
  END IF;
END $v715_gate_messages$;

-- @phase drop_messages_shop_staff_date
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_shop_staff_date;

-- @phase drop_messages_shop_sender_date
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_shop_sender_date;

-- @phase drop_messages_shop_zalo_conversation_date
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_shop_zalo_conversation_date;

-- @phase drop_messages_unique
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_unique;

-- @phase gate_contacts
DO $v715_gate_contacts$
DECLARE
  v_who text;
BEGIN
  SELECT string_agg(format('pid %s %s %ss: %s', a.pid, coalesce(nullif(a.application_name, ''), a.backend_type),
                           round(extract(epoch FROM clock_timestamp() - a.xact_start)), left(regexp_replace(a.query, '\s+', ' ', 'g'), 80)), '; ')
    INTO v_who
    FROM pg_locks l
    JOIN pg_stat_activity a ON a.pid = l.pid
   WHERE l.locktype = 'relation' AND l.relation = to_regclass('public.contacts')::oid
     AND a.pid <> pg_backend_pid() AND a.xact_start < clock_timestamp() - interval '5 seconds';
  IF v_who IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_locks l WHERE l.locktype = 'relation' AND l.relation = to_regclass('public.contacts')::oid AND l.pid IS NULL)
     OR EXISTS (SELECT 1 FROM pg_stat_progress_vacuum p WHERE p.relid = to_regclass('public.contacts')::oid)
     OR EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = to_regclass('public.contacts')::oid) THEN
    RAISE EXCEPTION 'V715 gate contacts: chưa bỏ, còn giao dịch giữ khoá lâu / vacuum / giao dịch prepared / lệnh dựng chỉ mục trên contacts (%)',
      coalesce(v_who, 'không phải giao dịch thường');
  END IF;
END $v715_gate_contacts$;

-- @phase drop_contacts_last_updated_time
DROP INDEX CONCURRENTLY IF EXISTS public.idx_contacts_last_updated_time;

-- @phase gate_message_gom
DO $v715_gate_message_gom$
DECLARE
  v_who text;
BEGIN
  SELECT string_agg(format('pid %s %s %ss: %s', a.pid, coalesce(nullif(a.application_name, ''), a.backend_type),
                           round(extract(epoch FROM clock_timestamp() - a.xact_start)), left(regexp_replace(a.query, '\s+', ' ', 'g'), 80)), '; ')
    INTO v_who
    FROM pg_locks l
    JOIN pg_stat_activity a ON a.pid = l.pid
   WHERE l.locktype = 'relation' AND l.relation = to_regclass('public.message_gom')::oid
     AND a.pid <> pg_backend_pid() AND a.xact_start < clock_timestamp() - interval '5 seconds';
  IF v_who IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_locks l WHERE l.locktype = 'relation' AND l.relation = to_regclass('public.message_gom')::oid AND l.pid IS NULL)
     OR EXISTS (SELECT 1 FROM pg_stat_progress_vacuum p WHERE p.relid = to_regclass('public.message_gom')::oid)
     OR EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = to_regclass('public.message_gom')::oid) THEN
    RAISE EXCEPTION 'V715 gate message_gom: chưa bỏ, còn giao dịch giữ khoá lâu / vacuum / giao dịch prepared / lệnh dựng chỉ mục trên message_gom (%)',
      coalesce(v_who, 'không phải giao dịch thường');
  END IF;
END $v715_gate_message_gom$;

-- @phase drop_message_gom_question_embedding
DROP INDEX CONCURRENTLY IF EXISTS public.idx_message_gom_question_embedding;

-- @phase postflight
DO $v715_post$
DECLARE
  v_def text;
BEGIN
  IF to_regclass('public.idx_messages_shop_staff_date') IS NOT NULL OR to_regclass('public.idx_messages_shop_sender_date') IS NOT NULL
     OR to_regclass('public.idx_messages_shop_zalo_conversation_date') IS NOT NULL OR to_regclass('public.idx_messages_unique') IS NOT NULL
     OR to_regclass('public.idx_contacts_last_updated_time') IS NOT NULL OR to_regclass('public.idx_message_gom_question_embedding') IS NOT NULL THEN
    RAISE EXCEPTION 'V715 chưa xong: còn chỉ mục chưa bỏ (có thể INVALID sau lệnh bị ngắt), chạy lại --apply';
  END IF;
  SELECT pg_get_indexdef(x.indexrelid) INTO v_def
    FROM pg_index x
   WHERE x.indexrelid = to_regclass('public.idx_messages_unique_full')
     AND x.indisvalid AND x.indisready AND x.indislive AND x.indisunique AND x.indimmediate AND x.indpred IS NULL;
  IF v_def IS DISTINCT FROM 'CREATE UNIQUE INDEX idx_messages_unique_full ON public.messages USING btree (shop_id, uid_from, date_action, type)' THEN
    RAISE EXCEPTION 'V715 sau khi bỏ: idx_messages_unique_full không hợp lệ (%)', coalesce(v_def, 'không có');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_index x
              WHERE x.indrelid IN (to_regclass('public.messages')::oid, to_regclass('public.contacts')::oid, to_regclass('public.message_gom')::oid)
                AND NOT (x.indisvalid AND x.indisready)) THEN
    RAISE EXCEPTION 'V715 sau khi bỏ: còn chỉ mục INVALID trên messages / contacts / message_gom';
  END IF;
END $v715_post$;
