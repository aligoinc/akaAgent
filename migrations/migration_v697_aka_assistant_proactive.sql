-- V697: Trợ lý aka chủ động, đợt 1 "việc đang kẹt" (docs/AKA_ASSISTANT_PROACTIVE_PLAN.md mục 3, 4, 5).
--
-- Chỉ thêm đối tượng mới, không sửa hàm hay trigger đang có:
--   * loại thông báo hiển thị mới `assistant.proactive` (thêm vào ràng buộc event_type của auto_notifications);
--   * private.auto_assistant_signals (hàng tín hiệu) và private.auto_assistant_signal_prefs (cài đặt + bộ đếm theo người, theo mã);
--   * thiết lập `ai_assistant.proactive` (V697 đặt {"mode":"off"}: không ghi, không gửi gì);
--   * A1 chiến dịch bị hệ thống tạm dừng, A2 tài khoản đang giữ chiến dịch mất đăng nhập / checkpoint, A3 chiến dịch chạy hết data
--     khi lịch còn ngày: hai trigger AFTER UPDATE mới trên auto_campaigns (chỉ khi trạng thái đổi sang "tạm dừng" / "hoàn thành")
--     và auto_accounts (chỉ khi login_status đổi). Không dựa vào thông báo cũ vì thông báo cũ chỉ tạo cho người đã bật loại đó
--     (đo 30/11/2026: 105 / 832 người đang chạy chiến dịch có đăng ký thông báo tài khoản, 131 người bật "hoàn thành");
--   * trigger BEFORE INSERT trên auto_notifications (~2–3 nghìn dòng/ngày, không phải bảng nóng): ở chế độ gửi, thông báo cũ của
--     cùng việc bị thay bằng tin chủ động (không gửi hai bản); ở chế độ `shadow` chỉ ghi tín hiệu, thông báo cũ đi như trước;
--   * A4 (chiến dịch chạy trên máy tính đã tới giờ mà app Desktop chưa mở) do job dò, 5 phút một lần, 07:00–20:30;
--   * bộ chọn private.aka_agent_proactive_tick (job pg_cron mỗi phút): kiểm lại điều kiện, giờ yên lặng, gom theo người, trần mỗi
--     ngày, nhắc lại một lần sau 24 giờ (kèm email), rồi chèn thông báo `assistant.proactive` đã sẵn sàng. Trigger V624 chép nó
--     vào hộp Trợ lý aka; lượt đẩy / email do bộ gửi trên Fly lấy đi như mọi thông báo;
--   * RPC public.aka_agent_control_assistant_proactive (chỉ service_role, cho API Web / iOS): việc cần làm đang mở, phản hồi
--     (hữu ích / đừng báo loại này), đánh dấu đã bấm nút, cài đặt theo loại.
--
-- Phát hiện không dùng AI; câu chữ là mẫu cố định điền số. Không đọc bảng nóng theo kiểu quét: A1–A3 đọc dòng chiến dịch / tài
-- khoản theo khoá chính, A4 đọc chiến dịch theo staff_id (auto_campaigns_staff_id_idx) chỉ cho nhân viên Desktop đang tắt app.
-- Gỡ: migrations/rollback_v697_aka_assistant_proactive.sql (xoá cả thông báo assistant.proactive và mục hộp Trợ lý aka của nó).

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v697_%') THEN
    RAISE EXCEPTION 'V697: sổ migration đã có V697, không chạy lại';
  END IF;
  IF to_regclass('private.auto_assistant_signals') IS NOT NULL OR to_regclass('private.auto_assistant_signal_prefs') IS NOT NULL THEN
    RAISE EXCEPTION 'V697: bảng tín hiệu đã có';
  END IF;
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
       WHERE c.conrelid = 'public.auto_notifications'::regclass AND c.conname = 'auto_notifications_event_type_check')
     IS DISTINCT FROM 'CHECK ((event_type = ANY (ARRAY[''campaign.status_changed''::text, ''account.status_changed''::text, ''report.scheduled''::text, ''data_group.membership_changed''::text, ''system.test''::text, ''system.verify_email''::text, ''package.expiring''::text, ''assistant.result''::text, ''report.morning''::text])))' THEN
    RAISE EXCEPTION 'V697: danh sách loại thông báo khác bản đọc 30/11/2026';
  END IF;
  IF to_regprocedure('private.aka_agent_notification_refresh_channel_state(bigint,text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_setting(text,text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_enabled()') IS NULL
     OR to_regprocedure('private.aka_agent_ai_assistant_notice_allowed(bigint,bigint)') IS NULL
     OR to_regprocedure('public.aka_agent_app_access_staff_allowed(bigint,text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_user_pause_note(text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_staff_org(bigint,bigint)') IS NULL THEN
    RAISE EXCEPTION 'V697: thiếu hàm nền (trung tâm thông báo V457, hộp Trợ lý aka V624)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.auto_notifications'::regclass AND tgname = 'trg_aka_agent_proactive_divert') THEN
    RAISE EXCEPTION 'V697: trigger đã có';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname IN ('trg_aka_agent_proactive_campaign', 'trg_aka_agent_proactive_account')) THEN
    RAISE EXCEPTION 'V697: trigger đã có';
  END IF;
END
$pre$;

-- 1. Loại thông báo mới ------------------------------------------------------------------------------------------------------
ALTER TABLE public.auto_notifications DROP CONSTRAINT auto_notifications_event_type_check;
ALTER TABLE public.auto_notifications ADD CONSTRAINT auto_notifications_event_type_check CHECK (event_type = ANY (ARRAY[
  'campaign.status_changed'::text, 'account.status_changed'::text, 'report.scheduled'::text, 'data_group.membership_changed'::text,
  'system.test'::text, 'system.verify_email'::text, 'package.expiring'::text, 'assistant.result'::text, 'report.morning'::text,
  'assistant.proactive'::text]));

-- 2. Thiết lập (tắt) ----------------------------------------------------------------------------------------------------------
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES ('ai_assistant.proactive', '{"mode":"off"}',
        'Trợ lý aka chủ động (V697). mode: off | shadow (chỉ ghi tín hiệu) | admin_akabiz | orgs (+organizationIds) | all. '
        || 'Người ngoài nhóm gửi được ghi như shadow. Tuỳ chọn: signals {"A1":true,...}, dailyCap (3), stuckExtra (2), '
        || 'quietStart ("21:00"), quietEnd ("07:00"), holdSeconds (60), remindHours (24), push (true), email (true).',
        false, true)
ON CONFLICT (key) DO NOTHING;

