-- V785 (14/12/2026): sắp xếp danh sách chiến dịch Desktop + "Hoạt động gần nhất" của tài khoản (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md).
--   * p_filters.sort = { by: default | created | last_run | updated | schedule | name, dir: desc | asc } chọn thứ tự trang; ô Thời gian lọc theo cột đang sắp.
--   * Có gửi sort thì kết quả thêm `sort` và `accountActivity` [{ accountId, lastRunAt }].
--   * Không gửi sort (mọi bản app cũ) thì kết quả giống hệt bản cũ từng byte. Quyền, chủ, thuộc tính, cấu hình giữ nguyên.
-- Chỉ thay thân public.aka_agent_desktop_campaign_page (md5 pg_get_functiondef 3a16a880e5906c7d4a55b19f8b4c13c7 → ad2f8b2910cf4265812bb11f1d68e6ea).
-- Sinh bằng: node scripts/build-v785-sql.cjs   Kiểm: LC_ALL=C node scripts/campaign-list-sort-v785-smoke.cjs
-- Gỡ: migrations/rollback_v785_desktop_campaign_page_sort.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc (anh chốt 03/12/2026).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v785\_%') THEN
      RAISE EXCEPTION 'V785 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_desktop_campaign_page(bigint,bigint,text,text,jsonb,jsonb,integer,jsonb,bigint,boolean,bigint,bigint[])');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '3a16a880e5906c7d4a55b19f8b4c13c7' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_desktop_campaign_page(bigint,bigint,text,text,jsonb,jsonb,integer,jsonb,bigint,boolean,bigint,bigint[]) khác bản đã đọc 14/12/2026, dừng (md5 %, cần 3a16a880e5906c7d4a55b19f8b4c13c7)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proparallel, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proparallel IS DISTINCT FROM 'u' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[]
     OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của aka_agent_desktop_campaign_page khác bản đã đọc 14/12/2026: %', row_to_json(p);
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.aka_agent_desktop_campaign_page(p_staff_id bigint, p_organization_id bigint, p_auth_username text, p_auth_password text, p_access jsonb, p_filters jsonb DEFAULT '{}'::jsonb, p_page integer DEFAULT 1, p_drafts jsonb DEFAULT '[]'::jsonb, p_selected_id bigint DEFAULT NULL::bigint, p_selection boolean DEFAULT false, p_after_id bigint DEFAULT 0, p_ids bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET statement_timeout TO '60s'
AS $function$
DECLARE
  v_result jsonb;
  v_visibility jsonb;
  v_apply_visibility boolean := coalesce((p_filters->>'applyDisplaySettings')::boolean,false);
  v_search text := lower(translate(regexp_replace(normalize(coalesce(p_filters->>'search', ''), NFD), U&'[\0300-\036f]', '', 'g'), 'Đđ', 'Dd'));
  -- cách sắp do app gửi (p_filters.sort). Không gửi hoặc giá trị lạ = 'default' = thứ tự cũ.
  v_sort_by text := CASE WHEN p_filters->'sort'->>'by' IN ('created','last_run','updated','schedule','name') THEN p_filters->'sort'->>'by' ELSE 'default' END;
  v_sort_asc boolean := coalesce(p_filters->'sort'->>'dir', '') = 'asc';
  v_time_sort boolean := v_sort_by IN ('created','last_run','updated','schedule');
BEGIN
  PERFORM public.auto_assert_automation_identity(p_staff_id,p_organization_id,p_auth_username,p_auth_password);
  IF p_staff_id IS NULL OR p_organization_id IS NULL OR p_access IS NULL THEN
    RAISE EXCEPTION 'Missing campaign scope';
  END IF;
  IF p_page < 1 OR p_page > 100000 OR jsonb_array_length(p_drafts) > 10000 OR coalesce(cardinality(p_ids),0) > 500 THEN
    RAISE EXCEPTION 'Invalid campaign page';
  END IF;

  IF v_apply_visibility THEN
    v_visibility:=private.aka_agent_campaign_visibility_snapshot(p_staff_id,p_organization_id);
  END IF;
  -- Materialize only narrow sort/filter keys. Content, log, images and settings
  -- are never read. Null filters and explicit empty arrays remain distinct.
  WITH scoped AS NOT MATERIALIZED (
    SELECT c.id, c.status, c.name, c.account_id, c.secondary_account_id, c.action_id, a.flatform_type, ca.name AS action_name, coalesce(CASE WHEN ca.is_active=true AND ca.is_delete=false THEN nullif(lower(btrim(ca.flatform_type)),'') END,lower(btrim(a.flatform_type))) AS filter_platform, CASE v_sort_by WHEN 'created' THEN c.created_at WHEN 'last_run' THEN c.last_run_at WHEN 'updated' THEN c.updated_at ELSE c.schedule END AS filter_time,
      c.schedule AS send_time,
      CASE WHEN c.status IN ('tạm dừng', 'hoàn thành') THEN coalesce(c.last_run_at, c.schedule)
        ELSE c.schedule END AS sort_time,
      CASE c.status WHEN 'đang chạy' THEN 0 WHEN 'chờ xử lý' THEN 1 WHEN 'tạm dừng' THEN 2 WHEN 'hoàn thành' THEN 3 ELSE 99 END AS rank
    FROM public.auto_campaigns c
    LEFT JOIN public.auto_campaign_actions ca ON ca.id=c.action_id
    JOIN public.auto_accounts a ON a.id = c.account_id
      AND a.staff_id = p_staff_id AND a.organization_id = p_organization_id
    WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND c.is_delete = false
      AND coalesce((p_access->>CASE
        WHEN c.action_id IN ('sms_send','voice_call') THEN 'sms'
        WHEN c.action_id='email_send' THEN 'email'
        WHEN c.action_id = ANY(ARRAY['zalo_message_phone','zalo_message_friend','zalo_message_birthday','zalo_message_group_member','zalo_message_group_realtime','zalo_message_remarketing_customer','zalo_message_friend_recommendation','zalo_message_group','zalo_add_group_member','zalo_join_group_link','zalo_cancel_sent_friend_request']) THEN 'zalo'
        WHEN c.action_id IN ('facebook_page_post','facebook_page_to_message') THEN 'facebookFanpage'
        ELSE 'facebookCore' END)::boolean,false)
      AND (a.flatform_type<>'zalo' OR coalesce((p_access->>CASE WHEN a.is_zalo_show_web IS TRUE THEN 'web' WHEN a.is_zalo_server IS TRUE THEN 'server' ELSE 'qr' END)::boolean,false))
  ), filtered AS NOT MATERIALIZED (
    SELECT id, status, rank, sort_time, filter_time AS s_time, CASE WHEN v_sort_by = 'name' THEN lower(translate(regexp_replace(normalize(coalesce(s.name, ''), NFD), U&'[\0300-\036f]', '', 'g'), 'Đđ', 'Dd')) END AS s_name FROM scoped s
    WHERE (NOT v_apply_visibility OR NOT (coalesce(v_visibility->'hiddenActionIds','[]'::jsonb) ? s.action_id))
      AND (NOT p_filters ? 'platforms' OR p_filters->'platforms' ? CASE WHEN s.filter_platform LIKE '%facebook%' OR s.filter_platform='fb' THEN 'facebook' WHEN s.filter_platform LIKE '%zalo%' THEN 'zalo' WHEN s.filter_platform LIKE '%sms%' THEN 'sms' ELSE s.filter_platform END)
      AND (NOT p_filters ? 'statuses' OR p_filters->'statuses' ? s.status)
      AND (NOT p_filters ? 'actionIds' OR p_filters->'actionIds' ? s.action_id)
      AND (NOT p_filters ? 'accountIds' OR p_filters->'accountIds' @> to_jsonb(s.account_id) OR p_filters->'accountIds' @> to_jsonb(s.secondary_account_id))
      AND (NOT p_filters ? 'filterAccountId' OR (p_filters->>'filterAccountId')::bigint IN (s.account_id,s.secondary_account_id))
      AND (p_filters->>'dateFrom' IS NULL OR s.filter_time >= ((p_filters->>'dateFrom')::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
      -- Desktop's legacy dateTo includes the following calendar day (drafts use the same rule).
      AND (p_filters->>'dateTo' IS NULL OR s.filter_time < (((p_filters->>'dateTo')::date + 2)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
      AND (btrim(v_search) = '' OR strpos(lower(translate(regexp_replace(normalize(coalesce(s.name, ''), NFD), U&'[\0300-\036f]', '', 'g'), 'Đđ', 'Dd')), btrim(v_search)) > 0)
      AND (p_ids IS NULL OR s.id = ANY(p_ids))
  ), selections AS (
    SELECT id, status FROM filtered WHERE p_selection AND id > p_after_id ORDER BY id LIMIT 500
  ), combined AS MATERIALIZED (
    SELECT 'campaign'::text AS kind, id::text AS key, id, rank, sort_time, s_time, s_name FROM filtered WHERE NOT p_selection
    UNION ALL
    -- Draft anchors are untrusted layout hints only. They never read or grant
    -- access to a draft; actual drafts remain under their authenticated API.
    SELECT 'draft', value->>'id', NULL::bigint, 1, (value->>'schedule')::timestamptz,
      -- nháp không có ngày tạo / lần chạy riêng: Ngày tạo và Ngày cập nhật theo giờ lưu nháp, Ngày chạy thì đứng cuối.
      CASE v_sort_by WHEN 'created' THEN (value->>'updatedAt')::timestamptz WHEN 'updated' THEN (value->>'updatedAt')::timestamptz
        WHEN 'schedule' THEN (value->>'schedule')::timestamptz END,
      CASE WHEN v_sort_by = 'name' AND nullif(btrim(value->>'name'), '') IS NOT NULL THEN lower(translate(regexp_replace(normalize(value->>'name', NFD), U&'[\0300-\036f]', '', 'g'), 'Đđ', 'Dd')) END
    FROM jsonb_array_elements(p_drafts) WHERE NOT p_selection
      AND (NOT v_apply_visibility OR NOT (coalesce(v_visibility->'hiddenActionIds','[]'::jsonb) ? coalesce(value->>'actionId','')))
  ), totals AS (
    SELECT count(*) AS total, count(*) FILTER (WHERE kind = 'campaign') AS campaign_total FROM combined
  ), bounds AS (
    SELECT *, least(p_page, greatest(1, ceil(total / 100.0)::integer)) AS page FROM totals
  ), page_keys AS MATERIALIZED (
    SELECT * FROM combined
    ORDER BY CASE WHEN v_sort_by = 'default' THEN rank END, CASE WHEN v_sort_by = 'default' THEN sort_time END DESC NULLS LAST, CASE WHEN v_time_sort AND NOT v_sort_asc THEN s_time END DESC NULLS LAST, CASE WHEN v_time_sort AND v_sort_asc THEN s_time END ASC NULLS LAST, CASE WHEN v_sort_by = 'name' AND NOT v_sort_asc THEN s_name END COLLATE "C" DESC NULLS LAST, CASE WHEN v_sort_by = 'name' AND v_sort_asc THEN s_name END COLLATE "C" ASC NULLS LAST, kind, id DESC, key ASC
    LIMIT 100 OFFSET (SELECT (page - 1) * 100 FROM bounds)
  )
  SELECT CASE WHEN p_selection THEN jsonb_build_object('items', coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM selections s), '[]'))
    ELSE jsonb_build_object(
      'ids', coalesce((SELECT jsonb_agg(id) FROM page_keys WHERE kind='campaign'), '[]'),
      'selectedId', (SELECT id FROM scoped WHERE id=p_selected_id),
      'configVersion', (SELECT jsonb_build_object('id',c.id,'version',public.aka_agent_desktop_campaign_config_version(c))
        FROM public.auto_campaigns c WHERE c.id=p_selected_id AND c.id IN (SELECT id FROM scoped)),
      'order', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'id', key) ORDER BY CASE WHEN v_sort_by = 'default' THEN rank END, CASE WHEN v_sort_by = 'default' THEN sort_time END DESC NULLS LAST, CASE WHEN v_time_sort AND NOT v_sort_asc THEN s_time END DESC NULLS LAST, CASE WHEN v_time_sort AND v_sort_asc THEN s_time END ASC NULLS LAST, CASE WHEN v_sort_by = 'name' AND NOT v_sort_asc THEN s_name END COLLATE "C" DESC NULLS LAST, CASE WHEN v_sort_by = 'name' AND v_sort_asc THEN s_name END COLLATE "C" ASC NULLS LAST, kind, id DESC, key ASC) FROM page_keys), '[]'),
      'runningCampaigns', coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'accountId',account_id,'name',name) ORDER BY id DESC) FROM scoped WHERE status='đang chạy'),'[]'),
      'extraAccounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'name',a.name) ORDER BY a.id) FROM public.auto_accounts a WHERE (a.id IN (SELECT secondary_account_id FROM scoped) OR (a.is_delete=true AND a.id IN (SELECT account_id FROM scoped))) AND a.staff_id=p_staff_id AND a.organization_id=p_organization_id),'[]'),
      'actionOptions', coalesce((SELECT jsonb_agg(o ORDER BY o.id) FROM (SELECT DISTINCT action_id AS id,coalesce(action_name,action_id) AS name,flatform_type AS platform FROM scoped WHERE NOT v_apply_visibility OR NOT (coalesce(v_visibility->'hiddenActionIds','[]'::jsonb) ? action_id)) o),'[]'),
      'total', b.total, 'campaignTotal', b.campaign_total, 'page', b.page, 'pageSize', 100
    ) END INTO v_result FROM bounds b;
  -- app mới luôn gửi sort. Trả lại cách sắp đã áp (app biết DB đã hỗ trợ) và lần chạy chiến dịch gần nhất của từng tài khoản chính
  -- (chiến dịch chưa xoá; không tính lần chạy bằng vai tài khoản phụ). Không gửi sort thì kết quả giữ nguyên như bản cũ.
  IF NOT p_selection AND p_filters ? 'sort' THEN
    v_result := v_result || jsonb_build_object(
      'sort', jsonb_build_object('by', v_sort_by, 'dir', CASE WHEN v_sort_by <> 'default' AND v_sort_asc THEN 'asc' ELSE 'desc' END),
      'accountActivity', coalesce((SELECT jsonb_agg(jsonb_build_object('accountId', x.account_id, 'lastRunAt', x.last_run_at) ORDER BY x.account_id)
        FROM (SELECT c.account_id, max(c.last_run_at) AS last_run_at
          FROM public.auto_campaigns c
          JOIN public.auto_accounts a ON a.id = c.account_id AND a.staff_id = p_staff_id AND a.organization_id = p_organization_id
          WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND c.is_delete = false AND c.last_run_at IS NOT NULL
          GROUP BY c.account_id) x), '[]'::jsonb));
  END IF;
  IF v_apply_visibility THEN v_result:=v_result||jsonb_build_object('displaySettings',v_visibility); END IF;
  RETURN v_result;
END;
$function$
;

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_desktop_campaign_page(bigint,bigint,text,text,jsonb,jsonb,integer,jsonb,bigint,boolean,bigint,bigint[])');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'ad2f8b2910cf4265812bb11f1d68e6ea' THEN
    RAISE EXCEPTION 'Thân trang chiến dịch mới không như bản sinh (md5 %, cần ad2f8b2910cf4265812bb11f1d68e6ea)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proparallel, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proparallel IS DISTINCT FROM 'u' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public', 'statement_timeout=60s']::text[]
     OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của aka_agent_desktop_campaign_page khác bản đã đọc 14/12/2026: %', row_to_json(p);
  END IF;
END $post$;

COMMIT;
