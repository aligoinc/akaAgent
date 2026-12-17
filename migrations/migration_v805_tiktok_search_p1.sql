-- migration_v805_tiktok_search_p1 · Sinh bằng scripts/build-v805-sql.cjs. DDL chỉ chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
-- Nguồn pg_get_functiondef của cgjbsmqtfhqvttudyjzq lúc 2026-12-17T09:31:41.646790Z. MD5 trước → sau
-- public.aka_agent_bind_campaign_data_group_source(bigint,bigint,text,bigint,bigint,bigint)  694b2da9c79e410be0c79748a276a890 → d910644956d68e38768a22a8d607d65d
-- public.aka_agent_preflight_campaign_data_group_change(bigint,bigint,bigint,bigint)  d3361a918568858853350c29c95e4f73 → 593b4c06bd0feb86d5224ae659e1d310
-- public.aka_agent_preview_data_group_campaign_targets(bigint,bigint,bigint,text,bigint[])  c538d6e015876965fc0c784c8193b5ec → d8e7dcc467815896961ee28a75e09534
-- public.aka_agent_internal_preview_data_group_target_key(bigint,bigint,bigint,bigint,text,bigint)  c1953f953ab5703cd0471c862b0e5e2f → 9e3c243c3f46107349844a74d98fc110
-- public.aka_agent_internal_route_data_group_member_v186_internal(bigint,bigint,bigint,bigint)  d5b629cffaf17a7ceb9dc3a35658c439 → e5c3af809b67e30f83170394bc0efb20
-- public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal(bigint,bigint,text,bigint,bigint,timestamp with time zone,text,text,text)  74751abba4b8f7a006ee4ba8ffd1cff0 → c73e2cc42c91a8a99c9f78e919c6f57a
-- public.aka_agent_engine_finish_campaign_v2(bigint,uuid,text)  7082f0e3f1845b6d9377d0b5f79ab547 → 39c927d3c9911be3ce680916038288db
-- private.aka_agent_campaign_repeat_config(auto_campaigns)  07ebbb454b5c6f2f62be081a9e5a66d1 → f2602e3f43f4882544870e534c869543
-- private.aka_agent_journey_non_person_action(text)  252fa4d9bfebb0fc35eca6e48b8efa90 → 14fcf824b4b076dddc00812f74aa50f7
-- private.aka_agent_journey_tiktok_group_row(bigint,text,bigint)  2086753a86818b30a358b28672575767 → be1440d73be3eda8f5120bfe9b957956
-- public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)  36f0ae0f584dbe97fb37e15868dc9d8b → 9f4752c63e73afbb88db844db21d8558
DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT FROM supabase_migrations.schema_migrations
               WHERE name = 'migration_v805_tiktok_search_p1' OR (name ~ '^migration_v805_' AND name NOT IN ('migration_v805_tiktok_search_p1', 'migration_v805_tiktok_search_p2'))) THEN
      RAISE EXCEPTION 'migration_v805_tiktok_search_p1 đã có trong sổ hoặc trùng số migration';
    END IF;
  END IF;
END $pre$;

