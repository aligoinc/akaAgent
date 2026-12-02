-- V701 Trợ lý aka chủ động: A5 "khách hỏi giá chưa được trả lời" (akaAgentWebApp docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 13
-- câu 7: tổ chức có Chat trước). Sinh bằng: node scripts/build-v701-sql.cjs (đừng sửa tay).
--  1. Mã tín hiệu A5 trong hai ràng buộc của bảng tín hiệu / cài đặt từng loại (V697).
--  2. private.aka_agent_sales_today_allowed: công tắc ai_assistant.sales_today (cùng luật hàm V700).
--  3. private.aka_agent_proactive_detect_replies (job pg_cron 10 phút một lần, 08:00–20:00): người trả lời tin chiến dịch 2–24 giờ
--     trước, hỏi giá / hỏi thông tin, chưa được nhắn lại (Chat; tổ chức không Chat theo mốc app máy tính / App Server ghi ở V700)
--     ⇒ một tín hiệu A5 mỗi người mỗi nửa ngày; bộ chọn V697 gửi như mọi tin chủ động (giờ yên lặng, trần mỗi ngày, gom). Đã nhắn
--     lại hết thì tự đóng.
--  4. aka_agent_proactive_item: câu và nút "Trả lời khách" (open_chat) cho A5. aka_agent_control_assistant_proactive: A5 trong
--     bật / tắt từng loại và dải "Cần bạn xử lý". Thân hàm = V697 + đúng các đoạn đó (md5 kiểm trước / sau).
-- Cần V697, V700 và chỉ mục V700 _index.sql. CREATE FUNCTION làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.
-- Gỡ: migrations/rollback_v701_aka_assistant_reply_waiting.sql. Tắt riêng A5 không cần DDL: thêm "A5": false vào
-- ai_assistant.proactive.signals.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v701_%') THEN
    RAISE EXCEPTION 'V701 đã có trong sổ migration, không chạy lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v697_aka_assistant_proactive') THEN
    RAISE EXCEPTION 'V701: cần V697 trước';
  END IF;
  IF to_regprocedure('private.aka_agent_reply_kind(text,text)') IS NULL THEN
    RAISE EXCEPTION 'V701: cần V700 trước (private.aka_agent_reply_kind)';
  END IF;
  -- Job 10 phút một lần tra theo nhân viên + giờ trả lời: cần chỉ mục của V700 (_index.sql, CONCURRENTLY).
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.auto_campaign_engagement_responded_v700')
                    AND i.indisvalid AND i.indisready) THEN
    RAISE EXCEPTION 'V701: cần chỉ mục auto_campaign_engagement_responded_v700 (V700 _index.sql) trước';
  END IF;
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('private.aka_agent_proactive_item(private.auto_assistant_signals)')) IS DISTINCT FROM 'e091528d0d9ddecaa6510a192ce2b61f' THEN
    RAISE EXCEPTION 'V701: aka_agent_proactive_item khác bản V697 đã kiểm';
  END IF;
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)')) IS DISTINCT FROM 'c0d0b2db182bbec2d752a6a5f09b27aa' THEN
    RAISE EXCEPTION 'V701: aka_agent_control_assistant_proactive khác bản V697 đã kiểm';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conname IN ('auto_assistant_signals_code_check', 'auto_assistant_signal_prefs_code_check')
        AND md5(pg_get_constraintdef(oid)) = 'd4102c310460875a9d20065294fce532') <> 2 THEN
    RAISE EXCEPTION 'V701: ràng buộc mã tín hiệu khác bản V697';
  END IF;
END
$pre$;

-- 1. Mã A5.
ALTER TABLE private.auto_assistant_signals DROP CONSTRAINT auto_assistant_signals_code_check,
  ADD CONSTRAINT auto_assistant_signals_code_check CHECK (code IN ('A1', 'A2', 'A3', 'A4', 'A5'));
ALTER TABLE private.auto_assistant_signal_prefs DROP CONSTRAINT auto_assistant_signal_prefs_code_check,
  ADD CONSTRAINT auto_assistant_signal_prefs_code_check CHECK (code IN ('A1', 'A2', 'A3', 'A4', 'A5'));
