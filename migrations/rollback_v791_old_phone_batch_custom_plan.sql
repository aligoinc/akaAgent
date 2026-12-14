-- Gỡ V791: hàm đọc khách hàng cũ quay về kế hoạch mặc định (như V780).
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $pre$
DECLARE p pg_proc;
BEGIN
  SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure('public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)');
  IF md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM '0b43457f41ccae93e5104a89d110b3a4' THEN
    RAISE EXCEPTION 'v791_rollback: aka_agent_old_phone_batch_v1 không phải bản V791';
  END IF;
END
$pre$;

ALTER FUNCTION public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb) RESET plan_cache_mode;

DO $post$
BEGIN
  IF (SELECT md5(pg_get_functiondef(oid)) FROM pg_proc
      WHERE oid=to_regprocedure('public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)'))
     IS DISTINCT FROM '3480867c84171ab50a980d998baca20c' THEN
    RAISE EXCEPTION 'v791_rollback_postflight';
  END IF;
END
$post$;

COMMIT;
