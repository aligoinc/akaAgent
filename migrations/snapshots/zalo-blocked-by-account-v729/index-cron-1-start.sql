-- V729 chỉ mục qua một job pg_cron (cách của V714 p1, migrations/snapshots/log-retention-v714/p1-cron-1-start.sql).
-- Vì sao: CREATE INDEX CONCURRENTLY trên zalo_users (7,9 GB) có thể quá 2 phút; phiên Management API / MCP và phiên job pg_cron
-- đều có statement_timeout 2 phút từ cấu hình server. Tạm đặt statement_timeout = 0 cho role postgres (chỉ áp cho phiên MỚI),
-- đặt job chạy lệnh tạo chỉ mục; bước 2 (index-cron-2-restore.sql) chạy ngay sau đó để trả cấu hình về và tắt job.
DO $v729cron_pre$
BEGIN
  IF to_regclass('public.idx_zalo_users_account_blocked') IS NOT NULL THEN
    RAISE EXCEPTION 'Đã có public.idx_zalo_users_account_blocked (lần trước bị ngắt thì đang INVALID): gỡ rồi chạy lại';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = 'public.zalo_users'::regclass) THEN
    RAISE EXCEPTION 'Đang có lệnh dựng chỉ mục khác trên zalo_users';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-v729-index') THEN
    RAISE EXCEPTION 'Đã có job aka-v729-index';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c
              WHERE s.setrole = 'postgres'::regrole AND c LIKE 'statement\_timeout=%') THEN
    RAISE EXCEPTION 'Role postgres đã có statement_timeout riêng, không tự đặt / gỡ';
  END IF;
END $v729cron_pre$;

ALTER ROLE postgres SET statement_timeout = 0;

SELECT cron.schedule('aka-v729-index', '1 seconds',
         'CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_zalo_users_account_blocked ON public.zalo_users USING btree (account_id) INCLUDE (zalo_uid) WHERE (is_blocked = 1)') AS jobid,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