-- 3. Bảng --------------------------------------------------------------------------------------------------------------------
CREATE TABLE private.auto_assistant_signals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  code text NOT NULL CHECK (code IN ('A1', 'A2', 'A3', 'A4')),
  subject_key text NOT NULL,
  campaign_id bigint,
  account_id bigint,
  data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  status text NOT NULL CHECK (status IN ('pending', 'shadow', 'sent', 'resolved', 'dropped')),
  reason text,
  source_notification_id bigint,
  notification_id bigint,
  remind_notification_id bigint,
  detected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz,
  reminded_at timestamptz,
  resolved_at timestamptz,
  acted_at timestamptz,
  acted_action text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE private.auto_assistant_signals IS
  'V697 Trợ lý aka chủ động: mỗi dòng là một việc cần khách biết (A1 chiến dịch bị dừng, A2 tài khoản mất đăng nhập, A3 hết data, A4 app máy tính chưa mở). Giữ 30 ngày.';
-- Mỗi (người, mã, đối tượng) chỉ một tín hiệu đang mở.
CREATE UNIQUE INDEX uq_auto_assistant_signals_open ON private.auto_assistant_signals (staff_id, code, subject_key)
  WHERE status IN ('pending', 'shadow', 'sent');
CREATE INDEX idx_auto_assistant_signals_open ON private.auto_assistant_signals (status, detected_at) WHERE status IN ('pending', 'shadow', 'sent');
CREATE INDEX idx_auto_assistant_signals_staff ON private.auto_assistant_signals (staff_id, code, subject_key, sent_at DESC);
CREATE INDEX idx_auto_assistant_signals_notification ON private.auto_assistant_signals (notification_id) WHERE notification_id IS NOT NULL;
CREATE INDEX idx_auto_assistant_signals_created ON private.auto_assistant_signals (created_at);

CREATE TABLE private.auto_assistant_signal_prefs (
  staff_id bigint NOT NULL,
  code text NOT NULL CHECK (code IN ('A1', 'A2', 'A3', 'A4')),
  mode text NOT NULL DEFAULT 'on' CHECK (mode IN ('on', 'off')),
  sent_count integer NOT NULL DEFAULT 0,
  acted_count integer NOT NULL DEFAULT 0,
  useful_count integer NOT NULL DEFAULT 0,
  muted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (staff_id, code)
);
COMMENT ON TABLE private.auto_assistant_signal_prefs IS
  'V697: mỗi (người, mã tín hiệu) bật / tắt ("Đừng báo loại này") và bộ đếm gửi / bấm nút / hữu ích.';

ALTER TABLE private.auto_assistant_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_assistant_signal_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.auto_assistant_signals, private.auto_assistant_signal_prefs FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;

-- 4. Cấu hình và tuyến gửi ---------------------------------------------------------------------------------------------------
CREATE FUNCTION private.aka_agent_proactive_config()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v jsonb;
BEGIN
  BEGIN
    v := (SELECT value FROM public.auto_system_settings WHERE key = 'ai_assistant.proactive' AND is_active)::jsonb;
  EXCEPTION WHEN others THEN v := NULL;
  END;
  IF v IS NULL OR jsonb_typeof(v) <> 'object' THEN v := '{"mode":"off"}'::jsonb; END IF;
  RETURN jsonb_build_object('mode', 'off', 'signals', '{"A1":true,"A2":true,"A3":true,"A4":true}'::jsonb, 'dailyCap', 3, 'stuckExtra', 2,
           'quietStart', '21:00', 'quietEnd', '07:00', 'holdSeconds', 60, 'remindHours', 24, 'push', true, 'email', true,
           'organizationIds', '[]'::jsonb) || v;
END
$fn$;

