-- migration_v706_aka_assistant_sales_today_fixes: Trợ lý aka "việc bán hàng hôm nay", ba lỗi tìm ra khi kiểm thử trên dữ liệu thật
-- 02/12/2026 (docs akaAgentWebApp AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 15): đếm thiếu khách đang chờ (LIMIT trước khi gộp theo người),
-- tin hệ thống Chat "Bạn vừa kết bạn với …" (msginfo.actionlist) bị tính là câu trả lời, luật phân loại câu trả lời bản 2
-- (src/shared/zaloReplyKind.ts; đọc tay câu trả lời thật: "hỏi giá" đúng khoảng 27% → 90%). Gỡ: rollback_v706_….
-- Sinh bằng node scripts/build-v706-sql.cjs, không sửa tay. Chỉ thay thân 3 hàm (CREATE OR REPLACE giữ quyền, chủ, SECURITY DEFINER);
-- làm PostgREST nạp lại schema một lần: áp ngoài giờ cao điểm. md5 thân trước / sau: reply_kind 55b281ca74ec0f59929e031f4d368f1b → 4e7cbffc7182175cd886dfbf3ff31696,
-- sales_today_v1 96dfa071ef243c75dc0351357e9e6016 → 5f534e3b2983c60216610c84104cc936, detect_replies 6939503955bf0abe610997a241f0eb4b → 17fce2e28cffef1f1936694463cdb186.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TEMP TABLE v706_acl ON COMMIT DROP AS SELECT (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(array_to_string(p.proacl, ','), ''), ' | ' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid IN (to_regprocedure('private.aka_agent_reply_kind(text,text)'), to_regprocedure('public.aka_agent_assistant_sales_today_v1(bigint,bigint)'), to_regprocedure('private.aka_agent_proactive_detect_replies(timestamptz)'))) AS acl;

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v701_aka_assistant_reply_waiting') THEN
    RAISE EXCEPTION 'V706 cần V701 trước';
  END IF;
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v706_%') THEN
    RAISE EXCEPTION 'V706 đã có trong sổ migration, không chạy lại';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('private.aka_agent_reply_kind(text,text)')) IS DISTINCT FROM '55b281ca74ec0f59929e031f4d368f1b' THEN
    RAISE EXCEPTION 'V706: thân % trước khác bản đã kiểm', 'kind';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_assistant_sales_today_v1(bigint,bigint)')) IS DISTINCT FROM '96dfa071ef243c75dc0351357e9e6016' THEN
    RAISE EXCEPTION 'V706: thân % trước khác bản đã kiểm', 'today';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('private.aka_agent_proactive_detect_replies(timestamptz)')) IS DISTINCT FROM '6939503955bf0abe610997a241f0eb4b' THEN
    RAISE EXCEPTION 'V706: thân % trước khác bản đã kiểm', 'detect';
  END IF;
END
$pre$;

