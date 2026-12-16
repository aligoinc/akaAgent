-- rollback_v800_tiktok_message_p1 · Sinh bằng scripts/build-v800-sql.cjs. DDL chỉ chạy ngoài giờ.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
DO $pre$
BEGIN
  IF to_regprocedure('public.aka_agent_tiktok_messaged_v1(bigint,uuid,text[])') IS NOT NULL OR to_regprocedure('public.aka_agent_tiktok_message_mark_v1(bigint,uuid,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'Gỡ V800 p2 trước'; END IF;
  IF EXISTS (SELECT FROM private.auto_tiktok_messaged_users) THEN RAISE EXCEPTION 'Không xoá sổ đã có người nhận'; END IF;
END $pre$;
DROP TABLE private.auto_tiktok_messaged_users;
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v800_tiktok_message_p1';
  END IF;
END $ledger$;
COMMIT;
