-- V786. Form "Lấy data từ chiến dịch cũ" (docs/CAMPAIGN_HISTORY_DATA_PICKER_PLAN.md).
-- Chỉ thêm hàm đọc mới, không đổi bảng / hàm cũ. Tạo hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
-- Hợp đồng: akaAgentWebApp packages/control-api/src/campaignHistoryData.ts (bản chép src/shared/campaignHistoryData.ts).
BEGIN;

DO $preflight$
BEGIN
  IF EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE (n.nspname='public' AND p.proname='aka_agent_campaign_history_v1')
       OR (n.nspname='private' AND p.proname IN ('campaign_history_rows_v1','campaign_history_read_v1')))
    OR md5(pg_get_functiondef(to_regprocedure('public.normalize_phone(text)'))) IS DISTINCT FROM 'f6ccb574895043480e6523193f7be007'
    OR md5(pg_get_functiondef(to_regprocedure('private.aka_agent_staff_scope_for_request()'))) IS DISTINCT FROM 'd417807fa9dc08cfecbd6cd0aab7df3e'
    OR md5(pg_get_functiondef(to_regprocedure('public.aka_agent_app_access_separate(bigint)'))) IS DISTINCT FROM '38a487450a871d167f9df67f9a9c393e'
    OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid=to_regclass('public.idx_campaign_details_input_data_id') AND indisvalid)
    OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid=to_regclass('public.auto_campaign_detail_zalo_engagement_pkey') AND indisvalid)
  THEN RAISE EXCEPTION 'campaign_history_preflight'; END IF;
  IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v786\_%') THEN
    RAISE EXCEPTION 'v786 đã có trong sổ migration, không chạy lại';
  END IF;
END
$preflight$;

