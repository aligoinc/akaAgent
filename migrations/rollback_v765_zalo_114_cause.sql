-- Gỡ V765: 114 lúc gửi về lại Z114 cho mọi trường hợp (thân aka_agent_engine_report_v1 về bản sau V762, md5 e23b7abdbf4991c257c07077ac1dde03 → f20f38a64ad542dfdbb8fd7fe45000c3),
-- thân private.aka_agent_uid_account_release về bản V679, bỏ chính sách và tắt mã DAT05 / DAT06, bỏ hàm tra. SINH TỪ scripts/build-v765-sql.cjs.
-- Chiến dịch V765 đã tạm dừng thì vẫn tạm dừng tới khi khách bấm Tiếp tục; dòng lịch sử đã ghi giữ nguyên câu.
-- Thay thân hàm: PostgREST nạp lại schema, chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) không phải bản V765, dừng (md5 %, cần e23b7abdbf4991c257c07077ac1dde03)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;
DO $prerelease$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_account_release()');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '137505627cd3f31421135caaa0ae430b' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_uid_account_release() không phải bản V765, dừng (md5 %, cần 137505627cd3f31421135caaa0ae430b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_account_release() khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prerelease$;

CREATE TEMP TABLE v765_rollback_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN public.auto_account_actions a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code NOT IN ('err_engine_zalo_group_target_is_person', 'err_engine_zalo_uid_previous_login')
   AND (e.error_code IN ('err_zalo_invalid_param', 'err_engine_zalo_uid_other_account', 'err_engine_zalo_target_is_self') OR a.code = 'zalo_message_group')
   AND NOT (e.error_code = 'err_engine_zalo_uid_other_account' AND a.code = 'zalo_message_group');
CREATE TEMP TABLE v765_rollback_before_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 12/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '             FROM public.auto_error e WHERE ''err_zalo_add_friend_failed'' IN (v_thr_source, v_last_error_code) AND e.error_code = ''err_zalo_add_friend_failed''),
          -- V765: danh sách là người chứ không phải nhóm (DAT05), danh sách quét trước khi tài khoản đổi Zalo (DAT06): tên mã kèm bước tiếp theo.
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_thr_source IN (''err_engine_zalo_group_target_is_person'', ''err_engine_zalo_uid_previous_login'') AND e.error_code = v_thr_source),
',
    '             FROM public.auto_error e WHERE ''err_zalo_add_friend_failed'' IN (v_thr_source, v_last_error_code) AND e.error_code = ''err_zalo_add_friend_failed''),
');
  v_def := replace(v_def, '        -- V765 (anh chốt 12/12/2026): Zalo trả 114 lúc gửi thì tra danh bạ / danh sách nhóm đã quét để nói đúng nguyên nhân (mã là người chứ không
        -- phải nhóm, danh sách của tài khoản khác, danh sách quét trước khi đổi Zalo, gửi cho chính mình); không rõ thì giữ Z114. Giao một phần là người
        -- nhận đã nhận được tin nên mã đúng, không xét.
        IF v_error_code = ''err_zalo_invalid_param'' AND v_signal->>''kind'' = ''zalo_code'' AND v_signal->>''code'' = ''114''
           AND coalesce(v_evidence->>''partialDelivery'', '''') <> ''true'' THEN
          v_error_code := coalesce(private.aka_agent_engine_zalo_114_cause(r.account_id, v_action, c.action_id,
            coalesce(nullif(btrim(coalesce(o->''data''->''target''->>''uid'', '''')), ''''), t.uid),
            nullif(btrim(coalesce(o->''data''->''target''->>''globalId'', '''')), '''') IS NOT NULL), v_error_code);
          IF v_error_code <> ''err_zalo_invalid_param'' THEN v_matched_by := ''v765_114_cause''; END IF;
        END IF;
        IF coalesce(v_catch_all, true) AND NOT p_dry_run THEN
',
    '        IF coalesce(v_catch_all, true) AND NOT p_dry_run THEN
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM 'f20f38a64ad542dfdbb8fd7fe45000c3' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

CREATE OR REPLACE FUNCTION private.aka_agent_uid_account_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_nick bigint[]; v_n integer;
BEGIN
  IF NEW.account_id IS NULL OR coalesce(NEW.is_delete, false) OR NOT private.aka_agent_uid_guard_action(NEW.action_id) THEN RETURN NULL; END IF;
  v_nick := private.aka_agent_zalo_same_nick_accounts(NEW.account_id);
  UPDATE public.auto_campaign_input_data d
     SET status = 'chờ xử lý', note = NULL
   WHERE d.campaign_id = NEW.id AND coalesce(d.is_delete, false) = false
     AND d.status = 'tạm dừng' AND d.note LIKE '%(DAT04)'
     AND EXISTS (SELECT 1 FROM public.zalo_users z
                  WHERE z.account_id = ANY (v_nick)
                    AND z.zalo_uid IN (private.aka_agent_uid_guard_norm(d.uid), private.aka_agent_uid_guard_norm(d.uid) || '_0'));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 AND NEW.status = 'hoàn thành' THEN
    -- Như reopenCompletedCampaignAfterInputInsert của Desktop.
    UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL, completed_at = NULL, updated_at = clock_timestamp()
     WHERE id = NEW.id AND status = 'hoàn thành' AND coalesce(is_delete, false) = false;
  END IF;
  RETURN NULL;
END
$function$;

DROP FUNCTION private.aka_agent_engine_zalo_114_cause(bigint, text, text, text, boolean);
DELETE FROM public.auto_outcome_policies WHERE source = 'v765' AND error_code IN ('err_engine_zalo_group_target_is_person', 'err_engine_zalo_uid_previous_login', 'err_engine_zalo_uid_other_account');
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code IN ('err_engine_zalo_group_target_is_person', 'err_engine_zalo_uid_previous_login');

DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'f20f38a64ad542dfdbb8fd7fe45000c3' THEN
    RAISE EXCEPTION 'Thân report_v1 sau khi gỡ không về bản sau V762 (md5 %, cần f20f38a64ad542dfdbb8fd7fe45000c3)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;
DO $postrelease$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_account_release()');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '688b6e2b7589b480a5b1aec2c5fc2398' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_uid_account_release() sau khi gỡ không về bản V679 (md5 %, cần 688b6e2b7589b480a5b1aec2c5fc2398)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_account_release() khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postrelease$;

DO $post$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM v765_rollback_before b
   WHERE (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION 'Gỡ V765 postflight: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v765_rollback_before_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION 'Gỡ V765 postflight: % dòng lint mới', n; END IF;
END $post$;

-- Bỏ dòng sổ để apply lại được.
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v765_zalo_114_cause';
  END IF;
END $ledger$;

COMMIT;