COMMENT ON TABLE private.auto_assistant_signals IS
  'V697 Trợ lý aka chủ động: mỗi dòng là một việc cần khách biết (A1 chiến dịch bị dừng, A2 tài khoản mất đăng nhập, A3 hết data, A4 app máy tính chưa mở; V701: A5 khách hỏi giá chưa được trả lời). Giữ 30 ngày.';

-- 2. Công tắc việc bán hàng hôm nay.
CREATE FUNCTION private.aka_agent_sales_today_allowed(p_staff_id bigint)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_switch text; v_audience text;
BEGIN
  -- Cùng luật công tắc ai_assistant.sales_today của aka_agent_assistant_sales_today_v1 (V700): không có dòng = mọi người,
  -- giá trị hỏng = tắt, admin_akabiz chỉ admin akaBiz.
  SELECT s.value INTO v_switch FROM public.auto_system_settings s WHERE s.key = 'ai_assistant.sales_today' AND s.is_active LIMIT 1;
  v_audience := CASE
    WHEN v_switch IS NULL THEN 'all'
    WHEN NOT pg_input_is_valid(v_switch, 'jsonb') THEN 'off'
    WHEN jsonb_typeof(v_switch::jsonb) = 'object' THEN coalesce(v_switch::jsonb ->> 'audience', 'off')
    ELSE 'off' END;
  IF v_audience = 'all' THEN RETURN true; END IF;
  IF v_audience = 'admin_akabiz' THEN
    RETURN coalesce((SELECT st.is_admin_akabiz FROM public.org_staff st WHERE st.id = p_staff_id), false);
  END IF;
  RETURN false;
END
$fn$;

-- 3. Dò khách đang chờ trả lời.
CREATE FUNCTION private.aka_agent_proactive_detect_replies(p_now timestamptz DEFAULT clock_timestamp())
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
                  ORDER BY e.responded_at DESC LIMIT 100) y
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
                  ORDER BY e.responded_at DESC LIMIT 100) y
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

-- 4. Câu, nút và RPC.
CREATE OR REPLACE FUNCTION private.aka_agent_proactive_item(s private.auto_assistant_signals)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  d jsonb := s.data; v_title text; v_line text; v_actions jsonb := '[]'::jsonb; v_name text; v_note text; v_held integer := 0;
  v_level text := 'time-sensitive'; v_platform text;