-- Một dòng cho mỗi data của các chiến dịch đã chọn, kèm kết quả xếp theo lịch sử (mục 4.3 của phương án).
-- SQL thuần, không SET, để planner gộp vào câu gọi và dừng sớm theo LIMIT.
CREATE FUNCTION private.campaign_history_rows_v1(p_campaign_ids bigint[])
RETURNS TABLE (
  data_id bigint, campaign_id bigint, campaign_name text, campaign_kind text, campaign_created timestamptz,
  account_id bigint, name text, phone text, uid text, data_status text, result text,
  code text, code_title text, last_at timestamptz, sends bigint, last_send_id bigint
)
LANGUAGE sql STABLE
AS $fn$
  SELECT d.id, c.id, coalesce(c.name,''), c.action_id, c.created_at, c.account_id,
    coalesce(nullif(trim(d.name),''), h.hist_name, ''),
    coalesce(public.normalize_phone(coalesce(nullif(trim(d.phone),''), h.hist_phone)), ''),
    coalesce(nullif(trim(d.uid),''), h.hist_uid, ''),
    d.status,
    CASE
      WHEN d.status IN ('chờ xử lý','đang chạy') THEN 'pending'
      WHEN d.status = 'tạm dừng' THEN 'held'
      WHEN h.ok THEN 'success'
      WHEN h.last_status IS NULL THEN 'closed'
      WHEN e.error_class = 'unknown_delivery' OR lower(h.last_status) = 'chưa rõ kết quả' THEN 'unknown'
      WHEN h.last_action = 'zalo_find_phone_user' AND lower(h.last_status) = 'không tồn tại' THEN 'no_zalo'
      ELSE 'failed'
    END,
    CASE WHEN h.ok THEN '' ELSE coalesce(e.public_code,'') END,
    CASE WHEN h.ok THEN '' ELSE coalesce(e.customer_title, e.error_name, '') END,
    coalesce(h.last_at, d.date_action), coalesce(h.sends,0), h.last_send_id
  FROM public.auto_campaigns c
  JOIN public.auto_campaign_input_data d ON d.campaign_id = c.id AND d.is_delete IS NOT TRUE
  LEFT JOIN LATERAL (
    SELECT
      bool_or(x.report_group = 'success' AND x.action_code IN ('zalo_message_stranger','zalo_message_friend','zalo_add_friend','zalo_message_group')) AS ok,
      (array_agg(x.status ORDER BY x.id DESC))[1] AS last_status,
      (array_agg(x.action_code ORDER BY x.id DESC))[1] AS last_action,
      (array_agg(x.error_code ORDER BY x.id DESC))[1] AS last_error,
      max(x.created_at) AS last_at,
      count(*) FILTER (WHERE x.action_code IN ('zalo_message_stranger','zalo_message_friend','zalo_add_friend','zalo_message_group')) AS sends,
      (array_agg(x.id ORDER BY x.id DESC) FILTER (WHERE x.action_code IN ('zalo_message_stranger','zalo_message_friend','zalo_add_friend','zalo_message_group')))[1] AS last_send_id,
      (array_agg(x.data#>>'{target,uid}' ORDER BY x.id DESC) FILTER (WHERE coalesce(x.data#>>'{target,uid}','') <> ''))[1] AS hist_uid,
      (array_agg(x.data#>>'{target,phone}' ORDER BY x.id DESC) FILTER (WHERE coalesce(x.data#>>'{target,phone}','') <> ''))[1] AS hist_phone,
      (array_agg(x.data#>>'{target,displayName}' ORDER BY x.id DESC) FILTER (WHERE coalesce(x.data#>>'{target,displayName}','') <> ''))[1] AS hist_name
    FROM public.auto_campaign_details x
    WHERE x.input_data_id = d.id AND x.is_delete = false
      AND x.action_code IN ('zalo_find_phone_user','zalo_message_stranger','zalo_message_friend','zalo_add_friend','zalo_message_group')
  ) h ON true
  LEFT JOIN LATERAL (
    SELECT ae.error_class, ae.public_code, ae.customer_title, ae.error_name
    FROM public.auto_error ae WHERE ae.error_code = h.last_error LIMIT 1
  ) e ON true
  WHERE c.id = ANY(p_campaign_ids)
$fn$;

CREATE FUNCTION private.campaign_history_read_v1(p_staff_id bigint, p_organization_id bigint, p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET statement_timeout = '60s' SET jit = off
AS $fn$
DECLARE
  v_role text := current_setting('role', true);
  v_mode text := p_request->>'mode';
  v_from date;
  v_to date;
  v_kinds text[];
  v_accounts jsonb;
  v_sources bigint[];
  v_req_accounts bigint[] := ARRAY(SELECT x::bigint FROM jsonb_array_elements_text(coalesce(p_request->'accountIds','[]')) x);
  v_chosen bigint[] := ARRAY(SELECT x::bigint FROM jsonb_array_elements_text(coalesce(p_request->'campaignIds','[]')) x);
  v_camps bigint[];
  v_results text[] := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_request->'results','[]')));
  v_codes text[] := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_request->'codes','[]')));
  v_eng text[] := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_request->'engagements','[]')));
  v_search text := lower(coalesce(p_request->>'search',''));
  v_need_phone boolean := coalesce((p_request->>'requirePhone')::boolean,false);
  v_need_uid boolean := coalesce((p_request->>'requireUid')::boolean,false);
  v_customer boolean := p_request->>'groupBy' = 'customer';
  v_limit int := least(greatest(coalesce((p_request->>'limit')::int,200),20),500);
  v_cursor text := nullif(p_request->>'cursor','');
  v_cur_campaign bigint;
  v_cur_id bigint;
  v_offset int := 0;
  v_min_days int := (p_request->>'minDaysSinceLast')::int;
  v_max_sends int := (p_request->>'maxSends')::int;
  v_friend text := p_request->>'friend';
  v_now timestamptz := now();
  v_total bigint;
  v_result jsonb;
  v_want int;
  v_camp bigint;
  v_part jsonb;
  v_rows jsonb := '[]';
  v_count int := 0;
