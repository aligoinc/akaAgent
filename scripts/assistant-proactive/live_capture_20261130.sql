-- Thân hàm production đọc 30/11/2026 (chỉ đọc, MCP pg_get_functiondef) để bài kiểm V697 chạy đúng trigger capture đang chạy:
--   private.aka_agent_notification_capture_campaign()  md5 dd8a7bc18758e3ffb5e6103ecad9b1da (V680: bỏ "tạm dừng" do khách tự bấm)
--   private.aka_agent_notification_capture_account()   md5 6876be1efe4c2ce6f837b57d5584e2d9
--   private.aka_agent_notification_user_pause_note(text) md5 821f43e5352b3d44e93c687cc00979e9
-- Nền thử (V457) mang bản cũ hơn; nạp đè sau base().

CREATE OR REPLACE FUNCTION private.aka_agent_notification_user_pause_note(p_note text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  -- Cắt khoảng trắng hai đầu theo bộ ký tự \s của JavaScript (gồm khoảng trắng Unicode như NBSP, U+3000).
  SELECT CASE
    WHEN p_note IS NULL THEN true
    ELSE (SELECT t = '' OR t IN ('Chờ data phù hợp', 'Chờ data mới') OR t LIKE 'Đang chờ tạm dừng%'
            FROM (SELECT regexp_replace(p_note, E'^[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+|[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+$', '', 'g') AS t) x)
  END
$function$;

CREATE OR REPLACE FUNCTION private.aka_agent_notification_capture_campaign()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sub public.auto_notification_subscriptions%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_to text := NEW.status;
  v_cooldown integer;
  v_last bigint;
  v_org bigint;
  v_digest integer; v_deliver timestamptz; v_prev_deliver timestamptz; v_prev_status text;
BEGIN
  IF NOT private.aka_agent_notification_enabled() THEN RETURN NULL; END IF;
  SELECT * INTO v_sub FROM public.auto_notification_subscriptions
   WHERE staff_id = NEW.staff_id AND event_type = 'campaign.status_changed' AND scope = 'own' AND is_enabled;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT (coalesce(v_sub.filters -> 'toStatuses', private.aka_agent_notification_default_filters('campaign.status_changed') -> 'toStatuses') ? v_to) THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(v_sub.filters -> 'campaignIds') = 'array' AND NOT ((v_sub.filters -> 'campaignIds') @> to_jsonb(NEW.id)) THEN
    RETURN NULL;
  END IF;
  -- V680: chỉ báo "tạm dừng" khi hệ thống tự dừng (ghi chú có lý do). Khách tự bấm Tạm dừng thì ghi chú trống, hoặc giữ câu chờ
  -- của Nhóm data, hoặc là câu "Đang chờ tạm dừng" của bộ chạy Desktop (private.aka_agent_notification_user_pause_note).
  IF v_to = 'tạm dừng' AND private.aka_agent_notification_user_pause_note(NEW.note) THEN
    RETURN NULL;
  END IF;
  -- V475: chiến dịch do Quy trình quản lý. Bộ máy mở lại chiến dịch mỗi khi có khách tới bước gửi, nên "hoàn thành",
  -- "đang chạy", "chờ xử lý" lặp nhiều lần mỗi ngày mà không cần ai xử lý. Khi quy trình đang chạy hoặc tạm dừng chỉ báo
  -- "tạm dừng"/"lỗi". Quy trình đã dừng/xóa, hoặc chưa có bảng Quy trình (V473 gỡ ra): như chiến dịch thường.
  IF v_to NOT IN ('tạm dừng', 'lỗi') AND to_regclass('public.auto_journey_step_campaigns') IS NOT NULL
     AND to_regclass('public.auto_journeys') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.auto_journey_step_campaigns sc JOIN public.auto_journeys j ON j.id = sc.journey_id
                WHERE sc.campaign_id = NEW.id AND j.is_delete = false AND j.status IN ('active', 'paused')) THEN
      RETURN NULL;
    END IF;
  END IF;
  -- V561: chiến dịch đang bật "Lặp lại sau khi chạy xong" mà bộ chạy chưa biết tính năng đánh "hoàn thành" ở lượt giữa: bộ quét sẽ mở
  -- lại ngay sau đó, nên không báo. Lượt cuối (đủ số lượt, tới ngày kết thúc) báo như thường. Bộ quét đang tắt, hàm chưa có hoặc
  -- hàm lỗi: báo như chiến dịch thường.
  IF v_to = 'hoàn thành' AND NEW.extra_settings -> 'repeatAfterCompletionEnabled' = 'true'::jsonb
     AND to_regprocedure('private.aka_agent_campaign_repeat_will_reopen(public.auto_campaigns)') IS NOT NULL THEN
    IF private.aka_agent_campaign_repeat_will_reopen(NEW) THEN RETURN NULL; END IF;
  END IF;
  v_cooldown := CASE WHEN v_to IN ('đang chạy', 'chờ xử lý') THEN coalesce(v_sub.cooldown_minutes, 15)
    ELSE coalesce(v_sub.cooldown_minutes, private.aka_agent_notification_int_setting('notifications.cooldown_minutes.campaign', 10)) END;
  IF v_cooldown > 0 THEN
    SELECT n.id INTO v_last FROM public.auto_notifications n
     WHERE n.staff_id = NEW.staff_id AND n.event_type = 'campaign.status_changed' AND n.entity_key = 'campaign:' || NEW.id
       AND n.occurred_at > v_now - make_interval(mins => v_cooldown) AND n.payload ->> 'toStatus' = v_to
       AND n.content_status <> 'failed'
     ORDER BY n.occurred_at DESC LIMIT 1;
    IF FOUND THEN
      UPDATE public.auto_notifications
         SET payload = payload || jsonb_build_object('suppressedCount', coalesce((payload ->> 'suppressedCount')::integer, 0) + 1,
                                                    'lastOccurredAt', v_now),
             updated_at = v_now
       WHERE id = v_last;
      RETURN NULL;
    END IF;
  END IF;
  -- Gom: thông báo đầu tiên trong lúc yên gửi sau 30 giây; các thay đổi cùng trạng thái tiếp theo của nhân viên
  -- dồn vào mốc kế tiếp (cách lần gửi trước ≥ digest phút) để worker gộp thành 1 thông báo.
  v_deliver := v_now + interval '30 seconds';
  v_digest := private.aka_agent_notification_int_setting('notifications.digest_minutes.campaign', 10);
  IF v_digest > 0 THEN
    SELECT n.deliver_after, n.content_status INTO v_prev_deliver, v_prev_status FROM public.auto_notifications n
     WHERE n.staff_id = NEW.staff_id AND n.event_type = 'campaign.status_changed'
       AND n.deliver_after > v_now - make_interval(mins => v_digest)
       AND n.content_status IN ('pending', 'rendering', 'ready') AND n.payload ->> 'toStatus' = v_to
     ORDER BY n.deliver_after DESC LIMIT 1;
    IF FOUND THEN
      v_deliver := CASE WHEN v_prev_status = 'pending' THEN v_prev_deliver
                        ELSE greatest(v_deliver, v_prev_deliver + make_interval(mins => v_digest)) END;
    END IF;
  END IF;
  v_org := private.aka_agent_notification_staff_org(NEW.staff_id, NEW.organization_id);
  INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, severity, campaign_id, account_id, entity_key,
                                         occurred_at, deliver_after, dedupe_key, payload)
  VALUES (v_org, NEW.staff_id, 'campaign.status_changed', CASE WHEN v_to = 'tạm dừng' THEN 'warning' ELSE 'info' END,
          NEW.id, NEW.account_id, 'campaign:' || NEW.id, v_now, v_deliver,
          format('cs:%s:%s:%s', NEW.id, v_to, txid_current()),
          jsonb_build_object('campaignId', NEW.id, 'campaignName', NEW.name, 'actionId', NEW.action_id, 'accountId', NEW.account_id,
                             'fromStatus', OLD.status, 'toStatus', v_to, 'note', NEW.note, 'changedAt', v_now,
                             'source', private.aka_agent_notification_change_source()))
  ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION private.aka_agent_notification_capture_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sub public.auto_notification_subscriptions%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_kind text; v_event text; v_cooldown integer; v_last bigint; v_org bigint; v_filter_key text;
