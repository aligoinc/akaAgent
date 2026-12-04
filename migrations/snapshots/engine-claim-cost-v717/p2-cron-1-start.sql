-- V717 p2 qua một job pg_cron, không cần mật khẩu DB (như p1-cron-1-start.sql). Bước 1, một giao dịch.
-- CREATE INDEX CONCURRENTLY chỉ mục từng phần trên auto_campaign_input_data (~3,7 GB heap, đọc hai lần): có thể quá 2 phút của phiên
-- Management API, nên chạy bằng job. Ngay sau đó chạy cron-2-restore.sql; dựng xong chạy cron-3-finish-p2.sql.
-- Chạy ngoài giờ cao điểm; không chạy cùng lúc với p1-cron-1-start.sql.
DO $v717_p2cron_pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p2_input_pending_head_index') THEN
    RAISE EXCEPTION 'V717 p2 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regclass('public.idx_campaign_input_data_pending_head_v717') IS NOT NULL THEN
    RAISE EXCEPTION 'Đã có public.idx_campaign_input_data_pending_head_v717 (lần trước bị ngắt thì đang INVALID): gỡ rồi chạy lại';
  END IF;
  IF (SELECT string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attname)
        FROM pg_attribute a
       WHERE a.attrelid = 'public.auto_campaign_input_data'::regclass AND NOT a.attisdropped
         AND a.attname IN ('campaign_id', 'id', 'is_delete', 'status'))
     IS DISTINCT FROM 'campaign_id bigint, id bigint, is_delete boolean, status text' THEN
    RAISE EXCEPTION 'Cột campaign_id / id / is_delete / status của auto_campaign_input_data không còn như lúc viết';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid IN ('public.auto_campaign_details'::regclass, 'public.auto_campaign_input_data'::regclass)) THEN
    RAISE EXCEPTION 'Đang có lệnh dựng chỉ mục khác trên auto_campaign_details / auto_campaign_input_data';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname IN ('aka-v717-p1-index', 'aka-v717-p2-index')) THEN
    RAISE EXCEPTION 'Đã có job aka-v717-p1-index / aka-v717-p2-index';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c
              WHERE s.setrole = 'postgres'::regrole AND c LIKE 'statement\_timeout=%') THEN
    RAISE EXCEPTION 'Role postgres đã có statement_timeout riêng, không tự đặt / gỡ';
  END IF;
END $v717_p2cron_pre$;

ALTER ROLE postgres SET statement_timeout = 0;

SELECT cron.schedule('aka-v717-p2-index', '1 seconds',
         $cmd$CREATE INDEX CONCURRENTLY idx_campaign_input_data_pending_head_v717 ON public.auto_campaign_input_data (campaign_id, (id + 0)) WHERE status = 'chờ xử lý' AND COALESCE(is_delete, false) = false$cmd$) AS jobid,
       pg_current_wal_insert_lsn()::text AS wal_lsn_start,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
