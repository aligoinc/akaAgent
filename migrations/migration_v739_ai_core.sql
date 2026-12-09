-- V739: Trung tâm AI (akaAgentWebApp docs/AKA_AI_CORE_PLAN.md, bản 2 08/12/2026): hàng việc cho ba AI bên ngoài (Bộ xử lý,
-- Trinh sát thị trường, Điều hành), trí nhớ theo khách, phiếu báo, tin thị trường, báo cáo cho quản trị, bộ gửi phiếu vào Trợ lý aka.
--
-- Chỉ thêm đối tượng mới. Không sửa thân hàm nào đang có:
--   * thiết lập `ai_core.config` (V739 đặt {"mode":"off"}: không sinh việc, không gửi gì; mode shadow = sinh việc, AI làm, phiếu chỉ
--     lưu; send = phiếu được gửi);
--   * bảng private.ai_core_jobs / _memory / _notices / _topics / _topic_followers / _news / _reports / _workers / _state;
--   * nới ràng buộc mã của private.auto_assistant_signal_prefs thêm K1–K9 (nút "Đừng báo loại này" trên phiếu AI ghi vào đây);
--   * trigger mới trên private.auto_assistant_signals (V697): sau khi ghi tín hiệu → việc "việc kẹt" cho Bộ xử lý; trước khi ghi,
--     khi AI đang gửi cho người này và Bộ xử lý đang chạy, giữ tín hiệu ở "shadow" để Trợ lý aka chủ động (tin viết sẵn bằng luật)
--     không gửi trùng. Bộ xử lý không nhận việc trong `fallbackMinutes` thì tín hiệu được trả lại cho luồng cũ;
--   * trigger mới AFTER UPDATE OF status trên auto_campaigns (chỉ khi chuyển sang "hoàn thành"): việc "chiến dịch vừa chạy xong";
--   * job pg_cron `aka-agent-ai-core` mỗi phút: lease hết hạn, việc hằng ngày / dự báo / sức khoẻ / đánh giá tuần / chủ đề thị
--     trường, gửi phiếu (giờ yên lặng, khung giờ theo mức gấp, trần mỗi ngày, khách tắt loại), dọn dữ liệu cũ;
--   * hành động quản trị admin_* (trang "Quản trị Trợ lý aka" của dashboard nội bộ, API Web): xem hàng việc / phiếu / báo cáo /
--     chủ đề / trí nhớ theo khách, sửa thiết lập (kiểm từng khoá, ghi lịch sử), duyệt bài học, bỏ việc, giao việc thử;
--   * RPC public.aka_agent_ai_core(action, payload) chỉ service_role (cổng công cụ trong API Web). Không nhận mã khách từ AI: mọi
--     lệnh dữ liệu đi qua việc AI đang giữ (jobId) và vai do API gắn theo đường của vai.
-- Phiếu đi tới khách như tin `assistant.proactive` đã sẵn sàng (trigger V624 chép vào hộp Trợ lý aka, đẩy iPhone theo thiết bị).
-- Gỡ: migrations/rollback_v739_ai_core.sql.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v739_%') THEN
    RAISE EXCEPTION 'V739: sổ migration đã có V739, không chạy lại';
  END IF;
  IF to_regclass('private.ai_core_jobs') IS NOT NULL THEN
    RAISE EXCEPTION 'V739: bảng Trung tâm AI đã có';
  END IF;
  IF to_regclass('private.auto_assistant_signals') IS NULL OR to_regclass('private.auto_assistant_signal_prefs') IS NULL THEN
    RAISE EXCEPTION 'V739: thiếu bảng Trợ lý aka chủ động (V697)';
  END IF;
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
       WHERE c.conrelid = 'private.auto_assistant_signal_prefs'::regclass AND c.conname = 'auto_assistant_signal_prefs_code_check')
     IS DISTINCT FROM 'CHECK ((code = ANY (ARRAY[''A1''::text, ''A2''::text, ''A3''::text, ''A4''::text, ''A5''::text, ''A6''::text])))' THEN
    RAISE EXCEPTION 'V739: ràng buộc mã của auto_assistant_signal_prefs khác bản đọc 08/12/2026';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = 'public.auto_notifications'::regclass
                   AND c.conname = 'auto_notifications_event_type_check' AND pg_get_constraintdef(c.oid) LIKE '%assistant.proactive%') THEN
    RAISE EXCEPTION 'V739: auto_notifications chưa nhận loại assistant.proactive';
  END IF;
  IF to_regprocedure('private.aka_agent_notification_refresh_channel_state(bigint,text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_setting(text,text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_int_setting(text,integer)') IS NULL
     OR to_regprocedure('private.aka_agent_ai_assistant_notice_allowed(bigint,bigint)') IS NULL
     OR to_regprocedure('public.aka_agent_app_access_staff_allowed(bigint,text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_staff_org(bigint,bigint)') IS NULL
     OR to_regprocedure('private.aka_agent_proactive_quiet(timestamptz,jsonb)') IS NULL
     OR to_regprocedure('private.aka_agent_proactive_a3_campaign(public.auto_campaigns,timestamptz)') IS NULL
     OR to_regprocedure('private.aka_agent_reply_kind(text,text)') IS NULL THEN
    RAISE EXCEPTION 'V739: thiếu hàm nền (trung tâm thông báo V457, hộp Trợ lý aka V624, V697, V700)';
  END IF;
  IF to_regclass('public.auto_notification_events') IS NULL THEN
    RAISE EXCEPTION 'V739: thiếu bảng tương tác thông báo (V728)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname IN ('trg_aka_agent_ai_core_signal_hold', 'trg_aka_agent_ai_core_signal_job',
               'trg_aka_agent_ai_core_campaign_done')) THEN
    RAISE EXCEPTION 'V739: trigger đã có';
  END IF;
END
$pre$;

-- 1. Thiết lập (tắt) ---------------------------------------------------------------------------------------------------------
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES ('ai_core.config', '{"mode":"off","audience":"admin_akabiz","organizationIds":[]}',
        'Trung tâm AI (V739). mode: off | shadow (sinh việc, AI làm, phiếu chỉ lưu) | send (gửi phiếu). audience: admin_akabiz | orgs '
        || '(+organizationIds) | all. Tuỳ chọn: producers {"viec_ket":true,"chay_xong":true,"du_bao":true,"xem_ngay":true,'
        || '"suc_khoe":true,"danh_gia_tuan":true,"chu_de":true}, takeOverSignals (true), fallbackMinutes (20), leaseSeconds (300), '
        || 'maxAttempts (3), dailyCap (4), urgentExtra (2), quietStart ("21:00"), quietEnd ("07:00"), dailyAt ("06:30"), '
        || 'healthAt ("07:00"), weeklyAt ("08:00"), push (true), chatOrganizationIds ([]), dataDays (2), packageDays (3).',
        false, true)
ON CONFLICT (key) DO NOTHING;

-- 2. "Đừng báo loại này" cho phiếu AI ----------------------------------------------------------------------------------------
-- (Nới ràng buộc mã ở mục 14, ngay trước COMMIT, để khoá bảng chỉ giữ vài mili giây.)

-- 3. Bảng --------------------------------------------------------------------------------------------------------------------
CREATE TABLE private.ai_core_jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('xu_ly', 'trinh_sat', 'dieu_hanh')),
  kind text NOT NULL CHECK (kind IN ('viec_ket', 'chay_xong', 'du_bao', 'xem_ngay', 'lan_dau', 'hen_lai', 'tin_thi_truong',
                                     'tim_tin', 'suc_khoe', 'danh_gia_tuan', 'bao_dieu_hanh', 'tin_nen_tang')),
  staff_id bigint,
  organization_id bigint,
  campaign_id bigint,
  account_id bigint,
  topic_id bigint,
  priority smallint NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  acts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(acts) = 'object'),
  dedupe_key text,
  status text NOT NULL DEFAULT 'cho' CHECK (status IN ('cho', 'dang_lam', 'xong', 'tra', 'het_han', 'bo')),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz,
  claim_token uuid,  -- dấu nhận việc nội bộ (mỗi lần nhận một mã mới); không đưa cho AI
  worker_id text,
  claimed_at timestamptz,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  outcome text CHECK (outcome IN ('im_lang', 'ghi_nho', 'hen_lai', 'giao_vai', 'phieu_bao', 'bao_cao', 'tin_moi', 'khong_co_gi_moi')),
  summary text CHECK (length(summary) <= 1500),
  note text,
  parent_job_id bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_at timestamptz,
  CHECK ((role = 'xu_ly') = (staff_id IS NOT NULL AND organization_id IS NOT NULL))
);
COMMENT ON TABLE private.ai_core_jobs IS
  'V739 Trung tâm AI: mỗi dòng là một việc cho một vai (xu_ly = Bộ xử lý, theo một khách; trinh_sat = Trinh sát thị trường, theo chủ đề, không có khách; dieu_hanh = Điều hành). Giữ 30 ngày sau khi đóng.';
CREATE UNIQUE INDEX uq_ai_core_jobs_dedupe ON private.ai_core_jobs (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_ai_core_jobs_queue ON private.ai_core_jobs (role, priority, available_at, id) WHERE status = 'cho';
CREATE INDEX idx_ai_core_jobs_lease ON private.ai_core_jobs (lease_until) WHERE status = 'dang_lam';
CREATE INDEX idx_ai_core_jobs_staff ON private.ai_core_jobs (staff_id, kind, created_at DESC) WHERE staff_id IS NOT NULL;
CREATE INDEX idx_ai_core_jobs_campaign ON private.ai_core_jobs (campaign_id, kind) WHERE campaign_id IS NOT NULL AND status IN ('cho', 'dang_lam');
CREATE INDEX idx_ai_core_jobs_created ON private.ai_core_jobs (created_at);
CREATE INDEX idx_ai_core_jobs_parent ON private.ai_core_jobs (parent_job_id) WHERE parent_job_id IS NOT NULL;

CREATE TABLE private.ai_core_memory (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  key text NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9_:.-]{0,79}$'),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
  evidence text CHECK (length(evidence) <= 1000),
  confirmed boolean NOT NULL DEFAULT false,
  source_job_id bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (staff_id, key)
);
COMMENT ON TABLE private.ai_core_memory IS
  'V739: trí nhớ của Bộ xử lý về từng khách (hồ sơ, mốc kết quả, lời đã khuyên). Không chứa dữ liệu người nhận (chặn dãy số dài khi ghi).';

CREATE TABLE private.ai_core_notices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  code text NOT NULL CHECK (code IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9')),
  campaign_id bigint,
  account_id bigint,
  subject_key text NOT NULL,
  title text NOT NULL CHECK (length(title) <= 200),
  body text NOT NULL CHECK (length(body) <= 2000),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence) = 'array'),
  actions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(actions) = 'array'),
  urgency text NOT NULL CHECK (urgency IN ('gap', 'trong_ngay', 'khi_ranh', 'buoi_sang')),
  status text NOT NULL CHECK (status IN ('cho_gui', 'da_gui', 'shadow', 'bo', 'tu_choi')),
  reason text,
  errors jsonb,
  send_after timestamptz NOT NULL DEFAULT clock_timestamp(),
  notification_id bigint,
  pushed boolean,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE private.ai_core_notices IS
  'V739: phiếu báo do Bộ xử lý nộp (K1–K9). cho_gui → da_gui (thành thông báo assistant.proactive) | shadow (chế độ thử) | bo (không gửi, lý do ở reason) | tu_choi (nộp mà không qua kiểm, lỗi ở errors). Giữ 90 ngày.';
CREATE INDEX idx_ai_core_notices_due ON private.ai_core_notices (send_after, id) WHERE status = 'cho_gui';
CREATE INDEX idx_ai_core_notices_staff ON private.ai_core_notices (staff_id, created_at DESC);
CREATE INDEX idx_ai_core_notices_subject ON private.ai_core_notices (staff_id, code, subject_key, created_at DESC);
CREATE INDEX idx_ai_core_notices_notification ON private.ai_core_notices (notification_id) WHERE notification_id IS NOT NULL;
CREATE INDEX idx_ai_core_notices_created ON private.ai_core_notices (created_at);
CREATE INDEX idx_ai_core_notices_job ON private.ai_core_notices (job_id);