CREATE OR REPLACE FUNCTION private.aka_agent_reply_kind(p_type text, p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE
    WHEN x.ty IN ('chat.ecard', 'chat.delete', 'chat.undo') THEN 'system'
    WHEN x.ty IN ('chat.photo', 'chat.sticker', 'chat.video.msg', 'chat.voice', 'share.file', 'chat.gif', 'chat.doodle') AND x.tt = '' THEN 'media'
    WHEN x.tt ~ '^(bạn vừa kết bạn với|bạn và .{1,60} (đã|vừa) trở thành bạn)|đã (bỏ )?ghim tin nhắn|đã đồng ý kết bạn|đã thu hồi (một )?tin nhắn' THEN 'system'
    WHEN x.t ~ '(cảm ơn|cám ơn|cam on)[^.!?]{0,30}(đã|da) (liên hệ|nhắn tin|quan tâm|ghé|lien he|nhan tin|quan tam)|tin nhắn tự động|tin nhan tu dong|trả lời tự động|tra loi tu dong|hiện (không|ko) (thể )?(trả lời|online)|sẽ (phản hồi|liên hệ lại|trả lời) (bạn|anh|chị|quý khách|sớm|ngay)|se (phan hoi|lien he lai|tra loi) (ban|anh|chi|som|ngay)|auto ?reply|(bạn|anh|chị|quý khách|anh/chị|a/c) (đang )?(cần|muốn) (tư vấn|hỗ trợ|tìm hiểu)|bạn đang tìm hiểu|(tôi|mình|em|chúng tôi|shop) có thể giúp gì|giúp gì (cho|được) (bạn|anh|chị|quý khách)|đang quan tâm (tới|đến|về) (sản phẩm|dịch vụ|chương trình|dự án)|quan tâm (tới|đến) (sản phẩm|dịch vụ|chương trình|dự án) (nào|gì)|xin chào quý khách|kính chào quý|kính chào (các )?bạn|vui lòng để lại|để lại (sđt|sdt|số điện thoại|thông tin)|(shop|cửa hàng|công ty)[^.!?]{0,40}xin chào|cần (mình|em|tôi|chúng tôi) hỗ trợ|rất vui được (hỗ trợ|tư vấn|phục vụ)|hỗ trợ gì (ạ|cho)|(chào|cảm ơn) (bạn|anh|chị|quý khách) đã liên hệ|bạn đã liên hệ với|đang quan tâm (chương trình|sản phẩm|dịch vụ)' THEN 'auto'
    WHEN x.t ~ '(không|khong|ko|hông|hong|(^|[ ,.!?])k) (cần|can|có nhu cầu|co nhu cau|quan tâm|quan tam|mua|vay|thích|thich)|(đừng|dung) (nhắn|gửi|nhan|gui)|làm phiền|lam phien|spam|(xóa|xoá|xoa) (kết bạn|ket ban|số|so)|nhầm số|nham so|sai số|không đăng ký|khong dang ky|(không|ko|khong|đâu|chả|chẳng|làm gì|lấy đâu) (có )?tiền|tiền (đâu|không có|ko có)|tien (ko|khong) co|(đã|vừa) mua|mua (rồi|xong)|mua (ở|bên|chỗ) [^.!?]{0,20} rồi|mua (nhà|đất|xe|căn)[^.!?]{0,20} rồi|bán (lâu )?rồi|(giàu|có tiền) rồi|vay làm gì|giới thiệu hoài|lộn (số|địa chỉ|người)|nhầm (người|địa chỉ)' THEN 'refusal'
    WHEN char_length(x.tt) > 150 THEN 'other'
    WHEN x.t ~ 'giá([^a-zà-ỹ]|$)|bao nhiêu|bao nhieu|bnhiu|lãi suất|lai suat|địa chỉ|dia chi|ở đâu|o dau|giấy tờ|giay to|thủ tục|thu tuc|hồ sơ|ho so|ưu đãi|khuyến mãi|khuyen mai|chiết khấu|còn (không|khong|ko|hàng|hang|phòng|phong|căn|can|chỗ|xe)|xem (nhà|nha|hàng|hang|mẫu|mau|thử|thu|căn|đất)|(đặt|dat) (hàng|hang|cọc|coc|lịch|lich|mua)|gửi mẫu|(cho|gửi) (mình|em|tôi|anh|chị|mk|e) (xin )?(thông tin|thong tin|sđt|sdt|số|giá|địa chỉ|mẫu|chi tiết|báo giá)|gửi (thông tin|thong tin|bảng giá|chi tiết)|xin (thông tin|thong tin|giá|gia|chi tiết|sđt|sdt|địa chỉ)|tư vấn (giúp|giùm|dùm|cho|thêm|thử|với|nha|nhé|đi)|tu van (giup|cho|them)|(cho|được|đc|có) vay|vay (được|đc|bao|tối đa|bn|ít|nhiều|như thế nào|thế nào)|(hàng|sản phẩm|loại|mẫu) (gì|nào)|nhập (nước|từ|hàng|ở) |(^|[ ,.!?])(ib|inbox|sđt|sdt)($|[ ,.!?])|ship|(mình|tôi|em|anh|chị|cũng|đang|rất) quan tâm|quan tâm (ạ|nhé|nha|em|anh|chị)|mua (thế nào|như thế nào|ở đâu|được không|đc không|ko|không)|muốn (mua|thuê|vay|đặt|xem|tìm hiểu)|cần (mua|thuê|vay|tìm)|gọi (lại|cho) (mình|em|anh|chị|tôi)|goi lai|(có|còn) (không|ko|hông)|(^|[ ,.!?])(có|còn) [^.!?]{1,30} (không|ko|k|hông)( |$|[?.!])|(có|còn) k( |$|[?.!])|bên (em|e|mình|bạn|anh|chị|shop) (có|còn|nhận|làm|bán)|mua gì|vay [0-9]|vay (sao|ntn)|nhiêu|nhiu|bnh|(khu|chỗ|dự án|căn) nào|khi nào (giao|ra|nhận|có|bán|mở)|nhờ tư vấn|(mình|tôi|em|anh|chị|cô|chú) (cần|muốn) tư vấn|mua góp|trả góp|pháp lý|sổ hồng|sổ đỏ|tiến độ|diện tích|bao gia|bảng giá|bang gia|cho (em|mình|tôi|chị|anh|cô|chú) hỏi|lương (thưởng|bao|thế nào|ntn)' THEN 'interest'
    WHEN char_length(x.tt) <= 12 THEN 'short'
    ELSE 'other'
  END
  FROM (SELECT lower(btrim(coalesce(p_type, ''))) AS ty, lower(coalesce(p_text, '')) AS t,
               btrim(lower(coalesce(p_text, '')), E' \t\n\r') AS tt) x
$function$;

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
      ORDER BY e.responded_at DESC LIMIT 3000)
    UNION ALL
    (SELECT e.campaign_detail_id, e.account_id, e.target_zalo_uid, e.sent_at, e.friended_at, 'friended',
            e.reply_kind, e.followed_up_at
       FROM public.auto_campaign_detail_zalo_engagement e
      WHERE e.organization_id = p_organization_id AND e.staff_id = p_staff_id
        AND e.friended_at IS NOT NULL AND e.friended_at > now() - interval '72 hours'
      ORDER BY e.friended_at DESC LIMIT 3000)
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
                            AND coalesce(m.media_action, '') <> 'msginfo.actionlist'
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

