-- Gỡ V701 (sinh bằng node scripts/build-v701-sql.cjs): bỏ job, hai hàm mới, trả thân hàm và ràng buộc về V697.
-- Xoá tín hiệu / cài đặt A5 (thông báo đã gửi giữ nguyên trong hộp Trợ lý aka). Sau đó xoá dòng sổ V701 nếu muốn apply lại.
BEGIN;
SET LOCAL lock_timeout = '3s';
-- Bản vá ngoài kho 06/12/2026 (migrations/snapshots/assistant-proactive-email-20261206/README.md): A6 sửa aka_agent_proactive_item,
-- aka_agent_control_assistant_proactive và hai ràng buộc mà tệp này trả về V697. Còn bản vá thì tệp này xoá mất nhánh A6 trong khi
-- hàm dò A6 vẫn tạo tín hiệu, nên phải gỡ bản vá đó trước (và thu hẹp ràng buộc theo khối chú thích cuối tệp gỡ của nó).
DO $patch$
BEGIN
  IF to_regprocedure('private.aka_agent_proactive_detect_email_loi(timestamptz,integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'gỡ V701: còn bản vá A6 06/12/2026, gỡ trước bằng migrations/snapshots/assistant-proactive-email-20261206/rollback_proactive_email_loi.sql';
  END IF;
  IF EXISTS (SELECT 1 FROM private.auto_assistant_signals WHERE code = 'A6') OR EXISTS (SELECT 1 FROM private.auto_assistant_signal_prefs WHERE code = 'A6') THEN
    RAISE EXCEPTION 'gỡ V701: còn dòng mã A6, xoá theo khối chú thích cuối migrations/snapshots/assistant-proactive-email-20261206/rollback_proactive_email_loi.sql';
  END IF;
END
$patch$;
DO $cron$
BEGIN
  -- Hai IF lồng: cả biểu thức được phân tích một lần, DB không có pg_cron thì cron.job báo lỗi.
  IF to_regnamespace('cron') IS NOT NULL AND to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-assistant-replies') THEN
      PERFORM cron.unschedule('aka-agent-assistant-replies');
    END IF;
  END IF;
END
$cron$;
DROP FUNCTION IF EXISTS private.aka_agent_proactive_detect_replies(timestamptz);
DROP FUNCTION IF EXISTS private.aka_agent_sales_today_allowed(bigint);
DELETE FROM private.auto_assistant_signals WHERE code = 'A5';
DELETE FROM private.auto_assistant_signal_prefs WHERE code = 'A5';
ALTER TABLE private.auto_assistant_signals DROP CONSTRAINT auto_assistant_signals_code_check,
  ADD CONSTRAINT auto_assistant_signals_code_check CHECK (code IN ('A1', 'A2', 'A3', 'A4'));
ALTER TABLE private.auto_assistant_signal_prefs DROP CONSTRAINT auto_assistant_signal_prefs_code_check,
  ADD CONSTRAINT auto_assistant_signal_prefs_code_check CHECK (code IN ('A1', 'A2', 'A3', 'A4'));
COMMENT ON TABLE private.auto_assistant_signals IS
  'V697 Trợ lý aka chủ động: mỗi dòng là một việc cần khách biết (A1 chiến dịch bị dừng, A2 tài khoản mất đăng nhập, A3 hết data, A4 app máy tính chưa mở). Giữ 30 ngày.';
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
    IF v_code NOT IN ('A1', 'A2', 'A3', 'A4') OR v_mode NOT IN ('on', 'off') THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_pref'); END IF;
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
               ORDER BY array_position(ARRAY['A2', 'A1', 'A4', 'A3'], s.code), s.sent_at DESC), '[]'::jsonb)
        INTO v_items
        FROM (SELECT * FROM private.auto_assistant_signals s
               WHERE s.staff_id = p_staff_id AND s.status = 'sent' ORDER BY s.sent_at DESC LIMIT 20) s;
    END IF;
    SELECT coalesce(jsonb_object_agg(k.code, coalesce(p.mode, 'on')), '{}'::jsonb) INTO v_prefs
      FROM unnest(ARRAY['A1', 'A2', 'A3', 'A4']) AS k(code)
      LEFT JOIN private.auto_assistant_signal_prefs p ON p.staff_id = p_staff_id AND p.code = k.code;
    RETURN jsonb_build_object('ok', true, 'enabled', v_active AND private.aka_agent_proactive_route(p_staff_id, p_organization_id, 'A1') <> 'off',
                              'todo', coalesce(v_items, '[]'::jsonb), 'prefs', v_prefs, 'serverTime', v_now);
  END IF;

  RETURN jsonb_build_object('ok', false, 'code', 'invalid_action');
END
$fn$;

REVOKE ALL ON FUNCTION private.aka_agent_proactive_item(private.auto_assistant_signals) FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb) FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb) TO service_role;
DO $post$
BEGIN
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('private.aka_agent_proactive_item(private.auto_assistant_signals)')) IS DISTINCT FROM 'e091528d0d9ddecaa6510a192ce2b61f' OR (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)')) IS DISTINCT FROM 'c0d0b2db182bbec2d752a6a5f09b27aa' THEN
    RAISE EXCEPTION 'gỡ V701: thân hàm chưa về bản V697';
  END IF;
END
$post$;
COMMIT;