CREATE TABLE private.ai_core_topics (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic_key text NOT NULL UNIQUE,
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  region text CHECK (length(region) <= 80),
  last_question text CHECK (length(last_question) <= 300),
  scan_every_hours integer NOT NULL DEFAULT 24 CHECK (scan_every_hours BETWEEN 6 AND 168),
  next_scan_at timestamptz,
  last_scan_at timestamptz,
  is_platform boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE private.ai_core_topics IS
  'V739: chủ đề thị trường Trinh sát theo dõi. Không chứa danh tính khách; ai theo chủ đề nằm ở ai_core_topic_followers (Trinh sát không đọc bảng đó).';
CREATE INDEX idx_ai_core_topics_due ON private.ai_core_topics (next_scan_at) WHERE is_active;

CREATE TABLE private.ai_core_topic_followers (
  topic_id bigint NOT NULL REFERENCES private.ai_core_topics(id) ON DELETE CASCADE,
  staff_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  renewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (topic_id, staff_id)
);
CREATE INDEX idx_ai_core_topic_followers_staff ON private.ai_core_topic_followers (staff_id);

CREATE TABLE private.ai_core_news (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic_id bigint NOT NULL REFERENCES private.ai_core_topics(id) ON DELETE CASCADE,
  summary text NOT NULL CHECK (length(summary) BETWEEN 10 AND 500),
  url text NOT NULL CHECK (url ~ '^https?://[^\s]{3,}$' AND length(url) <= 1000),
  published_on date,
  kind text NOT NULL CHECK (kind IN ('gia', 'tien_do', 'phap_ly', 'chinh_sach', 'khuyen_mai', 'doi_thu', 'nen_tang')),
  certainty text NOT NULL CHECK (certainty IN ('cao', 'vua', 'thap')),
  job_id bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (topic_id, url)
);
CREATE INDEX idx_ai_core_news_topic ON private.ai_core_news (topic_id, created_at DESC);
CREATE INDEX idx_ai_core_news_created ON private.ai_core_news (created_at);

CREATE TABLE private.ai_core_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('bao_cao_ngay', 'bai_hoc', 'bao_quan_tri')),
  source text NOT NULL DEFAULT 'dieu_hanh' CHECK (source IN ('dieu_hanh', 'he_thong')),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 4000),
  data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  dedupe_key text,
  status text NOT NULL CHECK (status IN ('luu', 'moi', 'da_bao', 'loi_bao', 'cho_duyet', 'da_duyet', 'bo')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  job_id bigint,
  decided_at timestamptz,
  decided_by text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE private.ai_core_reports IS
  'V739: báo cáo ngày (luu), báo quản trị (moi → da_bao / loi_bao, API Web gửi Lark), bài học tuần (cho_duyet → da_duyet / bo, người phụ trách duyệt). Giữ 180 ngày.';
CREATE UNIQUE INDEX uq_ai_core_reports_dedupe ON private.ai_core_reports (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_ai_core_reports_status ON private.ai_core_reports (kind, status, created_at);

CREATE TABLE private.ai_core_workers (
  role text NOT NULL CHECK (role IN ('xu_ly', 'trinh_sat', 'dieu_hanh')),
  worker_id text NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9._:-]{1,80}$'),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_job_at timestamptz,
  jobs_done integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (role, worker_id)
);

CREATE TABLE private.ai_core_state (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE private.ai_core_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_topic_followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_news ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_workers ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.ai_core_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ai_core_jobs, private.ai_core_memory, private.ai_core_notices, private.ai_core_topics, private.ai_core_topic_followers,
  private.ai_core_news, private.ai_core_reports, private.ai_core_workers, private.ai_core_state
  FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;

-- Hai chủ đề nền tảng luôn theo dõi (Trinh sát quét 12 giờ một lần; tin của chúng chuyển cho Điều hành, không chuyển cho khách).
INSERT INTO private.ai_core_topics (topic_key, name, region, last_question, scan_every_hours, next_scan_at, is_platform)
VALUES ('nen_tang:zalo', 'Zalo: chính sách nhắn tin, kết bạn, đăng bài; giao diện; sự cố', 'Việt Nam',
        'Zalo có đổi chính sách hay gặp sự cố ảnh hưởng người gửi tin hàng loạt không?', 12, clock_timestamp(), true),
       ('nen_tang:facebook', 'Facebook: chính sách nhắn tin, kết bạn, đăng nhóm; giao diện; sự cố', 'Việt Nam',
        'Facebook có đổi chính sách hay gặp sự cố ảnh hưởng người đăng bài, nhắn tin hàng loạt không?', 12, clock_timestamp(), true);

-- 4. Cấu hình, nhóm người ----------------------------------------------------------------------------------------------------
CREATE FUNCTION private.ai_core_config()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v jsonb;
BEGIN
  BEGIN
    v := (SELECT value FROM public.auto_system_settings WHERE key = 'ai_core.config' AND is_active)::jsonb;
  EXCEPTION WHEN others THEN v := NULL;
  END;
  IF v IS NULL OR jsonb_typeof(v) <> 'object' THEN v := '{"mode":"off"}'::jsonb; END IF;
  RETURN jsonb_build_object('mode', 'off', 'audience', 'admin_akabiz', 'organizationIds', '[]'::jsonb,
           'producers', '{"viec_ket":true,"chay_xong":true,"du_bao":true,"xem_ngay":true,"suc_khoe":true,"danh_gia_tuan":true,"chu_de":true}'::jsonb,
           'takeOverSignals', true, 'fallbackMinutes', 20, 'leaseSeconds', 300, 'maxAttempts', 3, 'dailyCap', 4, 'urgentExtra', 2,
           'quietStart', '21:00', 'quietEnd', '07:00', 'dailyAt', '06:30', 'healthAt', '07:00', 'weeklyAt', '08:00', 'push', true,
           'chatOrganizationIds', '[]'::jsonb, 'dataDays', 2, 'packageDays', 3)
         || v
         || jsonb_build_object('producers', '{"viec_ket":true,"chay_xong":true,"du_bao":true,"xem_ngay":true,"suc_khoe":true,"danh_gia_tuan":true,"chu_de":true}'::jsonb
                                || CASE WHEN jsonb_typeof(v -> 'producers') = 'object' THEN v -> 'producers' ELSE '{}'::jsonb END);
END
$fn$;

CREATE FUNCTION private.ai_core_active(c jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT coalesce(c ->> 'mode', 'off') IN ('shadow', 'send')
$fn$;

CREATE FUNCTION private.ai_core_producer(c jsonb, p_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT private.ai_core_active(c) AND coalesce(c -> 'producers' ->> p_name, 'true') <> 'false'
$fn$;

CREATE FUNCTION private.ai_core_int(c jsonb, p_key text, p_default integer, p_min integer, p_max integer)
RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $fn$
DECLARE v integer;
BEGIN
  BEGIN v := (c ->> p_key)::integer; EXCEPTION WHEN others THEN v := NULL; END;
  RETURN greatest(p_min, least(p_max, coalesce(v, p_default)));
END
$fn$;

CREATE FUNCTION private.ai_core_time(c jsonb, p_key text, p_default time)
RETURNS time LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $fn$
DECLARE v time;
BEGIN
  BEGIN v := (c ->> p_key)::time; EXCEPTION WHEN others THEN v := NULL; END;
  RETURN coalesce(v, p_default);
END
$fn$;

-- Người được AI chăm: nhân viên còn hoạt động, thuộc nhóm audience.
CREATE FUNCTION private.ai_core_in_audience(p_staff_id bigint, p_organization_id bigint, c jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_admin boolean;
BEGIN
  IF p_staff_id IS NULL OR p_organization_id IS NULL THEN RETURN false; END IF;
  SELECT coalesce(st.is_admin_akabiz, false) INTO v_admin FROM public.org_staff st
   WHERE st.id = p_staff_id AND st.organization_id = p_organization_id AND st.is_active IS TRUE AND st.deleted_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN CASE coalesce(c ->> 'audience', 'admin_akabiz')
    WHEN 'all' THEN true
    WHEN 'admin_akabiz' THEN v_admin
    WHEN 'orgs' THEN jsonb_typeof(c -> 'organizationIds') = 'array' AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(c -> 'organizationIds') x
       WHERE (x #>> '{}') ~ '^[0-9]{1,18}$' AND (x #>> '{}')::bigint = p_organization_id)
    ELSE false END;
END
$fn$;

-- Tổ chức đã cho phép AI đọc hội thoại akaChat (giả định mục 9.10 của phương án: mặc định không tổ chức nào).
CREATE FUNCTION private.ai_core_chat_allowed(p_organization_id bigint, c jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT p_organization_id IS NOT NULL AND jsonb_typeof(c -> 'chatOrganizationIds') = 'array' AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(c -> 'chatOrganizationIds') x
     WHERE (x #>> '{}') ~ '^[0-9]{1,18}$' AND (x #>> '{}')::bigint = p_organization_id)
$fn$;

-- Che dữ liệu người nhận trước khi tới AI: dãy từ 9 chữ số (SĐT, UID), email; gom khoảng trắng; cắt độ dài.
CREATE FUNCTION private.ai_core_mask(p text, p_max integer DEFAULT 500)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT left(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''),
           '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '•••@•••', 'g'),
           '\+?[0-9](?:[ .-]?[0-9]){8,}', '•••', 'g'), '\s+', ' ', 'g')), p_max)
$fn$;

CREATE FUNCTION private.ai_core_mask_obj(p jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT coalesce(jsonb_object_agg(e.k, CASE WHEN jsonb_typeof(e.v) = 'string' THEN to_jsonb(private.ai_core_mask(e.v #>> '{}', 500))
                                             WHEN jsonb_typeof(e.v) IN ('object', 'array') THEN to_jsonb(private.ai_core_mask(e.v::text, 500))
                                             ELSE e.v END), '{}'::jsonb)
    FROM jsonb_each(CASE WHEN jsonb_typeof(p) = 'object' THEN p ELSE '{}'::jsonb END) AS e(k, v)
$fn$;

-- Giờ Việt Nam → mốc tuyệt đối.
CREATE FUNCTION private.ai_core_at(p_day date, p_time time)
RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT (p_day + p_time) AT TIME ZONE 'Asia/Ho_Chi_Minh'
$fn$;

CREATE FUNCTION private.ai_core_state_get(p_key text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $fn$
  SELECT coalesce((SELECT value FROM private.ai_core_state WHERE key = p_key), '{}'::jsonb)
$fn$;

CREATE FUNCTION private.ai_core_state_set(p_key text, p_value jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $fn$
  INSERT INTO private.ai_core_state (key, value, updated_at) VALUES (p_key, p_value, clock_timestamp())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
$fn$;

-- 5. Hàng việc ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION private.ai_core_enqueue(p_role text, p_kind text, p_staff_id bigint, p_organization_id bigint, p_campaign_id bigint,
  p_account_id bigint, p_topic_id bigint, p_priority integer, p_payload jsonb, p_dedupe text, p_available timestamptz,
  p_expires timestamptz, p_parent bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $fn$
DECLARE v_id bigint; v_now timestamptz := clock_timestamp();
BEGIN
  INSERT INTO private.ai_core_jobs (role, kind, staff_id, organization_id, campaign_id, account_id, topic_id, priority, payload,
      dedupe_key, available_at, expires_at, parent_job_id, created_at, updated_at)
  VALUES (p_role, p_kind, p_staff_id, p_organization_id, p_campaign_id, p_account_id, p_topic_id, greatest(1, least(3, coalesce(p_priority, 2))),
      coalesce(p_payload, '{}'::jsonb), p_dedupe, coalesce(p_available, v_now), p_expires, p_parent, v_now, v_now)
  ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END
$fn$;

CREATE FUNCTION private.ai_core_signal_label(p_code text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT CASE p_code
    WHEN 'A1' THEN 'Chiến dịch bị hệ thống tạm dừng'
    WHEN 'A2' THEN 'Tài khoản mất đăng nhập khi đang giữ chiến dịch'
    WHEN 'A3' THEN 'Chiến dịch chạy hết data khi lịch còn ngày'
    WHEN 'A4' THEN 'Tới giờ chạy mà app máy tính chưa mở'
    WHEN 'A5' THEN 'Người nhận hỏi giá chưa được trả lời'
    WHEN 'A6' THEN 'Email nhận thông báo đang lỗi'
    ELSE p_code END
$fn$;

-- Trước khi ghi tín hiệu: AI đang gửi cho người này và Bộ xử lý đang chạy → giữ tín hiệu ở shadow (Trợ lý aka chủ động không gửi
-- tin viết sẵn cho cùng việc). Phiên đặt aka.ai_core_release = on (trả việc về luồng cũ) thì để nguyên.
CREATE FUNCTION private.ai_core_signal_hold()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE c jsonb;
BEGIN
  IF NEW.status IS DISTINCT FROM 'pending' OR coalesce(current_setting('aka.ai_core_release', true), '') = 'on' THEN RETURN NEW; END IF;
  c := private.ai_core_config();
  IF c ->> 'mode' <> 'send' OR coalesce(c ->> 'takeOverSignals', 'true') = 'false' OR NOT private.ai_core_producer(c, 'viec_ket') THEN
    RETURN NEW;
  END IF;
  IF NOT private.ai_core_in_audience(NEW.staff_id, NEW.organization_id, c) THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM private.ai_core_workers w WHERE w.role = 'xu_ly'
                   AND w.last_seen_at > clock_timestamp() - make_interval(mins => private.ai_core_int(c, 'fallbackMinutes', 20, 5, 240))) THEN
    RETURN NEW;
  END IF;
  NEW.status := 'shadow';
  NEW.reason := coalesce(NEW.reason, 'ai_core');
  RETURN NEW;
EXCEPTION WHEN others THEN
  RAISE WARNING 'ai_core_signal_hold: % %', SQLSTATE, SQLERRM;
  RETURN NEW;
END
$fn$;


-- Sau khi ghi tín hiệu: việc "việc kẹt" cho Bộ xử lý. Các tín hiệu của cùng người trong 10 phút gom vào một việc chưa ai nhận.
CREATE FUNCTION private.ai_core_signal_job()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE c jsonb; v_sig jsonb; v_id bigint; v_now timestamptz := clock_timestamp(); v_prio integer;
BEGIN
  c := private.ai_core_config();
  IF NOT private.ai_core_producer(c, 'viec_ket') THEN RETURN NULL; END IF;
  IF NOT private.ai_core_in_audience(NEW.staff_id, NEW.organization_id, c) THEN RETURN NULL; END IF;
  v_sig := jsonb_build_object('signalId', NEW.id, 'code', NEW.code, 'loai', private.ai_core_signal_label(NEW.code),
             'campaignId', NEW.campaign_id, 'accountId', NEW.account_id, 'detectedAt', NEW.detected_at,
             'data', private.ai_core_mask_obj(NEW.data - 'campaignIds') || CASE WHEN NEW.data ? 'campaignIds'
                       THEN jsonb_build_object('campaignIds', NEW.data -> 'campaignIds') ELSE '{}'::jsonb END);
  v_prio := CASE WHEN NEW.code IN ('A1', 'A2', 'A5') THEN 1 ELSE 2 END;
  -- Chiến dịch hết data (A3) đúng lúc vừa chạy xong: gộp vào việc "chạy xong" đang chờ.
  IF NEW.code = 'A3' AND NEW.campaign_id IS NOT NULL THEN
    UPDATE private.ai_core_jobs j
       SET payload = j.payload || jsonb_build_object('hetDataKhiLichConNgay', true, 'signals', coalesce(j.payload -> 'signals', '[]'::jsonb) || jsonb_build_array(v_sig)),
           updated_at = v_now
     WHERE j.id = (SELECT j2.id FROM private.ai_core_jobs j2
                    WHERE j2.campaign_id = NEW.campaign_id AND j2.kind = 'chay_xong' AND j2.status = 'cho'
                      AND j2.created_at > v_now - interval '30 minutes' ORDER BY j2.id DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING j.id INTO v_id;
    IF v_id IS NOT NULL THEN RETURN NULL; END IF;
  END IF;
  UPDATE private.ai_core_jobs j
     SET payload = j.payload || jsonb_build_object('signals', (coalesce(j.payload -> 'signals', '[]'::jsonb) || jsonb_build_array(v_sig))),
         priority = least(j.priority, v_prio), updated_at = v_now
   WHERE j.id = (SELECT j2.id FROM private.ai_core_jobs j2
                  WHERE j2.staff_id = NEW.staff_id AND j2.kind = 'viec_ket' AND j2.status = 'cho'
                    AND j2.created_at > v_now - interval '10 minutes'
                    AND jsonb_array_length(coalesce(j2.payload -> 'signals', '[]'::jsonb)) < 30
                  ORDER BY j2.id DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
  RETURNING j.id INTO v_id;
  IF v_id IS NOT NULL THEN RETURN NULL; END IF;
  PERFORM private.ai_core_enqueue('xu_ly', 'viec_ket', NEW.staff_id, NEW.organization_id, NEW.campaign_id, NEW.account_id, NULL, v_prio,
      jsonb_build_object('signals', jsonb_build_array(v_sig)), 'sig:' || NEW.id, v_now + interval '60 seconds', v_now + interval '6 hours');
  RETURN NULL;
EXCEPTION WHEN others THEN
  RAISE WARNING 'ai_core_signal_job (%): % %', NEW.id, SQLSTATE, SQLERRM;
  RETURN NULL;
END
$fn$;


-- Chiến dịch vừa chạy xong: một việc cho Bộ xử lý (mỗi chiến dịch nhiều nhất một việc mỗi giờ, khung giờ nhiều lượt trong ngày).
CREATE FUNCTION private.ai_core_campaign_done()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE c jsonb; v_org bigint; v_now timestamptz := clock_timestamp();
BEGIN
  c := private.ai_core_config();
  IF NOT private.ai_core_producer(c, 'chay_xong') THEN RETURN NULL; END IF;
  IF NEW.name LIKE '[Quy trình]%' OR NEW.name LIKE 'Up tin cho chiến dịch %' THEN RETURN NULL; END IF;
  v_org := private.aka_agent_notification_staff_org(NEW.staff_id, NEW.organization_id);
  IF NOT private.ai_core_in_audience(NEW.staff_id, v_org, c) THEN RETURN NULL; END IF;
  PERFORM private.ai_core_enqueue('xu_ly', 'chay_xong', NEW.staff_id, v_org, NEW.id, NEW.account_id, NULL, 2,
      jsonb_build_object('campaignName', private.ai_core_mask(NEW.name, 120), 'actionId', NEW.action_id, 'completedAt', v_now,
                         'hetDataKhiLichConNgay', private.aka_agent_proactive_a3_campaign(NEW, v_now)),
      'xong:' || NEW.id || ':' || to_char(v_now AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYYMMDDHH24'),
      v_now + interval '2 minutes', v_now + interval '24 hours');
  RETURN NULL;
EXCEPTION WHEN others THEN
  RAISE WARNING 'ai_core_campaign_done (%): % %', NEW.id, SQLSTATE, SQLERRM;
  RETURN NULL;
END
$fn$;


-- 6. Dữ liệu cho Bộ xử lý ----------------------------------------------------------------------------------------------------
-- Tóm tắt khách (một lần đọc, theo staff_id).
CREATE FUNCTION private.ai_core_summary(p_staff_id bigint, p_organization_id bigint, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_campaigns jsonb; v_running jsonb; v_accounts jsonb; v_held jsonb; v_desktop jsonb; v_packages jsonb; v_signals jsonb;
  v_memory jsonb; v_notices jsonb; c jsonb := private.ai_core_config();
BEGIN
  SELECT coalesce(jsonb_object_agg(s, n), '{}'::jsonb) INTO v_campaigns
    FROM (SELECT cp.status AS s, count(*) AS n FROM public.auto_campaigns cp
           WHERE cp.staff_id = p_staff_id AND cp.is_delete IS NOT TRUE GROUP BY cp.status) t;
  SELECT coalesce(jsonb_agg(jsonb_build_object('campaignId', cp.id, 'name', private.ai_core_mask(cp.name, 120), 'actionId', cp.action_id,
           'status', cp.status, 'accountId', cp.account_id, 'schedule', cp.schedule, 'scheduleVietnam', to_char((cp.schedule) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY'),
           'lastRunAt', cp.last_run_at, 'lastRunAtVietnam', to_char((cp.last_run_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY'),
           'note', private.ai_core_mask(cp.note, 200)) ORDER BY cp.last_run_at DESC NULLS LAST), '[]'::jsonb) INTO v_running
    FROM (SELECT * FROM public.auto_campaigns cp WHERE cp.staff_id = p_staff_id AND cp.is_delete IS NOT TRUE
            AND cp.status IN ('chờ xử lý', 'đang chạy', 'tạm dừng') ORDER BY cp.last_run_at DESC NULLS LAST LIMIT 15) cp;
  SELECT coalesce(jsonb_agg(jsonb_build_object('platform', platform, 'loginStatus', login_status, 'count', n)), '[]'::jsonb) INTO v_accounts
    FROM (SELECT a.flatform_type AS platform, a.login_status, count(*) AS n FROM public.auto_accounts a
           WHERE a.staff_id = p_staff_id AND a.is_delete IS NOT TRUE GROUP BY 1, 2) t;
  SELECT coalesce(jsonb_agg(jsonb_build_object('accountId', a.id, 'name', private.ai_core_mask(a.name, 80), 'platform', a.flatform_type,
           'loginStatus', a.login_status)), '[]'::jsonb) INTO v_held
    FROM (SELECT a.* FROM public.auto_accounts a WHERE a.staff_id = p_staff_id AND a.is_delete IS NOT TRUE
            AND a.login_status IN ('chưa đăng nhập', 'checkpoint')
            AND EXISTS (SELECT 1 FROM public.auto_campaigns cp WHERE cp.staff_id = p_staff_id AND cp.account_id = a.id
                          AND cp.is_delete IS NOT TRUE AND cp.status IN ('chờ xử lý', 'đang chạy'))
           LIMIT 10) a;
  SELECT jsonb_build_object('lastSeenAt', max(p.last_seen_at), 'lastSeenAtVietnam', to_char((max(p.last_seen_at)) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY'), 'openNow', bool_or(p.ended_at IS NULL AND p.last_seen_at > p_now - interval '5 minutes'),
           'appVersion', (array_agg(p.app_version ORDER BY p.last_seen_at DESC))[1]) INTO v_desktop
    FROM public.auto_staff_device_presence p WHERE p.staff_id = p_staff_id AND p.last_seen_at > p_now - interval '30 days';
  SELECT coalesce(jsonb_agg(jsonb_build_object('product', op.product_name, 'expiresOn', (op.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
           'daysLeft', ((op.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date))
           ORDER BY op.expiration_date), '[]'::jsonb) INTO v_packages
    FROM public.org_organization_product op
   WHERE op.organization_id = p_organization_id AND op.is_deleted IS NOT TRUE AND op.expiration_date > p_now - interval '7 days';
  SELECT coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'loai', private.ai_core_signal_label(s.code), 'campaignId', s.campaign_id,
           'accountId', s.account_id, 'detectedAt', s.detected_at, 'status', s.status) ORDER BY s.detected_at DESC), '[]'::jsonb) INTO v_signals
    FROM (SELECT * FROM private.auto_assistant_signals s WHERE s.staff_id = p_staff_id AND s.status IN ('pending', 'shadow', 'sent')
           ORDER BY s.detected_at DESC LIMIT 20) s;
  SELECT jsonb_build_object('hoSo', (SELECT jsonb_build_object('content', m.content, 'confirmed', m.confirmed, 'updatedAt', m.updated_at)
                                       FROM private.ai_core_memory m WHERE m.staff_id = p_staff_id AND m.key = 'ho_so'),
           'keys', (SELECT count(*) FROM private.ai_core_memory m WHERE m.staff_id = p_staff_id)) INTO v_memory;
  SELECT coalesce(jsonb_object_agg(status, n), '{}'::jsonb) INTO v_notices
    FROM (SELECT n.status, count(*) AS n FROM private.ai_core_notices n WHERE n.staff_id = p_staff_id AND n.created_at > p_now - interval '7 days'
           GROUP BY n.status) t;
  RETURN jsonb_build_object('campaignsByStatus', v_campaigns, 'campaigns', v_running, 'accounts', v_accounts, 'accountsNeedLogin', v_held,
           'desktop', v_desktop, 'packages', v_packages, 'openIssues', v_signals, 'memory', v_memory, 'noticesLast7Days', v_notices,
           'akachatAllowed', private.ai_core_chat_allowed(p_organization_id, c), 'serverTime', p_now,
           'serverTimeVietnam', to_char((p_now) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY'));
END
$fn$;

-- Dự báo: data còn mấy ngày (theo nhịp gửi 24 giờ), gói sắp hết khi còn chiến dịch chạy. Đọc chiến dịch theo staff_id, data chờ
-- theo chỉ mục từng phần V717, kết quả theo chỉ mục (campaign_id, status, action_code, created_at).
CREATE FUNCTION private.ai_core_forecast(p_staff_id bigint, p_organization_id bigint, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE c jsonb := private.ai_core_config(); r record; v_pending integer; v_sent integer; v_cap integer; v_days numeric; v_rows jsonb := '[]'::jsonb;
  v_items jsonb := '[]'::jsonb; v_running integer := 0; v_pkg record; v_data_days integer; v_pkg_days integer; v_notice boolean;
  v_today date := (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
BEGIN
  v_data_days := private.ai_core_int(c, 'dataDays', 2, 1, 7);
  v_pkg_days := private.ai_core_int(c, 'packageDays', 3, 1, 14);
  FOR r IN
    SELECT cp.* FROM public.auto_campaigns cp
     WHERE cp.staff_id = p_staff_id AND cp.is_delete IS NOT TRUE AND cp.status IN ('chờ xử lý', 'đang chạy')
       AND cp.last_run_at > p_now - interval '2 days'
     ORDER BY cp.last_run_at DESC LIMIT 30
  LOOP
    v_running := v_running + 1;
    -- Data chờ trước (chỉ mục từng phần V717, ~1 ms). Chỉ đếm kết quả 24 giờ khi data chờ đủ ít để có thể hết trong dataDays ngày,
    -- và chỉ đếm tới mức đủ quyết định (đếm kết quả đọc heap từng dòng: 40 chiến dịch nguội ~5,7 giây, đo 08/12/2026).
    SELECT count(*) INTO v_pending FROM (
      SELECT 1 FROM public.auto_campaign_input_data d
       WHERE d.campaign_id = r.id AND d.status = 'chờ xử lý' AND coalesce(d.is_delete, false) = false
       LIMIT 3001) x;
    v_sent := NULL; v_days := NULL;
    IF v_pending BETWEEN 1 AND 3000 THEN
      v_cap := greatest(ceil(v_pending::numeric / v_data_days)::integer + 1, 21);
      SELECT count(*) INTO v_sent FROM (
        SELECT 1 FROM public.auto_campaign_details d
         WHERE d.campaign_id = r.id AND d.is_delete = false AND d.status = 'thành công' AND d.created_at > p_now - interval '24 hours'
         LIMIT v_cap) x;
      v_days := CASE WHEN v_sent >= 20 THEN round(v_pending::numeric / v_sent, 1) END;
    END IF;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('campaignId', r.id, 'name', private.ai_core_mask(r.name, 120), 'actionId', r.action_id,
                'status', r.status, 'pendingData', CASE WHEN v_pending > 3000 THEN '>3000' ELSE v_pending::text END,
                'sentLast24h', v_sent, 'sentCounted', v_sent IS NOT NULL, 'sentAtLeast', v_sent = v_cap, 'daysOfDataLeft', v_days,
                'endDate', (r.schedule_end_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date));
    IF v_days IS NOT NULL AND v_pending > 0 AND v_sent::numeric * v_data_days > v_pending
       AND coalesce(r.refresh_data, false) = false AND r.data_target_source_mode IS DISTINCT FROM 'data_group'
       AND coalesce(r.extra_settings -> 'repeatAfterCompletionEnabled', 'false'::jsonb) IS DISTINCT FROM 'true'::jsonb
       AND r.name NOT LIKE '[Quy trình]%' AND r.name NOT LIKE 'Up tin cho chiến dịch %'
       AND r.action_id IS DISTINCT FROM 'zalo_message_group_realtime' THEN
      v_items := v_items || jsonb_build_array(jsonb_build_object('kind', 'het_data', 'subject', 'campaign:' || r.id, 'campaignId', r.id,
                   'name', private.ai_core_mask(r.name, 120), 'pendingData', v_pending, 'sentLast24h', v_sent, 'sentAtLeast', v_sent = v_cap,
                   'daysOfDataLeft', v_days, 'daysAtMost', v_sent = v_cap));
    END IF;
  END LOOP;
  IF v_running > 0 THEN
    FOR v_pkg IN
      SELECT op.id, op.product_name, (op.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS expires_on
        FROM public.org_organization_product op
       WHERE op.organization_id = p_organization_id AND op.is_deleted IS NOT TRUE
         AND op.expiration_date > p_now AND (op.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= v_today + v_pkg_days
       ORDER BY op.expiration_date LIMIT 5
    LOOP
      SELECT EXISTS (SELECT 1 FROM public.auto_notifications n WHERE n.staff_id = p_staff_id AND n.event_type = 'package.expiring'
                       AND n.deliver_after > p_now - interval '3 days') INTO v_notice;
      v_items := v_items || jsonb_build_array(jsonb_build_object('kind', 'goi_sap_het', 'subject', 'package:' || v_pkg.id,
                   'product', v_pkg.product_name, 'expiresOn', v_pkg.expires_on, 'daysLeft', v_pkg.expires_on - v_today,
                   'runningCampaigns', v_running, 'packageNoticeSentLast3Days', v_notice));
    END LOOP;
  END IF;
  RETURN jsonb_build_object('campaigns', v_rows, 'items', v_items, 'thresholds', jsonb_build_object('dataDays', v_data_days, 'packageDays', v_pkg_days),
           'serverTime', p_now);
END
$fn$;

-- Mốc so sánh của một chiến dịch: kết quả theo ngày 14 ngày, cộng các mốc đã ghi trong trí nhớ.
CREATE FUNCTION private.ai_core_baseline(p_staff_id bigint, p_campaign_id bigint, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_days jsonb; v_memory jsonb; v_name text;
BEGIN
  SELECT cp.name INTO v_name FROM public.auto_campaigns cp WHERE cp.id = p_campaign_id AND cp.staff_id = p_staff_id AND cp.is_delete IS NOT TRUE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'campaign_not_found'); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'success', ok, 'failed', bad, 'other', other) ORDER BY day), '[]'::jsonb) INTO v_days
    FROM (SELECT (d.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
                 count(*) FILTER (WHERE d.status = 'thành công') AS ok,
                 count(*) FILTER (WHERE d.status = 'thất bại') AS bad,
                 count(*) FILTER (WHERE d.status NOT IN ('thành công', 'thất bại')) AS other
            FROM (SELECT d.status, d.created_at FROM public.auto_campaign_details d
                   WHERE d.campaign_id = p_campaign_id AND d.is_delete = false AND d.created_at > p_now - interval '14 days'
                   LIMIT 50000) d
           GROUP BY 1) t;
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'content', m.content, 'updatedAt', m.updated_at) ORDER BY m.updated_at DESC), '[]'::jsonb)
    INTO v_memory FROM private.ai_core_memory m
   WHERE m.staff_id = p_staff_id AND (m.key LIKE 'moc:campaign:' || p_campaign_id || '%' OR m.key LIKE 'moc:%') ;
  RETURN jsonb_build_object('ok', true, 'campaignId', p_campaign_id, 'name', private.ai_core_mask(v_name, 120), 'days', v_days,
           'savedBaselines', v_memory, 'serverTime', p_now);
END
$fn$;

-- Phiếu đã gửi 14 ngày (của AI và tin Trợ lý aka viết sẵn), kèm đã đọc / đã bấm / đã tắt loại.
CREATE FUNCTION private.ai_core_notices_recent(p_staff_id bigint, p_days integer, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_ai jsonb; v_rule jsonb; v_muted jsonb; v_since timestamptz := p_now - make_interval(days => greatest(1, least(14, coalesce(p_days, 14))));
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('noticeId', n.id, 'code', n.code, 'title', n.title, 'subject', n.subject_key,
           'campaignId', n.campaign_id, 'accountId', n.account_id, 'status', n.status, 'reason', n.reason, 'createdAt', n.created_at,
           'sentAt', n.sent_at, 'readAt', an.read_at,
           'clicked', EXISTS (SELECT 1 FROM public.auto_notification_events e WHERE e.notification_id = n.notification_id
                                AND e.event IN ('action_click', 'push_open', 'toast_click'))) ORDER BY n.created_at DESC), '[]'::jsonb) INTO v_ai
    FROM (SELECT * FROM private.ai_core_notices n WHERE n.staff_id = p_staff_id AND n.created_at > v_since AND n.status <> 'tu_choi'
           ORDER BY n.created_at DESC LIMIT 40) n
    LEFT JOIN public.auto_notifications an ON an.id = n.notification_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('notificationId', an.id, 'eventType', an.event_type, 'title', an.app_title,
           'codes', an.payload -> 'codes', 'sentAt', an.deliver_after, 'readAt', an.read_at) ORDER BY an.deliver_after DESC), '[]'::jsonb) INTO v_rule
    FROM (SELECT * FROM public.auto_notifications an
           WHERE an.staff_id = p_staff_id AND an.event_type IN ('assistant.proactive', 'package.expiring', 'campaign.status_changed', 'account.status_changed')
             AND an.deliver_after > v_since AND coalesce(an.payload ->> 'aiCore', 'false') <> 'true'
           ORDER BY an.deliver_after DESC LIMIT 30) an;
  SELECT coalesce(jsonb_agg(p.code ORDER BY p.code), '[]'::jsonb) INTO v_muted
    FROM private.auto_assistant_signal_prefs p WHERE p.staff_id = p_staff_id AND p.mode = 'off';
  RETURN jsonb_build_object('aiNotices', v_ai, 'otherNotices', v_rule, 'mutedCodes', v_muted, 'serverTime', p_now);
END
$fn$;

-- akaChat: người nhận nhắn cuối, chưa được trả lời, 30 phút tới 7 ngày (chỉ tổ chức đã cho phép). Tên / số đã che.
CREATE FUNCTION private.ai_core_chat_waiting(p_staff_id bigint, p_organization_id bigint, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v jsonb;
BEGIN
  IF NOT private.ai_core_chat_allowed(p_organization_id, private.ai_core_config()) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'akachat_not_allowed');
  END IF;
  WITH accs AS MATERIALIZED (
    SELECT o.id AS ao_id, a.id AS account_id, a.name AS account_name
      FROM public.chat_zalo_account_organization o
      JOIN public.auto_accounts a ON a.id = o.auto_account_id AND a.organization_id = o.organization_id
     WHERE a.staff_id = p_staff_id AND o.organization_id = p_organization_id AND o.is_active IS NOT FALSE AND a.is_delete IS NOT TRUE
  ), conv AS MATERIALIZED (
    SELECT accs.account_id, accs.account_name, cv.*
      FROM accs
     CROSS JOIN LATERAL (SELECT cv.* FROM public.chat_zalo_conversation cv
                          WHERE cv.chat_zalo_account_organization_id = accs.ao_id
                          ORDER BY cv.last_activity_at DESC NULLS LAST LIMIT 300) cv
     WHERE cv.is_hidden IS NOT TRUE AND cv.last_incoming_at > p_now - interval '7 days' AND cv.last_incoming_at < p_now - interval '30 minutes'
       AND (cv.last_outgoing_at IS NULL OR cv.last_outgoing_at < cv.last_incoming_at)
       AND NOT EXISTS (SELECT 1 FROM public.chat_zalo_account_conversation cac
                        WHERE cac.id = cv.chat_zalo_account_conversation_id AND cac.conversation_type = 'group')
     ORDER BY cv.last_incoming_at DESC LIMIT 40
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('label', 'Người nhận #' || row_number, 'conversationId', public_id::text,
           'chatConversationId', id, 'accountId', account_id, 'accountName', private.ai_core_mask(account_name, 80),
           'waitingMinutes', floor(extract(epoch FROM p_now - last_incoming_at) / 60)::integer, 'unhandled', unhandled_incoming_count,
           'lastMessage', last_text, 'lastMessageKind', reply_kind) ORDER BY last_incoming_at DESC), '[]'::jsonb) INTO v
    FROM (SELECT conv.*, row_number() OVER (ORDER BY conv.last_incoming_at DESC) AS row_number,
                 private.ai_core_mask(m.content_text, 300) AS last_text,
                 CASE WHEN m.message_type IS NOT NULL THEN private.aka_agent_reply_kind(m.message_type, m.content_text) END AS reply_kind
            FROM conv
            LEFT JOIN LATERAL (SELECT m.message_type, m.content_text FROM public.chat_zalo_message m
                                WHERE m.organization_id = p_organization_id AND m.chat_zalo_conversation_id = conv.id AND NOT m.is_self
                                ORDER BY m.zalo_sent_at DESC, m.id DESC LIMIT 1) m ON true) t;
  RETURN jsonb_build_object('ok', true, 'waiting', v, 'serverTime', p_now);
END
$fn$;

CREATE FUNCTION private.ai_core_chat_read(p_staff_id bigint, p_organization_id bigint, p_conversation text, p_limit integer, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_conv bigint; v jsonb;
BEGIN
  IF NOT private.ai_core_chat_allowed(p_organization_id, private.ai_core_config()) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'akachat_not_allowed');
  END IF;
  IF coalesce(p_conversation, '') !~ '^[0-9a-fA-F-]{36}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_conversation'); END IF;
  SELECT cv.id INTO v_conv FROM public.chat_zalo_conversation cv
    JOIN public.chat_zalo_account_organization o ON o.id = cv.chat_zalo_account_organization_id
    JOIN public.auto_accounts a ON a.id = o.auto_account_id AND a.organization_id = o.organization_id
   WHERE cv.public_id = p_conversation::uuid AND cv.organization_id = p_organization_id AND a.staff_id = p_staff_id AND a.is_delete IS NOT TRUE;
  IF v_conv IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'conversation_not_found'); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('at', m.zalo_sent_at, 'fromShop', m.is_self, 'type', m.message_type,
           'text', private.ai_core_mask(m.content_text, 500)) ORDER BY m.zalo_sent_at, m.id), '[]'::jsonb) INTO v
    FROM (SELECT m.* FROM public.chat_zalo_message m WHERE m.organization_id = p_organization_id AND m.chat_zalo_conversation_id = v_conv
           ORDER BY m.zalo_sent_at DESC, m.id DESC LIMIT greatest(1, least(50, coalesce(p_limit, 30)))) m;
  RETURN jsonb_build_object('ok', true, 'messages', v, 'serverTime', p_now);
END
$fn$;

-- 7. Phiếu báo ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION private.ai_core_code_label(p_code text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT CASE p_code WHEN 'K1' THEN 'Việc đang kẹt' WHEN 'K2' THEN 'Dự báo' WHEN 'K3' THEN 'Gợi ý' WHEN 'K4' THEN 'Kết quả chiến dịch'
    WHEN 'K5' THEN 'Cơ hội bán hàng' WHEN 'K6' THEN 'Tin thị trường' WHEN 'K7' THEN 'Việc đã hẹn' WHEN 'K8' THEN 'Bất thường'
    WHEN 'K9' THEN 'Nhật báo' ELSE p_code END
$fn$;

CREATE FUNCTION private.ai_core_default_urgency(p_code text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT CASE WHEN p_code IN ('K1', 'K5', 'K8') THEN 'gap' WHEN p_code IN ('K3', 'K6') THEN 'khi_ranh' WHEN p_code = 'K9' THEN 'buoi_sang'
    ELSE 'trong_ngay' END
$fn$;

-- Lúc sớm nhất phiếu được gửi theo mức gấp (giờ Việt Nam): gấp ngay; trong ngày 08:00–20:00; khi rảnh 09:00–11:30 hoặc
-- 14:00–17:00; buổi sáng 07:00–09:30.
CREATE FUNCTION private.ai_core_send_after(p_urgency text, p_now timestamptz)
RETURNS timestamptz LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $fn$
DECLARE v_vn timestamp := p_now AT TIME ZONE 'Asia/Ho_Chi_Minh'; v_t time := v_vn::time; v_d date := v_vn::date;
BEGIN
  IF p_urgency = 'gap' THEN RETURN p_now; END IF;
  IF p_urgency = 'trong_ngay' THEN
    IF v_t >= '08:00' AND v_t < '20:00' THEN RETURN p_now; END IF;
    RETURN private.ai_core_at(CASE WHEN v_t < '08:00' THEN v_d ELSE v_d + 1 END, '08:00');
  END IF;
  IF p_urgency = 'khi_ranh' THEN
    IF (v_t >= '09:00' AND v_t < '11:30') OR (v_t >= '14:00' AND v_t < '17:00') THEN RETURN p_now; END IF;
    IF v_t < '09:00' THEN RETURN private.ai_core_at(v_d, '09:00'); END IF;
    IF v_t < '14:00' THEN RETURN private.ai_core_at(v_d, '14:00'); END IF;
    RETURN private.ai_core_at(v_d + 1, '09:00');
  END IF;
  -- buoi_sang
  IF v_t >= '07:00' AND v_t < '09:30' THEN RETURN p_now; END IF;
  RETURN private.ai_core_at(CASE WHEN v_t < '07:00' THEN v_d ELSE v_d + 1 END, '07:00');
END
$fn$;

-- Số trong chữ (bỏ dấu chấm / phẩy ngăn cách và số 0 đứng đầu: "03:55" và "3:55", "09/12" và "9/12" là cùng số).
CREATE FUNCTION private.ai_core_numbers(p text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT coalesce(array_agg(DISTINCT coalesce(nullif(ltrim(regexp_replace(m[1], '[.,]', '', 'g'), '0'), ''), '0')), '{}'::text[])
    FROM regexp_matches(coalesce(p, ''), '([0-9]+(?:[.,][0-9]+)*)', 'g') AS m
$fn$;

-- Kiểm một phiếu. Trả {ok, errors:[{field, code, message}], notice: bản đã chuẩn hoá}.
CREATE FUNCTION private.ai_core_notice_validate(j private.ai_core_jobs, p jsonb, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  v_errors jsonb := '[]'::jsonb; v_code text; v_title text; v_body text; v_urgency text; v_campaign bigint; v_account bigint;
  v_evidence jsonb := '[]'::jsonb; v_actions jsonb := '[]'::jsonb; a jsonb; v_kind text; v_label text; v_cid bigint; v_aid bigint;
  v_ids jsonb; v_subject text; v_text text; v_ev_text text; v_missing text[]; v_platform text; v_conv text; v_chat bigint;
  v_today date := (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date; x text; c jsonb := private.ai_core_config();
BEGIN
  p := coalesce(p, '{}'::jsonb);
  IF jsonb_typeof(p) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'errors', jsonb_build_array(jsonb_build_object('field', 'notice', 'code', 'invalid', 'message', 'Phiếu phải là một object')));
  END IF;
  v_code := upper(coalesce(p ->> 'code', ''));
  IF v_code NOT IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9') THEN
    v_errors := v_errors || jsonb_build_object('field', 'code', 'code', 'invalid', 'message', 'Loại phiếu phải là K1..K9');
  END IF;
  v_title := btrim(regexp_replace(coalesce(p ->> 'title', ''), '\s+', ' ', 'g'));
  v_body := btrim(regexp_replace(regexp_replace(coalesce(p ->> 'body', ''), '[ \t]+', ' ', 'g'), '\n{3,}', E'\n\n', 'g'));
  IF length(v_title) < 4 OR length(v_title) > 60 THEN
    v_errors := v_errors || jsonb_build_object('field', 'title', 'code', 'length', 'message', 'Tiêu đề 4–60 ký tự');
  END IF;
  IF length(v_body) < 10 OR length(v_body) > 700 THEN
    v_errors := v_errors || jsonb_build_object('field', 'body', 'code', 'length', 'message', 'Thân 10–700 ký tự');
  END IF;
  v_urgency := coalesce(nullif(p ->> 'urgency', ''), private.ai_core_default_urgency(v_code));
  IF v_urgency NOT IN ('gap', 'trong_ngay', 'khi_ranh', 'buoi_sang') THEN
    v_errors := v_errors || jsonb_build_object('field', 'urgency', 'code', 'invalid', 'message', 'Mức gấp: gap | trong_ngay | khi_ranh | buoi_sang');
  END IF;
  -- Bằng chứng: 1–8 dòng chữ.
  IF jsonb_typeof(p -> 'evidence') = 'array' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(left(btrim(e #>> '{}'), 300))), '[]'::jsonb) INTO v_evidence
      FROM jsonb_array_elements(p -> 'evidence') e WHERE jsonb_typeof(e) = 'string' AND btrim(e #>> '{}') <> '';
  END IF;
  IF jsonb_array_length(v_evidence) < 1 OR jsonb_array_length(v_evidence) > 8 THEN
    v_errors := v_errors || jsonb_build_object('field', 'evidence', 'code', 'count', 'message', 'Bằng chứng 1–8 dòng');
  END IF;
  -- Chiến dịch / tài khoản phiếu nói tới phải là của khách này.
  IF coalesce(p ->> 'campaignId', '') <> '' THEN
    IF (p ->> 'campaignId') !~ '^[1-9][0-9]{0,17}$' OR NOT EXISTS (SELECT 1 FROM public.auto_campaigns cp WHERE cp.id = (p ->> 'campaignId')::bigint
                                                                     AND cp.staff_id = j.staff_id AND cp.is_delete IS NOT TRUE) THEN
      v_errors := v_errors || jsonb_build_object('field', 'campaignId', 'code', 'not_owned', 'message', 'Chiến dịch không thuộc khách của việc này');
    ELSE v_campaign := (p ->> 'campaignId')::bigint;
    END IF;
  END IF;
  IF coalesce(p ->> 'accountId', '') <> '' THEN
    IF (p ->> 'accountId') !~ '^[1-9][0-9]{0,17}$' OR NOT EXISTS (SELECT 1 FROM public.auto_accounts a WHERE a.id = (p ->> 'accountId')::bigint
                                                                    AND a.staff_id = j.staff_id AND a.is_delete IS NOT TRUE) THEN
      v_errors := v_errors || jsonb_build_object('field', 'accountId', 'code', 'not_owned', 'message', 'Tài khoản không thuộc khách của việc này');
    ELSE v_account := (p ->> 'accountId')::bigint;
    END IF;
  END IF;
  IF v_code IN ('K1') AND v_campaign IS NULL AND v_account IS NULL THEN
    v_errors := v_errors || jsonb_build_object('field', 'campaignId', 'code', 'required', 'message', 'K1 phải nêu chiến dịch hoặc tài khoản');
  END IF;
  IF v_code IN ('K4') AND v_campaign IS NULL THEN
    v_errors := v_errors || jsonb_build_object('field', 'campaignId', 'code', 'required', 'message', 'K4 phải nêu chiến dịch');
  END IF;
  -- Nút: tối đa 2, loại trong danh sách app hiển thị được, đối tượng của khách này.
  IF p ? 'actions' AND jsonb_typeof(p -> 'actions') <> 'array' THEN
    v_errors := v_errors || jsonb_build_object('field', 'actions', 'code', 'invalid', 'message', 'actions phải là mảng');
  ELSIF jsonb_array_length(coalesce(p -> 'actions', '[]'::jsonb)) > 2 THEN
    v_errors := v_errors || jsonb_build_object('field', 'actions', 'code', 'count', 'message', 'Tối đa 2 nút');
  ELSE
    FOR a IN SELECT * FROM jsonb_array_elements(coalesce(p -> 'actions', '[]'::jsonb)) LOOP
      v_kind := a ->> 'kind';
      v_label := btrim(coalesce(a ->> 'label', ''));
      v_cid := CASE WHEN (a ->> 'campaignId') ~ '^[1-9][0-9]{0,17}$' THEN (a ->> 'campaignId')::bigint ELSE coalesce(v_campaign, j.campaign_id) END;
      v_aid := CASE WHEN (a ->> 'accountId') ~ '^[1-9][0-9]{0,17}$' THEN (a ->> 'accountId')::bigint ELSE coalesce(v_account, j.account_id) END;
      IF v_kind IN ('resume_campaign', 'open_campaign', 'add_data') THEN
        IF v_cid IS NULL OR NOT EXISTS (SELECT 1 FROM public.auto_campaigns cp WHERE cp.id = v_cid AND cp.staff_id = j.staff_id AND cp.is_delete IS NOT TRUE) THEN
          v_errors := v_errors || jsonb_build_object('field', 'actions', 'code', 'not_owned', 'message', format('Nút %s cần chiến dịch của khách này', v_kind));
          CONTINUE;
        END IF;
        v_actions := v_actions || jsonb_build_array(jsonb_build_object('kind', v_kind,
          'label', coalesce(nullif(left(v_label, 40), ''), CASE v_kind WHEN 'resume_campaign' THEN 'Chạy tiếp chiến dịch'
                                                                       WHEN 'open_campaign' THEN 'Mở chiến dịch' ELSE 'Thêm data' END),
          'campaignId', v_cid) || CASE WHEN v_kind = 'resume_campaign' THEN '{"confirm":true}'::jsonb ELSE '{}'::jsonb END);
      ELSIF v_kind = 'open_campaigns' THEN
        SELECT coalesce(jsonb_agg(cp.id ORDER BY cp.id), '[]'::jsonb) INTO v_ids FROM public.auto_campaigns cp
         WHERE cp.staff_id = j.staff_id AND cp.is_delete IS NOT TRUE
           AND cp.id IN (SELECT (x2 #>> '{}')::bigint FROM jsonb_array_elements(coalesce(a -> 'campaignIds', '[]'::jsonb)) x2
                          WHERE (x2 #>> '{}') ~ '^[1-9][0-9]{0,17}$' LIMIT 50);
        IF jsonb_array_length(v_ids) = 0 THEN
          v_errors := v_errors || jsonb_build_object('field', 'actions', 'code', 'not_owned', 'message', 'Nút open_campaigns cần danh sách chiến dịch của khách này');
          CONTINUE;
        END IF;
        v_actions := v_actions || jsonb_build_array(jsonb_build_object('kind', v_kind, 'label', coalesce(nullif(left(v_label, 40), ''), 'Mở danh sách chiến dịch'),
          'campaignIds', v_ids));
      ELSIF v_kind = 'relogin_account' THEN
        SELECT a2.flatform_type INTO v_platform FROM public.auto_accounts a2 WHERE a2.id = v_aid AND a2.staff_id = j.staff_id AND a2.is_delete IS NOT TRUE;
        IF NOT FOUND THEN
          v_errors := v_errors || jsonb_build_object('field', 'actions', 'code', 'not_owned', 'message', 'Nút relogin_account cần tài khoản của khách này');
          CONTINUE;
        END IF;
        v_actions := v_actions || jsonb_build_array(jsonb_build_object('kind', v_kind, 'label', coalesce(nullif(left(v_label, 40), ''), 'Đăng nhập lại tài khoản'),
          'accountId', v_aid, 'platform', v_platform));
      ELSIF v_kind = 'open_notification_settings' THEN
        v_actions := v_actions || jsonb_build_array(jsonb_build_object('kind', v_kind, 'label', coalesce(nullif(left(v_label, 40), ''), 'Mở cài đặt thông báo')));
      ELSIF v_kind = 'open_chat' THEN
        v_conv := a ->> 'conversationId';
        v_chat := NULL;
        IF private.ai_core_chat_allowed(j.organization_id, c) AND coalesce(v_conv, '') ~ '^[0-9a-fA-F-]{36}$' THEN
          SELECT cv.id INTO v_chat FROM public.chat_zalo_conversation cv
            JOIN public.chat_zalo_account_organization o ON o.id = cv.chat_zalo_account_organization_id
            JOIN public.auto_accounts a3 ON a3.id = o.auto_account_id AND a3.organization_id = o.organization_id
           WHERE cv.public_id = v_conv::uuid AND cv.organization_id = j.organization_id AND a3.staff_id = j.staff_id;
        END IF;
        IF v_chat IS NULL THEN
          v_errors := v_errors || jsonb_build_object('field', 'actions', 'code', 'not_owned', 'message', 'Nút open_chat cần hội thoại akaChat của khách này');
          CONTINUE;
        END IF;
        v_actions := v_actions || jsonb_build_array(jsonb_build_object('kind', v_kind, 'label', coalesce(nullif(left(v_label, 40), ''), 'Trả lời khách'),
          'conversationId', lower(v_conv), 'chatConversationId', v_chat));
      ELSE
        v_errors := v_errors || jsonb_build_object('field', 'actions', 'code', 'invalid', 'message',
          'Loại nút không có: resume_campaign | open_campaign | open_campaigns | relogin_account | add_data | open_notification_settings | open_chat');
      END IF;
    END LOOP;
  END IF;
  -- Chữ cho khách: không dãy số dài (SĐT, UID), không email, không mã nội bộ (Z127, FB42, err_...). Tên trong ngoặc kép được bỏ qua
  -- khi tìm mã nội bộ (tên chiến dịch có thể có chữ số).
  v_text := v_title || E'\n' || v_body;
  IF v_text ~ '[0-9]{9,}' OR v_text ~ '(^|[^0-9.,])(\+84|0)[0-9]{2,3}[ .-][0-9]{3}[ .-][0-9]{3,4}($|[^0-9])'
     OR v_text ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' THEN
    v_errors := v_errors || jsonb_build_object('field', 'body', 'code', 'recipient_data', 'message', 'Không ghi số điện thoại, mã người nhận, email trong phiếu');
  END IF;
  IF regexp_replace(v_text, '"[^"]*"|“[^”]*”', '', 'g') ~ '(^|[^A-Za-z0-9_])([A-Z]{1,4}[0-9]{2,3})($|[^A-Za-z0-9_])'
     OR v_text ~* 'err_[a-z0-9_]+' THEN
    v_errors := v_errors || jsonb_build_object('field', 'body', 'code', 'internal_code', 'message', 'Không ghi mã lỗi nội bộ (ví dụ Z127, FB42, err_...)');
  END IF;
  -- Gọi khách "anh / chị" ít nhất một lần (văn bản nhiệm vụ: xưng em, gọi anh / chị); không gọi "quý khách", "bạn".
  IF v_body !~* 'anh ?/ ?chị|anh chị' THEN
    v_errors := v_errors || jsonb_build_object('field', 'body', 'code', 'no_address', 'message', 'Thân phiếu phải gọi khách "anh / chị" ít nhất một lần');
  END IF;
  IF v_text ~* 'quý khách' THEN
    v_errors := v_errors || jsonb_build_object('field', 'body', 'code', 'address', 'message', 'Gọi khách là "anh / chị", không gọi "quý khách"');
  END IF;
  -- Mỗi con số trong phiếu (ngoài tên trong ngoặc kép) phải có trong bằng chứng.
  SELECT string_agg(e #>> '{}', E'\n') INTO v_ev_text FROM jsonb_array_elements(v_evidence) e;
  SELECT array_agg(x2) INTO v_missing FROM unnest(private.ai_core_numbers(regexp_replace(v_text, '"[^"]*"|“[^”]*”', '', 'g'))) x2
   WHERE NOT (x2 = ANY (private.ai_core_numbers(v_ev_text)));
  IF v_missing IS NOT NULL THEN
    v_errors := v_errors || jsonb_build_object('field', 'evidence', 'code', 'number_without_evidence',
      'message', 'Số chưa có trong bằng chứng: ' || array_to_string(v_missing[1:8], ', ')
                 || '. Thêm số đó vào bằng chứng; số thuộc tên chiến dịch / tài khoản thì đặt cả tên trong ngoặc kép.');
  END IF;
  -- Trùng / đã tắt / nhật báo một lần mỗi ngày.
  v_subject := CASE WHEN v_code = 'K9' THEN 'ngay:' || v_today
                    WHEN v_campaign IS NOT NULL THEN 'campaign:' || v_campaign
                    WHEN v_account IS NOT NULL THEN 'account:' || v_account
                    ELSE 'staff' END;
  IF v_code <> '' AND EXISTS (SELECT 1 FROM private.ai_core_notices n WHERE n.staff_id = j.staff_id AND n.code = v_code AND n.subject_key = v_subject
                                AND n.status IN ('cho_gui', 'da_gui', 'shadow') AND n.created_at > p_now - interval '24 hours') THEN
    v_errors := v_errors || jsonb_build_object('field', 'code', 'code', 'duplicate_24h', 'message', 'Đã có phiếu cùng loại về đúng chuyện này trong 24 giờ');
  END IF;
  IF EXISTS (SELECT 1 FROM private.auto_assistant_signal_prefs pr WHERE pr.staff_id = j.staff_id AND pr.code = v_code AND pr.mode = 'off') THEN
    v_errors := v_errors || jsonb_build_object('field', 'code', 'code', 'muted', 'message', 'Khách đã bấm "Đừng báo loại này" với loại phiếu này');
  END IF;
  IF (SELECT count(*) FROM private.ai_core_notices n WHERE n.job_id = j.id AND n.status <> 'tu_choi') >= 3 THEN
    v_errors := v_errors || jsonb_build_object('field', 'notice', 'code', 'job_limit', 'message', 'Mỗi việc nộp tối đa 3 phiếu');
  END IF;
  RETURN jsonb_build_object('ok', jsonb_array_length(v_errors) = 0, 'errors', v_errors,
           'notice', jsonb_build_object('code', v_code, 'title', v_title, 'body', v_body, 'urgency', v_urgency, 'campaignId', v_campaign,
             'accountId', v_account, 'subject', v_subject, 'evidence', v_evidence, 'actions', v_actions,
             'sendAfter', CASE WHEN v_urgency IN ('gap', 'trong_ngay', 'khi_ranh', 'buoi_sang') THEN private.ai_core_send_after(v_urgency, p_now) END));
END
$fn$;

-- Dựng một thông báo assistant.proactive từ phiếu (cùng khuôn tin Trợ lý aka chủ động V697) và hàng đẩy iPhone.
CREATE FUNCTION private.ai_core_emit(p_notice_id bigint, p_push boolean, p_now timestamptz)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  n private.ai_core_notices%ROWTYPE; v_id bigint; v_level text; v_severity text; v_live boolean; v_allowed boolean;
  es public.auto_email_notification_settings%ROWTYPE; v_cap integer; v_recent integer; v_pushed boolean := false;
BEGIN
  SELECT * INTO n FROM private.ai_core_notices WHERE id = p_notice_id FOR UPDATE;
  IF NOT FOUND OR n.status <> 'cho_gui' THEN RETURN NULL; END IF;
  v_level := CASE n.urgency WHEN 'gap' THEN 'time-sensitive' WHEN 'khi_ranh' THEN 'passive' ELSE 'active' END;
  v_severity := CASE WHEN n.code IN ('K1', 'K8') THEN 'critical' WHEN n.code IN ('K2', 'K5', 'K7') THEN 'warning' ELSE 'info' END;
  INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, severity, campaign_id, account_id, entity_key,
      occurred_at, deliver_after, dedupe_key, payload, content_status, app_title, app_body, email_subject, content_snapshot, template_version)
  VALUES (n.organization_id, n.staff_id, 'assistant.proactive', v_severity, n.campaign_id, n.account_id, 'aicore:' || n.id, p_now, p_now,
      'aicore:' || n.id,
      jsonb_build_object('proactive', true, 'aiCore', true, 'kind', 'new', 'noticeId', n.id, 'jobId', n.job_id, 'codes', jsonb_build_array(n.code),
                         'level', v_level, 'group', 'todo', 'category', 'aka.proactive.' || coalesce(n.actions -> 0 ->> 'kind', 'none'),
                         'actions', n.actions),
      'ready', n.title, n.body, left('[akaBiz] ' || n.title, 300),
      jsonb_build_object('kind', 'assistant', 'headline', n.title, 'proactive', true, 'aiCore', true, 'code', n.code, 'level', v_level,
        'actions', n.actions, 'items', '[]'::jsonb,
        'sections', jsonb_build_array(jsonb_build_object('title', private.ai_core_code_label(n.code),
          'tone', CASE WHEN n.code IN ('K1', 'K8') THEN 'issue' WHEN n.code = 'K4' THEN 'result' ELSE 'info' END, 'note', n.body))), 1)
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    UPDATE private.ai_core_notices SET status = 'bo', reason = 'trung_thong_bao', updated_at = p_now WHERE id = n.id;
    RETURN NULL;
  END IF;

  SELECT st.is_active IS TRUE AND st.deleted_at IS NULL AND public.aka_agent_app_access_staff_allowed(st.id, 'akaAgent')
    INTO v_allowed FROM public.org_staff st WHERE st.id = n.staff_id;
  SELECT * INTO es FROM public.auto_email_notification_settings WHERE staff_id = n.staff_id AND is_delete IS NOT TRUE;
  IF FOUND AND coalesce(v_allowed, false) AND p_push AND es.push_enabled THEN
    v_live := private.aka_agent_notification_setting('notifications.delivery_mode', 'dry_run') = 'live';
    v_cap := coalesce(es.hourly_push_cap, private.aka_agent_notification_int_setting('notifications.push.hourly_cap', 60));
    SELECT count(*) INTO v_recent FROM public.auto_notification_deliveries d
     WHERE d.staff_id = n.staff_id AND d.channel = 'push' AND d.created_at > p_now - interval '1 hour'
       AND d.status IN ('pending', 'sending', 'retrying', 'sent');
    INSERT INTO public.auto_notification_deliveries (notification_id, staff_id, channel, provider, destination, device_id, status, last_error_code)
    SELECT v_id, n.staff_id, 'push', 'apns', 'device:' || dv.id, dv.id,
           CASE WHEN NOT v_live OR v_recent >= v_cap THEN 'skipped' ELSE 'pending' END,
           CASE WHEN NOT v_live THEN 'dry_run' WHEN v_recent >= v_cap THEN 'hourly_cap' END
      FROM public.auto_notification_devices dv
      JOIN public.auto_control_sessions cs ON cs.id = dv.control_session_id
     WHERE dv.staff_id = n.staff_id AND dv.is_active AND dv.is_enabled AND dv.push_token IS NOT NULL
       AND cs.staff_id = n.staff_id AND cs.revoked_at IS NULL AND cs.expires_at > p_now
     ORDER BY dv.id LIMIT 10
    ON CONFLICT (notification_id, channel, destination) DO NOTHING;
    v_pushed := FOUND;
  END IF;
  PERFORM private.aka_agent_notification_refresh_channel_state(v_id, 'email');
  PERFORM private.aka_agent_notification_refresh_channel_state(v_id, 'push');
  UPDATE private.ai_core_notices SET status = 'da_gui', sent_at = p_now, notification_id = v_id, pushed = v_pushed, updated_at = p_now
   WHERE id = n.id;
  INSERT INTO private.auto_assistant_signal_prefs (staff_id, code, sent_count, updated_at) VALUES (n.staff_id, n.code, 1, p_now)
  ON CONFLICT (staff_id, code) DO UPDATE SET sent_count = private.auto_assistant_signal_prefs.sent_count + 1, updated_at = p_now;
  RETURN v_id;
END
$fn$;

-- Bộ gửi: phiếu tới giờ → kiểm lại (chế độ, nhóm, hộp Trợ lý aka, khách tắt loại, việc đã tự hết), giờ yên lặng, trần mỗi ngày.
CREATE FUNCTION private.ai_core_dispatch(p_now timestamptz, c jsonb, p_budget interval)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  r record; v_start timestamptz := clock_timestamp(); v_sent integer := 0; v_held integer := 0; v_dropped integer := 0; v_reason text;
  v_today integer; v_cap integer; v_quiet boolean := private.aka_agent_proactive_quiet(p_now, c);
  v_day_start timestamptz := private.ai_core_at((p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, '00:00'); v_sig jsonb;
BEGIN
  -- Quá hạn: chưa gửi được sau 12 giờ kể từ lúc được phép gửi.
  UPDATE private.ai_core_notices SET status = 'bo', reason = 'qua_han', updated_at = p_now
   WHERE status = 'cho_gui' AND send_after < p_now - interval '12 hours';
  GET DIAGNOSTICS v_dropped = ROW_COUNT;
  IF v_quiet THEN RETURN jsonb_build_object('quiet', true, 'dropped', v_dropped); END IF;
  FOR r IN
    SELECT n.*, j.kind AS job_kind, j.payload AS job_payload
      FROM private.ai_core_notices n JOIN private.ai_core_jobs j ON j.id = n.job_id
     WHERE n.status = 'cho_gui' AND n.send_after <= p_now
     ORDER BY array_position(ARRAY['gap', 'trong_ngay', 'buoi_sang', 'khi_ranh'], n.urgency), n.send_after, n.id
     LIMIT 200
  LOOP
    EXIT WHEN clock_timestamp() - v_start > p_budget;
    v_reason := NULL;
    IF c ->> 'mode' = 'shadow' THEN
      UPDATE private.ai_core_notices SET status = 'shadow', reason = 'che_do_thu', updated_at = p_now WHERE id = r.id;
      v_held := v_held + 1;
      CONTINUE;
    END IF;
    IF NOT private.ai_core_in_audience(r.staff_id, r.organization_id, c) THEN v_reason := 'ngoai_nhom';
    ELSIF NOT private.aka_agent_ai_assistant_notice_allowed(r.staff_id, r.organization_id) THEN v_reason := 'tat_hop_tro_ly';
    ELSIF EXISTS (SELECT 1 FROM private.auto_assistant_signal_prefs pr WHERE pr.staff_id = r.staff_id AND pr.code = r.code AND pr.mode = 'off') THEN
      v_reason := 'khach_tat';
    END IF;
    -- Việc kẹt đã tự hết trước lúc gửi (chiến dịch chạy lại, tài khoản đăng nhập lại).
    IF v_reason IS NULL AND r.code IN ('K1', 'K7') AND r.job_kind = 'viec_ket' THEN
      FOR v_sig IN SELECT * FROM jsonb_array_elements(coalesce(r.job_payload -> 'signals', '[]'::jsonb)) LOOP
        IF v_sig ->> 'code' = 'A1' AND (v_sig ->> 'campaignId')::bigint IS NOT DISTINCT FROM r.campaign_id AND r.campaign_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.auto_campaigns cp WHERE cp.id = r.campaign_id AND cp.status = 'tạm dừng' AND cp.is_delete IS NOT TRUE) THEN
          v_reason := 'da_tu_het';
        ELSIF v_sig ->> 'code' = 'A2' AND (v_sig ->> 'accountId')::bigint IS NOT DISTINCT FROM r.account_id AND r.account_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.auto_accounts a WHERE a.id = r.account_id AND a.login_status IN ('chưa đăng nhập', 'checkpoint')) THEN
          v_reason := 'da_tu_het';
        END IF;
      END LOOP;
    END IF;
    IF v_reason IS NOT NULL THEN
      UPDATE private.ai_core_notices SET status = 'bo', reason = v_reason, updated_at = p_now WHERE id = r.id;
      v_dropped := v_dropped + 1;
      CONTINUE;
    END IF;
    SELECT count(*) INTO v_today FROM private.ai_core_notices n WHERE n.staff_id = r.staff_id AND n.status = 'da_gui' AND n.sent_at >= v_day_start;
    v_cap := private.ai_core_int(c, 'dailyCap', 4, 1, 20);
    IF v_today >= v_cap + (CASE WHEN r.urgency = 'gap' THEN private.ai_core_int(c, 'urgentExtra', 2, 0, 10) ELSE 0 END) THEN
      UPDATE private.ai_core_notices SET status = 'bo', reason = 'tran_ngay', updated_at = p_now WHERE id = r.id;
      v_dropped := v_dropped + 1;
      CONTINUE;
    END IF;
    PERFORM private.ai_core_emit(r.id, coalesce(c ->> 'push', 'true') <> 'false' AND r.urgency IN ('gap', 'trong_ngay') AND v_today < v_cap, p_now);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN jsonb_build_object('quiet', false, 'sent', v_sent, 'shadow', v_held, 'dropped', v_dropped);
END
$fn$;

-- 8. Bộ sinh việc theo giờ ---------------------------------------------------------------------------------------------------
-- Xem hằng ngày (lần đầu gặp khách khi trí nhớ chưa có hồ sơ): mỗi khách có chiến dịch chạy trong 7 ngày một việc; chạy dần theo
-- con trỏ staff_id, mỗi lượt tối đa 300 người, trong 4 giờ sau dailyAt.
CREATE FUNCTION private.ai_core_produce_daily(p_now timestamptz, c jsonb, p_budget interval)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_vn timestamp := p_now AT TIME ZONE 'Asia/Ho_Chi_Minh'; v_day date := v_vn::date; v_at time := private.ai_core_time(c, 'dailyAt', '06:30');
  v_key text; v_state jsonb; v_cursor bigint; r record; v_n integer := 0; v_start timestamptz := clock_timestamp(); v_org bigint;
  v_kind text; v_last bigint;
BEGIN
  IF NOT private.ai_core_producer(c, 'xem_ngay') OR v_vn::time < v_at OR v_vn::time >= v_at + interval '4 hours' THEN RETURN 0; END IF;
  v_key := 'ngay:' || v_day;
  v_state := private.ai_core_state_get(v_key);
  IF coalesce(v_state ->> 'done', 'false') = 'true' THEN RETURN 0; END IF;
  v_cursor := coalesce((v_state ->> 'cursor')::bigint, 0);
  v_last := v_cursor;
  FOR r IN
    SELECT DISTINCT cp.staff_id FROM public.auto_campaigns cp
     WHERE cp.is_delete = false AND cp.staff_id > v_cursor AND cp.last_run_at > p_now - interval '7 days'
     ORDER BY cp.staff_id LIMIT 300
  LOOP
    EXIT WHEN clock_timestamp() - v_start > p_budget;
    v_last := r.staff_id;
    SELECT st.organization_id INTO v_org FROM public.org_staff st WHERE st.id = r.staff_id AND st.is_active IS TRUE AND st.deleted_at IS NULL;
    CONTINUE WHEN v_org IS NULL OR NOT private.ai_core_in_audience(r.staff_id, v_org, c);
    v_kind := CASE WHEN EXISTS (SELECT 1 FROM private.ai_core_memory m WHERE m.staff_id = r.staff_id AND m.key = 'ho_so') THEN 'xem_ngay' ELSE 'lan_dau' END;
    IF private.ai_core_enqueue('xu_ly', v_kind, r.staff_id, v_org, NULL, NULL, NULL, 3,
         jsonb_build_object('day', v_day, 'thuHai', extract(isodow FROM v_day) = 1), 'ngay:' || r.staff_id || ':' || v_day,
         p_now, private.ai_core_at(v_day, '23:59')) IS NOT NULL THEN
      v_n := v_n + 1;
    END IF;
  END LOOP;
  PERFORM private.ai_core_state_set(v_key, jsonb_build_object('cursor', v_last,
    'done', v_last = v_cursor OR NOT EXISTS (SELECT 1 FROM public.auto_campaigns cp WHERE cp.is_delete = false AND cp.staff_id > v_last
                                              AND cp.last_run_at > p_now - interval '7 days'),
    'jobs', coalesce((v_state ->> 'jobs')::integer, 0) + v_n));
  RETURN v_n;
END
$fn$;

-- Dự báo vượt ngưỡng: ba giờ một lượt trong 08:00–20:00, khách có chiến dịch chạy trong 24 giờ; mỗi mục một việc mỗi ngày.
CREATE FUNCTION private.ai_core_produce_forecast(p_now timestamptz, c jsonb, p_budget interval)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_vn timestamp := p_now AT TIME ZONE 'Asia/Ho_Chi_Minh'; v_day date := v_vn::date; v_key text; v_state jsonb; v_cursor bigint;
  r record; v_n integer := 0; v_start timestamptz := clock_timestamp(); v_org bigint; v_f jsonb; it jsonb; v_last bigint;
BEGIN
  IF NOT private.ai_core_producer(c, 'du_bao') OR v_vn::time < '08:00' OR v_vn::time >= '20:00' THEN RETURN 0; END IF;
  -- Ba giờ một lượt (08, 11, 14, 17): data chờ đổi chậm, AI vẫn tự gọi dự báo khi cần.
  v_key := 'dubao:' || v_day || 'T' || lpad((8 + ((extract(hour FROM v_vn)::integer - 8) / 3) * 3)::text, 2, '0');
  v_state := private.ai_core_state_get(v_key);
  IF coalesce(v_state ->> 'done', 'false') = 'true' THEN RETURN 0; END IF;
  v_cursor := coalesce((v_state ->> 'cursor')::bigint, 0);
  v_last := v_cursor;
  FOR r IN
    SELECT DISTINCT cp.staff_id FROM public.auto_campaigns cp
     WHERE cp.is_delete = false AND cp.staff_id > v_cursor AND cp.last_run_at > p_now - interval '24 hours'
     ORDER BY cp.staff_id LIMIT 200
  LOOP
    EXIT WHEN clock_timestamp() - v_start > p_budget;
    v_last := r.staff_id;
    SELECT st.organization_id INTO v_org FROM public.org_staff st WHERE st.id = r.staff_id AND st.is_active IS TRUE AND st.deleted_at IS NULL;
    CONTINUE WHEN v_org IS NULL OR NOT private.ai_core_in_audience(r.staff_id, v_org, c);
    v_f := private.ai_core_forecast(r.staff_id, v_org, p_now);
    FOR it IN SELECT * FROM jsonb_array_elements(coalesce(v_f -> 'items', '[]'::jsonb)) LOOP
      IF private.ai_core_enqueue('xu_ly', 'du_bao', r.staff_id, v_org, (it ->> 'campaignId')::bigint, NULL, NULL, 2,
           jsonb_build_object('forecast', it), 'dubao:' || r.staff_id || ':' || (it ->> 'kind') || ':' || (it ->> 'subject') || ':' || v_day,
           p_now, p_now + interval '12 hours') IS NOT NULL THEN
        v_n := v_n + 1;
      END IF;
    END LOOP;
  END LOOP;
  PERFORM private.ai_core_state_set(v_key, jsonb_build_object('cursor', v_last,
    'done', v_last = v_cursor OR NOT EXISTS (SELECT 1 FROM public.auto_campaigns cp WHERE cp.is_delete = false AND cp.staff_id > v_last
                                              AND cp.last_run_at > p_now - interval '24 hours'),
    'jobs', coalesce((v_state ->> 'jobs')::integer, 0) + v_n));
  RETURN v_n;
END
$fn$;

-- Việc cho Điều hành và Trinh sát; cảnh báo hệ thống khi Bộ xử lý ngừng hỏi việc hoặc việc gấp tồn.
CREATE FUNCTION private.ai_core_produce_ops(p_now timestamptz, c jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_vn timestamp := p_now AT TIME ZONE 'Asia/Ho_Chi_Minh'; v_day date := v_vn::date; v_n integer := 0; r record;
  v_oldest timestamptz; v_waiting integer; v_seen timestamptz; v_hour text := to_char(v_vn, 'YYYY-MM-DD"T"HH24');
BEGIN
  IF private.ai_core_producer(c, 'suc_khoe') AND v_vn::time >= private.ai_core_time(c, 'healthAt', '07:00') THEN
    IF private.ai_core_enqueue('dieu_hanh', 'suc_khoe', NULL, NULL, NULL, NULL, NULL, 2, jsonb_build_object('day', v_day, 'hours', 24),
         'suckhoe:' || v_day, p_now, private.ai_core_at(v_day, '23:59')) IS NOT NULL THEN v_n := v_n + 1; END IF;
  END IF;
  IF private.ai_core_producer(c, 'danh_gia_tuan') AND extract(isodow FROM v_day) = 1
     AND v_vn::time >= private.ai_core_time(c, 'weeklyAt', '08:00') THEN
    IF private.ai_core_enqueue('dieu_hanh', 'danh_gia_tuan', NULL, NULL, NULL, NULL, NULL, 3, jsonb_build_object('weekOf', v_day, 'hours', 168),
         'tuan:' || to_char(v_day, 'IYYY-IW'), p_now, p_now + interval '2 days') IS NOT NULL THEN v_n := v_n + 1; END IF;
  END IF;
  IF private.ai_core_producer(c, 'chu_de') THEN
    FOR r IN
      SELECT t.* FROM private.ai_core_topics t
       WHERE t.is_active AND t.next_scan_at <= p_now
         AND (t.is_platform OR EXISTS (SELECT 1 FROM private.ai_core_topic_followers f WHERE f.topic_id = t.id AND f.renewed_at > p_now - interval '30 days'))
       ORDER BY t.next_scan_at LIMIT 20
    LOOP
      IF private.ai_core_enqueue('trinh_sat', 'tim_tin', NULL, NULL, NULL, NULL, r.id, CASE WHEN r.is_platform THEN 2 ELSE 3 END,
           jsonb_build_object('topic', r.name, 'region', r.region, 'question', r.last_question,
                              'since', coalesce(r.last_scan_at, p_now - interval '14 days'), 'platform', r.is_platform),
           'chude:' || r.id || ':' || v_hour, p_now, p_now + interval '12 hours') IS NOT NULL THEN v_n := v_n + 1; END IF;
      UPDATE private.ai_core_topics SET next_scan_at = p_now + make_interval(hours => r.scan_every_hours), updated_at = p_now WHERE id = r.id;
    END LOOP;
  END IF;
  -- Cảnh báo (07:00–21:00): việc gấp tồn quá 10 phút; Bộ xử lý không hỏi việc 15 phút khi có việc chờ.
  IF v_vn::time >= '07:00' AND v_vn::time < '21:00' THEN
    SELECT min(j.available_at), count(*) INTO v_oldest, v_waiting FROM private.ai_core_jobs j
     WHERE j.role = 'xu_ly' AND j.status = 'cho' AND j.priority = 1 AND j.available_at <= p_now;
    IF v_oldest IS NOT NULL AND v_oldest < p_now - interval '10 minutes' THEN
      IF private.ai_core_enqueue('dieu_hanh', 'suc_khoe', NULL, NULL, NULL, NULL, NULL, 1,
           jsonb_build_object('reason', 'viec_gap_ton', 'waiting', v_waiting, 'oldestMinutes', floor(extract(epoch FROM p_now - v_oldest) / 60), 'hours', 2),
           'canh:gap:' || v_hour, p_now, p_now + interval '2 hours') IS NOT NULL THEN v_n := v_n + 1; END IF;
    END IF;
    FOR r IN SELECT DISTINCT j.role FROM private.ai_core_jobs j WHERE j.status = 'cho' AND j.available_at <= p_now - interval '15 minutes' LOOP
      SELECT max(w.last_seen_at) INTO v_seen FROM private.ai_core_workers w WHERE w.role = r.role;
      IF v_seen IS NULL OR v_seen < p_now - interval '15 minutes' THEN
        INSERT INTO private.ai_core_reports (kind, source, content, data, dedupe_key, status)
        VALUES ('bao_quan_tri', 'he_thong',
                format('Vai %s không hỏi việc từ %s, đang có việc chờ quá 15 phút.',
                       CASE r.role WHEN 'xu_ly' THEN 'Bộ xử lý' WHEN 'trinh_sat' THEN 'Trinh sát thị trường' ELSE 'Điều hành' END,
                       coalesce(to_char(v_seen AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM'), 'chưa bao giờ')),
                jsonb_build_object('role', r.role, 'lastSeenAt', v_seen), 'may:' || r.role || ':' || v_hour, 'moi')
        ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
      END IF;
    END LOOP;
  END IF;
  RETURN v_n;
END
$fn$;

-- 9. Job mỗi phút -------------------------------------------------------------------------------------------------------------
CREATE FUNCTION private.ai_core_tick(p_now timestamptz DEFAULT clock_timestamp())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '50s' AS $fn$
DECLARE c jsonb := private.ai_core_config(); v_start timestamptz := clock_timestamp(); v_out jsonb := '{}'::jsonb; v_n integer; r record;
  v_max integer;
BEGIN
  IF NOT private.ai_core_active(c) THEN RETURN jsonb_build_object('mode', coalesce(c ->> 'mode', 'off')); END IF;
  IF NOT pg_try_advisory_xact_lock(hashtext('aka_agent_ai_core_tick')) THEN RETURN jsonb_build_object('skipped', 'locked'); END IF;
  v_max := private.ai_core_int(c, 'maxAttempts', 3, 1, 10);

  -- a. Lease hết hạn: trả về hàng (hoặc bỏ sau maxAttempts lần).
  UPDATE private.ai_core_jobs
     SET status = CASE WHEN attempts >= v_max THEN 'bo' ELSE 'cho' END,
         note = CASE WHEN attempts >= v_max THEN 'het_lease' ELSE note END,
         closed_at = CASE WHEN attempts >= v_max THEN p_now END,
         available_at = p_now + interval '30 seconds', claim_token = NULL, lease_until = NULL, updated_at = p_now
   WHERE status = 'dang_lam' AND lease_until < p_now;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('leaseExpired', v_n);
  -- b. Việc quá hạn chưa ai nhận.
  UPDATE private.ai_core_jobs SET status = 'het_han', closed_at = p_now, updated_at = p_now
   WHERE status = 'cho' AND expires_at < p_now;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('expired', v_n);
  -- c. Việc kẹt không ai nhận sau fallbackMinutes (hoặc bị bỏ): trả tín hiệu về Trợ lý aka chủ động (tin viết sẵn) để khách không mất tin.
  v_n := 0;
  FOR r IN
    SELECT j.id, j.payload FROM private.ai_core_jobs j
     WHERE j.kind = 'viec_ket' AND ((j.status = 'cho' AND j.created_at < p_now - make_interval(mins => private.ai_core_int(c, 'fallbackMinutes', 20, 5, 240)))
                                     OR (j.status IN ('bo', 'het_han') AND j.closed_at > p_now - interval '2 minutes' AND coalesce(j.note, '') <> 'chuyen_quy_tac'))
     LIMIT 200
  LOOP
    PERFORM set_config('aka.ai_core_release', 'on', true);
    UPDATE private.auto_assistant_signals s SET status = 'pending', reason = NULL, updated_at = p_now
     WHERE s.id IN (SELECT (x ->> 'signalId')::bigint FROM jsonb_array_elements(coalesce(r.payload -> 'signals', '[]'::jsonb)) x)
       AND s.status = 'shadow' AND s.reason = 'ai_core';
    PERFORM set_config('aka.ai_core_release', 'off', true);
    UPDATE private.ai_core_jobs SET status = CASE WHEN status = 'cho' THEN 'bo' ELSE status END, note = 'chuyen_quy_tac',
           closed_at = coalesce(closed_at, p_now), updated_at = p_now WHERE id = r.id;
    v_n := v_n + 1;
  END LOOP;
  v_out := v_out || jsonb_build_object('fallback', v_n);

  -- d. Bộ sinh việc (mỗi phần lỗi thì chỉ ghi cảnh báo).
  BEGIN v_out := v_out || jsonb_build_object('daily', private.ai_core_produce_daily(p_now, c, interval '6 seconds'));
  EXCEPTION WHEN others THEN RAISE WARNING 'ai_core_produce_daily: % %', SQLSTATE, SQLERRM; END;
  BEGIN v_out := v_out || jsonb_build_object('forecast', private.ai_core_produce_forecast(p_now, c, interval '6 seconds'));
  EXCEPTION WHEN others THEN RAISE WARNING 'ai_core_produce_forecast: % %', SQLSTATE, SQLERRM; END;
  BEGIN v_out := v_out || jsonb_build_object('ops', private.ai_core_produce_ops(p_now, c));
  EXCEPTION WHEN others THEN RAISE WARNING 'ai_core_produce_ops: % %', SQLSTATE, SQLERRM; END;

  -- e. Gửi phiếu.
  BEGIN v_out := v_out || jsonb_build_object('dispatch', private.ai_core_dispatch(p_now, c, interval '15 seconds'));
  EXCEPTION WHEN others THEN RAISE WARNING 'ai_core_dispatch: % %', SQLSTATE, SQLERRM; END;

  -- f. Dọn: việc đóng quá 30 ngày, phiếu và tin quá 90 ngày, báo cáo quá 180 ngày, trạng thái bộ sinh quá 14 ngày.
  DELETE FROM private.ai_core_jobs WHERE id IN (SELECT id FROM private.ai_core_jobs
    WHERE created_at < p_now - interval '30 days' AND status IN ('xong', 'tra', 'het_han', 'bo') LIMIT 2000);
  DELETE FROM private.ai_core_notices WHERE id IN (SELECT id FROM private.ai_core_notices WHERE created_at < p_now - interval '90 days' LIMIT 2000);
  DELETE FROM private.ai_core_news WHERE id IN (SELECT id FROM private.ai_core_news WHERE created_at < p_now - interval '90 days' LIMIT 2000);
  DELETE FROM private.ai_core_reports WHERE id IN (SELECT id FROM private.ai_core_reports WHERE created_at < p_now - interval '180 days' LIMIT 500);
  DELETE FROM private.ai_core_state WHERE updated_at < p_now - interval '14 days' AND key NOT LIKE 'giu:%';
  v_out := v_out || jsonb_build_object('mode', c ->> 'mode', 'ms', round(extract(epoch FROM clock_timestamp() - v_start) * 1000));
  PERFORM private.ai_core_state_set('tick', v_out || jsonb_build_object('at', p_now));
  RETURN v_out;
END
$fn$;

-- 10. Toàn cảnh cho Điều hành (số tổng hợp, không có khách nào) ----------------------------------------------------------------
CREATE FUNCTION private.ai_core_overview(p_hours integer, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_since timestamptz := p_now - make_interval(hours => greatest(1, least(168, coalesce(p_hours, 24)))); v_jobs jsonb; v_queue jsonb;
  v_workers jsonb; v_notices jsonb; v_reasons jsonb; v_errors jsonb; v_news jsonb; v_lessons integer; v_prev jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('role', role, 'kind', kind, 'created', created, 'done', done, 'returned', returned,
           'expired', expired, 'dropped', dropped, 'open', open, 'waitP50s', w50, 'waitP90s', w90, 'workP50s', k50, 'workP90s', k90,
           'outcomes', outcomes) ORDER BY role, kind), '[]'::jsonb) INTO v_jobs
    FROM (SELECT j.role, j.kind, count(*) AS created,
                 count(*) FILTER (WHERE j.status = 'xong') AS done, count(*) FILTER (WHERE j.status = 'tra') AS returned,
                 count(*) FILTER (WHERE j.status = 'het_han') AS expired, count(*) FILTER (WHERE j.status = 'bo') AS dropped,
                 count(*) FILTER (WHERE j.status IN ('cho', 'dang_lam')) AS open,
                 round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM j.claimed_at - greatest(j.available_at, j.created_at))) FILTER (WHERE j.claimed_at IS NOT NULL)) AS w50,
                 round(percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM j.claimed_at - greatest(j.available_at, j.created_at))) FILTER (WHERE j.claimed_at IS NOT NULL)) AS w90,
                 round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM j.closed_at - j.claimed_at)) FILTER (WHERE j.status = 'xong')) AS k50,
                 round(percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM j.closed_at - j.claimed_at)) FILTER (WHERE j.status = 'xong')) AS k90,
                 (SELECT coalesce(jsonb_object_agg(o, n), '{}'::jsonb) FROM (SELECT j2.outcome AS o, count(*) AS n FROM private.ai_core_jobs j2
                    WHERE j2.role = j.role AND j2.kind = j.kind AND j2.created_at > v_since AND j2.outcome IS NOT NULL GROUP BY 1) t) AS outcomes
            FROM private.ai_core_jobs j WHERE j.created_at > v_since GROUP BY j.role, j.kind) t;
  SELECT coalesce(jsonb_agg(jsonb_build_object('role', role, 'waiting', waiting, 'oldestMinutes', oldest)), '[]'::jsonb) INTO v_queue
    FROM (SELECT j.role, count(*) AS waiting, floor(extract(epoch FROM p_now - min(j.available_at)) / 60) AS oldest
            FROM private.ai_core_jobs j WHERE j.status = 'cho' AND j.available_at <= p_now GROUP BY j.role) t;
  SELECT coalesce(jsonb_agg(jsonb_build_object('role', w.role, 'worker', w.worker_id, 'lastSeenMinutes', floor(extract(epoch FROM p_now - w.last_seen_at) / 60),
           'jobsDone', w.jobs_done) ORDER BY w.last_seen_at DESC), '[]'::jsonb) INTO v_workers
    FROM private.ai_core_workers w WHERE w.last_seen_at > p_now - interval '7 days';
  SELECT coalesce(jsonb_agg(jsonb_build_object('code', code, 'submitted', submitted, 'rejected', rejected, 'sent', sent, 'shadow', shadow,
           'dropped', dropped, 'read', rd, 'clicked', clicked, 'mutedNow', muted) ORDER BY code), '[]'::jsonb) INTO v_notices
    FROM (SELECT n.code, count(*) AS submitted, count(*) FILTER (WHERE n.status = 'tu_choi') AS rejected,
                 count(*) FILTER (WHERE n.status = 'da_gui') AS sent, count(*) FILTER (WHERE n.status = 'shadow') AS shadow,
                 count(*) FILTER (WHERE n.status = 'bo') AS dropped,
                 count(*) FILTER (WHERE an.read_at IS NOT NULL) AS rd,
                 count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.auto_notification_events e WHERE e.notification_id = n.notification_id
                                                 AND e.event IN ('action_click', 'push_open', 'toast_click'))) AS clicked,
                 (SELECT count(*) FROM private.auto_assistant_signal_prefs p WHERE p.code = n.code AND p.mode = 'off') AS muted
            FROM private.ai_core_notices n LEFT JOIN public.auto_notifications an ON an.id = n.notification_id
           WHERE n.created_at > v_since GROUP BY n.code) t;
  SELECT coalesce(jsonb_object_agg(reason, n), '{}'::jsonb) INTO v_reasons
    FROM (SELECT coalesce(n.reason, '?') AS reason, count(*) AS n FROM private.ai_core_notices n
           WHERE n.created_at > v_since AND n.status IN ('bo', 'shadow') GROUP BY 1) t;
  SELECT coalesce(jsonb_object_agg(code, n), '{}'::jsonb) INTO v_errors
    FROM (SELECT CASE WHEN jsonb_typeof(e) = 'object' AND jsonb_typeof(e -> 'code') = 'string' THEN e ->> 'code' ELSE '?' END AS code, count(*) AS n
            FROM private.ai_core_notices n,
                 jsonb_array_elements(CASE WHEN jsonb_typeof(n.errors) = 'array' THEN n.errors ELSE '[]'::jsonb END) e
           WHERE n.created_at > v_since AND n.status = 'tu_choi' GROUP BY 1) t;
  SELECT coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) INTO v_news
    FROM (SELECT nw.kind, count(*) AS n FROM private.ai_core_news nw WHERE nw.created_at > v_since GROUP BY 1) t;
  SELECT count(*) INTO v_lessons FROM private.ai_core_reports r WHERE r.kind = 'bai_hoc' AND r.status = 'cho_duyet';
  -- Cùng cửa sổ của tuần trước (đọc / bấm theo loại) để so.
  SELECT coalesce(jsonb_agg(jsonb_build_object('code', code, 'sent', sent, 'read', rd) ORDER BY code), '[]'::jsonb) INTO v_prev
    FROM (SELECT n.code, count(*) FILTER (WHERE n.status = 'da_gui') AS sent, count(*) FILTER (WHERE an.read_at IS NOT NULL) AS rd
            FROM private.ai_core_notices n LEFT JOIN public.auto_notifications an ON an.id = n.notification_id
           WHERE n.created_at > v_since - interval '7 days' AND n.created_at <= p_now - interval '7 days' GROUP BY n.code) t;
  RETURN jsonb_build_object('since', v_since, 'until', p_now, 'jobs', v_jobs, 'queue', v_queue, 'workers', v_workers, 'notices', v_notices,
           'noticesWeekBefore', v_prev, 'dropReasons', v_reasons, 'rejectReasons', v_errors, 'news', v_news, 'lessonsPending', v_lessons,
           'mode', private.ai_core_config() ->> 'mode');
END
$fn$;

-- 10b. Quản trị (trang "Quản trị Trợ lý aka" của dashboard nội bộ; API Web /admin/ai-core) -------------------------------------
-- Chỉ gọi qua public.aka_agent_ai_core (service_role). Người gọi là quản trị nội bộ: thấy tên / tên đăng nhập của khách (nhân viên
-- akaAgent), không thấy dữ liệu người nhận (phiếu, trí nhớ, việc đã che từ lúc ghi).
CREATE FUNCTION private.ai_core_staff_label(p_staff_id bigint, p_organization_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
  SELECT jsonb_build_object('staffName', (SELECT st.name FROM public.org_staff st WHERE st.id = p_staff_id),
           'username', (SELECT st.username FROM public.org_staff st WHERE st.id = p_staff_id),
           'organizationName', (SELECT o.name FROM public.org_organization o WHERE o.id = p_organization_id))
$fn$;

CREATE FUNCTION private.ai_core_admin_job_row(j private.ai_core_jobs, p_full boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
  SELECT jsonb_build_object('id', j.id, 'role', j.role, 'kind', j.kind, 'staffId', j.staff_id, 'organizationId', j.organization_id,
           'campaignId', j.campaign_id, 'accountId', j.account_id, 'topicId', j.topic_id, 'priority', j.priority, 'status', j.status,
           'outcome', j.outcome, 'summary', CASE WHEN p_full THEN j.summary ELSE left(j.summary, 300) END, 'note', j.note,
           'attempts', j.attempts, 'workerId', j.worker_id, 'createdAt', j.created_at, 'availableAt', j.available_at,
           'claimedAt', j.claimed_at, 'closedAt', j.closed_at, 'expiresAt', j.expires_at, 'parentJobId', j.parent_job_id)
         || CASE WHEN j.staff_id IS NOT NULL THEN private.ai_core_staff_label(j.staff_id, j.organization_id) ELSE '{}'::jsonb END
         || CASE WHEN p_full THEN jsonb_build_object('payload', j.payload, 'acts', j.acts, 'leaseUntil', j.lease_until, 'dedupeKey', j.dedupe_key)
                 ELSE '{}'::jsonb END
$fn$;

CREATE FUNCTION private.ai_core_admin_notice_row(n private.ai_core_notices)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
  SELECT jsonb_build_object('id', n.id, 'jobId', n.job_id, 'staffId', n.staff_id, 'organizationId', n.organization_id, 'code', n.code,
           'label', private.ai_core_code_label(n.code), 'campaignId', n.campaign_id, 'accountId', n.account_id, 'title', n.title,
           'body', n.body, 'evidence', n.evidence, 'actions', n.actions, 'urgency', n.urgency, 'status', n.status, 'reason', n.reason,
           'errors', n.errors, 'notificationId', n.notification_id, 'pushed', n.pushed, 'createdAt', n.created_at, 'sendAfter', n.send_after,
           'sentAt', n.sent_at,
           'readAt', (SELECT an.read_at FROM public.auto_notifications an WHERE an.id = n.notification_id),
           'clicked', n.notification_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_notification_events e WHERE e.notification_id = n.notification_id
                                                                 AND e.event IN ('action_click', 'push_open', 'toast_click')))
         || private.ai_core_staff_label(n.staff_id, n.organization_id)
$fn$;

CREATE FUNCTION private.ai_core_admin_report_row(r private.ai_core_reports)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
  SELECT jsonb_build_object('id', r.id, 'kind', r.kind, 'source', r.source, 'content', r.content, 'data', r.data, 'status', r.status,
           'attempts', r.attempts, 'lastError', r.last_error, 'jobId', r.job_id, 'decidedAt', r.decided_at, 'decidedBy', r.decided_by,
           'createdAt', r.created_at)
$fn$;

-- Kiểm và chuẩn hoá một phần thiết lập do quản trị gửi. Trả {value, errors}.
CREATE FUNCTION private.ai_core_config_patch(p_patch jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $fn$
DECLARE k text; v jsonb; v_out jsonb := '{}'::jsonb; v_errors jsonb := '[]'::jsonb; v_ids jsonb; x jsonb; v_int integer;
  v_ranges jsonb := '{"fallbackMinutes":[5,240],"leaseSeconds":[60,1800],"maxAttempts":[1,10],"dailyCap":[1,20],"urgentExtra":[0,10],"dataDays":[1,7],"packageDays":[1,14]}';
  v_producers text[] := ARRAY['viec_ket', 'chay_xong', 'du_bao', 'xem_ngay', 'suc_khoe', 'danh_gia_tuan', 'chu_de'];
BEGIN
  IF jsonb_typeof(p_patch) <> 'object' OR p_patch = '{}'::jsonb THEN
    RETURN jsonb_build_object('value', '{}'::jsonb, 'errors', jsonb_build_array('Không có thay đổi nào.'));
  END IF;
  FOR k, v IN SELECT * FROM jsonb_each(p_patch) LOOP
    IF k = 'mode' THEN
      IF v #>> '{}' IN ('off', 'shadow', 'send') AND jsonb_typeof(v) = 'string' THEN v_out := v_out || jsonb_build_object(k, v);
      ELSE v_errors := v_errors || to_jsonb('mode phải là off, shadow hoặc send.'::text); END IF;
    ELSIF k = 'audience' THEN
      IF v #>> '{}' IN ('admin_akabiz', 'orgs', 'all') AND jsonb_typeof(v) = 'string' THEN v_out := v_out || jsonb_build_object(k, v);
      ELSE v_errors := v_errors || to_jsonb('audience phải là admin_akabiz, orgs hoặc all.'::text); END IF;
    ELSIF k IN ('organizationIds', 'chatOrganizationIds') THEN
      IF jsonb_typeof(v) <> 'array' OR jsonb_array_length(v) > 500 THEN
        v_errors := v_errors || to_jsonb(k || ' phải là danh sách mã tổ chức (tối đa 500).');
      ELSE
        v_ids := '[]'::jsonb;
        FOR x IN SELECT * FROM jsonb_array_elements(v) LOOP
          IF (x #>> '{}') ~ '^[1-9][0-9]{0,15}$' AND jsonb_typeof(x) IN ('number', 'string') THEN
            IF NOT v_ids @> jsonb_build_array((x #>> '{}')::bigint) THEN v_ids := v_ids || jsonb_build_array((x #>> '{}')::bigint); END IF;
          ELSE
            v_errors := v_errors || to_jsonb(k || ': mã tổ chức không hợp lệ (' || left(x::text, 30) || ').');
          END IF;
        END LOOP;
        v_out := v_out || jsonb_build_object(k, v_ids);
      END IF;
    ELSIF k = 'producers' THEN
      IF jsonb_typeof(v) <> 'object' THEN
        v_errors := v_errors || to_jsonb('producers phải là đối tượng {tên: true/false}.'::text);
      ELSE
        FOR x IN SELECT to_jsonb(t.kk) FROM jsonb_object_keys(v) AS t(kk) LOOP
          IF NOT ((x #>> '{}') = ANY (v_producers)) OR jsonb_typeof(v -> (x #>> '{}')) <> 'boolean' THEN
            v_errors := v_errors || to_jsonb('producers: ' || left(x #>> '{}', 40) || ' không hợp lệ.');
          END IF;
        END LOOP;
        v_out := v_out || jsonb_build_object(k, v);
      END IF;
    ELSIF k IN ('takeOverSignals', 'push') THEN
      IF jsonb_typeof(v) = 'boolean' THEN v_out := v_out || jsonb_build_object(k, v);
      ELSE v_errors := v_errors || to_jsonb(k || ' phải là true hoặc false.'); END IF;
    ELSIF v_ranges ? k THEN
      IF jsonb_typeof(v) = 'number' AND (v #>> '{}') ~ '^[0-9]{1,5}$' THEN v_int := (v #>> '{}')::integer; ELSE v_int := NULL; END IF;
      IF v_int IS NULL OR v_int < (v_ranges -> k ->> 0)::integer OR v_int > (v_ranges -> k ->> 1)::integer THEN
        v_errors := v_errors || to_jsonb(format('%s phải là số nguyên từ %s đến %s.', k, v_ranges -> k ->> 0, v_ranges -> k ->> 1));
      ELSE v_out := v_out || jsonb_build_object(k, v_int); END IF;
    ELSIF k IN ('quietStart', 'quietEnd', 'dailyAt', 'healthAt', 'weeklyAt') THEN
      IF jsonb_typeof(v) = 'string' AND (v #>> '{}') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN v_out := v_out || jsonb_build_object(k, v);
      ELSE v_errors := v_errors || to_jsonb(k || ' phải có dạng HH:MM.'); END IF;
    ELSE
      v_errors := v_errors || to_jsonb('Không có thiết lập ' || left(k, 40) || '.');
    END IF;
  END LOOP;
  RETURN jsonb_build_object('value', v_out, 'errors', v_errors);
END
$fn$;

-- Lịch sử đổi thiết lập (khoá giu:config_history); dạng sai (sửa tay, hỏng) đọc như rỗng.
CREATE FUNCTION private.ai_core_config_history()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $fn$
  -- Chỉ giữ mục đúng dạng (object có mảng changes); mục hỏng (sửa tay) bị bỏ ở lần đọc / ghi kế.
  SELECT coalesce((SELECT jsonb_agg(e ORDER BY i)
                      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v -> 'items') = 'array' THEN v -> 'items' ELSE '[]'::jsonb END)
                           WITH ORDINALITY AS x(e, i)
                     WHERE jsonb_typeof(e) = 'object' AND jsonb_typeof(e -> 'changes') = 'array'), '[]'::jsonb)
    FROM (SELECT private.ai_core_state_get('giu:config_history') AS v) t
$fn$;

-- Gấp chữ để tìm: NFC, chữ thường, bỏ dấu tiếng Việt (không cần extension unaccent).
CREATE FUNCTION private.ai_core_fold(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT translate(lower(normalize(coalesce(p, ''), NFC)),
           'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ',
           'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')
$fn$;

-- Chữ số của SĐT, 84xxxxxxxxx (+84) đổi về 0xxxxxxxxx.
CREATE FUNCTION private.ai_core_phone_digits(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $fn$
  SELECT CASE WHEN length(d) >= 11 AND left(d, 2) = '84' THEN '0' || substr(d, 3) ELSE d END
    FROM (SELECT regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') AS d) t
$fn$;

CREATE FUNCTION private.ai_core_admin(p_action text, p jsonb, c jsonb, p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v_res jsonb; v_n integer; v_limit integer; v_before bigint; v_id bigint; v_staff bigint; v_org bigint; v_cron jsonb;
  v_stored jsonb; v_raw text; v_new jsonb; v_patch jsonb; v_changes jsonb; v_hist jsonb; k text; j private.ai_core_jobs;
  v_kind text; v_by text := left(coalesce(nullif(p ->> 'by', ''), 'quan_tri'), 120); v_q text; v_digits text; v_fold text; v_day date;
BEGIN
  v_limit := CASE WHEN (p ->> 'limit') ~ '^[0-9]{1,3}$' THEN greatest(1, least(100, (p ->> 'limit')::integer)) ELSE 50 END;
  v_before := CASE WHEN (p ->> 'before') ~ '^[1-9][0-9]{0,17}$' THEN (p ->> 'before')::bigint END;
  v_staff := CASE WHEN (p ->> 'staffId') ~ '^[1-9][0-9]{0,15}$' THEN (p ->> 'staffId')::bigint END;
  v_day := (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;

  IF p_action = 'admin_state' THEN
    SELECT coalesce(jsonb_agg(private.ai_core_admin_report_row(r) ORDER BY r.id DESC), '[]'::jsonb) INTO v_res
      FROM private.ai_core_reports r WHERE r.id IN (SELECT r2.id FROM private.ai_core_reports r2 ORDER BY r2.id DESC LIMIT 50);
    SELECT value INTO v_raw FROM public.auto_system_settings WHERE key = 'ai_core.config';
    BEGIN v_stored := v_raw::jsonb; EXCEPTION WHEN others THEN v_stored := NULL; END;
    IF to_regclass('cron.job') IS NOT NULL THEN
      EXECUTE 'SELECT jsonb_build_object(''exists'', true, ''active'', active, ''schedule'', schedule) FROM cron.job WHERE jobname = $1'
        INTO v_cron USING 'aka-agent-ai-core';
    END IF;
    RETURN jsonb_build_object('ok', true, 'config', c, 'stored', v_stored, 'storedValid', v_stored IS NOT NULL AND jsonb_typeof(v_stored) = 'object',
             'overview', private.ai_core_overview(CASE WHEN (p ->> 'hours') ~ '^[0-9]{1,3}$' THEN (p ->> 'hours')::integer ELSE 24 END, p_now),
             'reports', v_res, 'tick', private.ai_core_state_get('tick'),
             'configHistory', private.ai_core_config_history(),
             'cron', coalesce(v_cron, jsonb_build_object('exists', false)),
             'open', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'cho'), 'working', count(*) FILTER (WHERE status = 'dang_lam'),
                                                'pendingNotices', (SELECT count(*) FROM private.ai_core_notices n WHERE n.status = 'cho_gui'))
                        FROM private.ai_core_jobs WHERE status IN ('cho', 'dang_lam')),
             'now', p_now);
  END IF;

  IF p_action = 'admin_config_set' THEN
    v_patch := private.ai_core_config_patch(p -> 'patch');
    IF jsonb_array_length(v_patch -> 'errors') > 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_config', 'errors', v_patch -> 'errors');
    END IF;
    SELECT value INTO v_raw FROM public.auto_system_settings WHERE key = 'ai_core.config' FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'missing_config'); END IF;
    BEGIN v_stored := v_raw::jsonb; EXCEPTION WHEN others THEN v_stored := NULL; END;
    IF v_stored IS NULL OR jsonb_typeof(v_stored) <> 'object' THEN v_stored := '{"mode":"off"}'::jsonb; END IF;
    v_patch := v_patch -> 'value';
    IF v_patch ? 'producers' THEN
      v_patch := v_patch || jsonb_build_object('producers',
        CASE WHEN jsonb_typeof(v_stored -> 'producers') = 'object' THEN v_stored -> 'producers' ELSE '{}'::jsonb END || (v_patch -> 'producers'));
    END IF;
    v_new := v_stored || v_patch;
    IF coalesce(v_new ->> 'audience', 'admin_akabiz') = 'orgs'
       AND coalesce(jsonb_typeof(v_new -> 'organizationIds') <> 'array' OR jsonb_array_length(v_new -> 'organizationIds') = 0, true) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_config', 'errors', jsonb_build_array('Nhóm "orgs" cần ít nhất một mã tổ chức.'));
    END IF;
    v_changes := '[]'::jsonb;
    FOR k IN SELECT jsonb_object_keys(v_patch) LOOP
      IF (v_stored -> k) IS DISTINCT FROM (v_new -> k) THEN
        v_changes := v_changes || jsonb_build_array(jsonb_build_object('key', k, 'from', v_stored -> k, 'to', v_new -> k));
      END IF;
    END LOOP;
    IF jsonb_array_length(v_changes) = 0 THEN
      RETURN jsonb_build_object('ok', true, 'changed', false, 'config', c);
    END IF;
    UPDATE public.auto_system_settings SET value = v_new::text, updated_at = p_now WHERE key = 'ai_core.config';
    v_hist := private.ai_core_config_history();
    v_hist := jsonb_build_array(jsonb_build_object('at', p_now, 'by', v_by, 'changes', v_changes)) || v_hist;
    PERFORM private.ai_core_state_set('giu:config_history',
      jsonb_build_object('items', (SELECT coalesce(jsonb_agg(x ORDER BY i), '[]'::jsonb) FROM jsonb_array_elements(v_hist) WITH ORDINALITY t(x, i) WHERE i <= 50)));
    RETURN jsonb_build_object('ok', true, 'changed', true, 'changes', v_changes, 'config', private.ai_core_config());
  END IF;

  IF p_action = 'admin_jobs' THEN
    SELECT coalesce(jsonb_agg(private.ai_core_admin_job_row(j2, false) || jsonb_build_object('notices',
             (SELECT count(*) FROM private.ai_core_notices n WHERE n.job_id = j2.id)) ORDER BY j2.id DESC), '[]'::jsonb) INTO v_res
      FROM private.ai_core_jobs j2
     WHERE j2.id IN (SELECT x.id FROM private.ai_core_jobs x
                      WHERE (v_before IS NULL OR x.id < v_before)
                        AND (p ->> 'role' IS NULL OR x.role = p ->> 'role') AND (p ->> 'kind' IS NULL OR x.kind = p ->> 'kind')
                        AND (p ->> 'status' IS NULL OR x.status = p ->> 'status') AND (p ->> 'outcome' IS NULL OR x.outcome = p ->> 'outcome')
                        AND (v_staff IS NULL OR x.staff_id = v_staff)
                      ORDER BY x.id DESC LIMIT v_limit);
    RETURN jsonb_build_object('ok', true, 'items', v_res, 'limit', v_limit);
  END IF;

  IF p_action = 'admin_job' THEN
    IF coalesce(p ->> 'id', '') !~ '^[1-9][0-9]{0,17}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_id'); END IF;
    SELECT * INTO j FROM private.ai_core_jobs WHERE id = (p ->> 'id')::bigint;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
    RETURN jsonb_build_object('ok', true, 'job', private.ai_core_admin_job_row(j, true)
             || jsonb_build_object('campaignName', (SELECT cp.name FROM public.auto_campaigns cp WHERE cp.id = j.campaign_id),
                                   'accountName', (SELECT a.name FROM public.auto_accounts a WHERE a.id = j.account_id),
                                   'topicName', (SELECT t.name FROM private.ai_core_topics t WHERE t.id = j.topic_id)),
             'notices', (SELECT coalesce(jsonb_agg(private.ai_core_admin_notice_row(n) ORDER BY n.id), '[]'::jsonb) FROM private.ai_core_notices n WHERE n.job_id = j.id),
             'children', (SELECT coalesce(jsonb_agg(private.ai_core_admin_job_row(c2, false) ORDER BY c2.id), '[]'::jsonb) FROM private.ai_core_jobs c2 WHERE c2.parent_job_id = j.id),
             'parent', (SELECT private.ai_core_admin_job_row(p2, false) FROM private.ai_core_jobs p2 WHERE p2.id = j.parent_job_id),
             'memory', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'content', m.content, 'evidence', m.evidence, 'confirmed', m.confirmed,
                                                                     'updatedAt', m.updated_at) ORDER BY m.key), '[]'::jsonb)
                          FROM private.ai_core_memory m WHERE m.source_job_id = j.id),
             'news', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', nw.id, 'summary', nw.summary, 'url', nw.url, 'kind', nw.kind,
                                                                   'certainty', nw.certainty) ORDER BY nw.id), '[]'::jsonb)
                        FROM private.ai_core_news nw WHERE nw.job_id = j.id),
             'reports', (SELECT coalesce(jsonb_agg(private.ai_core_admin_report_row(r) ORDER BY r.id), '[]'::jsonb) FROM private.ai_core_reports r WHERE r.job_id = j.id));
  END IF;

  IF p_action = 'admin_job_drop' THEN
    IF coalesce(p ->> 'id', '') !~ '^[1-9][0-9]{0,17}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_id'); END IF;
    UPDATE private.ai_core_jobs SET status = 'bo', note = 'quan_tri:' || v_by, closed_at = p_now, claim_token = NULL, lease_until = NULL,
           updated_at = p_now
     WHERE id = (p ->> 'id')::bigint AND status IN ('cho', 'dang_lam');
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 AND NOT EXISTS (SELECT 1 FROM private.ai_core_jobs WHERE id = (p ->> 'id')::bigint) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_found');
    END IF;
    RETURN CASE WHEN v_n = 1 THEN jsonb_build_object('ok', true) ELSE jsonb_build_object('ok', false, 'code', 'not_open') END;
  END IF;

  IF p_action = 'admin_enqueue' THEN
    IF NOT private.ai_core_active(c) THEN RETURN jsonb_build_object('ok', false, 'code', 'mode_off'); END IF;
    v_kind := p ->> 'kind';
    IF v_kind = 'xem_ngay' THEN
      IF v_staff IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_staff'); END IF;
      SELECT st.organization_id INTO v_org FROM public.org_staff st WHERE st.id = v_staff AND st.is_active IS TRUE AND st.deleted_at IS NULL;
      IF v_org IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'staff_not_found'); END IF;
      IF NOT private.ai_core_in_audience(v_staff, v_org, c) THEN RETURN jsonb_build_object('ok', false, 'code', 'ngoai_nhom'); END IF;
      IF (p ->> 'campaignId') IS NOT NULL THEN
        IF (p ->> 'campaignId') !~ '^[1-9][0-9]{0,15}$' OR NOT EXISTS (SELECT 1 FROM public.auto_campaigns cp WHERE cp.id = (p ->> 'campaignId')::bigint
                                                                          AND cp.staff_id = v_staff AND cp.is_delete IS NOT TRUE) THEN
          RETURN jsonb_build_object('ok', false, 'code', 'campaign_not_found');
        END IF;
      END IF;
      v_id := private.ai_core_enqueue('xu_ly',
                CASE WHEN EXISTS (SELECT 1 FROM private.ai_core_memory m WHERE m.staff_id = v_staff AND m.key = 'ho_so') THEN 'xem_ngay' ELSE 'lan_dau' END,
                v_staff, v_org, (p ->> 'campaignId')::bigint, NULL, NULL, 2,
                jsonb_build_object('day', v_day, 'thuHai', extract(isodow FROM v_day) = 1, 'quanTri', true),
                'tay:' || v_staff || ':' || to_char(p_now AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYYMMDDHH24MI'), p_now, p_now + interval '12 hours');
    ELSIF v_kind IN ('suc_khoe', 'danh_gia_tuan') THEN
      v_id := private.ai_core_enqueue('dieu_hanh', v_kind, NULL, NULL, NULL, NULL, NULL, 2,
                CASE WHEN v_kind = 'suc_khoe' THEN jsonb_build_object('day', v_day, 'hours', 24, 'quanTri', true)
                     ELSE jsonb_build_object('weekOf', v_day, 'hours', 168, 'quanTri', true) END,
                'tay:' || v_kind || ':' || to_char(p_now AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYYMMDDHH24MI'), p_now, p_now + interval '12 hours');
    ELSE
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_kind');
    END IF;
    IF v_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'duplicate'); END IF;
    RETURN jsonb_build_object('ok', true, 'jobId', v_id);
  END IF;

  IF p_action = 'admin_notices' THEN
    SELECT coalesce(jsonb_agg(private.ai_core_admin_notice_row(n) ORDER BY n.id DESC), '[]'::jsonb) INTO v_res
      FROM private.ai_core_notices n
     WHERE n.id IN (SELECT x.id FROM private.ai_core_notices x
                     WHERE (v_before IS NULL OR x.id < v_before)
                       AND (p ->> 'code' IS NULL OR x.code = p ->> 'code') AND (p ->> 'status' IS NULL OR x.status = p ->> 'status')
                       AND (p ->> 'urgency' IS NULL OR x.urgency = p ->> 'urgency') AND (v_staff IS NULL OR x.staff_id = v_staff)
                     ORDER BY x.id DESC LIMIT v_limit);
    RETURN jsonb_build_object('ok', true, 'items', v_res, 'limit', v_limit);
  END IF;

  IF p_action = 'admin_reports' THEN
    SELECT coalesce(jsonb_agg(private.ai_core_admin_report_row(r) ORDER BY r.id DESC), '[]'::jsonb) INTO v_res
      FROM private.ai_core_reports r
     WHERE r.id IN (SELECT x.id FROM private.ai_core_reports x
                     WHERE (v_before IS NULL OR x.id < v_before) AND (p ->> 'kind' IS NULL OR x.kind = p ->> 'kind')
                       AND (p ->> 'status' IS NULL OR x.status = p ->> 'status')
                     ORDER BY x.id DESC LIMIT v_limit);
    RETURN jsonb_build_object('ok', true, 'items', v_res, 'limit', v_limit);
  END IF;

  IF p_action = 'admin_lesson' THEN
    IF coalesce(p ->> 'id', '') !~ '^[1-9][0-9]{0,17}$' OR p ->> 'status' NOT IN ('da_duyet', 'bo') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_input');
    END IF;
    UPDATE private.ai_core_reports SET status = p ->> 'status', decided_at = p_now, decided_by = v_by, updated_at = p_now
     WHERE id = (p ->> 'id')::bigint AND kind = 'bai_hoc' AND status = 'cho_duyet';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 1 THEN RETURN jsonb_build_object('ok', true); END IF;
    RETURN jsonb_build_object('ok', false, 'code',
             CASE WHEN EXISTS (SELECT 1 FROM private.ai_core_reports WHERE id = (p ->> 'id')::bigint) THEN 'not_pending' ELSE 'not_found' END);
  END IF;

  IF p_action = 'admin_alert_retry' THEN
    IF coalesce(p ->> 'id', '') !~ '^[1-9][0-9]{0,17}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_id'); END IF;
    UPDATE private.ai_core_reports SET status = 'moi', attempts = 0, last_error = NULL, updated_at = p_now
     WHERE id = (p ->> 'id')::bigint AND kind = 'bao_quan_tri' AND status = 'loi_bao';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 AND NOT EXISTS (SELECT 1 FROM private.ai_core_reports WHERE id = (p ->> 'id')::bigint) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_found');
    END IF;
    RETURN CASE WHEN v_n = 1 THEN jsonb_build_object('ok', true) ELSE jsonb_build_object('ok', false, 'code', 'not_failed') END;
  END IF;

  IF p_action = 'admin_topics' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'topicKey', t.topic_key, 'name', t.name, 'region', t.region,
             'lastQuestion', t.last_question, 'scanEveryHours', t.scan_every_hours, 'nextScanAt', t.next_scan_at, 'lastScanAt', t.last_scan_at,
             'isPlatform', t.is_platform, 'isActive', t.is_active, 'createdAt', t.created_at,
             'followers', (SELECT count(*) FROM private.ai_core_topic_followers f WHERE f.topic_id = t.id AND f.renewed_at > p_now - interval '30 days'),
             'news7d', (SELECT count(*) FROM private.ai_core_news nw WHERE nw.topic_id = t.id AND nw.created_at > p_now - interval '7 days'),
             'lastNewsAt', (SELECT max(nw.created_at) FROM private.ai_core_news nw WHERE nw.topic_id = t.id))
             ORDER BY t.is_platform DESC, t.is_active DESC, t.next_scan_at NULLS LAST, t.id), '[]'::jsonb) INTO v_res
      FROM (SELECT * FROM private.ai_core_topics ORDER BY id DESC LIMIT 300) t;
    RETURN jsonb_build_object('ok', true, 'items', v_res);
  END IF;

  IF p_action = 'admin_topic' THEN
    IF coalesce(p ->> 'id', '') !~ '^[1-9][0-9]{0,17}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_id'); END IF;
    IF (p ? 'scanEveryHours') AND ((p ->> 'scanEveryHours') !~ '^[0-9]{1,3}$' OR (p ->> 'scanEveryHours')::integer NOT BETWEEN 6 AND 168) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_input');
    END IF;
    IF (p ? 'isActive') AND jsonb_typeof(p -> 'isActive') <> 'boolean' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_input'); END IF;
    UPDATE private.ai_core_topics
       SET is_active = CASE WHEN p ? 'isActive' THEN (p ->> 'isActive')::boolean ELSE is_active END,
           scan_every_hours = CASE WHEN p ? 'scanEveryHours' THEN (p ->> 'scanEveryHours')::integer ELSE scan_every_hours END,
           next_scan_at = CASE WHEN coalesce(p ->> 'scanNow', 'false') = 'true' THEN p_now ELSE next_scan_at END,
           updated_at = p_now
     WHERE id = (p ->> 'id')::bigint;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN CASE WHEN v_n = 1 THEN jsonb_build_object('ok', true) ELSE jsonb_build_object('ok', false, 'code', 'not_found') END;
  END IF;

  IF p_action = 'admin_news' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', nw.id, 'topicId', nw.topic_id, 'topicName', t.name, 'summary', nw.summary, 'url', nw.url,
             'publishedOn', nw.published_on, 'kind', nw.kind, 'certainty', nw.certainty, 'jobId', nw.job_id, 'createdAt', nw.created_at)
             ORDER BY nw.id DESC), '[]'::jsonb) INTO v_res
      FROM (SELECT * FROM private.ai_core_news nw
             WHERE (v_before IS NULL OR nw.id < v_before)
               AND ((p ->> 'topicId') IS NULL OR ((p ->> 'topicId') ~ '^[1-9][0-9]{0,17}$' AND nw.topic_id = (p ->> 'topicId')::bigint))
             ORDER BY nw.id DESC LIMIT v_limit) nw
      LEFT JOIN private.ai_core_topics t ON t.id = nw.topic_id;
    RETURN jsonb_build_object('ok', true, 'items', v_res, 'limit', v_limit);
  END IF;

  IF p_action = 'admin_staff_find' THEN
    v_q := btrim(coalesce(p ->> 'q', ''));
    IF length(v_q) < 2 OR length(v_q) > 80 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_query'); END IF;
    v_digits := private.ai_core_phone_digits(v_q);
    v_fold := private.ai_core_fold(v_q);
    SELECT coalesce(jsonb_agg(jsonb_build_object('staffId', st.id, 'organizationId', st.organization_id, 'staffName', st.name,
             'username', st.username, 'organizationName', o.name, 'isActive', st.is_active IS TRUE AND st.deleted_at IS NULL,
             'isAdminAkabiz', coalesce(st.is_admin_akabiz, false),
             'inAudience', private.ai_core_in_audience(st.id, st.organization_id, c)) ORDER BY st.id), '[]'::jsonb) INTO v_res
      FROM (SELECT * FROM public.org_staff st
             WHERE (v_q ~ '^[0-9]{1,15}$' AND st.id = v_q::bigint)
                OR strpos(private.ai_core_fold(st.username), v_fold) > 0
                OR strpos(private.ai_core_fold(st.name), v_fold) > 0
                OR (length(v_digits) >= 6 AND (strpos(private.ai_core_phone_digits(st.phone), v_digits) > 0
                                               OR strpos(regexp_replace(coalesce(st.username, ''), '[^0-9]', '', 'g'), v_digits) > 0))
             ORDER BY st.id LIMIT 20) st
      LEFT JOIN public.org_organization o ON o.id = st.organization_id;
    RETURN jsonb_build_object('ok', true, 'items', v_res);
  END IF;

  IF p_action = 'admin_customer' THEN
    IF v_staff IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_staff'); END IF;
    SELECT st.organization_id INTO v_org FROM public.org_staff st WHERE st.id = v_staff;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'staff_not_found'); END IF;
    RETURN jsonb_build_object('ok', true,
             'staff', jsonb_build_object('staffId', v_staff, 'organizationId', v_org,
                        'isActive', (SELECT st.is_active IS TRUE AND st.deleted_at IS NULL FROM public.org_staff st WHERE st.id = v_staff),
                        'isAdminAkabiz', (SELECT coalesce(st.is_admin_akabiz, false) FROM public.org_staff st WHERE st.id = v_staff),
                        'inAudience', private.ai_core_in_audience(v_staff, v_org, c), 'chatAllowed', private.ai_core_chat_allowed(v_org, c))
                      || private.ai_core_staff_label(v_staff, v_org),
             'memory', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'content', m.content, 'evidence', m.evidence,
                          'confirmed', m.confirmed, 'sourceJobId', m.source_job_id, 'createdAt', m.created_at, 'updatedAt', m.updated_at)
                          ORDER BY m.key), '[]'::jsonb) FROM private.ai_core_memory m WHERE m.staff_id = v_staff),
             'jobs', (SELECT coalesce(jsonb_agg(private.ai_core_admin_job_row(j2, false) ORDER BY j2.id DESC), '[]'::jsonb)
                        FROM private.ai_core_jobs j2
                       WHERE j2.id IN (SELECT x.id FROM private.ai_core_jobs x WHERE x.staff_id = v_staff ORDER BY x.created_at DESC LIMIT 30)),
             'notices', (SELECT coalesce(jsonb_agg(private.ai_core_admin_notice_row(n) ORDER BY n.id DESC), '[]'::jsonb)
                           FROM private.ai_core_notices n
                          WHERE n.id IN (SELECT x.id FROM private.ai_core_notices x WHERE x.staff_id = v_staff ORDER BY x.created_at DESC LIMIT 30)),
             'topics', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'region', t.region, 'renewedAt', f.renewed_at)
                          ORDER BY t.name), '[]'::jsonb)
                          FROM private.ai_core_topic_followers f JOIN private.ai_core_topics t ON t.id = f.topic_id WHERE f.staff_id = v_staff),
             'muted', (SELECT coalesce(jsonb_agg(pr.code ORDER BY pr.code), '[]'::jsonb) FROM private.auto_assistant_signal_prefs pr
                         WHERE pr.staff_id = v_staff AND pr.mode = 'off'),
             'sentToday', (SELECT count(*) FROM private.ai_core_notices n WHERE n.staff_id = v_staff AND n.status = 'da_gui'
                             AND n.sent_at >= private.ai_core_at(v_day, '00:00')),
             'dailyCap', private.ai_core_int(c, 'dailyCap', 4, 1, 20));
  END IF;

  RETURN jsonb_build_object('ok', false, 'code', 'invalid_action');
