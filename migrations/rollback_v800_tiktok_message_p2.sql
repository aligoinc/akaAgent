-- rollback_v800_tiktok_message_p2 · Sinh bằng scripts/build-v800-sql.cjs. DDL chỉ chạy ngoài giờ.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
DO $pre$
BEGIN
  IF EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = 'tiktok_message') THEN RAISE EXCEPTION 'Gỡ V800 p3 trước'; END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_tiktok_messaged_v1(bigint,uuid,text[])') AND md5(pg_get_functiondef(p.oid)) = 'bc7a2992fc95862f4f47478c7ba659c1'
      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}'
      AND p.prosecdef = true AND p.proconfig = ARRAY['search_path=""', 'statement_timeout=10s']::text[]
      AND has_function_privilege('aka_agent_desktop', p.oid, 'EXECUTE') AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('aka_agent_chat_api', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a
        WHERE a.grantee NOT IN (p.proowner, 'aka_agent_desktop'::regrole, 'service_role'::regrole))
  ) THEN RAISE EXCEPTION 'V800 sai thân hoặc quyền public.aka_agent_tiktok_messaged_v1(bigint,uuid,text[])'; END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_tiktok_message_mark_v1(bigint,uuid,text,text)') AND md5(pg_get_functiondef(p.oid)) = 'bdbb1a71d16fd86bddfe27ba6ae4b3e6'
      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}'
      AND p.prosecdef = true AND p.proconfig = ARRAY['search_path=""', 'statement_timeout=10s']::text[]
      AND has_function_privilege('aka_agent_desktop', p.oid, 'EXECUTE') AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('aka_agent_chat_api', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a
        WHERE a.grantee NOT IN (p.proowner, 'aka_agent_desktop'::regrole, 'service_role'::regrole))
  ) THEN RAISE EXCEPTION 'V800 sai thân hoặc quyền public.aka_agent_tiktok_message_mark_v1(bigint,uuid,text,text)'; END IF;
END $pre$;

