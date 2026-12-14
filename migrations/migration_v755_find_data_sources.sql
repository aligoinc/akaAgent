-- V755: lưu nguồn của data tìm được trên Facebook (bài / comment / group) và nhớ bài đã đọc khi tìm từ khóa trong group.
-- Phương án: docs/FIND_DATA_FB_SOURCES_PLAN.md (anh chốt 10/12/2026).
--
-- Chỉ thêm đối tượng mới:
--   private.auto_find_data_sources        một dòng cho mỗi bài / comment / group đã ra data, theo chiến dịch (giữ mãi)
--   private.auto_find_data_value_sources  liên kết data (SĐT, UID, link group Zalo, link bài, link group Facebook) ↔ nguồn
--   private.auto_find_data_seen_posts     bài đã đọc khi tìm từ khóa trong group (dọn sau 30 ngày)
--   public.aka_agent_find_data_sources(action, payload)                 phiên Desktop (aka_agent_desktop)
--   public.aka_agent_control_find_data_sources(staff, org, action, payload)  API Web (service_role)
--   private.aka_agent_find_data_sources_core + hàm chuẩn hoá khoá, một job dọn bộ nhớ bài.
-- Không sửa hàm / bảng có sẵn, không trigger, không khoá ngoại sang bảng nóng.
-- Có DDL nên PostgREST nạp lại schema: apply ngoài giờ làm việc.

BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '2min';

DO $preflight$
DECLARE
  v_missing text;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v755\_%') THEN
    RAISE EXCEPTION 'v755 already recorded in the migration ledger';
  END IF;
  SELECT string_agg(t, ', ') INTO v_missing FROM unnest(ARRAY['private.auto_find_data_sources',
    'private.auto_find_data_value_sources', 'private.auto_find_data_seen_posts']) t WHERE to_regclass(t) IS NOT NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'v755 tables already exist: %', v_missing;
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_missing FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE (n.nspname = 'private' AND p.proname IN ('aka_agent_find_data_link_key', 'aka_agent_find_data_value_key',
           'aka_agent_find_data_contact_value', 'aka_agent_find_data_source_json', 'aka_agent_find_data_sources_core',
           'aka_agent_find_data_seen_cleanup'))
     OR (n.nspname = 'public' AND p.proname IN ('aka_agent_find_data_sources', 'aka_agent_control_find_data_sources'));
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'v755 functions already exist: %', v_missing;
  END IF;
  IF to_regprocedure('private.aka_agent_desktop_data_context()') IS NULL THEN
    RAISE EXCEPTION 'v755 needs private.aka_agent_desktop_data_context()';
  END IF;
  SELECT string_agg(c, ', ') INTO v_missing FROM unnest(ARRAY[
    'auto_campaigns.staff_id', 'auto_campaigns.organization_id', 'auto_campaigns.name', 'auto_campaigns.action_id',
    'auto_account_contact_groups.staff_id', 'auto_account_contact_groups.organization_id', 'auto_account_contact_groups.is_delete',
    'auto_account_contact_group_members.group_id', 'auto_account_contact_group_members.contact_id',
    'auto_account_contact_group_member_origins.membership_id', 'auto_account_contact_group_member_origins.kind',
    'auto_account_contact_group_member_origins.batch_id', 'auto_data_ingest_batches.request_id',
    'auto_account_contacts.contact_type', 'auto_account_contacts.flatform_type', 'auto_account_contacts.uid',
    'auto_account_contacts.phone']) AS c
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = split_part(c, '.', 1) AND column_name = split_part(c, '.', 2));
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'v755 needs columns: %', v_missing;
  END IF;
END
$preflight$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Bảng
-- ---------------------------------------------------------------------------------------------------------------------