END
$fn$;

-- 11. RPC cho cổng công cụ (API Web) ------------------------------------------------------------------------------------------
CREATE FUNCTION private.ai_core_fail(p_code text)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $fn$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ai_core:' || p_code;
END
$fn$;

-- Việc AI đang giữ: đúng id, đúng vai do API gắn theo đường của vai, còn đang làm. Không có token: dùng nội bộ (người dùng
-- chốt 09/12/2026). Một việc chỉ một lần đang làm; phiên quá lease thì việc về hàng, phiên cũ gọi tiếp sẽ nhận job_not_held.
CREATE FUNCTION private.ai_core_held(p jsonb, p_roles text[])
RETURNS private.ai_core_jobs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $fn$
DECLARE j private.ai_core_jobs;
BEGIN
  IF coalesce(p ->> 'jobId', '') !~ '^[1-9][0-9]{0,17}$' THEN
    PERFORM private.ai_core_fail('invalid_job');
  END IF;
  SELECT * INTO j FROM private.ai_core_jobs WHERE id = (p ->> 'jobId')::bigint;
  IF NOT FOUND OR j.status <> 'dang_lam' THEN PERFORM private.ai_core_fail('job_not_held'); END IF;
  IF j.role IS DISTINCT FROM (p ->> 'role') OR NOT (j.role = ANY (p_roles)) THEN PERFORM private.ai_core_fail('wrong_role'); END IF;
  RETURN j;
