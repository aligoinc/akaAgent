-- V770 (12/12/2026): chiến dịch Zalo theo UID bật loại trừ gửi mà Zalo giới hạn đọc hồ sơ người nhận ("Vượt quá số request cho phép", mã 221).
--   * Loại trừ bằng Nhóm data mà mọi người trong nhóm đều quét bằng chính tài khoản gửi (hoặc tài khoản cùng nick): so thẳng Zalo ID riêng, không cần đọc
--     hồ sơ, như danh sách Zalo ID từ V676. Nhóm còn người của tài khoản khác, nhóm Số điện thoại, chiến dịch đã gửi vẫn cần Global ID như cũ.
--   * Vẫn phải đọc hồ sơ mà Zalo giới hạn tài khoản: mã mới err_engine_zalo_profile_limited (Z221) thay EXC06: người nhận về hàng đợi, không tính lượt, không
--     dừng chiến dịch; nghỉ 5 phút rồi thử lại, 3 lần liền thì nghỉ 60 phút rồi tự chạy tiếp. Lỗi mạng / proxy lúc đọc hồ sơ ra NET01 / NET02 như bước khác.
--   * EXC06 giữ nguyên cho trường hợp Zalo không trả hồ sơ.
-- Thay thân private.aka_agent_send_exclusion_match (md5 1fdc59611507e67bb6d0db7ea8766b67 → 3b04a73c3dac236b3ca43d06adf0d1f8) và aka_agent_engine_classify_signal
-- (md5 4af5d0ffef08dc3c313f56e70fbe2cc5 → d5701bf01895fc11a0b7cb821b344f66); thêm 1 dòng auto_error, 2 dòng auto_outcome_policies. Không đụng aka_agent_engine_report_v1.
-- Có hiệu lực ngay ở mọi bản app chạy engine v2. Sinh bằng: node scripts/build-v770-sql.cjs   Kiểm: scripts/engine-v2-profile-limit-v770-smoke.cjs
-- Gỡ: migrations/rollback_v770_zalo_profile_limit_exclusion.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v770\_%') THEN
      RAISE EXCEPTION 'V770 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $prematch$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '1fdc59611507e67bb6d0db7ea8766b67' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean) khác bản đã đọc 12/12/2026, dừng (md5 %, cần 1fdc59611507e67bb6d0db7ea8766b67)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prematch$;
DO $pre1$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '4af5d0ffef08dc3c313f56e70fbe2cc5' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 12/12/2026, dừng (md5 %, cần 4af5d0ffef08dc3c313f56e70fbe2cc5)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $pre1$;

DO $pre$
DECLARE v_report text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_engine_zalo_profile_limited' AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code = 'err_engine_zalo_profile_limited' OR source = 'v770') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V770, dừng';
  END IF;
  IF (SELECT count(*) FROM public.auto_error WHERE error_code IN ('err_engine_zalo_profile_unavailable', 'err_network_offline', 'err_proxy_failed', 'err_zalo_session_invalid') AND is_active AND NOT is_delete) <> 4 THEN
    RAISE EXCEPTION 'Thiếu mã EXC06 / NET01 / NET02 / Z600 đang dùng, dừng';
  END IF;
  -- Thân so khớp mới đọc các cột này; PL/pgSQL chỉ báo thiếu cột lúc chạy nên kiểm ở đây.
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'created_at'
        AND table_name IN ('auto_account_contacts', 'zalo_accounts', 'chat_zalo_account')) <> 3 THEN
    RAISE EXCEPTION 'Thiếu cột created_at của danh bạ / Zalo đăng nhập, dừng';
  END IF;
  -- Nghỉ khi đủ ngưỡng mà không dừng chiến dịch là cơ chế của V762 trong aka_agent_engine_report_v1: không có thì đủ ngưỡng sẽ thành câu "Dừng sau N data".
  SELECT prosrc INTO v_report FROM pg_proc WHERE oid = 'public.aka_agent_engine_report_v1(bigint, uuid, jsonb, boolean, boolean)'::regprocedure;
  IF position('v_thr_effect = ''hold'' AND coalesce(v_thr_hold, 0) > 0 AND v_thr_action IS NOT NULL' IN v_report) = 0 THEN
    RAISE EXCEPTION 'aka_agent_engine_report_v1 chưa có cơ chế nghỉ khi đủ ngưỡng của V762, dừng';
  END IF;
END $pre$;