CREATE TABLE private.auto_find_data_sources (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  campaign_id bigint NOT NULL,
  campaign_action_id text,
  account_id bigint,
  source_kind text NOT NULL CHECK (source_kind IN ('post', 'comment', 'group', 'group_admin')),
  source_key text NOT NULL CHECK (length(source_key) BETWEEN 3 AND 600),
  container_kind text CHECK (container_kind IS NULL OR container_kind IN ('group', 'profile', 'page', 'unknown')),
  container_name text,
  container_url text,
  post_url text,
  comment_url text,
  author_name text,
  author_uid text,
  author_url text,
  post_content text CHECK (post_content IS NULL OR length(post_content) <= 20000),
  comment_content text CHECK (comment_content IS NULL OR length(comment_content) <= 20000),
  search_keyword text,
  keyword_filter text,
  ai_prompt text,
  ai_matched boolean,
  ai_reason text,
  ai_log_id bigint,
  campaign_input_data_id bigint,
  first_run_id bigint,
  last_run_id bigint,
  first_found_at timestamptz NOT NULL DEFAULT now(),
  last_found_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_auto_find_data_sources_key UNIQUE (campaign_id, source_key)
);

CREATE TABLE private.auto_find_data_value_sources (
  campaign_id bigint NOT NULL,
  value_kind text NOT NULL CHECK (value_kind IN ('phone', 'uid', 'zalo_group', 'post_link', 'facebook_group')),
  value_key text NOT NULL CHECK (length(value_key) BETWEEN 1 AND 600),
  source_id bigint NOT NULL REFERENCES private.auto_find_data_sources(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, value_kind, value_key, source_id)
);
CREATE INDEX idx_auto_find_data_value_sources_source ON private.auto_find_data_value_sources (source_id);

CREATE TABLE private.auto_find_data_seen_posts (
  campaign_id bigint NOT NULL,
  group_key text NOT NULL CHECK (length(group_key) BETWEEN 1 AND 600),
  condition_hash text NOT NULL CHECK (length(condition_hash) BETWEEN 1 AND 128),
  post_key text NOT NULL CHECK (length(post_key) BETWEEN 1 AND 300),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, group_key, condition_hash, post_key)
);
CREATE INDEX idx_auto_find_data_seen_posts_last_seen ON private.auto_find_data_seen_posts (last_seen_at);

ALTER TABLE private.auto_find_data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_find_data_value_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_find_data_seen_posts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.auto_find_data_sources, private.auto_find_data_value_sources, private.auto_find_data_seen_posts
  FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop;
DO $seq$
DECLARE
  v_seq text := pg_get_serial_sequence('private.auto_find_data_sources', 'id');
BEGIN
  EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop', v_seq);
END
$seq$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Chuẩn hoá khoá (dùng chung cho lúc ghi và lúc tra)
-- ---------------------------------------------------------------------------------------------------------------------

-- Link: bỏ giao thức, www. / m. / mbasic. / web., phần sau ? và #, dấu / ở cuối, chữ thường.
CREATE FUNCTION private.aka_agent_find_data_link_key(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT NULLIF(left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(btrim(COALESCE(p_value, ''))),
    '^https?://', ''), '^(www|m|mbasic|web|mobile)\.', ''), '[?#].*$', ''), '/+$', ''), 600), '')
$function$;

