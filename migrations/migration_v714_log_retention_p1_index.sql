-- V714 p1 (03/12/2026): chỉ mục auto_campaign_run_events (run_step_id) cho việc dọn auto_run_steps.
-- Phương án và số đo: docs/LOG_RETENTION_PLAN_20261203.md (anh chốt tạo chỉ mục CONCURRENTLY, mục 3, 5.1).
--
-- Vì sao: khoá ngoại auto_campaign_run_events_run_step_id_fkey (ON DELETE SET NULL) chưa có chỉ mục, nên mỗi dòng auto_run_steps
-- bị xoá kéo theo một lần quét bảng sự kiện (heap 18 GB; đo cục bộ ở cỡ 1/20: 291 ms / dòng). Điều kiện giữ của V714 p2
-- ("bước còn sự kiện trỏ tới thì không xoá") cũng dùng chỉ mục này. Cỡ ước ~0,2 GB (khử trùng lặp, ~20 sự kiện / bước).
--
-- CHẠY BẰNG psql, ngoài giờ cao điểm (02:00–05:00 VN), một phiên riêng:
--   psql "<chuỗi kết nối akachat>" -v ON_ERROR_STOP=1 -f migrations/migration_v714_log_retention_p1_index.sql
-- psql gửi từng câu, mỗi câu một giao dịch. KHÔNG chạy qua `supabase db query --linked` / SQL Editor: phiên Management API bị
-- statement_timeout 2 phút (lấy từ file cấu hình server, không đặt lại được trong cùng request vì CREATE INDEX CONCURRENTLY không chạy
-- trong khối giao dịch), mà lệnh dựng phải đọc heap 18 GB hai lần (ước 3–15 phút). Bị ngắt giữa chừng thì chỉ mục còn ở dạng INVALID:
-- postflight báo lỗi; bỏ bằng migrations/rollback_v714_log_retention_p1_index.sql rồi chạy lại file này.
-- Không đổi dữ liệu, hàm, quyền; không làm PostgREST nạp lại schema. Khoá SHARE UPDATE EXCLUSIVE: không chặn đọc / ghi, chỉ chặn
-- VACUUM / DDL trên bảng sự kiện trong lúc dựng; phải chờ các giao dịch đang mở bảng kết thúc.
-- Ghi sổ sau khi xong: câu INSERT ở docs/LOG_RETENTION_PLAN_20261203.md mục 10 (điều kiện: chỉ mục hợp lệ).
-- Cách apply không cần mật khẩu DB (đã dùng trên production 03/12/2026): chạy đúng câu CREATE INDEX CONCURRENTLY bên dưới bằng một job
-- pg_cron một lần; statement_timeout của role postgres tạm đặt 0 vài giây quanh lúc job mở phiên rồi trả về như cũ, nên phiên của job
-- không bị cắt sau 2 phút. Các file và kiểm: migrations/snapshots/log-retention-v714/p1-cron-*.sql, apply-receipt-p1.json.

SET statement_timeout = 0;
SET lock_timeout = '10min';

DO $v714_p1_pre$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v714_log_retention_p1_index') THEN
      RAISE EXCEPTION 'V714 p1 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.idx_campaign_run_events_run_step') IS NOT NULL THEN
    RAISE EXCEPTION 'V714 p1: đã có public.idx_campaign_run_events_run_step (lần trước bị ngắt thì đang INVALID): chạy rollback p1 rồi chạy lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c
                  WHERE c.conname = 'auto_campaign_run_events_run_step_id_fkey'
                    AND c.conrelid = 'public.auto_campaign_run_events'::regclass
                    AND c.confrelid = 'public.auto_run_steps'::regclass AND c.confdeltype = 'n') THEN
    RAISE EXCEPTION 'V714 p1: khoá ngoại auto_campaign_run_events_run_step_id_fkey không còn như lúc viết (SET NULL tới auto_run_steps)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_index x JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = x.indkey[0]
              WHERE x.indrelid = 'public.auto_campaign_run_events'::regclass AND a.attname = 'run_step_id') THEN
    RAISE EXCEPTION 'V714 p1: đã có chỉ mục khác bắt đầu bằng run_step_id, không cần tạo thêm';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = 'public.auto_campaign_run_events'::regclass) THEN
    RAISE EXCEPTION 'V714 p1: đang có lệnh dựng chỉ mục khác trên auto_campaign_run_events, chờ xong rồi chạy lại';
  END IF;
END $v714_p1_pre$;

CREATE INDEX CONCURRENTLY idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id);

DO $v714_p1_post$
DECLARE v_def text;
BEGIN
  SELECT pg_get_indexdef(x.indexrelid) INTO v_def
    FROM pg_index x
   WHERE x.indexrelid = to_regclass('public.idx_campaign_run_events_run_step') AND x.indisvalid AND x.indisready AND x.indislive;
  IF v_def IS DISTINCT FROM 'CREATE INDEX idx_campaign_run_events_run_step ON public.auto_campaign_run_events USING btree (run_step_id)' THEN
    RAISE EXCEPTION 'V714 p1 postflight: chỉ mục chưa hợp lệ (%): chạy rollback p1 rồi chạy lại', coalesce(v_def, 'không có / INVALID');
  END IF;
END $v714_p1_post$;

RESET lock_timeout;
RESET statement_timeout;
