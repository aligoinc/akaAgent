-- V717 p1 qua một job pg_cron, không cần mật khẩu DB (cùng cách V714 p1 đã chạy trên production 03/12/2026). Bước 1, một giao dịch.
-- Vì sao: CREATE INDEX CONCURRENTLY trên auto_campaign_details (~29 GB heap, đọc hai lần) chạy quá 2 phút, mà phiên Management API (CLI /
-- SQL Editor) và phiên job pg_cron đều có statement_timeout 2 phút từ file cấu hình server; lệnh này cũng không chạy chung giao dịch với
-- lệnh khác. Cách làm:
--   - tạm đặt statement_timeout = 0 cho role postgres (chỉ áp cho phiên MỚI mở sau lúc commit);
--   - đặt job pg_cron 'aka-v717-p1-index' chạy đúng câu tạo chỉ mục của file migration p1. Job mở phiên mới nên không bị cắt sau 2 phút.
-- Ngay sau đó chạy cron-2-restore.sql (trả statement_timeout về như cũ và tắt job khi phiên của job đã bắt đầu dựng).
-- Dựng xong (vài phút tới ~25 phút): cron-3-finish-p1.sql (kiểm chỉ mục hợp lệ, xoá job, ghi sổ). Lỗi ở bất kỳ câu nào thì cả giao dịch
-- huỷ, không đổi gì. Chạy ngoài giờ cao điểm; không chạy cùng lúc với p2-cron-1-start.sql (mỗi lần một chỉ mục).
DO $v717_p1cron_pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p1_details_window_index') THEN
    RAISE EXCEPTION 'V717 p1 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regclass('public.idx_campaign_details_account_action_created_v717') IS NOT NULL THEN
    RAISE EXCEPTION 'Đã có public.idx_campaign_details_account_action_created_v717 (lần trước bị ngắt thì đang INVALID): gỡ rồi chạy lại';
  END IF;
  IF (SELECT string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attname)
        FROM pg_attribute a
       WHERE a.attrelid = 'public.auto_campaign_details'::regclass AND NOT a.attisdropped
         AND a.attname IN ('account_id', 'action_code', 'created_at'))
     IS DISTINCT FROM 'account_id bigint, action_code text, created_at timestamp with time zone' THEN
    RAISE EXCEPTION 'Cột account_id / action_code / created_at của auto_campaign_details không còn như lúc viết';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid IN ('public.auto_campaign_details'::regclass, 'public.auto_campaign_input_data'::regclass)) THEN
    RAISE EXCEPTION 'Đang có lệnh dựng chỉ mục khác trên auto_campaign_details / auto_campaign_input_data';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname IN ('aka-v717-p1-index', 'aka-v717-p2-index')) THEN
    RAISE EXCEPTION 'Đã có job aka-v717-p1-index / aka-v717-p2-index';
  END IF;
  -- Role postgres chưa có statement_timeout riêng (04/12: chỉ có search_path), nên bước 2 RESET là về đúng như cũ.
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c
              WHERE s.setrole = 'postgres'::regrole AND c LIKE 'statement\_timeout=%') THEN
    RAISE EXCEPTION 'Role postgres đã có statement_timeout riêng, không tự đặt / gỡ';
  END IF;
END $v717_p1cron_pre$;

ALTER ROLE postgres SET statement_timeout = 0;

SELECT cron.schedule('aka-v717-p1-index', '1 seconds',
         'CREATE INDEX CONCURRENTLY idx_campaign_details_account_action_created_v717 ON public.auto_campaign_details (account_id, action_code, created_at)') AS jobid,
       pg_current_wal_insert_lsn()::text AS wal_lsn_start,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