END
$fn$;

CREATE FUNCTION private.ai_core_job_view(j private.ai_core_jobs)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $fn$
  SELECT jsonb_build_object('jobId', j.id, 'role', j.role, 'kind', j.kind, 'priority', j.priority,
           'urgent', j.priority = 1, 'campaignId', j.campaign_id, 'accountId', j.account_id, 'payload', j.payload,
           'createdAt', j.created_at, 'leaseUntil', j.lease_until, 'attempts', j.attempts, 'parentJobId', j.parent_job_id,
           'akachatAllowed', CASE WHEN j.role = 'xu_ly' THEN private.ai_core_chat_allowed(j.organization_id, private.ai_core_config()) END)
         || CASE WHEN j.topic_id IS NOT NULL THEN jsonb_build_object('topicId', j.topic_id) ELSE '{}'::jsonb END
$fn$;

CREATE FUNCTION private.ai_core_act(p_job_id bigint, p_act text, p_n integer DEFAULT 1)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $fn$
  UPDATE private.ai_core_jobs SET acts = acts || jsonb_build_object(p_act, coalesce((acts ->> p_act)::integer, 0) + p_n), updated_at = clock_timestamp()
   WHERE id = p_job_id
$fn$;

CREATE FUNCTION private.ai_core_has_customer_identity(p_text text, p_staff_id bigint, p_organization_id bigint)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE v text := lower(coalesce(p_text, '')); s record;
BEGIN
  IF v ~ '[0-9]{8,}' OR v ~ '@' THEN RETURN true; END IF;
  FOR s IN SELECT lower(btrim(x)) AS x FROM (
      SELECT st.name AS x FROM public.org_staff st WHERE st.id = p_staff_id
      UNION ALL SELECT st.username FROM public.org_staff st WHERE st.id = p_staff_id
      UNION ALL SELECT o.name FROM public.org_organization o WHERE o.id = p_organization_id) t
  LOOP
    IF length(s.x) >= 4 AND position(s.x IN v) > 0 THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END
