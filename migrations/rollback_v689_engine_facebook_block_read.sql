-- Gỡ V689: bỏ 11 luật. Chỉ dữ liệu. Sinh bằng scripts/build-v689-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $undo$
DECLARE n integer;
BEGIN
  DELETE FROM public.auto_outcome_signal_rules WHERE source = 'v689' AND pattern = '%Block không tìm thấy: blockId=%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 11 THEN RAISE EXCEPTION 'Xoá % luật, cần 11: không phải DB sau V689', n; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v689_engine_facebook_block_read';
  END IF;
END $undo$;
COMMIT;
