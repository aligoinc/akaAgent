-- V758 p1: sổ video đã comment / tài khoản đã xét của TikTok - Comment seeding. SINH TỪ scripts/build-v758-sql.cjs, không sửa tay.
-- Chỉ tạo bảng mới trong schema private (PostgREST không thấy, không nạp lại schema API). Gỡ: rollback_v758_tiktok_comment_seeding_p1.sql (chỉ khi chưa apply p2).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v758_tiktok_comment_seeding_p1') THEN
      RAISE EXCEPTION 'V758 p1 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('private.auto_tiktok_commented_videos') IS NOT NULL OR to_regclass('private.auto_tiktok_seen_accounts') IS NOT NULL THEN
    RAISE EXCEPTION 'V758 p1: đã có bảng TikTok (lần chạy trước để lại?)';
  END IF;
END $pre$;

-- Video đã comment theo chiến dịch + tài khoản TikTok của khách (anh chốt 11/12/2026: trong một chiến dịch một tài khoản không comment lại
-- video đã comment; giữ mãi). Ghi ngay trước cú bấm Đăng, nên dọn lượt bỏ dở trả data về hàng đợi mà không comment trùng.
CREATE TABLE private.auto_tiktok_commented_videos (
  campaign_id bigint NOT NULL,
  account_id bigint NOT NULL,
  video_id text NOT NULL CHECK (video_id ~ '^[0-9]{8,25}$'),
  video_url text CHECK (video_url IS NULL OR length(video_url) <= 300),
  target_run_id bigint,
  commented_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id, account_id, video_id)
);

-- Tài khoản TikTok đã xét theo chiến dịch + tài khoản của khách (nguồn "tìm tài khoản theo từ khoá", đợt 2; giữ 90 ngày, anh chốt 11/12/2026).
CREATE TABLE private.auto_tiktok_seen_accounts (
  campaign_id bigint NOT NULL,
  account_id bigint NOT NULL,
  username text NOT NULL CHECK (username ~ '^[a-z0-9_.]{2,24}$'),
  seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id, account_id, username)
);
CREATE INDEX idx_auto_tiktok_seen_accounts_seen_at ON private.auto_tiktok_seen_accounts (seen_at);

ALTER TABLE private.auto_tiktok_commented_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_tiktok_seen_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.auto_tiktok_commented_videos, private.auto_tiktok_seen_accounts FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE private.auto_tiktok_commented_videos, private.auto_tiktok_seen_accounts FROM %I', r);
    END IF;
  END LOOP;
END $grants$;

COMMIT;