$fn$;

CREATE FUNCTION public.aka_agent_ai_core(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '20s' AS $fn$
DECLARE
  p jsonb := coalesce(p_payload, '{}'::jsonb); c jsonb := private.ai_core_config(); v_now timestamptz := clock_timestamp();
  j private.ai_core_jobs; v_role text; v_worker text; v_id bigint; v_token uuid; v_lease integer; v_res jsonb; v_out jsonb;
  v_kinds text[]; v_cand record; v_minutes integer; v_note text; v_topic text; v_region text; v_question text; v_key text; v_tid bigint;
  v_outcome text; v_n integer; v_url text; v_kind text; v_cert text; v_pub date; v_summary text; v_platform boolean; f record;
  v_content text; v_data jsonb; v_status text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_payload'); END IF;
  v_lease := private.ai_core_int(c, 'leaseSeconds', 300, 60, 1800);

  -- Hàng việc ------------------------------------------------------------------------------------------------------------------
  IF p_action = 'next' THEN
    v_role := p ->> 'role';
    v_worker := left(coalesce(nullif(p ->> 'workerId', ''), 'mac-dinh'), 80);
    IF v_role NOT IN ('xu_ly', 'trinh_sat', 'dieu_hanh') OR v_worker !~ '^[A-Za-z0-9._:-]{1,80}$' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_worker');
    END IF;
    INSERT INTO private.ai_core_workers (role, worker_id, last_seen_at) VALUES (v_role, v_worker, v_now)
    ON CONFLICT (role, worker_id) DO UPDATE SET last_seen_at = v_now;
    IF NOT private.ai_core_active(c) THEN RETURN jsonb_build_object('ok', true, 'job', NULL, 'mode', c ->> 'mode'); END IF;
    IF jsonb_typeof(p -> 'kinds') = 'array' THEN v_kinds := ARRAY(SELECT jsonb_array_elements_text(p -> 'kinds')); END IF;
    FOR v_cand IN
      SELECT j2.id, j2.staff_id FROM private.ai_core_jobs j2
       WHERE j2.role = v_role AND j2.status = 'cho' AND j2.available_at <= v_now AND (v_kinds IS NULL OR j2.kind = ANY (v_kinds))
         AND (j2.staff_id IS NULL OR NOT EXISTS (SELECT 1 FROM private.ai_core_jobs o WHERE o.staff_id = j2.staff_id AND o.status = 'dang_lam'))
       ORDER BY j2.priority, j2.available_at, j2.id
       LIMIT 5
    LOOP
      -- Một khách chỉ một việc đang làm tại một lúc (trí nhớ, phiếu không chồng nhau).
      IF v_cand.staff_id IS NOT NULL THEN
        CONTINUE WHEN NOT pg_try_advisory_xact_lock(hashtext('ai_core_staff'), hashtext(v_cand.staff_id::text));
        CONTINUE WHEN EXISTS (SELECT 1 FROM private.ai_core_jobs o WHERE o.staff_id = v_cand.staff_id AND o.status = 'dang_lam');
      END IF;
      v_token := gen_random_uuid();
      UPDATE private.ai_core_jobs SET status = 'dang_lam', claim_token = v_token, worker_id = v_worker, claimed_at = v_now,
             lease_until = v_now + make_interval(secs => v_lease), attempts = attempts + 1, updated_at = v_now
       WHERE id = (SELECT id FROM private.ai_core_jobs WHERE id = v_cand.id AND status = 'cho' FOR UPDATE SKIP LOCKED)
      RETURNING * INTO j;
      IF j.id IS NOT NULL THEN
        UPDATE private.ai_core_workers SET last_job_at = v_now WHERE role = v_role AND worker_id = v_worker;
        RETURN jsonb_build_object('ok', true, 'job', private.ai_core_job_view(j), 'mode', c ->> 'mode',
                                  'owner', CASE WHEN j.staff_id IS NOT NULL THEN jsonb_build_object('staffId', j.staff_id, 'organizationId', j.organization_id) END);
      END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'job', NULL, 'mode', c ->> 'mode');
  END IF;

  IF p_action = 'pending_counts' THEN
    RETURN jsonb_build_object('ok', true, 'mode', c ->> 'mode', 'roles', (
      SELECT coalesce(jsonb_object_agg(r.role, jsonb_build_object(
               'waiting', (SELECT count(*) FROM private.ai_core_jobs j2 WHERE j2.role = r.role AND j2.status = 'cho' AND j2.available_at <= v_now),
               'urgent', (SELECT count(*) FROM private.ai_core_jobs j2 WHERE j2.role = r.role AND j2.status = 'cho' AND j2.available_at <= v_now AND j2.priority = 1),
               'oldestSeconds', (SELECT floor(extract(epoch FROM v_now - min(j2.available_at))) FROM private.ai_core_jobs j2
                                  WHERE j2.role = r.role AND j2.status = 'cho' AND j2.available_at <= v_now),
               'lastSeenSeconds', (SELECT floor(extract(epoch FROM v_now - max(w.last_seen_at))) FROM private.ai_core_workers w WHERE w.role = r.role))), '{}'::jsonb)
        FROM unnest(ARRAY['xu_ly', 'trinh_sat', 'dieu_hanh']) AS r(role)));
  END IF;

  IF p_action IN ('progress', 'close', 'release', 'followup', 'delegate', 'owner') THEN
    j := private.ai_core_held(p, ARRAY['xu_ly', 'trinh_sat', 'dieu_hanh']);
    UPDATE private.ai_core_workers SET last_seen_at = v_now WHERE role = j.role AND worker_id = j.worker_id;
    IF p_action = 'owner' THEN
      RETURN jsonb_build_object('ok', true, 'role', j.role, 'kind', j.kind, 'staffId', j.staff_id, 'organizationId', j.organization_id,
               'campaignId', j.campaign_id, 'accountId', j.account_id, 'topicId', j.topic_id,
               'akachatAllowed', private.ai_core_chat_allowed(j.organization_id, c));
    END IF;
    IF p_action = 'progress' THEN
      UPDATE private.ai_core_jobs SET lease_until = v_now + make_interval(secs => v_lease), updated_at = v_now WHERE id = j.id;
      RETURN jsonb_build_object('ok', true, 'leaseUntil', v_now + make_interval(secs => v_lease));
    END IF;
    IF p_action = 'close' THEN
      v_outcome := nullif(p ->> 'outcome', '');
      IF v_outcome IS NOT NULL AND v_outcome NOT IN ('im_lang', 'ghi_nho', 'hen_lai', 'giao_vai', 'phieu_bao', 'bao_cao', 'tin_moi', 'khong_co_gi_moi') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'invalid_outcome');
      END IF;
      v_summary := left(btrim(coalesce(p ->> 'summary', '')), 1500);
      IF length(v_summary) < 5 THEN RETURN jsonb_build_object('ok', false, 'code', 'summary_required'); END IF;
      SELECT acts INTO v_data FROM private.ai_core_jobs WHERE id = j.id;
      -- Kết quả ghi rõ một hành động thì việc phải có hành động đó (ví dụ phieu_bao mà chưa nộp được phiếu nào).
      IF v_outcome IN ('phieu_bao', 'tin_moi', 'bao_cao', 'giao_vai', 'hen_lai', 'ghi_nho')
         AND (v_data ->> CASE v_outcome WHEN 'phieu_bao' THEN 'phieu' WHEN 'tin_moi' THEN 'tin' ELSE v_outcome END) IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'outcome_without_act');
      END IF;
      v_outcome := coalesce(v_outcome,
        CASE WHEN (v_data ->> 'phieu') IS NOT NULL THEN 'phieu_bao' WHEN (v_data ->> 'tin') IS NOT NULL THEN 'tin_moi'
             WHEN (v_data ->> 'bao_cao') IS NOT NULL THEN 'bao_cao' WHEN (v_data ->> 'giao_vai') IS NOT NULL THEN 'giao_vai'
             WHEN (v_data ->> 'hen_lai') IS NOT NULL THEN 'hen_lai' WHEN (v_data ->> 'ghi_nho') IS NOT NULL THEN 'ghi_nho'
             WHEN j.role = 'trinh_sat' THEN 'khong_co_gi_moi' ELSE 'im_lang' END);
      UPDATE private.ai_core_jobs SET status = 'xong', outcome = v_outcome, summary = v_summary, closed_at = v_now, lease_until = NULL,
             claim_token = NULL, updated_at = v_now WHERE id = j.id;
      UPDATE private.ai_core_workers SET jobs_done = jobs_done + 1 WHERE role = j.role AND worker_id = j.worker_id;
      IF j.role = 'trinh_sat' AND j.topic_id IS NOT NULL THEN
        UPDATE private.ai_core_topics SET last_scan_at = v_now, updated_at = v_now WHERE id = j.topic_id;
      END IF;
      RETURN jsonb_build_object('ok', true, 'outcome', v_outcome);
    END IF;
    IF p_action = 'release' THEN
      v_note := left(btrim(coalesce(p ->> 'reason', '')), 500);
      IF length(v_note) < 3 THEN RETURN jsonb_build_object('ok', false, 'code', 'reason_required'); END IF;
      UPDATE private.ai_core_jobs
         SET status = CASE WHEN attempts >= private.ai_core_int(c, 'maxAttempts', 3, 1, 10) THEN 'tra' ELSE 'cho' END,
             note = v_note, available_at = v_now + interval '2 minutes', claim_token = NULL, lease_until = NULL,
             closed_at = CASE WHEN attempts >= private.ai_core_int(c, 'maxAttempts', 3, 1, 10) THEN v_now END, updated_at = v_now
       WHERE id = j.id RETURNING status INTO v_status;
      RETURN jsonb_build_object('ok', true, 'status', v_status);
    END IF;
    IF p_action = 'followup' THEN
      v_minutes := CASE WHEN (p ->> 'afterMinutes') ~ '^[0-9]{1,6}$' THEN (p ->> 'afterMinutes')::integer END;
      IF v_minutes IS NULL OR v_minutes < 5 OR v_minutes > 43200 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_after_minutes'); END IF;
      v_note := left(btrim(coalesce(p ->> 'note', '')), 500);
      IF length(v_note) < 5 THEN RETURN jsonb_build_object('ok', false, 'code', 'note_required'); END IF;
      IF private.ai_core_mask(v_note, 500) <> v_note THEN RETURN jsonb_build_object('ok', false, 'code', 'recipient_data'); END IF;
      IF j.staff_id IS NOT NULL AND (SELECT count(*) FROM private.ai_core_jobs o WHERE o.staff_id = j.staff_id AND o.kind = 'hen_lai' AND o.status = 'cho') >= 20 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'too_many_followups');
      END IF;
      v_id := private.ai_core_enqueue(j.role, 'hen_lai', j.staff_id, j.organization_id, j.campaign_id, j.account_id, j.topic_id, 2,
                jsonb_build_object('note', v_note, 'fromJobId', j.id, 'fromKind', j.kind, 'scheduledFor', v_now + make_interval(mins => v_minutes))
                  || CASE WHEN j.kind = 'tim_tin' OR j.role = 'trinh_sat' THEN jsonb_build_object('topic', j.payload ->> 'topic', 'region', j.payload ->> 'region') ELSE '{}'::jsonb END,
                NULL, v_now + make_interval(mins => v_minutes), v_now + make_interval(mins => v_minutes) + interval '1 day', j.id);
      PERFORM private.ai_core_act(j.id, 'hen_lai');
      RETURN jsonb_build_object('ok', true, 'followupJobId', v_id, 'at', v_now + make_interval(mins => v_minutes));
    END IF;
    IF p_action = 'delegate' THEN
      IF p ->> 'toRole' = 'trinh_sat' THEN
        IF j.role <> 'xu_ly' THEN RETURN jsonb_build_object('ok', false, 'code', 'wrong_role'); END IF;
        v_topic := btrim(regexp_replace(coalesce(p ->> 'topic', ''), '\s+', ' ', 'g'));
        v_region := nullif(btrim(regexp_replace(coalesce(p ->> 'region', ''), '\s+', ' ', 'g')), '');
        v_question := nullif(left(btrim(coalesce(p ->> 'question', '')), 300), '');
        IF length(v_topic) < 2 OR length(v_topic) > 120 OR length(coalesce(v_region, '')) > 80 THEN
          RETURN jsonb_build_object('ok', false, 'code', 'invalid_topic');
        END IF;
        -- Trinh sát không được nhận danh tính khách.
        IF private.ai_core_has_customer_identity(v_topic || ' ' || coalesce(v_region, '') || ' ' || coalesce(v_question, ''), j.staff_id, j.organization_id) THEN
          RETURN jsonb_build_object('ok', false, 'code', 'customer_identity');
        END IF;
        v_key := lower(v_topic) || '|' || lower(coalesce(v_region, ''));
        INSERT INTO private.ai_core_topics (topic_key, name, region, last_question, next_scan_at)
        VALUES (v_key, v_topic, v_region, v_question, v_now + interval '24 hours')
        ON CONFLICT (topic_key) DO UPDATE SET last_question = coalesce(EXCLUDED.last_question, private.ai_core_topics.last_question),
             is_active = true, updated_at = v_now
        RETURNING id INTO v_tid;
        INSERT INTO private.ai_core_topic_followers (topic_id, staff_id, organization_id) VALUES (v_tid, j.staff_id, j.organization_id)
        ON CONFLICT (topic_id, staff_id) DO UPDATE SET renewed_at = v_now;
        v_id := private.ai_core_enqueue('trinh_sat', 'tim_tin', NULL, NULL, NULL, NULL, v_tid, 2,
                  jsonb_build_object('topic', v_topic, 'region', v_region, 'question', v_question,
                                     'since', coalesce((SELECT t.last_scan_at FROM private.ai_core_topics t WHERE t.id = v_tid), v_now - interval '14 days')),
                  'chude:' || v_tid || ':' || to_char(v_now AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD"T"HH24'),
                  v_now, v_now + interval '12 hours');
        PERFORM private.ai_core_act(j.id, 'giao_vai');
        RETURN jsonb_build_object('ok', true, 'topicId', v_tid, 'jobId', v_id, 'alreadyQueued', v_id IS NULL);
      ELSIF p ->> 'toRole' = 'dieu_hanh' THEN
        v_note := left(btrim(coalesce(p ->> 'note', '')), 1000);
        IF length(v_note) < 5 THEN RETURN jsonb_build_object('ok', false, 'code', 'note_required'); END IF;
        IF j.staff_id IS NOT NULL AND private.ai_core_has_customer_identity(v_note, j.staff_id, j.organization_id) THEN
          RETURN jsonb_build_object('ok', false, 'code', 'customer_identity');
        END IF;
        v_id := private.ai_core_enqueue('dieu_hanh', 'bao_dieu_hanh', NULL, NULL, NULL, NULL, NULL, 2,
                  jsonb_build_object('note', v_note, 'fromRole', j.role, 'fromKind', j.kind), NULL, v_now, v_now + interval '2 days', j.id);
        PERFORM private.ai_core_act(j.id, 'giao_vai');
        RETURN jsonb_build_object('ok', true, 'jobId', v_id);
      END IF;
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_target_role');
    END IF;
  END IF;

  -- Bộ xử lý: bối cảnh, dữ liệu, phiếu ---------------------------------------------------------------------------------------------
  IF p_action IN ('summary', 'memory_read', 'memory_write', 'notices_recent', 'forecast', 'baseline', 'chat_waiting', 'chat_read',
                  'notice_check', 'notice_submit') THEN
    j := private.ai_core_held(p, ARRAY['xu_ly']);
    UPDATE private.ai_core_workers SET last_seen_at = v_now WHERE role = j.role AND worker_id = j.worker_id;
    IF p_action = 'summary' THEN RETURN jsonb_build_object('ok', true) || private.ai_core_summary(j.staff_id, j.organization_id, v_now); END IF;
    IF p_action = 'forecast' THEN RETURN jsonb_build_object('ok', true) || private.ai_core_forecast(j.staff_id, j.organization_id, v_now); END IF;
    IF p_action = 'notices_recent' THEN
      RETURN jsonb_build_object('ok', true) || private.ai_core_notices_recent(j.staff_id,
        CASE WHEN (p ->> 'days') ~ '^[0-9]{1,2}$' THEN (p ->> 'days')::integer ELSE 14 END, v_now);
    END IF;
    IF p_action = 'baseline' THEN
      RETURN private.ai_core_baseline(j.staff_id,
        CASE WHEN (p ->> 'campaignId') ~ '^[1-9][0-9]{0,17}$' THEN (p ->> 'campaignId')::bigint ELSE j.campaign_id END, v_now);
    END IF;
    IF p_action = 'chat_waiting' THEN RETURN private.ai_core_chat_waiting(j.staff_id, j.organization_id, v_now); END IF;
    IF p_action = 'chat_read' THEN
      RETURN private.ai_core_chat_read(j.staff_id, j.organization_id, p ->> 'conversationId',
        CASE WHEN (p ->> 'limit') ~ '^[0-9]{1,2}$' THEN (p ->> 'limit')::integer ELSE 30 END, v_now);
    END IF;
    IF p_action = 'memory_read' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'content', m.content, 'evidence', m.evidence, 'confirmed', m.confirmed,
               'updatedAt', m.updated_at) ORDER BY m.key), '[]'::jsonb) INTO v_res
        FROM private.ai_core_memory m WHERE m.staff_id = j.staff_id;
      RETURN jsonb_build_object('ok', true, 'memory', v_res);
    END IF;
    IF p_action = 'memory_write' THEN
      v_key := lower(btrim(coalesce(p ->> 'key', '')));
      IF v_key !~ '^[a-z0-9][a-z0-9_:.-]{0,79}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_key'); END IF;
      IF coalesce(p ->> 'remove', 'false') = 'true' THEN
        DELETE FROM private.ai_core_memory WHERE staff_id = j.staff_id AND key = v_key;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        RETURN jsonb_build_object('ok', true, 'removed', v_n);
      END IF;
      v_content := btrim(coalesce(p ->> 'content', ''));
      v_note := nullif(left(btrim(coalesce(p ->> 'evidence', '')), 1000), '');
      IF length(v_content) < 1 OR length(v_content) > 2000 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_content'); END IF;
      -- Không ghi số điện thoại, mã người nhận, email.
      IF private.ai_core_mask(v_content, 2000) <> btrim(regexp_replace(v_content, '\s+', ' ', 'g'))
         OR (v_note IS NOT NULL AND private.ai_core_mask(v_note, 1000) <> btrim(regexp_replace(v_note, '\s+', ' ', 'g'))) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'recipient_data');
      END IF;
      IF NOT EXISTS (SELECT 1 FROM private.ai_core_memory m WHERE m.staff_id = j.staff_id AND m.key = v_key)
         AND (SELECT count(*) FROM private.ai_core_memory m WHERE m.staff_id = j.staff_id) >= 200 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'memory_full');
      END IF;
      INSERT INTO private.ai_core_memory (staff_id, organization_id, key, content, evidence, confirmed, source_job_id, created_at, updated_at)
      VALUES (j.staff_id, j.organization_id, v_key, v_content, v_note, coalesce(p ->> 'confirmed', 'false') = 'true', j.id, v_now, v_now)
      ON CONFLICT (staff_id, key) DO UPDATE SET content = EXCLUDED.content, evidence = EXCLUDED.evidence, confirmed = EXCLUDED.confirmed,
           source_job_id = EXCLUDED.source_job_id, updated_at = v_now;
      PERFORM private.ai_core_act(j.id, 'ghi_nho');
      RETURN jsonb_build_object('ok', true, 'key', v_key);
    END IF;
    IF p_action IN ('notice_check', 'notice_submit') THEN
      v_res := private.ai_core_notice_validate(j, p -> 'notice', v_now);
      IF p_action = 'notice_check' THEN RETURN jsonb_build_object('ok', true, 'valid', (v_res ->> 'ok')::boolean, 'errors', v_res -> 'errors',
                                                                    'notice', v_res -> 'notice', 'mode', c ->> 'mode'); END IF;
      v_out := v_res -> 'notice';
      IF NOT (v_res ->> 'ok')::boolean THEN
        IF v_out ->> 'code' IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9') THEN
          INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, campaign_id, account_id, subject_key, title, body,
              evidence, actions, urgency, status, reason, errors)
          VALUES (j.id, j.staff_id, j.organization_id, v_out ->> 'code', (v_out ->> 'campaignId')::bigint, (v_out ->> 'accountId')::bigint,
              coalesce(v_out ->> 'subject', 'staff'), left(coalesce(v_out ->> 'title', ''), 200), left(coalesce(v_out ->> 'body', ''), 2000),
              coalesce(v_out -> 'evidence', '[]'::jsonb), coalesce(v_out -> 'actions', '[]'::jsonb),
              CASE WHEN v_out ->> 'urgency' IN ('gap', 'trong_ngay', 'khi_ranh', 'buoi_sang') THEN v_out ->> 'urgency' ELSE 'trong_ngay' END,
              'tu_choi', 'kiem_khong_qua', v_res -> 'errors');
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'notice_invalid', 'errors', v_res -> 'errors');
      END IF;
      INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, campaign_id, account_id, subject_key, title, body, evidence,
          actions, urgency, status, send_after)
      VALUES (j.id, j.staff_id, j.organization_id, v_out ->> 'code', (v_out ->> 'campaignId')::bigint, (v_out ->> 'accountId')::bigint,
          v_out ->> 'subject', v_out ->> 'title', v_out ->> 'body', v_out -> 'evidence', v_out -> 'actions', v_out ->> 'urgency', 'cho_gui',
          (v_out ->> 'sendAfter')::timestamptz)
      RETURNING id INTO v_id;
      PERFORM private.ai_core_act(j.id, 'phieu');
      RETURN jsonb_build_object('ok', true, 'noticeId', v_id, 'sendAfter', v_out ->> 'sendAfter', 'mode', c ->> 'mode',
               'willSend', c ->> 'mode' = 'send');
    END IF;
  END IF;

  -- Trinh sát thị trường ---------------------------------------------------------------------------------------------------------
  IF p_action IN ('topic_known', 'news_submit') THEN
    j := private.ai_core_held(p, ARRAY['trinh_sat']);
    UPDATE private.ai_core_workers SET last_seen_at = v_now WHERE role = j.role AND worker_id = j.worker_id;
    IF j.topic_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'job_without_topic'); END IF;
    IF p_action = 'topic_known' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object('summary', nw.summary, 'url', nw.url, 'publishedOn', nw.published_on, 'kind', nw.kind,
               'certainty', nw.certainty, 'savedAt', nw.created_at) ORDER BY nw.created_at DESC), '[]'::jsonb) INTO v_res
        FROM (SELECT * FROM private.ai_core_news nw WHERE nw.topic_id = j.topic_id ORDER BY nw.created_at DESC LIMIT 50) nw;
      SELECT jsonb_build_object('name', t.name, 'region', t.region, 'lastQuestion', t.last_question, 'lastScanAt', t.last_scan_at,
               'platform', t.is_platform) INTO v_out FROM private.ai_core_topics t WHERE t.id = j.topic_id;
      RETURN jsonb_build_object('ok', true, 'topic', v_out, 'known', v_res);
    END IF;
    -- news_submit
    v_summary := btrim(regexp_replace(coalesce(p -> 'news' ->> 'summary', ''), '\s+', ' ', 'g'));
    v_url := btrim(coalesce(p -> 'news' ->> 'url', ''));
    v_kind := p -> 'news' ->> 'kind';
    v_cert := p -> 'news' ->> 'certainty';
    BEGIN v_pub := nullif(p -> 'news' ->> 'publishedOn', '')::date; EXCEPTION WHEN others THEN v_pub := NULL; END;
    IF length(v_summary) < 10 OR length(v_summary) > 500 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_summary'); END IF;
    IF v_url !~ '^https?://[^\s]{3,}$' OR length(v_url) > 1000 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_url'); END IF;
    IF v_kind NOT IN ('gia', 'tien_do', 'phap_ly', 'chinh_sach', 'khuyen_mai', 'doi_thu', 'nen_tang') THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_kind'); END IF;
    IF v_cert NOT IN ('cao', 'vua', 'thap') THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_certainty'); END IF;
    IF v_pub IS NOT NULL AND (v_pub > (v_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 1 OR v_pub < (v_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 14) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'too_old_or_future');
    END IF;
    IF v_pub IS NULL AND v_cert <> 'thap' THEN RETURN jsonb_build_object('ok', false, 'code', 'no_date_must_be_low_certainty'); END IF;
    INSERT INTO private.ai_core_news (topic_id, summary, url, published_on, kind, certainty, job_id)
    VALUES (j.topic_id, private.ai_core_mask(v_summary, 500), v_url, v_pub, v_kind, v_cert, j.id)
    ON CONFLICT (topic_id, url) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RETURN jsonb_build_object('ok', true, 'duplicate', true); END IF;
    PERFORM private.ai_core_act(j.id, 'tin');
    SELECT t.is_platform INTO v_platform FROM private.ai_core_topics t WHERE t.id = j.topic_id;
    v_n := 0;
    IF v_platform OR v_kind = 'nen_tang' THEN
      PERFORM private.ai_core_enqueue('dieu_hanh', 'tin_nen_tang', NULL, NULL, NULL, NULL, j.topic_id, 2,
        jsonb_build_object('newsId', v_id, 'topic', j.payload ->> 'topic', 'summary', v_summary, 'url', v_url, 'kind', v_kind, 'certainty', v_cert,
                           'publishedOn', v_pub), 'nentang:' || v_id, v_now, v_now + interval '2 days');
    ELSIF v_cert <> 'thap' THEN
      -- Chuyển tin cho Bộ xử lý của từng khách theo chủ đề (Trinh sát không biết là ai).
      FOR f IN SELECT fo.staff_id, fo.organization_id FROM private.ai_core_topic_followers fo
                WHERE fo.topic_id = j.topic_id AND fo.renewed_at > v_now - interval '30 days' LIMIT 500 LOOP
        CONTINUE WHEN NOT private.ai_core_in_audience(f.staff_id, f.organization_id, c);
        IF private.ai_core_enqueue('xu_ly', 'tin_thi_truong', f.staff_id, f.organization_id, NULL, NULL, j.topic_id, 3,
             jsonb_build_object('newsId', v_id, 'topic', j.payload ->> 'topic', 'region', j.payload ->> 'region', 'summary', v_summary, 'url', v_url,
                                'kind', v_kind, 'certainty', v_cert, 'publishedOn', v_pub),
             'tin:' || v_id || ':' || f.staff_id, v_now, v_now + interval '2 days') IS NOT NULL THEN v_n := v_n + 1; END IF;
      END LOOP;
    END IF;
    RETURN jsonb_build_object('ok', true, 'newsId', v_id, 'forwarded', v_n);
  END IF;

  -- Điều hành -------------------------------------------------------------------------------------------------------------------
  IF p_action IN ('overview', 'notice_sample', 'report_write', 'report_list') THEN
    j := private.ai_core_held(p, ARRAY['dieu_hanh']);
    UPDATE private.ai_core_workers SET last_seen_at = v_now WHERE role = j.role AND worker_id = j.worker_id;
    IF p_action = 'overview' THEN
      RETURN jsonb_build_object('ok', true) || private.ai_core_overview(CASE WHEN (p ->> 'hours') ~ '^[0-9]{1,3}$' THEN (p ->> 'hours')::integer ELSE 24 END, v_now);
    END IF;
    IF p_action = 'notice_sample' THEN
      v_n := CASE WHEN (p ->> 'n') ~ '^[0-9]{1,2}$' THEN least(30, greatest(1, (p ->> 'n')::integer)) ELSE 20 END;
      SELECT coalesce(jsonb_agg(jsonb_build_object('sampleId', n.id, 'code', n.code, 'title', n.title, 'body', private.ai_core_mask(n.body, 700),
               'evidence', n.evidence, 'actions', (SELECT coalesce(jsonb_agg(a ->> 'kind'), '[]'::jsonb) FROM jsonb_array_elements(n.actions) a),
               'urgency', n.urgency, 'status', n.status, 'reason', n.reason, 'errors', n.errors, 'read', an.read_at IS NOT NULL,
               'clicked', EXISTS (SELECT 1 FROM public.auto_notification_events e WHERE e.notification_id = n.notification_id
                                    AND e.event IN ('action_click', 'push_open', 'toast_click')),
               'jobKind', (SELECT jj.kind FROM private.ai_core_jobs jj WHERE jj.id = n.job_id))), '[]'::jsonb) INTO v_res
        FROM (SELECT * FROM private.ai_core_notices n
               WHERE n.created_at > v_now - make_interval(days => CASE WHEN (p ->> 'days') ~ '^[0-9]{1,2}$' THEN greatest(1, least(30, (p ->> 'days')::integer)) ELSE 1 END)
               ORDER BY random() LIMIT v_n) n
        LEFT JOIN public.auto_notifications an ON an.id = n.notification_id;
      RETURN jsonb_build_object('ok', true, 'sample', v_res);
    END IF;
    IF p_action = 'report_list' THEN
      -- Điều hành đọc lại báo cáo ngày / bài học / báo quản trị đã ghi (so với hôm qua, không đề xuất trùng). Mới nhất trước.
      v_kind := nullif(p ->> 'reportKind', '');
      IF v_kind IS NOT NULL AND v_kind NOT IN ('bao_cao_ngay', 'bai_hoc', 'bao_quan_tri') THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_kind'); END IF;
      v_n := CASE WHEN (p ->> 'limit') ~ '^[0-9]{1,2}$' THEN least(20, greatest(1, (p ->> 'limit')::integer)) ELSE 10 END;
      SELECT coalesce(jsonb_agg(jsonb_build_object('reportId', r.id, 'kind', r.kind, 'source', r.source, 'status', r.status, 'content', r.content,
               'data', r.data, 'createdAt', r.created_at, 'decidedAt', r.decided_at) ORDER BY r.id DESC), '[]'::jsonb) INTO v_res
        FROM (SELECT * FROM private.ai_core_reports r
               WHERE (v_kind IS NULL OR r.kind = v_kind)
                 AND r.created_at > v_now - make_interval(days => CASE WHEN (p ->> 'days') ~ '^[0-9]{1,2}$' THEN greatest(1, least(90, (p ->> 'days')::integer)) ELSE 7 END)
               ORDER BY r.id DESC LIMIT v_n) r;
      RETURN jsonb_build_object('ok', true, 'items', v_res);
    END IF;
    -- report_write
    v_kind := p ->> 'kind';
    v_content := btrim(coalesce(p ->> 'content', ''));
    v_data := CASE WHEN jsonb_typeof(p -> 'data') = 'object' THEN p -> 'data' ELSE '{}'::jsonb END;
    IF v_kind NOT IN ('bao_cao_ngay', 'bai_hoc', 'bao_quan_tri') THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_kind'); END IF;
    IF length(v_content) < 5 OR length(v_content) > 4000 OR length(v_data::text) > 20000 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_content'); END IF;
    IF v_kind = 'bao_quan_tri' AND (SELECT count(*) FROM private.ai_core_reports r WHERE r.kind = 'bao_quan_tri' AND r.source = 'dieu_hanh'
                                      AND r.created_at > v_now - interval '24 hours') >= 10 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'too_many_alerts');
    END IF;
    INSERT INTO private.ai_core_reports (kind, source, content, data, status, job_id)
    VALUES (v_kind, 'dieu_hanh', private.ai_core_mask(v_content, 4000), v_data,
            CASE v_kind WHEN 'bai_hoc' THEN 'cho_duyet' WHEN 'bao_quan_tri' THEN 'moi' ELSE 'luu' END, j.id)
    RETURNING id INTO v_id;
    PERFORM private.ai_core_act(j.id, 'bao_cao');
    RETURN jsonb_build_object('ok', true, 'reportId', v_id);
  END IF;

  -- API Web: báo quản trị qua Lark, trang quản trị ----------------------------------------------------------------------------------
  IF p_action = 'alerts_pending' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'source', r.source, 'content', r.content, 'createdAt', r.created_at) ORDER BY r.id), '[]'::jsonb)
      INTO v_res FROM (SELECT * FROM private.ai_core_reports r WHERE r.kind = 'bao_quan_tri' AND r.status IN ('moi', 'loi_bao') AND r.attempts < 5
                        ORDER BY r.id LIMIT 20) r;
    RETURN jsonb_build_object('ok', true, 'alerts', v_res);
  END IF;
  IF p_action = 'alert_mark' THEN
    IF coalesce(p ->> 'id', '') !~ '^[1-9][0-9]{0,17}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_id'); END IF;
    UPDATE private.ai_core_reports SET status = CASE WHEN coalesce(p ->> 'sent', 'false') = 'true' THEN 'da_bao' ELSE 'loi_bao' END,
           attempts = attempts + 1, last_error = left(p ->> 'error', 300), updated_at = v_now
     WHERE id = (p ->> 'id')::bigint AND kind = 'bao_quan_tri';
    RETURN jsonb_build_object('ok', true);
  END IF;
  IF p_action LIKE 'admin\_%' THEN RETURN private.ai_core_admin(p_action, p, c, v_now); END IF;

  RETURN jsonb_build_object('ok', false, 'code', 'invalid_action');
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM LIKE 'ai_core:%' THEN RETURN jsonb_build_object('ok', false, 'code', substr(SQLERRM, 9)); END IF;
  RAISE;
