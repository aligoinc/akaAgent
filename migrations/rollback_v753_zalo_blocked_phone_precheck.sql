-- Gỡ V753: trả private.aka_agent_send_exclusion_precheck_on / _precheck về thân đọc 10/12/2026 (md5 ee9caad64b77148b23fa04764c7808de / 45aab7123b8610a2da8de48d7083532b) rồi bỏ ba
-- hàm mới. Sinh bằng scripts/build-v753-sql.cjs. Data đã "tạm dừng" vì V753 giữ nguyên (khách tự mở lại).
-- Thay / bỏ hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc. Muốn tắt mà không DDL: campaign.skip_blocked_by_account = off.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre_on$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '472c39c49e323efc0c295e68e668d917' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_send_exclusion_precheck_on không phải bản V753, dừng (md5 %, cần 472c39c49e323efc0c295e68e668d917)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint) khác bản đã đọc 10/12/2026: %', row_to_json(p);
  END IF;
END $pre_on$;
DO $pre_pre$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_precheck(public.auto_campaigns,bigint,text,text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'f5341253275760dec943b0793fa06496' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_send_exclusion_precheck không phải bản V753, dừng (md5 %, cần f5341253275760dec943b0793fa06496)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_precheck(public.auto_campaigns,bigint,text,text) khác bản đã đọc 10/12/2026: %', row_to_json(p);
  END IF;
END $pre_pre$;

CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_precheck_on(p_campaign auto_campaigns, p_account bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V657: chiến dịch có loại trừ theo danh sách / Nhóm data / chiến dịch cho tài khoản này và công tắc campaign.send_exclusion_precheck
-- không tắt ({"enabled":false} tắt; thiếu dòng = bật). Như supportsSendExclusion của app.
DECLARE v_sel jsonb; v_raw text;
BEGIN
 IF p_campaign.action_id NOT IN ('zalo_message_phone','zalo_message_friend','zalo_message_birthday','zalo_message_group_member','zalo_message_group_realtime','zalo_message_remarketing_customer','zalo_message_friend_recommendation') THEN RETURN false; END IF;
 IF p_campaign.action_id NOT IN ('zalo_message_friend','zalo_message_birthday') AND p_campaign.extra_settings->'enableMessage' IS DISTINCT FROM 'true'::jsonb THEN RETURN false; END IF;
 v_sel:=p_campaign.extra_settings->'zaloSendExclusionsByAccountId'->(p_account::text);
 IF jsonb_typeof(v_sel) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF cardinality(private.aka_agent_send_exclusion_ids(v_sel->'blocklistIds'))=0 AND cardinality(private.aka_agent_send_exclusion_ids(v_sel->'dataGroupIds'))=0
    AND cardinality(private.aka_agent_send_exclusion_ids(v_sel->'sentCampaignIds'))=0 THEN RETURN false; END IF;
 SELECT s.value INTO v_raw FROM public.auto_system_settings s WHERE s.key='campaign.send_exclusion_precheck' AND s.is_active LIMIT 1;
 BEGIN
  IF v_raw IS NOT NULL AND v_raw::jsonb->'enabled'='false'::jsonb THEN RETURN false; END IF;
 EXCEPTION WHEN OTHERS THEN NULL;
 END;
 RETURN true;
END;
$function$
;

CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_precheck(p_campaign auto_campaigns, p_account bigint, p_phone text, p_uid text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V657: bước lọc đầu tiên (nhận data của engine v2, thao tác precheck của bộ chạy cũ): so data với danh sách / Nhóm data / chiến dịch
-- bằng khoá có sẵn trước mọi lần gọi Zalo. Trả ghi chú khi phải loại, NULL khi chưa loại (bước sau khi tra số kiểm lại đủ).
DECLARE v_m jsonb;
BEGIN
 IF NOT private.aka_agent_send_exclusion_precheck_on(p_campaign,p_account) THEN RETURN NULL; END IF;
 v_m:=private.aka_agent_send_exclusion_match(p_campaign,p_account,p_campaign.extra_settings->'zaloSendExclusionsByAccountId'->(p_account::text),p_phone,NULL,p_uid,false);
 RETURN CASE WHEN jsonb_typeof(v_m->'match')='object' THEN v_m->'match'->>'note' END;
END;
$function$
;

DROP FUNCTION private.aka_agent_blocked_phone_match(public.auto_campaigns,bigint,text,text);
DROP FUNCTION private.aka_agent_blocked_phone_on(public.auto_campaigns,bigint);
DROP FUNCTION private.aka_agent_send_exclusion_list_on(public.auto_campaigns,bigint);

DO $post_on$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'ee9caad64b77148b23fa04764c7808de' THEN
    RAISE EXCEPTION 'Thân precheck_on sau khi gỡ không như bản đã đọc (md5 %, cần ee9caad64b77148b23fa04764c7808de)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint) khác bản đã đọc 10/12/2026: %', row_to_json(p);
  END IF;
END $post_on$;
DO $post_pre$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_precheck(public.auto_campaigns,bigint,text,text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '45aab7123b8610a2da8de48d7083532b' THEN
    RAISE EXCEPTION 'Thân precheck sau khi gỡ không như bản đã đọc (md5 %, cần 45aab7123b8610a2da8de48d7083532b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_precheck(public.auto_campaigns,bigint,text,text) khác bản đã đọc 10/12/2026: %', row_to_json(p);
  END IF;
END $post_pre$;
COMMIT;
