-- V700: Trợ lý aka trả lời "hôm nay tôi nên làm gì để có khách, bán được hàng" (đợt 1 + phần DB của đợt 2).
-- Phương án và số đo: akaAgentWebApp docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md (anh chốt 01/12/2026).
--
--  1. auto_campaign_detail_zalo_engagement thêm followed_up_at (tài khoản đã nhắn lại người đó sau khi họ trả lời / kết bạn)
--     và reply_kind (loại câu trả lời đầu tiên, phân loại trên máy, không lưu nội dung). Hai cột NULL, không viết lại bảng.
--  2. aka_agent_followup_campaign_engagement: app (Desktop / App Server; Fly sau) ghi hai giá trị trên, cùng khuôn xác thực với
--     aka_agent_record_campaign_engagement.
--  3. private.auto_assistant_business_profiles + aka_agent_assistant_business_profile_v1 (service_role): hồ sơ kinh doanh.
--  4. aka_agent_assistant_sales_today_v1 (service_role, chỉ đọc): gom dữ liệu cho bộ trả lời (`/data/today` của API việc).
--  5. auto_system_settings ai_assistant.sales_today = {"audience":"admin_akabiz"} (off / admin_akabiz / all; chính hàm đọc mỗi lượt). Bật cho mọi khách
--     sau khi anh đọc 10 câu trả lời của admin akaBiz (docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 10): {"audience":"all"}.
-- Hai chỉ mục một phần cho hàm (4) ở migration_v700_aka_assistant_sales_today_index.sql (CONCURRENTLY, chạy riêng, sau tệp này).
-- CREATE FUNCTION làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v700_%') THEN
    RAISE EXCEPTION 'V700 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regprocedure('public.auto_assert_automation_identity(bigint,bigint,text,text)') IS NULL THEN
    RAISE EXCEPTION 'V700: thiếu auto_assert_automation_identity';
  END IF;
  IF to_regclass('public.auto_campaign_detail_zalo_engagement') IS NULL THEN
    RAISE EXCEPTION 'V700: thiếu bảng theo dõi tương tác';
  END IF;
END
$pre$;

-- 1. Hai cột mới (NULL, không mặc định: chỉ sửa danh mục, không viết lại bảng 780 MB).
ALTER TABLE public.auto_campaign_detail_zalo_engagement
  ADD COLUMN IF NOT EXISTS followed_up_at timestamptz,
  ADD COLUMN IF NOT EXISTS reply_kind text;
COMMENT ON COLUMN public.auto_campaign_detail_zalo_engagement.followed_up_at IS
  'V700: lần đầu tài khoản tự nhắn người này sau khi họ trả lời / đồng ý kết bạn (tin gửi tay hoặc chiến dịch).';
COMMENT ON COLUMN public.auto_campaign_detail_zalo_engagement.reply_kind IS
  'V700: loại câu trả lời đầu tiên (interest / short / refusal / auto / media / other), phân loại trên máy, không lưu nội dung.';

-- 2. Ghi "đã nhắn lại" và loại câu trả lời.
CREATE OR REPLACE FUNCTION public.aka_agent_followup_campaign_engagement(
  p_staff_id bigint, p_organization_id bigint, p_revision text, p_items jsonb,
  p_auth_username text DEFAULT NULL, p_auth_password text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '15s'
AS $function$
DECLARE
  v_enabled boolean; v_revision text; v_item jsonb; v_at timestamptz; v_kind text; v_reply text;
  v_account bigint; v_own text; v_target text; v_n integer; v_updated integer := 0;
BEGIN
  PERFORM public.auto_assert_automation_identity(p_staff_id, p_organization_id, p_auth_username, p_auth_password);
  IF p_staff_id IS NULL OR p_organization_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.org_staff WHERE id = p_staff_id AND organization_id = p_organization_id AND is_active = true) THEN
    RAISE EXCEPTION 'engagement_owner_invalid';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) > 500 THEN
    RAISE EXCEPTION 'engagement_batch_invalid';
  END IF;
  SELECT is_active AND NOT is_secret AND value = 'true', updated_at::text INTO v_enabled, v_revision
    FROM public.auto_system_settings WHERE key = 'zalo.campaign_engagement.enabled';
  IF v_enabled IS DISTINCT FROM true OR p_revision IS NULL OR p_revision::timestamptz IS DISTINCT FROM v_revision::timestamptz THEN
    RETURN jsonb_build_object('enabled', false, 'revision', v_revision, 'updated', 0);
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    v_target := nullif(btrim(coalesce(v_item->>'targetZaloUid', '')), '');
    v_own := nullif(btrim(coalesce(v_item->>'accountZaloUid', '')), '');
    BEGIN
      v_account := (v_item->>'accountId')::bigint;
      v_at := (v_item->>'at')::timestamptz;
    EXCEPTION WHEN others THEN
      CONTINUE;
    END;
    IF v_target IS NULL OR v_own IS NULL OR v_account IS NULL OR v_at IS NULL
       OR v_at > now() + interval '10 minutes' OR v_at < now() - interval '14 days' THEN
      CONTINUE;
    END IF;
    IF v_kind = 'followup' THEN
      -- Lượt có phản hồi / kết bạn trước tin này mà chưa có mốc nhắn lại. Tra theo chỉ mục target (org, staff, account, uid, target).
      UPDATE public.auto_campaign_detail_zalo_engagement e
         SET followed_up_at = v_at, updated_at = now()
       WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id AND e.account_id = v_account
         AND e.account_zalo_uid = v_own AND e.target_zalo_uid = v_target
         AND e.sent_at > now() - interval '30 days' AND e.followed_up_at IS NULL
         AND coalesce(e.responded_at, e.friended_at) IS NOT NULL
         AND coalesce(e.responded_at, e.friended_at) <= v_at;
      GET DIAGNOSTICS v_n = ROW_COUNT; v_updated := v_updated + v_n;
    ELSIF v_kind = 'reply' THEN
      v_reply := v_item->>'replyKind';
      IF v_reply NOT IN ('interest', 'short', 'refusal', 'auto', 'media', 'other') THEN CONTINUE; END IF;
      -- Câu trả lời đầu tiên: lượt đang theo dõi tại lúc đó, chưa có loại, và chưa có phản hồi sớm hơn quá 2 phút.
      UPDATE public.auto_campaign_detail_zalo_engagement e
         SET reply_kind = v_reply, updated_at = now()
       WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id AND e.account_id = v_account
         AND e.account_zalo_uid = v_own AND e.target_zalo_uid = v_target
         AND e.action_type = 'message' AND e.reply_kind IS NULL
         AND e.sent_at <= v_at AND e.tracking_until >= v_at
         AND (e.responded_at IS NULL OR e.responded_at >= v_at - interval '2 minutes');
      GET DIAGNOSTICS v_n = ROW_COUNT; v_updated := v_updated + v_n;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('enabled', true, 'revision', v_revision, 'updated', v_updated);
