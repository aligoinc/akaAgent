-- V692: Bot từ khoá (đợt đầu: Messenger của tài khoản Facebook cá nhân, kênh `facebook_messenger`).
-- Phương án: docs/KEYWORD_BOT_FACEBOOK_PLAN.md (bản 7); ghi chú DB: docs/KEYWORD_BOT_DB_V692.md.
--
-- Bot là bộ quy tắc của một nhân viên, áp dụng cho một hoặc nhiều "nơi" (tài khoản + kênh + endpoint). App Desktop nghe tin, so từ
-- khoá trên máy, xin gửi ở đây (chống trùng theo mã câu hỏi) rồi báo kết quả. Không đọc / ghi hạn mức, chiến dịch, engine.
--
-- Chỉ thêm đối tượng mới: 6 bảng, một dòng auto_system_settings, hàm private.aka_agent_keyword_bot*, một RPC
-- public.aka_agent_desktop_keyword_bot (chỉ aka_agent_desktop), một job dọn. Không sửa hàm / bảng có sẵn, không khoá ngoại sang
-- bảng khác, không trigger. Công tắc `keyword_bot` đặt off: không ai dùng được tới khi đổi.
-- DDL làm PostgREST nạp lại schema: apply buổi tối, ngoài giờ cao điểm. Block và element của Messenger ở V693.

BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '2min';

DO $preflight$
DECLARE
  v_missing text;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v692\_%') THEN
    RAISE EXCEPTION 'v692 already recorded in the migration ledger';
  END IF;
  SELECT string_agg(t, ', ') INTO v_missing FROM unnest(ARRAY['public.auto_keyword_bots', 'public.auto_keyword_bot_targets',
    'public.auto_keyword_bot_rules', 'public.auto_keyword_bot_rule_media', 'public.auto_keyword_bot_runs',
    'public.auto_keyword_bot_exclusions']) t WHERE to_regclass(t) IS NOT NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'v692 tables already exist: %', v_missing;
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'keyword_bot') THEN
    RAISE EXCEPTION 'v692 setting keyword_bot already exists';
  END IF;
  SELECT string_agg(f, ', ') INTO v_missing FROM unnest(ARRAY[
    'private.aka_agent_desktop_data_context()', 'private.app_access_packages(bigint,text,text)',
    'public.aka_agent_app_access_account_allowed(bigint,text)']) AS f WHERE to_regprocedure(f) IS NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'v692 needs functions: %', v_missing;
  END IF;
  SELECT string_agg(c, ', ') INTO v_missing FROM unnest(ARRAY[
    'auto_accounts.staff_id', 'auto_accounts.organization_id', 'auto_accounts.flatform_type', 'auto_accounts.login_status',
    'auto_accounts.is_delete', 'auto_accounts.proxy_id', 'auto_accounts.name', 'auto_media_files.staff_id',
    'auto_media_files.cloud_url', 'auto_media_files.mime_type', 'auto_media_files.size_bytes', 'auto_media_files.original_name',
    'auto_media_files.is_delete', 'org_staff.is_admin_akabiz', 'org_staff.is_active', 'org_staff.deleted_at']) AS c
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns ic WHERE ic.table_schema = 'public'
                    AND ic.table_name = split_part(c, '.', 1) AND ic.column_name = split_part(c, '.', 2));
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'v692 needs columns: %', v_missing;
  END IF;
END
$preflight$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Bảng. "Nơi áp dụng" = account_id + channel + endpoint_key (endpoint_key '' = chính tài khoản; sau này là mã Page).
-- ---------------------------------------------------------------------------------------------------------------------

CREATE TABLE public.auto_keyword_bots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  is_enabled boolean NOT NULL DEFAULT false,
  reply_when_staff_answered boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX uq_auto_keyword_bots_staff_name ON public.auto_keyword_bots (staff_id, lower(btrim(name))) WHERE deleted_at IS NULL;

CREATE TABLE public.auto_keyword_bot_targets (
  account_id bigint NOT NULL,
  channel text NOT NULL,
  endpoint_key text NOT NULL DEFAULT '',
  bot_id bigint NOT NULL REFERENCES public.auto_keyword_bots (id),
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  wait_seconds integer NOT NULL DEFAULT 20 CHECK (wait_seconds BETWEEN 5 AND 3600),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(settings) = 'object'),
  paused_until timestamptz,
  pause_code text CHECK (pause_code IS NULL OR char_length(pause_code) <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT auto_keyword_bot_targets_pkey PRIMARY KEY (account_id, channel, endpoint_key),
  CONSTRAINT auto_keyword_bot_targets_channel_check CHECK (channel IN ('facebook_messenger')),
  CONSTRAINT auto_keyword_bot_targets_endpoint_check CHECK (char_length(endpoint_key) <= 100)
);
CREATE INDEX idx_auto_keyword_bot_targets_bot ON public.auto_keyword_bot_targets (bot_id);
CREATE INDEX idx_auto_keyword_bot_targets_staff ON public.auto_keyword_bot_targets (staff_id);

CREATE TABLE public.auto_keyword_bot_rules (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bot_id bigint NOT NULL REFERENCES public.auto_keyword_bots (id),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  is_enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 999),
  conditions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(conditions) = 'array'),
  match_whole_word boolean NOT NULL DEFAULT true,
  match_ignore_accents boolean NOT NULL DEFAULT true,
  reply_text text NOT NULL DEFAULT '' CHECK (char_length(reply_text) <= 4000),
  min_gap_minutes integer NOT NULL DEFAULT 0 CHECK (min_gap_minutes BETWEEN 0 AND 525600),
  -- Bản của khuôn điều kiện / trả lời. App gửi bản cao nhất nó hiểu; DB không giao bot có quy tắc cao hơn cho app đó.
  format_version integer NOT NULL DEFAULT 1 CHECK (format_version BETWEEN 1 AND 1000),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX idx_auto_keyword_bot_rules_bot ON public.auto_keyword_bot_rules (bot_id, sort_order) WHERE deleted_at IS NULL;

CREATE TABLE public.auto_keyword_bot_rule_media (
  rule_id bigint NOT NULL REFERENCES public.auto_keyword_bot_rules (id),
  sort_order integer NOT NULL CHECK (sort_order BETWEEN 0 AND 49),
  auto_media_file_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (rule_id, sort_order),
  UNIQUE (rule_id, auto_media_file_id)
);

CREATE TABLE public.auto_keyword_bot_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL,
  channel text NOT NULL,
  endpoint_key text NOT NULL DEFAULT '',
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  bot_id bigint NOT NULL,
  bot_revision integer,
  rule_id bigint,
  rule_name text,
  question_key text NOT NULL CHECK (char_length(question_key) BETWEEN 1 AND 200),
  conversation_key text NOT NULL CHECK (char_length(conversation_key) BETWEEN 1 AND 200),
  customer_key text CHECK (customer_key IS NULL OR char_length(customer_key) <= 200),
  customer_name text CHECK (customer_name IS NULL OR char_length(customer_name) <= 200),
  question_text text CHECK (question_text IS NULL OR char_length(question_text) <= 500),
  question_first_at timestamptz,
  question_last_at timestamptz,
  matched_keywords text[] NOT NULL DEFAULT ARRAY[]::text[] CHECK (cardinality(matched_keywords) <= 200),
  status text NOT NULL,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array'),
  reason_code text CHECK (reason_code IS NULL OR char_length(reason_code) <= 100),
  error_message text CHECK (error_message IS NULL OR char_length(error_message) <= 500),
  runner text CHECK (runner IS NULL OR char_length(runner) <= 100),
  claim_token uuid,
  sent_at timestamptz,
  data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Chống trả lời trùng: mỗi câu hỏi của một nơi một dòng, không theo bot (chuyển tài khoản sang bot khác cũng không trả lời lại).
  CONSTRAINT uq_auto_keyword_bot_runs_question UNIQUE (account_id, channel, endpoint_key, question_key),
  CONSTRAINT auto_keyword_bot_runs_status_check CHECK (status IN ('pending', 'processing', 'sending', 'sent', 'partial', 'no_match',
    'skipped', 'expired', 'send_failed', 'send_unknown', 'failed'))
);
CREATE INDEX idx_auto_keyword_bot_runs_bot_page ON public.auto_keyword_bot_runs (bot_id, created_at DESC, id DESC) INCLUDE (status);
CREATE INDEX idx_auto_keyword_bot_runs_rule_gap
  ON public.auto_keyword_bot_runs (account_id, channel, endpoint_key, conversation_key, rule_id, sent_at DESC) WHERE sent_at IS NOT NULL;
CREATE INDEX idx_auto_keyword_bot_runs_sending ON public.auto_keyword_bot_runs (updated_at) WHERE status = 'sending';
CREATE INDEX idx_auto_keyword_bot_runs_created ON public.auto_keyword_bot_runs (created_at);

CREATE TABLE public.auto_keyword_bot_exclusions (
  account_id bigint NOT NULL,
  channel text NOT NULL,
  endpoint_key text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('customer')),
  value text NOT NULL CHECK (char_length(value) BETWEEN 1 AND 200),
  name text CHECK (name IS NULL OR char_length(name) <= 200),
  source text NOT NULL DEFAULT 'log' CHECK (source IN ('log', 'manual')),
  created_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, channel, endpoint_key, kind, value)
);

ALTER TABLE public.auto_keyword_bots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_keyword_bot_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_keyword_bot_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_keyword_bot_rule_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_keyword_bot_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_keyword_bot_exclusions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_keyword_bots, public.auto_keyword_bot_targets, public.auto_keyword_bot_rules,
  public.auto_keyword_bot_rule_media, public.auto_keyword_bot_runs, public.auto_keyword_bot_exclusions
  FROM PUBLIC, anon, authenticated, service_role;
DO $seq$
DECLARE v_seq text;
BEGIN
  FOR v_seq IN SELECT pg_get_serial_sequence('public.' || t, 'id') FROM unnest(ARRAY['auto_keyword_bots', 'auto_keyword_bot_rules',
    'auto_keyword_bot_runs']) t LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role', v_seq);
  END LOOP;
END
$seq$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Công tắc theo kênh
-- ---------------------------------------------------------------------------------------------------------------------

INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active) VALUES
  ('keyword_bot', '{"channels":{"facebook_messenger":{"audience":"off","organizationIds":[]}}}',
   'Bot từ khoá, theo kênh: audience off|admin_akabiz|orgs|all, organizationIds. Kênh không có hoặc JSON sai = off.', false, true);

-- Kênh đang mở cho nhân viên: công tắc của kênh + gói còn hạn + nhân viên còn hoạt động. Trả mảng tên kênh.
CREATE FUNCTION private.aka_agent_keyword_bot_channels(p_organization_id bigint, p_staff_id bigint)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_raw text;
  v jsonb;
  v_channel text;
  v_cfg jsonb;
  v_admin boolean;
  v_open boolean;
  v_out text[] := ARRAY[]::text[];
