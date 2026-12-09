-- V748: Đăng tin BĐS, đợt 4 "Copy từ nguồn" (docs/BDS_LISTING_POST_DOT4.md).
-- Bảng nguồn (link danh sách tin của khách + cài đặt + lịch lấy tin) và sổ tin đã lấy (không lấy trùng, giữ 180 ngày; cũng là hàng chờ duyệt).
-- Hàm mới public.aka_agent_listing_source_v1 (chỉ aka_agent_desktop, theo phiên). Không sửa hàm / bảng của V738.
-- Có DDL (bảng, hàm): PostgREST nạp lại schema, apply ngoài giờ làm việc.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('private.auto_listing_posts') IS NULL OR to_regprocedure('public.aka_agent_listing_post_v1(text,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'V748: chưa có V738 (auto_listing_posts / aka_agent_listing_post_v1)';
  END IF;
  IF to_regclass('private.auto_listing_sources') IS NOT NULL OR to_regclass('private.auto_listing_source_items') IS NOT NULL
     OR to_regprocedure('public.aka_agent_listing_source_v1(text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'V748: đã có bảng / hàm nguồn, không chạy lại';
  END IF;
  IF to_regprocedure('private.aka_agent_staff_scope_for_request()') IS NULL THEN
    RAISE EXCEPTION 'V748: thiếu private.aka_agent_staff_scope_for_request()';
  END IF;
END $pre$;

-- Nguồn: mỗi lần lưu form "Copy từ nguồn" một dòng; các chiến dịch đăng tin của nguồn mang cùng group_id (extra_settings.listingPost.groupId).
CREATE TABLE private.auto_listing_sources (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  group_id uuid NOT NULL UNIQUE,
  request_id uuid NOT NULL,
  url text NOT NULL CHECK (length(url) BETWEEN 10 AND 1000 AND url ~ '^https?://'),
  source_site text NOT NULL CHECK (source_site IN ('batdongsan', 'nhatot', 'cafeland', 'alonhadat', 'muaban', 'guland')),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object' AND octet_length(settings::text) <= 20000),
  is_active boolean NOT NULL DEFAULT true,
  is_delete boolean NOT NULL DEFAULT false,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_result jsonb CHECK (last_result IS NULL OR (jsonb_typeof(last_result) = 'object' AND octet_length(last_result::text) <= 4000)),
  rotation jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rotation) = 'object'),
  run_token uuid,
  run_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (staff_id, request_id)
);
CREATE INDEX idx_auto_listing_sources_due ON private.auto_listing_sources (staff_id, next_run_at) WHERE is_active AND NOT is_delete;

-- Sổ tin đã lấy của nguồn (khoá "<trang>:<mã tin>"): không lấy lại; dòng review là hàng chờ duyệt. Giữ 180 ngày (dọn ở run_done).
CREATE TABLE private.auto_listing_source_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id bigint NOT NULL REFERENCES private.auto_listing_sources (id) ON DELETE CASCADE,
  staff_id bigint NOT NULL,
  item_key text NOT NULL CHECK (item_key ~ '^[a-z]{3,12}:[0-9A-Za-z_-]{1,40}$'),
  item_url text NOT NULL CHECK (length(item_url) BETWEEN 10 AND 1000 AND item_url ~ '^https?://'),
  status text NOT NULL CHECK (status IN ('review', 'queued', 'approved', 'rejected', 'skipped', 'old')),
  reason text CHECK (reason IS NULL OR length(reason) <= 500),
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 300),
  listing_post_id bigint,
  targets jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(targets) = 'array' AND jsonb_array_length(targets) <= 20),
  site_issues jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(site_issues) = 'object' AND octet_length(site_issues::text) <= 4000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (source_id, item_key)
);
CREATE INDEX idx_auto_listing_source_items_source ON private.auto_listing_source_items (source_id, status, id DESC);
CREATE INDEX idx_auto_listing_source_items_created ON private.auto_listing_source_items (source_id, created_at);

