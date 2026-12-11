-- V753 (10/12/2026): "Nhắn tin theo SĐT" không gửi cho người tài khoản đã chặn, tầng 1 (trước khi tra số).
-- Phương án: docs/ZALO_BLOCKED_BY_ACCOUNT_PHONE_PLAN.md (anh chốt 10/12/2026: làm tầng 1 trước, áp ngay cho chiến dịch SĐT đang có, chỉ lọc
-- lúc chạy, bỏ cả data). Mở rộng bước lọc đầu tiên của loại trừ gửi (V657): engine v2 (claim) và bộ cũ (thao tác precheck) đã gọi
-- private.aka_agent_send_exclusion_precheck_on / _precheck trước mọi lần gọi Zalo; data khớp thì "tạm dừng" kèm ghi chú
-- "Không gửi vì tài khoản đã chặn người này.", không tra số, không tính lượt, không nghỉ, không cộng chuỗi lỗi.
-- Không thay hàm nhận lượt / hàm của bộ cũ; phần loại trừ cũ chép nguyên văn sang private.aka_agent_send_exclusion_list_on.
-- md5 pg_get_functiondef: precheck_on ee9caad64b77148b23fa04764c7808de → 472c39c49e323efc0c295e68e668d917, precheck 45aab7123b8610a2da8de48d7083532b → f5341253275760dec943b0793fa06496.
-- Sinh bằng: node scripts/build-v753-sql.cjs   Kiểm: scripts/zalo-blocked-phone/v753-smoke.cjs   Gỡ: migrations/rollback_v753_zalo_blocked_phone_precheck.sql
-- Tạo / thay hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc. Tắt nhanh không DDL: campaign.skip_blocked_by_account = off.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v753\_%') THEN
      RAISE EXCEPTION 'V753 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $deps$