BEGIN
  IF p_organization_id IS NULL OR p_staff_id IS NULL THEN
    RETURN v_out;
  END IF;
  SELECT COALESCE(s.is_admin_akabiz, false) INTO v_admin FROM public.org_staff s
  WHERE s.id = p_staff_id AND s.organization_id = p_organization_id AND COALESCE(s.is_active, true) AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN v_out;
  END IF;
  SELECT s.value INTO v_raw FROM public.auto_system_settings s WHERE s.key = 'keyword_bot' AND s.is_active ORDER BY s.id LIMIT 1;
  BEGIN
    v := v_raw::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v := NULL;
  END;
  IF v IS NULL OR jsonb_typeof(v->'channels') IS DISTINCT FROM 'object' THEN
    RETURN v_out;
  END IF;
  FOREACH v_channel IN ARRAY ARRAY['facebook_messenger'] LOOP
    v_cfg := v->'channels'->v_channel;
    CONTINUE WHEN jsonb_typeof(v_cfg) IS DISTINCT FROM 'object';
    v_open := CASE v_cfg->>'audience'
      WHEN 'all' THEN true
      WHEN 'admin_akabiz' THEN v_admin
      WHEN 'orgs' THEN EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_cfg->'organizationIds') = 'array' THEN v_cfg->'organizationIds' ELSE '[]'::jsonb END) x
        WHERE jsonb_typeof(x) IN ('number', 'string') AND btrim(x #>> '{}') = p_organization_id::text)
      ELSE false
    END;
    IF v_open AND v_channel = 'facebook_messenger' THEN
      v_open := EXISTS (SELECT 1 FROM private.app_access_packages(p_organization_id, 'akaAgent', 'facebook'));
    END IF;
    IF v_open THEN
      v_out := v_out || v_channel;
    END IF;
  END LOOP;
  RETURN v_out;
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Hàm nhỏ
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_keyword_bot_fail(p_code text, p_detail jsonb DEFAULT '{}'::jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'keyword_bot:' || p_code, DETAIL = COALESCE(p_detail, '{}'::jsonb)::text;
END;
$function$;

CREATE FUNCTION private.aka_agent_keyword_bot_error_message(p_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE p_code
    WHEN 'not_enabled' THEN 'Bot từ khoá chưa được mở cho tài khoản của bạn.'
    WHEN 'invalid_request' THEN 'Yêu cầu không hợp lệ.'
    WHEN 'bot_not_found' THEN 'Không tìm thấy bot. Tải lại trang rồi thử lại.'
    WHEN 'bot_limit' THEN 'Mỗi nhân viên tối đa 50 bot.'
    WHEN 'name_invalid' THEN 'Cần đặt tên bot, tối đa 200 ký tự.'
    WHEN 'name_taken' THEN 'Đã có bot dùng tên này.'
    WHEN 'revision_conflict' THEN 'Bot vừa được sửa ở nơi khác. Tải lại rồi sửa lại.'
    WHEN 'accounts_conflict' THEN 'Danh sách tài khoản của bot vừa thay đổi ở nơi khác. Tải lại rồi sửa lại.'
    WHEN 'update_required' THEN 'Cập nhật app để dùng bot này.'
    WHEN 'rule_invalid' THEN 'Quy tắc chưa hợp lệ.'
    WHEN 'media_invalid' THEN 'Có ảnh không dùng được.'
    WHEN 'account_not_found' THEN 'Không tìm thấy tài khoản Facebook.'
    WHEN 'account_required' THEN 'Bot cần ít nhất một tài khoản. Muốn bỏ hết, hãy xoá bot ở danh sách bot.'
    WHEN 'run_not_found' THEN 'Không tìm thấy lần chạy này.'
    WHEN 'exclusion_limit' THEN 'Mỗi tài khoản tối đa 5.000 khách không trả lời.'
    WHEN 'range_invalid' THEN 'Khoảng thời gian tối đa 90 ngày.'
    ELSE 'Có lỗi xảy ra, vui lòng thử lại.'
  END;
$function$;

-- Số nguyên từ jsonb (số nguyên hoặc chuỗi chữ số); không phải thì NULL.
CREATE FUNCTION private.aka_agent_keyword_bot_int(p_value jsonb)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_value) IN ('number', 'string') AND btrim(p_value #>> '{}') ~ '^-?[0-9]{1,15}$'
    THEN btrim(p_value #>> '{}')::bigint END;
$function$;

-- Chữ từ jsonb (chỉ nhận string), cắt theo p_max ký tự; rỗng thì NULL.
CREATE FUNCTION private.aka_agent_keyword_bot_text(p_value jsonb, p_max integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_value) = 'string' THEN NULLIF(left(btrim(p_value #>> '{}'), p_max), '') END;
$function$;

-- Giờ từ mili giây Unix (jsonb số); ngoài 2020–2100 thì NULL.
CREATE FUNCTION private.aka_agent_keyword_bot_ms(p_value jsonb)
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_value) = 'number' AND (p_value #>> '{}') ~ '^[0-9]{13}$'
    AND (p_value #>> '{}')::bigint BETWEEN 1577836800000 AND 4102444800000
    THEN to_timestamp((p_value #>> '{}')::bigint / 1000.0) END;
$function$;

-- Client: kênh hiểu được (giao với kênh đang mở) và bản quy tắc cao nhất.
CREATE FUNCTION private.aka_agent_keyword_bot_client_channels(p_client jsonb, p_open text[])
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT COALESCE(array_agg(DISTINCT x #>> '{}'), ARRAY[]::text[])
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_client->'channels') = 'array' THEN p_client->'channels' ELSE '[]'::jsonb END) x
  WHERE jsonb_typeof(x) = 'string' AND (x #>> '{}') = ANY (p_open);
$function$;

CREATE FUNCTION private.aka_agent_keyword_bot_client_format(p_client jsonb)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT LEAST(1000, GREATEST(1, COALESCE(private.aka_agent_keyword_bot_int(p_client->'ruleFormat'), 1)))::integer;
$function$;

-- Tài khoản của nhân viên dùng được ở một kênh.
CREATE FUNCTION private.aka_agent_keyword_bot_owned_account(p_staff_id bigint, p_organization_id bigint, p_account_id bigint, p_channel text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.auto_accounts a
    WHERE a.id = p_account_id AND a.staff_id = p_staff_id
      AND (a.organization_id IS NULL OR a.organization_id = p_organization_id)
      AND NOT COALESCE(a.is_delete, false)
      AND CASE p_channel WHEN 'facebook_messenger' THEN lower(btrim(COALESCE(a.flatform_type, ''))) = 'facebook' ELSE false END);
$function$;

-- Quy tắc đang bật chạy được: có điều kiện có từ khoá, có ít nhất một "Chứa", có chữ hoặc ảnh.
CREATE FUNCTION private.aka_agent_keyword_bot_rule_runnable(p_conditions jsonb, p_reply_text text, p_media_count integer)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT (btrim(COALESCE(p_reply_text, '')) <> '' OR COALESCE(p_media_count, 0) > 0)
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_conditions) = 'array' THEN p_conditions ELSE '[]'::jsonb END) c
      WHERE c->>'operator' = 'contains' AND jsonb_typeof(c->'keywords') = 'array' AND jsonb_array_length(c->'keywords') > 0);
$function$;

-- Ảnh của quy tắc, theo thứ tự; available = còn trong thư viện, là ảnh, không quá 20 MB.
CREATE FUNCTION private.aka_agent_keyword_bot_rule_media_json(p_rule_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'mediaFileId', m.auto_media_file_id,
      'fileName', COALESCE(f.original_name, ''),
      'mimeType', f.mime_type,
      'sizeBytes', f.size_bytes,
      'url', f.cloud_url,
      'available', f.id IS NOT NULL AND NOT f.is_delete AND lower(COALESCE(f.mime_type, '')) LIKE 'image/%'
        AND COALESCE(f.size_bytes, 0) <= 20971520 AND COALESCE(f.cloud_url, '') <> '') ORDER BY m.sort_order), '[]'::jsonb)
  FROM public.auto_keyword_bot_rule_media m
  LEFT JOIN public.auto_media_files f ON f.id = m.auto_media_file_id
  WHERE m.rule_id = p_rule_id;
$function$;

CREATE FUNCTION private.aka_agent_keyword_bot_limits()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT jsonb_build_object('maxBots', 50, 'maxRulesPerBot', 50, 'maxConditionsPerRule', 10, 'maxKeywordsPerCondition', 50, 'maxImagesPerRule', 10);
$function$;

-- Tài khoản áp dụng của một bot (chỉ kênh app hiểu).
CREATE FUNCTION private.aka_agent_keyword_bot_targets_json(p_bot_id bigint, p_channels text[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'accountId', t.account_id, 'channel', t.channel, 'endpointKey', t.endpoint_key,
      'name', COALESCE(a.name, ''), 'loginStatus', a.login_status, 'isEnabled', t.is_enabled, 'waitSeconds', t.wait_seconds,
      'pausedUntil', CASE WHEN t.paused_until > clock_timestamp() THEN t.paused_until END,
      'pauseCode', CASE WHEN t.paused_until > clock_timestamp() THEN t.pause_code END) ORDER BY a.name, t.account_id), '[]'::jsonb)
  FROM public.auto_keyword_bot_targets t
  JOIN public.auto_accounts a ON a.id = t.account_id AND a.staff_id = t.staff_id AND NOT COALESCE(a.is_delete, false)
  WHERE t.bot_id = p_bot_id AND t.channel = ANY (p_channels);
$function$;

-- Bot đầy đủ cho trang. p_channels: kênh app hiểu và đang mở.
CREATE FUNCTION private.aka_agent_keyword_bot_view(p_staff_id bigint, p_bot_id bigint, p_channels text[], p_format integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  b public.auto_keyword_bots%ROWTYPE;
  v_rules jsonb;
  v_max integer;
BEGIN
  SELECT * INTO b FROM public.auto_keyword_bots x WHERE x.id = p_bot_id AND x.staff_id = p_staff_id AND x.deleted_at IS NULL;
  IF NOT FOUND THEN
    PERFORM private.aka_agent_keyword_bot_fail('bot_not_found');
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'isEnabled', r.is_enabled, 'conditions', r.conditions, 'matchWholeWord', r.match_whole_word,
      'matchIgnoreAccents', r.match_ignore_accents, 'replyText', r.reply_text, 'minGapMinutes', r.min_gap_minutes,
      'formatVersion', r.format_version, 'media', private.aka_agent_keyword_bot_rule_media_json(r.id)) ORDER BY r.sort_order, r.id), '[]'::jsonb),
    COALESCE(max(r.format_version), 1)
  INTO v_rules, v_max
  FROM public.auto_keyword_bot_rules r WHERE r.bot_id = b.id AND r.deleted_at IS NULL;
  RETURN jsonb_build_object(
    'id', b.id, 'name', b.name, 'isEnabled', b.is_enabled, 'replyWhenStaffAnswered', b.reply_when_staff_answered,
    'revision', b.revision, 'updatedAt', b.updated_at, 'needsUpdate', v_max > p_format,
    'rules', CASE WHEN v_max > p_format THEN '[]'::jsonb ELSE v_rules END,
    'ruleCount', jsonb_array_length(v_rules),
    'accounts', private.aka_agent_keyword_bot_targets_json(b.id, p_channels),
    'limits', private.aka_agent_keyword_bot_limits());
END;
$function$;

-- Kiểm và chuẩn hoá một quy tắc app gửi lên (app đã kiểm cùng luật ở src/shared/keywordBot). Sai thì báo rule_invalid kèm vị trí.
CREATE FUNCTION private.aka_agent_keyword_bot_rule_normalize(p_rule jsonb, p_index integer, p_staff_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_name text;
  v_enabled boolean;
  v_conditions jsonb := '[]'::jsonb;
  v_keywords jsonb;
  v_seen text[];
  v_c jsonb;
  v_k jsonb;
  v_i integer := 0;
  v_has_contains boolean := false;
  v_has_empty boolean := false;
  v_effective integer := 0;
  v_reply text;
  v_gap bigint;
  v_media bigint[] := ARRAY[]::bigint[];
  v_id bigint;
  v_at jsonb := jsonb_build_object('ruleIndex', p_index);
BEGIN
  IF jsonb_typeof(p_rule) IS DISTINCT FROM 'object' THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at);
  END IF;
  v_name := private.aka_agent_keyword_bot_text(p_rule->'name', 1000);
  IF v_name IS NULL OR char_length(v_name) > 200 THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || '{"field":"name"}');
  END IF;
  v_enabled := p_rule->'isEnabled' IS NOT DISTINCT FROM 'true'::jsonb;
  IF jsonb_typeof(p_rule->'conditions') IS DISTINCT FROM 'array' OR jsonb_array_length(p_rule->'conditions') > 10 THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || '{"field":"conditions"}');
  END IF;
  FOR v_c IN SELECT x FROM jsonb_array_elements(p_rule->'conditions') x LOOP
    IF jsonb_typeof(v_c) IS DISTINCT FROM 'object' OR COALESCE(v_c->>'field', 'message') <> 'message'
       OR COALESCE(v_c->>'operator', '') NOT IN ('contains', 'not_contains') OR COALESCE(v_c->>'quantifier', '') NOT IN ('any', 'all')
       OR (v_i > 0 AND COALESCE(v_c->>'join', '') NOT IN ('and', 'or'))
       OR jsonb_typeof(v_c->'keywords') IS DISTINCT FROM 'array' OR jsonb_array_length(v_c->'keywords') > 50 THEN
      PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || jsonb_build_object('field', 'conditions', 'conditionIndex', v_i));
    END IF;
    v_keywords := '[]'::jsonb;
    v_seen := ARRAY[]::text[];
    FOR v_k IN SELECT x FROM jsonb_array_elements(v_c->'keywords') x LOOP
      IF jsonb_typeof(v_k) <> 'string' OR char_length(btrim(v_k #>> '{}')) > 100 THEN
        PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || jsonb_build_object('field', 'keywords', 'conditionIndex', v_i));
      END IF;
      CONTINUE WHEN btrim(v_k #>> '{}') = '' OR lower(btrim(v_k #>> '{}')) = ANY (v_seen);
      v_seen := v_seen || lower(btrim(v_k #>> '{}'));
      v_keywords := v_keywords || to_jsonb(btrim(v_k #>> '{}'));
    END LOOP;
    IF jsonb_array_length(v_keywords) > 0 THEN
      v_effective := v_effective + 1;
      v_has_contains := v_has_contains OR v_c->>'operator' = 'contains';
    ELSE
      v_has_empty := true;
    END IF;
    v_conditions := v_conditions || jsonb_build_object('join', CASE WHEN v_i = 0 THEN 'and' ELSE v_c->>'join' END, 'field', 'message',
      'operator', v_c->>'operator', 'quantifier', v_c->>'quantifier', 'keywords', v_keywords);
    v_i := v_i + 1;
  END LOOP;

  IF jsonb_typeof(COALESCE(p_rule->'replyText', '""'::jsonb)) <> 'string' THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || '{"field":"replyText"}');
  END IF;
  v_reply := btrim(COALESCE(p_rule->>'replyText', ''), E' \t\n\r');
  IF char_length(v_reply) > 2000 THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || '{"field":"replyText"}');
  END IF;

  IF p_rule ? 'mediaFileIds' THEN
    IF jsonb_typeof(p_rule->'mediaFileIds') <> 'array' OR jsonb_array_length(p_rule->'mediaFileIds') > 10 THEN
      PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || '{"field":"mediaFileIds"}');
    END IF;
    FOR v_k IN SELECT x FROM jsonb_array_elements(p_rule->'mediaFileIds') x LOOP
      v_id := private.aka_agent_keyword_bot_int(v_k);
      IF v_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.auto_media_files f WHERE f.id = v_id AND f.staff_id = p_staff_id) THEN
        PERFORM private.aka_agent_keyword_bot_fail('media_invalid', v_at);
      END IF;
      IF NOT (v_id = ANY (v_media)) THEN
        v_media := v_media || v_id;
      END IF;
    END LOOP;
  END IF;

  v_gap := COALESCE(private.aka_agent_keyword_bot_int(p_rule->'minGapMinutes'), 0);
  IF v_gap < 0 OR v_gap > 525600 THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || '{"field":"minGapMinutes"}');
  END IF;
  IF v_enabled AND (v_effective = 0 OR v_has_empty OR NOT v_has_contains OR (v_reply = '' AND cardinality(v_media) = 0)) THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', v_at || jsonb_build_object('field',
      CASE WHEN v_effective = 0 OR v_has_empty OR NOT v_has_contains THEN 'conditions' ELSE 'replyText' END));
  END IF;
  RETURN jsonb_build_object('id', private.aka_agent_keyword_bot_int(p_rule->'id'), 'name', v_name, 'isEnabled', v_enabled,
    'conditions', v_conditions, 'matchWholeWord', p_rule->'matchWholeWord' IS DISTINCT FROM 'false'::jsonb,
    'matchIgnoreAccents', p_rule->'matchIgnoreAccents' IS DISTINCT FROM 'false'::jsonb, 'replyText', v_reply,
    'mediaFileIds', to_jsonb(v_media), 'minGapMinutes', v_gap);
