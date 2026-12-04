-- V717 p1 (04/12/2026): chỉ mục auto_campaign_details (account_id, action_code, created_at) cho câu đếm hạn mức theo khung giờ của
-- claim engine v2 (aka_agent_engine_claim_target_v1, vòng thao tác). Phương án và số đo: docs/ENGINE_CLAIM_COST_V717.md.
--
-- Vì sao: câu đếm "đã dùng bao nhiêu lượt trong N phút" của claim lọc account_id = $1 AND action_code = $2 AND created_at >= $3 và cố ý
-- KHÔNG lọc is_delete (như countLimitDetailsInWindow của bộ chạy cũ), nên không dùng được idx_auto_campaign_details_action_rate (có
-- WHERE is_delete = false). Planner đi idx_campaign_details_rate_limit (account_id, action_name, created_at): cột thứ hai là action_name
-- nên mốc created_at không giới hạn được đoạn quét, mỗi lần đọc hết lá chỉ mục của cả lịch sử tài khoản. Đo chỉ đọc trên production
-- 04/12 10:56–11:00 VN: 47% thời gian phần đọc của claim, 5.518 lần quét / 249 giây, 58.582 khối đọc từ đĩa; cùng câu trên đoạn chỉ mục
-- đúng (account_id, action_code, created_at): 0,1–1,7 ms, 5–31 khối (trước: tới 279 ms, 432 khối đọc đĩa).
-- Chỉ mục này có đủ dòng (không điều kiện) nên claim, bộ chạy cũ Desktop (countLimitDetailsInWindow) và mọi câu cùng dạng tự dùng;
-- KHÔNG đổi thân hàm nào, không đổi kết quả câu nào (chỉ đổi đường đọc), không làm PostgREST nạp lại schema (CREATE INDEX không thuộc
-- trigger pgrst_ddl_watch). Cỡ ước ~1,8 GB (hypopg trên production), thêm một mục chỉ mục cho mỗi dòng lịch sử mới.
--
-- CHẠY BẰNG psql hoặc job pg_cron (migrations/snapshots/engine-claim-cost-v717/p1-cron-1-start.sql rồi cron-2-restore.sql, như V714 p1),
-- ngoài giờ cao điểm (khuya), một phiên riêng:
--   psql "<chuỗi kết nối akachat>" -v ON_ERROR_STOP=1 -f migrations/migration_v717_engine_claim_cost_p1_details_window_index.sql
-- psql gửi từng câu, mỗi câu một giao dịch. KHÔNG chạy qua `supabase db query --linked` / SQL Editor: phiên Management API bị
-- statement_timeout 2 phút, mà lệnh dựng đọc heap auto_campaign_details (~29 GB) hai lần (ước 10–25 phút). Bị ngắt giữa chừng thì chỉ mục
-- còn ở dạng INVALID: postflight báo lỗi; bỏ bằng migrations/rollback_v717_engine_claim_cost_p1_details_window_index.sql rồi chạy lại.
-- Khoá SHARE UPDATE EXCLUSIVE: không chặn đọc / ghi, chỉ chặn VACUUM / DDL trên bảng trong lúc dựng; phải chờ các giao dịch đang mở xong.
-- Ghi sổ sau khi xong (điều kiện chỉ mục hợp lệ): câu INSERT ở docs/ENGINE_CLAIM_COST_V717.md mục "Apply".

SET statement_timeout = 0;
SET lock_timeout = '10min';

DO $v717_p1_pre$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p1_details_window_index') THEN
      RAISE EXCEPTION 'V717 p1 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.idx_campaign_details_account_action_created_v717') IS NOT NULL THEN
    RAISE EXCEPTION 'V717 p1: đã có public.idx_campaign_details_account_action_created_v717 (lần trước bị ngắt thì đang INVALID): chạy rollback p1 rồi chạy lại';
  END IF;
  -- Cột đúng kiểu như lúc viết (đọc production 04/12/2026).
  IF (SELECT string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attname)
        FROM pg_attribute a
       WHERE a.attrelid = 'public.auto_campaign_details'::regclass AND NOT a.attisdropped
         AND a.attname IN ('account_id', 'action_code', 'created_at'))
     IS DISTINCT FROM 'account_id bigint, action_code text, created_at timestamp with time zone' THEN
    RAISE EXCEPTION 'V717 p1: cột account_id / action_code / created_at của auto_campaign_details không còn như lúc viết';
  END IF;
  -- Đã có chỉ mục KHÔNG điều kiện bắt đầu bằng (account_id, action_code, created_at) thì không cần tạo thêm.
  IF EXISTS (SELECT 1 FROM pg_index x
              WHERE x.indrelid = 'public.auto_campaign_details'::regclass AND x.indpred IS NULL AND x.indexprs IS NULL
                AND x.indnkeyatts >= 3
                AND x.indkey[0] = (SELECT attnum FROM pg_attribute WHERE attrelid = x.indrelid AND attname = 'account_id')
                AND x.indkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = x.indrelid AND attname = 'action_code')
                AND x.indkey[2] = (SELECT attnum FROM pg_attribute WHERE attrelid = x.indrelid AND attname = 'created_at')) THEN
    RAISE EXCEPTION 'V717 p1: đã có chỉ mục khác (account_id, action_code, created_at) không điều kiện, không cần tạo thêm';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = 'public.auto_campaign_details'::regclass) THEN
    RAISE EXCEPTION 'V717 p1: đang có lệnh dựng chỉ mục khác trên auto_campaign_details, chờ xong rồi chạy lại';
  END IF;
END $v717_p1_pre$;

CREATE INDEX CONCURRENTLY idx_campaign_details_account_action_created_v717 ON public.auto_campaign_details (account_id, action_code, created_at);

DO $v717_p1_post$
DECLARE v_def text;
BEGIN
  SELECT pg_get_indexdef(x.indexrelid) INTO v_def
    FROM pg_index x
   WHERE x.indexrelid = to_regclass('public.idx_campaign_details_account_action_created_v717') AND x.indisvalid AND x.indisready AND x.indislive;
  IF v_def IS DISTINCT FROM 'CREATE INDEX idx_campaign_details_account_action_created_v717 ON public.auto_campaign_details USING btree (account_id, action_code, created_at)' THEN
    RAISE EXCEPTION 'V717 p1 postflight: chỉ mục chưa hợp lệ (%): chạy rollback p1 rồi chạy lại', coalesce(v_def, 'không có / INVALID');
  END IF;
END $v717_p1_post$;

RESET lock_timeout;
RESET statement_timeout;