BEGIN
  IF to_regprocedure('private.aka_agent_send_exclusion_match(public.auto_campaigns,bigint,jsonb,text,text,text,boolean)') IS NULL
     OR to_regprocedure('private.aka_agent_send_exclusion_ids(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'V753: thiếu hàm loại trừ của V657';
  END IF;
  IF to_regprocedure('private.aka_agent_campaign_blocked_mode()') IS NULL THEN RAISE EXCEPTION 'V753: thiếu private.aka_agent_campaign_blocked_mode (V729)'; END IF;
  IF to_regprocedure('private.aka_agent_zalo_same_nick_accounts(bigint)') IS NULL THEN RAISE EXCEPTION 'V753: thiếu private.aka_agent_zalo_same_nick_accounts (V657)'; END IF;
  IF to_regprocedure('private.aka_agent_zalo_user_gid_trusted(jsonb,text)') IS NULL THEN RAISE EXCEPTION 'V753: thiếu private.aka_agent_zalo_user_gid_trusted (V668)'; END IF;
  IF to_regprocedure('private.aka_agent_uid_guard_norm(text)') IS NULL THEN RAISE EXCEPTION 'V753: thiếu private.aka_agent_uid_guard_norm (V679)'; END IF;
  IF to_regprocedure('public.normalize_phone(text)') IS NULL THEN RAISE EXCEPTION 'V753: thiếu public.normalize_phone'; END IF;
  IF to_regclass('private.auto_zalo_phone_identity') IS NULL THEN RAISE EXCEPTION 'V753: thiếu private.auto_zalo_phone_identity (V657)'; END IF;
  -- Không có hai chỉ mục từng phần này thì câu "tài khoản có ai bị chặn" quét cả zalo_users (7,9 GB) ở mỗi lần nhận lượt.
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.idx_zalo_users_account_blocked') AND i.indisvalid)
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.idx_chat_zalo_account_user_blocked') AND i.indisvalid) THEN
    RAISE EXCEPTION 'V753: thiếu chỉ mục idx_zalo_users_account_blocked (V729) hoặc idx_chat_zalo_account_user_blocked';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'zalo_users' AND column_name = 'phone_number')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'chat_zalo_account_user' AND column_name = 'phone_number') THEN
    RAISE EXCEPTION 'V753: thiếu cột phone_number';
  END IF;
  IF to_regprocedure('private.aka_agent_send_exclusion_list_on(public.auto_campaigns,bigint)') IS NOT NULL
     OR to_regprocedure('private.aka_agent_blocked_phone_on(public.auto_campaigns,bigint)') IS NOT NULL
     OR to_regprocedure('private.aka_agent_blocked_phone_match(public.auto_campaigns,bigint,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'V753: hàm mới đã có';
  END IF;
END $deps$;
DO $pre_on$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'ee9caad64b77148b23fa04764c7808de' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_send_exclusion_precheck_on khác bản đã đọc 10/12/2026, dừng (md5 %, cần ee9caad64b77148b23fa04764c7808de)', coalesce(v_md5, 'không có hàm');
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
  IF v_md5 IS DISTINCT FROM '45aab7123b8610a2da8de48d7083532b' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_send_exclusion_precheck khác bản đã đọc 10/12/2026, dừng (md5 %, cần 45aab7123b8610a2da8de48d7083532b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_precheck(public.auto_campaigns,bigint,text,text) khác bản đã đọc 10/12/2026: %', row_to_json(p);
  END IF;
END $pre_pre$;

CREATE FUNCTION private.aka_agent_send_exclusion_list_on(p_campaign public.auto_campaigns, p_account bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V753: thân private.aka_agent_send_exclusion_precheck_on trước V753 (V657), chép nguyên văn: phần loại trừ theo danh sách.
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
$function$;

CREATE FUNCTION private.aka_agent_blocked_phone_on(p_campaign public.auto_campaigns, p_account bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V753: "Nhắn tin theo SĐT" có nhắn tin, ô "Không gửi tin đến Zalo đã bị tài khoản chặn" đang tích (chưa có khoá = tích, như V729),
-- công tắc campaign.skip_blocked_by_account không tắt, và tài khoản gửi (cùng các tài khoản cùng nick) có ít nhất một người bị chặn.
-- Phần lớn tài khoản không chặn ai: dừng ở hai lần tra chỉ mục từng phần (idx_zalo_users_account_blocked, idx_chat_zalo_account_user_blocked).
DECLARE v_nick bigint[];
BEGIN
 IF p_campaign.action_id IS DISTINCT FROM 'zalo_message_phone' THEN RETURN false; END IF;
 IF p_campaign.extra_settings->'enableMessage' IS DISTINCT FROM 'true'::jsonb THEN RETURN false; END IF;
 IF (p_campaign.extra_settings->'zaloSkipBlockedByAccount') = 'false'::jsonb THEN RETURN false; END IF;
 IF private.aka_agent_campaign_blocked_mode() = 'off' THEN RETURN false; END IF;
 v_nick := private.aka_agent_zalo_same_nick_accounts(p_account);
 RETURN EXISTS (SELECT 1 FROM public.zalo_users z WHERE z.account_id = ANY (v_nick) AND z.is_blocked = 1)
     OR EXISTS (SELECT 1 FROM public.chat_zalo_account_organization ao
                  JOIN public.chat_zalo_account_user u ON u.chat_zalo_account_id = ao.chat_zalo_account_id AND u.is_blocked = true
                 WHERE ao.auto_account_id = ANY (v_nick) AND ao.organization_id = p_campaign.organization_id);
END;
$function$;

CREATE FUNCTION private.aka_agent_blocked_phone_match(p_campaign public.auto_campaigns, p_account bigint, p_phone text, p_uid text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V753: data của "Nhắn tin theo SĐT" là người tài khoản gửi đã chặn (theo những gì app biết trước khi tra số) thì trả ghi chú, không thì NULL.
-- Người bị chặn như V729: zalo_users.is_blocked = 1 của tài khoản gửi và các tài khoản cùng nick, cộng chat_zalo_account_user.is_blocked của
-- nick đó trong tổ chức (một trong hai nơi ghi chặn là chặn). Khớp khi một trong ba:
--  1) SĐT của data (normalize_phone) bằng SĐT trong hồ sơ người bị chặn;
--  2) SĐT → Global ID (bảng đối chiếu V657 private.auto_zalo_phone_identity) bằng Global ID của người bị chặn (zalo_users: chỉ Global ID tin
--     được, V668; bảng Chat: Global ID như V729);
--  3) data đã có Zalo ID (bước Tìm SĐT lần trước ghi lại) bằng Zalo ID của người bị chặn (chuẩn hoá như V679).
DECLARE v_nick bigint[]; v_chat bigint[]; v_phone text; v_uid text; v_gid text;
BEGIN
 IF NOT private.aka_agent_blocked_phone_on(p_campaign, p_account) THEN RETURN NULL; END IF;
 v_phone := NULLIF(public.normalize_phone(p_phone), '');
 v_uid := private.aka_agent_uid_guard_norm(p_uid);
 IF v_phone IS NULL AND v_uid IS NULL THEN RETURN NULL; END IF;
 IF v_phone IS NOT NULL THEN
  SELECT NULLIF(btrim(i.global_id), '') INTO v_gid FROM private.auto_zalo_phone_identity i WHERE i.phone = v_phone;
 END IF;
 v_nick := private.aka_agent_zalo_same_nick_accounts(p_account);
 SELECT coalesce(array_agg(DISTINCT ao.chat_zalo_account_id), '{}') INTO v_chat
   FROM public.chat_zalo_account_organization ao
  WHERE ao.auto_account_id = ANY (v_nick) AND ao.organization_id = p_campaign.organization_id AND ao.chat_zalo_account_id IS NOT NULL;
 IF EXISTS (
      SELECT 1 FROM public.zalo_users z
       WHERE z.account_id = ANY (v_nick) AND z.is_blocked = 1
         AND ((v_uid IS NOT NULL AND private.aka_agent_uid_guard_norm(z.zalo_uid) = v_uid)
           OR (v_gid IS NOT NULL AND btrim(coalesce(z.global_id, '')) = v_gid AND private.aka_agent_zalo_user_gid_trusted(z.raw_payload, z.global_id))
           OR (v_phone IS NOT NULL AND NULLIF(public.normalize_phone(coalesce(NULLIF(btrim(z.phone_number), ''), z.raw_payload->>'phoneNumber')), '') = v_phone)))
    OR EXISTS (
      SELECT 1 FROM public.chat_zalo_account_user u
       WHERE u.chat_zalo_account_id = ANY (v_chat) AND u.is_blocked = true
         AND ((v_uid IS NOT NULL AND private.aka_agent_uid_guard_norm(u.zalo_id) = v_uid)
           OR (v_gid IS NOT NULL AND btrim(coalesce(u.global_id, '')) = v_gid)
           OR (v_phone IS NOT NULL AND NULLIF(public.normalize_phone(u.phone_number), '') = v_phone))) THEN
  RETURN 'Không gửi vì tài khoản đã chặn người này.';
 END IF;
 RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION private.aka_agent_send_exclusion_list_on(public.auto_campaigns,bigint) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_blocked_phone_on(public.auto_campaigns,bigint) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_blocked_phone_match(public.auto_campaigns,bigint,text,text) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;

CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_precheck_on(p_campaign auto_campaigns, p_account bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V753: bước lọc đầu tiên chạy khi có loại trừ theo danh sách / Nhóm data / chiến dịch (V657, private.aka_agent_send_exclusion_list_on)
-- hoặc khi "Nhắn tin theo SĐT" bỏ người tài khoản đã chặn (private.aka_agent_blocked_phone_on). Lỗi ở phần V753 thì coi như tắt phần đó,
-- không làm hỏng phần loại trừ.
DECLARE v_blocked boolean;
BEGIN
 IF private.aka_agent_send_exclusion_list_on(p_campaign, p_account) THEN RETURN true; END IF;
 BEGIN
  v_blocked := private.aka_agent_blocked_phone_on(p_campaign, p_account);
 EXCEPTION WHEN OTHERS THEN
  v_blocked := false;
 END;
 RETURN coalesce(v_blocked, false);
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
-- V753: sau phần loại trừ (giữ nguyên), "Nhắn tin theo SĐT" bỏ người tài khoản đã chặn (private.aka_agent_blocked_phone_match). Lỗi ở phần
-- V753 thì như chưa biết (NULL), không làm hỏng phần loại trừ.
DECLARE v_m jsonb; v_note text;
BEGIN
 IF private.aka_agent_send_exclusion_list_on(p_campaign,p_account) THEN
  v_m:=private.aka_agent_send_exclusion_match(p_campaign,p_account,p_campaign.extra_settings->'zaloSendExclusionsByAccountId'->(p_account::text),p_phone,NULL,p_uid,false);
  IF jsonb_typeof(v_m->'match')='object' THEN RETURN v_m->'match'->>'note'; END IF;
 END IF;
 BEGIN
  v_note := private.aka_agent_blocked_phone_match(p_campaign, p_account, p_phone, p_uid);
 EXCEPTION WHEN OTHERS THEN
  v_note := NULL;
 END;
 RETURN v_note;
END;
$function$
;

DO $post_on$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '472c39c49e323efc0c295e68e668d917' THEN
    RAISE EXCEPTION 'Thân mới của precheck_on không như bản sinh (md5 %, cần 472c39c49e323efc0c295e68e668d917)', coalesce(v_md5, 'không có hàm');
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
  IF v_md5 IS DISTINCT FROM 'f5341253275760dec943b0793fa06496' THEN
    RAISE EXCEPTION 'Thân mới của precheck không như bản sinh (md5 %, cần f5341253275760dec943b0793fa06496)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_precheck(public.auto_campaigns,bigint,text,text) khác bản đã đọc 10/12/2026: %', row_to_json(p);
  END IF;
END $post_pre$;
DO $post$
DECLARE v_sig text; v_role text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY['private.aka_agent_send_exclusion_list_on(public.auto_campaigns,bigint)','private.aka_agent_blocked_phone_on(public.auto_campaigns,bigint)','private.aka_agent_blocked_phone_match(public.auto_campaigns,bigint,text,text)'] LOOP
    IF (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = to_regprocedure(v_sig)) IS DISTINCT FROM 'postgres' THEN
      RAISE EXCEPTION 'V753: chủ của % không phải postgres', v_sig;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role','aka_agent_desktop','aka_agent_chat_api'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) AND has_function_privilege(v_role, v_sig, 'EXECUTE') THEN
        RAISE EXCEPTION 'V753: % gọi được %', v_role, v_sig;
      END IF;
    END LOOP;
  END LOOP;
END $post$;
COMMIT;