CREATE TEMP TABLE v770_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN unnest(ARRAY['zalo_message_stranger', 'zalo_message_friend']) a(code)
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code <> 'err_engine_zalo_profile_limited';
CREATE TEMP TABLE v770_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_engine_zalo_profile_limited', 'Zalo giới hạn đọc hồ sơ người nhận (221)',
  'V770 (engine v2): chiến dịch theo UID cần hồ sơ Zalo của người nhận để kiểm loại trừ gửi mà Zalo trả "Vượt quá số request cho phép" (221). Giới hạn của tài khoản, không phải của người nhận: data về hàng đợi, không tính lượt, không dừng chiến dịch; nghỉ 5 phút rồi thử lại, 3 lần liền thì nghỉ 60 phút (anh chốt 12/12/2026).',
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, 'Z221', 'quota', 'Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ', NULL)
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, action_code, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect, pace_mode, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect, description, source) VALUES
  ('err_engine_zalo_profile_limited', 'zalo_message_stranger', 'suppress', 'Zalo đang giới hạn tài khoản nên chưa kiểm tra được người này có thuộc danh sách loại trừ không', 'Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ', 'no_count', 'increment',
   3, 'requeue', 'skip', ARRAY['zalo_message_stranger'], 'fixed_minutes', 5, 'end_unit', 'none', 'hold', 60,
   'none', 'none', '[V770] Zalo giới hạn đọc hồ sơ (221) khi kiểm loại trừ gửi: data về hàng đợi, nghỉ 5 phút rồi thử lại; 3 lần liền thì nghỉ 60 phút (cơ chế V762), không dừng chiến dịch (anh chốt 12/12/2026).', 'v770'),
  ('err_engine_zalo_profile_limited', 'zalo_message_friend', 'suppress', 'Zalo đang giới hạn tài khoản nên chưa kiểm tra được người này có thuộc danh sách loại trừ không', 'Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ', 'no_count', 'increment',
   3, 'requeue', 'skip', ARRAY['zalo_message_friend'], 'fixed_minutes', 5, 'end_unit', 'none', 'hold', 60,
   'none', 'none', '[V770] Zalo giới hạn đọc hồ sơ (221) khi kiểm loại trừ gửi: data về hàng đợi, nghỉ 5 phút rồi thử lại; 3 lần liền thì nghỉ 60 phút (cơ chế V762), không dừng chiến dịch (anh chốt 12/12/2026).', 'v770');

CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_match(p_campaign auto_campaigns, p_account bigint, p_selection jsonb, p_phone text, p_global_id text, p_uid text, p_final boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V666: chiến dịch đã gửi tra một lượt; aka_agent.send_exclusion_identity=off (xem trước data tự nhập) thì không dùng bảng đối chiếu SĐT ↔ Global ID.
-- Nhóm data bị gỡ chia sẻ giữa lượt vẫn loại trừ (fail closed); lượt sau snapshot báo send_exclusion_data_group_not_found, chiến dịch tạm dừng.
-- V657 (docs/CAMPAIGN_SEND_EXCLUSION_MULTI_ZALO_PLAN.md mục 12): một người = SĐT đã chuẩn hoá + Global ID. Zalo ID riêng chỉ dùng để
-- tra Global ID (zalo_users của tài khoản gửi), và một Global ID đổi ra MỌI Zalo ID riêng đã ghi ở từng tài khoản. Trùng SĐT hoặc trùng
-- Global ID là cùng một người (SĐT ↔ Global ID một-một, đo 25/11). Hai tài khoản cùng nick Zalo so thẳng Zalo ID riêng. Global ID ghi
-- sai trong zalo_users (của chính nick, gom nhiều người: private.aka_agent_zalo_gid_ok) không bao giờ dùng. Nguồn: danh sách Zalo ID
-- (mọi Zalo, kể cả Zalo đang gửi), Nhóm data (SĐT / Zalo UID), chiến dịch đã gửi (đã nhận tin nhắn thành công). Khớp nhiều nguồn thì lấy
-- theo thứ tự đó, trong mỗi loại theo tên, id.
-- needGlobalId: còn nguồn cần Global ID mà chưa có (bước nhận data của chiến dịch theo SĐT thì để bước sau khi tra số kiểm lại);
-- p_final = true (sau khi tra số / đọc hồ sơ) thì trả unknown: không gửi.
DECLARE v_phone text; v_gid text; v_gid_from text; v_phones text[]; v_accounts bigint[]; v_zalo_accounts bigint[]; v_match jsonb;
 v_need boolean:=false; v_lists bigint[]; v_groups bigint[]; v_has_person boolean; v_has_phone_group boolean; sc record; v_at timestamptz; v_at2 timestamptz;
 v_gid_uids text[]; v_uid text; v_nick bigint[]; v_cand_uids text[]; v_gid_accounts bigint[];
 v_sent bigint[]; v_hit bigint; v_identity boolean:=COALESCE(current_setting('aka_agent.send_exclusion_identity',true),'')<>'off';
BEGIN
 v_phone:=NULLIF(public.aka_agent_internal_normalize_phone(COALESCE(p_phone,'')),'');
 v_uid:=NULLIF(btrim(COALESCE(p_uid,'')),'');
 v_gid:=NULLIF(btrim(COALESCE(p_global_id,'')),'');
 -- Global ID của chính nick đang gửi không phải của người nhận.
 IF v_gid IS NOT NULL AND v_gid=ANY(private.aka_agent_zalo_own_global_ids(p_account)) THEN v_gid:=NULL; END IF;
 IF v_gid IS NOT NULL THEN v_gid_from:='target'; END IF;
 IF v_gid IS NULL AND v_uid IS NOT NULL THEN
  SELECT NULLIF(btrim(zu.global_id),'') INTO v_gid FROM public.zalo_users zu WHERE zu.account_id=p_account AND zu.zalo_uid=v_uid
   AND private.aka_agent_zalo_user_gid_trusted(zu.raw_payload, zu.global_id);
  IF NOT private.aka_agent_zalo_gid_ok(p_account,v_gid) THEN v_gid:=NULL; END IF;
  IF v_gid IS NOT NULL THEN v_gid_from:='uid'; END IF;
 END IF;
 IF v_gid IS NULL AND v_phone IS NOT NULL AND v_identity THEN
  SELECT i.global_id INTO v_gid FROM private.auto_zalo_phone_identity i WHERE i.phone=v_phone;
  IF v_gid IS NOT NULL AND v_gid=ANY(private.aka_agent_zalo_own_global_ids(p_account)) THEN v_gid:=NULL; END IF;
  IF v_gid IS NOT NULL THEN v_gid_from:='phone_history'; END IF;
 END IF;
 IF v_phone IS NOT NULL THEN v_phones:=ARRAY[v_phone];
 ELSIF v_gid IS NOT NULL AND v_identity THEN
  SELECT COALESCE(array_agg(i.phone ORDER BY i.phone),'{}') INTO v_phones FROM private.auto_zalo_phone_identity i WHERE i.global_id=v_gid;
 ELSE v_phones:='{}';
 END IF;
 -- Tài khoản cùng nick với tài khoản gửi: so thẳng Zalo ID riêng của data.
 v_nick:=CASE WHEN v_uid IS NOT NULL THEN private.aka_agent_zalo_same_nick_accounts(p_account) ELSE '{}' END;
 -- Tài khoản của tổ chức (đi qua nhân viên: auto_accounts không có chỉ mục theo tổ chức). Chỉ khi có Nhóm data / chiến dịch đã gửi.
 IF cardinality(private.aka_agent_send_exclusion_ids(p_selection->'dataGroupIds'))>0 OR cardinality(private.aka_agent_send_exclusion_ids(p_selection->'sentCampaignIds'))>0 THEN
  SELECT COALESCE(array_agg(a.id ORDER BY a.id),'{}'), COALESCE(array_agg(a.id ORDER BY a.id) FILTER (WHERE a.flatform_type='zalo'),'{}')
   INTO v_accounts, v_zalo_accounts FROM public.org_staff s JOIN public.auto_accounts a ON a.staff_id=s.id
   WHERE s.organization_id=p_campaign.organization_id AND a.organization_id=p_campaign.organization_id;
 END IF;

 -- Tài khoản Zalo của tổ chức có dòng zalo_users mang Global ID này và Global ID dùng được ở đó (kiểm một lần mỗi tài khoản, trước khi
 -- quét dòng: Global ID của một nick có thể là Global ID ghi sai của hàng chục nghìn dòng ở tài khoản của nick đó).
 IF v_gid IS NOT NULL AND cardinality(v_zalo_accounts)>0 THEN
  SELECT COALESCE(array_agg(a.id ORDER BY a.id),'{}') INTO v_gid_accounts FROM unnest(v_zalo_accounts) a(id)
   WHERE CASE WHEN EXISTS(SELECT 1 FROM public.zalo_users zu WHERE zu.account_id=a.id AND zu.global_id=v_gid AND zu.global_id IS NOT NULL AND zu.global_id<>'')
     THEN private.aka_agent_zalo_gid_ok(a.id,v_gid) ELSE false END;
 ELSE v_gid_accounts:='{}';
 END IF;

 -- 1. Danh sách Zalo ID loại trừ (mọi Zalo, kể cả Zalo đang gửi): thành viên → Global ID qua zalo_users của tài khoản của danh sách;
 -- danh sách của tài khoản cùng nick: so thẳng Zalo ID riêng.
 SELECT COALESCE(array_agg(bl.id),'{}') INTO v_lists FROM public.auto_account_contact_groups bl
  WHERE bl.id=ANY(private.aka_agent_send_exclusion_ids(p_selection->'blocklistIds')) AND NOT bl.is_delete AND bl.purpose='zalo_friend_blocklist'
    AND bl.staff_id=p_campaign.staff_id AND bl.organization_id=p_campaign.organization_id;
 IF cardinality(v_lists)>0 THEN
  SELECT jsonb_build_object('kind','blocklist','id',bl.id,'name',bl.name,'note',format('Thuộc danh sách Zalo ID loại trừ “%s”.',bl.name)) INTO v_match
   FROM public.auto_account_contact_groups bl
   WHERE bl.id=ANY(v_lists) AND (
     (v_gid IS NOT NULL AND CASE WHEN private.aka_agent_zalo_gid_ok(bl.account_id,v_gid) THEN EXISTS(
      SELECT 1 FROM public.zalo_users zu
       JOIN public.auto_account_contacts ac ON ac.account_id=bl.account_id AND ac.contact_type='person' AND ac.uid=zu.zalo_uid AND NOT ac.is_delete
       JOIN public.auto_account_contact_group_members m ON m.group_id=bl.id AND m.contact_id=ac.id AND NOT m.is_delete
      WHERE zu.account_id=bl.account_id AND zu.global_id=v_gid AND zu.global_id IS NOT NULL AND zu.global_id<>''
        AND private.aka_agent_zalo_user_gid_trusted(zu.raw_payload, zu.global_id)) ELSE false END)
     OR (bl.account_id=ANY(v_nick) AND EXISTS(
      SELECT 1 FROM public.auto_account_contacts ac
       JOIN public.auto_account_contact_group_members m ON m.group_id=bl.id AND m.contact_id=ac.id AND NOT m.is_delete
      WHERE ac.account_id=bl.account_id AND ac.contact_type='person' AND ac.uid=v_uid AND NOT ac.is_delete)))
   ORDER BY bl.name, bl.id LIMIT 1;
  -- Danh sách của tài khoản cùng nick (gồm chính tài khoản gửi): đã so thẳng Zalo ID riêng ở trên, không khớp là không thuộc danh sách.
  -- Chỉ cần Global ID khi còn danh sách của Zalo khác nick (không có Zalo ID riêng của cùng người để so).
  IF v_match IS NULL AND v_gid IS NULL AND EXISTS (SELECT 1 FROM public.auto_account_contact_groups bl
     WHERE bl.id=ANY(v_lists) AND NOT coalesce(bl.account_id=ANY(v_nick), false)) THEN v_need:=true; END IF;
 END IF;

 -- 2. Nhóm data (Số điện thoại / Zalo User): liên hệ loại SĐT so SĐT (uid = SĐT chuẩn hoá), liên hệ Zalo so Global ID (hoặc so thẳng
 -- Zalo ID riêng khi liên hệ thuộc tài khoản cùng nick).
 IF v_match IS NULL THEN
  SELECT COALESCE(array_agg(g.id),'{}'), COALESCE(bool_or(ci.code='zalo_person'),false), COALESCE(bool_or(ci.code='phone'),false)
   INTO v_groups, v_has_person, v_has_phone_group
   FROM public.auto_account_contact_groups g JOIN public.category_item ci ON ci.id=g.data_type_category_item_id AND ci.code IN ('phone','zalo_person')
   WHERE g.id=ANY(private.aka_agent_send_exclusion_ids(p_selection->'dataGroupIds')) AND g.purpose='data_group' AND NOT g.is_delete
     AND g.organization_id=p_campaign.organization_id;
  IF cardinality(v_groups)>0 THEN
   -- Nhóm khớp theo SĐT và theo Global ID xếp chung theo tên, id (một người có thể ở cả Nhóm SĐT lẫn Nhóm Zalo UID).
   SELECT jsonb_build_object('kind','data_group','id',g.id,'name',g.name,'note',format('Có trong Nhóm data “%s”.',g.name)) INTO v_match
    FROM (
     SELECT m.group_id FROM unnest(v_phones) p(ph) CROSS JOIN LATERAL (
       SELECT ct.id FROM public.auto_account_contacts ct WHERE ct.account_id IS NULL AND ct.contact_type='phone' AND ct.uid=p.ph
         AND ct.organization_id=p_campaign.organization_id AND NOT ct.is_delete
       UNION ALL
       SELECT k.id FROM unnest(v_accounts) a(id) CROSS JOIN LATERAL (
         SELECT ct.id FROM public.auto_account_contacts ct WHERE ct.account_id=a.id AND ct.contact_type='phone' AND ct.uid=p.ph AND NOT ct.is_delete OFFSET 0) k
     ) cand
     JOIN public.auto_account_contact_group_members m ON m.contact_id=cand.id AND m.group_id=ANY(v_groups) AND NOT m.is_delete
     UNION ALL
     SELECT m.group_id FROM unnest(v_gid_accounts) a(id)
      CROSS JOIN LATERAL (SELECT zu.zalo_uid FROM public.zalo_users zu WHERE v_has_person AND zu.account_id=a.id AND zu.global_id=v_gid
        AND zu.global_id IS NOT NULL AND zu.global_id<>'' AND private.aka_agent_zalo_user_gid_trusted(zu.raw_payload, zu.global_id) OFFSET 0) zu
      JOIN public.auto_account_contacts ct ON ct.account_id=a.id AND ct.contact_type='person' AND ct.uid=zu.zalo_uid AND NOT ct.is_delete
      JOIN public.auto_account_contact_group_members m ON m.contact_id=ct.id AND m.group_id=ANY(v_groups) AND NOT m.is_delete
     UNION ALL
     SELECT m.group_id FROM unnest(v_nick) a(id)
      JOIN public.auto_account_contacts ct ON v_has_person AND ct.account_id=a.id AND ct.contact_type='person' AND ct.uid=v_uid AND NOT ct.is_delete
       AND ct.organization_id=p_campaign.organization_id
      JOIN public.auto_account_contact_group_members m ON m.contact_id=ct.id AND m.group_id=ANY(v_groups) AND NOT m.is_delete
    ) h JOIN public.auto_account_contact_groups g ON g.id=h.group_id
    ORDER BY g.name, g.id LIMIT 1;
   -- V770: mọi người trong nhóm đều quét bằng chính Zalo đang gửi (hoặc tài khoản cùng nick): đã so thẳng Zalo ID riêng ở trên, không khớp là
   -- không có trong nhóm. Chỉ cần Global ID khi nhóm còn người khác: của tài khoản khác, không ghi tài khoản, Zalo ID không phải dãy số, hoặc lưu từ
   -- trước khi Zalo đang gửi xuất hiện (tài khoản đã đổi Zalo: Zalo ID quét bằng Zalo cũ không so được). Xét ở lần kết luận (p_final) vì phải đọc cả nhóm.
   IF v_match IS NULL AND v_has_person AND v_gid IS NULL AND NOT v_need THEN
    IF NOT COALESCE(p_final,false) OR COALESCE(v_uid,'') !~ '^[0-9]+$' THEN v_need:=true;
    ELSE
     v_need:=EXISTS(WITH me AS MATERIALIZED (SELECT COALESCE(za.created_at, ca.created_at) since FROM public.auto_accounts a
         LEFT JOIN public.zalo_accounts za ON za.id=a.zalo_account_id
         LEFT JOIN public.chat_zalo_account_organization ao ON ao.auto_account_id=a.id
         LEFT JOIN public.chat_zalo_account ca ON ca.id=ao.chat_zalo_account_id WHERE a.id=p_account LIMIT 1)
      SELECT 1 FROM public.auto_account_contact_groups g
       JOIN public.category_item ci ON ci.id=g.data_type_category_item_id AND ci.code='zalo_person'
       CROSS JOIN LATERAL (SELECT m.contact_id FROM public.auto_account_contact_group_members m WHERE m.group_id=g.id AND NOT m.is_delete OFFSET 0) m
       CROSS JOIN LATERAL (SELECT ct.account_id, ct.organization_id, ct.contact_type, ct.uid, ct.created_at FROM public.auto_account_contacts ct
         WHERE ct.id=m.contact_id AND NOT ct.is_delete OFFSET 0) ct
      WHERE g.id=ANY(v_groups) AND NOT COALESCE(ct.account_id=ANY(v_nick) AND ct.contact_type='person'
        AND ct.organization_id=p_campaign.organization_id AND ct.uid ~ '^[0-9]+$' AND ct.created_at>=(SELECT me.since FROM me), false));
    END IF;
   END IF;
   IF v_match IS NULL AND v_has_phone_group AND v_phone IS NULL AND v_gid IS NULL THEN v_need:=true; END IF;
  END IF;
 END IF;

 -- 3. Chiến dịch đã gửi: data của chiến dịch đó có cùng SĐT, hoặc có Zalo ID riêng của cùng người (Zalo ID của data thuộc Global ID ở
 -- tài khoản đã gửi, hoặc kết quả gửi ghi Global ID đó, hoặc tài khoản đã gửi cùng nick và cùng Zalo ID), và đã nhận tin nhắn (bạn bè /
 -- người lạ) thành công. Zalo ID riêng có thể trùng giữa các nick (đo 25/11) nên không so Zalo ID khác nick. Tra qua
 -- idx_campaign_input_cooldown_phone / _uid rồi idx_campaign_details_input_data_id.
 IF v_match IS NULL AND cardinality(private.aka_agent_send_exclusion_ids(p_selection->'sentCampaignIds'))>0 THEN
  v_gid_uids:='{}';
  IF v_gid IS NOT NULL THEN
   -- Mọi Zalo ID riêng của Global ID ở các tài khoản Zalo của tổ chức (tính một lần cho mọi chiến dịch).
   SELECT COALESCE(array_agg(DISTINCT lower(btrim(zu.zalo_uid))),'{}') INTO v_gid_uids FROM unnest(v_gid_accounts) a(id)
    CROSS JOIN LATERAL (SELECT zu.zalo_uid FROM public.zalo_users zu WHERE zu.account_id=a.id AND zu.global_id=v_gid AND zu.global_id IS NOT NULL AND zu.global_id<>''
      AND private.aka_agent_zalo_user_gid_trusted(zu.raw_payload, zu.global_id) OFFSET 0) zu
    WHERE btrim(zu.zalo_uid)<>'';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT u),'{}') INTO v_cand_uids FROM unnest(v_gid_uids || CASE WHEN v_uid IS NOT NULL THEN ARRAY[lower(v_uid)] ELSE '{}'::text[] END) u;
 END IF;
 IF v_match IS NULL THEN
  v_sent:=ARRAY(SELECT c.id FROM public.auto_campaigns c
    WHERE c.id=ANY(private.aka_agent_send_exclusion_ids(p_selection->'sentCampaignIds')) AND c.staff_id=p_campaign.staff_id
      AND c.organization_id=p_campaign.organization_id AND c.id IS DISTINCT FROM p_campaign.id ORDER BY c.id);
  IF cardinality(v_sent)>0 THEN
   IF v_gid IS NULL THEN v_need:=true; END IF;
   -- V666: một lượt tra cho mọi chiến dịch đã chọn (trước: mỗi chiến dịch tra lại mọi data có SĐT / Zalo ID đó). Lấy chiến dịch id nhỏ
   -- nhất có khớp, ngày gửi mới nhất của chiến dịch đó (như vòng lặp cũ).
   SELECT h.cid, max(h.at) INTO v_hit, v_at FROM (
     SELECT i.campaign_id cid, dd.created_at at FROM unnest(v_phones) p(ph)
      CROSS JOIN LATERAL (SELECT i.id, i.campaign_id FROM public.auto_campaign_input_data i WHERE md5(public.normalize_phone(i.phone))=md5(p.ph)
        AND i.phone IS NOT NULL AND btrim(i.phone)<>'' AND i.campaign_id+0=ANY(v_sent) OFFSET 0) i
      CROSS JOIN LATERAL (SELECT d.created_at FROM public.auto_campaign_details d WHERE d.input_data_id=i.id AND d.campaign_id+0=i.campaign_id
       AND d.action_code IN ('zalo_message_friend','zalo_message_stranger') AND NOT d.is_delete
       AND (d.policy_snapshot->>'operationState'='committed' OR (d.policy_snapshot->>'operationState' IS NULL AND d.status IN ('thành công','đã gửi','đã nhận','đã xem','đã click'))) OFFSET 0) dd
     UNION ALL
     SELECT i.campaign_id, dd.created_at FROM unnest(COALESCE(v_cand_uids,'{}'::text[])) u(uid)
      CROSS JOIN LATERAL (SELECT i.id, i.campaign_id, btrim(i.uid) iuid FROM public.auto_campaign_input_data i WHERE md5(lower(btrim(i.uid)))=md5(u.uid)
        AND i.uid IS NOT NULL AND btrim(i.uid)<>'' AND i.campaign_id+0=ANY(v_sent) OFFSET 0) i
      CROSS JOIN LATERAL (SELECT d.created_at FROM public.auto_campaign_details d WHERE d.input_data_id=i.id AND d.campaign_id+0=i.campaign_id
       AND d.action_code IN ('zalo_message_friend','zalo_message_stranger') AND NOT d.is_delete
       AND (d.policy_snapshot->>'operationState'='committed' OR (d.policy_snapshot->>'operationState' IS NULL AND d.status IN ('thành công','đã gửi','đã nhận','đã xem','đã click')))
       AND ((v_uid IS NOT NULL AND d.account_id=ANY(v_nick) AND lower(i.iuid)=lower(v_uid))
         OR (v_gid IS NOT NULL AND private.aka_agent_zalo_gid_ok(d.account_id,v_gid) AND (
           NULLIF(btrim(d.data->'target'->>'globalId'),'')=v_gid
           OR EXISTS(SELECT 1 FROM public.zalo_users zu WHERE zu.account_id=d.account_id AND zu.zalo_uid=i.iuid AND zu.global_id=v_gid
             AND private.aka_agent_zalo_user_gid_trusted(zu.raw_payload, zu.global_id)))))
       OFFSET 0) dd
    ) h GROUP BY h.cid ORDER BY h.cid LIMIT 1;
   IF v_hit IS NOT NULL THEN
    SELECT jsonb_build_object('kind','campaign','id',c.id,'name',c.name,'sentAt',v_at,
     'note',format('Đã được gửi ở chiến dịch “%s” ngày %s.',c.name,to_char(timezone('Asia/Ho_Chi_Minh',v_at),'DD/MM'))) INTO v_match
     FROM public.auto_campaigns c WHERE c.id=v_hit;
   END IF;
  END IF;
 END IF;

 RETURN jsonb_build_object('match',v_match,'globalId',v_gid,'globalIdFrom',v_gid_from,'phone',v_phone,
  'needGlobalId',v_match IS NULL AND v_need,
  'unknown',CASE WHEN v_match IS NULL AND v_need AND p_final THEN 'Chưa xác định được khách để kiểm tra loại trừ.' END);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.aka_agent_engine_classify_signal(p_platform text, p_action_code text, p_phase text, p_signal jsonb)
 RETURNS TABLE(error_code text, rule_id bigint, matched_by text, is_catch_all boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_kind text := lower(coalesce(p_signal->>'kind', ''));
  v_code text := coalesce(p_signal->>'code', '');
  v_msg text := coalesce(p_signal->>'message', '');
  v_direct text := nullif(p_signal->>'errorCode', '');
BEGIN
  -- Không tải được tệp của chiến dịch từ kho vì mạng, chưa gửi gì: thử lại sau vài phút thay vì mã tệp tạm dừng chiến dịch ngay (câu dừng sau N lần
  -- liền ở report_v1 mới nói tới tệp). Xét trước mã nơi chạy gửi kèm vì nơi chạy luôn gửi kèm mã tệp.
  IF p_phase = 'before_send' AND coalesce(v_direct, 'err_media_file_missing') = 'err_media_file_missing'
     AND (v_msg ~ 'Không dùng được media ".*cloud URL không tải được \((fetch failed|terminated|(The|This) operation was aborted|HTTP (408|425|429|5[0-9][0-9]))' OR v_msg ~ '^Không tải được media chiến dịch .*: (fetch failed|terminated|(The|This) operation was aborted|HTTP (408|425|429|5[0-9][0-9]))')
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = 'err_engine_media_unreachable' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT 'err_engine_media_unreachable'::text, NULL::bigint, 'media_download'::text, false;
    RETURN;
  END IF;
  -- Zalo trả 112 cho yêu cầu tải ảnh / video / tệp lên khi chưa có yêu cầu gửi tin nào (số đo hàng rào media của lần gửi): người nhận chưa nhận
  -- gì, không phải nội dung quá dài; thử lại như lỗi mạng. Lượt chữ đã tới trước (content_then_media) là giao một phần, giữ như cũ.
  IF v_kind = 'zalo_code' AND v_code = '112' AND p_action_code IN ('zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group')
     AND p_signal->'media'->>'zaloRequestStarted' = 'false' AND coalesce(p_signal->'media'->>'uploads', '') ~ '^[1-9][0-9]*$'
     AND coalesce(p_signal->'media'->>'sequence', '') <> 'content_then_media'
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = 'err_engine_zalo_upload_rejected' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT 'err_engine_zalo_upload_rejected'::text, NULL::bigint, 'media_upload'::text, false;
    RETURN;
  END IF;
  IF v_direct IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = v_direct AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT v_direct, NULL::bigint, 'direct'::text, false;
    RETURN;
  END IF;
  -- Cần hồ sơ của người nhận để kiểm loại trừ gửi mà Zalo trả lời là tài khoản đã hết phiên: báo hết phiên như mọi bước khác (data về hàng đợi, tài
  -- khoản "chưa đăng nhập"), không giữ data với mã không đọc được hồ sơ.
  IF v_kind = 'engine' AND v_code = 'profile_unavailable' AND v_msg ~ '(zpw_sek bị thiếu hoặc không đúng|Chưa có session Zalo)'
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = 'err_zalo_session_invalid' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT 'err_zalo_session_invalid'::text, NULL::bigint, 'profile_session'::text, false;
    RETURN;
  END IF;
  -- V770: cần hồ sơ của người nhận để kiểm loại trừ gửi mà đọc không được vì tài khoản / đường truyền, không phải vì người nhận: Zalo giới hạn tài khoản
  -- (mã 221) thì nghỉ rồi thử lại; lỗi mạng, proxy như mọi bước đọc Zalo khác. Zalo không trả hồ sơ thì theo luật bên dưới (EXC06).
  IF v_kind = 'engine' AND v_code = 'profile_unavailable' THEN
    v_direct := CASE WHEN position('Vượt quá số request cho phép' IN v_msg) > 0 THEN 'err_engine_zalo_profile_limited'
                     WHEN position('Proxy connection ended before receiving CONNECT response' IN v_msg) > 0 THEN 'err_proxy_failed'
                     WHEN v_msg ~ '(fetch failed|terminated|socket hang up|other side closed|network error|\m(ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|EPIPE)\M|Failed to parse response data|Request failed with status code (408|425|429|5[0-9][0-9]))' THEN 'err_network_offline' END;
    IF v_direct IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = v_direct AND e.is_active AND NOT e.is_delete) THEN
      RETURN QUERY SELECT v_direct, NULL::bigint, 'profile_read'::text, false;
      RETURN;
    END IF;
  END IF;
  -- Thứ tự: mã chính xác > câu lỗi (message_like) > mọi mã của đúng loại tín hiệu ('*') > bắt-tất-cả (engine '*').
  -- Cùng hạng thì luật của nền tảng trước luật 'system', có thao tác trước không thao tác, có pha trước không pha.
  RETURN QUERY
  SELECT r.error_code, r.id, r.signal_kind, (r.pattern = '*')
  FROM public.auto_outcome_signal_rules r
  JOIN public.auto_error e ON e.error_code = r.error_code AND e.is_active AND NOT e.is_delete
  WHERE r.is_active
    AND r.platform IN (p_platform, 'system')
    AND (r.action_code IS NULL OR r.action_code = p_action_code)
    AND (r.phase IS NULL OR r.phase = p_phase)
    AND (
      (r.signal_kind NOT IN ('message_like', 'engine') AND r.signal_kind = v_kind AND (r.pattern = v_code OR r.pattern = '*'))
      OR (r.signal_kind = 'engine' AND r.pattern <> '*' AND v_kind = 'engine' AND r.pattern = v_code)
      OR (r.signal_kind = 'message_like' AND v_msg <> '' AND v_msg ILIKE r.pattern)
      OR (r.signal_kind = 'engine' AND r.pattern = '*')
    )
  ORDER BY
    CASE WHEN r.signal_kind = 'engine' AND r.pattern = '*' THEN 3 WHEN r.pattern = '*' THEN 2
         WHEN r.signal_kind = 'message_like' THEN 1 ELSE 0 END,
    (r.platform = 'system'), (r.action_code IS NULL), (r.phase IS NULL), r.priority, r.id
  LIMIT 1;