END;
$function$;

-- Ghi danh sách quy tắc (thứ tự mảng = thứ tự ưu tiên): giữ id đã có, bỏ quy tắc không còn trong danh sách (xoá mềm).
-- revision của quy tắc tăng mỗi lần lưu.
CREATE FUNCTION private.aka_agent_keyword_bot_write_rules(p_bot_id bigint, p_rules jsonb, p_staff_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_raw jsonb;
  v jsonb;
  v_i integer := 0;
  v_id bigint;
  v_kept bigint[] := ARRAY[]::bigint[];
  v_now timestamptz := clock_timestamp();
BEGIN
  IF jsonb_typeof(p_rules) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rules) > 50 THEN
    PERFORM private.aka_agent_keyword_bot_fail('rule_invalid');
  END IF;
  FOR v_raw IN SELECT x FROM jsonb_array_elements(p_rules) WITH ORDINALITY AS t(x, n) ORDER BY n LOOP
    v := private.aka_agent_keyword_bot_rule_normalize(v_raw, v_i, p_staff_id);
    v_id := (v->>'id')::bigint;
    IF v_id IS NOT NULL THEN
      IF v_id = ANY (v_kept) THEN
        PERFORM private.aka_agent_keyword_bot_fail('rule_invalid', jsonb_build_object('ruleIndex', v_i));
      END IF;
      UPDATE public.auto_keyword_bot_rules r SET
        name = v->>'name', is_enabled = (v->>'isEnabled')::boolean, sort_order = v_i, conditions = v->'conditions',
        match_whole_word = (v->>'matchWholeWord')::boolean, match_ignore_accents = (v->>'matchIgnoreAccents')::boolean,
        reply_text = v->>'replyText', min_gap_minutes = (v->>'minGapMinutes')::integer, format_version = 1,
        revision = r.revision + 1, updated_at = v_now
      WHERE r.id = v_id AND r.bot_id = p_bot_id AND r.deleted_at IS NULL;
      IF NOT FOUND THEN
        PERFORM private.aka_agent_keyword_bot_fail('revision_conflict');
      END IF;
    ELSE
      INSERT INTO public.auto_keyword_bot_rules (bot_id, name, is_enabled, sort_order, conditions, match_whole_word, match_ignore_accents,
        reply_text, min_gap_minutes)
      VALUES (p_bot_id, v->>'name', (v->>'isEnabled')::boolean, v_i, v->'conditions', (v->>'matchWholeWord')::boolean,
        (v->>'matchIgnoreAccents')::boolean, v->>'replyText', (v->>'minGapMinutes')::integer)
      RETURNING id INTO v_id;
    END IF;
    v_kept := v_kept || v_id;
    DELETE FROM public.auto_keyword_bot_rule_media m WHERE m.rule_id = v_id;
    INSERT INTO public.auto_keyword_bot_rule_media (rule_id, sort_order, auto_media_file_id)
    SELECT v_id, (n - 1)::integer, (x #>> '{}')::bigint FROM jsonb_array_elements(v->'mediaFileIds') WITH ORDINALITY AS t(x, n);
    v_i := v_i + 1;
  END LOOP;
  UPDATE public.auto_keyword_bot_rules r SET deleted_at = v_now, updated_at = v_now
  WHERE r.bot_id = p_bot_id AND r.deleted_at IS NULL AND NOT (r.id = ANY (v_kept));
END;
$function$;

-- Ghi danh sách tài khoản của bot (chỉ các kênh trong p_channels; kênh khác giữ nguyên). Tài khoản đang ở bot khác thì chuyển sang.
-- Trả { added, removed, movedFrom }.
CREATE FUNCTION private.aka_agent_keyword_bot_write_targets(p_staff_id bigint, p_organization_id bigint, p_bot_id bigint, p_accounts jsonb, p_channels text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_a jsonb;
  v_account bigint;
  v_channel text;
  v_endpoint text;
  v_wait bigint;
  v_keys text[] := ARRAY[]::text[];
  v_key text;
  v_old_bot bigint;
  v_old_staff bigint;
  v_old_name text;
  v_added integer := 0;
  v_removed integer;
  v_moved jsonb := '[]'::jsonb;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF jsonb_typeof(p_accounts) IS DISTINCT FROM 'array' OR jsonb_array_length(p_accounts) > 500 THEN
    PERFORM private.aka_agent_keyword_bot_fail('invalid_request');
  END IF;
  FOR v_a IN SELECT x FROM jsonb_array_elements(p_accounts) x LOOP
    v_account := private.aka_agent_keyword_bot_int(v_a->'accountId');
    v_channel := private.aka_agent_keyword_bot_text(v_a->'channel', 50);
    v_endpoint := COALESCE(private.aka_agent_keyword_bot_text(v_a->'endpointKey', 100), '');
    IF v_account IS NULL OR v_channel IS NULL OR NOT (v_channel = ANY (p_channels)) OR v_endpoint <> ''
       OR NOT private.aka_agent_keyword_bot_owned_account(p_staff_id, p_organization_id, v_account, v_channel) THEN
      PERFORM private.aka_agent_keyword_bot_fail('account_not_found');
    END IF;
    v_wait := COALESCE(private.aka_agent_keyword_bot_int(v_a->'waitSeconds'), 20);
    IF v_wait < 5 OR v_wait > 3600 THEN
      PERFORM private.aka_agent_keyword_bot_fail('invalid_request', '{"field":"waitSeconds"}');
    END IF;
    v_key := v_account || ':' || v_channel || ':' || v_endpoint;
    CONTINUE WHEN v_key = ANY (v_keys);
    v_keys := v_keys || v_key;
    v_old_bot := NULL;
    v_old_staff := NULL;
    SELECT t.bot_id, t.staff_id INTO v_old_bot, v_old_staff FROM public.auto_keyword_bot_targets t
    WHERE t.account_id = v_account AND t.channel = v_channel AND t.endpoint_key = v_endpoint FOR UPDATE;
    -- Dòng của nhân viên trước (tài khoản vừa chuyển sang nhân viên này): nhận lại như tài khoản mới, không lộ bot của người trước.
    IF v_old_bot IS NULL OR v_old_staff IS DISTINCT FROM p_staff_id THEN
      v_added := v_added + 1;
    ELSIF v_old_bot <> p_bot_id THEN
      v_added := v_added + 1;
      SELECT b.name INTO v_old_name FROM public.auto_keyword_bots b WHERE b.id = v_old_bot;
      v_moved := v_moved || jsonb_build_object('accountId', v_account, 'channel', v_channel, 'endpointKey', v_endpoint, 'botId', v_old_bot, 'botName', v_old_name);
    END IF;
    INSERT INTO public.auto_keyword_bot_targets AS t (account_id, channel, endpoint_key, bot_id, organization_id, staff_id, is_enabled, wait_seconds)
    VALUES (v_account, v_channel, v_endpoint, p_bot_id, p_organization_id, p_staff_id, v_a->'isEnabled' IS DISTINCT FROM 'false'::jsonb, v_wait)
    ON CONFLICT (account_id, channel, endpoint_key) DO UPDATE SET bot_id = EXCLUDED.bot_id, organization_id = EXCLUDED.organization_id,
      staff_id = EXCLUDED.staff_id, is_enabled = EXCLUDED.is_enabled, wait_seconds = EXCLUDED.wait_seconds, updated_at = v_now;
  END LOOP;
  DELETE FROM public.auto_keyword_bot_targets t
  WHERE t.bot_id = p_bot_id AND t.channel = ANY (p_channels)
    AND NOT ((t.account_id || ':' || t.channel || ':' || t.endpoint_key) = ANY (v_keys));
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN jsonb_build_object('added', v_added, 'removed', v_removed, 'movedFrom', v_moved);
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Nơi chạy: cấu hình, xin gửi, báo kết quả, ghi lượt không gửi
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_keyword_bot_runner_config(p_staff_id bigint, p_organization_id bigint, p_channels text[], p_format integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_bots jsonb;
  v_targets jsonb;
BEGIN
  IF cardinality(p_channels) = 0 THEN
    RETURN jsonb_build_object('now', v_now, 'channels', '[]'::jsonb, 'bots', '[]'::jsonb, 'targets', '[]'::jsonb);
  END IF;
  -- Bot đang bật, có ít nhất một quy tắc chạy được, không quy tắc nào cao hơn bản app hiểu.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', q.id, 'revision', q.revision, 'replyWhenStaffAnswered', q.reply_when_staff_answered,
      'rules', q.rules) ORDER BY q.id), '[]'::jsonb) INTO v_bots
  FROM (
    SELECT b.id, b.revision, b.reply_when_staff_answered,
      (SELECT jsonb_agg(jsonb_build_object('id', r.id, 'revision', r.revision, 'name', r.name, 'conditions', r.conditions,
           'matchWholeWord', r.match_whole_word, 'matchIgnoreAccents', r.match_ignore_accents) ORDER BY r.sort_order, r.id)
       FROM public.auto_keyword_bot_rules r
       WHERE r.bot_id = b.id AND r.deleted_at IS NULL AND r.is_enabled AND private.aka_agent_keyword_bot_rule_runnable(r.conditions, r.reply_text,
         (SELECT count(*)::integer FROM public.auto_keyword_bot_rule_media m WHERE m.rule_id = r.id))) AS rules
    FROM public.auto_keyword_bots b
    WHERE b.staff_id = p_staff_id AND b.deleted_at IS NULL AND b.is_enabled
      AND NOT EXISTS (SELECT 1 FROM public.auto_keyword_bot_rules r WHERE r.bot_id = b.id AND r.deleted_at IS NULL AND r.format_version > p_format)
  ) q
  WHERE q.rules IS NOT NULL;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('accountId', t.account_id, 'channel', t.channel, 'endpointKey', t.endpoint_key, 'botId', t.bot_id,
      'accountName', COALESCE(a.name, ''), 'proxyId', a.proxy_id, 'waitSeconds', t.wait_seconds,
      'pausedUntil', CASE WHEN t.paused_until > v_now THEN t.paused_until END, 'pauseCode', CASE WHEN t.paused_until > v_now THEN t.pause_code END,
      'settings', t.settings) ORDER BY t.account_id), '[]'::jsonb) INTO v_targets
  FROM public.auto_keyword_bot_targets t
  JOIN public.auto_accounts a ON a.id = t.account_id
  WHERE t.staff_id = p_staff_id AND t.is_enabled AND t.channel = ANY (p_channels)
    AND t.bot_id IN (SELECT (x->>'id')::bigint FROM jsonb_array_elements(v_bots) x)
    AND private.aka_agent_keyword_bot_owned_account(p_staff_id, p_organization_id, t.account_id, t.channel)
    AND public.aka_agent_app_access_account_allowed(t.account_id, 'akaAgent');
  RETURN jsonb_build_object('now', v_now, 'channels', to_jsonb(p_channels), 'bots', v_bots, 'targets', v_targets);