ALTER TABLE private.auto_listing_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_listing_source_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.auto_listing_sources, private.auto_listing_source_items FROM PUBLIC;

-- Lần lấy tin kế tiếp: giờ đầu tiên trong danh sách "HH:MM" (giờ Việt Nam) sau p_from.
CREATE FUNCTION private.aka_agent_listing_source_next(p_times jsonb, p_from timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
  SELECT min(c) FROM (
    SELECT ((((p_from AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + d) + t::time) AT TIME ZONE 'Asia/Ho_Chi_Minh') AS c
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_times) = 'array' THEN p_times ELSE '[]'::jsonb END) t, generate_series(0, 1) d
    WHERE t ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  ) x WHERE c > p_from
$fn$;

-- Cài đặt hợp lệ (luật như src/shared/listingSource.ts normalizeListingSourceSettings; cài đặt đăng từng trang do app kiểm).
CREATE FUNCTION private.aka_agent_listing_source_settings_ok(p jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $fn$
DECLARE
  v_per_run int;
  v_per_day int;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR octet_length(p::text) > 20000 THEN RETURN false; END IF;
  IF p->'committed' IS DISTINCT FROM 'true'::jsonb OR coalesce(p->>'mode', '') NOT IN ('review', 'auto') THEN RETURN false; END IF;
  IF jsonb_typeof(p->'times') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'times') NOT BETWEEN 1 AND 6
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p->'times') t WHERE jsonb_typeof(t) <> 'string' OR NOT (t #>> '{}') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(p->'targets') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'targets') NOT BETWEEN 1 AND 12
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p->'targets') t
       WHERE jsonb_typeof(t) <> 'object' OR coalesce(t->>'site', '') NOT IN ('batdongsan', 'nhatot', 'cafeland', 'alonhadat', 'muaban', 'guland')
         OR jsonb_typeof(t->'accountId') <> 'number' OR (t->>'accountId')::numeric <= 0) THEN
    RETURN false;
  END IF;
  BEGIN
    v_per_run := (p->>'perRun')::int;
    v_per_day := (p->>'perDay')::int;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
  END;
  RETURN v_per_run BETWEEN 1 AND 20 AND v_per_day BETWEEN 1 AND 50 AND v_per_run <= v_per_day;
END
$fn$;

