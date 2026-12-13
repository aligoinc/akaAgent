-- Gỡ V758 p1: xoá hai bảng TikTok. SINH TỪ scripts/build-v758-sql.cjs. Chỉ chạy sau khi đã gỡ p2.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NOT NULL THEN
    RAISE EXCEPTION 'Gỡ V758 p1: còn hàm của p2, gỡ p2 trước';
  END IF;
END $pre$;
DROP TABLE IF EXISTS private.auto_tiktok_commented_videos;
DROP TABLE IF EXISTS private.auto_tiktok_seen_accounts;
COMMIT;