-- So với OWNER_ACL.json (2026-12-16) trước khi chạy từng phép thay và kiểm lại ngay sau đó.
-- So nguyên ACL gồm cả người cấp quyền, quyền cấp tiếp và thứ tự. MD5 bao gồm cả volatility và SET.
DO $patch$
DECLARE
  f record;
  fn oid;
  def text;
  attrs jsonb;
  access_ok boolean;
  pair text[];
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('public.aka_agent_bind_campaign_data_group_source(bigint,bigint,text,bigint,bigint,bigint)', '694b2da9c79e410be0c79748a276a890', '07c594fb13274d4ad33e0058bd138254',
     'postgres', '{postgres=X/postgres,service_role=X/postgres}', true, ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[], ARRAY[[$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding',$dst$]]),
    ('public.aka_agent_engine_finish_campaign_v2(bigint,uuid,text)', '7082f0e3f1845b6d9377d0b5f79ab547', 'b978be312aff681b54c5d23f9892a1d8',
     'postgres', '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}', true, ARRAY['search_path=""']::text[], ARRAY[[$src$'tiktok_comment_seeding', 'tiktok_message'$src$, $dst$'tiktok_comment_seeding'$dst$]]),
    ('public.aka_agent_internal_preview_data_group_target_key(bigint,bigint,bigint,bigint,text,bigint)', 'c1953f953ab5703cd0471c862b0e5e2f', '8a3435cba3e63e817d1899b1af8289ab',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=pg_catalog, public']::text[], ARRAY[[$src$  ELSIF v_action = 'tiktok_message' THEN
    v_scope := 'portable';
    IF v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
      SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
      INTO v_target_kind, v_target_value
      FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
      CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
        '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
      WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
    ELSE
      SELECT target.kind, target.value INTO v_target_kind, v_target_value
      FROM private.aka_agent_tiktok_group_target('accounts', v_platform, v_contact_type, v_uid, v_url) AS target;
    END IF;
  ELSIF v_action = 'tiktok_comment_seeding' THEN$src$, $dst$  ELSIF v_action = 'tiktok_comment_seeding' THEN$dst$]]),
    ('public.aka_agent_internal_route_data_group_member_v186_internal(bigint,bigint,bigint,bigint)', 'd5b629cffaf17a7ceb9dc3a35658c439', 'e89421b2fc0c865918beb810d1a3e0a4',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=public']::text[], ARRAY[[$src$  ELSIF v_action = 'tiktok_message' THEN
    v_scope := 'portable';
    IF v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
      SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
      INTO v_target_kind, v_target_value
      FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
      CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
        '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
      WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
    ELSE
      SELECT target.kind, target.value INTO v_target_kind, v_target_value
      FROM private.aka_agent_tiktok_group_target('accounts', v_platform, v_contact_type, v_uid, v_url) AS target;
    END IF;
    v_input_uid := v_target_value;
    v_name := CASE WHEN v_target_kind = 'tiktok_video_url' THEN
      split_part(v_target_value, '/', 4) || ' · video ' || split_part(v_target_value, '/', 6)
      ELSE v_target_value END;
  ELSIF v_action = 'tiktok_comment_seeding' THEN$src$, $dst$  ELSIF v_action = 'tiktok_comment_seeding' THEN$dst$]]),
    ('public.aka_agent_preflight_campaign_data_group_change(bigint,bigint,bigint,bigint)', 'd3361a918568858853350c29c95e4f73', '111c88ea73e29de900d494e9d73c8945',
     'postgres', '{postgres=X/postgres,service_role=X/postgres}', true, ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[], ARRAY[[$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding',$dst$]]),
    ('public.aka_agent_preview_data_group_campaign_targets(bigint,bigint,bigint,text,bigint[])', 'c538d6e015876965fc0c784c8193b5ec', '6cdb6ba453438206674c7d0e34208a33',
     'postgres', '{postgres=X/postgres,service_role=X/postgres}', true, ARRAY['search_path=pg_catalog, public']::text[], ARRAY[[$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding',$dst$]]),
    ('public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal(bigint,bigint,text,bigint,bigint,timestamp with time zone,text,text,text)', '74751abba4b8f7a006ee4ba8ffd1cff0', '5f7344031c39423e377d3e372342c982',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[], ARRAY[[$src$WHEN v_target_kind IN ('tiktok_account', 'tiktok_keyword', 'tiktok_video_url')$src$, $dst$WHEN v_target_kind IN ('tiktok_account', 'tiktok_keyword')$dst$],
        [$src$    ELSIF v_action = 'tiktok_message' THEN
      v_scope := 'portable';
      IF v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
        SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
        INTO v_target_kind, v_target_value
        FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
        CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
          '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
        WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
      ELSE
        SELECT target.kind, target.value INTO v_target_kind, v_target_value
        FROM private.aka_agent_tiktok_group_target('accounts', v_platform, v_contact_type, v_uid, v_url) AS target;
      END IF;
      v_input_uid := v_target_value;
      v_name := CASE WHEN v_target_kind = 'tiktok_video_url' THEN
        split_part(v_target_value, '/', 4) || ' · video ' || split_part(v_target_value, '/', 6)
        ELSE v_target_value END;
    ELSIF v_action = 'tiktok_comment_seeding' THEN$src$, $dst$    ELSIF v_action = 'tiktok_comment_seeding' THEN$dst$],
        [$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding',$dst$]]),
    ('private.aka_agent_campaign_repeat_config(auto_campaigns)', '07ebbb454b5c6f2f62be081a9e5a66d1', '4ce9f50b0a7f30f3f4072a4cd743758d',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=""']::text[], ARRAY[[$src$'tiktok_comment_seeding', 'tiktok_message'$src$, $dst$'tiktok_comment_seeding'$dst$]]),
    ('private.aka_agent_journey_non_person_action(text)', '252fa4d9bfebb0fc35eca6e48b8efa90', '7c4ec7ff6e77241b23e4cafa743bc90f',
     'postgres', '{postgres=X/postgres}', false, ARRAY['search_path=pg_catalog']::text[], ARRAY[[$src$'tiktok_comment_seeding', 'tiktok_message'$src$, $dst$'tiktok_comment_seeding'$dst$]]),
    ('private.aka_agent_journey_tiktok_group_row(bigint,text,bigint)', '2086753a86818b30a358b28672575767', '40261085aa307400dbd8b286d342c98e',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=pg_catalog, public']::text[], ARRAY[[$src$CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,nickname}'
         ELSE coalesce(nullif(d.data #>> '{tiktok,author,nickname}', ''), d.data #>> '{tiktok,ownerName}', '') END$src$, $dst$coalesce(nullif(d.data #>> '{tiktok,author,nickname}', ''), d.data #>> '{tiktok,ownerName}', '')$dst$],
        [$src$CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,username}'
         ELSE coalesce(nullif(btrim(d.data #>> '{tiktok,owner}'), ''),
           CASE WHEN btrim(coalesce(i.uid, '')) LIKE '@%' THEN btrim(i.uid) END, '') END$src$, $dst$coalesce(nullif(btrim(d.data #>> '{tiktok,owner}'), ''),
           CASE WHEN btrim(coalesce(i.uid, '')) LIKE '@%' THEN btrim(i.uid) END, '')$dst$],
        [$src$v_action IS NULL OR v_action NOT IN ('tiktok_comment_seeding', 'tiktok_message')$src$, $dst$v_action IS DISTINCT FROM 'tiktok_comment_seeding'$dst$]])
  ) AS plan(sig, before_md5, after_md5, expected_owner, expected_acl, expected_definer, expected_config, edits) LOOP
    fn := to_regprocedure(f.sig);
    SELECT pg_get_functiondef(p.oid), jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.provolatile, p.proconfig),
           pg_get_userbyid(p.proowner) = f.expected_owner AND p.proacl::text = f.expected_acl
             AND p.prosecdef = f.expected_definer AND p.proconfig = f.expected_config
      INTO def, attrs, access_ok FROM pg_proc p WHERE p.oid = fn;
    IF md5(def) IS DISTINCT FROM f.before_md5 THEN
      RAISE EXCEPTION 'V800 sai thân hàm % trước khi vá (% thay vì %)', f.sig, md5(def), f.before_md5;
    END IF;
    IF access_ok IS NOT TRUE THEN
      RAISE EXCEPTION 'V800 sai owner, ACL, SECURITY hoặc config đã duyệt của %', f.sig;
    END IF;
    FOREACH pair SLICE 1 IN ARRAY f.edits LOOP
      IF cardinality(string_to_array(def, pair[1])) <> 2 THEN RAISE EXCEPTION 'V800 sai điểm vá %', f.sig; END IF;
      def := replace(def, pair[1], pair[2]);
    END LOOP;
    IF md5(def) <> f.after_md5 THEN RAISE EXCEPTION 'V800 sai bản vá %', f.sig; END IF;
    EXECUTE def;
    IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = fn AND p.oid = to_regprocedure(f.sig)
         AND md5(pg_get_functiondef(p.oid)) = f.after_md5
         AND jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.provolatile, p.proconfig) = attrs) THEN
      RAISE EXCEPTION 'V800 sai thân hàm hoặc quyền sau khi vá %', f.sig;
    END IF;
  END LOOP;
END $patch$;

DROP FUNCTION public.aka_agent_tiktok_messaged_v1(bigint,uuid,text[]);
DROP FUNCTION public.aka_agent_tiktok_message_mark_v1(bigint,uuid,text,text);
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v800_tiktok_message_p2';
  END IF;
END $ledger$;
COMMIT;