CREATE OR REPLACE FUNCTION private.aka_agent_proactive_detect_replies(p_now timestamptz DEFAULT clock_timestamp())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private SET statement_timeout = '30s' AS $fn$
DECLARE
  c jsonb := private.aka_agent_proactive_config(); v_start timestamptz := clock_timestamp();
  v_vn timestamp := p_now AT TIME ZONE 'Asia/Ho_Chi_Minh';
  -- Mỗi nửa ngày (trước / sau 13:00) tối đa một tin nhắc cho mỗi người.
  v_subject text := 'staff:' || (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                    || CASE WHEN (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::time < '13:00' THEN ':am' ELSE ':pm' END;
  v_wait integer; r record; v_route text; v_staff bigint[] := '{}'; v_found integer := 0; v_recorded integer := 0;
  v_closed integer := 0; v_cleared integer := 0;
BEGIN
  IF coalesce(c ->> 'mode', 'off') = 'off' THEN RETURN jsonb_build_object('mode', 'off'); END IF;
  IF NOT pg_try_advisory_xact_lock(hashtext('aka_agent_proactive_detect_replies')) THEN RETURN jsonb_build_object('skipped', 'locked'); END IF;
  v_wait := CASE WHEN coalesce(c ->> 'replyWaitMinutes', '') ~ '^[0-9]{1,4}$' THEN greatest((c ->> 'replyWaitMinutes')::integer, 30) ELSE 120 END;

  -- Tin nhắc của nửa ngày trước hết hiệu lực: nửa ngày mới dò lại từ đầu.
  UPDATE private.auto_assistant_signals
     SET status = CASE WHEN status = 'pending' THEN 'dropped' ELSE 'resolved' END, reason = coalesce(reason, 'window_passed'),
         resolved_at = p_now, updated_at = p_now
   WHERE code = 'A5' AND status IN ('pending', 'shadow', 'sent') AND subject_key <> v_subject;
  GET DIAGNOSTICS v_closed = ROW_COUNT;
  IF v_vn::time < '08:00' OR v_vn::time >= '20:00' OR coalesce(c -> 'signals' ->> 'A5', 'true') = 'false' THEN
    RETURN jsonb_build_object('mode', c ->> 'mode', 'closed', v_closed, 'outside', true);
  END IF;

  -- Một câu cho cả hệ thống: người trả lời tin chiến dịch từ 2 tới 24 giờ trước, hỏi giá / hỏi thông tin, chưa được nhắn lại.
  --  * Tài khoản có Chat (đo 01/12/2026 trên production: 317 nhân viên): đọc tin đầu tiên của khách trong Chat (cùng luật
  --    private.aka_agent_reply_kind của V700) và tin tài khoản gửi sau lúc đó.
  --  * Tài khoản không Chat (QR / Server, không phải Zalo trình duyệt): loại câu trả lời và mốc "đã nhắn lại" do app máy tính /
  --    App Server ghi (V700 reply_kind / followed_up_at). Chỉ lấy lượt app đã phân loại là hỏi giá (app cũ không ghi gì nên không
  --    bị nhắc nhầm); app chỉ thấy tin khi đang mở nên câu nói "trợ lý chưa thấy bạn nhắn lại".
  FOR r IN
    WITH staffs AS MATERIALIZED (
      SELECT a.staff_id, a.organization_id, array_agg(DISTINCT a.id) AS ids
        FROM public.chat_zalo_account_organization o
        JOIN public.auto_accounts a ON a.id = o.auto_account_id AND a.organization_id = o.organization_id
       WHERE a.is_delete IS NOT TRUE AND a.flatform_type = 'zalo' AND a.staff_id IS NOT NULL AND o.is_active IS NOT FALSE
       GROUP BY a.staff_id, a.organization_id
    ), one AS MATERIALIZED (
      SELECT s.staff_id, s.organization_id, x.*
        FROM staffs s
       CROSS JOIN LATERAL (
         SELECT DISTINCT ON (y.account_id, y.target_zalo_uid) y.*
           FROM (SELECT e.campaign_detail_id, e.account_id, e.target_zalo_uid, e.sent_at, e.responded_at AS at
                   FROM public.auto_campaign_detail_zalo_engagement e
                  WHERE e.organization_id = s.organization_id AND e.staff_id = s.staff_id AND e.responded_at IS NOT NULL
                    AND e.responded_at > p_now - interval '24 hours' AND e.responded_at <= p_now - make_interval(mins => v_wait)
                    AND e.account_id = ANY (s.ids) AND e.action_type = 'message'
                  ORDER BY e.responded_at DESC LIMIT 1000) y
          ORDER BY y.account_id, y.target_zalo_uid, y.at DESC) x
    ), chat AS MATERIALIZED (
      SELECT o.*, cv.id AS conversation_id, cv.public_id, fi.message_type AS first_type, fi.content_text AS first_text,
             EXISTS (SELECT 1 FROM public.chat_zalo_message m
                      WHERE m.organization_id = o.organization_id AND m.chat_zalo_conversation_id = cv.id
                        AND m.is_self AND m.zalo_sent_at > o.at) AS followed
        FROM one o
        JOIN LATERAL (SELECT ao.chat_zalo_account_id FROM public.chat_zalo_account_organization ao
                       WHERE ao.organization_id = o.organization_id AND ao.auto_account_id = o.account_id
                       ORDER BY ao.id DESC LIMIT 1) ao ON true
        JOIN LATERAL (SELECT cac.id FROM public.chat_zalo_account_conversation cac
                       WHERE cac.chat_zalo_account_id = ao.chat_zalo_account_id AND cac.zalo_id = o.target_zalo_uid
                         AND cac.conversation_type <> 'group' LIMIT 1) cac ON true
        JOIN LATERAL (SELECT c2.id, c2.public_id FROM public.chat_zalo_conversation c2
                       WHERE c2.organization_id = o.organization_id AND c2.chat_zalo_account_conversation_id = cac.id LIMIT 1) cv ON true
        LEFT JOIN LATERAL (SELECT m.message_type, m.content_text FROM public.chat_zalo_message m
                            WHERE m.organization_id = o.organization_id AND m.chat_zalo_conversation_id = cv.id AND NOT m.is_self
                              AND m.zalo_sent_at >= o.sent_at AND m.zalo_sent_at <= o.at + interval '60 seconds'
                              AND m.message_type NOT IN ('chat.ecard', 'chat.delete', 'chat.undo')
                              AND coalesce(m.media_action, '') <> 'msginfo.actionlist'
                            ORDER BY m.zalo_sent_at, m.id LIMIT 1) fi ON true
    ), app_staffs AS MATERIALIZED (
      SELECT a.staff_id, a.organization_id, array_agg(a.id) AS ids
        FROM public.auto_accounts a
       WHERE a.is_delete IS NOT TRUE AND a.flatform_type = 'zalo' AND a.staff_id IS NOT NULL AND coalesce(a.is_zalo_show_web, false) = false
         AND NOT EXISTS (SELECT 1 FROM public.chat_zalo_account_organization o
                          WHERE o.auto_account_id = a.id AND o.organization_id = a.organization_id AND o.is_active IS NOT FALSE)
       GROUP BY a.staff_id, a.organization_id
    ), app AS MATERIALIZED (
      SELECT s.staff_id, s.organization_id, x.campaign_detail_id, x.account_id, x.at
        FROM app_staffs s
       CROSS JOIN LATERAL (
         SELECT DISTINCT ON (y.account_id, y.target_zalo_uid) y.*
           FROM (SELECT e.campaign_detail_id, e.account_id, e.target_zalo_uid, e.responded_at AS at, e.reply_kind, e.followed_up_at
                   FROM public.auto_campaign_detail_zalo_engagement e
                  WHERE e.organization_id = s.organization_id AND e.staff_id = s.staff_id AND e.responded_at IS NOT NULL
                    AND e.responded_at > p_now - interval '24 hours' AND e.responded_at <= p_now - make_interval(mins => v_wait)
                    AND e.account_id = ANY (s.ids) AND e.action_type = 'message'
                  ORDER BY e.responded_at DESC LIMIT 1000) y
          ORDER BY y.account_id, y.target_zalo_uid, y.at DESC) x
       WHERE x.reply_kind = 'interest' AND x.followed_up_at IS NULL
    ), waiting AS MATERIALIZED (
      SELECT u.*, d.input_data_id, d.campaign_id
        FROM (SELECT ch.staff_id, ch.organization_id, ch.campaign_detail_id, ch.account_id, ch.at, ch.public_id, ch.conversation_id,
                     'chat' AS source
                FROM chat ch
               WHERE ch.first_type IS NOT NULL AND NOT ch.followed
                 AND private.aka_agent_reply_kind(ch.first_type, ch.first_text) = 'interest'
              UNION ALL
              SELECT ap.staff_id, ap.organization_id, ap.campaign_detail_id, ap.account_id, ap.at, NULL::uuid, NULL::bigint, 'app'
                FROM app ap) u
        LEFT JOIN LATERAL (SELECT x.input_data_id, x.campaign_id FROM public.auto_campaign_details x
                            WHERE x.id = u.campaign_detail_id LIMIT 1) d ON true
    )
    SELECT w.staff_id, w.organization_id, count(*)::integer AS n, min(w.at) AS first_at,
           CASE WHEN bool_and(w.source = 'chat') THEN 'chat' WHEN bool_and(w.source = 'app') THEN 'app' ELSE 'mixed' END AS source,
           jsonb_agg(jsonb_build_object('name', nullif(btrim(i.name), ''), 'accountId', w.account_id, 'campaignId', w.campaign_id,
                                        'conversationId', w.public_id, 'chatConversationId', w.conversation_id, 'at', w.at)
                     ORDER BY w.at) AS people
      FROM waiting w
      LEFT JOIN LATERAL (SELECT x.name FROM public.auto_campaign_input_data x WHERE x.id = w.input_data_id LIMIT 1) i ON true
     GROUP BY w.staff_id, w.organization_id
  LOOP
    v_found := v_found + 1;
    v_staff := array_append(v_staff, r.staff_id);
    CONTINUE WHEN NOT private.aka_agent_sales_today_allowed(r.staff_id);
    -- Nửa ngày này đã báo rồi đóng (đã trả lời hết): không báo lại.
    CONTINUE WHEN EXISTS (SELECT 1 FROM private.auto_assistant_signals s WHERE s.staff_id = r.staff_id AND s.code = 'A5'
                            AND s.subject_key = v_subject AND s.status IN ('resolved', 'dropped'));
    v_route := private.aka_agent_proactive_route(r.staff_id, r.organization_id, 'A5');
    CONTINUE WHEN v_route = 'off';
    PERFORM private.aka_agent_proactive_record(r.staff_id, r.organization_id, 'A5', v_subject, NULL, NULL,
        jsonb_build_object('count', r.n, 'firstAt', r.first_at, 'waitMinutes', v_wait, 'source', r.source,
                           'people', (SELECT jsonb_agg(p) FROM (SELECT p FROM jsonb_array_elements(r.people) p LIMIT 5) t)),
        v_route, NULL);
    v_recorded := v_recorded + 1;
  END LOOP;

  -- Người không còn khách chờ (đã nhắn lại hết): đóng tin nhắc đang mở của nửa ngày này (tin đã gửi rời dải "Cần bạn xử lý").
  UPDATE private.auto_assistant_signals s
     SET status = CASE WHEN s.status = 'pending' THEN 'dropped' ELSE 'resolved' END, reason = coalesce(s.reason, 'answered'),
         resolved_at = p_now, updated_at = p_now
   WHERE s.code = 'A5' AND s.status IN ('pending', 'shadow', 'sent') AND s.subject_key = v_subject AND NOT (s.staff_id = ANY (v_staff));
  GET DIAGNOSTICS v_cleared = ROW_COUNT;
  RETURN jsonb_build_object('mode', c ->> 'mode', 'subject', v_subject, 'staffWithWaiting', v_found, 'recorded', v_recorded,
                            'closed', v_closed, 'cleared', v_cleared, 'ms', round(extract(epoch FROM clock_timestamp() - v_start) * 1000));
END
$fn$;

DO $post$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('private.aka_agent_reply_kind(text,text)')) IS DISTINCT FROM '4e7cbffc7182175cd886dfbf3ff31696' THEN
    RAISE EXCEPTION 'V706: thân % sau khác bản đã kiểm', 'kind';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_assistant_sales_today_v1(bigint,bigint)')) IS DISTINCT FROM '5f534e3b2983c60216610c84104cc936' THEN
    RAISE EXCEPTION 'V706: thân % sau khác bản đã kiểm', 'today';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('private.aka_agent_proactive_detect_replies(timestamptz)')) IS DISTINCT FROM '17fce2e28cffef1f1936694463cdb186' THEN
    RAISE EXCEPTION 'V706: thân % sau khác bản đã kiểm', 'detect';
  END IF;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(array_to_string(p.proacl, ','), ''), ' | ' ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p WHERE p.oid IN (to_regprocedure('private.aka_agent_reply_kind(text,text)'), to_regprocedure('public.aka_agent_assistant_sales_today_v1(bigint,bigint)'), to_regprocedure('private.aka_agent_proactive_detect_replies(timestamptz)'))) IS DISTINCT FROM (SELECT acl FROM v706_acl) THEN
    RAISE EXCEPTION 'V706: quyền gọi hàm đổi';
  END IF;
END
$post$;

COMMIT;
