-- migration_v800_tiktok_message_p1 · Sinh bằng scripts/build-v800-sql.cjs. DDL chỉ chạy ngoài giờ.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT FROM supabase_migrations.schema_migrations
               WHERE name = 'migration_v800_tiktok_message_p1' OR (name ~ '^migration_v800_' AND name NOT IN ('migration_v800_tiktok_message_p1', 'migration_v800_tiktok_message_p2', 'migration_v800_tiktok_message_p3'))) THEN
      RAISE EXCEPTION 'migration_v800_tiktok_message_p1 đã có trong sổ hoặc trùng số migration';
    END IF;
  END IF;
  IF to_regclass('private.auto_tiktok_messaged_users') IS NOT NULL THEN RAISE EXCEPTION 'V800 p1 đã có bảng'; END IF;
END $pre$;

CREATE TABLE private.auto_tiktok_messaged_users (
  campaign_id bigint NOT NULL,
  account_id bigint NOT NULL,
  recipient_uid text NOT NULL CHECK (recipient_uid ~ '^[1-9][0-9]{0,24}$'),
  username text,
  target_run_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id, account_id, recipient_uid)
);
ALTER TABLE private.auto_tiktok_messaged_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.auto_tiktok_messaged_users FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
DO $post$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'private.auto_tiktok_messaged_users'::regclass)
     OR EXISTS (SELECT FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = 'private.auto_tiktok_messaged_users'::regclass AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION 'V800 p1 sai quyền sổ đã nhắn';
  END IF;
END $post$;
COMMIT;