BEGIN
  IF NEW.is_delete IS TRUE THEN RETURN NULL; END IF;
  IF OLD.login_status IS DISTINCT FROM NEW.login_status THEN
    v_kind := 'login';
    v_event := CASE NEW.login_status WHEN 'đã đăng nhập' THEN 'login' WHEN 'chưa đăng nhập' THEN 'logout' WHEN 'checkpoint' THEN 'checkpoint' END;
  ELSIF OLD.mobile_device_id IS DISTINCT FROM NEW.mobile_device_id AND NEW.flatform_type = 'sms' THEN
    v_kind := 'device';
    v_event := CASE WHEN NEW.mobile_device_id IS NULL THEN 'logout' ELSE 'login' END;
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    v_kind := 'run';
    v_event := NEW.status;
  END IF;
  IF v_event IS NULL THEN RETURN NULL; END IF;
  IF NOT private.aka_agent_notification_enabled() THEN RETURN NULL; END IF;
  SELECT * INTO v_sub FROM public.auto_notification_subscriptions
   WHERE staff_id = NEW.staff_id AND event_type = 'account.status_changed' AND scope = 'own' AND is_enabled;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_filter_key := CASE WHEN v_kind = 'run' THEN 'runStatuses' ELSE 'loginEvents' END;
  IF NOT (coalesce(v_sub.filters -> v_filter_key, private.aka_agent_notification_default_filters('account.status_changed') -> v_filter_key) ? v_event) THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(v_sub.filters -> 'accountIds') = 'array' AND NOT ((v_sub.filters -> 'accountIds') @> to_jsonb(NEW.id)) THEN
    RETURN NULL;
  END IF;
  v_cooldown := coalesce(v_sub.cooldown_minutes, private.aka_agent_notification_int_setting('notifications.cooldown_minutes.account', 15));
  IF v_cooldown > 0 THEN
    SELECT n.id INTO v_last FROM public.auto_notifications n
     WHERE n.staff_id = NEW.staff_id AND n.event_type = 'account.status_changed' AND n.entity_key = 'account:' || NEW.id
       AND n.occurred_at > v_now - make_interval(mins => v_cooldown) AND n.payload ->> 'event' = v_event
       AND n.content_status <> 'failed'
     ORDER BY n.occurred_at DESC LIMIT 1;
    IF FOUND THEN
      UPDATE public.auto_notifications
         SET payload = payload || jsonb_build_object('suppressedCount', coalesce((payload ->> 'suppressedCount')::integer, 0) + 1,
                                                    'lastOccurredAt', v_now),
             updated_at = v_now
       WHERE id = v_last;
      RETURN NULL;
    END IF;
  END IF;
  v_org := private.aka_agent_notification_staff_org(NEW.staff_id, NEW.organization_id);
  INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, severity, account_id, entity_key,
                                         occurred_at, deliver_after, dedupe_key, payload)
  VALUES (v_org, NEW.staff_id, 'account.status_changed',
          CASE WHEN v_event IN ('logout', 'checkpoint') THEN 'critical' ELSE 'info' END,
          NEW.id, 'account:' || NEW.id, v_now, v_now + interval '30 seconds',
          format('as:%s:%s:%s', NEW.id, v_event, txid_current()),
          jsonb_build_object('accountId', NEW.id, 'accountName', NEW.name, 'platform', NEW.flatform_type, 'kind', v_kind, 'event', v_event,
                             'fromLoginStatus', OLD.login_status, 'toLoginStatus', NEW.login_status,
                             'fromStatus', OLD.status, 'toStatus', NEW.status,
                             'deviceAttached', NEW.mobile_device_id IS NOT NULL, 'changedAt', v_now,
                             'source', private.aka_agent_notification_change_source()))
  ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN NULL;
END
$function$;