BEGIN
  IF s.code = 'A1' THEN
    v_name := private.aka_agent_proactive_mask(d ->> 'campaignName', 80);
    v_note := private.aka_agent_proactive_mask(d ->> 'note', 220);
    v_title := 'Chiến dịch đã tạm dừng';
    v_line := format('"%s" dừng lúc %s', v_name, private.aka_agent_proactive_clock((d ->> 'pausedAt')::timestamptz))
              || CASE WHEN v_note <> '' THEN ': ' || v_note ELSE '.' END;
    v_actions := jsonb_build_array(
      jsonb_build_object('kind', 'resume_campaign', 'label', 'Tiếp tục chạy', 'campaignId', s.campaign_id, 'confirm', true),
      jsonb_build_object('kind', 'open_campaign', 'label', 'Xem lý do', 'campaignId', s.campaign_id));
  ELSIF s.code = 'A2' THEN
    v_name := private.aka_agent_proactive_mask(d ->> 'accountName', 60);
    v_platform := d ->> 'platform';
    SELECT count(*)::integer INTO v_held FROM public.auto_campaigns c
     WHERE c.staff_id = s.staff_id AND c.account_id = s.account_id AND c.is_delete IS NOT TRUE
       AND c.status IN ('chờ xử lý', 'đang chạy') AND c.schedule < now() + interval '12 hours';
    v_title := CASE WHEN d ->> 'event' = 'checkpoint' THEN 'Tài khoản cần xác minh' ELSE 'Tài khoản mất đăng nhập' END;
    v_line := format('"%s" %s', v_name, CASE WHEN d ->> 'event' = 'checkpoint' THEN 'đang bị Facebook yêu cầu xác minh'
                                             ELSE 'đã bị đăng xuất' END)
              || CASE WHEN v_held > 0 THEN format(', đang giữ %s chiến dịch tới giờ chạy.', v_held) ELSE '.' END;
    v_actions := jsonb_build_array(
      jsonb_build_object('kind', 'relogin_account', 'label', 'Đăng nhập lại', 'accountId', s.account_id, 'platform', v_platform));
    IF v_held = 0 THEN v_level := 'active'; END IF;
  ELSIF s.code = 'A3' THEN
    v_name := private.aka_agent_proactive_mask(d ->> 'campaignName', 80);
    v_title := 'Chiến dịch đã hết data';
    v_line := format('"%s" đã gửi hết danh sách nhưng lịch còn tới %s. Thêm data để chạy tiếp.', v_name,
                     to_char((d ->> 'endDate')::date, 'DD/MM'));
    v_actions := jsonb_build_array(
      jsonb_build_object('kind', 'add_data', 'label', 'Thêm data', 'campaignId', s.campaign_id),
      jsonb_build_object('kind', 'open_campaign', 'label', 'Xem chiến dịch', 'campaignId', s.campaign_id));
    v_level := 'active';
  ELSIF s.code = 'A5' THEN
    -- V701: khách trả lời tin chiến dịch, hỏi giá / hỏi thông tin, quá 2 giờ chưa được nhắn lại. Thấy qua Chat (source chat) hoặc
    -- qua app máy tính / App Server ghi "đã nhắn lại" (V700, source app): app chỉ thấy khi đang mở nên nói "chưa thấy".
    v_held := CASE WHEN coalesce(d ->> 'count', '') ~ '^[0-9]{1,6}$' THEN greatest((d ->> 'count')::integer, 1) ELSE 1 END;
    v_name := coalesce(nullif(private.aka_agent_proactive_mask(d -> 'people' -> 0 ->> 'name', 40), ''), 'Một khách');
    v_title := CASE WHEN v_held > 1 THEN format('%s khách đang chờ bạn trả lời', v_held) ELSE 'Khách đang chờ bạn trả lời' END;
    v_line := CASE WHEN v_held > 1
      THEN format('%s và %s người khác hỏi giá, hỏi thông tin từ %s', v_name, v_held - 1,
                  private.aka_agent_proactive_clock((d ->> 'firstAt')::timestamptz))
      ELSE format('%s hỏi giá, hỏi thông tin lúc %s', v_name, private.aka_agent_proactive_clock((d ->> 'firstAt')::timestamptz)) END
      || CASE WHEN coalesce(d ->> 'source', 'chat') = 'chat' THEN ' mà chưa được nhắn lại.' ELSE ', trợ lý chưa thấy bạn nhắn lại.' END;
    IF coalesce(d -> 'people' -> 0 ->> 'conversationId', '') ~ '^[A-Za-z0-9_-]{10,40}$' THEN
      v_actions := jsonb_build_array(jsonb_build_object('kind', 'open_chat',
        'label', CASE WHEN v_held > 1 THEN 'Trả lời người đầu tiên' ELSE 'Trả lời khách' END,
        'conversationId', d -> 'people' -> 0 ->> 'conversationId', 'chatConversationId', d -> 'people' -> 0 -> 'chatConversationId'));
    ELSIF coalesce(d -> 'people' -> 0 ->> 'campaignId', '') ~ '^[1-9][0-9]{0,17}$' THEN
      v_actions := jsonb_build_array(jsonb_build_object('kind', 'open_campaign', 'label', 'Xem chiến dịch',
        'campaignId', (d -> 'people' -> 0 ->> 'campaignId')::bigint));
    END IF;
    v_level := 'active';
  ELSE
    v_title := 'App máy tính chưa mở';
    v_line := format('%s chiến dịch chạy trên máy tính đã tới giờ từ %s nhưng app akaBiz trên máy tính đang tắt.',
                     coalesce(d ->> 'count', '1'), private.aka_agent_proactive_clock((d ->> 'firstDueAt')::timestamptz))
              || CASE WHEN coalesce(d ->> 'firstCampaignName', '') <> ''
                      THEN format(' Gồm "%s"%s.', private.aka_agent_proactive_mask(d ->> 'firstCampaignName', 80),
                                  CASE WHEN (d ->> 'count')::integer > 1 THEN ' và chiến dịch khác' ELSE '' END) ELSE '' END;
    IF jsonb_typeof(d -> 'campaignIds') = 'array' AND jsonb_array_length(d -> 'campaignIds') = 1 THEN
      v_actions := jsonb_build_array(jsonb_build_object('kind', 'open_campaign', 'label', 'Xem chiến dịch', 'campaignId', d -> 'campaignIds' -> 0));
    ELSIF jsonb_typeof(d -> 'campaignIds') = 'array' AND jsonb_array_length(d -> 'campaignIds') > 1 THEN
      v_actions := jsonb_build_array(jsonb_build_object('kind', 'open_campaigns',
        'label', format('Xem %s chiến dịch', jsonb_array_length(d -> 'campaignIds')), 'campaignIds', d -> 'campaignIds'));
    END IF;
  END IF;
  RETURN jsonb_build_object('signalId', s.id, 'code', s.code, 'title', v_title, 'line', v_line, 'actions', v_actions,
                            'level', v_level, 'campaignId', s.campaign_id, 'accountId', s.account_id, 'detectedAt', s.detected_at);
