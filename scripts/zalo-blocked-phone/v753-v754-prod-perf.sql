-- Đo hiệu năng V753 / V754 trên production, KHÔNG ghi gì: bản sao hàm trong pg_temp, cả giao dịch ROLLBACK.
-- Chạy: supabase db query --linked --workdir <checkout đã link> -f <đường dẫn tuyệt đối tới tệp này> -o json
-- Đo: precheck_on hiện có và blocked_phone_on mới cho mọi chiến dịch SĐT đang chờ / chạy / tạm dừng (2 lượt), danh sách V754 cho mọi tài
-- khoản bật, blocked_phone_match cho 20 data đầu hàng đợi của mỗi chiến dịch bật. Kết quả 10/12/2026: docs/ZALO_BLOCKED_BY_ACCOUNT_PHONE_PLAN.md mục 11.
BEGIN;
SET LOCAL statement_timeout = '110s';
CREATE FUNCTION pg_temp.blocked_on(p_campaign public.auto_campaigns, p_account bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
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
CREATE FUNCTION pg_temp.blocked_match(p_campaign public.auto_campaigns, p_account bigint, p_phone text, p_uid text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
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
 IF NOT pg_temp.blocked_on(p_campaign, p_account) THEN RETURN NULL; END IF;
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
CREATE FUNCTION pg_temp.blocked_list(p_account bigint, p_org bigint) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $f$
DECLARE v_nick bigint[]; v_uids jsonb; v_gids jsonb;
BEGIN
  v_nick := private.aka_agent_zalo_same_nick_accounts(p_account);
  WITH people AS (
    SELECT private.aka_agent_uid_guard_norm(z.zalo_uid) AS uid,
           CASE WHEN private.aka_agent_zalo_user_gid_trusted(z.raw_payload, z.global_id) THEN NULLIF(btrim(coalesce(z.global_id, '')), '') END AS gid
      FROM public.zalo_users z
     WHERE z.account_id = ANY (v_nick) AND z.is_blocked = 1
    UNION ALL
    SELECT private.aka_agent_uid_guard_norm(u.zalo_id), NULLIF(btrim(coalesce(u.global_id, '')), '')
      FROM public.chat_zalo_account_organization ao
      JOIN public.chat_zalo_account_user u ON u.chat_zalo_account_id = ao.chat_zalo_account_id AND u.is_blocked = true
     WHERE ao.auto_account_id = ANY (v_nick) AND ao.organization_id = p_org
  )
  SELECT coalesce((SELECT jsonb_agg(x.uid ORDER BY x.uid) FROM (SELECT DISTINCT p.uid FROM people p WHERE p.uid IS NOT NULL LIMIT 5000) x), '[]'::jsonb),
         coalesce((SELECT jsonb_agg(x.gid ORDER BY x.gid) FROM (SELECT DISTINCT p.gid FROM people p WHERE p.gid IS NOT NULL LIMIT 5000) x), '[]'::jsonb)
    INTO v_uids, v_gids;
  RETURN jsonb_build_object('uids', v_uids, 'globalIds', v_gids);
END $f$;
CREATE TEMP TABLE camps ON COMMIT DROP AS
  SELECT c.* FROM public.auto_campaigns c
   WHERE c.action_id = 'zalo_message_phone' AND NOT coalesce(c.is_delete,false) AND c.status IN ('chờ xử lý','đang chạy','tạm dừng') AND c.account_id IS NOT NULL;
CREATE TEMP TABLE t_on (id bigint, kind text, ms double precision, on_ boolean) ON COMMIT DROP;
CREATE TEMP TABLE t_list (account_id bigint, ms double precision, n_uid int, n_gid int) ON COMMIT DROP;
CREATE TEMP TABLE t_match (id bigint, ms double precision, hit boolean) ON COMMIT DROP;
DO $d$
DECLARE c public.auto_campaigns; t0 timestamptz; v boolean; j jsonb; pass int; d record; nt text;
BEGIN
  FOR pass IN 1..2 LOOP
    FOR c IN SELECT * FROM camps LOOP
      t0 := clock_timestamp(); v := private.aka_agent_send_exclusion_precheck_on(c, c.account_id);
      INSERT INTO t_on VALUES (c.id, 'old_precheck_on_p'||pass, extract(epoch from clock_timestamp()-t0)*1000, v);
      t0 := clock_timestamp(); v := pg_temp.blocked_on(c, c.account_id);
      INSERT INTO t_on VALUES (c.id, 'blocked_on_p'||pass, extract(epoch from clock_timestamp()-t0)*1000, v);
    END LOOP;
  END LOOP;
  FOR c IN SELECT DISTINCT ON (x.account_id) x.* FROM camps x JOIN t_on o ON o.id = x.id AND o.kind='blocked_on_p2' AND o.on_ LOOP
    FOR pass IN 1..2 LOOP
      t0 := clock_timestamp(); j := pg_temp.blocked_list(c.account_id, c.organization_id);
      IF pass = 2 THEN INSERT INTO t_list VALUES (c.account_id, extract(epoch from clock_timestamp()-t0)*1000, jsonb_array_length(j->'uids'), jsonb_array_length(j->'globalIds')); END IF;
    END LOOP;
  END LOOP;
  FOR c IN SELECT x.* FROM camps x JOIN t_on o ON o.id = x.id AND o.kind='blocked_on_p2' AND o.on_ LOOP
    FOR d IN SELECT id, phone, uid FROM public.auto_campaign_input_data WHERE campaign_id = c.id AND status = 'chờ xử lý' AND coalesce(is_delete,false) = false ORDER BY id + 0 LIMIT 20 LOOP
      t0 := clock_timestamp(); nt := pg_temp.blocked_match(c, c.account_id, d.phone, d.uid);
      INSERT INTO t_match VALUES (d.id, extract(epoch from clock_timestamp()-t0)*1000, nt IS NOT NULL);
    END LOOP;
  END LOOP;
END $d$;
SELECT json_build_object(
  'campaigns', (SELECT count(*) FROM camps),
  'on', (SELECT json_object_agg(kind, s) FROM (SELECT kind, json_build_object('n',count(*),'true',count(*) FILTER (WHERE on_),'avg',round(avg(ms)::numeric,3),'p50',round(percentile_cont(0.5) within group (order by ms)::numeric,3),'p99',round(percentile_cont(0.99) within group (order by ms)::numeric,3),'max',round(max(ms)::numeric,2),'sum_ms',round(sum(ms)::numeric,1)) s FROM t_on GROUP BY kind) q),
  'list', (SELECT json_build_object('accounts',count(*),'avg',round(avg(ms)::numeric,3),'p99',round(percentile_cont(0.99) within group (order by ms)::numeric,3),'max',round(max(ms)::numeric,2),'max_uid',max(n_uid),'max_gid',max(n_gid)) FROM t_list),
  'match', (SELECT json_build_object('n',count(*),'hits',count(*) FILTER (WHERE hit),'avg',round(avg(ms)::numeric,3),'p99',round(percentile_cont(0.99) within group (order by ms)::numeric,3),'max',round(max(ms)::numeric,2)) FROM t_match)
) AS r;
ROLLBACK;