-- So với OWNER_ACL.json (2026-12-17T09:31:41.646790Z) trước mỗi phép thay, kiểm lại ngay sau đó.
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
    ('public.aka_agent_bind_campaign_data_group_source(bigint,bigint,text,bigint,bigint,bigint)', '694b2da9c79e410be0c79748a276a890', 'd910644956d68e38768a22a8d607d65d',
     'postgres', '{postgres=X/postgres,service_role=X/postgres}', true, ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[], ARRAY[[$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search',$dst$]]),
    ('public.aka_agent_preflight_campaign_data_group_change(bigint,bigint,bigint,bigint)', 'd3361a918568858853350c29c95e4f73', '593b4c06bd0feb86d5224ae659e1d310',
     'postgres', '{postgres=X/postgres,service_role=X/postgres}', true, ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[], ARRAY[[$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search',$dst$]]),
    ('public.aka_agent_preview_data_group_campaign_targets(bigint,bigint,bigint,text,bigint[])', 'c538d6e015876965fc0c784c8193b5ec', 'd8e7dcc467815896961ee28a75e09534',
     'postgres', '{postgres=X/postgres,service_role=X/postgres}', true, ARRAY['search_path=pg_catalog, public']::text[], ARRAY[[$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search',$dst$]]),
    ('public.aka_agent_internal_preview_data_group_target_key(bigint,bigint,bigint,bigint,text,bigint)', 'c1953f953ab5703cd0471c862b0e5e2f', '9e3c243c3f46107349844a74d98fc110',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=pg_catalog, public']::text[], ARRAY[[$src$  ELSIF v_action = 'tiktok_message' THEN$src$, $dst$  ELSIF v_action = 'tiktok_search' THEN
    -- V805: TikTok - Tìm kiếm & tương tác. Link video (chỉ nguồn "Link có sẵn"), rồi tài khoản / từ khoá theo nguồn.
    v_scope := 'portable';
    v_target_kind := NULL;
    v_target_value := NULL;
    IF coalesce(NULL::text, '') <> 'keyword_videos' AND v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
      SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
      INTO v_target_kind, v_target_value
      FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
      CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
        '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
      WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
    END IF;
    IF v_target_kind IS NULL THEN
      SELECT target.kind, target.value INTO v_target_kind, v_target_value
      FROM private.aka_agent_tiktok_group_target(NULL::text, v_platform, v_contact_type, v_uid, v_url) AS target;
    END IF;
  ELSIF v_action = 'tiktok_message' THEN$dst$]]),
    ('public.aka_agent_internal_route_data_group_member_v186_internal(bigint,bigint,bigint,bigint)', 'd5b629cffaf17a7ceb9dc3a35658c439', 'e5c3af809b67e30f83170394bc0efb20',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=public']::text[], ARRAY[[$src$  ELSIF v_action = 'tiktok_message' THEN$src$, $dst$  ELSIF v_action = 'tiktok_search' THEN
    -- V805: TikTok - Tìm kiếm & tương tác. Link video (chỉ nguồn "Link có sẵn"), rồi tài khoản / từ khoá theo nguồn.
    v_scope := 'portable';
    v_target_kind := NULL;
    v_target_value := NULL;
    IF coalesce(CASE WHEN coalesce(v_campaign.extra_settings #>> '{tiktokSearch,source}', 'links') = 'keywords' THEN 'keyword_videos' ELSE 'accounts' END, '') <> 'keyword_videos' AND v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
      SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
      INTO v_target_kind, v_target_value
      FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
      CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
        '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
      WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
    END IF;
    IF v_target_kind IS NULL THEN
      SELECT target.kind, target.value INTO v_target_kind, v_target_value
      FROM private.aka_agent_tiktok_group_target(CASE WHEN coalesce(v_campaign.extra_settings #>> '{tiktokSearch,source}', 'links') = 'keywords' THEN 'keyword_videos' ELSE 'accounts' END, v_platform, v_contact_type, v_uid, v_url) AS target;
    END IF;
    v_input_uid := v_target_value;
    v_name := CASE WHEN v_target_kind = 'tiktok_video_url' THEN
      split_part(v_target_value, '/', 4) || ' · video ' || split_part(v_target_value, '/', 6)
      WHEN v_target_kind = 'tiktok_keyword' THEN v_target_value
      ELSE v_target_value END;
  ELSIF v_action = 'tiktok_message' THEN$dst$]]),
    ('public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal(bigint,bigint,text,bigint,bigint,timestamp with time zone,text,text,text)', '74751abba4b8f7a006ee4ba8ffd1cff0', 'c73e2cc42c91a8a99c9f78e919c6f57a',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[], ARRAY[[$src$    'tiktok_comment_seeding', 'tiktok_message',$src$, $dst$    'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search',$dst$],
        [$src$    ELSIF v_action = 'tiktok_message' THEN$src$, $dst$    ELSIF v_action = 'tiktok_search' THEN
      -- V805: TikTok - Tìm kiếm & tương tác. Link video (chỉ nguồn "Link có sẵn"), rồi tài khoản / từ khoá theo nguồn.
      v_scope := 'portable';
      v_target_kind := NULL;
      v_target_value := NULL;
      IF coalesce(CASE WHEN coalesce(v_campaign.extra_settings #>> '{tiktokSearch,source}', 'links') = 'keywords' THEN 'keyword_videos' ELSE 'accounts' END, '') <> 'keyword_videos' AND v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
        SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
        INTO v_target_kind, v_target_value
        FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
        CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
          '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
        WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
      END IF;
      IF v_target_kind IS NULL THEN
        SELECT target.kind, target.value INTO v_target_kind, v_target_value
        FROM private.aka_agent_tiktok_group_target(CASE WHEN coalesce(v_campaign.extra_settings #>> '{tiktokSearch,source}', 'links') = 'keywords' THEN 'keyword_videos' ELSE 'accounts' END, v_platform, v_contact_type, v_uid, v_url) AS target;
      END IF;
      v_input_uid := v_target_value;
      v_name := CASE WHEN v_target_kind = 'tiktok_video_url' THEN
        split_part(v_target_value, '/', 4) || ' · video ' || split_part(v_target_value, '/', 6)
        WHEN v_target_kind = 'tiktok_keyword' THEN v_target_value
        ELSE v_target_value END;
    ELSIF v_action = 'tiktok_message' THEN$dst$]]),
    ('public.aka_agent_engine_finish_campaign_v2(bigint,uuid,text)', '7082f0e3f1845b6d9377d0b5f79ab547', '39c927d3c9911be3ce680916038288db',
     'postgres', '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}', true, ARRAY['search_path=""']::text[], ARRAY[[$src$'tiktok_comment_seeding', 'tiktok_message')$src$, $dst$'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search')$dst$]]),
    ('private.aka_agent_campaign_repeat_config(auto_campaigns)', '07ebbb454b5c6f2f62be081a9e5a66d1', 'f2602e3f43f4882544870e534c869543',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=""']::text[], ARRAY[[$src$'tiktok_comment_seeding', 'tiktok_message')$src$, $dst$'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search')$dst$]]),
    ('private.aka_agent_journey_non_person_action(text)', '252fa4d9bfebb0fc35eca6e48b8efa90', '14fcf824b4b076dddc00812f74aa50f7',
     'postgres', '{postgres=X/postgres}', false, ARRAY['search_path=pg_catalog']::text[], ARRAY[[$src$'tiktok_comment_seeding', 'tiktok_message'])$src$, $dst$'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search'])$dst$]]),
    ('private.aka_agent_journey_tiktok_group_row(bigint,text,bigint)', '2086753a86818b30a358b28672575767', 'be1440d73be3eda8f5120bfe9b957956',
     'postgres', '{postgres=X/postgres}', true, ARRAY['search_path=pg_catalog, public']::text[], ARRAY[[$src$v_action NOT IN ('tiktok_comment_seeding', 'tiktok_message')$src$, $dst$v_action NOT IN ('tiktok_comment_seeding', 'tiktok_message', 'tiktok_search')$dst$],
        [$src$CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,username}'$src$, $dst$CASE WHEN v_action = 'tiktok_message' OR (v_action = 'tiktok_search' AND d.action_code = 'tiktok_message') THEN d.data #>> '{tiktok,username}'$dst$],
        [$src$CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,nickname}'$src$, $dst$CASE WHEN v_action = 'tiktok_message' OR (v_action = 'tiktok_search' AND d.action_code = 'tiktok_message') THEN d.data #>> '{tiktok,nickname}'$dst$]]),
    ('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)', '36f0ae0f584dbe97fb37e15868dc9d8b', '9f4752c63e73afbb88db844db21d8558',
     'postgres', '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}', true, ARRAY['search_path=""']::text[], ARRAY[[$src$lower(btrim(coalesce(xa.flatform_type, ''))) IN ('facebook', 'web')$src$, $dst$lower(btrim(coalesce(xa.flatform_type, ''))) IN ('facebook', 'web', 'tiktok')$dst$]])
  ) AS plan(sig, before_md5, after_md5, expected_owner, expected_acl, expected_definer, expected_config, edits) LOOP
    fn := to_regprocedure(f.sig);
    SELECT pg_get_functiondef(p.oid), jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.provolatile, p.proconfig),
           pg_get_userbyid(p.proowner) = f.expected_owner AND p.proacl::text IS NOT DISTINCT FROM f.expected_acl
             AND p.prosecdef = f.expected_definer AND p.proconfig IS NOT DISTINCT FROM f.expected_config
      INTO def, attrs, access_ok FROM pg_proc p WHERE p.oid = fn;
    IF md5(def) IS DISTINCT FROM f.before_md5 THEN
      RAISE EXCEPTION 'V805 sai thân hàm % trước khi vá (% thay vì %)', f.sig, md5(def), f.before_md5;
    END IF;
    IF access_ok IS NOT TRUE THEN
      RAISE EXCEPTION 'V805 sai owner, ACL, SECURITY hoặc config đã đọc của %', f.sig;
    END IF;
    FOREACH pair SLICE 1 IN ARRAY f.edits LOOP
      IF cardinality(string_to_array(def, pair[1])) <> 2 THEN RAISE EXCEPTION 'V805 sai điểm vá %', f.sig; END IF;
      def := replace(def, pair[1], pair[2]);
    END LOOP;
    IF md5(def) <> f.after_md5 THEN RAISE EXCEPTION 'V805 sai bản vá %', f.sig; END IF;
    EXECUTE def;
    IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = fn AND p.oid = to_regprocedure(f.sig)
         AND md5(pg_get_functiondef(p.oid)) = f.after_md5
         AND jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.provolatile, p.proconfig) = attrs) THEN
      RAISE EXCEPTION 'V805 sai thân hàm hoặc quyền sau khi vá %', f.sig;
    END IF;
  END LOOP;
END $patch$;
COMMIT;