END
$fn$;

-- 12. Quyền ------------------------------------------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION private.ai_core_config(), private.ai_core_active(jsonb), private.ai_core_producer(jsonb, text),
  private.ai_core_int(jsonb, text, integer, integer, integer), private.ai_core_time(jsonb, text, time),
  private.ai_core_in_audience(bigint, bigint, jsonb), private.ai_core_chat_allowed(bigint, jsonb), private.ai_core_mask(text, integer),
  private.ai_core_mask_obj(jsonb), private.ai_core_at(date, time), private.ai_core_state_get(text), private.ai_core_state_set(text, jsonb),
  private.ai_core_enqueue(text, text, bigint, bigint, bigint, bigint, bigint, integer, jsonb, text, timestamptz, timestamptz, bigint),
  private.ai_core_signal_label(text), private.ai_core_signal_hold(), private.ai_core_signal_job(), private.ai_core_campaign_done(),
  private.ai_core_summary(bigint, bigint, timestamptz), private.ai_core_forecast(bigint, bigint, timestamptz),
  private.ai_core_baseline(bigint, bigint, timestamptz), private.ai_core_notices_recent(bigint, integer, timestamptz),
  private.ai_core_chat_waiting(bigint, bigint, timestamptz), private.ai_core_chat_read(bigint, bigint, text, integer, timestamptz),
  private.ai_core_code_label(text), private.ai_core_default_urgency(text), private.ai_core_send_after(text, timestamptz),
  private.ai_core_numbers(text), private.ai_core_notice_validate(private.ai_core_jobs, jsonb, timestamptz),
  private.ai_core_emit(bigint, boolean, timestamptz), private.ai_core_dispatch(timestamptz, jsonb, interval),
  private.ai_core_produce_daily(timestamptz, jsonb, interval), private.ai_core_produce_forecast(timestamptz, jsonb, interval),
  private.ai_core_produce_ops(timestamptz, jsonb), private.ai_core_tick(timestamptz), private.ai_core_overview(integer, timestamptz),
  private.ai_core_fail(text), private.ai_core_held(jsonb, text[]), private.ai_core_job_view(private.ai_core_jobs),
  private.ai_core_act(bigint, text, integer), private.ai_core_has_customer_identity(text, bigint, bigint),
  private.ai_core_staff_label(bigint, bigint), private.ai_core_admin_job_row(private.ai_core_jobs, boolean),
  private.ai_core_admin_notice_row(private.ai_core_notices), private.ai_core_admin_report_row(private.ai_core_reports),
  private.ai_core_config_patch(jsonb), private.ai_core_admin(text, jsonb, jsonb, timestamptz), private.ai_core_config_history(),
  private.ai_core_fold(text), private.ai_core_phone_digits(text)
  FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION public.aka_agent_ai_core(text, jsonb) FROM PUBLIC, anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_ai_core(text, jsonb) TO service_role;