BEGIN
  IF v_role NOT IN ('aka_agent_desktop','service_role')
     OR (v_role = 'aka_agent_desktop' AND private.aka_agent_staff_scope_for_request() IS DISTINCT FROM p_staff_id)
     OR coalesce(p_staff_id,0) <= 0 OR coalesce(p_organization_id,0) <= 0
     OR NOT EXISTS (SELECT FROM public.org_staff s WHERE s.id = p_staff_id AND s.organization_id = p_organization_id) THEN
    RAISE EXCEPTION 'campaign_history_scope' USING ERRCODE = '42501';
  END IF;
  IF v_mode IS NULL OR v_mode NOT IN ('catalog','summary','page','ids') THEN
    RAISE EXCEPTION 'campaign_history_mode' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_from := (p_request->>'from')::date;
    v_to := (p_request->>'to')::date;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'campaign_history_dates' USING ERRCODE = '22023';
  END;
  IF v_from IS NULL OR v_to IS NULL OR v_to - v_from NOT BETWEEN 0 AND 119 THEN
    RAISE EXCEPTION 'campaign_history_dates' USING ERRCODE = '22023';
  END IF;
  v_kinds := ARRAY(SELECT k FROM jsonb_array_elements_text(coalesce(p_request->'kinds','[]')) k
    WHERE k IN ('zalo_message_phone','zalo_message_friend','zalo_message_group_member','zalo_message_remarketing_customer',
                'zalo_message_friend_recommendation','zalo_message_group_realtime'));
  IF cardinality(v_kinds) = 0 THEN
    v_kinds := ARRAY['zalo_message_phone','zalo_message_friend','zalo_message_group_member','zalo_message_remarketing_customer',
                     'zalo_message_friend_recommendation','zalo_message_group_realtime'];
  END IF;
  IF cardinality(v_chosen) > 200 THEN RAISE EXCEPTION 'campaign_history_campaigns' USING ERRCODE = '22023'; END IF;
  IF v_customer AND cardinality(v_req_accounts) <> 1 THEN
    RAISE EXCEPTION 'campaign_history_customer_account' USING ERRCODE = '22023';
  END IF;

  -- Tài khoản Zalo của chính nhân viên (cả tài khoản đã xoá, để đọc lại chiến dịch cũ của chúng).
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',coalesce(a.name,''),'deleted',coalesce(a.is_delete,false))
           ORDER BY coalesce(a.is_delete,false), a.id),'[]'),
         array_agg(a.id)
    INTO v_accounts, v_sources
  FROM public.auto_accounts a
  WHERE a.staff_id = p_staff_id AND a.organization_id = p_organization_id AND a.flatform_type = 'zalo'
    AND (a.is_aka_agent_enabled OR NOT public.aka_agent_app_access_separate(p_organization_id))
    AND (cardinality(v_req_accounts) = 0 OR a.id = ANY(v_req_accounts));
  IF cardinality(v_req_accounts) > 0 AND coalesce(cardinality(v_sources),0) <> cardinality(v_req_accounts) THEN
    RAISE EXCEPTION 'campaign_history_account' USING ERRCODE = '42501';
  END IF;
  v_sources := coalesce(v_sources, '{}');

  IF v_mode = 'catalog' THEN
    WITH m AS MATERIALIZED (
      SELECT c.id, c.name, c.account_id, c.action_id, c.created_at
      FROM public.auto_campaigns c
      WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND c.is_delete IS NOT TRUE
        AND c.account_id = ANY(v_sources) AND c.action_id = ANY(v_kinds)
        AND c.created_at >= v_from::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
        AND c.created_at < (v_to + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
        AND strpos(lower(coalesce(c.name,'')), lower(coalesce(p_request->>'catalogSearch',''))) > 0
    ), page AS (
      SELECT * FROM m ORDER BY created_at DESC, id DESC LIMIT 200
    )
    SELECT jsonb_build_object('accounts', v_accounts, 'campaignTotal', (SELECT count(*) FROM m),
      'campaigns', coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(p.name,''),'accountId',p.account_id,
        'kind',p.action_id,'createdAt',p.created_at,'deleted',false,
        'size',(SELECT count(*) FROM public.auto_campaign_input_data i WHERE i.campaign_id = p.id AND i.is_delete IS NOT TRUE))
        ORDER BY p.created_at DESC, p.id DESC),'[]'))
      INTO v_result FROM page p;
    RETURN v_result;
  END IF;

  -- Chiến dịch đọc: đúng các chiến dịch đã chọn (phải đều thuộc phạm vi), không chọn thì 200 chiến dịch mới nhất.
  v_camps := ARRAY(
    SELECT c.id FROM public.auto_campaigns c
    WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND c.is_delete IS NOT TRUE
      AND c.account_id = ANY(v_sources) AND c.action_id = ANY(v_kinds)
      AND c.created_at >= v_from::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
      AND c.created_at < (v_to + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
      AND (cardinality(v_chosen) = 0 OR c.id = ANY(v_chosen))
    ORDER BY c.id DESC LIMIT 200);
  IF cardinality(v_chosen) > 0 AND cardinality(v_camps) <> cardinality(v_chosen) THEN
    RAISE EXCEPTION 'campaign_history_campaign' USING ERRCODE = '42501';
  END IF;

  IF v_cursor IS NOT NULL THEN
    IF v_customer THEN
      v_offset := greatest(coalesce(v_cursor::int,0),0);
    ELSE
      v_cur_campaign := split_part(v_cursor,':',1)::bigint;
      v_cur_id := split_part(v_cursor,':',2)::bigint;
    END IF;
  END IF;

  IF v_mode = 'summary' THEN
    WITH r AS MATERIALIZED (
      SELECT x.*, ARRAY(SELECT y FROM unnest(ARRAY[
          CASE WHEN g.seen_at IS NOT NULL THEN 'seen' END,
          CASE WHEN g.responded_at IS NOT NULL THEN 'replied' END,
          CASE WHEN g.friended_at IS NOT NULL THEN 'friend_accepted' END,
          CASE WHEN g.rejected_at IS NOT NULL THEN 'friend_rejected' END]) y WHERE y IS NOT NULL) AS eng
      FROM private.campaign_history_rows_v1(v_camps) x
      LEFT JOIN public.auto_campaign_detail_zalo_engagement g ON g.campaign_detail_id = x.last_send_id
      WHERE (NOT v_need_phone OR x.phone <> '') AND (NOT v_need_uid OR x.uid <> '')
        AND (v_search = '' OR strpos(lower(x.name), v_search) > 0 OR strpos(x.phone, v_search) > 0 OR strpos(x.uid, v_search) > 0)
    ), f AS MATERIALIZED (
      SELECT * FROM r WHERE cardinality(v_eng) = 0
        OR eng && v_eng OR ('none' = ANY(v_eng) AND cardinality(eng) = 0)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM f),
      'campaigns', cardinality(v_camps),
      'results', (SELECT jsonb_object_agg(k, (SELECT count(*) FROM f WHERE f.result = k))
                  FROM unnest(ARRAY['pending','held','success','no_zalo','failed','unknown','closed']) k),
      'codes', coalesce((SELECT jsonb_agg(jsonb_build_object('code',code,'title',max_title,'count',n) ORDER BY n DESC, code)
                FROM (SELECT code, max(code_title) max_title, count(*) n FROM f
                      WHERE code <> '' AND (cardinality(v_results) = 0 OR result = ANY(v_results))
                      GROUP BY code) z), '[]'))
      INTO v_result;
    RETURN v_result;
  END IF;

  IF NOT v_customer THEN
    -- Đi lần lượt từng chiến dịch (mới trước), trong chiến dịch theo id giảm dần, dừng khi đủ trang.
    v_want := CASE WHEN v_mode = 'ids' THEN 10001 ELSE v_limit + 1 END;
    FOREACH v_camp IN ARRAY v_camps LOOP
      CONTINUE WHEN v_cur_campaign IS NOT NULL AND v_camp > v_cur_campaign;
      WITH r AS (
        SELECT x.*, ARRAY(SELECT y FROM unnest(ARRAY[
            CASE WHEN g.seen_at IS NOT NULL THEN 'seen' END,
            CASE WHEN g.responded_at IS NOT NULL THEN 'replied' END,
            CASE WHEN g.friended_at IS NOT NULL THEN 'friend_accepted' END,
            CASE WHEN g.rejected_at IS NOT NULL THEN 'friend_rejected' END]) y WHERE y IS NOT NULL) AS eng
        FROM private.campaign_history_rows_v1(ARRAY[v_camp]) x
        LEFT JOIN public.auto_campaign_detail_zalo_engagement g ON g.campaign_detail_id = x.last_send_id
        WHERE (NOT v_need_phone OR x.phone <> '') AND (NOT v_need_uid OR x.uid <> '')
          AND (v_search = '' OR strpos(lower(x.name), v_search) > 0 OR strpos(x.phone, v_search) > 0 OR strpos(x.uid, v_search) > 0)
          AND (cardinality(v_results) = 0 OR x.result = ANY(v_results))
          AND (cardinality(v_codes) = 0 OR x.code = ANY(v_codes))
          AND (v_cur_campaign IS NULL OR v_camp < v_cur_campaign OR x.data_id < v_cur_id)
      )
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'key', q.data_id::text, 'dataId', q.data_id, 'campaignId', q.campaign_id, 'campaignName', q.campaign_name,
          'campaignKind', q.campaign_kind, 'accountId', q.account_id, 'name', q.name, 'phone', q.phone, 'uid', q.uid,
          'dataStatus', q.data_status, 'result', q.result, 'code', q.code, 'codeTitle', q.code_title,
          'lastAt', q.last_at, 'engagement', to_jsonb(q.eng)) ORDER BY q.data_id DESC), '[]')
        INTO v_part
      FROM (
        SELECT * FROM r WHERE cardinality(v_eng) = 0
          OR eng && v_eng OR ('none' = ANY(v_eng) AND cardinality(eng) = 0)
        ORDER BY data_id DESC LIMIT v_want - v_count
      ) q;
      v_rows := v_rows || v_part;
      v_count := v_count + jsonb_array_length(v_part);
      EXIT WHEN v_count >= v_want;
    END LOOP;
    IF v_mode = 'ids' THEN
      RETURN jsonb_build_object('truncated', v_count > 10000,
        'rows', CASE WHEN v_count > 10000 THEN v_rows - 10000 ELSE v_rows END);
    END IF;
    IF v_count > v_limit THEN
      v_rows := v_rows - v_limit;
      RETURN jsonb_build_object('rows', v_rows,
        'cursor', (v_rows->-1->>'campaignId') || ':' || (v_rows->-1->>'dataId'));
    END IF;
    RETURN jsonb_build_object('rows', v_rows, 'cursor', NULL);
  END IF;

  -- Xem theo khách (chiến dịch khách hàng cũ): gộp theo UID trong đúng một tài khoản.
  WITH r AS MATERIALIZED (
    SELECT x.*, ARRAY(SELECT y FROM unnest(ARRAY[
        CASE WHEN g.seen_at IS NOT NULL THEN 'seen' END,
        CASE WHEN g.responded_at IS NOT NULL THEN 'replied' END,
        CASE WHEN g.friended_at IS NOT NULL THEN 'friend_accepted' END,
        CASE WHEN g.rejected_at IS NOT NULL THEN 'friend_rejected' END]) y WHERE y IS NOT NULL) AS eng
    FROM private.campaign_history_rows_v1(v_camps) x
    LEFT JOIN public.auto_campaign_detail_zalo_engagement g ON g.campaign_detail_id = x.last_send_id
    WHERE x.uid <> '' AND (NOT v_need_phone OR x.phone <> '')
      AND (v_search = '' OR strpos(lower(x.name), v_search) > 0 OR strpos(x.phone, v_search) > 0 OR strpos(x.uid, v_search) > 0)
      AND (cardinality(v_results) = 0 OR x.result = ANY(v_results))
      AND (cardinality(v_codes) = 0 OR x.code = ANY(v_codes))
  ), f AS MATERIALIZED (
    SELECT * FROM r WHERE cardinality(v_eng) = 0
      OR eng && v_eng OR ('none' = ANY(v_eng) AND cardinality(eng) = 0)
  ), grouped AS MATERIALIZED (
    SELECT f.uid,
      (array_agg(f.data_id ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS data_id,
      (array_agg(f.campaign_id ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS campaign_id,
      (array_agg(f.campaign_name ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS campaign_name,
      (array_agg(f.campaign_kind ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS campaign_kind,
      (array_agg(f.account_id ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS account_id,
      coalesce((array_agg(f.name ORDER BY f.last_at DESC NULLS LAST) FILTER (WHERE f.name <> ''))[1],'') AS name,
      coalesce((array_agg(f.phone ORDER BY f.last_at DESC NULLS LAST) FILTER (WHERE f.phone <> ''))[1],'') AS phone,
      (array_agg(f.data_status ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS data_status,
      (array_agg(f.result ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS result,
      (array_agg(f.code ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS code,
      (array_agg(f.code_title ORDER BY f.last_at DESC NULLS LAST, f.data_id DESC))[1] AS code_title,
      max(f.last_at) AS last_at,
      sum(f.sends) AS sends,
      count(DISTINCT f.campaign_id) AS campaign_count,
      ARRAY(SELECT DISTINCT e FROM f f2, unnest(f2.eng) e WHERE f2.uid = f.uid ORDER BY e) AS eng,
      array_agg(f.data_id ORDER BY f.data_id) AS data_ids
    FROM f GROUP BY f.uid
  ), cust AS MATERIALIZED (
    SELECT gq.*, zu.is_fr
    FROM grouped gq
    LEFT JOIN LATERAL (
      SELECT z.is_fr FROM public.zalo_users z WHERE z.account_id = v_sources[1] AND z.zalo_uid = gq.uid LIMIT 1
    ) zu ON true
    WHERE (v_min_days IS NULL OR gq.last_at IS NULL OR gq.last_at <= v_now - make_interval(days => v_min_days))
      AND (v_max_sends IS NULL OR gq.sends <= v_max_sends)
      AND (v_friend IS NULL OR (v_friend = 'yes' AND zu.is_fr IS TRUE) OR (v_friend = 'no' AND zu.is_fr IS NOT TRUE))
  ), numbered AS (
    SELECT c.*, row_number() OVER (ORDER BY c.last_at DESC NULLS LAST, c.uid) rn FROM cust c
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM numbered),
    CASE WHEN v_mode = 'ids' THEN 'truncated' ELSE 'cursor' END,
    CASE WHEN v_mode = 'ids' THEN to_jsonb((SELECT count(*) FROM numbered) > 10000)
         ELSE CASE WHEN (SELECT count(*) FROM numbered) > v_offset + v_limit THEN to_jsonb((v_offset + v_limit)::text) END END,
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'key', n.uid, 'dataId', n.data_id, 'campaignId', n.campaign_id, 'campaignName', n.campaign_name,
      'campaignKind', n.campaign_kind, 'accountId', n.account_id, 'name', n.name, 'phone', n.phone, 'uid', n.uid,
      'dataStatus', n.data_status, 'result', n.result, 'code', n.code, 'codeTitle', n.code_title,
      'lastAt', n.last_at, 'engagement', to_jsonb(coalesce(n.eng,'{}')), 'sends', n.sends,
      'campaignCount', n.campaign_count, 'isFriend', n.is_fr, 'dataIds', to_jsonb(n.data_ids)) ORDER BY n.rn)
      FILTER (WHERE CASE WHEN v_mode = 'ids' THEN n.rn <= 10000 ELSE n.rn > v_offset AND n.rn <= v_offset + v_limit END), '[]'))
    INTO v_result
  FROM numbered n;
  RETURN v_result;
END
$fn$;

-- Hàm gọi từ app (Desktop theo phiên, API Web bằng service_role).
CREATE FUNCTION public.aka_agent_campaign_history_v1(p_staff_id bigint, p_organization_id bigint, p_request jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp SET statement_timeout = '60s'
AS $fn$ SELECT private.campaign_history_read_v1(p_staff_id, p_organization_id, p_request) $fn$;

REVOKE ALL ON FUNCTION private.campaign_history_rows_v1(bigint[]) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.campaign_history_read_v1(bigint,bigint,jsonb) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_campaign_history_v1(bigint,bigint,jsonb) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION private.campaign_history_read_v1(bigint,bigint,jsonb) TO aka_agent_desktop, service_role;
GRANT EXECUTE ON FUNCTION public.aka_agent_campaign_history_v1(bigint,bigint,jsonb) TO aka_agent_desktop, service_role;

DO $postflight$
BEGIN
  IF has_function_privilege('anon','public.aka_agent_campaign_history_v1(bigint,bigint,jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.aka_agent_campaign_history_v1(bigint,bigint,jsonb)','EXECUTE')
     OR has_function_privilege('anon','private.campaign_history_read_v1(bigint,bigint,jsonb)','EXECUTE')
     OR has_function_privilege('aka_agent_desktop','private.campaign_history_rows_v1(bigint[])','EXECUTE')
     OR NOT has_function_privilege('aka_agent_desktop','public.aka_agent_campaign_history_v1(bigint,bigint,jsonb)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.aka_agent_campaign_history_v1(bigint,bigint,jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'campaign_history_postflight'; END IF;
END
$postflight$;

COMMIT;