END
$fn$;

CREATE OR REPLACE FUNCTION public.aka_agent_control_assistant_proactive(p_staff_id bigint, p_organization_id bigint, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '8s' AS $fn$
DECLARE
  v_now timestamptz := clock_timestamp(); n public.auto_notifications%ROWTYPE; v_codes text[]; v_value text; v_code text; v_mode text;
  v_items jsonb; v_prefs jsonb; v_cfg jsonb := private.aka_agent_proactive_config(); v_active boolean; v_ids bigint[];
BEGIN
  IF p_staff_id IS NULL OR p_organization_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.org_staff st WHERE st.id = p_staff_id AND st.organization_id = p_organization_id
                      AND st.is_active IS TRUE AND st.deleted_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'staff_not_found');
  END IF;
  p_payload := coalesce(p_payload, '{}'::jsonb);
  v_active := coalesce(v_cfg ->> 'mode', 'off') <> 'off';

  IF p_action IN ('feedback', 'acted') THEN
    IF coalesce(p_payload ->> 'notificationId', '') !~ '^[1-9][0-9]{0,17}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_notification'); END IF;
    SELECT * INTO n FROM public.auto_notifications
     WHERE id = (p_payload ->> 'notificationId')::bigint AND staff_id = p_staff_id AND event_type = 'assistant.proactive';
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'notification_not_found'); END IF;
    v_codes := ARRAY(SELECT jsonb_array_elements_text(coalesce(n.payload -> 'codes', '[]'::jsonb)));
    v_ids := ARRAY(SELECT (x #>> '{}')::bigint FROM jsonb_array_elements(coalesce(n.payload -> 'signalIds', '[]'::jsonb)) x);
    IF p_action = 'acted' THEN
      v_value := left(coalesce(p_payload ->> 'action', ''), 40);
      UPDATE private.auto_assistant_signals SET acted_at = coalesce(acted_at, v_now), acted_action = coalesce(acted_action, v_value), updated_at = v_now
       WHERE id = ANY (v_ids) AND staff_id = p_staff_id;
      UPDATE public.auto_notifications SET read_at = coalesce(read_at, v_now), updated_at = v_now WHERE id = n.id;
      INSERT INTO private.auto_assistant_signal_prefs (staff_id, code, acted_count, updated_at)
      SELECT p_staff_id, x, 1, v_now FROM unnest(v_codes) x
      ON CONFLICT (staff_id, code) DO UPDATE SET acted_count = private.auto_assistant_signal_prefs.acted_count + 1, updated_at = v_now;
      RETURN jsonb_build_object('ok', true);
    END IF;
    v_value := p_payload ->> 'value';
    IF v_value = 'useful' THEN
      INSERT INTO private.auto_assistant_signal_prefs (staff_id, code, useful_count, updated_at)
      SELECT p_staff_id, x, 1, v_now FROM unnest(v_codes) x
      ON CONFLICT (staff_id, code) DO UPDATE SET useful_count = private.auto_assistant_signal_prefs.useful_count + 1, updated_at = v_now;
    ELSIF v_value = 'mute' THEN
      INSERT INTO private.auto_assistant_signal_prefs (staff_id, code, mode, muted_at, updated_at)
      SELECT p_staff_id, x, 'off', v_now, v_now FROM unnest(v_codes) x
      ON CONFLICT (staff_id, code) DO UPDATE SET mode = 'off', muted_at = v_now, updated_at = v_now;
      UPDATE public.auto_notifications SET read_at = coalesce(read_at, v_now), updated_at = v_now WHERE id = n.id;
    ELSE
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_value');
    END IF;
    RETURN jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes));
  END IF;

  IF p_action = 'set_pref' THEN
    v_code := p_payload ->> 'code'; v_mode := p_payload ->> 'mode';
    IF v_code NOT IN ('A1', 'A2', 'A3', 'A4', 'A5') OR v_mode NOT IN ('on', 'off') THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_pref'); END IF;
    INSERT INTO private.auto_assistant_signal_prefs (staff_id, code, mode, muted_at, updated_at)
    VALUES (p_staff_id, v_code, v_mode, CASE WHEN v_mode = 'off' THEN v_now END, v_now)
    ON CONFLICT (staff_id, code) DO UPDATE SET mode = EXCLUDED.mode, muted_at = EXCLUDED.muted_at, updated_at = v_now;
    p_action := 'state';
  END IF;

  IF p_action = 'state' THEN
    -- Dải "Cần bạn xử lý": việc kẹt đã báo và còn mở (chỉ khi người này đang ở nhóm gửi).
    IF v_active THEN
      SELECT coalesce(jsonb_agg(private.aka_agent_proactive_item(s) || jsonb_build_object('notificationId', s.notification_id,
               'assistantItemId', (SELECT m.id FROM public.ai_message m WHERE m.notification_id = s.notification_id))
               ORDER BY array_position(ARRAY['A2', 'A1', 'A5', 'A4', 'A3'], s.code), s.sent_at DESC), '[]'::jsonb)
        INTO v_items
        FROM (SELECT * FROM private.auto_assistant_signals s
               WHERE s.staff_id = p_staff_id AND s.status = 'sent' ORDER BY s.sent_at DESC LIMIT 20) s;
    END IF;
    SELECT coalesce(jsonb_object_agg(k.code, coalesce(p.mode, 'on')), '{}'::jsonb) INTO v_prefs
      FROM unnest(ARRAY['A1', 'A2', 'A3', 'A4', 'A5']) AS k(code)
      LEFT JOIN private.auto_assistant_signal_prefs p ON p.staff_id = p_staff_id AND p.code = k.code;
    RETURN jsonb_build_object('ok', true, 'enabled', v_active AND private.aka_agent_proactive_route(p_staff_id, p_organization_id, 'A1') <> 'off',
                              'todo', coalesce(v_items, '[]'::jsonb), 'prefs', v_prefs, 'serverTime', v_now);
  END IF;

  RETURN jsonb_build_object('ok', false, 'code', 'invalid_action');
