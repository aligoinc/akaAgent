-- migration_v728_notification_events: ghi tương tác của khách với thông báo (xem / bấm / mở từ thông báo đẩy / bấm link email).
--
-- Vì sao: trang nội bộ "aka noti app" (SqlServerDashboard, /aka-noti-app, phương án docs/aka-noti-app-phuong-an-2026-12-06.md
-- của repo đó) đo phễu Tạo → Gửi → Nhận → Xem → Bấm cho thông báo của app. Đo 06/12/2026: chưa nơi nào ghi lượt mở email, bấm
-- link email, bấm thông báo đẩy, bấm nút trên Desktop, xem ở máy nào; read_at gồm cả "đánh dấu đã đọc tất cả" và mở hộp Trợ lý
-- aka. Bảng này ghi đúng các tương tác đó, mỗi (thông báo, sự kiện, nơi, chi tiết, nghi máy quét) một dòng, lần sau chỉ tăng hits.
--
-- Không đọc / ghi gì của luồng gửi thông báo: không đổi bảng / hàm / trigger nào đang có; bảng mới chỉ có khoá ngoại tới
-- auto_notifications (ON DELETE CASCADE, nên dọn thông báo cũ 90 ngày tự dọn luôn tương tác). Ghi chỉ qua hai hàm:
--   public.aka_agent_notification_event(staff, org, surface, payload)                   service_role (API Web: web / ios / email)
--   public.aka_agent_notification_event_desktop(staff, org, username, password, payload) aka_agent_desktop (app máy tính)
-- payload: {"event": "open"|"push_open"|"email_click"|"read_all"|"toast_click"|"action_click", "ids": [id…] (≤ 200),
--           "detail": "<mã nút / link, ≤ 60 ký tự>", "suspect": bool (chỉ email_click), "clientVersion": "…",
--           "upToId": id, "eventType": "…" (chỉ read_all: các thông báo chưa đọc tới upToId, tối đa 2.000)}.
-- Chỉ ghi thông báo của đúng nhân viên + tổ chức; id lạ bị bỏ qua. Ghi tương tác là việc phụ: app / API gọi không chờ, lỗi thì bỏ.
-- Công tắc khẩn: auto_system_settings 'notifications.events_enabled' = 'false' thì hai hàm trả {"ok": true, "recorded": 0,
-- "disabled": true}, không ghi gì (có hiệu lực ngay, không DDL).
--
-- Đọc: hàm SECURITY DEFINER aka_noti_app_* của dashboard (tự nhận bảng bằng to_regclass). Không mở bảng cho role nào.
-- DDL tạo bảng có khoá ngoại tới auto_notifications (khoá SHARE ROW EXCLUSIVE ngắn trên bảng đó) và tạo hàm public mới
-- (PostgREST nạp lại schema): apply ngoài giờ cao điểm, phút lẻ. Kiểm: node scripts/notification-events/v728-smoke.cjs (PG cục bộ).
-- Gỡ: rollback_v728_notification_events.sql (xoá hai hàm public, hàm private, bảng, dòng công tắc).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $v728_pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v728_%') THEN
    RAISE EXCEPTION 'V728: sổ migration đã có migration_v728_%%, không chạy lại';
  END IF;
  IF to_regclass('public.auto_notification_events') IS NOT NULL THEN
    RAISE EXCEPTION 'V728: public.auto_notification_events đã có, không chạy lại';
  END IF;
  IF to_regclass('public.auto_notifications') IS NULL THEN
    RAISE EXCEPTION 'V728: thiếu public.auto_notifications (V457)';
  END IF;
  IF to_regprocedure('public.auto_assert_automation_identity(bigint,bigint,text,text)') IS NULL
     OR to_regprocedure('private.aka_agent_assert_request_ownership(bigint,bigint,bigint)') IS NULL THEN
    RAISE EXCEPTION 'V728: thiếu hàm xác thực Desktop (auto_assert_automation_identity / aka_agent_assert_request_ownership)';
  END IF;
  IF to_regprocedure('public.aka_agent_notification_event(bigint,bigint,text,jsonb)') IS NOT NULL
     OR to_regprocedure('public.aka_agent_notification_event_desktop(bigint,bigint,text,text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'V728: hàm aka_agent_notification_event* đã có, không chạy lại';
  END IF;
END
$v728_pre$;

-- 1. Bảng.
CREATE TABLE public.auto_notification_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  notification_id bigint NOT NULL REFERENCES public.auto_notifications(id) ON DELETE CASCADE,
  staff_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  event text NOT NULL CHECK (event IN ('email_click', 'push_open', 'open', 'read_all', 'toast_click', 'action_click')),
  surface text NOT NULL CHECK (surface IN ('email', 'ios', 'web', 'desktop')),
  detail text NOT NULL DEFAULT '' CHECK (char_length(detail) <= 60),
  suspect boolean NOT NULL DEFAULT false,
  hits integer NOT NULL DEFAULT 1 CHECK (hits >= 1),
  first_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz NOT NULL DEFAULT now(),
  client_version text CHECK (client_version IS NULL OR char_length(client_version) <= 40),
  CONSTRAINT auto_notification_events_unique UNIQUE (notification_id, event, surface, detail, suspect)
);
CREATE INDEX idx_auto_notification_events_first_at ON public.auto_notification_events (first_at);
CREATE INDEX idx_auto_notification_events_staff_first_at ON public.auto_notification_events (staff_id, first_at);
COMMENT ON TABLE public.auto_notification_events IS
  'V728: tương tác của khách với thông báo (xem / bấm / mở từ đẩy / bấm link email). Ghi qua aka_agent_notification_event*, đọc qua hàm aka_noti_app_* của dashboard.';