END;
$function$;

-- Xin gửi. Trả { decision: send | skip | duplicate | rule_changed, … }. Mọi quyết định (trừ rule_changed, duplicate) ghi một dòng.
CREATE FUNCTION private.aka_agent_keyword_bot_reserve(p_staff_id bigint, p_organization_id bigint, p_payload jsonb, p_channels text[], p_format integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_account bigint := private.aka_agent_keyword_bot_int(p_payload->'accountId');
  v_channel text := private.aka_agent_keyword_bot_text(p_payload->'channel', 50);
  v_endpoint text := COALESCE(private.aka_agent_keyword_bot_text(p_payload->'endpointKey', 100), '');
  v_bot bigint := private.aka_agent_keyword_bot_int(p_payload->'botId');
  v_rule bigint := private.aka_agent_keyword_bot_int(p_payload->'ruleId');
  v_question text := private.aka_agent_keyword_bot_text(p_payload->'questionKey', 200);
  v_conversation text := private.aka_agent_keyword_bot_text(p_payload->'conversationKey', 200);
  v_customer text := private.aka_agent_keyword_bot_text(p_payload->'customerKey', 200);
  v_last timestamptz := private.aka_agent_keyword_bot_ms(p_payload->'questionLastAt');
  v_first timestamptz := private.aka_agent_keyword_bot_ms(p_payload->'questionFirstAt');
  b public.auto_keyword_bots%ROWTYPE;
  t public.auto_keyword_bot_targets%ROWTYPE;
  r public.auto_keyword_bot_rules%ROWTYPE;
  v_media jsonb;
  v_usable jsonb;
  v_reason text;
  v_status text;
  v_run bigint;
  v_token uuid;
  -- Mã của lần xin gửi do app tạo: mất câu trả lời rồi hỏi lại cùng mã thì nhận lại đúng quyết định, không bị coi là trùng.
  v_request uuid := CASE WHEN p_payload->>'requestKey' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (p_payload->>'requestKey')::uuid END;
  v_old public.auto_keyword_bot_runs%ROWTYPE;
BEGIN
  IF v_account IS NULL OR v_channel IS NULL OR NOT (v_channel = ANY (p_channels)) OR v_bot IS NULL OR v_rule IS NULL OR v_question IS NULL
     OR v_conversation IS NULL OR v_last IS NULL
     OR NOT private.aka_agent_keyword_bot_owned_account(p_staff_id, p_organization_id, v_account, v_channel) THEN
    PERFORM private.aka_agent_keyword_bot_fail('invalid_request');
  END IF;
  -- Khoá nơi áp dụng: hai lượt xin gửi của một tài khoản đi lần lượt (khoảng cách tối thiểu đếm đúng), và lưu tài khoản không chen giữa.
  SELECT * INTO t FROM public.auto_keyword_bot_targets x
  WHERE x.account_id = v_account AND x.channel = v_channel AND x.endpoint_key = v_endpoint AND x.staff_id = p_staff_id FOR UPDATE;
  SELECT * INTO b FROM public.auto_keyword_bots x WHERE x.id = v_bot AND x.staff_id = p_staff_id AND x.deleted_at IS NULL;
  SELECT * INTO r FROM public.auto_keyword_bot_rules x WHERE x.id = v_rule AND x.bot_id = v_bot AND x.deleted_at IS NULL;

  SELECT * INTO v_old FROM public.auto_keyword_bot_runs x WHERE x.account_id = v_account AND x.channel = v_channel
    AND x.endpoint_key = v_endpoint AND x.question_key = v_question;
  IF FOUND THEN
    IF v_request IS NOT NULL AND v_old.claim_token = v_request AND v_old.status = 'sending' AND v_old.staff_id = p_staff_id AND v_old.rule_id = r.id THEN
      v_media := private.aka_agent_keyword_bot_rule_media_json(r.id);
      SELECT COALESCE(jsonb_agg(x ORDER BY n), '[]'::jsonb) INTO v_usable
      FROM jsonb_array_elements(v_media) WITH ORDINALITY AS m(x, n) WHERE x->'available' = 'true'::jsonb;
      RETURN jsonb_build_object('decision', 'send', 'runId', v_old.id, 'claimToken', v_old.claim_token, 'replyText', r.reply_text, 'media', v_usable,
        'missingMedia', jsonb_array_length(v_media) - jsonb_array_length(v_usable));
    END IF;
    RETURN jsonb_build_object('decision', 'duplicate');
  END IF;

  IF b.id IS NULL OR t.bot_id IS DISTINCT FROM v_bot OR NOT t.is_enabled OR NOT b.is_enabled
     OR NOT public.aka_agent_app_access_account_allowed(v_account, 'akaAgent') THEN
    v_reason := 'bot_disabled';
  ELSIF t.paused_until > v_now THEN
    v_reason := 'account_paused';
  ELSIF r.id IS NULL OR NOT r.is_enabled OR r.format_version > p_format
        OR b.revision::bigint IS DISTINCT FROM private.aka_agent_keyword_bot_int(p_payload->'botRevision') THEN
    -- App giữ quy tắc cũ: đọc lại cấu hình rồi so lại, không ghi dòng nào.
    RETURN jsonb_build_object('decision', 'rule_changed');
  ELSIF v_last < v_now - interval '15 minutes' THEN
    v_reason := 'question_too_old';
  ELSIF v_customer IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_keyword_bot_exclusions e WHERE e.account_id = v_account
        AND e.channel = v_channel AND e.endpoint_key = v_endpoint AND e.kind = 'customer' AND e.value = v_customer) THEN
    v_reason := 'customer_excluded';
  ELSIF r.min_gap_minutes > 0 AND (EXISTS (SELECT 1 FROM public.auto_keyword_bot_runs x WHERE x.account_id = v_account
        AND x.channel = v_channel AND x.endpoint_key = v_endpoint AND x.conversation_key = v_conversation AND x.rule_id = v_rule
        AND x.sent_at IS NOT NULL AND x.sent_at > v_now - make_interval(mins => r.min_gap_minutes))
      -- Lượt chưa báo kết quả (mất mạng lúc báo, app chết giữa chừng) có thể đã gửi: tính như đã gửi.
      OR EXISTS (SELECT 1 FROM public.auto_keyword_bot_runs x WHERE x.status = 'sending' AND x.account_id = v_account
        AND x.channel = v_channel AND x.endpoint_key = v_endpoint AND x.conversation_key = v_conversation AND x.rule_id = v_rule
        AND x.updated_at > v_now - make_interval(mins => r.min_gap_minutes))) THEN
    v_reason := 'min_gap';
  END IF;

  IF v_reason IS NULL THEN
    v_media := private.aka_agent_keyword_bot_rule_media_json(r.id);
    SELECT COALESCE(jsonb_agg(x ORDER BY n), '[]'::jsonb) INTO v_usable
    FROM jsonb_array_elements(v_media) WITH ORDINALITY AS m(x, n) WHERE x->'available' = 'true'::jsonb;
    IF btrim(r.reply_text) = '' AND jsonb_array_length(v_usable) = 0 THEN
      v_reason := 'media_unavailable';
    END IF;
  END IF;

  v_status := CASE WHEN v_reason IS NULL THEN 'sending' WHEN v_reason = 'question_too_old' THEN 'expired' ELSE 'skipped' END;
  v_token := CASE WHEN v_reason IS NULL THEN COALESCE(v_request, gen_random_uuid()) END;
  INSERT INTO public.auto_keyword_bot_runs (account_id, channel, endpoint_key, organization_id, staff_id, bot_id, bot_revision, rule_id, rule_name,
    question_key, conversation_key, customer_key, customer_name, question_text, question_first_at, question_last_at, matched_keywords,
    status, reason_code, runner, claim_token)
  VALUES (v_account, v_channel, v_endpoint, p_organization_id, p_staff_id, v_bot, b.revision, v_rule, r.name, v_question, v_conversation, v_customer,
    private.aka_agent_keyword_bot_text(p_payload->'customerName', 200), private.aka_agent_keyword_bot_text(p_payload->'questionText', 500),
    v_first, v_last, ARRAY(SELECT left(x #>> '{}', 100) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_payload->'matchedKeywords') = 'array'
      THEN p_payload->'matchedKeywords' ELSE '[]'::jsonb END) WITH ORDINALITY AS k(x, n) WHERE jsonb_typeof(x) = 'string' ORDER BY n LIMIT 200),
    v_status, v_reason, private.aka_agent_keyword_bot_text(p_payload->'runner', 100), v_token)
  ON CONFLICT ON CONSTRAINT uq_auto_keyword_bot_runs_question DO NOTHING
  RETURNING id INTO v_run;
  IF v_run IS NULL THEN
    RETURN jsonb_build_object('decision', 'duplicate');
  END IF;
  IF v_reason IS NOT NULL THEN
    RETURN jsonb_build_object('decision', 'skip', 'reason', v_reason, 'runId', v_run);
  END IF;
  RETURN jsonb_build_object('decision', 'send', 'runId', v_run, 'claimToken', v_token, 'replyText', r.reply_text, 'media', v_usable,
    'missingMedia', jsonb_array_length(v_media) - jsonb_array_length(v_usable));