-- 13. Job mỗi phút (pg_cron có trên production; DB thử không có thì bỏ qua) -------------------------------------------------
DO $cron$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL AND to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-ai-core') THEN
      PERFORM cron.schedule('aka-agent-ai-core', '* * * * *', 'select private.ai_core_tick(clock_timestamp())');
    END IF;
  END IF;
END
$cron$;

-- 14. Nới ràng buộc mã và tạo trigger sau cùng: ALTER / CREATE TRIGGER khoá auto_assistant_signal_prefs, auto_campaigns,
--     auto_assistant_signals (chặn ghi) tới hết giao dịch,
--     nên đặt ngay trước COMMIT để khoá chỉ giữ vài mili giây (bài học V495).
ALTER TABLE private.auto_assistant_signal_prefs DROP CONSTRAINT auto_assistant_signal_prefs_code_check;
ALTER TABLE private.auto_assistant_signal_prefs ADD CONSTRAINT auto_assistant_signal_prefs_code_check CHECK (code = ANY (ARRAY[
  'A1'::text, 'A2'::text, 'A3'::text, 'A4'::text, 'A5'::text, 'A6'::text,
  'K1'::text, 'K2'::text, 'K3'::text, 'K4'::text, 'K5'::text, 'K6'::text, 'K7'::text, 'K8'::text, 'K9'::text]));