CREATE FUNCTION private.aka_agent_find_data_value_key(p_kind text, p_value text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v text := btrim(COALESCE(p_value, ''));
  v_id text;
BEGIN
  IF v = '' THEN RETURN NULL; END IF;
  IF p_kind = 'phone' THEN
    v := regexp_replace(v, '[^0-9+]', '', 'g');
    IF v LIKE '+84%' THEN v := '0' || substr(v, 4);
    ELSIF v LIKE '84%' AND length(v) >= 11 THEN v := '0' || substr(v, 3);
    END IF;
    v := regexp_replace(v, '[^0-9]', '', 'g');
    RETURN NULLIF(v, '');
  ELSIF p_kind = 'uid' THEN
    v_id := substring(lower(v) FROM 'profile\.php\?id=([0-9]+)');
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    v := private.aka_agent_find_data_link_key(v);
    IF v IS NULL THEN RETURN NULL; END IF;
    v_id := substring(v FROM '^facebook\.com/groups/[^/]+/user/([0-9]+)$');
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    v := regexp_replace(v, '^facebook\.com/', '');
    RETURN NULLIF(v, '');
  ELSIF p_kind IN ('zalo_group', 'post_link', 'facebook_group') THEN
    RETURN private.aka_agent_find_data_link_key(v);
  END IF;
  RETURN NULL;
END
$function$;

-- Loại data theo dòng liên hệ của Nhóm data (cách bước đẩy data của chiến dịch tìm data ghi liên hệ).
CREATE FUNCTION private.aka_agent_find_data_contact_value(p_contact_type text, p_platform text, p_uid text, p_phone text,
  OUT value_kind text, OUT value_key text)
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
BEGIN
  value_kind := CASE
    WHEN p_contact_type = 'phone' THEN 'phone'
    WHEN p_contact_type = 'person' AND p_platform = 'facebook' THEN 'uid'
    WHEN p_contact_type = 'group' AND p_platform = 'zalo' THEN 'zalo_group'
    WHEN p_contact_type = 'group' AND p_platform = 'facebook' THEN 'facebook_group'
    WHEN p_contact_type = 'campaign_input' THEN 'post_link'
  END;
  IF value_kind IS NULL THEN RETURN; END IF;
  value_key := private.aka_agent_find_data_value_key(value_kind,
    CASE WHEN value_kind = 'phone' THEN COALESCE(NULLIF(btrim(p_phone), ''), p_uid) ELSE p_uid END);
END
$function$;

-- JSON của một nguồn cho app. p_full = false: chỉ 300 ký tự đầu của nội dung (preview). Không trả ai_log_id.
CREATE FUNCTION private.aka_agent_find_data_source_json(s private.auto_find_data_sources, p_campaign_name text, p_full boolean)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id', s.id,
    'campaignId', s.campaign_id,
    'campaignName', p_campaign_name,
    'kind', s.source_kind,
    'containerKind', s.container_kind,
    'containerName', s.container_name,
    'containerUrl', s.container_url,
    'postUrl', s.post_url,
    'commentUrl', s.comment_url,
    'authorName', s.author_name,
    'authorUrl', s.author_url,
    'postContent', CASE WHEN p_full THEN s.post_content ELSE left(s.post_content, 300) END,
    'commentContent', CASE WHEN p_full THEN s.comment_content ELSE left(s.comment_content, 300) END,
    'contentTruncated', CASE WHEN NOT p_full AND (length(s.post_content) > 300 OR length(s.comment_content) > 300) THEN true END,
    'searchKeyword', s.search_keyword,
    'keywordFilter', s.keyword_filter,
    'aiPrompt', s.ai_prompt,
    'aiMatched', s.ai_matched,
    'aiReason', s.ai_reason,
    'firstFoundAt', s.first_found_at,
    'foundAt', s.last_found_at))
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Lõi
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_find_data_sources_core(p_staff_id bigint, p_organization_id bigint, p_action text,
  p_payload jsonb, p_desktop boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
  v_campaign public.auto_campaigns%ROWTYPE;
  v_campaign_id bigint;
  v_group_id bigint;
  v_src jsonb;
  v_kind text;
  v_key text;
  v_post_key text;
  v_source_id bigint;
  v_value_kind text;
  v_value text;
  v_value_key text;
  v_sources integer := 0;
  v_links integer := 0;
  v_include boolean := COALESCE((v_payload->>'includeContent')::boolean, false);
  v_ids bigint[];
  v_result jsonb;
BEGIN
  IF p_staff_id IS NULL OR p_staff_id <= 0 OR p_organization_id IS NULL THEN
    RAISE EXCEPTION 'find_data_sources:identity_required';
  END IF;

  -- Thao tác theo chiến dịch: chiến dịch phải của chính nhân viên.
  IF p_action IN ('record', 'seen_list', 'seen_record', 'campaign_values', 'campaign_detail') THEN
    v_campaign_id := NULLIF(v_payload->>'campaignId', '')::bigint;
    SELECT * INTO v_campaign FROM public.auto_campaigns c
    WHERE c.id = v_campaign_id AND c.staff_id = p_staff_id AND c.organization_id = p_organization_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'find_data_sources:campaign_not_found';
    END IF;
  END IF;

  IF p_action IN ('record', 'seen_list', 'seen_record') AND NOT p_desktop THEN
    RAISE EXCEPTION 'find_data_sources:action_not_allowed';
  END IF;

  IF p_action = 'record' THEN
    IF jsonb_typeof(v_payload->'sources') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'sources') > 500 THEN
      RAISE EXCEPTION 'find_data_sources:invalid_sources';
    END IF;
    FOR v_src IN SELECT value FROM jsonb_array_elements(v_payload->'sources') LOOP
      CONTINUE WHEN jsonb_typeof(v_src) IS DISTINCT FROM 'object';
      v_kind := v_src->>'kind';
      CONTINUE WHEN v_kind IS NULL OR v_kind NOT IN ('post', 'comment', 'group', 'group_admin');
      IF v_kind IN ('post', 'comment') THEN
        v_post_key := left(NULLIF(btrim(COALESCE(v_src->>'postKey', '')), ''), 300);
        IF v_post_key IS NULL THEN
          v_post_key := 'h:' || md5(COALESCE(v_src->>'authorUid', '') || '|' || COALESCE(v_src->>'postContent', ''));
        END IF;
        v_key := v_kind || ':' || v_post_key;
        IF v_kind = 'comment' THEN
          v_key := v_key || ':' || COALESCE(left(NULLIF(btrim(COALESCE(v_src->>'commentKey', '')), ''), 280),
            'h:' || md5(COALESCE(v_src->>'authorUid', '') || '|' || COALESCE(v_src->>'commentContent', '')));
        END IF;
      ELSE
        v_key := private.aka_agent_find_data_link_key(v_src->>'containerUrl');
        CONTINUE WHEN v_key IS NULL;
        v_key := v_kind || ':' || v_key;
      END IF;

      INSERT INTO private.auto_find_data_sources AS s (
        organization_id, staff_id, campaign_id, campaign_action_id, account_id, source_kind, source_key,
        container_kind, container_name, container_url, post_url, comment_url, author_name, author_uid, author_url,
        post_content, comment_content, search_keyword, keyword_filter, ai_prompt, ai_matched, ai_reason, ai_log_id,
        campaign_input_data_id, first_run_id, last_run_id
      ) VALUES (
        p_organization_id, p_staff_id, v_campaign.id, v_campaign.action_id,
        NULLIF(v_payload->>'accountId', '')::bigint, v_kind, left(v_key, 600),
        CASE WHEN v_src->>'containerKind' IN ('group', 'profile', 'page', 'unknown') THEN v_src->>'containerKind' END,
        left(NULLIF(btrim(COALESCE(v_src->>'containerName', '')), ''), 500),
        left(NULLIF(btrim(COALESCE(v_src->>'containerUrl', '')), ''), 2000),
        left(NULLIF(btrim(COALESCE(v_src->>'postUrl', '')), ''), 2000),
        left(NULLIF(btrim(COALESCE(v_src->>'commentUrl', '')), ''), 2000),
        left(NULLIF(btrim(COALESCE(v_src->>'authorName', '')), ''), 500),
        left(NULLIF(btrim(COALESCE(v_src->>'authorUid', '')), ''), 500),
        left(NULLIF(btrim(COALESCE(v_src->>'authorUrl', '')), ''), 2000),
        left(NULLIF(v_src->>'postContent', ''), 20000),
        left(NULLIF(v_src->>'commentContent', ''), 20000),
        left(NULLIF(btrim(COALESCE(v_src->>'searchKeyword', '')), ''), 500),
        left(NULLIF(btrim(COALESCE(v_src->>'keywordFilter', '')), ''), 4000),
        left(NULLIF(btrim(COALESCE(v_src->>'aiPrompt', '')), ''), 8000),
        CASE WHEN jsonb_typeof(v_src->'aiMatched') = 'boolean' THEN (v_src->>'aiMatched')::boolean END,
        left(NULLIF(btrim(COALESCE(v_src->>'aiReason', '')), ''), 4000),
        CASE WHEN v_src->>'aiLogId' ~ '^[0-9]{1,18}$' THEN (v_src->>'aiLogId')::bigint END,
        NULLIF(v_payload->>'inputDataId', '')::bigint,
        NULLIF(v_payload->>'runId', '')::bigint,
        NULLIF(v_payload->>'runId', '')::bigint
      )
      ON CONFLICT (campaign_id, source_key) DO UPDATE SET
        container_kind = COALESCE(EXCLUDED.container_kind, s.container_kind),
        container_name = COALESCE(EXCLUDED.container_name, s.container_name),
        container_url = COALESCE(EXCLUDED.container_url, s.container_url),
        post_url = COALESCE(EXCLUDED.post_url, s.post_url),
        comment_url = COALESCE(EXCLUDED.comment_url, s.comment_url),
        author_name = COALESCE(EXCLUDED.author_name, s.author_name),
        author_uid = COALESCE(EXCLUDED.author_uid, s.author_uid),
        author_url = COALESCE(EXCLUDED.author_url, s.author_url),
        post_content = COALESCE(EXCLUDED.post_content, s.post_content),
        comment_content = COALESCE(EXCLUDED.comment_content, s.comment_content),
        search_keyword = COALESCE(EXCLUDED.search_keyword, s.search_keyword),
        keyword_filter = COALESCE(EXCLUDED.keyword_filter, s.keyword_filter),
        ai_prompt = COALESCE(EXCLUDED.ai_prompt, s.ai_prompt),
        ai_matched = COALESCE(EXCLUDED.ai_matched, s.ai_matched),
        ai_reason = COALESCE(EXCLUDED.ai_reason, s.ai_reason),
        ai_log_id = COALESCE(EXCLUDED.ai_log_id, s.ai_log_id),
        account_id = COALESCE(EXCLUDED.account_id, s.account_id),
        campaign_input_data_id = COALESCE(EXCLUDED.campaign_input_data_id, s.campaign_input_data_id),
        last_run_id = COALESCE(EXCLUDED.last_run_id, s.last_run_id),
        last_found_at = now()
      RETURNING s.id INTO v_source_id;
      v_sources := v_sources + 1;

      IF jsonb_typeof(v_src->'values') = 'object' THEN
        FOR v_value_kind IN SELECT k FROM jsonb_object_keys(v_src->'values') k LOOP
          CONTINUE WHEN v_value_kind NOT IN ('phone', 'uid', 'zalo_group', 'post_link', 'facebook_group')
            OR jsonb_typeof(v_src->'values'->v_value_kind) IS DISTINCT FROM 'array';
          FOR v_value IN SELECT x FROM jsonb_array_elements_text(v_src->'values'->v_value_kind) WITH ORDINALITY AS t(x, n)
            WHERE n <= 300 LOOP
            v_value_key := private.aka_agent_find_data_value_key(v_value_kind, v_value);
            CONTINUE WHEN v_value_key IS NULL;
            INSERT INTO private.auto_find_data_value_sources (campaign_id, value_kind, value_key, source_id)
            VALUES (v_campaign.id, v_value_kind, left(v_value_key, 600), v_source_id)
            ON CONFLICT DO NOTHING;
            IF FOUND THEN v_links := v_links + 1; END IF;
          END LOOP;
        END LOOP;
      END IF;
    END LOOP;
    RETURN jsonb_build_object('sources', v_sources, 'links', v_links);

  ELSIF p_action = 'seen_list' THEN
    v_key := private.aka_agent_find_data_link_key(v_payload->>'groupKey');
    IF v_key IS NULL OR NULLIF(v_payload->>'conditionHash', '') IS NULL THEN
      RETURN jsonb_build_object('postKeys', '[]'::jsonb);
    END IF;
    RETURN jsonb_build_object('postKeys', COALESCE((
      SELECT jsonb_agg(p.post_key ORDER BY p.last_seen_at DESC) FROM (
        SELECT sp.post_key, sp.last_seen_at FROM private.auto_find_data_seen_posts sp
        WHERE sp.campaign_id = v_campaign.id AND sp.group_key = v_key
          AND sp.condition_hash = left(v_payload->>'conditionHash', 128)
          AND sp.last_seen_at > now() - interval '30 days'
        ORDER BY sp.last_seen_at DESC LIMIT 5000) p), '[]'::jsonb));

  ELSIF p_action = 'seen_record' THEN
    v_key := private.aka_agent_find_data_link_key(v_payload->>'groupKey');
    IF v_key IS NULL OR NULLIF(v_payload->>'conditionHash', '') IS NULL
      OR jsonb_typeof(v_payload->'postKeys') IS DISTINCT FROM 'array' THEN
      RETURN jsonb_build_object('recorded', 0);
    END IF;
    INSERT INTO private.auto_find_data_seen_posts AS sp (campaign_id, group_key, condition_hash, post_key)
    SELECT DISTINCT v_campaign.id, v_key, left(v_payload->>'conditionHash', 128), left(btrim(x), 300)
    FROM jsonb_array_elements_text(v_payload->'postKeys') WITH ORDINALITY AS t(x, n)
    WHERE n <= 3000 AND btrim(x) <> ''
    ON CONFLICT (campaign_id, group_key, condition_hash, post_key) DO UPDATE SET last_seen_at = now();
    GET DIAGNOSTICS v_sources = ROW_COUNT;
    RETURN jsonb_build_object('recorded', v_sources);

  ELSIF p_action IN ('members', 'member_detail') THEN
    v_group_id := NULLIF(v_payload->>'groupId', '')::bigint;
    -- Như danh sách data: chỉ chủ nhóm thấy nguồn (người được chia sẻ không thấy nguồn / provenance).
    IF NOT EXISTS (SELECT 1 FROM public.auto_account_contact_groups g WHERE g.id = v_group_id
      AND g.staff_id = p_staff_id AND g.organization_id = p_organization_id AND NOT COALESCE(g.is_delete, false)) THEN
      RETURN CASE WHEN p_action = 'members' THEN jsonb_build_object('items', '[]'::jsonb, 'restricted', true)
        ELSE jsonb_build_object('sources', '[]'::jsonb, 'restricted', true) END;
    END IF;
    IF p_action = 'members' THEN
      IF jsonb_typeof(v_payload->'memberIds') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'memberIds') > 1000 THEN
        RAISE EXCEPTION 'find_data_sources:invalid_member_ids';
      END IF;
      SELECT array_agg(DISTINCT x::bigint) INTO v_ids FROM jsonb_array_elements_text(v_payload->'memberIds') x WHERE x ~ '^[0-9]{1,18}$';
    ELSE
      v_ids := ARRAY[NULLIF(v_payload->>'memberId', '')::bigint];
    END IF;
    WITH members AS MATERIALIZED (
      SELECT m.id AS member_id, cv.value_kind, cv.value_key
      FROM public.auto_account_contact_group_members m
      JOIN public.auto_account_contacts c ON c.id = m.contact_id
      CROSS JOIN LATERAL private.aka_agent_find_data_contact_value(c.contact_type, c.flatform_type, c.uid, c.phone) cv
      WHERE m.id = ANY(COALESCE(v_ids, ARRAY[]::bigint[])) AND m.group_id = v_group_id AND cv.value_key IS NOT NULL
    ), campaigns AS MATERIALIZED (
      SELECT DISTINCT mb.member_id, mb.value_kind, mb.value_key, split_part(b.request_id, ':', 2)::bigint AS campaign_id
      FROM members mb
      JOIN public.auto_account_contact_group_member_origins o ON o.membership_id = mb.member_id AND o.kind = 'scan'
      JOIN public.auto_data_ingest_batches b ON b.id = o.batch_id
      WHERE b.request_id LIKE 'find-data:%' AND split_part(b.request_id, ':', 2) ~ '^[0-9]{1,18}$'
    ), hits AS MATERIALIZED (
      SELECT DISTINCT ON (cp.member_id, s.id) cp.member_id, s.id AS source_id
      FROM campaigns cp
      JOIN private.auto_find_data_value_sources vs ON vs.campaign_id = cp.campaign_id
        AND vs.value_kind = cp.value_kind AND vs.value_key = cp.value_key
      JOIN private.auto_find_data_sources s ON s.id = vs.source_id
      WHERE s.staff_id = p_staff_id AND s.organization_id = p_organization_id
    )
    SELECT CASE WHEN p_action = 'members' THEN jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('memberId', agg.member_id, 'total', agg.total,
          'latest', private.aka_agent_find_data_source_json(ls, lc.name, v_include)) ORDER BY agg.member_id)
        FROM (SELECT h.member_id, count(*) AS total,
                (array_agg(h.source_id ORDER BY s.last_found_at DESC, s.id DESC))[1] AS latest_id
              FROM hits h JOIN private.auto_find_data_sources s ON s.id = h.source_id GROUP BY h.member_id) agg
        JOIN private.auto_find_data_sources ls ON ls.id = agg.latest_id
        LEFT JOIN public.auto_campaigns lc ON lc.id = ls.campaign_id), '[]'::jsonb))
      ELSE jsonb_build_object('sources', COALESCE((
        SELECT jsonb_agg(private.aka_agent_find_data_source_json(s, c.name, true) ORDER BY s.last_found_at DESC, s.id DESC)
        FROM (SELECT DISTINCT source_id FROM hits) h
        JOIN private.auto_find_data_sources s ON s.id = h.source_id
        LEFT JOIN public.auto_campaigns c ON c.id = s.campaign_id), '[]'::jsonb)) END
    INTO v_result;
    RETURN v_result;

  ELSIF p_action IN ('campaign_values', 'campaign_detail') THEN
    IF p_action = 'campaign_values' THEN
      IF jsonb_typeof(v_payload->'values') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'values') > 2000 THEN
        RAISE EXCEPTION 'find_data_sources:invalid_values';
      END IF;
    END IF;
    WITH wanted AS MATERIALIZED (
      SELECT DISTINCT w.kind AS value_kind, w.value AS raw_value,
        private.aka_agent_find_data_value_key(w.kind, w.value) AS value_key
      FROM jsonb_to_recordset(CASE WHEN p_action = 'campaign_values' THEN v_payload->'values'
        ELSE jsonb_build_array(jsonb_build_object('kind', v_payload->>'kind', 'value', v_payload->>'value')) END) AS w(kind text, value text)
      WHERE w.kind IN ('phone', 'uid', 'zalo_group', 'post_link', 'facebook_group')
    ), hits AS MATERIALIZED (
      SELECT w.value_kind, w.raw_value, s.id AS source_id, s.last_found_at
      FROM wanted w
      JOIN private.auto_find_data_value_sources vs ON vs.campaign_id = v_campaign.id
        AND vs.value_kind = w.value_kind AND vs.value_key = w.value_key
      JOIN private.auto_find_data_sources s ON s.id = vs.source_id
    )
    SELECT CASE WHEN p_action = 'campaign_values' THEN jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('kind', agg.value_kind, 'value', agg.raw_value, 'total', agg.total,
          'latest', private.aka_agent_find_data_source_json(ls, v_campaign.name, v_include)))
        FROM (SELECT h.value_kind, h.raw_value, count(*) AS total,
                (array_agg(h.source_id ORDER BY h.last_found_at DESC, h.source_id DESC))[1] AS latest_id
              FROM hits h GROUP BY h.value_kind, h.raw_value) agg
        JOIN private.auto_find_data_sources ls ON ls.id = agg.latest_id), '[]'::jsonb))
      ELSE jsonb_build_object('sources', COALESCE((
        SELECT jsonb_agg(private.aka_agent_find_data_source_json(s, v_campaign.name, true) ORDER BY s.last_found_at DESC, s.id DESC)
        FROM (SELECT DISTINCT source_id FROM hits) h
        JOIN private.auto_find_data_sources s ON s.id = h.source_id), '[]'::jsonb)) END
    INTO v_result;
    RETURN v_result;
  END IF;

  RAISE EXCEPTION 'find_data_sources:unknown_action';