-- off: không làm gì. shadow: chỉ ghi. send: ghi và gửi (thay thông báo cũ).
CREATE FUNCTION private.aka_agent_proactive_route(p_staff_id bigint, p_organization_id bigint, p_code text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE c jsonb := private.aka_agent_proactive_config(); v_mode text; v_in boolean := false;
BEGIN
  v_mode := coalesce(c ->> 'mode', 'off');
  IF v_mode NOT IN ('shadow', 'admin_akabiz', 'orgs', 'all') THEN RETURN 'off'; END IF;
  IF coalesce(c -> 'signals' ->> p_code, 'true') = 'false' THEN RETURN 'off'; END IF;
  IF p_staff_id IS NULL OR p_organization_id IS NULL THEN RETURN 'off'; END IF;
  IF v_mode = 'shadow' THEN RETURN 'shadow'; END IF;
  IF v_mode = 'all' THEN v_in := true;
  ELSIF v_mode = 'admin_akabiz' THEN
    v_in := coalesce((SELECT s.is_admin_akabiz FROM public.org_staff s WHERE s.id = p_staff_id), false);
  ELSIF v_mode = 'orgs' AND jsonb_typeof(c -> 'organizationIds') = 'array' THEN
    v_in := EXISTS (SELECT 1 FROM jsonb_array_elements(c -> 'organizationIds') x
                     WHERE (x #>> '{}') ~ '^[0-9]{1,18}$' AND (x #>> '{}')::bigint = p_organization_id);
  END IF;
  IF NOT v_in THEN RETURN 'shadow'; END IF;
  -- Tin chủ động chỉ có chỗ hiện khi hộp Trợ lý aka nhận thông báo (V624). Khách tắt loại này: thông báo cũ đi như trước.
  IF NOT private.aka_agent_ai_assistant_notice_allowed(p_staff_id, p_organization_id) THEN RETURN 'shadow'; END IF;
  IF EXISTS (SELECT 1 FROM private.auto_assistant_signal_prefs p WHERE p.staff_id = p_staff_id AND p.code = p_code AND p.mode = 'off') THEN
    RETURN 'shadow';
  END IF;
  RETURN 'send';
END
$fn$;

-- Ghi / gộp một tín hiệu. Trả id tín hiệu (NULL khi tuyến off).
CREATE FUNCTION private.aka_agent_proactive_record(p_staff_id bigint, p_organization_id bigint, p_code text, p_subject text,
  p_campaign_id bigint, p_account_id bigint, p_data jsonb, p_route text, p_source_notification_id bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_now timestamptz := clock_timestamp(); v_id bigint; v_status text;
BEGIN
  IF p_route NOT IN ('send', 'shadow') THEN RETURN NULL; END IF;
  v_status := CASE WHEN p_route = 'send' THEN 'pending' ELSE 'shadow' END;
  UPDATE private.auto_assistant_signals s
     SET data = s.data || coalesce(p_data, '{}'::jsonb), last_seen_at = v_now, updated_at = v_now,
         -- Tín hiệu đang ghi bóng mà người này vừa được bật gửi: chuyển sang chờ gửi.
         status = CASE WHEN s.status = 'shadow' AND v_status = 'pending' THEN 'pending' ELSE s.status END,
         source_notification_id = coalesce(p_source_notification_id, s.source_notification_id)
   WHERE s.staff_id = p_staff_id AND s.code = p_code AND s.subject_key = p_subject AND s.status IN ('pending', 'shadow', 'sent')
  RETURNING s.id INTO v_id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO private.auto_assistant_signals (staff_id, organization_id, code, subject_key, campaign_id, account_id, data, status,
      source_notification_id, detected_at, last_seen_at, created_at, updated_at)
  VALUES (p_staff_id, p_organization_id, p_code, p_subject, p_campaign_id, p_account_id, coalesce(p_data, '{}'::jsonb), v_status,
      p_source_notification_id, v_now, v_now, v_now, v_now)
  ON CONFLICT (staff_id, code, subject_key) WHERE status IN ('pending', 'shadow', 'sent') DO UPDATE
     SET data = private.auto_assistant_signals.data || EXCLUDED.data, last_seen_at = EXCLUDED.last_seen_at, updated_at = EXCLUDED.updated_at
  RETURNING id INTO v_id;
  RETURN v_id;
END
$fn$;

-- Chiến dịch đủ điều kiện A3: hoàn thành vì hết data trong khi lịch còn ngày (không làm mới data, không lấy từ Nhóm data, không
-- lặp lại, không phải chiến dịch do quy trình / up tin quản lý).
CREATE FUNCTION private.aka_agent_proactive_a3_campaign(c public.auto_campaigns, p_now timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $fn$
  SELECT c.status = 'hoàn thành' AND c.is_delete IS NOT TRUE
     AND c.schedule_end_date IS NOT NULL
     AND (c.schedule_end_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date > (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
     AND coalesce(c.refresh_data, false) = false
     AND c.data_target_source_mode IS DISTINCT FROM 'data_group'
     AND coalesce(c.extra_settings -> 'repeatAfterCompletionEnabled', 'false'::jsonb) IS DISTINCT FROM 'true'::jsonb
     AND coalesce(c.extra_settings -> 'zaloShareRepeatEnabled', 'false'::jsonb) IS DISTINCT FROM 'true'::jsonb
     AND c.name NOT LIKE '[Quy trình]%' AND c.name NOT LIKE 'Up tin cho chiến dịch %'
     AND c.action_id IS DISTINCT FROM 'zalo_message_group_realtime'
$fn$;

-- Số chiến dịch chưa xong đang dùng tài khoản (đọc theo staff_id: auto_campaigns không có chỉ mục account_id thường).
CREATE FUNCTION private.aka_agent_proactive_account_held(p_staff_id bigint, p_account_id bigint)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
  SELECT count(*)::integer FROM public.auto_campaigns c
   WHERE c.staff_id = p_staff_id AND c.account_id = p_account_id AND c.is_delete IS NOT TRUE AND c.status IN ('chờ xử lý', 'đang chạy')
$fn$;

-- 5. Trigger: thông báo chiến dịch / tài khoản vừa tạo → tín hiệu -------------------------------------------------------------
CREATE FUNCTION private.aka_agent_proactive_divert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  v_code text; v_subject text; v_route text; v_data jsonb; c public.auto_campaigns%ROWTYPE; v_now timestamptz := clock_timestamp();
  v_pending boolean;
BEGIN
  IF NEW.staff_id IS NULL OR NEW.organization_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.event_type = 'campaign.status_changed' AND NEW.campaign_id IS NOT NULL THEN
    IF NEW.payload ->> 'toStatus' = 'tạm dừng' THEN
      v_code := 'A1';
      v_data := jsonb_build_object('campaignName', NEW.payload ->> 'campaignName', 'actionId', NEW.payload ->> 'actionId',
                                   'accountId', NEW.account_id, 'note', NEW.payload ->> 'note', 'pausedAt', NEW.occurred_at);
    ELSIF NEW.payload ->> 'toStatus' = 'hoàn thành' THEN
      SELECT * INTO c FROM public.auto_campaigns WHERE id = NEW.campaign_id;
      IF NOT FOUND OR NOT private.aka_agent_proactive_a3_campaign(c, v_now) THEN RETURN NEW; END IF;
      v_code := 'A3';
      v_data := jsonb_build_object('campaignName', c.name, 'actionId', c.action_id, 'accountId', c.account_id,
                                   'completedAt', NEW.occurred_at, 'endDate', (c.schedule_end_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date);
    ELSE
      RETURN NEW;
    END IF;
    v_subject := 'campaign:' || NEW.campaign_id;
  ELSIF NEW.event_type = 'account.status_changed' AND NEW.account_id IS NOT NULL THEN
    IF NEW.payload ->> 'kind' = 'login' AND NEW.payload ->> 'event' IN ('logout', 'checkpoint') THEN
      -- Tài khoản không giữ chiến dịch nào: không phải việc kẹt, thông báo cũ đi như trước.
      IF private.aka_agent_proactive_account_held(NEW.staff_id, NEW.account_id) = 0 THEN RETURN NEW; END IF;
      v_code := 'A2';
      v_subject := 'account:' || NEW.account_id;
      v_data := jsonb_build_object('accountName', NEW.payload ->> 'accountName', 'platform', NEW.payload ->> 'platform',
                                   'event', NEW.payload ->> 'event', 'changedAt', NEW.occurred_at);
    ELSIF NEW.payload ->> 'kind' = 'login' AND NEW.payload ->> 'event' = 'login' THEN
      -- Đăng nhập lại: tín hiệu A2 chưa gửi thì bỏ, đã gửi thì đánh "đã tự hết" (dải việc cần làm tự bỏ mục này).
      SELECT bool_or(s.status = 'pending') INTO v_pending FROM private.auto_assistant_signals s
       WHERE s.staff_id = NEW.staff_id AND s.code = 'A2' AND s.subject_key = 'account:' || NEW.account_id
         AND s.status IN ('pending', 'shadow', 'sent');
      UPDATE private.auto_assistant_signals s
         SET status = CASE WHEN s.status = 'sent' THEN 'resolved' ELSE 'dropped' END, reason = 'logged_in',
             resolved_at = v_now, updated_at = v_now
       WHERE s.staff_id = NEW.staff_id AND s.code = 'A2' AND s.subject_key = 'account:' || NEW.account_id
         AND s.status IN ('pending', 'shadow', 'sent');
      -- Lần mất đăng nhập đã bị thay bằng tin chủ động mà tin chưa kịp gửi (đang chờ gom / giờ yên lặng): khách chưa biết tài
      -- khoản từng mất đăng nhập, nên thông báo "đã đăng nhập lại" một mình cũng bỏ.
      IF coalesce(v_pending, false) THEN RETURN NULL; END IF;
      RETURN NEW;
    ELSE
      RETURN NEW;
    END IF;
  ELSE
    RETURN NEW;
  END IF;
  v_route := private.aka_agent_proactive_route(NEW.staff_id, NEW.organization_id, v_code);
  IF v_route = 'off' THEN RETURN NEW; END IF;
  PERFORM private.aka_agent_proactive_record(NEW.staff_id, NEW.organization_id, v_code, v_subject, NEW.campaign_id,
      coalesce(NEW.account_id, (v_data ->> 'accountId')::bigint), v_data, v_route, NULL);
  IF v_route = 'send' THEN RETURN NULL; END IF;   -- thay thông báo cũ bằng tin chủ động
  RETURN NEW;
EXCEPTION WHEN others THEN
  -- Không bao giờ làm hỏng thông báo cũ.
  RAISE WARNING 'aka_agent_proactive_divert (%): % %', NEW.event_type, SQLSTATE, SQLERRM;
  RETURN NEW;
END
$fn$;

CREATE TRIGGER trg_aka_agent_proactive_divert
  BEFORE INSERT ON public.auto_notifications
  FOR EACH ROW WHEN (NEW.event_type IN ('campaign.status_changed', 'account.status_changed'))
  EXECUTE FUNCTION private.aka_agent_proactive_divert();

-- 5b. Trigger trên chiến dịch / tài khoản: ghi tín hiệu cho mọi người, kể cả người chưa bật thông báo cũ. Chạy sau trigger capture
-- (tên xếp sau "trg_aka_agent_notify_*"), nên với người có thông báo cũ thì tín hiệu đã có và lần ghi này chỉ gộp.
CREATE FUNCTION private.aka_agent_proactive_campaign_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_now timestamptz := clock_timestamp(); v_org bigint; v_code text; v_route text; v_data jsonb;
BEGIN
  IF NEW.status = 'tạm dừng' THEN
    -- Khách tự bấm Tạm dừng (ghi chú trống / câu chờ): không phải việc kẹt (cùng luật với thông báo "tạm dừng", V680).
    IF private.aka_agent_notification_user_pause_note(NEW.note) THEN RETURN NULL; END IF;
    v_code := 'A1';
    v_data := jsonb_build_object('campaignName', NEW.name, 'actionId', NEW.action_id, 'accountId', NEW.account_id,
                                 'note', NEW.note, 'pausedAt', v_now);
  ELSIF NEW.status = 'hoàn thành' THEN
    IF NOT private.aka_agent_proactive_a3_campaign(NEW, v_now) THEN RETURN NULL; END IF;
    v_code := 'A3';
    v_data := jsonb_build_object('campaignName', NEW.name, 'actionId', NEW.action_id, 'accountId', NEW.account_id,
                                 'completedAt', v_now, 'endDate', (NEW.schedule_end_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date);
  ELSE
    RETURN NULL;
  END IF;
  v_org := private.aka_agent_notification_staff_org(NEW.staff_id, NEW.organization_id);
  v_route := private.aka_agent_proactive_route(NEW.staff_id, v_org, v_code);
  IF v_route = 'off' THEN RETURN NULL; END IF;
  -- Đã có tín hiệu mở (trigger thông báo cũ vừa ghi): giữ mốc của nó, không ghi đè.
  PERFORM private.aka_agent_proactive_record(NEW.staff_id, v_org, v_code, 'campaign:' || NEW.id, NEW.id, NEW.account_id,
      CASE WHEN EXISTS (SELECT 1 FROM private.auto_assistant_signals s WHERE s.staff_id = NEW.staff_id AND s.code = v_code
                          AND s.subject_key = 'campaign:' || NEW.id AND s.status IN ('pending', 'shadow', 'sent'))
           THEN '{}'::jsonb ELSE v_data END, v_route, NULL);
  RETURN NULL;
EXCEPTION WHEN others THEN
  -- Không bao giờ làm hỏng lệnh đổi trạng thái chiến dịch.
  RAISE WARNING 'aka_agent_proactive_campaign_changed (%): % %', NEW.id, SQLSTATE, SQLERRM;
  RETURN NULL;
END
$fn$;

CREATE TRIGGER trg_aka_agent_proactive_campaign
  AFTER UPDATE OF status ON public.auto_campaigns
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('tạm dừng', 'hoàn thành')
                     AND NEW.is_delete IS NOT TRUE AND NEW.staff_id IS NOT NULL)
  EXECUTE FUNCTION private.aka_agent_proactive_campaign_changed();

CREATE FUNCTION private.aka_agent_proactive_account_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_now timestamptz := clock_timestamp(); v_org bigint; v_route text; v_event text;
BEGIN
  IF NEW.login_status = 'đã đăng nhập' THEN
    -- Đăng nhập lại: việc chưa gửi thì bỏ, đã gửi thì "đã tự hết".
    UPDATE private.auto_assistant_signals s
       SET status = CASE WHEN s.status = 'sent' THEN 'resolved' ELSE 'dropped' END, reason = 'logged_in', resolved_at = v_now, updated_at = v_now
     WHERE s.staff_id = NEW.staff_id AND s.code = 'A2' AND s.subject_key = 'account:' || NEW.id AND s.status IN ('pending', 'shadow', 'sent');
    RETURN NULL;
  END IF;
  IF NEW.is_delete IS TRUE OR NEW.login_status NOT IN ('chưa đăng nhập', 'checkpoint') THEN RETURN NULL; END IF;
  v_org := private.aka_agent_notification_staff_org(NEW.staff_id, NEW.organization_id);
  v_route := private.aka_agent_proactive_route(NEW.staff_id, v_org, 'A2');
  IF v_route = 'off' THEN RETURN NULL; END IF;
  IF private.aka_agent_proactive_account_held(NEW.staff_id, NEW.id) = 0 THEN RETURN NULL; END IF;
  v_event := CASE WHEN NEW.login_status = 'checkpoint' THEN 'checkpoint' ELSE 'logout' END;
  PERFORM private.aka_agent_proactive_record(NEW.staff_id, v_org, 'A2', 'account:' || NEW.id, NULL, NEW.id,
      jsonb_build_object('accountName', NEW.name, 'platform', NEW.flatform_type, 'event', v_event, 'changedAt', v_now), v_route, NULL);
  RETURN NULL;
EXCEPTION WHEN others THEN
  RAISE WARNING 'aka_agent_proactive_account_changed (%): % %', NEW.id, SQLSTATE, SQLERRM;
  RETURN NULL;
END
$fn$;

CREATE TRIGGER trg_aka_agent_proactive_account
  AFTER UPDATE OF login_status ON public.auto_accounts
  FOR EACH ROW WHEN (OLD.login_status IS DISTINCT FROM NEW.login_status AND NEW.staff_id IS NOT NULL)
  EXECUTE FUNCTION private.aka_agent_proactive_account_changed();

-- 6. A4: chiến dịch chạy trên máy tính tới giờ mà app chưa mở -----------------------------------------------------------------
CREATE FUNCTION private.aka_agent_proactive_detect_desktop(p_now timestamptz, p_budget_ms integer DEFAULT 4000)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  r record; v_start timestamptz := clock_timestamp(); v_n integer := 0; v_route text; v_day date := (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_count integer; v_first timestamptz; v_names jsonb; v_ids jsonb;
BEGIN
  FOR r IN
    SELECT p.staff_id, max(p.organization_id) AS organization_id
      FROM public.auto_staff_device_presence p
     WHERE p.last_seen_at > p_now - interval '7 days'
     GROUP BY p.staff_id
    HAVING NOT bool_or(p.ended_at IS NULL AND p.last_seen_at > p_now - interval '5 minutes')
  LOOP
    EXIT WHEN clock_timestamp() - v_start > make_interval(secs => p_budget_ms / 1000.0);
    v_route := private.aka_agent_proactive_route(r.staff_id, r.organization_id, 'A4');
    CONTINUE WHEN v_route = 'off';
    CONTINUE WHEN EXISTS (SELECT 1 FROM private.auto_assistant_signals s
                           WHERE s.staff_id = r.staff_id AND s.code = 'A4' AND s.subject_key = 'staff:' || v_day);
    SELECT count(*), min(c.schedule),
           jsonb_agg(c.name ORDER BY c.schedule) FILTER (WHERE c.name IS NOT NULL),
           jsonb_agg(c.id ORDER BY c.schedule)
      INTO v_count, v_first, v_names, v_ids
      FROM public.auto_campaigns c
      JOIN public.auto_accounts a ON a.id = c.account_id
     WHERE c.staff_id = r.staff_id AND c.is_delete IS NOT TRUE AND c.status = 'chờ xử lý'
       AND c.schedule BETWEEN p_now - interval '6 hours' AND p_now - interval '30 minutes'
       AND a.is_delete IS NOT TRUE AND a.is_active IS NOT FALSE AND a.login_status = 'đã đăng nhập'
       AND (a.flatform_type IN ('facebook', 'email') OR (a.flatform_type = 'zalo' AND coalesce(a.is_zalo_server, false) = false));
    CONTINUE WHEN coalesce(v_count, 0) = 0;
    PERFORM private.aka_agent_proactive_record(r.staff_id, r.organization_id, 'A4', 'staff:' || v_day, NULL, NULL,
        jsonb_build_object('count', v_count, 'firstDueAt', v_first, 'firstCampaignName', coalesce(v_names, '[]'::jsonb) ->> 0,
                           'campaignIds', v_ids, 'day', v_day), v_route, NULL);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END
$fn$;

-- 7. Câu chữ và nút ----------------------------------------------------------------------------------------------------------
CREATE FUNCTION private.aka_agent_proactive_mask(p text, p_max integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  -- Tin hiện trên màn hình khoá: che dãy từ 9 chữ số (SĐT, UID), gom khoảng trắng, cắt độ dài.
  SELECT left(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[0-9]{9,}', '•••', 'g'), '\s+', ' ', 'g')), p_max)
$fn$;

CREATE FUNCTION private.aka_agent_proactive_clock(p timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
  SELECT to_char(p AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI')
$fn$;

-- Một mục của tin: tiêu đề ngắn, một dòng, các nút (tối đa 2). Dùng cho dựng tin và cho dải "Cần bạn xử lý".
CREATE FUNCTION private.aka_agent_proactive_item(s private.auto_assistant_signals)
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

-- 8. Dựng và gửi một tin chủ động cho một người ------------------------------------------------------------------------------
CREATE FUNCTION private.aka_agent_proactive_emit(p_staff_id bigint, p_organization_id bigint, p_signal_ids bigint[], p_kind text,
  p_push boolean, p_email boolean, p_now timestamptz DEFAULT clock_timestamp())
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  v_now timestamptz := coalesce(p_now, clock_timestamp()); v_items jsonb := '[]'::jsonb; s private.auto_assistant_signals%ROWTYPE; v_item jsonb;
  v_title text; v_body text; v_headline text; v_level text := 'active'; v_actions jsonb; v_codes text[] := '{}'; v_id bigint;
  v_rows jsonb := '[]'::jsonb; v_count integer; v_live boolean; v_allowed boolean; es public.auto_email_notification_settings%ROWTYPE;
  v_cap integer; v_recent integer; v_emails text[]; v_campaign_ids jsonb; v_severity text := 'warning';
BEGIN
  FOR s IN SELECT * FROM private.auto_assistant_signals WHERE id = ANY (p_signal_ids)
            ORDER BY array_position(ARRAY['A2', 'A1', 'A4', 'A3'], code), detected_at
  LOOP
    v_item := private.aka_agent_proactive_item(s);
    v_items := v_items || jsonb_build_array(v_item);
    v_codes := array_append(v_codes, s.code);
    IF v_item ->> 'level' = 'time-sensitive' THEN v_level := 'time-sensitive'; END IF;
  END LOOP;
  v_count := jsonb_array_length(v_items);
  IF v_count = 0 THEN RETURN NULL; END IF;
  SELECT array_agg(DISTINCT c) INTO v_codes FROM unnest(v_codes) c;

  IF v_count = 1 THEN
    v_title := v_items -> 0 ->> 'title';
    v_body := v_items -> 0 ->> 'line';
    v_actions := v_items -> 0 -> 'actions';
  ELSIF v_codes = ARRAY['A1'] THEN
    v_title := v_count || ' chiến dịch đã tạm dừng';
    v_body := (SELECT string_agg(x ->> 'line', chr(10)) FROM (SELECT x FROM jsonb_array_elements(v_items) x LIMIT 3) t)
              || CASE WHEN v_count > 3 THEN format(chr(10) || 'Và %s chiến dịch khác.', v_count - 3) ELSE '' END;
    SELECT jsonb_agg(x -> 'campaignId') INTO v_campaign_ids FROM jsonb_array_elements(v_items) x;
    v_actions := jsonb_build_array(jsonb_build_object('kind', 'open_campaigns', 'label', format('Xem %s chiến dịch', v_count),
                                                      'campaignIds', v_campaign_ids));
  ELSE
    v_title := v_count || ' việc cần bạn xử lý';
    v_body := (SELECT string_agg('• ' || (x ->> 'title') || ': ' || (x ->> 'line'), chr(10))
                 FROM (SELECT x FROM jsonb_array_elements(v_items) x LIMIT 4) t)
              || CASE WHEN v_count > 4 THEN format(chr(10) || 'Và %s việc khác.', v_count - 4) ELSE '' END;
    v_actions := v_items -> 0 -> 'actions';
  END IF;
  IF p_kind = 'remind' THEN v_title := 'Vẫn chưa xử lý: ' || lower(left(v_title, 1)) || substr(v_title, 2); END IF;
  v_title := left(v_title, 60);
  v_body := left(v_body, 900);
  v_headline := v_title;
  IF 'A2' = ANY (v_codes) OR 'A1' = ANY (v_codes) THEN v_severity := 'critical'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('label', x ->> 'title', 'value', x ->> 'line',
           'tone', CASE WHEN x ->> 'level' = 'time-sensitive' THEN 'bad' ELSE 'warn' END)), '[]'::jsonb)
    INTO v_rows FROM jsonb_array_elements(v_items) x;

  INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, severity, campaign_id, account_id, entity_key,
      occurred_at, deliver_after, dedupe_key, payload, content_status, app_title, app_body, email_subject, content_snapshot, template_version)
  VALUES (p_organization_id, p_staff_id, 'assistant.proactive', v_severity,
      CASE WHEN v_count = 1 THEN (v_items -> 0 ->> 'campaignId')::bigint END,
      CASE WHEN v_count = 1 THEN (v_items -> 0 ->> 'accountId')::bigint END,
      'proactive:' || p_signal_ids[1], v_now, v_now,
      format('proactive:%s:%s', p_kind, array_to_string(p_signal_ids, ',')),
      jsonb_build_object('proactive', true, 'kind', p_kind, 'signalIds', to_jsonb(p_signal_ids), 'codes', to_jsonb(v_codes),
                         'level', v_level, 'group', 'todo', 'category', 'aka.proactive.' || coalesce(v_actions -> 0 ->> 'kind', 'none'),
                         'actions', v_actions),
      'ready', v_title, v_body, left('[akaBiz] ' || v_title, 300),
      jsonb_build_object('kind', 'assistant', 'headline', v_headline, 'proactive', true, 'level', v_level, 'actions', v_actions,
        'items', v_items,
        'sections', jsonb_build_array(jsonb_build_object('title', CASE WHEN v_count = 1 THEN 'Việc cần làm' ELSE 'Các việc cần làm' END,
          'tone', 'issue', 'rows', v_rows))), 1)
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN NULL; END IF;

  IF p_kind = 'remind' THEN
    UPDATE private.auto_assistant_signals SET reminded_at = v_now, remind_notification_id = v_id, updated_at = v_now WHERE id = ANY (p_signal_ids);
  ELSE
    UPDATE private.auto_assistant_signals SET status = 'sent', sent_at = v_now, notification_id = v_id, updated_at = v_now
     WHERE id = ANY (p_signal_ids);
    INSERT INTO private.auto_assistant_signal_prefs (staff_id, code, sent_count, updated_at)
    SELECT p_staff_id, c, 1, v_now FROM unnest(v_codes) c
    ON CONFLICT (staff_id, code) DO UPDATE SET sent_count = private.auto_assistant_signal_prefs.sent_count + 1, updated_at = v_now;
  END IF;

  -- Kênh: đẩy tới iPhone (theo thiết bị đã bật, trần mỗi giờ như mọi thông báo) và email (chỉ lượt nhắc lại).
  SELECT st.is_active IS TRUE AND st.deleted_at IS NULL AND public.aka_agent_app_access_staff_allowed(st.id, 'akaAgent')
    INTO v_allowed FROM public.org_staff st WHERE st.id = p_staff_id;
  SELECT * INTO es FROM public.auto_email_notification_settings WHERE staff_id = p_staff_id AND is_delete IS NOT TRUE;
  IF NOT FOUND OR NOT coalesce(v_allowed, false) THEN RETURN v_id; END IF;
  v_live := private.aka_agent_notification_setting('notifications.delivery_mode', 'dry_run') = 'live';
  IF p_push AND es.push_enabled THEN
    v_cap := coalesce(es.hourly_push_cap, private.aka_agent_notification_int_setting('notifications.push.hourly_cap', 60));
    SELECT count(*) INTO v_recent FROM public.auto_notification_deliveries d
     WHERE d.staff_id = p_staff_id AND d.channel = 'push' AND d.created_at > v_now - interval '1 hour'
       AND d.status IN ('pending', 'sending', 'retrying', 'sent');
    INSERT INTO public.auto_notification_deliveries (notification_id, staff_id, channel, provider, destination, device_id, status, last_error_code)
    SELECT v_id, p_staff_id, 'push', 'apns', 'device:' || dv.id, dv.id,
           CASE WHEN NOT v_live OR v_recent >= v_cap THEN 'skipped' ELSE 'pending' END,
           CASE WHEN NOT v_live THEN 'dry_run' WHEN v_recent >= v_cap THEN 'hourly_cap' END
      FROM public.auto_notification_devices dv
      JOIN public.auto_control_sessions cs ON cs.id = dv.control_session_id
     WHERE dv.staff_id = p_staff_id AND dv.is_active AND dv.is_enabled AND dv.push_token IS NOT NULL
       AND cs.staff_id = p_staff_id AND cs.revoked_at IS NULL AND cs.expires_at > v_now
     ORDER BY dv.id LIMIT 10
    ON CONFLICT (notification_id, channel, destination) DO NOTHING;
  END IF;
  IF p_email AND es.is_enabled THEN
    v_emails := ARRAY(SELECT r.e FROM unnest(coalesce(es.recipient_emails, '{}'::text[])) WITH ORDINALITY AS r(e, o)
                       WHERE r.e = ANY (coalesce(es.verified_emails, '{}'::text[])) ORDER BY r.o LIMIT 5);
    IF cardinality(v_emails) > 0 THEN
      v_cap := private.aka_agent_notification_int_setting('notifications.email.hourly_cap', 20);
      SELECT count(DISTINCT d.notification_id) INTO v_recent FROM public.auto_notification_deliveries d
       WHERE d.staff_id = p_staff_id AND d.channel = 'email' AND d.created_at > v_now - interval '1 hour'
         AND d.status IN ('pending', 'sending', 'retrying', 'sent') AND d.notification_id <> v_id;
      INSERT INTO public.auto_notification_deliveries (notification_id, staff_id, channel, provider, destination, status, last_error_code)
      SELECT v_id, p_staff_id, 'email', 'smtp', e,
             CASE WHEN v_live AND v_recent < v_cap THEN 'pending' ELSE 'skipped' END,
             CASE WHEN NOT v_live THEN 'dry_run' WHEN v_recent >= v_cap THEN 'hourly_cap' END
        FROM unnest(v_emails) AS e
      ON CONFLICT (notification_id, channel, destination) DO NOTHING;
    END IF;
  END IF;
  PERFORM private.aka_agent_notification_refresh_channel_state(v_id, 'email');
  PERFORM private.aka_agent_notification_refresh_channel_state(v_id, 'push');
  RETURN v_id;
END
$fn$;

-- Giờ yên lặng theo giờ Việt Nam (khoảng có thể vắt qua nửa đêm).
CREATE FUNCTION private.aka_agent_proactive_quiet(p_now timestamptz, p_cfg jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $fn$
DECLARE v_t time := (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::time; v_s time; v_e time;
BEGIN
  BEGIN
    v_s := (p_cfg ->> 'quietStart')::time; v_e := (p_cfg ->> 'quietEnd')::time;
  EXCEPTION WHEN others THEN v_s := '21:00'; v_e := '07:00';
  END;
  IF v_s IS NULL OR v_e IS NULL OR v_s = v_e THEN RETURN false; END IF;
  IF v_s < v_e THEN RETURN v_t >= v_s AND v_t < v_e; END IF;
  RETURN v_t >= v_s OR v_t < v_e;
END
$fn$;

-- 9. Bộ chọn (job mỗi phút) --------------------------------------------------------------------------------------------------
CREATE FUNCTION private.aka_agent_proactive_tick(p_now timestamptz DEFAULT clock_timestamp())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '50s' AS $fn$
DECLARE
  c jsonb := private.aka_agent_proactive_config(); v_start timestamptz := clock_timestamp(); v_vn timestamp := p_now AT TIME ZONE 'Asia/Ho_Chi_Minh';
  v_day_start timestamptz := (date_trunc('day', p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')) AT TIME ZONE 'Asia/Ho_Chi_Minh';
  v_resolved integer := 0; v_dropped integer := 0; v_sent integer := 0; v_reminded integer := 0; v_detected integer := 0;
  r record; v_today integer; v_cap integer; v_push boolean; v_quiet boolean; v_ids bigint[]; v_unread integer; v_last5 integer; v_repeat boolean;
BEGIN
  IF coalesce(c ->> 'mode', 'off') = 'off' THEN RETURN jsonb_build_object('mode', 'off'); END IF;
  IF NOT pg_try_advisory_xact_lock(hashtext('aka_agent_proactive_tick')) THEN RETURN jsonb_build_object('skipped', 'locked'); END IF;
  v_quiet := private.aka_agent_proactive_quiet(p_now, c);

  -- a. Dò A4 (5 phút một lần, 07:00–20:30).
  IF extract(minute FROM v_vn)::integer % 5 = 0 AND v_vn::time BETWEEN '07:00' AND '20:30' THEN
    v_detected := private.aka_agent_proactive_detect_desktop(p_now, 4000);
  END IF;

  -- b. Kiểm lại: việc đã tự hết thì không gửi / bỏ khỏi dải việc cần làm.
  WITH cand AS (
    SELECT s.id, s.status,
           CASE
             WHEN s.code IN ('A1', 'A3') THEN NOT EXISTS (
               SELECT 1 FROM public.auto_campaigns cp WHERE cp.id = s.campaign_id AND cp.is_delete IS NOT TRUE
                  AND cp.status = CASE WHEN s.code = 'A1' THEN 'tạm dừng' ELSE 'hoàn thành' END)
             WHEN s.code = 'A2' THEN NOT EXISTS (
               SELECT 1 FROM public.auto_accounts a WHERE a.id = s.account_id AND a.is_delete IS NOT TRUE
                  AND a.login_status IN ('chưa đăng nhập', 'checkpoint'))
             WHEN s.code = 'A4' THEN s.subject_key <> 'staff:' || (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
               OR EXISTS (SELECT 1 FROM public.auto_staff_device_presence p
                           WHERE p.staff_id = s.staff_id AND p.ended_at IS NULL AND p.last_seen_at > p_now - interval '5 minutes')
               OR NOT EXISTS (SELECT 1 FROM public.auto_campaigns cp
                               WHERE cp.id IN (SELECT (x #>> '{}')::bigint FROM jsonb_array_elements(coalesce(s.data -> 'campaignIds', '[]'::jsonb)) x)
                                 AND cp.is_delete IS NOT TRUE AND cp.status = 'chờ xử lý')
           END AS gone
      FROM private.auto_assistant_signals s
     WHERE s.status IN ('pending', 'shadow', 'sent')
  )
  UPDATE private.auto_assistant_signals s
     SET status = CASE WHEN cand.status = 'pending' THEN 'dropped' ELSE 'resolved' END,
         reason = coalesce(s.reason, 'condition_cleared'), resolved_at = p_now, updated_at = p_now
    FROM cand WHERE cand.id = s.id AND cand.gone;
  GET DIAGNOSTICS v_resolved = ROW_COUNT;

  -- Hết hạn: chưa gửi sau 24 giờ (giờ yên lặng kéo dài, trần), ghi bóng sau 3 ngày, đã gửi sau 7 ngày.
  UPDATE private.auto_assistant_signals
     SET status = CASE WHEN status = 'sent' THEN 'resolved' ELSE 'dropped' END, reason = coalesce(reason, 'expired'),
         resolved_at = p_now, updated_at = p_now
   WHERE (status = 'pending' AND detected_at < p_now - interval '24 hours')
      OR (status = 'shadow' AND detected_at < p_now - interval '3 days')
      OR (status = 'sent' AND sent_at < p_now - interval '7 days');
  GET DIAGNOSTICS v_dropped = ROW_COUNT;

  IF NOT v_quiet THEN
    -- c. Gửi: gom mọi tín hiệu đang chờ của một người đã qua thời gian chờ gom (holdSeconds) thành một tin.
    FOR r IN
      SELECT s.staff_id, max(s.organization_id) AS organization_id, array_agg(s.id ORDER BY s.detected_at) AS ids
        FROM private.auto_assistant_signals s
       WHERE s.status = 'pending'
       GROUP BY s.staff_id
      HAVING min(s.detected_at) <= p_now - make_interval(secs => coalesce((c ->> 'holdSeconds')::integer, 60))
       ORDER BY min(s.detected_at)
       LIMIT 200
    LOOP
      EXIT WHEN clock_timestamp() - v_start > interval '30 seconds';
      -- Người vừa bị tắt khỏi nhóm gửi (đổi chế độ, tắt hộp Trợ lý aka, bấm "Đừng báo"): chuyển về ghi bóng.
      UPDATE private.auto_assistant_signals s SET status = 'shadow', updated_at = p_now
       WHERE s.id = ANY (r.ids) AND private.aka_agent_proactive_route(s.staff_id, s.organization_id, s.code) <> 'send';
      SELECT array_agg(s.id ORDER BY s.detected_at) INTO v_ids FROM private.auto_assistant_signals s
       WHERE s.id = ANY (r.ids) AND s.status = 'pending';
      CONTINUE WHEN v_ids IS NULL;
      -- Trần mỗi ngày (việc kẹt được thêm stuckExtra). Hết trần vẫn vào hộp, chỉ không đẩy.
      SELECT count(*) INTO v_today FROM public.auto_notifications n
       WHERE n.staff_id = r.staff_id AND n.event_type = 'assistant.proactive' AND n.deliver_after >= v_day_start;
      v_cap := coalesce((c ->> 'dailyCap')::integer, 3) + coalesce((c ->> 'stuckExtra')::integer, 2);
      v_push := coalesce((c ->> 'push')::boolean, true) AND v_today < v_cap;
      -- Năm tin chủ động gần nhất đều chưa đọc: thôi đẩy, chỉ vào hộp.
      SELECT count(*) FILTER (WHERE n.read_at IS NULL), count(*) INTO v_unread, v_last5 FROM (
        SELECT n.read_at FROM public.auto_notifications n
         WHERE n.staff_id = r.staff_id AND n.event_type = 'assistant.proactive'
         ORDER BY n.deliver_after DESC LIMIT 5) n;
      IF v_last5 = 5 AND v_unread = 5 THEN v_push := false; END IF;
      -- Cùng đối tượng đã được báo trong 24 giờ: vẫn vào hộp, không đẩy lại.
      SELECT bool_and(EXISTS (SELECT 1 FROM private.auto_assistant_signals o
                                WHERE o.staff_id = s.staff_id AND o.code = s.code AND o.subject_key = s.subject_key
                                  AND o.id <> s.id AND o.sent_at > p_now - interval '24 hours'))
        INTO v_repeat FROM private.auto_assistant_signals s WHERE s.id = ANY (v_ids);
      IF v_repeat THEN v_push := false; END IF;
      PERFORM private.aka_agent_proactive_emit(r.staff_id, r.organization_id, v_ids, 'new', v_push, false, p_now);
      v_sent := v_sent + 1;
    END LOOP;

    -- d. Nhắc lại đúng một lần: việc kẹt (A1, A2) còn mở sau remindHours mà tin chưa đọc, chưa bấm nút. Các việc cùng một tin gốc
    -- nhắc chung một tin. Kèm email; đẩy theo trần mỗi ngày như tin mới.
    FOR r IN
      SELECT s.staff_id, max(s.organization_id) AS organization_id, s.notification_id, array_agg(s.id ORDER BY s.detected_at) AS ids
        FROM private.auto_assistant_signals s
        JOIN public.auto_notifications n ON n.id = s.notification_id
       WHERE s.status = 'sent' AND s.code IN ('A1', 'A2') AND s.reminded_at IS NULL
         AND s.sent_at <= p_now - make_interval(hours => coalesce((c ->> 'remindHours')::integer, 24))
         AND n.read_at IS NULL AND s.acted_at IS NULL
       GROUP BY s.staff_id, s.notification_id
       ORDER BY min(s.sent_at) LIMIT 100
    LOOP
      EXIT WHEN clock_timestamp() - v_start > interval '40 seconds';
      SELECT array_agg(s.id ORDER BY s.detected_at) INTO v_ids FROM private.auto_assistant_signals s
       WHERE s.id = ANY (r.ids) AND private.aka_agent_proactive_route(s.staff_id, s.organization_id, s.code) = 'send';
      CONTINUE WHEN v_ids IS NULL;
      SELECT count(*) INTO v_today FROM public.auto_notifications n
       WHERE n.staff_id = r.staff_id AND n.event_type = 'assistant.proactive' AND n.deliver_after >= v_day_start;
      v_cap := coalesce((c ->> 'dailyCap')::integer, 3) + coalesce((c ->> 'stuckExtra')::integer, 2);
      PERFORM private.aka_agent_proactive_emit(r.staff_id, r.organization_id, v_ids, 'remind',
              coalesce((c ->> 'push')::boolean, true) AND v_today < v_cap, coalesce((c ->> 'email')::boolean, true), p_now);
      v_reminded := v_reminded + 1;
    END LOOP;
  END IF;

  -- e. Dọn tín hiệu đã đóng quá 30 ngày (mỗi lượt tối đa 2.000 dòng).
  DELETE FROM private.auto_assistant_signals WHERE id IN (
    SELECT id FROM private.auto_assistant_signals WHERE created_at < p_now - interval '30 days' AND status IN ('resolved', 'dropped') LIMIT 2000);

  RETURN jsonb_build_object('mode', c ->> 'mode', 'quiet', v_quiet, 'detected', v_detected, 'resolved', v_resolved, 'dropped', v_dropped,
                            'sent', v_sent, 'reminded', v_reminded, 'ms', round(extract(epoch FROM clock_timestamp() - v_start) * 1000));
END
$fn$;

-- 10. RPC cho API Web / iOS ----------------------------------------------------------------------------------------------------
CREATE FUNCTION public.aka_agent_control_assistant_proactive(p_staff_id bigint, p_organization_id bigint, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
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

REVOKE ALL ON FUNCTION private.aka_agent_proactive_config(), private.aka_agent_proactive_route(bigint, bigint, text),
  private.aka_agent_proactive_record(bigint, bigint, text, text, bigint, bigint, jsonb, text, bigint),
  private.aka_agent_proactive_a3_campaign(public.auto_campaigns, timestamptz), private.aka_agent_proactive_divert(),
  private.aka_agent_proactive_account_held(bigint, bigint), private.aka_agent_proactive_campaign_changed(),
  private.aka_agent_proactive_account_changed(),
  private.aka_agent_proactive_detect_desktop(timestamptz, integer), private.aka_agent_proactive_mask(text, integer),
  private.aka_agent_proactive_clock(timestamptz), private.aka_agent_proactive_item(private.auto_assistant_signals),
  private.aka_agent_proactive_emit(bigint, bigint, bigint[], text, boolean, boolean, timestamptz),
  private.aka_agent_proactive_quiet(timestamptz, jsonb), private.aka_agent_proactive_tick(timestamptz)
  FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_control_assistant_proactive(bigint, bigint, text, jsonb) FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_control_assistant_proactive(bigint, bigint, text, jsonb) TO service_role;

-- 11. Job mỗi phút (pg_cron có trên production; DB thử không có thì bỏ qua) ---------------------------------------------------
DO $cron$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    IF to_regclass('cron.job') IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-assistant-proactive') THEN
        PERFORM cron.schedule('aka-agent-assistant-proactive', '* * * * *', 'select private.aka_agent_proactive_tick(clock_timestamp())');
      END IF;
    END IF;
  END IF;
END
$cron$;

DO $post$
BEGIN
  IF (SELECT value FROM public.auto_system_settings WHERE key = 'ai_assistant.proactive') IS NULL THEN
    RAISE EXCEPTION 'V697: thiếu thiết lập ai_assistant.proactive';
  END IF;
  IF has_function_privilege('anon', 'public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V697: RPC lộ quyền';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_aka_agent_proactive_divert', 'trg_aka_agent_proactive_campaign',
        'trg_aka_agent_proactive_account')) <> 3 THEN
    RAISE EXCEPTION 'V697: thiếu trigger';
  END IF;
END
$post$;

COMMIT;