ALTER TABLE public.auto_notification_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auto_notification_events FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
DO $v728_seq$
DECLARE seq text := pg_get_serial_sequence('public.auto_notification_events', 'id');
BEGIN
  IF seq IS NOT NULL THEN
    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api', seq);
  END IF;
END
$v728_seq$;

-- 2. Công tắc khẩn (không bí mật).
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES ('notifications.events_enabled', 'true',
        'V728: ghi tương tác của khách với thông báo (auto_notification_events). false = không ghi, có hiệu lực ngay.', false, true)
ON CONFLICT (key) DO NOTHING;

-- 3. Hàm ghi dùng chung (private, chỉ owner gọi).
CREATE FUNCTION private.aka_agent_notification_event_record(p_staff_id bigint, p_organization_id bigint, p_surface text, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_p jsonb := coalesce(p_payload, '{}'::jsonb);
  v_event text := v_p ->> 'event';
  v_detail text := '';
  v_suspect boolean := false;
  v_version text := NULLIF(left(btrim(coalesce(v_p ->> 'clientVersion', '')), 40), '');
  v_ids bigint[];
  v_up_to bigint;
  v_type text := NULLIF(btrim(coalesce(v_p ->> 'eventType', '')), '');
  v_on text;
  v_count integer;
BEGIN
  IF p_staff_id IS NULL OR p_organization_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_identity_required';
  END IF;
  IF jsonb_typeof(v_p) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_invalid_payload';
  END IF;
  IF p_surface IS NULL OR p_surface NOT IN ('email', 'ios', 'web', 'desktop') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_invalid_surface';
  END IF;
  IF v_event IS NULL OR v_event NOT IN ('email_click', 'push_open', 'open', 'read_all', 'toast_click', 'action_click') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_invalid_event';
  END IF;
  -- Cặp sự kiện / nơi hợp lệ: bấm link email chỉ ở email; mở từ thông báo đẩy chỉ ở iPhone; email không có sự kiện khác.
  IF (v_event = 'email_click') <> (p_surface = 'email') OR (v_event = 'push_open' AND p_surface <> 'ios') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_surface_mismatch';
  END IF;

  SELECT s.value INTO v_on FROM public.auto_system_settings s WHERE s.key = 'notifications.events_enabled' AND s.is_active;
  IF lower(btrim(coalesce(v_on, 'true'))) IN ('false', 'off', '0') THEN
    RETURN jsonb_build_object('ok', true, 'recorded', 0, 'disabled', true);
  END IF;

  IF v_p ? 'detail' AND jsonb_typeof(v_p -> 'detail') = 'string' THEN
    -- Chỉ giữ mã ngắn (tên nút / loại link); không lưu link đầy đủ hay chữ khách gõ.
    v_detail := left(regexp_replace(lower(btrim(v_p ->> 'detail')), '[^a-z0-9_.:-]+', '_', 'g'), 60);
  END IF;
  IF v_event = 'email_click' AND jsonb_typeof(v_p -> 'suspect') = 'boolean' THEN
    v_suspect := (v_p ->> 'suspect')::boolean;
  END IF;

  IF v_event = 'read_all' AND v_p ? 'upToId' THEN
    IF jsonb_typeof(v_p -> 'upToId') <> 'number' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_invalid_up_to_id';
    END IF;
    v_up_to := (v_p ->> 'upToId')::numeric::bigint;
    -- Gọi TRƯỚC khi đánh dấu đã đọc: ghi các thông báo còn chưa đọc mà lần "đọc tất cả" này sẽ đánh dấu.
    SELECT coalesce(array_agg(x.id), '{}') INTO v_ids FROM (
      SELECT n.id FROM public.auto_notifications n
       WHERE n.staff_id = p_staff_id AND n.organization_id = p_organization_id AND n.id <= v_up_to
         AND n.read_at IS NULL AND n.content_status = 'ready' AND n.merged_into_id IS NULL
         AND (v_type IS NULL OR n.event_type = v_type)
       ORDER BY n.id DESC LIMIT 2000) x;
  ELSE
    IF jsonb_typeof(v_p -> 'ids') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_ids_required';
    END IF;
    IF jsonb_array_length(v_p -> 'ids') > 200 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_too_many_ids';
    END IF;
    SELECT coalesce(array_agg(DISTINCT (e #>> '{}')::numeric::bigint), '{}') INTO v_ids
      FROM jsonb_array_elements(v_p -> 'ids') e
     WHERE jsonb_typeof(e) = 'number' AND (e #>> '{}') ~ '^[0-9]{1,18}$';
  END IF;
  IF cardinality(v_ids) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'recorded', 0);
  END IF;

  INSERT INTO public.auto_notification_events AS ev (notification_id, staff_id, organization_id, event, surface, detail, suspect, client_version)
  SELECT n.id, n.staff_id, n.organization_id, v_event, p_surface, v_detail, v_suspect, v_version
    FROM public.auto_notifications n
   WHERE n.id = ANY (v_ids) AND n.staff_id = p_staff_id AND n.organization_id = p_organization_id
   ORDER BY n.id
  ON CONFLICT (notification_id, event, surface, detail, suspect) DO UPDATE
     SET hits = CASE WHEN ev.hits >= 1000000 THEN ev.hits ELSE ev.hits + 1 END,
         last_at = now(),
         client_version = coalesce(EXCLUDED.client_version, ev.client_version);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'recorded', v_count);
END
$$;

-- 4. Hàm cho API Web (service_role): nơi do API xác định (web / ios / email), nhân viên + tổ chức lấy từ phiên đã xác thực.
CREATE FUNCTION public.aka_agent_notification_event(p_staff_id bigint, p_organization_id bigint, p_surface text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_surface IS NULL OR p_surface NOT IN ('email', 'ios', 'web') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'notification_event_invalid_surface';
  END IF;
  RETURN private.aka_agent_notification_event_record(p_staff_id, p_organization_id, p_surface, p_payload);
END
$$;

-- 5. Hàm cho app máy tính: xác thực như public.aka_agent_notification_center (token phiên Desktop + tài khoản nhân viên).
CREATE FUNCTION public.aka_agent_notification_event_desktop(p_staff_id bigint, p_organization_id bigint, p_auth_username text,
  p_auth_password text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM private.aka_agent_assert_request_ownership(p_staff_id, NULL, NULL); -- Bind Desktop token before privileged work.
  PERFORM public.auto_assert_automation_identity(p_staff_id, p_organization_id, p_auth_username, p_auth_password);
  RETURN private.aka_agent_notification_event_record(p_staff_id, p_organization_id, 'desktop', p_payload);
END
$$;

COMMENT ON FUNCTION public.aka_agent_notification_event(bigint, bigint, text, jsonb) IS
  'V728: ghi tương tác thông báo từ API Web (web / ios / email). service_role.';
COMMENT ON FUNCTION public.aka_agent_notification_event_desktop(bigint, bigint, text, text, jsonb) IS
  'V728: ghi tương tác thông báo từ app máy tính. aka_agent_desktop, xác thực như aka_agent_notification_center.';

-- 6. Quyền: thu hồi mặc định rồi cấp đúng chỗ.
REVOKE ALL ON FUNCTION private.aka_agent_notification_event_record(bigint, bigint, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_notification_event(bigint, bigint, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_notification_event_desktop(bigint, bigint, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_notification_event(bigint, bigint, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.aka_agent_notification_event_desktop(bigint, bigint, text, text, jsonb) TO aka_agent_desktop;

-- 7. Hậu kiểm.
DO $v728_post$
BEGIN
  IF has_table_privilege('service_role', 'public.auto_notification_events', 'SELECT')
     OR has_table_privilege('aka_agent_desktop', 'public.auto_notification_events', 'INSERT')
     OR has_table_privilege('anon', 'public.auto_notification_events', 'SELECT') THEN
    RAISE EXCEPTION 'V728: bảng tương tác đang mở cho role ngoài owner';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.aka_agent_notification_event(bigint,bigint,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.aka_agent_notification_event(bigint,bigint,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'public.aka_agent_notification_event(bigint,bigint,text,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_notification_event_desktop(bigint,bigint,text,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_notification_event_desktop(bigint,bigint,text,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.aka_agent_notification_event_record(bigint,bigint,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V728: quyền gọi hàm không đúng';
  END IF;
END
$v728_post$;

COMMIT;