END
$function$;

-- Phiên Desktop: nhân viên / tổ chức lấy từ phiên.
CREATE FUNCTION public.aka_agent_find_data_sources(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '5s'
SET statement_timeout TO '20s'
AS $function$
DECLARE
  v_staff bigint;
  v_org bigint;
BEGIN
  SELECT ctx.staff_id, ctx.organization_id INTO v_staff, v_org FROM private.aka_agent_desktop_data_context() AS ctx LIMIT 1;
  IF v_staff IS NULL OR v_staff <= 0 OR v_org IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'find_data_sources:identity_required';
  END IF;
  RETURN private.aka_agent_find_data_sources_core(v_staff, v_org, p_action, p_payload, true);
END
$function$;

-- API Web: chỉ đọc (members, member_detail, campaign_values, campaign_detail).
CREATE FUNCTION public.aka_agent_control_find_data_sources(p_staff_id bigint, p_organization_id bigint, p_action text,
  p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET statement_timeout TO '20s'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_staff s WHERE s.id = p_staff_id AND s.organization_id = p_organization_id) THEN
    RAISE EXCEPTION 'find_data_sources:identity_required';
  END IF;
  RETURN private.aka_agent_find_data_sources_core(p_staff_id, p_organization_id, p_action, p_payload, false);
END
$function$;

-- Dọn bộ nhớ bài đã đọc quá 30 ngày (nguồn thì giữ mãi).
CREATE FUNCTION private.aka_agent_find_data_seen_cleanup()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM private.auto_find_data_seen_posts sp
  WHERE sp.ctid IN (SELECT ctid FROM private.auto_find_data_seen_posts
    WHERE last_seen_at < now() - interval '30 days' LIMIT 50000);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Quyền
-- ---------------------------------------------------------------------------------------------------------------------

DO $grants$
DECLARE
  f regprocedure;
  v_n integer := 0;
BEGIN
  -- Đúng tên các hàm của V755 (private.aka_agent_find_data_match_key... của V610 / V614 giữ nguyên quyền).
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE (n.nspname = 'private' AND p.proname IN ('aka_agent_find_data_link_key', 'aka_agent_find_data_value_key',
                    'aka_agent_find_data_contact_value', 'aka_agent_find_data_source_json', 'aka_agent_find_data_sources_core',
                    'aka_agent_find_data_seen_cleanup'))
              OR (n.nspname = 'public' AND p.proname IN ('aka_agent_find_data_sources', 'aka_agent_control_find_data_sources')) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop', f);
    v_n := v_n + 1;
  END LOOP;
  IF v_n <> 8 THEN
    RAISE EXCEPTION 'v755 grants: expected 8 functions, found %', v_n;
  END IF;
END
$grants$;
GRANT EXECUTE ON FUNCTION public.aka_agent_find_data_sources(text, jsonb) TO aka_agent_desktop;
GRANT EXECUTE ON FUNCTION public.aka_agent_control_find_data_sources(bigint, bigint, text, jsonb) TO service_role;

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-find-data-seen-cleanup') THEN
      PERFORM cron.schedule('aka-agent-find-data-seen-cleanup', '23 19 * * *', 'SELECT private.aka_agent_find_data_seen_cleanup();');
    END IF;
  END IF;
END
$cron$;

DO $postflight$
BEGIN
  IF has_function_privilege('anon', 'public.aka_agent_find_data_sources(text, jsonb)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.aka_agent_find_data_sources(text, jsonb)', 'EXECUTE')
    OR has_function_privilege('service_role', 'public.aka_agent_find_data_sources(text, jsonb)', 'EXECUTE')
    OR NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_find_data_sources(text, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'v755 postflight: wrong EXECUTE on aka_agent_find_data_sources';
  END IF;
  IF has_function_privilege('anon', 'public.aka_agent_control_find_data_sources(bigint, bigint, text, jsonb)', 'EXECUTE')
    OR has_function_privilege('aka_agent_desktop', 'public.aka_agent_control_find_data_sources(bigint, bigint, text, jsonb)', 'EXECUTE')
    OR NOT has_function_privilege('service_role', 'public.aka_agent_control_find_data_sources(bigint, bigint, text, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'v755 postflight: wrong EXECUTE on aka_agent_control_find_data_sources';
  END IF;
  IF has_table_privilege('service_role', 'private.auto_find_data_sources', 'SELECT')
    OR has_table_privilege('aka_agent_desktop', 'private.auto_find_data_sources', 'SELECT')
    OR has_table_privilege('anon', 'private.auto_find_data_seen_posts', 'SELECT') THEN
    RAISE EXCEPTION 'v755 postflight: tables must not be readable directly';
  END IF;
END
$postflight$;

COMMIT;