CREATE TRIGGER trg_aka_agent_ai_core_signal_hold
  BEFORE INSERT OR UPDATE OF status ON private.auto_assistant_signals
  FOR EACH ROW WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION private.ai_core_signal_hold();

CREATE TRIGGER trg_aka_agent_ai_core_signal_job
  AFTER INSERT ON private.auto_assistant_signals
  FOR EACH ROW EXECUTE FUNCTION private.ai_core_signal_job();

CREATE TRIGGER trg_aka_agent_ai_core_campaign_done
  AFTER UPDATE OF status ON public.auto_campaigns
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'hoàn thành'
                     AND NEW.is_delete IS NOT TRUE AND NEW.staff_id IS NOT NULL)
  EXECUTE FUNCTION private.ai_core_campaign_done();

DO $post$
BEGIN
  IF (SELECT value FROM public.auto_system_settings WHERE key = 'ai_core.config') IS NULL THEN
    RAISE EXCEPTION 'V739: thiếu thiết lập ai_core.config';
  END IF;
  IF has_function_privilege('anon', 'public.aka_agent_ai_core(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_ai_core(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'public.aka_agent_ai_core(text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V739: RPC lộ quyền';
  END IF;
  IF has_table_privilege('service_role', 'private.ai_core_jobs', 'SELECT') OR has_table_privilege('anon', 'private.ai_core_memory', 'SELECT') THEN
    RAISE EXCEPTION 'V739: bảng lộ quyền';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_aka_agent_ai_core_signal_hold', 'trg_aka_agent_ai_core_signal_job',
        'trg_aka_agent_ai_core_campaign_done')) <> 3 THEN
    RAISE EXCEPTION 'V739: thiếu trigger';
  END IF;
END
$post$;

COMMIT;
