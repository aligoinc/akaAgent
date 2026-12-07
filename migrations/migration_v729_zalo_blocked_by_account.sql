-- V729: không gửi tin đến Zalo đã bị tài khoản chặn. Phương án: docs/ZALO_BLOCKED_BY_ACCOUNT_EXCLUSION_PLAN.md.
--
-- Chỉ thêm hàm, không sửa bảng / hàm / trigger có sẵn, không sửa bộ chạy.
-- 1) Lõi private.aka_agent_campaign_blocked_account: người tài khoản gửi đang chặn = zalo_users.is_blocked = 1 của tài khoản đó và các
--    tài khoản cùng nick (V657), cộng chat_zalo_account_user.is_blocked của nick đó (tổ chức có akaChat). Một trong hai nơi ghi chặn
--    là coi như chặn. Dòng data trùng khi Zalo ID (chuẩn hoá như V679) trùng, hoặc Global ID tin được (V668) trùng.
-- 2) Chế độ: uids (form báo trước + lọc lúc tạo / Thêm data), campaign (đếm dòng đang chờ trùng của chiến dịch), apply (sửa chiến dịch
--    rồi lưu: dòng đang chờ trùng chuyển "tạm dừng" kèm ghi chú).
-- 3) Công tắc auto_system_settings campaign.skip_blocked_by_account = on | off (thiếu dòng = on; nhận cả "off", {"mode":"off"},
--    {"audience":"off"}, {"enabled":false}). off: hàm vẫn trả kết quả kèm
--    "enabled": false để bên gọi không lọc; apply không đổi gì.
-- Tạo hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Chỉ mục ở file riêng migration_v729_..._index.sql (chạy trước).

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v729_zalo_blocked_by_account') THEN
    RAISE EXCEPTION 'v729: đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regprocedure('private.aka_agent_zalo_same_nick_accounts(bigint)') IS NULL THEN
    RAISE EXCEPTION 'v729: thiếu private.aka_agent_zalo_same_nick_accounts (V657)';
  END IF;
  IF to_regprocedure('private.aka_agent_zalo_user_gid_trusted(jsonb,text)') IS NULL THEN
    RAISE EXCEPTION 'v729: thiếu private.aka_agent_zalo_user_gid_trusted (V668)';
  END IF;
  IF to_regprocedure('private.aka_agent_uid_guard_norm(text)') IS NULL THEN
    RAISE EXCEPTION 'v729: thiếu private.aka_agent_uid_guard_norm (V679)';
  END IF;
  IF to_regprocedure('private.aka_agent_staff_scope_for_request()') IS NULL THEN
    RAISE EXCEPTION 'v729: thiếu private.aka_agent_staff_scope_for_request()';
  END IF;
  IF to_regprocedure('private.aka_agent_campaign_blocked_account(bigint,bigint,bigint,text[])') IS NOT NULL
     OR to_regprocedure('public.aka_agent_campaign_blocked_check_v1(jsonb)') IS NOT NULL
     OR to_regprocedure('public.aka_agent_control_campaign_blocked_check(bigint,bigint,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'v729: hàm kiểm đã có';
  END IF;
END
$pre$;

-- Loại chiến dịch có danh sách Zalo ID lúc lưu (bạn bè chọn tay, thành viên nhóm, khách hàng cũ). Nhắn tin theo SĐT: chưa làm (anh chốt 07/12).
CREATE FUNCTION private.aka_agent_blocked_target_action(p_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT p_action IN ('zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer')
$$;

-- Công tắc khẩn: tắt khi giá trị là off / false, kể cả viết kiểu JSON như các công tắc khác ("off", {"mode":"off"},
-- {"audience":"off"}, {"enabled":false}); giá trị khác, dòng tắt hoặc thiếu dòng = bật.
CREATE FUNCTION private.aka_agent_campaign_blocked_mode()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v text; j jsonb;
BEGIN
  SELECT s.value INTO v FROM public.auto_system_settings s
   WHERE s.key = 'campaign.skip_blocked_by_account' AND s.is_active IS TRUE LIMIT 1;
  v := lower(regexp_replace(coalesce(v, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  IF v IN ('off', 'false') THEN RETURN 'off'; END IF;
  IF left(v, 1) IN ('{', '"') THEN
    BEGIN
      j := v::jsonb;
    EXCEPTION WHEN others THEN
      RETURN 'on';
    END;
    IF jsonb_typeof(j) = 'string' AND (j #>> '{}') IN ('off', 'false') THEN RETURN 'off'; END IF;
    IF jsonb_typeof(j) = 'object' AND (j->'enabled' = 'false'::jsonb OR j->>'mode' = 'off' OR j->>'audience' = 'off') THEN RETURN 'off'; END IF;
  END IF;
  RETURN 'on';
END
$$;

-- Người bị một tài khoản gửi chặn, đối chiếu với danh sách Zalo ID đã chuẩn hoá (không trùng). Tài khoản phải thuộc đúng nhân viên + tổ chức,
-- là Zalo, chưa xoá.
CREATE FUNCTION private.aka_agent_campaign_blocked_account(p_org bigint, p_staff bigint, p_account_id bigint, p_uids text[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_acc record; v_nick bigint[]; v_chat bigint[]; v_res jsonb;
BEGIN
  SELECT a.id, a.name, a.staff_id, a.organization_id, a.flatform_type, a.is_delete INTO v_acc FROM public.auto_accounts a WHERE a.id = p_account_id;
  IF NOT FOUND OR v_acc.organization_id IS DISTINCT FROM p_org OR v_acc.staff_id IS DISTINCT FROM p_staff
     OR lower(btrim(coalesce(v_acc.flatform_type, ''))) <> 'zalo' OR coalesce(v_acc.is_delete, false) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_account_not_found';
  END IF;
  v_nick := private.aka_agent_zalo_same_nick_accounts(v_acc.id);
  SELECT coalesce(array_agg(DISTINCT ao.chat_zalo_account_id), '{}') INTO v_chat
    FROM public.chat_zalo_account_organization ao
   WHERE ao.auto_account_id = ANY (v_nick) AND ao.organization_id = p_org AND ao.chat_zalo_account_id IS NOT NULL;

  WITH b AS MATERIALIZED (
    SELECT private.aka_agent_uid_guard_norm(z.zalo_uid) uid,
           CASE WHEN private.aka_agent_zalo_user_gid_trusted(z.raw_payload, z.global_id) THEN btrim(z.global_id) END gid,
           coalesce(NULLIF(btrim(z.display_name), ''), NULLIF(btrim(z.zalo_name), ''), NULLIF(btrim(z.username), '')) nm
      FROM public.zalo_users z
     WHERE z.account_id = ANY (v_nick) AND z.is_blocked = 1
    UNION ALL
    SELECT private.aka_agent_uid_guard_norm(u.zalo_id), NULLIF(btrim(coalesce(u.global_id, '')), ''),
           coalesce(NULLIF(btrim(u.alias_name), ''), NULLIF(btrim(u.display_name), ''), NULLIF(btrim(u.zalo_name), ''))
      FROM public.chat_zalo_account_user u
     WHERE u.chat_zalo_account_id = ANY (v_chat) AND u.is_blocked IS TRUE
  ),
  inp AS MATERIALIZED (SELECT DISTINCT x AS uid FROM unnest(coalesce(p_uids, '{}')) x WHERE x IS NOT NULL),
  -- Global ID của người trong danh sách, chỉ khi danh sách có người và tài khoản có người bị chặn (thường là không: bỏ qua cả bước tra).
  g AS MATERIALIZED (
    SELECT inp.uid, btrim(z.global_id) gid
      FROM inp JOIN public.zalo_users z ON z.account_id = ANY (v_nick) AND z.zalo_uid IN (inp.uid, inp.uid || '_0')
     WHERE EXISTS (SELECT 1 FROM b WHERE b.gid IS NOT NULL) AND private.aka_agent_zalo_user_gid_trusted(z.raw_payload, z.global_id)
    UNION
    SELECT inp.uid, btrim(u.global_id)
      FROM inp JOIN public.chat_zalo_account_user u ON u.chat_zalo_account_id = ANY (v_chat) AND u.zalo_id = inp.uid
     WHERE EXISTS (SELECT 1 FROM b WHERE b.gid IS NOT NULL) AND NULLIF(btrim(coalesce(u.global_id, '')), '') IS NOT NULL
  ),
  m AS (
    SELECT inp.uid,
           coalesce((SELECT b.nm FROM b WHERE b.uid = inp.uid AND b.nm IS NOT NULL LIMIT 1),
                    (SELECT b.nm FROM b JOIN g ON g.uid = inp.uid AND g.gid = b.gid WHERE b.nm IS NOT NULL LIMIT 1)) nm
      FROM inp
     WHERE EXISTS (SELECT 1 FROM b WHERE b.uid = inp.uid)
        OR EXISTS (SELECT 1 FROM b JOIN g ON g.uid = inp.uid AND g.gid = b.gid)
  )
  SELECT jsonb_build_object(
    'accountId', v_acc.id, 'accountName', coalesce(v_acc.name, ''),
    -- Đã từng đọc danh sách bạn bè / hồ sơ có cờ chặn chưa (chưa thì form báo "chưa biết ai đang bị chặn").
    'known', EXISTS (SELECT 1 FROM b)
             OR EXISTS (SELECT 1 FROM public.zalo_users z WHERE z.account_id = ANY (v_nick) AND z.is_fr = 1 AND z.is_blocked IS NOT NULL)
             OR EXISTS (SELECT 1 FROM public.chat_zalo_account_user u WHERE u.chat_zalo_account_id = ANY (v_chat) AND u.is_blocked IS NOT NULL),
    'blockedTotal', (SELECT count(DISTINCT b.uid) FROM b WHERE b.uid IS NOT NULL),
    'blockedUids', (SELECT coalesce(jsonb_agg(m.uid ORDER BY m.uid), '[]') FROM m),
    'blocked', (SELECT coalesce(jsonb_agg(jsonb_build_object('uid', m.uid, 'name', coalesce(m.nm, '')) ORDER BY m.uid), '[]') FROM m))
    INTO v_res;
  RETURN v_res;
END
$$;

-- Danh sách Zalo ID khách vừa nhập (tối đa 2.000 mỗi lượt, bên gọi chia lượt) với từng tài khoản gửi (tối đa 50).
CREATE FUNCTION private.aka_agent_campaign_blocked_check(p_org bigint, p_staff bigint, p_account_ids bigint[], p_uids text[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_id bigint; v_out jsonb := '[]'::jsonb; v_uids text[];
BEGIN
  IF p_org IS NULL OR p_staff IS NULL THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_invalid_scope'; END IF;
  IF p_account_ids IS NULL OR cardinality(p_account_ids) = 0 OR cardinality(p_account_ids) > 50 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_invalid_accounts';
  END IF;
  IF p_uids IS NOT NULL AND cardinality(p_uids) > 2000 THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_too_many'; END IF;
  SELECT coalesce(array_agg(DISTINCT n), '{}') INTO v_uids
    FROM (SELECT private.aka_agent_uid_guard_norm(u) n FROM unnest(coalesce(p_uids, '{}')) u) x WHERE n IS NOT NULL;
  FOR v_id IN SELECT DISTINCT x FROM unnest(p_account_ids) x ORDER BY x LOOP
    v_out := v_out || jsonb_build_array(private.aka_agent_campaign_blocked_account(p_org, p_staff, v_id, v_uids));
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'checked', cardinality(v_uids), 'accounts', v_out);
END
$$;

-- Dòng đang chờ của một chiến dịch trùng người tài khoản gửi đang chặn: 5.000 dòng đầu hàng đợi (như V679).
CREATE FUNCTION private.aka_agent_campaign_blocked_check_campaign(p_org bigint, p_staff bigint, p_campaign_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE c record; v_uids text[]; v_rows integer; v_res jsonb; v_blocked text[]; v_ids jsonb;
BEGIN
  SELECT id, action_id, account_id, staff_id, organization_id, data_target_source_mode, extra_settings, is_delete INTO c
    FROM public.auto_campaigns WHERE id = p_campaign_id;
  IF NOT FOUND OR c.staff_id IS DISTINCT FROM p_staff OR (c.organization_id IS NOT NULL AND c.organization_id <> p_org)
     OR coalesce(c.is_delete, false) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_campaign_not_found';
  END IF;
  IF NOT private.aka_agent_blocked_target_action(c.action_id) OR coalesce(c.data_target_source_mode, 'direct') <> 'direct'
     OR c.account_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'applies', false);
  END IF;
  SELECT coalesce(array_agg(DISTINCT n) FILTER (WHERE n IS NOT NULL), '{}'), count(*) INTO v_uids, v_rows FROM (
    SELECT private.aka_agent_uid_guard_norm(d.uid) n FROM public.auto_campaign_input_data d
     WHERE d.campaign_id = c.id AND coalesce(d.is_delete, false) = false AND d.status = 'chờ xử lý'
       AND private.aka_agent_uid_guard_norm(d.uid) IS NOT NULL
     ORDER BY d.id LIMIT 5000) x;
  v_res := private.aka_agent_campaign_blocked_account(p_org, p_staff, c.account_id, v_uids);
  SELECT coalesce(array_agg(x #>> '{}'), '{}') INTO v_blocked FROM jsonb_array_elements(v_res->'blockedUids') x;
  -- Đếm theo dòng data, không theo Zalo ID khác nhau: hai dòng trùng một người là hai lượt gửi.
  SELECT coalesce(jsonb_agg(d.id ORDER BY d.id), '[]') INTO v_ids FROM (
    SELECT d.id FROM public.auto_campaign_input_data d
     WHERE d.campaign_id = c.id AND coalesce(d.is_delete, false) = false AND d.status = 'chờ xử lý'
       AND cardinality(v_blocked) > 0 AND private.aka_agent_uid_guard_norm(d.uid) = ANY (v_blocked)
     ORDER BY d.id LIMIT 5000) d;
  RETURN jsonb_build_object('ok', true, 'applies', true, 'campaignId', c.id,
    'skipEnabled', (c.extra_settings->'zaloSkipBlockedByAccount') IS DISTINCT FROM 'false'::jsonb,
    'checkedRows', v_rows, 'truncated', v_rows >= 5000, 'account', v_res - 'blockedUids',
    'blockedRows', jsonb_array_length(v_ids), 'blockedInputIds', v_ids);
END
$$;

-- Sửa chiến dịch rồi lưu (ô đang tích): dòng đang chờ trùng người bị chặn chuyển "tạm dừng" kèm ghi chú. Khách mở lại được sau khi bỏ chặn.
CREATE FUNCTION private.aka_agent_campaign_blocked_apply(p_org bigint, p_staff bigint, p_campaign_id bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_status text; v_settings jsonb; v_check jsonb; v_ids bigint[]; v_n integer;
BEGIN
  SELECT status, extra_settings INTO v_status, v_settings FROM public.auto_campaigns
   WHERE id = p_campaign_id AND staff_id = p_staff AND coalesce(is_delete, false) = false FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_campaign_not_found'; END IF;
  IF private.aka_agent_campaign_blocked_mode() = 'off' THEN RETURN jsonb_build_object('ok', true, 'held', 0, 'reason', 'off'); END IF;
  IF (v_settings->'zaloSkipBlockedByAccount') = 'false'::jsonb THEN RETURN jsonb_build_object('ok', true, 'held', 0, 'reason', 'unchecked'); END IF;
  -- Đang chạy: không đụng hàng đợi (lượt đang giữ data); lần lưu sau sẽ lọc.
  IF v_status = 'đang chạy' THEN RETURN jsonb_build_object('ok', true, 'held', 0, 'reason', 'running'); END IF;
  v_check := private.aka_agent_campaign_blocked_check_campaign(p_org, p_staff, p_campaign_id);
  IF NOT coalesce((v_check->>'applies')::boolean, false) THEN RETURN jsonb_build_object('ok', true, 'held', 0, 'reason', 'not_applicable'); END IF;
  SELECT coalesce(array_agg((x #>> '{}')::bigint), '{}') INTO v_ids FROM jsonb_array_elements(v_check->'blockedInputIds') x;
  UPDATE public.auto_campaign_input_data d
     SET status = 'tạm dừng', note = 'Không gửi vì tài khoản đã chặn người này.'
   WHERE d.id = ANY (v_ids) AND d.campaign_id = p_campaign_id AND d.status = 'chờ xử lý';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'held', v_n);
END
$$;

-- Điều phối theo payload: {"mode":"uids","accountIds":[..],"uids":[..]} | {"mode":"campaign","campaignId":..} | {"mode":"apply","campaignId":..}.
CREATE FUNCTION private.aka_agent_campaign_blocked_dispatch(p_org bigint, p_staff bigint, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_mode text; v_accounts bigint[]; v_uids text[]; v_res jsonb; v_campaign bigint;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_invalid_payload'; END IF;
  v_mode := p_payload->>'mode';
  IF v_mode IN ('campaign', 'apply') THEN
    IF coalesce(jsonb_typeof(p_payload->'campaignId'), '') <> 'number' OR coalesce(p_payload->>'campaignId', '') !~ '^[0-9]{1,18}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_invalid_payload';
    END IF;
    v_campaign := (p_payload->>'campaignId')::bigint;
  END IF;
  IF v_mode = 'uids' THEN
    IF coalesce(jsonb_typeof(p_payload->'accountIds'), '') <> 'array' OR coalesce(jsonb_typeof(p_payload->'uids'), '') <> 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_payload->'accountIds') e WHERE jsonb_typeof(e) <> 'number' OR (e #>> '{}') !~ '^[0-9]{1,18}$')
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_payload->'uids') e WHERE jsonb_typeof(e) NOT IN ('string', 'number')) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_invalid_payload';
    END IF;
    SELECT array_agg((e #>> '{}')::bigint) INTO v_accounts FROM jsonb_array_elements(p_payload->'accountIds') e;
    SELECT coalesce(array_agg(e #>> '{}'), '{}') INTO v_uids FROM jsonb_array_elements(p_payload->'uids') e;
    v_res := private.aka_agent_campaign_blocked_check(p_org, p_staff, v_accounts, v_uids);
  ELSIF v_mode = 'campaign' THEN
    v_res := private.aka_agent_campaign_blocked_check_campaign(p_org, p_staff, v_campaign);
  ELSIF v_mode = 'apply' THEN
    v_res := private.aka_agent_campaign_blocked_apply(p_org, p_staff, v_campaign);
  ELSE
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'blocked_invalid_payload';
  END IF;
  RETURN v_res || jsonb_build_object('enabled', private.aka_agent_campaign_blocked_mode() = 'on');
END
$$;

-- Desktop: nhân viên lấy từ phiên.
CREATE FUNCTION public.aka_agent_campaign_blocked_check_v1(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '15s' AS $$
DECLARE v_staff bigint := private.aka_agent_staff_scope_for_request(); v_org bigint;
BEGIN
  IF coalesce(v_staff, 0) <= 0 THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'blocked_no_session'; END IF;
  SELECT organization_id INTO v_org FROM public.org_staff WHERE id = v_staff AND is_active IS TRUE AND deleted_at IS NULL;
  IF v_org IS NULL THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'blocked_no_session'; END IF;
  RETURN private.aka_agent_campaign_blocked_dispatch(v_org, v_staff, p_payload);
END
$$;

-- API Web (service_role): nhân viên / tổ chức do API đã xác thực.
CREATE FUNCTION public.aka_agent_control_campaign_blocked_check(p_staff_id bigint, p_organization_id bigint, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '15s' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_staff WHERE id = p_staff_id AND organization_id = p_organization_id AND is_active IS TRUE AND deleted_at IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'blocked_no_session';
  END IF;
  RETURN private.aka_agent_campaign_blocked_dispatch(p_organization_id, p_staff_id, p_payload);
END
$$;

REVOKE ALL ON FUNCTION private.aka_agent_blocked_target_action(text) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_campaign_blocked_mode() FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_campaign_blocked_account(bigint, bigint, bigint, text[]) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_campaign_blocked_check(bigint, bigint, bigint[], text[]) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_campaign_blocked_check_campaign(bigint, bigint, bigint) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_campaign_blocked_apply(bigint, bigint, bigint) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_campaign_blocked_dispatch(bigint, bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_campaign_blocked_check_v1(jsonb) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_control_campaign_blocked_check(bigint, bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_campaign_blocked_check_v1(jsonb) TO aka_agent_desktop;
GRANT EXECUTE ON FUNCTION public.aka_agent_control_campaign_blocked_check(bigint, bigint, jsonb) TO service_role;

DO $post$
BEGIN
  IF NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_campaign_blocked_check_v1(jsonb)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'public.aka_agent_control_campaign_blocked_check(bigint,bigint,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.aka_agent_control_campaign_blocked_check(bigint,bigint,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.aka_agent_campaign_blocked_check_v1(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_control_campaign_blocked_check(bigint,bigint,jsonb)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'private.aka_agent_campaign_blocked_apply(bigint,bigint,bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'v729: quyền chạy hàm sai';
  END IF;
END
$post$;

COMMIT;