END;
$function$;

-- Báo kết quả gửi. Chỉ lượt đang gửi, đúng mã giữ chỗ. Báo lại cùng kết quả (mất câu trả lời) thì trả ok, không ghi lần hai.
CREATE FUNCTION private.aka_agent_keyword_bot_report(p_staff_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_run bigint := private.aka_agent_keyword_bot_int(p_payload->'runId');
  v_token text := private.aka_agent_keyword_bot_text(p_payload->'claimToken', 50);
  v_status text := private.aka_agent_keyword_bot_text(p_payload->'status', 50);
  v_reason text := private.aka_agent_keyword_bot_text(p_payload->'reasonCode', 100);
  v_steps jsonb := CASE WHEN jsonb_typeof(p_payload->'steps') = 'array' THEN p_payload->'steps' ELSE '[]'::jsonb END;
  x public.auto_keyword_bot_runs%ROWTYPE;
BEGIN
  IF v_run IS NULL OR v_token IS NULL OR v_status IS NULL
     OR v_status NOT IN ('sent', 'partial', 'send_failed', 'send_unknown', 'skipped') OR octet_length(v_steps::text) > 20000 THEN
    PERFORM private.aka_agent_keyword_bot_fail('invalid_request');
  END IF;
  SELECT * INTO x FROM public.auto_keyword_bot_runs r WHERE r.id = v_run AND r.staff_id = p_staff_id FOR UPDATE;
  IF NOT FOUND OR x.claim_token::text IS DISTINCT FROM v_token THEN
    PERFORM private.aka_agent_keyword_bot_fail('run_not_found');
  END IF;
  -- Job dọn đã chốt "không rõ" mà app báo muộn kết quả thật thì nhận kết quả thật.
  IF x.status <> 'sending' AND NOT (x.status = 'send_unknown' AND x.reason_code = 'runner_lost') THEN
    RETURN jsonb_build_object('status', x.status, 'applied', false);
  END IF;
  UPDATE public.auto_keyword_bot_runs r SET status = v_status, reason_code = v_reason, steps = v_steps,
    error_message = private.aka_agent_keyword_bot_text(p_payload->'errorMessage', 500),
    customer_name = COALESCE(private.aka_agent_keyword_bot_text(p_payload->'customerName', 200), r.customer_name),
    data = CASE WHEN jsonb_typeof(p_payload->'data') = 'object' AND octet_length((p_payload->'data')::text) <= 4000 THEN p_payload->'data' ELSE r.data END,
    sent_at = CASE WHEN v_status IN ('sent', 'partial', 'send_unknown') THEN v_now END, updated_at = v_now
  WHERE r.id = v_run;
  IF v_status IN ('send_failed', 'partial') AND p_payload->'pause' IS NOT DISTINCT FROM 'true'::jsonb THEN
    UPDATE public.auto_keyword_bot_targets t SET paused_until = v_now + interval '24 hours', pause_code = COALESCE(v_reason, 'restricted'), updated_at = v_now
    WHERE t.account_id = x.account_id AND t.channel = x.channel AND t.endpoint_key = x.endpoint_key AND t.staff_id = p_staff_id;
  END IF;
  RETURN jsonb_build_object('status', v_status, 'applied', true,
    'pausedUntil', (SELECT t.paused_until FROM public.auto_keyword_bot_targets t WHERE t.account_id = x.account_id AND t.channel = x.channel
      AND t.endpoint_key = x.endpoint_key AND t.staff_id = p_staff_id AND t.paused_until > v_now));
END;
$function$;

-- Ghi lượt không gửi theo lô: không khớp quy tắc nào, nhân viên đã trả lời, câu hỏi quá cũ. Dòng đã có thì bỏ qua.
CREATE FUNCTION private.aka_agent_keyword_bot_log_items(p_staff_id bigint, p_organization_id bigint, p_payload jsonb, p_channels text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_n integer := 0;
BEGIN
  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'items') > 100 THEN
    PERFORM private.aka_agent_keyword_bot_fail('invalid_request');
  END IF;
  INSERT INTO public.auto_keyword_bot_runs (account_id, channel, endpoint_key, organization_id, staff_id, bot_id, bot_revision, rule_id, rule_name,
    question_key, conversation_key, customer_key, customer_name, question_text, question_first_at, question_last_at, matched_keywords, status, reason_code, runner)
  SELECT t.account_id, t.channel, t.endpoint_key, p_organization_id, p_staff_id, t.bot_id, b.revision, r.id, r.name, q.question, q.conversation,
    private.aka_agent_keyword_bot_text(q.i->'customerKey', 200), private.aka_agent_keyword_bot_text(q.i->'customerName', 200),
    private.aka_agent_keyword_bot_text(q.i->'questionText', 500), private.aka_agent_keyword_bot_ms(q.i->'questionFirstAt'),
    private.aka_agent_keyword_bot_ms(q.i->'questionLastAt'),
    ARRAY(SELECT left(k #>> '{}', 100) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(q.i->'matchedKeywords') = 'array' THEN q.i->'matchedKeywords'
      ELSE '[]'::jsonb END) WITH ORDINALITY AS kk(k, n) WHERE jsonb_typeof(k) = 'string' ORDER BY n LIMIT 200),
    q.status, q.reason, private.aka_agent_keyword_bot_text(p_payload->'runner', 100)
  FROM (
    SELECT i, private.aka_agent_keyword_bot_int(i->'accountId') AS account, private.aka_agent_keyword_bot_text(i->'channel', 50) AS channel,
      COALESCE(private.aka_agent_keyword_bot_text(i->'endpointKey', 100), '') AS endpoint, private.aka_agent_keyword_bot_text(i->'questionKey', 200) AS question,
      private.aka_agent_keyword_bot_text(i->'conversationKey', 200) AS conversation,
      CASE i->>'status' WHEN 'no_match' THEN 'no_match' WHEN 'skipped' THEN 'skipped' WHEN 'expired' THEN 'expired' END AS status,
      private.aka_agent_keyword_bot_text(i->'reasonCode', 100) AS reason
    FROM jsonb_array_elements(p_payload->'items') i WHERE jsonb_typeof(i) = 'object'
  ) q
  JOIN public.auto_keyword_bot_targets t ON t.account_id = q.account AND t.channel = q.channel AND t.endpoint_key = q.endpoint AND t.staff_id = p_staff_id
  JOIN public.auto_keyword_bots b ON b.id = t.bot_id
  LEFT JOIN public.auto_keyword_bot_rules r ON r.id = private.aka_agent_keyword_bot_int(q.i->'ruleId') AND r.bot_id = t.bot_id
  WHERE q.status IS NOT NULL AND q.question IS NOT NULL AND q.conversation IS NOT NULL AND q.channel = ANY (p_channels)
  -- Hai máy ghi cùng các câu hỏi thì chờ nhau theo cùng thứ tự.
  ORDER BY q.account, q.channel, q.endpoint, q.question
  ON CONFLICT ON CONSTRAINT uq_auto_keyword_bot_runs_question DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('inserted', v_n);
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Nhật ký chạy
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_keyword_bot_run_json(p_run public.auto_keyword_bot_runs, p_full boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT jsonb_build_object('runId', p_run.id, 'createdAt', p_run.created_at, 'accountId', p_run.account_id, 'channel', p_run.channel,
    'endpointKey', p_run.endpoint_key, 'accountName', COALESCE((SELECT a.name FROM public.auto_accounts a WHERE a.id = p_run.account_id), ''),
    'customerName', p_run.customer_name, 'customerKey', p_run.customer_key, 'questionText', p_run.question_text, 'status', p_run.status,
    'reasonCode', p_run.reason_code, 'ruleId', p_run.rule_id, 'ruleName', p_run.rule_name, 'matchedKeywords', to_jsonb(p_run.matched_keywords))
  || CASE WHEN p_full THEN jsonb_build_object('questionFirstAt', p_run.question_first_at, 'questionLastAt', p_run.question_last_at,
       'sentAt', p_run.sent_at, 'finishedAt', p_run.updated_at, 'steps', p_run.steps, 'errorMessage', p_run.error_message, 'data', p_run.data,
       'excluded', EXISTS (SELECT 1 FROM public.auto_keyword_bot_exclusions e WHERE e.account_id = p_run.account_id AND e.channel = p_run.channel
         AND e.endpoint_key = p_run.endpoint_key AND e.kind = 'customer' AND e.value = p_run.customer_key)) ELSE '{}'::jsonb END;
$function$;

CREATE FUNCTION private.aka_agent_keyword_bot_log_page(p_bot_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_from timestamptz;
  v_to timestamptz;
  v_account bigint := private.aka_agent_keyword_bot_int(p_payload->'accountId');
  v_rule bigint := private.aka_agent_keyword_bot_int(p_payload->'ruleId');
  v_limit integer := LEAST(100, GREATEST(1, COALESCE(private.aka_agent_keyword_bot_int(p_payload->'limit'), 50)))::integer;
  v_statuses text[];
  v_cursor_at timestamptz;
  v_cursor_id bigint;
  v_totals jsonb;
  v_items jsonb;
  v_next jsonb;
BEGIN
  -- Ngày Việt Nam (YYYY-MM-DD), cả hai đầu; tối đa 90 ngày.
  BEGIN
    v_from := ((p_payload->>'from') || ' 00:00:00+07')::timestamptz;
    v_to := ((p_payload->>'to') || ' 00:00:00+07')::timestamptz + interval '1 day';
  EXCEPTION WHEN OTHERS THEN
    PERFORM private.aka_agent_keyword_bot_fail('range_invalid');
  END;
  IF v_from IS NULL OR v_to IS NULL OR v_to <= v_from OR v_to - v_from > interval '91 days' THEN
    PERFORM private.aka_agent_keyword_bot_fail('range_invalid');
  END IF;
  v_statuses := CASE p_payload->>'outcome'
    WHEN 'sent' THEN ARRAY['sent', 'partial'] WHEN 'no_match' THEN ARRAY['no_match'] WHEN 'skipped' THEN ARRAY['skipped', 'expired']
    WHEN 'error' THEN ARRAY['send_failed', 'send_unknown', 'failed'] WHEN 'pending' THEN ARRAY['pending', 'processing', 'sending'] END;
  SELECT jsonb_build_object(
      'sent', count(*) FILTER (WHERE r.status IN ('sent', 'partial')), 'no_match', count(*) FILTER (WHERE r.status = 'no_match'),
      'skipped', count(*) FILTER (WHERE r.status IN ('skipped', 'expired')), 'error', count(*) FILTER (WHERE r.status IN ('send_failed', 'send_unknown', 'failed')),
      'pending', count(*) FILTER (WHERE r.status IN ('pending', 'processing', 'sending')))
  INTO v_totals
  FROM public.auto_keyword_bot_runs r
  WHERE r.bot_id = p_bot_id AND r.created_at >= v_from AND r.created_at < v_to
    AND (v_account IS NULL OR r.account_id = v_account) AND (v_rule IS NULL OR r.rule_id = v_rule);
  IF jsonb_typeof(p_payload->'cursor') = 'object' THEN
    v_cursor_id := private.aka_agent_keyword_bot_int(p_payload->'cursor'->'id');
    BEGIN
      v_cursor_at := (p_payload->'cursor'->>'at')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      v_cursor_at := NULL;
    END;
    IF v_cursor_id IS NULL OR v_cursor_at IS NULL THEN
      PERFORM private.aka_agent_keyword_bot_fail('invalid_request');
    END IF;
  END IF;
  WITH page AS (
    SELECT r FROM public.auto_keyword_bot_runs r
    WHERE r.bot_id = p_bot_id AND r.created_at >= v_from AND r.created_at < v_to
      AND (v_account IS NULL OR r.account_id = v_account) AND (v_rule IS NULL OR r.rule_id = v_rule)
      AND (v_statuses IS NULL OR r.status = ANY (v_statuses))
      AND (v_cursor_id IS NULL OR (r.created_at, r.id) < (v_cursor_at, v_cursor_id))
    ORDER BY r.created_at DESC, r.id DESC LIMIT v_limit + 1
  ), numbered AS (
    SELECT (p.r).*, row_number() OVER (ORDER BY (p.r).created_at DESC, (p.r).id DESC) AS rn FROM page p
  )
  SELECT COALESCE(jsonb_agg(private.aka_agent_keyword_bot_run_json(x, false) ORDER BY n.rn) FILTER (WHERE n.rn <= v_limit), '[]'::jsonb),
    CASE WHEN count(*) > v_limit THEN (SELECT jsonb_build_object('at', m.created_at, 'id', m.id) FROM numbered m WHERE m.rn = v_limit) END
  INTO v_items, v_next
  FROM numbered n JOIN public.auto_keyword_bot_runs x ON x.id = n.id;
  RETURN jsonb_build_object('botId', p_bot_id, 'from', p_payload->>'from', 'to', p_payload->>'to', 'totals', v_totals, 'items', v_items, 'nextCursor', v_next);
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Lõi chung (sau này thêm lớp mỏng cho Web / máy chủ) và RPC Desktop
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_keyword_bot(p_staff_id bigint, p_organization_id bigint, p_action text, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_payload jsonb := CASE WHEN jsonb_typeof(p_payload) = 'object' THEN p_payload ELSE '{}'::jsonb END;
  v_client jsonb := CASE WHEN jsonb_typeof(v_payload->'client') = 'object' THEN v_payload->'client' ELSE '{}'::jsonb END;
  v_open text[] := private.aka_agent_keyword_bot_channels(p_organization_id, p_staff_id);
  v_channels text[] := private.aka_agent_keyword_bot_client_channels(v_client, v_open);
  v_format integer := private.aka_agent_keyword_bot_client_format(v_client);
  v_bot bigint := private.aka_agent_keyword_bot_int(v_payload->'botId');
  v_run public.auto_keyword_bot_runs%ROWTYPE;
  b public.auto_keyword_bots%ROWTYPE;
  v_account bigint;
  v_channel text;
  v_endpoint text;
  v_name text;
  v_res jsonb;
  v_count integer;
  v_expected text[];
  v_actual text[];
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_action = 'access' THEN
    RETURN jsonb_build_object('channels', to_jsonb(v_channels), 'limits', private.aka_agent_keyword_bot_limits());
  END IF;
  IF p_action = 'runner_config' THEN
    RETURN private.aka_agent_keyword_bot_runner_config(p_staff_id, p_organization_id, v_channels, v_format);
  END IF;
  -- Báo kết quả luôn nhận, kể cả khi công tắc vừa tắt: tin đã gửi thì phải ghi.
  IF p_action = 'runner_report' THEN
    RETURN private.aka_agent_keyword_bot_report(p_staff_id, v_payload);
  END IF;
  IF cardinality(v_channels) = 0 THEN
    PERFORM private.aka_agent_keyword_bot_fail('not_enabled');
  END IF;
  IF p_action = 'runner_reserve' THEN
    RETURN private.aka_agent_keyword_bot_reserve(p_staff_id, p_organization_id, v_payload, v_channels, v_format);
  END IF;
  IF p_action = 'runner_log' THEN
    RETURN private.aka_agent_keyword_bot_log_items(p_staff_id, p_organization_id, v_payload, v_channels);
  END IF;

  IF p_action = 'list' THEN
    RETURN jsonb_build_object(
      'bots', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'isEnabled', x.is_enabled, 'revision', x.revision, 'updatedAt', x.updated_at,
            'ruleCount', (SELECT count(*) FROM public.auto_keyword_bot_rules r WHERE r.bot_id = x.id AND r.deleted_at IS NULL),
            'enabledRuleCount', (SELECT count(*) FROM public.auto_keyword_bot_rules r WHERE r.bot_id = x.id AND r.deleted_at IS NULL AND r.is_enabled),
            'needsUpdate', EXISTS (SELECT 1 FROM public.auto_keyword_bot_rules r WHERE r.bot_id = x.id AND r.deleted_at IS NULL AND r.format_version > v_format),
            'accounts', private.aka_agent_keyword_bot_targets_json(x.id, v_channels)) ORDER BY x.id DESC)
        FROM public.auto_keyword_bots x WHERE x.staff_id = p_staff_id AND x.deleted_at IS NULL), '[]'::jsonb),
      'unassignedAccounts', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('accountId', a.id, 'channel', c, 'endpointKey', '', 'name', COALESCE(a.name, ''), 'loginStatus', a.login_status) ORDER BY a.name, a.id)
        FROM public.auto_accounts a CROSS JOIN unnest(v_channels) c
        WHERE a.staff_id = p_staff_id AND private.aka_agent_keyword_bot_owned_account(p_staff_id, p_organization_id, a.id, c)
          AND NOT EXISTS (SELECT 1 FROM public.auto_keyword_bot_targets t WHERE t.account_id = a.id AND t.channel = c AND t.endpoint_key = ''
            AND t.staff_id = p_staff_id)), '[]'::jsonb),
      'limits', private.aka_agent_keyword_bot_limits());
  END IF;

  IF p_action = 'account_options' THEN
    RETURN jsonb_build_object('accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('accountId', a.id, 'channel', c, 'endpointKey', '', 'name', COALESCE(a.name, ''), 'loginStatus', a.login_status,
          'botId', x.id, 'botName', x.name) ORDER BY a.name, a.id)
      FROM public.auto_accounts a CROSS JOIN unnest(v_channels) c
      LEFT JOIN public.auto_keyword_bot_targets t ON t.account_id = a.id AND t.channel = c AND t.endpoint_key = '' AND t.staff_id = p_staff_id
      LEFT JOIN public.auto_keyword_bots x ON x.id = t.bot_id AND x.deleted_at IS NULL
      WHERE a.staff_id = p_staff_id AND private.aka_agent_keyword_bot_owned_account(p_staff_id, p_organization_id, a.id, c)), '[]'::jsonb));
  END IF;

  IF p_action = 'create' THEN
    v_name := private.aka_agent_keyword_bot_text(v_payload->'name', 1000);
    IF v_name IS NULL OR char_length(v_name) > 200 THEN
      PERFORM private.aka_agent_keyword_bot_fail('name_invalid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('aka-agent-keyword-bot:' || p_staff_id, 0));
    SELECT count(*) INTO v_count FROM public.auto_keyword_bots x WHERE x.staff_id = p_staff_id AND x.deleted_at IS NULL;
    IF v_count >= 50 THEN
      PERFORM private.aka_agent_keyword_bot_fail('bot_limit');
    END IF;
    IF EXISTS (SELECT 1 FROM public.auto_keyword_bots x WHERE x.staff_id = p_staff_id AND x.deleted_at IS NULL AND lower(btrim(x.name)) = lower(v_name)) THEN
      PERFORM private.aka_agent_keyword_bot_fail('name_taken');
    END IF;
    IF jsonb_typeof(v_payload->'accounts') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'accounts') = 0 THEN
      PERFORM private.aka_agent_keyword_bot_fail('account_required');
    END IF;
    INSERT INTO public.auto_keyword_bots (organization_id, staff_id, name, is_enabled)
    VALUES (p_organization_id, p_staff_id, v_name, v_payload->'isEnabled' IS NOT DISTINCT FROM 'true'::jsonb) RETURNING id INTO v_bot;
    IF v_payload->'startFrom'->>'kind' = 'copy' THEN
      SELECT * INTO b FROM public.auto_keyword_bots x WHERE x.id = private.aka_agent_keyword_bot_int(v_payload->'startFrom'->'botId')
        AND x.staff_id = p_staff_id AND x.deleted_at IS NULL;
      IF NOT FOUND THEN
        PERFORM private.aka_agent_keyword_bot_fail('bot_not_found');
      END IF;
      IF EXISTS (SELECT 1 FROM public.auto_keyword_bot_rules r WHERE r.bot_id = b.id AND r.deleted_at IS NULL AND r.format_version > v_format) THEN
        PERFORM private.aka_agent_keyword_bot_fail('update_required');
      END IF;
      UPDATE public.auto_keyword_bots x SET reply_when_staff_answered = b.reply_when_staff_answered WHERE x.id = v_bot;
      WITH src AS (
        SELECT r.*, row_number() OVER (ORDER BY r.sort_order, r.id) AS n FROM public.auto_keyword_bot_rules r WHERE r.bot_id = b.id AND r.deleted_at IS NULL
      ), ins AS (
        INSERT INTO public.auto_keyword_bot_rules (bot_id, name, is_enabled, sort_order, conditions, match_whole_word, match_ignore_accents, reply_text,
          min_gap_minutes, format_version)
        SELECT v_bot, s.name, s.is_enabled, (s.n - 1)::integer, s.conditions, s.match_whole_word, s.match_ignore_accents, s.reply_text, s.min_gap_minutes, s.format_version
        FROM src s ORDER BY s.n RETURNING id, sort_order
      )
      INSERT INTO public.auto_keyword_bot_rule_media (rule_id, sort_order, auto_media_file_id)
      SELECT i.id, m.sort_order, m.auto_media_file_id FROM ins i JOIN src s ON s.n - 1 = i.sort_order
      JOIN public.auto_keyword_bot_rule_media m ON m.rule_id = s.id;
    ELSIF jsonb_typeof(v_payload->'rules') = 'array' THEN
      PERFORM private.aka_agent_keyword_bot_write_rules(v_bot, v_payload->'rules', p_staff_id);
    END IF;
    v_res := private.aka_agent_keyword_bot_write_targets(p_staff_id, p_organization_id, v_bot, v_payload->'accounts', v_channels);
    RETURN jsonb_build_object('bot', private.aka_agent_keyword_bot_view(p_staff_id, v_bot, v_channels, v_format), 'accounts', v_res);
  END IF;

  -- Từ đây mọi thao tác cần một bot của nhân viên (trừ loại trừ / chạy lại theo tài khoản).
  IF p_action IN ('exclusions', 'exclusion_remove', 'resume') THEN
    v_account := private.aka_agent_keyword_bot_int(v_payload->'accountId');
    v_channel := private.aka_agent_keyword_bot_text(v_payload->'channel', 50);
    v_endpoint := COALESCE(private.aka_agent_keyword_bot_text(v_payload->'endpointKey', 100), '');
    IF v_channel IS NULL OR NOT (v_channel = ANY (v_channels))
       OR NOT private.aka_agent_keyword_bot_owned_account(p_staff_id, p_organization_id, v_account, v_channel) THEN
      PERFORM private.aka_agent_keyword_bot_fail('account_not_found');
    END IF;
    IF p_action = 'resume' THEN
      UPDATE public.auto_keyword_bot_targets t SET paused_until = NULL, pause_code = NULL, updated_at = v_now
      WHERE t.account_id = v_account AND t.channel = v_channel AND t.endpoint_key = v_endpoint AND t.staff_id = p_staff_id;
      RETURN jsonb_build_object('resumed', true);
    END IF;
    IF p_action = 'exclusion_remove' THEN
      DELETE FROM public.auto_keyword_bot_exclusions e WHERE e.account_id = v_account AND e.channel = v_channel AND e.endpoint_key = v_endpoint
        AND e.kind = 'customer' AND e.value = private.aka_agent_keyword_bot_text(v_payload->'value', 200);
    END IF;
    RETURN jsonb_build_object('items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('value', e.value, 'name', e.name, 'createdAt', e.created_at) ORDER BY e.created_at DESC)
      FROM public.auto_keyword_bot_exclusions e WHERE e.account_id = v_account AND e.channel = v_channel AND e.endpoint_key = v_endpoint
        AND e.kind = 'customer'), '[]'::jsonb));
  END IF;

  IF p_action = 'exclusion_add' THEN
    SELECT * INTO v_run FROM public.auto_keyword_bot_runs r WHERE r.id = private.aka_agent_keyword_bot_int(v_payload->'runId') AND r.staff_id = p_staff_id;
    IF NOT FOUND OR v_run.customer_key IS NULL THEN
      PERFORM private.aka_agent_keyword_bot_fail('run_not_found');
    END IF;
    -- Tài khoản đã xoá hoặc đã chuyển sang nhân viên khác: người cũ không sửa được danh sách của tài khoản đó nữa.
    IF NOT private.aka_agent_keyword_bot_owned_account(p_staff_id, p_organization_id, v_run.account_id, v_run.channel) THEN
      PERFORM private.aka_agent_keyword_bot_fail('account_not_found');
    END IF;
    IF (SELECT count(*) FROM public.auto_keyword_bot_exclusions e WHERE e.account_id = v_run.account_id AND e.channel = v_run.channel
        AND e.endpoint_key = v_run.endpoint_key) >= 5000 THEN
      PERFORM private.aka_agent_keyword_bot_fail('exclusion_limit');
    END IF;
    INSERT INTO public.auto_keyword_bot_exclusions (account_id, channel, endpoint_key, kind, value, name, source, created_by)
    VALUES (v_run.account_id, v_run.channel, v_run.endpoint_key, 'customer', v_run.customer_key, v_run.customer_name, 'log', p_staff_id)
    ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('run', private.aka_agent_keyword_bot_run_json(v_run, true));
  END IF;

  IF p_action = 'log_detail' THEN
    SELECT * INTO v_run FROM public.auto_keyword_bot_runs r WHERE r.id = private.aka_agent_keyword_bot_int(v_payload->'runId') AND r.staff_id = p_staff_id;
    IF NOT FOUND THEN
      PERFORM private.aka_agent_keyword_bot_fail('run_not_found');
    END IF;
    RETURN private.aka_agent_keyword_bot_run_json(v_run, true);
  END IF;

  IF p_action NOT IN ('get', 'save', 'save_accounts', 'set_enabled', 'delete', 'log') THEN
    PERFORM private.aka_agent_keyword_bot_fail('invalid_request');
  END IF;
  SELECT * INTO b FROM public.auto_keyword_bots x WHERE x.id = v_bot AND x.staff_id = p_staff_id AND x.deleted_at IS NULL;
  IF NOT FOUND THEN
    PERFORM private.aka_agent_keyword_bot_fail('bot_not_found');
  END IF;

  IF p_action = 'get' THEN
    RETURN private.aka_agent_keyword_bot_view(p_staff_id, v_bot, v_channels, v_format);
  END IF;
  IF p_action = 'log' THEN
    RETURN private.aka_agent_keyword_bot_log_page(v_bot, v_payload);
  END IF;

  -- Thao tác đụng nhiều nơi áp dụng (như `create`) đi lần lượt theo nhân viên: hai bot chuyển tài khoản qua lại cùng lúc không khoá chéo.
  IF p_action IN ('save_accounts', 'delete') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('aka-agent-keyword-bot:' || p_staff_id, 0));
  END IF;
  SELECT * INTO b FROM public.auto_keyword_bots x WHERE x.id = v_bot FOR UPDATE;
  IF b.deleted_at IS NOT NULL THEN
    PERFORM private.aka_agent_keyword_bot_fail('bot_not_found');
  END IF;

  IF p_action = 'set_enabled' THEN
    IF v_payload->'isEnabled' IS NOT DISTINCT FROM 'true'::jsonb AND EXISTS (SELECT 1 FROM public.auto_keyword_bot_rules r
        WHERE r.bot_id = v_bot AND r.deleted_at IS NULL AND r.format_version > v_format) THEN
      PERFORM private.aka_agent_keyword_bot_fail('update_required');
    END IF;
    UPDATE public.auto_keyword_bots x SET is_enabled = v_payload->'isEnabled' IS NOT DISTINCT FROM 'true'::jsonb, revision = x.revision + 1, updated_at = v_now
    WHERE x.id = v_bot AND x.is_enabled IS DISTINCT FROM (v_payload->'isEnabled' IS NOT DISTINCT FROM 'true'::jsonb);
    RETURN private.aka_agent_keyword_bot_view(p_staff_id, v_bot, v_channels, v_format);
  END IF;

  IF p_action = 'delete' THEN
    UPDATE public.auto_keyword_bots x SET deleted_at = v_now, is_enabled = false, revision = x.revision + 1, updated_at = v_now WHERE x.id = v_bot;
    DELETE FROM public.auto_keyword_bot_targets t WHERE t.bot_id = v_bot;
    RETURN jsonb_build_object('botId', v_bot);
  END IF;

  IF p_action = 'save' THEN
    IF private.aka_agent_keyword_bot_int(v_payload->'expectedRevision') IS DISTINCT FROM b.revision THEN
      PERFORM private.aka_agent_keyword_bot_fail('revision_conflict');
    END IF;
    IF EXISTS (SELECT 1 FROM public.auto_keyword_bot_rules r WHERE r.bot_id = v_bot AND r.deleted_at IS NULL AND r.format_version > v_format) THEN
      PERFORM private.aka_agent_keyword_bot_fail('update_required');
    END IF;
    v_name := private.aka_agent_keyword_bot_text(v_payload->'name', 1000);
    IF v_name IS NULL OR char_length(v_name) > 200 THEN
      PERFORM private.aka_agent_keyword_bot_fail('name_invalid');
    END IF;
    IF EXISTS (SELECT 1 FROM public.auto_keyword_bots x WHERE x.staff_id = p_staff_id AND x.deleted_at IS NULL AND x.id <> v_bot
               AND lower(btrim(x.name)) = lower(v_name)) THEN
      PERFORM private.aka_agent_keyword_bot_fail('name_taken');
    END IF;
    PERFORM private.aka_agent_keyword_bot_write_rules(v_bot, v_payload->'rules', p_staff_id);
    UPDATE public.auto_keyword_bots x SET name = v_name, is_enabled = v_payload->'isEnabled' IS NOT DISTINCT FROM 'true'::jsonb,
      reply_when_staff_answered = v_payload->'replyWhenStaffAnswered' IS NOT DISTINCT FROM 'true'::jsonb, revision = x.revision + 1, updated_at = v_now
    WHERE x.id = v_bot;
    RETURN private.aka_agent_keyword_bot_view(p_staff_id, v_bot, v_channels, v_format);
  END IF;

  -- save_accounts
  IF jsonb_typeof(v_payload->'accounts') IS DISTINCT FROM 'array' THEN
    PERFORM private.aka_agent_keyword_bot_fail('invalid_request');
  END IF;
  SELECT COALESCE(array_agg(x #>> '{}' ORDER BY x #>> '{}'), ARRAY[]::text[]) INTO v_expected
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_payload->'expected') = 'array' THEN v_payload->'expected' ELSE '[]'::jsonb END) x WHERE jsonb_typeof(x) = 'string';
  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_actual FROM (
    SELECT t.account_id || ':' || t.channel || ':' || t.endpoint_key AS k FROM public.auto_keyword_bot_targets t
    JOIN public.auto_accounts a ON a.id = t.account_id AND a.staff_id = p_staff_id AND NOT COALESCE(a.is_delete, false)
    WHERE t.bot_id = v_bot AND t.channel = ANY (v_channels)) q;
  IF v_expected IS DISTINCT FROM v_actual THEN
    PERFORM private.aka_agent_keyword_bot_fail('accounts_conflict');
  END IF;
  IF jsonb_array_length(v_payload->'accounts') = 0
     AND NOT EXISTS (SELECT 1 FROM public.auto_keyword_bot_targets t WHERE t.bot_id = v_bot AND NOT (t.channel = ANY (v_channels))) THEN
    PERFORM private.aka_agent_keyword_bot_fail('account_required');
  END IF;
  v_res := private.aka_agent_keyword_bot_write_targets(p_staff_id, p_organization_id, v_bot, v_payload->'accounts', v_channels);
  UPDATE public.auto_keyword_bots x SET updated_at = v_now WHERE x.id = v_bot;
  RETURN jsonb_build_object('bot', private.aka_agent_keyword_bot_view(p_staff_id, v_bot, v_channels, v_format), 'accounts', v_res);