CREATE FUNCTION private.aka_agent_listing_source_json(s private.auto_listing_sources)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
  SELECT jsonb_build_object('id', s.id, 'groupId', s.group_id, 'settings', s.settings, 'active', s.is_active, 'nextRunAt', s.next_run_at,
    'lastRunAt', s.last_run_at, 'lastResult', s.last_result, 'rotation', s.rotation, 'createdAt', s.created_at,
    'todayTaken', (SELECT count(*) FROM private.auto_listing_source_items i WHERE i.source_id = s.id AND i.status IN ('review', 'queued', 'approved')
      AND i.created_at >= (((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')))
$fn$;

CREATE FUNCTION private.aka_agent_listing_source_item_json(i private.auto_listing_source_items)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
  SELECT jsonb_build_object('id', i.id, 'sourceId', i.source_id, 'key', i.item_key, 'url', i.item_url, 'status', i.status, 'reason', i.reason,
    'title', i.title, 'listingPostId', i.listing_post_id, 'targets', i.targets, 'siteIssues', i.site_issues, 'createdAt', i.created_at)
$fn$;

REVOKE ALL ON FUNCTION private.aka_agent_listing_source_next(jsonb, timestamptz), private.aka_agent_listing_source_settings_ok(jsonb),
  private.aka_agent_listing_source_json(private.auto_listing_sources), private.aka_agent_listing_source_item_json(private.auto_listing_source_items) FROM PUBLIC;

CREATE FUNCTION public.aka_agent_listing_source_v1(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '15s' AS $fn$
DECLARE
  v_staff bigint := private.aka_agent_staff_scope_for_request();
  v_org bigint;
  v_setting jsonb;
  v_enabled boolean := false;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_src private.auto_listing_sources%ROWTYPE;
  v_item private.auto_listing_source_items%ROWTYPE;
  v_id bigint;
  v_request uuid;
  v_group uuid;
  v_token uuid;
  v_url text;
  v_site text;
  v_status text;
  v_post bigint;
  v_listing jsonb;
  v_media jsonb;
  v_list jsonb;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF coalesce(v_staff, 0) <= 0 THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_no_session'; END IF;
  SELECT organization_id INTO v_org FROM public.org_staff WHERE id = v_staff AND is_active IS TRUE AND deleted_at IS NULL;
  IF v_org IS NULL THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_no_session'; END IF;
  BEGIN
    SELECT value::jsonb INTO v_setting FROM public.auto_system_settings WHERE key = 'web_post.campaigns' AND is_active IS TRUE;
  EXCEPTION WHEN invalid_text_representation THEN v_setting := NULL;
  END;
  v_enabled := coalesce(jsonb_typeof(v_setting) = 'object' AND (v_setting->>'mode' = 'all'
    OR (jsonb_typeof(v_setting->'organizationIds') = 'array' AND v_setting->'organizationIds' @> to_jsonb(v_org))), false);
  IF NOT v_enabled THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_not_enabled'; END IF;

  -- Mã nguồn của payload (id) phải thuộc nhân viên đang đăng nhập.
  IF p_action IN ('get', 'update', 'run_now', 'seen', 'item_save', 'run_done', 'items') THEN
    BEGIN
      v_id := (v_payload->>coalesce(CASE WHEN p_action IN ('seen', 'item_save', 'run_done', 'items') THEN 'sourceId' END, 'id'))::bigint;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN v_id := NULL;
    END;
    IF v_id IS NULL AND p_action = 'get' AND v_payload ? 'groupId' THEN
      BEGIN
        SELECT * INTO v_src FROM private.auto_listing_sources WHERE group_id = (v_payload->>'groupId')::uuid AND staff_id = v_staff AND NOT is_delete;
      EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
      END;
    ELSE
      SELECT * INTO v_src FROM private.auto_listing_sources WHERE id = v_id AND staff_id = v_staff AND NOT is_delete;
    END IF;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  END IF;

  IF p_action = 'save' THEN
    BEGIN
      v_request := (v_payload->>'requestId')::uuid;
      v_group := (v_payload->>'groupId')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END;
    v_url := v_payload #>> '{settings,url}';
    v_site := v_payload #>> '{settings,site}';
    IF v_request IS NULL OR v_group IS NULL OR v_url IS NULL OR length(v_url) NOT BETWEEN 10 AND 1000 OR v_url !~ '^https?://'
       OR coalesce(v_site, '') NOT IN ('batdongsan', 'nhatot', 'cafeland', 'alonhadat', 'muaban', 'guland')
       OR NOT private.aka_agent_listing_source_settings_ok(v_payload->'settings') THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    -- Bấm Lưu lại sau khi lưu dở: cùng mã yêu cầu thì trả nguồn đã tạo.
    SELECT * INTO v_src FROM private.auto_listing_sources WHERE staff_id = v_staff AND (request_id = v_request OR group_id = v_group) AND NOT is_delete;
    IF FOUND THEN RETURN jsonb_build_object('ok', true, 'existing', true, 'source', private.aka_agent_listing_source_json(v_src)); END IF;
    -- Lượt đầu chạy ngay sau khi lưu (lấy tin của hôm nay), sau đó theo giờ đã chọn.
    INSERT INTO private.auto_listing_sources (organization_id, staff_id, group_id, request_id, url, source_site, settings, next_run_at)
    VALUES (v_org, v_staff, v_group, v_request, v_url, v_site, v_payload->'settings', v_now)
    RETURNING * INTO v_src;
    RETURN jsonb_build_object('ok', true, 'existing', false, 'source', private.aka_agent_listing_source_json(v_src));
  END IF;

  IF p_action = 'get' THEN
    RETURN jsonb_build_object('ok', true, 'source', private.aka_agent_listing_source_json(v_src));
  END IF;

  IF p_action = 'update' THEN
    -- Đổi cách lấy / giới hạn / giờ (không đổi link, tài khoản: chiến dịch của nguồn tạo lúc lưu), bật / tạm dừng.
    IF v_payload ? 'settings' THEN
      IF NOT private.aka_agent_listing_source_settings_ok(v_payload->'settings')
         OR v_payload #>> '{settings,url}' IS DISTINCT FROM v_src.url OR v_payload #>> '{settings,site}' IS DISTINCT FROM v_src.source_site
         OR v_payload #> '{settings,targets}' IS DISTINCT FROM v_src.settings->'targets' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
      END IF;
      UPDATE private.auto_listing_sources SET settings = v_payload->'settings',
        next_run_at = CASE WHEN v_payload #> '{settings,times}' IS DISTINCT FROM settings->'times'
          THEN private.aka_agent_listing_source_next(v_payload #> '{settings,times}', v_now) ELSE next_run_at END,
        updated_at = v_now
      WHERE id = v_src.id RETURNING * INTO v_src;
    END IF;
    IF jsonb_typeof(v_payload->'active') = 'boolean' AND (v_payload->>'active')::boolean IS DISTINCT FROM v_src.is_active THEN
      UPDATE private.auto_listing_sources SET is_active = (v_payload->>'active')::boolean,
        next_run_at = CASE WHEN (v_payload->>'active')::boolean THEN private.aka_agent_listing_source_next(settings->'times', v_now) ELSE next_run_at END,
        updated_at = v_now
      WHERE id = v_src.id RETURNING * INTO v_src;
    END IF;
    RETURN jsonb_build_object('ok', true, 'source', private.aka_agent_listing_source_json(v_src));
  END IF;

  IF p_action = 'run_now' THEN
    IF NOT v_src.is_active THEN RETURN jsonb_build_object('ok', false, 'reason', 'paused'); END IF;
    UPDATE private.auto_listing_sources SET next_run_at = v_now, updated_at = v_now WHERE id = v_src.id RETURNING * INTO v_src;
    RETURN jsonb_build_object('ok', true, 'source', private.aka_agent_listing_source_json(v_src));
  END IF;

  IF p_action = 'due' THEN
    -- Nhận tối đa 2 nguồn đến giờ (giữ 20 phút: hai máy cùng nhân viên không chạy trùng); nextAt = giờ sớm nhất của các nguồn còn lại.
    WITH picked AS (
      SELECT id FROM private.auto_listing_sources
      WHERE staff_id = v_staff AND is_active AND NOT is_delete AND next_run_at <= v_now AND (run_token IS NULL OR run_until < v_now)
      ORDER BY next_run_at, id LIMIT 2 FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE private.auto_listing_sources s SET run_token = gen_random_uuid(), run_until = v_now + interval '20 minutes', updated_at = v_now
      FROM picked WHERE s.id = picked.id RETURNING s.*
    )
    SELECT coalesce(jsonb_agg(private.aka_agent_listing_source_json(c) || jsonb_build_object('runToken', c.run_token) ORDER BY c.next_run_at, c.id), '[]'::jsonb)
    INTO v_list FROM claimed c;
    RETURN jsonb_build_object('ok', true, 'items', v_list,
      'nextAt', (SELECT min(greatest(next_run_at, coalesce(run_until, next_run_at))) FROM private.auto_listing_sources
        WHERE staff_id = v_staff AND is_active AND NOT is_delete AND next_run_at IS NOT NULL));
  END IF;

  IF p_action = 'seen' THEN
    IF jsonb_typeof(v_payload->'keys') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'keys') > 200 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    RETURN jsonb_build_object('ok', true, 'keys', coalesce((SELECT jsonb_agg(i.item_key) FROM private.auto_listing_source_items i
      WHERE i.source_id = v_src.id AND i.item_key IN (SELECT jsonb_array_elements_text(v_payload->'keys'))), '[]'::jsonb));
  END IF;

  IF p_action IN ('item_save', 'run_done') THEN
    BEGIN
      v_token := (v_payload->>'runToken')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN v_token := NULL;
    END;
    IF v_token IS NULL OR v_src.run_token IS DISTINCT FROM v_token OR v_src.run_until < v_now THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'lease_lost');
    END IF;
  END IF;

  IF p_action = 'item_save' THEN
    v_status := v_payload->>'status';
    IF coalesce(v_status, '') NOT IN ('review', 'queued', 'skipped', 'old') OR coalesce(v_payload->>'key', '') !~ '^[a-z]{3,12}:[0-9A-Za-z_-]{1,40}$'
       OR coalesce(v_payload->>'url', '') !~ '^https?://' OR length(v_payload->>'url') > 1000
       OR (v_payload ? 'targets' AND jsonb_typeof(v_payload->'targets') <> 'array')
       OR (v_payload ? 'siteIssues' AND jsonb_typeof(v_payload->'siteIssues') <> 'object') THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    SELECT * INTO v_item FROM private.auto_listing_source_items WHERE source_id = v_src.id AND item_key = v_payload->>'key';
    IF FOUND THEN RETURN jsonb_build_object('ok', true, 'existing', true, 'item', private.aka_agent_listing_source_item_json(v_item)); END IF;
    IF v_status IN ('review', 'queued') THEN
      v_listing := v_payload->'listing';
      v_media := coalesce(v_payload->'media', '[]'::jsonb);
      IF jsonb_typeof(v_listing) IS DISTINCT FROM 'object' OR jsonb_typeof(v_media) IS DISTINCT FROM 'array'
         OR octet_length(v_listing::text) > 200000 OR jsonb_array_length(v_media) > 60 OR octet_length(v_media::text) > 100000 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
      END IF;
      INSERT INTO private.auto_listing_posts (organization_id, staff_id, group_id, request_id, source, source_key, listing, media, title)
      VALUES (v_org, v_staff, v_src.group_id, md5('listing-source:' || v_src.id || ':' || (v_payload->>'key'))::uuid, 'copy',
        left('source:' || v_src.id || ':' || (v_payload->>'key'), 300), v_listing, v_media, left(coalesce(v_payload->>'title', ''), 300))
      ON CONFLICT (staff_id, request_id) DO UPDATE SET updated_at = excluded.updated_at
      RETURNING id INTO v_post;
    END IF;
    INSERT INTO private.auto_listing_source_items (source_id, staff_id, item_key, item_url, status, reason, title, listing_post_id, targets, site_issues)
    VALUES (v_src.id, v_staff, v_payload->>'key', v_payload->>'url', v_status, left(nullif(v_payload->>'reason', ''), 500),
      left(coalesce(v_payload->>'title', ''), 300), v_post, coalesce(v_payload->'targets', '[]'::jsonb), coalesce(v_payload->'siteIssues', '{}'::jsonb))
    RETURNING * INTO v_item;
    IF jsonb_typeof(v_payload->'rotation') = 'object' AND octet_length((v_payload->'rotation')::text) <= 1000 THEN
      UPDATE private.auto_listing_sources SET rotation = v_payload->'rotation', updated_at = v_now WHERE id = v_src.id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'existing', false, 'item', private.aka_agent_listing_source_item_json(v_item));
  END IF;

  IF p_action = 'run_done' THEN
    UPDATE private.auto_listing_sources SET last_run_at = v_now,
      last_result = CASE WHEN jsonb_typeof(v_payload->'result') = 'object' AND octet_length((v_payload->'result')::text) <= 4000 THEN v_payload->'result' ELSE last_result END,
      next_run_at = private.aka_agent_listing_source_next(settings->'times', v_now), run_token = NULL, run_until = NULL, updated_at = v_now
    WHERE id = v_src.id RETURNING * INTO v_src;
    DELETE FROM private.auto_listing_source_items WHERE source_id = v_src.id AND created_at < v_now - interval '180 days';
    RETURN jsonb_build_object('ok', true, 'source', private.aka_agent_listing_source_json(v_src));
  END IF;

  IF p_action = 'items' THEN
    RETURN jsonb_build_object('ok', true, 'items', coalesce((SELECT jsonb_agg(private.aka_agent_listing_source_item_json(i) ORDER BY i.id DESC)
      FROM (SELECT * FROM private.auto_listing_source_items i WHERE i.source_id = v_src.id
        AND (jsonb_typeof(v_payload->'statuses') IS DISTINCT FROM 'array' OR i.status IN (SELECT jsonb_array_elements_text(v_payload->'statuses')))
        ORDER BY i.id DESC LIMIT least(greatest(coalesce((v_payload->>'limit')::int, 50), 1), 200)) i), '[]'::jsonb));
  END IF;

  IF p_action = 'item_mark' THEN
    -- Khách duyệt / bỏ tin chờ duyệt (app đã thêm dòng data vào chiến dịch trước khi đánh dấu duyệt).
    BEGIN
      v_id := (v_payload->>'itemId')::bigint;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN v_id := NULL;
    END;
    IF coalesce(v_payload->>'status', '') NOT IN ('approved', 'rejected') THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    UPDATE private.auto_listing_source_items SET status = v_payload->>'status', updated_at = v_now
    WHERE id = v_id AND staff_id = v_staff AND status = 'review'
    RETURNING * INTO v_item;
    IF NOT FOUND THEN
      SELECT * INTO v_item FROM private.auto_listing_source_items WHERE id = v_id AND staff_id = v_staff;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
      RETURN jsonb_build_object('ok', false, 'reason', 'not_review', 'item', private.aka_agent_listing_source_item_json(v_item));
    END IF;
    RETURN jsonb_build_object('ok', true, 'item', private.aka_agent_listing_source_item_json(v_item));
  END IF;

  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_action';
END
$fn$;

REVOKE ALL ON FUNCTION public.aka_agent_listing_source_v1(text, jsonb) FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE private.auto_listing_sources, private.auto_listing_source_items FROM %I', r);
      EXECUTE format('REVOKE ALL ON SEQUENCE private.auto_listing_sources_id_seq, private.auto_listing_source_items_id_seq FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_listing_source_next(jsonb, timestamptz), private.aka_agent_listing_source_settings_ok(jsonb), '
        'private.aka_agent_listing_source_json(private.auto_listing_sources), private.aka_agent_listing_source_item_json(private.auto_listing_source_items) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_listing_source_v1(text, jsonb) FROM %I', r);
    END IF;
  END LOOP;
END $grants$;
GRANT EXECUTE ON FUNCTION public.aka_agent_listing_source_v1(text, jsonb) TO aka_agent_desktop;

DO $post$
BEGIN
  IF has_function_privilege('anon', 'public.aka_agent_listing_source_v1(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_listing_source_v1(text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V748: anon / authenticated còn quyền gọi aka_agent_listing_source_v1';
  END IF;
  IF has_table_privilege('anon', 'private.auto_listing_sources', 'SELECT') OR has_table_privilege('authenticated', 'private.auto_listing_source_items', 'SELECT') THEN
    RAISE EXCEPTION 'V748: anon / authenticated còn quyền đọc bảng nguồn';
  END IF;
END $post$;

COMMIT;
