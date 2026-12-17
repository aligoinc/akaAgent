-- Chỉ gỡ đúng V806, dừng nếu một hàm đã thay đổi (kể cả khi đã lên V807).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';
DO $pre$
DECLARE
  spec record;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('private.aka_agent_account_campaign_load_core(bigint,bigint,bigint[],bigint)', 'ff51612553bd6ded6cdc94b464a798c7'),
    ('public.aka_agent_control_account_campaign_load(bigint,bigint,bigint[],bigint)', '5756201d6cbc61e3e7b2a0b57a88f982'),
    ('public.aka_agent_desktop_account_campaign_load(bigint[],bigint)', '60098ebbaada67b890b126a73755c3c7')
  ) AS specs(signature, checksum) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(spec.signature))) IS DISTINCT FROM spec.checksum THEN
      RAISE EXCEPTION 'Gỡ V806: thiếu hàm hoặc sai định nghĩa %', spec.signature;
    END IF;
  END LOOP;
END $pre$;
DROP FUNCTION public.aka_agent_desktop_account_campaign_load(bigint[],bigint);
DROP FUNCTION public.aka_agent_control_account_campaign_load(bigint,bigint,bigint[],bigint);
DROP FUNCTION private.aka_agent_account_campaign_load_core(bigint,bigint,bigint[],bigint);
COMMIT;