END;
$function$;

CREATE FUNCTION public.aka_agent_desktop_keyword_bot(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '5s'
SET statement_timeout TO '15s'
AS $function$
DECLARE
  v_staff bigint;
  v_org bigint;
  v_msg text;
  v_detail text;
  v_d jsonb;
  v_code text;
BEGIN
  SELECT ctx.staff_id, ctx.organization_id INTO v_staff, v_org FROM private.aka_agent_desktop_data_context() AS ctx LIMIT 1;
  IF v_staff IS NULL OR v_staff <= 0 OR v_org IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'keyword_bot_desktop_identity_required';
  END IF;
  RETURN jsonb_build_object('ok', true, 'data', private.aka_agent_keyword_bot(v_staff, v_org, p_action, p_payload));
EXCEPTION WHEN raise_exception THEN
  GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT, v_detail = PG_EXCEPTION_DETAIL;
  IF v_msg NOT LIKE 'keyword_bot:%' THEN
    RAISE;
  END IF;
  v_code := substr(v_msg, length('keyword_bot:') + 1);
  BEGIN
    v_d := NULLIF(v_detail, '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_d := '{}'::jsonb;
  END;
  RETURN jsonb_build_object('ok', false, 'code', v_code, 'message', private.aka_agent_keyword_bot_error_message(v_code), 'detail', COALESCE(v_d, '{}'::jsonb));
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Job dọn: lượt đang gửi mà app không báo quá 10 phút thì "không rõ"; nhật ký giữ 90 ngày.
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_keyword_bot_maintenance()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '5s'
SET statement_timeout TO '90s'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_lost integer := 0;
  v_deleted integer := 0;
  v_n integer;
  v_batches integer := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('aka-agent-keyword-bot-maintenance', 0)) THEN
    RETURN jsonb_build_object('busy', true);
  END IF;
  UPDATE public.auto_keyword_bot_runs SET status = 'send_unknown', reason_code = 'runner_lost', sent_at = COALESCE(sent_at, updated_at), updated_at = v_now
  WHERE id IN (SELECT x.id FROM public.auto_keyword_bot_runs x WHERE x.status = 'sending' AND x.updated_at < v_now - interval '10 minutes' LIMIT 5000 FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_lost = ROW_COUNT;
  LOOP
    DELETE FROM public.auto_keyword_bot_runs
    WHERE id IN (SELECT x.id FROM public.auto_keyword_bot_runs x WHERE x.created_at < v_now - interval '90 days' ORDER BY x.created_at LIMIT 5000);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_deleted := v_deleted + v_n;
    v_batches := v_batches + 1;
    EXIT WHEN v_n < 5000 OR v_batches >= 20 OR clock_timestamp() > v_now + interval '60 seconds';
  END LOOP;
  RETURN jsonb_build_object('runnerLost', v_lost, 'deleted', v_deleted);
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Quyền
-- ---------------------------------------------------------------------------------------------------------------------

DO $grants$
DECLARE
  f regprocedure;
  v_n integer := 0;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE (n.nspname = 'private' AND p.proname LIKE 'aka\_agent\_keyword\_bot%') OR (n.nspname = 'public' AND p.proname = 'aka_agent_desktop_keyword_bot') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f);
    v_n := v_n + 1;
  END LOOP;
  IF v_n < 20 THEN
    RAISE EXCEPTION 'v692 grants: only % functions found', v_n;
  END IF;
END
$grants$;
GRANT EXECUTE ON FUNCTION public.aka_agent_desktop_keyword_bot(text, jsonb) TO aka_agent_desktop;

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-keyword-bot-maintenance') THEN
      PERFORM cron.schedule('aka-agent-keyword-bot-maintenance', '3-59/5 * * * *', 'SELECT private.aka_agent_keyword_bot_maintenance();');
    END IF;
  END IF;
END
$cron$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Hậu kiểm
-- ---------------------------------------------------------------------------------------------------------------------

DO $postflight$
DECLARE
  v_bad text;
BEGIN
  SELECT string_agg(t, ', ') INTO v_bad FROM unnest(ARRAY['auto_keyword_bots', 'auto_keyword_bot_targets', 'auto_keyword_bot_rules',
    'auto_keyword_bot_rule_media', 'auto_keyword_bot_runs', 'auto_keyword_bot_exclusions']) t
  WHERE to_regclass('public.' || t) IS NULL OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.' || t));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'v692 postflight: tables %', v_bad;
  END IF;
  SELECT string_agg(t || '/' || r, ', ') INTO v_bad
  FROM unnest(ARRAY['auto_keyword_bots', 'auto_keyword_bot_targets', 'auto_keyword_bot_rules', 'auto_keyword_bot_rule_media',
    'auto_keyword_bot_runs', 'auto_keyword_bot_exclusions']) t
  CROSS JOIN unnest(ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop']) r
  WHERE has_table_privilege(r, 'public.' || t, 'SELECT') OR has_table_privilege(r, 'public.' || t, 'INSERT') OR has_table_privilege(r, 'public.' || t, 'UPDATE');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'v692 postflight: table privileges %', v_bad;
  END IF;
  IF has_function_privilege('anon', 'public.aka_agent_desktop_keyword_bot(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_desktop_keyword_bot(text,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_desktop_keyword_bot(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'private.aka_agent_keyword_bot(bigint,bigint,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'v692 postflight: function privileges wrong';
  END IF;
  IF (SELECT s.value::jsonb->'channels'->'facebook_messenger'->>'audience' FROM public.auto_system_settings s WHERE s.key = 'keyword_bot') <> 'off' THEN
    RAISE EXCEPTION 'v692 postflight: keyword_bot must start off';
  END IF;
END
$postflight$;

COMMIT;
