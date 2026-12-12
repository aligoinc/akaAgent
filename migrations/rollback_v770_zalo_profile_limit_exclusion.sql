-- Gỡ V770: trả private.aka_agent_send_exclusion_match và aka_agent_engine_classify_signal về thân đọc 12/12/2026, bỏ chính sách và tắt mã err_engine_zalo_profile_limited.
-- Khoá thao tác đang mang mã này tự hết theo giờ của nó. Sinh bằng scripts/build-v770-sql.cjs. Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $prematch$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '3b04a73c3dac236b3ca43d06adf0d1f8' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean) không phải bản V770, dừng (md5 %, cần 3b04a73c3dac236b3ca43d06adf0d1f8)', coalesce(v_md5, 'không có hàm');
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
  IF v_md5 IS DISTINCT FROM 'd5701bf01895fc11a0b7cb821b344f66' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal(text,text,text,jsonb) không phải bản V770, dừng (md5 %, cần d5701bf01895fc11a0b7cb821b344f66)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $pre1$;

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
   IF v_match IS NULL AND v_has_person AND v_gid IS NULL THEN v_need:=true; END IF;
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

DELETE FROM public.auto_outcome_policies WHERE source = 'v770' AND error_code = 'err_engine_zalo_profile_limited';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = 'err_engine_zalo_profile_limited';

DO $postmatch$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_send_exclusion_match(auto_campaigns,bigint,jsonb,text,text,text,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '1fdc59611507e67bb6d0db7ea8766b67' THEN
    RAISE EXCEPTION 'Thân so khớp loại trừ sau khi gỡ không như bản đã đọc (md5 %, cần 1fdc59611507e67bb6d0db7ea8766b67)', coalesce(v_md5, 'không có hàm');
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
  IF v_md5 IS DISTINCT FROM '4af5d0ffef08dc3c313f56e70fbe2cc5' THEN
    RAISE EXCEPTION 'Thân phân loại sau khi gỡ không như bản đã đọc (md5 %, cần 4af5d0ffef08dc3c313f56e70fbe2cc5)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $post1$;
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v770_zalo_profile_limit_exclusion';
  END IF;
END $ledger$;
COMMIT;