END
$function$;
REVOKE ALL ON FUNCTION public.aka_agent_followup_campaign_engagement(bigint,bigint,text,jsonb,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aka_agent_followup_campaign_engagement(bigint,bigint,text,jsonb,text,text)
  TO service_role, aka_agent_desktop, aka_agent_chat_api;

-- 3. Hồ sơ kinh doanh (mỗi nhân viên một dòng). Mỗi trường: {"value": text, "source": "customer"|"inferred", "at": iso}.
CREATE TABLE IF NOT EXISTS private.auto_assistant_business_profiles (
  staff_id bigint PRIMARY KEY,
  organization_id bigint NOT NULL,
  profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile) = 'object' AND octet_length(profile::text) <= 8192),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.auto_assistant_business_profiles FROM PUBLIC;
COMMENT ON TABLE private.auto_assistant_business_profiles IS
  'V700: hồ sơ kinh doanh của khách cho Trợ lý aka (bán gì, khách mục tiêu, khu vực, mức giá, kênh). Chỉ qua aka_agent_assistant_business_profile_v1.';

CREATE OR REPLACE FUNCTION public.aka_agent_assistant_business_profile_v1(
  p_action text, p_staff_id bigint, p_organization_id bigint, p_profile jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
SET statement_timeout TO '5s'
AS $function$
DECLARE
  v_fields constant text[] := ARRAY['sells', 'customers', 'area', 'priceRange', 'channels'];
  v_row private.auto_assistant_business_profiles%ROWTYPE;
  v_next jsonb; v_key text; v_val jsonb; v_text text; v_source text;
BEGIN
  IF p_staff_id IS NULL OR p_organization_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.org_staff WHERE id = p_staff_id AND organization_id = p_organization_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'staff_not_found');
  END IF;
  SELECT * INTO v_row FROM private.auto_assistant_business_profiles WHERE staff_id = p_staff_id AND organization_id = p_organization_id;
  IF p_action = 'get' THEN
    RETURN jsonb_build_object('ok', true, 'profile', coalesce(v_row.profile, '{}'::jsonb), 'updatedAt', v_row.updated_at);
  ELSIF p_action = 'delete' THEN
    DELETE FROM private.auto_assistant_business_profiles WHERE staff_id = p_staff_id AND organization_id = p_organization_id;
    RETURN jsonb_build_object('ok', true, 'profile', '{}'::jsonb);
  ELSIF p_action = 'save' THEN
    IF jsonb_typeof(p_profile) IS DISTINCT FROM 'object' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_profile');
    END IF;
    -- Chỉ nhận đúng 5 trường; giá trị rỗng / null là xoá trường đó. Trường không gửi giữ nguyên.
    v_next := coalesce(v_row.profile, '{}'::jsonb);
    FOR v_key, v_val IN SELECT key, value FROM jsonb_each(p_profile) LOOP
      IF NOT (v_key = ANY (v_fields)) THEN CONTINUE; END IF;
      IF jsonb_typeof(v_val) = 'object' THEN
        v_text := btrim(coalesce(v_val->>'value', '')); v_source := coalesce(v_val->>'source', 'customer');
      ELSIF jsonb_typeof(v_val) = 'string' THEN
        v_text := btrim(v_val #>> '{}'); v_source := 'customer';
      ELSE
        v_text := ''; v_source := 'customer';
      END IF;
      IF v_source NOT IN ('customer', 'inferred') THEN v_source := 'customer'; END IF;
      IF v_text = '' THEN
        v_next := v_next - v_key;
      ELSE
        v_next := v_next || jsonb_build_object(v_key, jsonb_build_object('value', left(v_text, 300), 'source', v_source, 'at', now()));
      END IF;
    END LOOP;
    INSERT INTO private.auto_assistant_business_profiles (staff_id, organization_id, profile, updated_at)
    VALUES (p_staff_id, p_organization_id, v_next, now())
    ON CONFLICT (staff_id) DO UPDATE SET profile = EXCLUDED.profile, organization_id = EXCLUDED.organization_id, updated_at = now();
    RETURN jsonb_build_object('ok', true, 'profile', v_next);
  END IF;
  RETURN jsonb_build_object('ok', false, 'code', 'invalid_action');
END
$function$;
REVOKE ALL ON FUNCTION public.aka_agent_assistant_business_profile_v1(text,bigint,bigint,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aka_agent_assistant_business_profile_v1(text,bigint,bigint,jsonb) TO service_role;

-- 3b. Phân loại câu trả lời (cùng luật với src/shared/zaloReplyKind.ts; kiểm scripts/assistant-sales-today/reply-kind-parity.cjs).
CREATE OR REPLACE FUNCTION private.aka_agent_reply_kind(p_type text, p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE
    WHEN x.ty IN ('chat.ecard', 'chat.delete', 'chat.undo') THEN 'system'
    WHEN x.ty IN ('chat.photo', 'chat.sticker', 'chat.video.msg', 'chat.voice', 'share.file', 'chat.gif', 'chat.doodle')
         AND btrim(x.t) = '' THEN 'media'
    WHEN x.t ~ '(cảm ơn|cám ơn|cam on)[^.!?]{0,30}(đã|da) (liên hệ|nhắn tin|quan tâm|lien he|nhan tin|quan tam)|tin nhắn tự động|tin nhan tu dong|trả lời tự động|tra loi tu dong|hiện (không|ko) (thể )?(trả lời|online)|sẽ (phản hồi|liên hệ lại|trả lời) (bạn|anh|chị|quý khách|sớm|ngay)|se (phan hoi|lien he lai|tra loi) (ban|anh|chi|som|ngay)|auto ?reply' THEN 'auto'
    WHEN x.t ~ '(không|khong|ko|hông|hong|(^|[ ,.!?])k) (cần|can|có nhu cầu|co nhu cau|quan tâm|quan tam|mua|vay|thích|thich)|(đừng|dung) (nhắn|gửi|nhan|gui)|làm phiền|lam phien|spam|(xóa|xoá|xoa) (kết bạn|ket ban|số|so)|nhầm số|nham so|sai số|không đăng ký|khong dang ky' THEN 'refusal'
    WHEN x.t ~ 'giá|gia bao|bao nhiêu|bao nhieu|tư vấn|tu van|thông tin|thong tin|chi tiết|chi tiet|(còn|con) (không|khong|ko|hàng|hang|phòng|phong|căn|can)|địa chỉ|dia chi|ở đâu|o dau|xem (nhà|nha|hàng|hang|mẫu|mau|thử|thu)|mua|(đặt|dat) (hàng|hang|cọc|coc|lịch|lich)|quan tâm|quan tam|lãi suất|lai suat|vay|hồ sơ|ho so|(^|[ ,.!?])(ib|inbox|sđt|sdt)($|[ ,.!?])|số điện thoại|liên hệ|lien he|báo giá|bao gia|gọi (lại|cho|em|anh|chị)|goi (lai|cho)|ship|[?]' THEN 'interest'
    WHEN char_length(btrim(x.t)) <= 12 THEN 'short'
    ELSE 'other'
  END
  FROM (SELECT lower(btrim(coalesce(p_type, ''))) AS ty, lower(coalesce(p_text, '')) AS t) x
$function$;
REVOKE ALL ON FUNCTION private.aka_agent_reply_kind(text,text) FROM PUBLIC;

-- 4. Dữ liệu "việc hôm nay" (chỉ đọc). Mọi tra cứu theo khoá / chỉ mục, mỗi phần có giới hạn dòng.
CREATE OR REPLACE FUNCTION public.aka_agent_assistant_sales_today_v1(p_staff_id bigint, p_organization_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
SET statement_timeout TO '20s'
AS $function$
DECLARE
  v_accounts bigint[]; v_zalo bigint[]; v_zalo_web bigint[]; v_fb bigint[]; v_chat bigint[];
  v_waiting jsonb; v_past jsonb; v_sourcing jsonb; v_ready jsonb; v_facebook jsonb; v_coverage jsonb; v_profile jsonb;
  v_tracked boolean; v_has_campaigns boolean; v_ran14 boolean; v_fb_campaigns bigint[];
  v_switch text; v_audience text;
BEGIN
  IF p_staff_id IS NULL OR p_organization_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.org_staff WHERE id = p_staff_id AND organization_id = p_organization_id) THEN
    RETURN jsonb_build_object('error', 'staff_not_found');
  END IF;

  -- Công tắc ai_assistant.sales_today: audience off / admin_akabiz / all. Không có dòng = all; giá trị hỏng = off.
  SELECT s.value INTO v_switch FROM public.auto_system_settings s
   WHERE s.key = 'ai_assistant.sales_today' AND s.is_active LIMIT 1;
  v_audience := CASE
    WHEN v_switch IS NULL THEN 'all'
    WHEN NOT pg_input_is_valid(v_switch, 'jsonb') THEN 'off'
    WHEN jsonb_typeof(v_switch::jsonb) = 'object' THEN coalesce(v_switch::jsonb->>'audience', 'off')
    ELSE 'off' END;
  IF v_audience = 'admin_akabiz' AND NOT EXISTS (
    SELECT 1 FROM public.org_staff WHERE id = p_staff_id AND coalesce(is_admin_akabiz, false)) THEN
    v_audience := 'off';
  END IF;
  IF v_audience NOT IN ('all', 'admin_akabiz') THEN
    RETURN jsonb_build_object('version', 1, 'enabled', false);
  END IF;

  SELECT coalesce(array_agg(a.id), '{}'),
         coalesce(array_agg(a.id) FILTER (WHERE a.flatform_type = 'zalo' AND a.login_status = 'đã đăng nhập'), '{}'),
         coalesce(array_agg(a.id) FILTER (WHERE a.flatform_type = 'zalo' AND a.login_status = 'đã đăng nhập' AND coalesce(a.is_zalo_show_web, false)), '{}'),
         coalesce(array_agg(a.id) FILTER (WHERE a.flatform_type = 'facebook' AND a.login_status = 'đã đăng nhập'), '{}')
    INTO v_accounts, v_zalo, v_zalo_web, v_fb
    FROM public.auto_accounts a
   WHERE a.staff_id = p_staff_id AND a.organization_id = p_organization_id AND NOT a.is_delete;

  -- Chỉ tính là "có Chat" khi liên kết Chat đã có hội thoại (có tổ chức mang liên kết mà Chat chưa đồng bộ gì).
  SELECT coalesce(array_agg(DISTINCT o.auto_account_id), '{}') INTO v_chat
    FROM public.chat_zalo_account_organization o
   WHERE o.organization_id = p_organization_id AND o.auto_account_id = ANY (v_accounts)
     AND EXISTS (SELECT 1 FROM public.chat_zalo_account_conversation cac
                  WHERE cac.chat_zalo_account_id = o.chat_zalo_account_id LIMIT 1);

  SELECT EXISTS (SELECT 1 FROM public.auto_campaign_detail_zalo_engagement e
                  WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id
                    AND e.tracking_until > now() - interval '7 days')
    INTO v_tracked;
  SELECT EXISTS (SELECT 1 FROM public.auto_campaigns c WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND NOT c.is_delete),
         EXISTS (SELECT 1 FROM public.auto_campaigns c WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id
                   AND c.last_run_at > now() - interval '14 days')
    INTO v_has_campaigns, v_ran14;

  -- Việc 1: khách đang chờ (trả lời thật hoặc đồng ý kết bạn trong 72 giờ). Mỗi (tài khoản, người) một mục, mới nhất trước.
  WITH ev AS MATERIALIZED (
    (SELECT e.campaign_detail_id, e.account_id, e.target_zalo_uid, e.sent_at, e.responded_at AS at, 'replied'::text AS event,
            e.reply_kind, e.followed_up_at
       FROM public.auto_campaign_detail_zalo_engagement e
      WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id
        AND e.responded_at IS NOT NULL AND e.responded_at > now() - interval '72 hours'
      ORDER BY e.responded_at DESC LIMIT 300)
    UNION ALL
    (SELECT e.campaign_detail_id, e.account_id, e.target_zalo_uid, e.sent_at, e.friended_at, 'friended',
            e.reply_kind, e.followed_up_at
       FROM public.auto_campaign_detail_zalo_engagement e
      WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id
        AND e.friended_at IS NOT NULL AND e.friended_at > now() - interval '72 hours'
      ORDER BY e.friended_at DESC LIMIT 300)
  ), one AS MATERIALIZED (
    SELECT DISTINCT ON (account_id, target_zalo_uid) *
      FROM ev ORDER BY account_id, target_zalo_uid, (event = 'replied') DESC, at DESC
  ), chat AS MATERIALIZED (
    -- Tổ chức có Chat: hội thoại tương ứng, tin đầu tiên khách gửi (loại + chữ để phân loại tại chỗ) và đã nhắn lại chưa.
    SELECT o.*, c.id AS conversation_id, c.public_id, fi.message_type AS first_type, fi.content_text AS first_text,
           EXISTS (SELECT 1 FROM public.chat_zalo_message m
                    WHERE m.organization_id = p_organization_id AND m.chat_zalo_conversation_id = c.id
                      AND m.is_self AND m.zalo_sent_at > o.at) AS chat_followed
      FROM one o
      JOIN LATERAL (SELECT ao.chat_zalo_account_id FROM public.chat_zalo_account_organization ao
                     WHERE ao.organization_id = p_organization_id AND ao.auto_account_id = o.account_id
                     ORDER BY ao.id DESC LIMIT 1) ao ON true
      JOIN LATERAL (SELECT cac.id FROM public.chat_zalo_account_conversation cac
                     WHERE cac.chat_zalo_account_id = ao.chat_zalo_account_id AND cac.zalo_id = o.target_zalo_uid
                       AND cac.conversation_type <> 'group' LIMIT 1) cac ON true
      JOIN LATERAL (SELECT c.id, c.public_id FROM public.chat_zalo_conversation c
                     WHERE c.organization_id = p_organization_id AND c.chat_zalo_account_conversation_id = cac.id LIMIT 1) c ON true
      LEFT JOIN LATERAL (SELECT m.message_type, m.content_text FROM public.chat_zalo_message m
                          WHERE m.organization_id = p_organization_id AND m.chat_zalo_conversation_id = c.id AND NOT m.is_self
                            AND m.zalo_sent_at >= o.sent_at AND m.zalo_sent_at <= o.at + interval '60 seconds'
                            AND m.message_type NOT IN ('chat.ecard', 'chat.delete', 'chat.undo')
                          ORDER BY m.zalo_sent_at, m.id LIMIT 1) fi ON true
     WHERE o.account_id = ANY (v_chat)
  ), joined AS MATERIALIZED (
    SELECT o.*, ch.public_id, ch.first_type, ch.chat_followed,
           (ch.campaign_detail_id IS NOT NULL) AS in_chat,
           CASE
             WHEN o.event = 'friended' THEN NULL
             WHEN ch.campaign_detail_id IS NOT NULL AND ch.first_type IS NULL THEN 'system'
             WHEN ch.campaign_detail_id IS NOT NULL THEN private.aka_agent_reply_kind(ch.first_type, ch.first_text)
             ELSE o.reply_kind
           END AS kind,
           CASE
             WHEN ch.campaign_detail_id IS NOT NULL THEN ch.chat_followed
             WHEN o.followed_up_at IS NOT NULL THEN true
             ELSE NULL
           END AS followed
      FROM one o LEFT JOIN chat ch USING (campaign_detail_id)
  ), kept AS MATERIALIZED (
    SELECT * FROM joined WHERE coalesce(kind, '') NOT IN ('system', 'auto', 'refusal')
  ), top AS MATERIALIZED (
    SELECT k.*, d.campaign_id, d.input_data_id
      FROM (SELECT * FROM kept
             ORDER BY (followed IS TRUE), (kind = 'interest') DESC NULLS LAST, (event = 'replied') DESC, at DESC
             LIMIT 20) k
      LEFT JOIN LATERAL (SELECT x.campaign_id, x.input_data_id FROM public.auto_campaign_details x
                          WHERE x.id = k.campaign_detail_id LIMIT 1) d ON true
  )
  SELECT jsonb_build_object(
    'windowHours', 72,
    'counts', jsonb_build_object(
      'replied', (SELECT count(*) FROM kept WHERE event = 'replied'),
      'friended', (SELECT count(*) FROM kept WHERE event = 'friended'),
      'notFollowedUp', (SELECT count(*) FROM kept WHERE followed IS FALSE),
      'followedUp', (SELECT count(*) FROM kept WHERE followed IS TRUE),
      'unknownFollowUp', (SELECT count(*) FROM kept WHERE followed IS NULL),
      'interest', (SELECT count(*) FROM kept WHERE kind = 'interest'),
      'refusedOrAuto', (SELECT count(*) FROM joined WHERE kind IN ('auto', 'refusal')),
      'systemSkipped', (SELECT count(*) FROM joined WHERE kind = 'system')),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'name', nullif(btrim(i.name), ''),
        'accountId', t.account_id,
        'accountName', a.name,
        'campaignId', t.campaign_id,
        'campaignName', c.name,
        'event', t.event,
        'kind', t.kind,
        'at', t.at,
        'followedUp', t.followed,
        'chatConversationPublicId', t.public_id)
        ORDER BY (t.followed IS TRUE), (t.kind = 'interest') DESC NULLS LAST, (t.event = 'replied') DESC, t.at DESC)
      FROM top t
      LEFT JOIN LATERAL (SELECT x.name FROM public.auto_campaign_input_data x WHERE x.id = t.input_data_id LIMIT 1) i ON true
      LEFT JOIN LATERAL (SELECT x.name FROM public.auto_campaigns x WHERE x.id = t.campaign_id LIMIT 1) c ON true
      LEFT JOIN LATERAL (SELECT x.name FROM public.auto_accounts x WHERE x.id = t.account_id LIMIT 1) a ON true), '[]'::jsonb))
  INTO v_waiting;

  -- Việc 2: khách cũ từng trả lời 3–90 ngày trước, chưa có tin chiến dịch nào gửi lại sau đó.
  WITH r AS MATERIALIZED (
    SELECT DISTINCT ON (e.account_id, e.target_zalo_uid) e.campaign_detail_id, e.account_id, e.account_zalo_uid,
           e.target_zalo_uid, e.responded_at, e.reply_kind, e.followed_up_at
      FROM public.auto_campaign_detail_zalo_engagement e
     WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id AND e.responded_at IS NOT NULL
       AND e.responded_at > now() - interval '90 days' AND e.responded_at <= now() - interval '3 days'
       AND e.action_type = 'message'
     ORDER BY e.account_id, e.target_zalo_uid, e.responded_at DESC
     LIMIT 5000
  ), later AS MATERIALIZED (
    SELECT r.*, l.later_sent, l.later_replied
      FROM r
      LEFT JOIN LATERAL (SELECT true AS later_sent, (x.responded_at IS NOT NULL) AS later_replied
                           FROM public.auto_campaign_detail_zalo_engagement x
                          WHERE x.organization_id = p_organization_id AND x.staff_id = p_staff_id AND x.account_id = r.account_id
                            AND x.account_zalo_uid = r.account_zalo_uid AND x.target_zalo_uid = r.target_zalo_uid
                            AND x.sent_at > r.responded_at
                          ORDER BY x.sent_at DESC LIMIT 1) l ON true
  ), open AS MATERIALIZED (
    SELECT * FROM later WHERE later_sent IS NULL AND coalesce(reply_kind, '') NOT IN ('refusal', 'auto')
  )
  SELECT jsonb_build_object(
    'windowDays', jsonb_build_array(3, 90),
    'count', (SELECT count(*) FROM open),
    'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('accountId', s.account_id, 'count', s.n) ORDER BY s.n DESC)
                            FROM (SELECT account_id, count(*) n FROM open GROUP BY 1) s), '[]'::jsonb),
    'sampleNames', coalesce((SELECT jsonb_agg(n.name) FROM (
        SELECT nullif(btrim(i.name), '') AS name
          FROM (SELECT * FROM open ORDER BY responded_at DESC LIMIT 12) o
          LEFT JOIN LATERAL (SELECT x.input_data_id FROM public.auto_campaign_details x WHERE x.id = o.campaign_detail_id LIMIT 1) d ON true
          LEFT JOIN LATERAL (SELECT x.name FROM public.auto_campaign_input_data x WHERE x.id = d.input_data_id LIMIT 1) i ON true
         WHERE nullif(btrim(i.name), '') IS NOT NULL LIMIT 5) n), '[]'::jsonb),
    'ownRepeat', jsonb_build_object(
      'sent', (SELECT count(*) FROM later WHERE later_sent),
      'replied', (SELECT count(*) FROM later WHERE later_sent AND later_replied)))
  INTO v_past;

  -- Việc 3: gửi cho ai (30 ngày gần nhất, tối đa 4.000 lượt mới nhất), theo loại chiến dịch.
  WITH s AS MATERIALIZED (
    SELECT e.campaign_detail_id, e.action_type, (e.responded_at IS NOT NULL) AS replied, (e.friended_at IS NOT NULL) AS friended
      FROM public.auto_campaign_detail_zalo_engagement e
     WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id AND e.tracking_until > now() - interval '23 days'
     ORDER BY e.tracking_until DESC LIMIT 4000
  ), j AS MATERIALIZED (
    SELECT s.*, CASE c.action_id
        WHEN 'zalo_message_phone' THEN 'phone'
        WHEN 'zalo_message_group_member' THEN 'groupMember'
        WHEN 'zalo_message_group_realtime' THEN 'groupMember'
        WHEN 'zalo_message_friend' THEN 'friend'
        WHEN 'zalo_message_birthday' THEN 'friend'
        WHEN 'zalo_message_remarketing_customer' THEN 'pastCustomer'
        WHEN 'zalo_message_friend_recommendation' THEN 'recommendation'
        ELSE 'other' END AS category
      FROM s
      JOIN LATERAL (SELECT x.campaign_id FROM public.auto_campaign_details x WHERE x.id = s.campaign_detail_id LIMIT 1) d ON true
      JOIN LATERAL (SELECT x.action_id FROM public.auto_campaigns x WHERE x.id = d.campaign_id LIMIT 1) c ON true
  )
  SELECT jsonb_build_object(
    'sampled', (SELECT count(*) FROM j),
    'byCategory', coalesce((SELECT jsonb_agg(jsonb_build_object('category', category, 'messages', m, 'replied', r,
                                   'friendRequests', fr, 'friended', f) ORDER BY m + fr DESC)
      FROM (SELECT category,
                   count(*) FILTER (WHERE action_type = 'message') m,
                   count(*) FILTER (WHERE action_type = 'message' AND replied) r,
                   count(*) FILTER (WHERE action_type = 'friend_request') fr,
                   count(*) FILTER (WHERE action_type = 'friend_request' AND friended) f
              FROM j GROUP BY 1) g), '[]'::jsonb),
    'campaignTypes30d', coalesce((SELECT jsonb_object_agg(action_id, n) FROM (
        SELECT c.action_id, count(*) n FROM public.auto_campaigns c
         WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND c.last_run_at > now() - interval '30 days'
         GROUP BY 1) t), '{}'::jsonb))
  INTO v_sourcing;

  -- Việc 4: người có Zalo trong Nhóm data chưa từng chăm (bản chụp đêm), tài khoản Zalo rảnh.
  WITH snap AS MATERIALIZED (
    SELECT s.payload, s.report_date FROM private.auto_report_snapshots s
     WHERE s.staff_id = p_staff_id AND s.organization_id = p_organization_id
     ORDER BY s.report_date DESC LIMIT 1
  ), idle AS MATERIALIZED (
    SELECT a.id, a.name FROM public.auto_accounts a
     WHERE a.id = ANY (v_zalo)
       AND NOT EXISTS (SELECT 1 FROM public.auto_campaigns c WHERE c.account_id = a.id AND NOT c.is_delete
                         AND c.status IN ('chờ xử lý', 'đang chạy', 'tạm dừng'))
       AND NOT EXISTS (SELECT 1 FROM public.auto_campaigns c WHERE c.account_id = a.id AND c.last_run_at > now() - interval '2 days')
  )
  SELECT jsonb_build_object(
    'snapshotDate', (SELECT report_date FROM snap),
    'zaloPeople', (SELECT (payload->'store'->>'zaloPeople')::bigint FROM snap),
    'zaloUncaredUpperBound', (SELECT greatest(coalesce((payload->'store'->>'zaloPeople')::bigint, 0)
                                              - coalesce((payload->'store'->>'caredEver')::bigint, 0), 0) FROM snap),
    'phoneOnly', (SELECT (payload->'store'->>'phoneOnly')::bigint FROM snap),
    'groups', coalesce((SELECT jsonb_agg(jsonb_build_object('dataGroupId', g.id, 'name', g.name, 'zaloUncared', g.uncared) ORDER BY g.uncared DESC)
       FROM (SELECT (x->>'id')::bigint id, x->>'name' AS name,
                    greatest(coalesce((x->>'zalo')::bigint, 0) - coalesce((x->>'caredEver')::bigint, 0), 0) AS uncared
               FROM snap, jsonb_array_elements(CASE WHEN jsonb_typeof(snap.payload->'dataGroups'->'top') = 'array'
                                                    THEN snap.payload->'dataGroups'->'top' ELSE '[]'::jsonb END) x) g
      WHERE g.uncared > 0), '[]'::jsonb),
    'idleZaloAccounts', coalesce((SELECT jsonb_agg(jsonb_build_object('accountId', id, 'name', name) ORDER BY id) FROM idle), '[]'::jsonb))
  INTO v_ready;

  -- Facebook: kết quả đăng bài vào nhóm 14 ngày theo từng nhóm (mục 3.10, 5.1 của phương án).
  SELECT coalesce(array_agg(c.id ORDER BY c.last_run_at DESC), '{}') INTO v_fb_campaigns
    FROM (SELECT c.id, c.last_run_at FROM public.auto_campaigns c
           WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND c.action_id = 'facebook_group_post'
             AND c.last_run_at > now() - interval '14 days' AND NOT c.is_delete
           ORDER BY c.last_run_at DESC LIMIT 30) c;
  IF cardinality(v_fb_campaigns) > 0 OR cardinality(v_fb) > 0 THEN
    WITH d AS MATERIALIZED (
      SELECT x.campaign_id, x.account_id, x.status, x.pend, x.code, x.stage, x.g
        FROM unnest(v_fb_campaigns) AS cid(id)
        CROSS JOIN LATERAL (
          SELECT d.campaign_id, d.account_id, d.status, d.data->>'isPending' AS pend,
                 coalesce(d.data->>'errorCode', d.data->'signal'->>'code', '') AS code, coalesce(d.data->>'stage', '') AS stage,
                 lower(coalesce(d.data->>'groupUrl', d.data->>'sourceUrl', 'in:' || d.input_data_id::text)) AS g
            FROM public.auto_campaign_details d
           WHERE d.campaign_id = cid.id AND d.created_at > now() - interval '14 days' AND d.action_code = 'fb_post_group'
           LIMIT 200) x
    ), cls AS (
      SELECT *, CASE
          WHEN status = 'thành công' AND pend = 'false' THEN 'ok'
          WHEN status = 'thành công' AND pend = 'true' THEN 'pending'
          WHEN status = 'thành công' THEN 'ok_unknown'
          WHEN status = 'bỏ qua' AND code = 'err_fb_group_cannot_post_not_member' THEN 'not_member'
          WHEN status = 'bỏ qua' AND (code IN ('err_fb_group_composer_editor_not_found', 'err_fb_group_cannot_post_unavailable')
                                      OR stage IN ('composer_button', 'composer_dialog')) THEN 'unpostable'
          WHEN status = 'bỏ qua' THEN 'skip_other'
          ELSE 'fail' END AS o
        FROM d
    ), grp AS MATERIALIZED (
      SELECT account_id, g, count(*) n, array_agg(DISTINCT campaign_id) campaigns,
             bool_and(o = 'not_member') all_not_member, bool_and(o = 'unpostable') all_unpostable,
             bool_and(o = 'ok') all_ok, bool_and(o = 'pending') all_pending, bool_or(o IN ('ok', 'ok_unknown')) any_ok
        FROM cls GROUP BY 1, 2
    )
    SELECT jsonb_build_object(
      'campaigns', cardinality(v_fb_campaigns),
      'attempts', (SELECT count(*) FROM cls),
      'outcomes', coalesce((SELECT jsonb_object_agg(o, n) FROM (SELECT o, count(*) n FROM cls GROUP BY 1) t), '{}'::jsonb),
      'groups', (SELECT count(*) FROM grp),
      'notMemberGroups', jsonb_build_object('count', (SELECT count(*) FROM grp WHERE all_not_member),
         'campaignIds', coalesce((SELECT jsonb_agg(DISTINCT c) FROM grp, unnest(campaigns) c WHERE all_not_member), '[]'::jsonb),
         'accountIds', coalesce((SELECT jsonb_agg(DISTINCT account_id) FROM grp WHERE all_not_member), '[]'::jsonb)),
      'unpostableGroups', jsonb_build_object('count', (SELECT count(*) FROM grp WHERE all_unpostable AND n >= 2),
         'campaignIds', coalesce((SELECT jsonb_agg(DISTINCT c) FROM grp, unnest(campaigns) c WHERE all_unpostable AND n >= 2), '[]'::jsonb)),
      'fastGroups', (SELECT count(*) FROM grp WHERE all_ok AND n >= 2),
      'pendingGroups', (SELECT count(*) FROM grp WHERE all_pending AND n >= 2),
      'messengerUnread', (
        SELECT CASE WHEN count(*) = 0 THEN NULL ELSE jsonb_build_object('total', sum(u.n), 'reportedAt', max(u.at),
                 'accounts', jsonb_agg(jsonb_build_object('accountId', u.account_id, 'name', a.name, 'count', u.n) ORDER BY u.n DESC)) END
          FROM (SELECT DISTINCT ON ((x->>'accountId')::bigint) (x->>'accountId')::bigint AS account_id, (x->>'count')::int AS n,
                       (x->>'at')::timestamptz AS at
                  FROM public.auto_staff_device_presence p,
                       jsonb_array_elements(CASE WHEN jsonb_typeof(p.runtime_state->'facebookUnread') = 'array'
                                                 THEN p.runtime_state->'facebookUnread' ELSE '[]'::jsonb END) x
                 WHERE p.staff_id = p_staff_id AND p.last_seen_at > now() - interval '2 hours'
                   AND (x->>'accountId') ~ '^[0-9]+$' AND (x->>'count') ~ '^[0-9]+$'
                 ORDER BY (x->>'accountId')::bigint, (x->>'at') DESC) u
          JOIN public.auto_accounts a ON a.id = u.account_id AND a.staff_id = p_staff_id AND NOT a.is_delete
         WHERE u.n > 0))
    INTO v_facebook;
  END IF;

  v_coverage := jsonb_build_object(
    'engagementTracked', v_tracked,
    'zaloAccounts', cardinality(v_zalo),
    'zaloWebOnly', cardinality(v_zalo) > 0 AND cardinality(v_zalo_web) = cardinality(v_zalo),
    'chat', cardinality(v_chat) > 0,
    'facebookAccounts', cardinality(v_fb),
    'facebookCampaigns', cardinality(v_fb_campaigns) > 0,
    'hasCampaigns', v_has_campaigns,
    'ranLast14Days', v_ran14);

  SELECT p.profile INTO v_profile FROM private.auto_assistant_business_profiles p
   WHERE p.staff_id = p_staff_id AND p.organization_id = p_organization_id;

  RETURN jsonb_build_object(
    'version', 1,
    'enabled', true,
    'generatedAt', now(),
    'coverage', v_coverage,
    'waiting', v_waiting,
    'pastResponders', v_past,
    'sourcing', v_sourcing,
    'readyData', v_ready,
    'facebook', v_facebook,
    'profile', coalesce(v_profile, '{}'::jsonb));
END
$function$;
REVOKE ALL ON FUNCTION public.aka_agent_assistant_sales_today_v1(bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aka_agent_assistant_sales_today_v1(bigint,bigint) TO service_role;

-- 5. Công tắc.
INSERT INTO public.auto_system_settings (key, value, description, is_active, is_secret)
VALUES ('ai_assistant.sales_today', '{"audience":"admin_akabiz"}',
        'V700: Trợ lý aka trả lời "việc bán hàng hôm nay" (/data/today). audience: off / admin_akabiz / all.', true, false)
ON CONFLICT (key) DO NOTHING;

COMMIT;