END
$fn$;

REVOKE ALL ON FUNCTION private.aka_agent_sales_today_allowed(bigint), private.aka_agent_proactive_detect_replies(timestamptz)
  FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.aka_agent_proactive_item(private.auto_assistant_signals) FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb) FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb) TO service_role;

-- 5. Job 10 phút một lần, lệch phút :00 (nhiều job khác chạy đúng :00).
DO $cron$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL AND to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-assistant-replies') THEN
      PERFORM cron.schedule('aka-agent-assistant-replies', '3,13,23,33,43,53 * * * *',
                            'select private.aka_agent_proactive_detect_replies(clock_timestamp())');
    END IF;
  END IF;
END
$cron$;

DO $post$
BEGIN
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('private.aka_agent_proactive_item(private.auto_assistant_signals)')) IS DISTINCT FROM '71ceb64495442f1456532f771267a1a1' OR (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)')) IS DISTINCT FROM 'a07a70964662f3b7f959ad7fe8b233e2' THEN
    RAISE EXCEPTION 'V701: thân hàm sau khi thay khác bản sinh';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conname IN ('auto_assistant_signals_code_check', 'auto_assistant_signal_prefs_code_check')
        AND pg_get_constraintdef(oid) LIKE '%A5%') <> 2 THEN
    RAISE EXCEPTION 'V701: ràng buộc chưa nhận A5';
  END IF;
  IF has_function_privilege('anon', 'private.aka_agent_proactive_detect_replies(timestamptz)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V701: lộ quyền';
  END IF;
END
$post$;

COMMIT;