END $function$
;

DO $postmatch$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '3b04a73c3dac236b3ca43d06adf0d1f8' THEN
    RAISE EXCEPTION 'Thân so khớp loại trừ mới không như bản sinh (md5 %, cần 3b04a73c3dac236b3ca43d06adf0d1f8)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postmatch$;
DO $post1$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'd5701bf01895fc11a0b7cb821b344f66' THEN
    RAISE EXCEPTION 'Thân phân loại mới không như bản sinh (md5 %, cần d5701bf01895fc11a0b7cb821b344f66)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $post1$;

DO $post$
DECLARE
  v text;
  n integer;
  t text;
  p jsonb;
BEGIN
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Vượt quá số request cho phép"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_limited' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_profile_limited', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Zalo trả lỗi: Vượt quá số request cho phép (221)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_limited' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_profile_limited', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: request to https://profile-wpa.chat.zalo.me/api/social/friend/getprofiles/v2 failed, reason: read ECONNRESET"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: connect ETIMEDOUT 10.0.0.1:443"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: socket hang up"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Request failed with status code 502"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Failed to parse response data"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Proxy connection ended before receiving CONNECT response"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_proxy_failed' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_proxy_failed', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: zpw_sek bị thiếu hoặc không đúng"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Chưa có session Zalo"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Zalo không trả hồ sơ"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Stop retry"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Lỗi không xác định"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Request failed with status code 403"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"send_exclusion_unknown","message":"Chưa xác định được khách để kiểm tra loại trừ."}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_send_exclusion_unknown' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_send_exclusion_unknown', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"send_exclusion_unknown","message":"Vượt quá số request cho phép"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_send_exclusion_unknown' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_send_exclusion_unknown', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"uid_other_account","message":"UID được quét bằng tài khoản Zalo khác"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_uid_other_account' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger ra %, cần err_engine_zalo_uid_other_account', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Vượt quá số request cho phép"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_limited' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_profile_limited', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Zalo trả lỗi: Vượt quá số request cho phép (221)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_limited' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_profile_limited', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: request to https://profile-wpa.chat.zalo.me/api/social/friend/getprofiles/v2 failed, reason: read ECONNRESET"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: connect ETIMEDOUT 10.0.0.1:443"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: socket hang up"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Request failed with status code 502"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Failed to parse response data"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Proxy connection ended before receiving CONNECT response"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_proxy_failed' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_proxy_failed', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: zpw_sek bị thiếu hoặc không đúng"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Chưa có session Zalo"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Zalo không trả hồ sơ"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Stop retry"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Lỗi không xác định"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Request failed with status code 403"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"send_exclusion_unknown","message":"Chưa xác định được khách để kiểm tra loại trừ."}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_send_exclusion_unknown' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_send_exclusion_unknown', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"send_exclusion_unknown","message":"Vượt quá số request cho phép"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_send_exclusion_unknown' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_send_exclusion_unknown', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"uid_other_account","message":"UID được quét bằng tài khoản Zalo khác"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_uid_other_account' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend ra %, cần err_engine_zalo_uid_other_account', coalesce(v, 'không có'); END IF;
  FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
    p := public.aka_agent_engine_resolve_policy('err_engine_zalo_profile_limited', NULL, 'zalo_message_stranger', NULL, t, 'before_send');
    IF NOT (p @> '{"log_template":"Zalo đang giới hạn tài khoản nên chưa kiểm tra được người này có thuộc danh sách loại trừ không","campaign_note_template":"Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ","detail_mode":"suppress","quota_effect":"no_count","target_streak_effect":"increment","streak_threshold":3,"target_effect":"requeue","remaining_steps":"skip","lock_action_codes":["zalo_message_stranger"],"lock_mode":"fixed_minutes","lock_minutes":5,"run_effect":"end_unit","pace_mode":"none","campaign_effect":"hold","campaign_hold_minutes":60,"account_effect":"none","login_effect":"none"}'::jsonb) THEN RAISE EXCEPTION 'Chính sách zalo_message_stranger × % chưa đúng: %', t, p; END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
    p := public.aka_agent_engine_resolve_policy('err_engine_zalo_profile_limited', NULL, 'zalo_message_friend', NULL, t, 'before_send');
    IF NOT (p @> '{"log_template":"Zalo đang giới hạn tài khoản nên chưa kiểm tra được người này có thuộc danh sách loại trừ không","campaign_note_template":"Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ","detail_mode":"suppress","quota_effect":"no_count","target_streak_effect":"increment","streak_threshold":3,"target_effect":"requeue","remaining_steps":"skip","lock_action_codes":["zalo_message_friend"],"lock_mode":"fixed_minutes","lock_minutes":5,"run_effect":"end_unit","pace_mode":"none","campaign_effect":"hold","campaign_hold_minutes":60,"account_effect":"none","login_effect":"none"}'::jsonb) THEN RAISE EXCEPTION 'Chính sách zalo_message_friend × % chưa đúng: %', t, p; END IF;
  END LOOP;
  v := public.aka_agent_engine_wait_note('err_engine_zalo_profile_limited', timestamptz '2026-12-12 05:36:00+00');
  IF v NOT LIKE '⏳ Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ, chạy tiếp lúc %12:36% (Z221)' THEN RAISE EXCEPTION 'Câu chờ sai: %', v; END IF;
  SELECT count(*) INTO n FROM v770_before b
   WHERE (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION '% cặp (mã, thao tác, nơi chạy, pha) của mã khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v770_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
END $post$;

COMMIT;
