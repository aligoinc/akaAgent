-- V788 (số tạm, lấy lại ngay trước khi apply): Bot sự kiện TikTok, tự trả lời comment mới trên video của tài khoản TikTok.
-- Hợp đồng: docs/TIKTOK_EVENT_BOT_TECH.md; phương án + câu anh chốt 14/12/2026: docs/TIKTOK_COMMENT_REPLY_BOT_PLAN.md.
--
-- Chỉ thêm đối tượng mới (4 bảng, hàm aka_agent_*tiktok_event_bot*, job pg_cron). KHÔNG sửa hàm nào của V672 / V758: chỉ gọi
-- private.aka_agent_event_bot_config / _access / _runtime_on / _int / _blank / _desktop_staff (V672) và
-- public.aka_agent_tiktok_org_enabled (V758). Bật theo công tắc event_bot có sẵn + tiktok.campaigns, không thêm công tắc.
-- Không đọc / ghi hạn mức, auto_campaign_details, auto_engine_leases, khoá thao tác.
-- DDL làm PostgREST nạp lại schema: apply ngoài giờ làm việc, khi anh bảo. Gỡ: rollback_v788_tiktok_event_bot.sql.

BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '2min';

DO $preflight$
DECLARE
  v_missing text;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v%\_tiktok\_event\_bot') THEN
    RAISE EXCEPTION 'tiktok_event_bot already recorded in the migration ledger';
  END IF;
  IF to_regclass('public.auto_tiktok_event_bot_settings') IS NOT NULL OR to_regclass('public.auto_tiktok_event_bot_rules') IS NOT NULL
     OR to_regclass('public.auto_tiktok_event_bot_jobs') IS NOT NULL OR to_regclass('public.auto_tiktok_event_bot_exclusions') IS NOT NULL THEN
    RAISE EXCEPTION 'tiktok_event_bot tables already exist';
  END IF;
  SELECT string_agg(t, ', ') INTO v_missing FROM unnest(ARRAY[
    'public.auto_accounts', 'public.org_staff', 'public.auto_system_settings', 'public.auto_staff_device_presence']) AS t
  WHERE to_regclass(t) IS NULL;
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'tiktok_event_bot needs tables: %', v_missing; END IF;
  SELECT string_agg(f, ', ') INTO v_missing FROM unnest(ARRAY[
    'private.aka_agent_event_bot_config()', 'private.aka_agent_event_bot_access(bigint,bigint)',
    'private.aka_agent_event_bot_runtime_on(jsonb,text)', 'private.aka_agent_event_bot_int(jsonb)',
    'private.aka_agent_event_bot_blank(text)', 'private.aka_agent_event_bot_desktop_staff()',
    'public.aka_agent_tiktok_org_enabled(bigint)']) AS f WHERE to_regprocedure(f) IS NULL;
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'tiktok_event_bot needs functions: %', v_missing; END IF;
  SELECT string_agg(c, ', ') INTO v_missing FROM unnest(ARRAY[
    'auto_accounts.username', 'auto_accounts.flatform_type', 'auto_accounts.login_status', 'auto_accounts.staff_id',
    'auto_accounts.organization_id', 'auto_accounts.is_delete', 'auto_staff_device_presence.runtime_state',
    'auto_staff_device_presence.last_seen_at', 'auto_staff_device_presence.ended_at', 'auto_staff_device_presence.app_version']) AS c
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns ic WHERE ic.table_schema = 'public'
                    AND ic.table_name = split_part(c, '.', 1) AND ic.column_name = split_part(c, '.', 2));
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'tiktok_event_bot needs columns: %', v_missing; END IF;
END
$preflight$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Bảng
-- ---------------------------------------------------------------------------------------------------------------------

CREATE TABLE public.auto_tiktok_event_bot_settings (
  account_id bigint PRIMARY KEY,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  config jsonb NOT NULL DEFAULT '{"defaultReply":{"enabled":false,"message":""},"delay":{"minSeconds":20,"maxSeconds":60},"minGapMinutes":720}'::jsonb,
  default_revision integer NOT NULL DEFAULT 1,
  enabled_at timestamptz,
  paused_until timestamptz,
  pause_code text,
  pause_reason text,
  hidden_streak integer NOT NULL DEFAULT 0,
  self_uid text,
  self_username text,
  last_scan_at timestamptz,
  last_claim_at timestamptz,
  revision integer NOT NULL DEFAULT 1,
  updated_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.auto_tiktok_event_bot_rules (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 80),
  enabled boolean NOT NULL DEFAULT true,
  position integer NOT NULL DEFAULT 0,
  revision integer NOT NULL DEFAULT 1,
  conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
  match_whole_word boolean NOT NULL DEFAULT true,
  match_ignore_accents boolean NOT NULL DEFAULT true,
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  is_delete boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_auto_tiktok_event_bot_rules_account ON public.auto_tiktok_event_bot_rules (account_id, position) WHERE NOT is_delete;

CREATE TABLE public.auto_tiktok_event_bot_jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  rule_id bigint,
  rule_revision integer,
  video_id text NOT NULL,
  comment_id text NOT NULL,
  comment_text text CHECK (comment_text IS NULL OR char_length(comment_text) <= 500),
  comment_at timestamptz,
  recipient_uid text,
  recipient_username text,
  recipient_name text,
  dedupe_key text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('pending', 'sending', 'sent', 'skipped', 'expired', 'failed', 'unknown')),
  reason_code text,
  error_code text,
  error_message text CHECK (error_message IS NULL OR char_length(error_message) <= 300),
  message_template text,
  send_after timestamptz,
  expires_at timestamptz,
  claim_token uuid,
  claimed_at timestamptz,
  claimed_by text,
  runner_id text,
  sent_at timestamptz,
  reply_id text,
  reply_status integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_auto_tiktok_event_bot_jobs_pending ON public.auto_tiktok_event_bot_jobs (account_id, send_after) WHERE status = 'pending';
CREATE INDEX idx_auto_tiktok_event_bot_jobs_account_created ON public.auto_tiktok_event_bot_jobs (account_id, created_at DESC);
CREATE INDEX idx_auto_tiktok_event_bot_jobs_expires ON public.auto_tiktok_event_bot_jobs (expires_at) WHERE status = 'pending';
CREATE INDEX idx_auto_tiktok_event_bot_jobs_sending ON public.auto_tiktok_event_bot_jobs (claimed_at) WHERE status = 'sending';
CREATE UNIQUE INDEX uq_auto_tiktok_event_bot_jobs_one_sending ON public.auto_tiktok_event_bot_jobs (account_id) WHERE status = 'sending';
CREATE INDEX idx_auto_tiktok_event_bot_jobs_recipient_sent ON public.auto_tiktok_event_bot_jobs (account_id, recipient_uid, sent_at DESC) WHERE status = 'sent';
CREATE INDEX idx_auto_tiktok_event_bot_jobs_created ON public.auto_tiktok_event_bot_jobs (created_at);

CREATE TABLE public.auto_tiktok_event_bot_exclusions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('uid', 'username')),
  value text NOT NULL,
  name text CHECK (name IS NULL OR char_length(name) <= 80),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'log')),
  created_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, kind, value)
);

ALTER TABLE public.auto_tiktok_event_bot_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_tiktok_event_bot_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_tiktok_event_bot_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_tiktok_event_bot_exclusions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_tiktok_event_bot_settings, public.auto_tiktok_event_bot_rules, public.auto_tiktok_event_bot_jobs,
  public.auto_tiktok_event_bot_exclusions FROM PUBLIC, anon, authenticated, service_role;
DO $seq$
DECLARE v_seq text;
BEGIN
  FOR v_seq IN SELECT pg_get_serial_sequence('public.' || t, 'id')
               FROM unnest(ARRAY['auto_tiktok_event_bot_rules', 'auto_tiktok_event_bot_jobs', 'auto_tiktok_event_bot_exclusions']) t LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role', v_seq);
  END LOOP;
END
$seq$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Hàm nền
-- ---------------------------------------------------------------------------------------------------------------------

-- Nhân viên + tổ chức dùng được Bot sự kiện TikTok không: công tắc event_bot cho nhân viên, runtime desktop bật, tổ chức bật TikTok.
CREATE FUNCTION private.aka_agent_tiktok_event_bot_access(p_organization_id bigint, p_staff_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT private.aka_agent_event_bot_runtime_on(private.aka_agent_event_bot_config(), 'desktop')
     AND private.aka_agent_event_bot_access(p_organization_id, p_staff_id)
     AND public.aka_agent_tiktok_org_enabled(p_organization_id);
$function$;

-- Cài đặt chung đã chuẩn hoá (thiếu / sai thì về mặc định như Bot sự kiện Zalo).
CREATE FUNCTION private.aka_agent_tiktok_event_bot_config_norm(p_config jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  c jsonb := CASE WHEN jsonb_typeof(p_config) = 'object' THEN p_config ELSE '{}'::jsonb END;
  v_min integer := CASE WHEN jsonb_typeof(c->'delay'->'minSeconds') = 'number' AND (c->'delay'->>'minSeconds') ~ '^[0-9]{1,4}$' THEN (c->'delay'->>'minSeconds')::int ELSE 20 END;
  v_max integer := CASE WHEN jsonb_typeof(c->'delay'->'maxSeconds') = 'number' AND (c->'delay'->>'maxSeconds') ~ '^[0-9]{1,4}$' THEN (c->'delay'->>'maxSeconds')::int ELSE 60 END;
  v_gap integer := CASE WHEN jsonb_typeof(c->'minGapMinutes') = 'number' AND (c->>'minGapMinutes') ~ '^[0-9]{1,6}$' THEN (c->>'minGapMinutes')::int ELSE 720 END;
BEGIN
  v_min := LEAST(600, GREATEST(0, v_min));
  v_max := LEAST(600, GREATEST(v_min, v_max));
  RETURN jsonb_build_object(
    'defaultReply', jsonb_build_object(
      'enabled', c->'defaultReply'->'enabled' = 'true'::jsonb,
      'message', COALESCE(left(c->'defaultReply'->>'message', 2000), '')),
    'delay', jsonb_build_object('minSeconds', v_min, 'maxSeconds', v_max),
    'minGapMinutes', LEAST(43200, GREATEST(0, v_gap)));
END;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_excluded(p_account_id bigint, p_uid text, p_username text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.auto_tiktok_event_bot_exclusions x
                 WHERE x.account_id = p_account_id AND x.kind = 'uid' AND x.value = btrim(p_uid) AND NULLIF(btrim(p_uid), '') IS NOT NULL)
      OR EXISTS (SELECT 1 FROM public.auto_tiktok_event_bot_exclusions x
                 WHERE x.account_id = p_account_id AND x.kind = 'username' AND x.value = lower(btrim(p_username))
                   AND NULLIF(btrim(p_username), '') IS NOT NULL);
$function$;

-- Bot đã trả lời người này (bất kỳ quy tắc nào của tài khoản) trong p_minutes phút.
CREATE FUNCTION private.aka_agent_tiktok_event_bot_gap_hit(p_account_id bigint, p_uid text, p_minutes integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT COALESCE(p_minutes, 0) > 0 AND NULLIF(btrim(p_uid), '') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.auto_tiktok_event_bot_jobs j
    WHERE j.account_id = p_account_id AND j.recipient_uid = p_uid AND j.status = 'sent'
      AND j.sent_at > clock_timestamp() - make_interval(mins => p_minutes));
$function$;

-- Tài khoản TikTok chưa xoá của đúng nhân viên, đang bật bot, nhân viên còn quyền. Trả dòng settings hoặc không có dòng.
CREATE FUNCTION private.aka_agent_tiktok_event_bot_runner_account(p_staff_id bigint, p_account_id bigint)
RETURNS SETOF public.auto_tiktok_event_bot_settings
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  s public.auto_tiktok_event_bot_settings%ROWTYPE;
BEGIN
  SELECT st.* INTO s FROM public.auto_tiktok_event_bot_settings st
  JOIN public.auto_accounts a ON a.id = st.account_id AND a.staff_id = st.staff_id AND a.organization_id = st.organization_id
  WHERE st.account_id = p_account_id AND st.enabled AND st.staff_id = p_staff_id
    AND lower(btrim(COALESCE(a.flatform_type, ''))) = 'tiktok' AND NOT COALESCE(a.is_delete, false);
  IF s.account_id IS NULL OR NOT private.aka_agent_tiktok_event_bot_access(s.organization_id, s.staff_id) THEN
    RETURN;
  END IF;
  RETURN NEXT s;
END;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_since(p_enabled_at timestamptz)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT GREATEST(COALESCE(p_enabled_at, clock_timestamp()), clock_timestamp() - interval '24 hours');
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- RPC cho app Desktop (nhân viên lấy từ phiên)
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION public.aka_agent_desktop_tiktok_event_bot_sync_v1()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET statement_timeout TO '5s'
AS $function$
DECLARE
  v_staff bigint := private.aka_agent_event_bot_desktop_staff();
  v_cfg jsonb := private.aka_agent_event_bot_config();
  v_org bigint;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT s.organization_id INTO v_org FROM public.org_staff s WHERE s.id = v_staff;
  IF NOT private.aka_agent_tiktok_event_bot_access(v_org, v_staff) THEN
    RETURN jsonb_build_object('ok', true, 'enabled', false, 'pollSeconds', (v_cfg->>'pollSeconds')::int, 'scanSeconds', 180, 'accounts', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object('ok', true, 'enabled', true, 'pollSeconds', (v_cfg->>'pollSeconds')::int, 'scanSeconds', 180,
    'accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'accountId', s.account_id, 'revision', s.revision, 'since', private.aka_agent_tiktok_event_bot_since(s.enabled_at),
        'pausedUntil', CASE WHEN s.paused_until > v_now THEN s.paused_until END,
        'pauseCode', CASE WHEN s.paused_until > v_now THEN s.pause_code END,
        'selfUsername', COALESCE(s.self_username, NULLIF(lower(btrim(a.username)), '')),
        'defaultReply', jsonb_build_object('enabled', private.aka_agent_tiktok_event_bot_config_norm(s.config)->'defaultReply'->'enabled',
          'revision', s.default_revision),
        'rules', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'revision', r.revision, 'position', r.position,
            'conditions', r.conditions, 'matchWholeWord', r.match_whole_word, 'matchIgnoreAccents', r.match_ignore_accents)
            ORDER BY r.position, r.id)
          FROM public.auto_tiktok_event_bot_rules r WHERE r.account_id = s.account_id AND r.enabled AND NOT r.is_delete), '[]'::jsonb))
        ORDER BY s.account_id)
      FROM public.auto_tiktok_event_bot_settings s
      JOIN public.auto_accounts a ON a.id = s.account_id AND a.staff_id = s.staff_id AND a.organization_id = s.organization_id
      WHERE s.enabled AND s.staff_id = v_staff
        AND lower(btrim(COALESCE(a.flatform_type, ''))) = 'tiktok' AND NOT COALESCE(a.is_delete, false)), '[]'::jsonb));
END;
$function$;

-- Comment mới máy đọc ở Studio (đã so từ khoá trên máy). Xem docs/TIKTOK_EVENT_BOT_TECH.md mục 3.
CREATE FUNCTION public.aka_agent_desktop_tiktok_event_bot_comments_v1(p_account_id bigint, p_self jsonb, p_comments jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '3s'
SET statement_timeout TO '10s'
AS $function$
DECLARE
  v_staff bigint := private.aka_agent_event_bot_desktop_staff();
  v_now timestamptz := clock_timestamp();
  s public.auto_tiktok_event_bot_settings%ROWTYPE;
  v_cfg jsonb;
  v_since timestamptz;
  v_self_uid text := NULLIF(btrim(COALESCE(p_self->>'uid', '')), '');
  v_self_name text := NULLIF(lower(btrim(COALESCE(p_self->>'username', ''))), '');
  v_created integer := 0;
  v_skipped integer := 0;
  v_total integer := 0;
BEGIN
  IF p_comments IS NULL OR jsonb_typeof(p_comments) <> 'array' OR jsonb_array_length(p_comments) > 200 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_request', 'message', 'Danh sách comment không hợp lệ.');
  END IF;
  SELECT * INTO s FROM private.aka_agent_tiktok_event_bot_runner_account(v_staff, p_account_id);
  IF s.account_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'account_not_eligible', 'message', 'Tài khoản không chạy bot ở máy này.');
  END IF;
  v_cfg := private.aka_agent_tiktok_event_bot_config_norm(s.config);
  v_since := private.aka_agent_tiktok_event_bot_since(s.enabled_at);

  WITH raw AS (
    SELECT DISTINCT ON (btrim(x->>'commentId'))
      btrim(x->>'commentId') AS cid, btrim(x->>'videoId') AS vid, NULLIF(btrim(COALESCE(x->>'uid', '')), '') AS uid,
      NULLIF(lower(btrim(COALESCE(x->>'username', ''))), '') AS uname, left(NULLIF(btrim(COALESCE(x->>'name', '')), ''), 200) AS name,
      left(COALESCE(x->>'text', ''), 500) AS text,
      to_timestamp((x->>'createTime')::bigint) AS at,
      private.aka_agent_event_bot_int(x->'ruleId') AS rule_id, private.aka_agent_event_bot_int(x->'ruleRevision') AS rule_rev
    FROM jsonb_array_elements(p_comments) x
    WHERE jsonb_typeof(x) = 'object' AND COALESCE(btrim(x->>'commentId'), '') ~ '^[0-9]{5,30}$'
      AND COALESCE(btrim(x->>'videoId'), '') ~ '^[0-9]{5,30}$' AND COALESCE(x->>'createTime', '') ~ '^[0-9]{9,11}$'
    ORDER BY btrim(x->>'commentId')
  ), fresh AS (
    SELECT raw.* FROM raw
    WHERE raw.at >= v_since AND raw.at <= v_now + interval '10 minutes'
      AND NOT (v_self_uid IS NOT NULL AND raw.uid = v_self_uid)
      AND NOT (v_self_name IS NOT NULL AND raw.uname = v_self_name)
  ), decided AS (
    SELECT f.*, r.id AS r_id, r.message AS r_message,
      CASE
        WHEN private.aka_agent_tiktok_event_bot_excluded(p_account_id, f.uid, f.uname) THEN 'excluded'
        WHEN f.rule_id IS NOT NULL AND r.id IS NULL THEN 'rule_changed'
        WHEN f.rule_id IS NULL AND NOT (v_cfg->'defaultReply'->'enabled' = 'true'::jsonb
             AND NOT private.aka_agent_event_bot_blank(v_cfg->'defaultReply'->>'message')) THEN 'no_match'
        WHEN private.aka_agent_tiktok_event_bot_gap_hit(p_account_id, f.uid, (v_cfg->>'minGapMinutes')::int) THEN 'min_gap'
      END AS reason
    FROM fresh f
    LEFT JOIN public.auto_tiktok_event_bot_rules r ON r.id = f.rule_id AND r.account_id = p_account_id AND r.enabled
      AND NOT r.is_delete AND r.revision = f.rule_rev
  ), ins AS (
    INSERT INTO public.auto_tiktok_event_bot_jobs (account_id, organization_id, staff_id, rule_id, rule_revision, video_id, comment_id,
      comment_text, comment_at, recipient_uid, recipient_username, recipient_name, dedupe_key, status, reason_code, message_template,
      send_after, expires_at, created_at, updated_at)
    SELECT p_account_id, s.organization_id, s.staff_id, d.rule_id,
      CASE WHEN d.rule_id IS NULL THEN s.default_revision ELSE d.rule_rev END,
      d.vid, d.cid, d.text, d.at, d.uid, d.uname, d.name,
      'tiktok_comment:' || p_account_id || ':' || d.cid,
      CASE WHEN d.reason IS NULL THEN 'pending' ELSE 'skipped' END, d.reason,
      CASE WHEN d.rule_id IS NULL THEN v_cfg->'defaultReply'->>'message' ELSE d.r_message END,
      v_now + make_interval(secs => (v_cfg->'delay'->>'minSeconds')::int
        + floor(random() * ((v_cfg->'delay'->>'maxSeconds')::int - (v_cfg->'delay'->>'minSeconds')::int + 1))),
      d.at + interval '24 hours', v_now, v_now
    FROM decided d
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING status
  )
  SELECT count(*) FILTER (WHERE status = 'pending'), count(*) FILTER (WHERE status = 'skipped') INTO v_created, v_skipped FROM ins;
  SELECT count(*) INTO v_total FROM jsonb_array_elements(p_comments);

  UPDATE public.auto_tiktok_event_bot_settings SET last_scan_at = v_now,
    self_uid = COALESCE(v_self_uid, self_uid), self_username = COALESCE(v_self_name, self_username)
  WHERE account_id = p_account_id;
  RETURN jsonb_build_object('ok', true, 'created', v_created, 'skipped', v_skipped, 'ignored', GREATEST(0, v_total - v_created - v_skipped));
END;
$function$;

CREATE FUNCTION public.aka_agent_desktop_tiktok_event_bot_claim_v1(p_runner_id text, p_account_ids bigint[], p_limit integer DEFAULT 5)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '2s'
SET statement_timeout TO '5s'
AS $function$
DECLARE
  v_staff bigint := private.aka_agent_event_bot_desktop_staff();
  v_cfg jsonb := private.aka_agent_event_bot_config();
  v_now timestamptz := clock_timestamp();
  v_limit integer := LEAST(20, GREATEST(1, COALESCE(p_limit, 5)));
  v_jobs jsonb := '[]'::jsonb;
  v_paused jsonb := '[]'::jsonb;
  v_acc bigint;
  v_org bigint;
  s public.auto_tiktok_event_bot_settings%ROWTYPE;
  j public.auto_tiktok_event_bot_jobs%ROWTYPE;
  r public.auto_tiktok_event_bot_rules%ROWTYPE;
  v_conf jsonb;
  v_status text;
  v_reason text;
  v_tries integer;
  v_token uuid;
BEGIN
  SELECT st.organization_id INTO v_org FROM public.org_staff st WHERE st.id = v_staff;
  IF NOT private.aka_agent_tiktok_event_bot_access(v_org, v_staff) THEN
    RETURN jsonb_build_object('ok', true, 'enabled', false, 'pollSeconds', (v_cfg->>'pollSeconds')::int, 'jobs', '[]'::jsonb, 'paused', '[]'::jsonb);
  END IF;
  IF p_account_ids IS NOT NULL AND cardinality(p_account_ids) > 500 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'too_many_accounts', 'message', 'Tối đa 500 tài khoản mỗi lần hỏi việc.');
  END IF;

  FOR v_acc IN SELECT DISTINCT x FROM unnest(COALESCE(p_account_ids, '{}'::bigint[])) x WHERE x IS NOT NULL ORDER BY 1 LOOP
    EXIT WHEN jsonb_array_length(v_jobs) >= v_limit;
    s := NULL;
    SELECT * INTO s FROM private.aka_agent_tiktok_event_bot_runner_account(v_staff, v_acc);
    IF s.account_id IS NULL THEN CONTINUE; END IF;
    PERFORM 1 FROM public.auto_tiktok_event_bot_settings st WHERE st.account_id = v_acc AND st.enabled FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN CONTINUE; END IF;
    UPDATE public.auto_tiktok_event_bot_settings SET last_claim_at = v_now WHERE account_id = v_acc;
    IF s.paused_until IS NOT NULL AND s.paused_until > v_now THEN
      v_paused := v_paused || jsonb_build_object('accountId', v_acc, 'until', s.paused_until, 'code', s.pause_code);
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.auto_tiktok_event_bot_jobs x WHERE x.account_id = v_acc AND x.status = 'sending') THEN
      CONTINUE;
    END IF;
    v_conf := private.aka_agent_tiktok_event_bot_config_norm(s.config);
    v_tries := 0;
    LOOP
      v_tries := v_tries + 1;
      EXIT WHEN v_tries > 50;
      j := NULL;
      SELECT * INTO j FROM public.auto_tiktok_event_bot_jobs x
      WHERE x.account_id = v_acc AND x.status = 'pending' AND x.send_after <= v_now
      ORDER BY x.send_after, x.id LIMIT 1 FOR UPDATE SKIP LOCKED;
      EXIT WHEN j.id IS NULL;
      v_status := NULL; v_reason := NULL; r := NULL;
      IF j.expires_at IS NOT NULL AND j.expires_at <= v_now THEN
        v_status := 'expired'; v_reason := 'expired';
      ELSIF j.rule_id IS NOT NULL THEN
        SELECT * INTO r FROM public.auto_tiktok_event_bot_rules rr WHERE rr.id = j.rule_id;
        IF r.id IS NULL OR r.is_delete OR NOT r.enabled OR r.account_id <> v_acc THEN
          v_status := 'skipped'; v_reason := 'rule_off';
        ELSIF r.revision IS DISTINCT FROM j.rule_revision THEN
          v_status := 'skipped'; v_reason := 'rule_changed';
        END IF;
      ELSIF NOT (v_conf->'defaultReply'->'enabled' = 'true'::jsonb) THEN
        v_status := 'skipped'; v_reason := 'rule_off';
      ELSIF s.default_revision IS DISTINCT FROM j.rule_revision THEN
        v_status := 'skipped'; v_reason := 'rule_changed';
      END IF;
      IF v_status IS NULL THEN
        IF private.aka_agent_tiktok_event_bot_excluded(v_acc, j.recipient_uid, j.recipient_username) THEN
          v_status := 'skipped'; v_reason := 'excluded';
        ELSIF private.aka_agent_tiktok_event_bot_gap_hit(v_acc, j.recipient_uid, (v_conf->>'minGapMinutes')::int) THEN
          v_status := 'skipped'; v_reason := 'min_gap';
        ELSIF private.aka_agent_event_bot_blank(j.message_template) THEN
          v_status := 'skipped'; v_reason := 'rule_changed';
        END IF;
      END IF;
      IF v_status IS NOT NULL THEN
        UPDATE public.auto_tiktok_event_bot_jobs SET status = v_status, reason_code = v_reason, updated_at = v_now WHERE id = j.id;
        CONTINUE;
      END IF;
      v_token := gen_random_uuid();
      UPDATE public.auto_tiktok_event_bot_jobs
      SET status = 'sending', claim_token = v_token, claimed_at = v_now, claimed_by = 'desktop:' || v_staff::text,
          runner_id = left(NULLIF(btrim(COALESCE(p_runner_id, '')), ''), 100), updated_at = v_now
      WHERE id = j.id;
      v_jobs := v_jobs || jsonb_build_object('jobId', j.id, 'claimToken', v_token, 'accountId', v_acc, 'videoId', j.video_id,
        'commentId', j.comment_id, 'commentText', j.comment_text, 'recipientUid', j.recipient_uid,
        'recipientUsername', j.recipient_username, 'recipientName', j.recipient_name, 'selfUsername', s.self_username,
        'message', j.message_template);
      EXIT;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'enabled', true, 'pollSeconds', (v_cfg->>'pollSeconds')::int, 'jobs', v_jobs, 'paused', v_paused);
END;
$function$;

-- p_result: {status:'sent'|'failed'|'unknown'|'skipped', replyId?, commentStatus?, code?, errorMessage?}. Bảng ở mục 3 của hợp đồng.
CREATE FUNCTION public.aka_agent_desktop_tiktok_event_bot_report_v1(p_job_id bigint, p_claim_token uuid, p_result jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '2s'
SET statement_timeout TO '5s'
AS $function$
DECLARE
  v_staff bigint := private.aka_agent_event_bot_desktop_staff();
  v_now timestamptz := clock_timestamp();
  j public.auto_tiktok_event_bot_jobs%ROWTYPE;
  v_in text := p_result->>'status';
  v_reply text := left(NULLIF(btrim(COALESCE(p_result->>'replyId', '')), ''), 60);
  v_cstatus integer := private.aka_agent_event_bot_int(p_result->'commentStatus');
  v_code text := left(NULLIF(btrim(COALESCE(p_result->>'code', '')), ''), 40);
  v_err text := left(NULLIF(btrim(COALESCE(p_result->>'errorMessage', '')), ''), 300);
  v_status text;
  v_reason text;
  v_pause_min integer;
  v_pause_code text;
  v_until timestamptz;
  v_streak integer;
BEGIN
  IF p_job_id IS NULL OR p_claim_token IS NULL OR p_result IS NULL OR jsonb_typeof(p_result) <> 'object'
     OR v_in IS NULL OR v_in NOT IN ('sent', 'failed', 'unknown', 'skipped') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_result', 'message', 'Kết quả trả lời không hợp lệ.');
  END IF;
  SELECT * INTO j FROM public.auto_tiktok_event_bot_jobs x WHERE x.id = p_job_id FOR UPDATE;
  IF j.id IS NULL OR j.staff_id <> v_staff THEN
    RETURN jsonb_build_object('ok', false, 'code', 'job_not_found', 'message', 'Không tìm thấy việc của bot.');
  END IF;
  IF j.claim_token IS DISTINCT FROM p_claim_token OR j.claimed_by IS DISTINCT FROM 'desktop:' || v_staff::text THEN
    RETURN jsonb_build_object('ok', false, 'code', 'claim_lost', 'message', 'Việc này không còn do máy này giữ.');
  END IF;
  IF NOT (j.status = 'sending' OR (j.status = 'unknown' AND COALESCE(j.reason_code, '') = 'runner_lost')) THEN
    SELECT CASE WHEN st.paused_until > v_now THEN st.paused_until END INTO v_until
    FROM public.auto_tiktok_event_bot_settings st WHERE st.account_id = j.account_id;
    RETURN jsonb_build_object('ok', true, 'status', j.status, 'pausedUntil', v_until, 'replay', true);
  END IF;

  IF v_in = 'sent' AND v_reply IS NOT NULL THEN
    v_status := 'sent';
    IF v_cstatus = 2 THEN v_reason := 'hidden'; END IF;
  ELSIF v_in = 'sent' THEN
    v_status := 'unknown'; v_reason := 'no_reply_id';
  ELSIF v_in = 'skipped' THEN
    v_status := 'skipped'; v_reason := CASE WHEN v_code IN ('comment_gone', 'already_replied') THEN v_code ELSE 'comment_gone' END;
  ELSIF v_in = 'failed' THEN
    v_status := 'failed';
    v_reason := COALESCE(v_code, 'send_error');
    IF v_code = 'challenge' THEN v_pause_min := 60; v_pause_code := 'challenge';
    ELSIF v_code = 'login_required' THEN v_pause_min := 30; v_pause_code := 'login_required';
    ELSIF v_code = 'restricted' THEN v_pause_min := 24 * 60; v_pause_code := 'restricted';
    END IF;
  ELSE
    v_status := 'unknown'; v_reason := v_code;
  END IF;

  UPDATE public.auto_tiktok_event_bot_jobs
  SET status = v_status, reason_code = v_reason, error_code = CASE WHEN v_status IN ('failed', 'unknown') THEN v_code END,
      error_message = v_err, sent_at = CASE WHEN v_status = 'sent' THEN v_now END,
      reply_id = CASE WHEN v_status = 'sent' THEN v_reply END, reply_status = CASE WHEN v_status = 'sent' THEN v_cstatus END,
      updated_at = v_now
  WHERE id = j.id;

  IF v_status = 'sent' THEN
    UPDATE public.auto_tiktok_event_bot_settings
    SET hidden_streak = CASE WHEN v_cstatus = 2 THEN hidden_streak + 1 ELSE 0 END
    WHERE account_id = j.account_id
    RETURNING hidden_streak INTO v_streak;
    IF v_streak >= 3 THEN
      v_pause_min := 24 * 60; v_pause_code := 'hidden';
    END IF;
  END IF;

  IF v_pause_min IS NOT NULL THEN
    UPDATE public.auto_tiktok_event_bot_settings
    SET paused_until = GREATEST(COALESCE(paused_until, v_now), v_now + make_interval(mins => v_pause_min)),
        pause_code = v_pause_code,
        pause_reason = CASE v_pause_code
          WHEN 'challenge' THEN 'TikTok yêu cầu xác minh tài khoản'
          WHEN 'login_required' THEN 'Tài khoản TikTok chưa đăng nhập trong app'
          WHEN 'restricted' THEN 'TikTok đang hạn chế bình luận của tài khoản'
          ELSE 'TikTok ẩn 3 câu trả lời liền của bot' END,
        hidden_streak = CASE WHEN v_pause_code = 'hidden' THEN 0 ELSE hidden_streak END
    WHERE account_id = j.account_id
    RETURNING paused_until INTO v_until;
  ELSE
    SELECT CASE WHEN st.paused_until > v_now THEN st.paused_until END INTO v_until
    FROM public.auto_tiktok_event_bot_settings st WHERE st.account_id = j.account_id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', v_status, 'pausedUntil', v_until);
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Job dọn
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_tiktok_event_bot_maintenance()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '5s'
SET statement_timeout TO '90s'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_expired integer := 0;
  v_lost integer := 0;
  v_deleted integer := 0;
  v_n integer;
  v_batches integer := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('aka-agent-tiktok-event-bot-maintenance', 0)) THEN
    RETURN jsonb_build_object('busy', true);
  END IF;
  UPDATE public.auto_tiktok_event_bot_jobs SET status = 'expired', reason_code = 'expired', updated_at = v_now
  WHERE id IN (SELECT x.id FROM public.auto_tiktok_event_bot_jobs x WHERE x.status = 'pending' AND x.expires_at < v_now
               ORDER BY x.expires_at LIMIT 20000 FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_expired = ROW_COUNT;
  UPDATE public.auto_tiktok_event_bot_jobs SET status = 'unknown', reason_code = 'runner_lost', updated_at = v_now
  WHERE id IN (SELECT x.id FROM public.auto_tiktok_event_bot_jobs x WHERE x.status = 'sending' AND x.claimed_at < v_now - interval '5 minutes'
               FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_lost = ROW_COUNT;
  LOOP
    DELETE FROM public.auto_tiktok_event_bot_jobs
    WHERE id IN (SELECT x.id FROM public.auto_tiktok_event_bot_jobs x WHERE x.created_at < v_now - interval '90 days'
                 AND x.status NOT IN ('pending', 'sending') ORDER BY x.created_at LIMIT 5000);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_deleted := v_deleted + v_n;
    v_batches := v_batches + 1;
    EXIT WHEN v_n < 5000 OR v_batches >= 20 OR clock_timestamp() > v_now + interval '60 seconds';
  END LOOP;
  RETURN jsonb_build_object('expired', v_expired, 'runnerLost', v_lost, 'deleted', v_deleted);
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- RPC cho trang (API Web, service_role)
-- ---------------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_tiktok_event_bot_fail(p_code text, p_detail jsonb DEFAULT '{}'::jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'tiktok_event_bot:' || p_code, DETAIL = COALESCE(p_detail, '{}'::jsonb)::text;
END;
$function$;

-- Câu cho khách (src/shared/tiktokEventBot.ts TIKTOK_EVENT_BOT_ERROR_MESSAGES).
CREATE FUNCTION private.aka_agent_tiktok_event_bot_error_message(p_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE p_code
    WHEN 'not_enabled' THEN 'Bot sự kiện chưa mở cho tài khoản của bạn.'
    WHEN 'tiktok_off' THEN 'Tổ chức của bạn chưa bật TikTok.'
    WHEN 'invalid_request' THEN 'Yêu cầu không hợp lệ. Vui lòng tải lại trang rồi thử lại.'
    WHEN 'unknown_action' THEN 'Yêu cầu không hợp lệ. Vui lòng tải lại trang rồi thử lại.'
    WHEN 'account_not_found' THEN 'Không tìm thấy tài khoản TikTok này hoặc tài khoản không thuộc bạn.'
    WHEN 'revision_conflict' THEN 'Cài đặt bot đã được sửa ở nơi khác. Tải lại để xem bản mới nhất rồi sửa tiếp.'
    WHEN 'rule_invalid' THEN 'Có quy tắc chưa hợp lệ. Vui lòng kiểm tra lại.'
    WHEN 'rule_not_found' THEN 'Quy tắc đã bị xoá ở nơi khác. Tải lại để xem bản mới nhất.'
    WHEN 'config_invalid' THEN 'Cài đặt chung chưa hợp lệ. Vui lòng kiểm tra lại.'
    WHEN 'exclusion_invalid' THEN 'UID hoặc tên người dùng TikTok không hợp lệ.'
    WHEN 'exclusion_limit' THEN 'Mỗi tài khoản tối đa 5000 người trong danh sách loại trừ.'
    WHEN 'job_not_found' THEN 'Không tìm thấy dòng nhật ký này.'
    ELSE 'Không xử lý được yêu cầu Bot sự kiện TikTok. Vui lòng thử lại sau.'
  END;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_account_json(p_account_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'accountId', a.id,
    'name', COALESCE(NULLIF(btrim(a.name), ''), NULLIF(btrim(a.username), ''), ''),
    'avatarUrl', NULL,
    'username', COALESCE(s.self_username, NULLIF(lower(btrim(a.username)), '')),
    'loginStatus', a.login_status,
    'botEnabled', COALESCE(s.enabled, false),
    'ruleCount', (SELECT count(*) FROM public.auto_tiktok_event_bot_rules r WHERE r.account_id = a.id AND r.enabled AND NOT r.is_delete),
    'defaultEnabled', COALESCE(s.config->'defaultReply'->'enabled' = 'true'::jsonb, false),
    'pausedUntil', CASE WHEN s.paused_until > clock_timestamp() THEN s.paused_until END,
    'pauseCode', CASE WHEN s.paused_until > clock_timestamp() THEN s.pause_code END,
    'lastScanAt', s.last_scan_at,
    'lastClaimAt', s.last_claim_at)
  FROM public.auto_accounts a
  LEFT JOIN public.auto_tiktok_event_bot_settings s ON s.account_id = a.id
  WHERE a.id = p_account_id;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_exclusions_json(p_account_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'value', x.value, 'name', x.name, 'source', x.source,
    'createdAt', x.created_at) ORDER BY x.id DESC), '[]'::jsonb)
  FROM public.auto_tiktok_event_bot_exclusions x WHERE x.account_id = p_account_id;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_owned_account(p_staff_id bigint, p_organization_id bigint, p_payload jsonb)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_acc bigint := private.aka_agent_event_bot_int(p_payload->'accountId');
BEGIN
  IF v_acc IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.auto_accounts a
    WHERE a.id = v_acc AND a.staff_id = p_staff_id AND a.organization_id = p_organization_id
      AND lower(btrim(COALESCE(a.flatform_type, ''))) = 'tiktok' AND NOT COALESCE(a.is_delete, false)) THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('account_not_found');
  END IF;
  RETURN v_acc;
END;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_get(p_staff_id bigint, p_organization_id bigint, p_account_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  s public.auto_tiktok_event_bot_settings%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO s FROM public.auto_tiktok_event_bot_settings st WHERE st.account_id = p_account_id;
  RETURN jsonb_build_object(
    'account', private.aka_agent_tiktok_event_bot_account_json(p_account_id),
    'settings', jsonb_build_object(
      'enabled', COALESCE(s.enabled, false), 'config', private.aka_agent_tiktok_event_bot_config_norm(s.config),
      'revision', COALESCE(s.revision, 0), 'defaultRevision', COALESCE(s.default_revision, 1), 'enabledAt', s.enabled_at,
      'pausedUntil', CASE WHEN s.paused_until > v_now THEN s.paused_until END,
      'pauseCode', CASE WHEN s.paused_until > v_now THEN s.pause_code END,
      'pauseReason', CASE WHEN s.paused_until > v_now THEN s.pause_reason END,
      'lastScanAt', s.last_scan_at, 'lastClaimAt', s.last_claim_at, 'updatedAt', s.updated_at),
    'rules', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'enabled', r.enabled, 'position', r.position,
        'conditions', r.conditions, 'matchWholeWord', r.match_whole_word, 'matchIgnoreAccents', r.match_ignore_accents,
        'message', r.message, 'revision', r.revision) ORDER BY r.position, r.id)
      FROM public.auto_tiktok_event_bot_rules r WHERE r.account_id = p_account_id AND NOT r.is_delete), '[]'::jsonb),
    'exclusions', private.aka_agent_tiktok_event_bot_exclusions_json(p_account_id),
    'desktop', (SELECT jsonb_build_object(
        'online', pr.ended_at IS NULL AND pr.last_seen_at > v_now - interval '2 minutes',
        'lastSeenAt', pr.last_seen_at, 'appVersion', pr.app_version,
        'supportsTiktokEventBot', CASE WHEN pr.runtime_state IS NULL THEN NULL ELSE pr.runtime_state ? 'tiktokEventBot' END)
      FROM public.auto_staff_device_presence pr
      WHERE pr.staff_id = p_staff_id AND pr.organization_id = p_organization_id
      ORDER BY pr.last_seen_at DESC NULLS LAST LIMIT 1));
END;
$function$;

-- Kiểm + chuẩn hoá một quy tắc từ khoá (luật như validateTiktokEventBotRule của src/shared/tiktokEventBot.ts).
CREATE FUNCTION private.aka_agent_tiktok_event_bot_rule_normalize(p_rule jsonb, p_index integer)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_conds jsonb := '[]'::jsonb;
  c jsonb;
  k jsonb;
  v_keys jsonb;
  v_i integer := 0;
  v_total integer := 0;
  v_contains boolean := false;
  v_name text;
  v_msg text;
  v_id bigint;
  v_pos bigint;
BEGIN
  IF jsonb_typeof(p_rule) IS DISTINCT FROM 'object' THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'rule', 'message', 'Quy tắc không hợp lệ'));
  END IF;
  v_name := COALESCE(p_rule->>'name', '');
  IF char_length(v_name) > 80 THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'name', 'message', 'Tên tối đa 80 ký tự'));
  END IF;
  IF jsonb_typeof(p_rule->'conditions') IS DISTINCT FROM 'array' OR jsonb_array_length(p_rule->'conditions') NOT BETWEEN 1 AND 10 THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'conditions', 'message', 'Mỗi quy tắc có từ 1 đến 10 điều kiện'));
  END IF;
  FOR c IN SELECT e FROM jsonb_array_elements(p_rule->'conditions') e LOOP
    IF jsonb_typeof(c) IS DISTINCT FROM 'object' OR COALESCE(c->>'field', 'message') <> 'message'
       OR COALESCE(c->>'operator', '') NOT IN ('contains', 'not_contains') OR COALESCE(c->>'quantifier', '') NOT IN ('any', 'all')
       OR (v_i > 0 AND COALESCE(c->>'join', '') NOT IN ('and', 'or'))
       OR jsonb_typeof(c->'keywords') IS DISTINCT FROM 'array' OR jsonb_array_length(c->'keywords') > 50 THEN
      PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'conditions',
        'message', 'Điều kiện ' || (v_i + 1) || ' chưa hợp lệ'));
    END IF;
    v_keys := '[]'::jsonb;
    FOR k IN SELECT e FROM jsonb_array_elements(c->'keywords') e LOOP
      IF jsonb_typeof(k) IS DISTINCT FROM 'string' OR private.aka_agent_event_bot_blank(k #>> '{}') OR char_length(k #>> '{}') > 100 THEN
        PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'conditions',
          'message', 'Điều kiện ' || (v_i + 1) || ' chưa hợp lệ'));
      END IF;
      v_keys := v_keys || k;
    END LOOP;
    v_total := v_total + jsonb_array_length(v_keys);
    IF c->>'operator' = 'contains' AND jsonb_array_length(v_keys) > 0 THEN v_contains := true; END IF;
    v_conds := v_conds || jsonb_build_object('join', CASE WHEN v_i = 0 THEN 'and' ELSE c->>'join' END, 'field', 'message',
      'operator', c->>'operator', 'quantifier', c->>'quantifier', 'keywords', v_keys);
    v_i := v_i + 1;
  END LOOP;
  IF v_total = 0 THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'conditions', 'message', 'Nhập ít nhất một từ khoá'));
  END IF;
  IF NOT v_contains THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'conditions', 'message', 'Cần ít nhất một điều kiện "Chứa"'));
  END IF;
  IF jsonb_typeof(p_rule->'matchWholeWord') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_rule->'matchIgnoreAccents') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_rule->'enabled') IS DISTINCT FROM 'boolean' THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'match', 'message', 'Cách so từ khoá không hợp lệ'));
  END IF;
  v_msg := COALESCE(p_rule->>'message', '');
  IF private.aka_agent_event_bot_blank(v_msg) THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'message', 'Nhập nội dung trả lời'));
  END IF;
  IF char_length(v_msg) > 2000 THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'message', 'Nội dung tối đa 2000 ký tự'));
  END IF;
  IF v_msg ~* '#\{\s*INPUT_' THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', p_index, 'field', 'message', 'Bot không điền được biến cột file (#{INPUT_…})'));
  END IF;
  v_id := private.aka_agent_event_bot_int(p_rule->'id');
  v_pos := private.aka_agent_event_bot_int(p_rule->'position');
  RETURN jsonb_build_object('id', v_id, 'name', v_name, 'enabled', (p_rule->>'enabled')::boolean,
    'position', CASE WHEN v_pos BETWEEN -1000000 AND 1000000 THEN v_pos ELSE p_index END,
    'conditions', v_conds, 'matchWholeWord', (p_rule->>'matchWholeWord')::boolean,
    'matchIgnoreAccents', (p_rule->>'matchIgnoreAccents')::boolean, 'message', v_msg);
END;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_close_pending(p_account_id bigint, p_reason text, p_rule_ids bigint[] DEFAULT NULL, p_default boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_n integer;
BEGIN
  UPDATE public.auto_tiktok_event_bot_jobs SET status = 'skipped', reason_code = p_reason, updated_at = clock_timestamp()
  WHERE account_id = p_account_id AND status = 'pending'
    AND ((p_rule_ids IS NULL AND NOT p_default) OR rule_id = ANY (COALESCE(p_rule_ids, '{}'::bigint[])) OR (p_default AND rule_id IS NULL));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

CREATE FUNCTION private.aka_agent_tiktok_event_bot_save(p_staff_id bigint, p_organization_id bigint, p_account_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  s public.auto_tiktok_event_bot_settings%ROWTYPE;
  v_rev bigint := private.aka_agent_event_bot_int(p_payload->'revision');
  v_enabled boolean := p_payload->'enabled' = 'true'::jsonb;
  v_cfg jsonb;
  v_old_cfg jsonb;
  v_rules jsonb := '[]'::jsonb;
  v_rule jsonb;
  v_norm jsonb;
  v_i integer := 0;
  v_keep bigint[] := '{}';
  v_changed bigint[] := '{}';
  v_off bigint[] := '{}';
  v_old public.auto_tiktok_event_bot_rules%ROWTYPE;
  v_id bigint;
  v_default_changed boolean;
  v_closed integer := 0;
BEGIN
  IF jsonb_typeof(p_payload->'rules') IS DISTINCT FROM 'array' OR v_rev IS NULL
     OR jsonb_typeof(p_payload->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_payload->'config') IS DISTINCT FROM 'object' THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('invalid_request');
  END IF;
  IF jsonb_array_length(p_payload->'rules') > 50 THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('rule_invalid', jsonb_build_object('index', -1, 'field', 'rules', 'message', 'Tối đa 50 quy tắc từ khoá'));
  END IF;
  -- Cài đặt chung: kiểm như validateTiktokEventBotConfig rồi chuẩn hoá.
  IF jsonb_typeof(p_payload->'config'->'defaultReply'->'enabled') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_payload->'config'->'delay'->'minSeconds') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_payload->'config'->'delay'->'maxSeconds') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_payload->'config'->'minGapMinutes') IS DISTINCT FROM 'number'
     OR (p_payload->'config'->'delay'->>'minSeconds') !~ '^[0-9]{1,3}$' OR (p_payload->'config'->'delay'->>'maxSeconds') !~ '^[0-9]{1,3}$'
     OR (p_payload->'config'->'delay'->>'minSeconds')::int > (p_payload->'config'->'delay'->>'maxSeconds')::int
     OR (p_payload->'config'->'delay'->>'maxSeconds')::int > 600
     OR (p_payload->'config'->>'minGapMinutes') !~ '^[0-9]{1,5}$' OR (p_payload->'config'->>'minGapMinutes')::int > 43200
     OR char_length(COALESCE(p_payload->'config'->'defaultReply'->>'message', '')) > 2000 THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('config_invalid');
  END IF;
  IF p_payload->'config'->'defaultReply'->'enabled' = 'true'::jsonb
     AND (private.aka_agent_event_bot_blank(p_payload->'config'->'defaultReply'->>'message')
          OR (p_payload->'config'->'defaultReply'->>'message') ~* '#\{\s*INPUT_') THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('config_invalid', jsonb_build_object('field', 'defaultReply',
      'message', 'Nhập nội dung câu trả lời chung'));
  END IF;
  v_cfg := private.aka_agent_tiktok_event_bot_config_norm(p_payload->'config');

  INSERT INTO public.auto_tiktok_event_bot_settings (account_id, organization_id, staff_id, enabled, revision, updated_by)
  VALUES (p_account_id, p_organization_id, p_staff_id, false, 0, p_staff_id)
  ON CONFLICT (account_id) DO NOTHING;
  SELECT * INTO s FROM public.auto_tiktok_event_bot_settings st WHERE st.account_id = p_account_id FOR UPDATE;
  IF s.revision <> v_rev THEN
    RETURN jsonb_build_object('ok', false, 'code', 'revision_conflict',
      'message', private.aka_agent_tiktok_event_bot_error_message('revision_conflict'), 'revision', s.revision);
  END IF;
  v_old_cfg := private.aka_agent_tiktok_event_bot_config_norm(s.config);
  v_default_changed := v_old_cfg->'defaultReply' IS DISTINCT FROM v_cfg->'defaultReply';

  FOR v_rule IN SELECT e FROM jsonb_array_elements(p_payload->'rules') e LOOP
    v_rules := v_rules || jsonb_build_array(private.aka_agent_tiktok_event_bot_rule_normalize(v_rule, v_i));
    v_i := v_i + 1;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_rules) e WHERE e->>'id' IS NOT NULL GROUP BY e->>'id' HAVING count(*) > 1) THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('invalid_request');
  END IF;

  FOR v_norm IN SELECT e FROM jsonb_array_elements(v_rules) e LOOP
    v_id := (v_norm->>'id')::bigint;
    IF v_id IS NOT NULL THEN
      SELECT * INTO v_old FROM public.auto_tiktok_event_bot_rules r WHERE r.id = v_id AND r.account_id = p_account_id AND NOT r.is_delete FOR UPDATE;
      IF v_old.id IS NULL THEN
        PERFORM private.aka_agent_tiktok_event_bot_fail('rule_not_found', jsonb_build_object('ruleId', v_id));
      END IF;
      IF v_old.conditions IS DISTINCT FROM v_norm->'conditions' OR v_old.message IS DISTINCT FROM v_norm->>'message'
         OR v_old.match_whole_word IS DISTINCT FROM (v_norm->>'matchWholeWord')::boolean
         OR v_old.match_ignore_accents IS DISTINCT FROM (v_norm->>'matchIgnoreAccents')::boolean THEN
        v_changed := v_changed || v_id;
      END IF;
      IF NOT (v_norm->>'enabled')::boolean AND v_old.enabled THEN
        v_off := v_off || v_id;
      END IF;
      UPDATE public.auto_tiktok_event_bot_rules SET
        name = v_norm->>'name', enabled = (v_norm->>'enabled')::boolean, position = (v_norm->>'position')::int,
        conditions = v_norm->'conditions', match_whole_word = (v_norm->>'matchWholeWord')::boolean,
        match_ignore_accents = (v_norm->>'matchIgnoreAccents')::boolean, message = v_norm->>'message',
        revision = revision + CASE WHEN v_id = ANY (v_changed) THEN 1 ELSE 0 END, updated_at = v_now
      WHERE id = v_id;
    ELSE
      INSERT INTO public.auto_tiktok_event_bot_rules (account_id, organization_id, staff_id, name, enabled, position, conditions,
        match_whole_word, match_ignore_accents, message, created_at, updated_at)
      VALUES (p_account_id, p_organization_id, p_staff_id, v_norm->>'name', (v_norm->>'enabled')::boolean, (v_norm->>'position')::int,
        v_norm->'conditions', (v_norm->>'matchWholeWord')::boolean, (v_norm->>'matchIgnoreAccents')::boolean, v_norm->>'message', v_now, v_now)
      RETURNING id INTO v_id;
    END IF;
    v_keep := v_keep || v_id;
  END LOOP;

  WITH gone AS (
    UPDATE public.auto_tiktok_event_bot_rules SET is_delete = true, enabled = false, updated_at = v_now
    WHERE account_id = p_account_id AND NOT is_delete AND NOT (id = ANY (v_keep))
    RETURNING id
  )
  SELECT v_off || COALESCE(array_agg(id), '{}') INTO v_off FROM gone;

  UPDATE public.auto_tiktok_event_bot_settings SET
    organization_id = p_organization_id, staff_id = p_staff_id, enabled = v_enabled, config = v_cfg,
    default_revision = default_revision + CASE WHEN v_default_changed THEN 1 ELSE 0 END,
    -- Bật từ tắt sang bật: comment trước lúc này không trả lời (không trả lời bù comment lúc bot tắt).
    enabled_at = CASE WHEN v_enabled AND NOT s.enabled THEN v_now ELSE enabled_at END,
    hidden_streak = CASE WHEN v_enabled AND NOT s.enabled THEN 0 ELSE hidden_streak END,
    revision = s.revision + 1, updated_by = p_staff_id, updated_at = v_now
  WHERE account_id = p_account_id;

  IF NOT v_enabled THEN
    v_closed := private.aka_agent_tiktok_event_bot_close_pending(p_account_id, 'bot_off');
  ELSE
    IF cardinality(v_off) > 0 THEN v_closed := v_closed + private.aka_agent_tiktok_event_bot_close_pending(p_account_id, 'rule_off', v_off); END IF;
    IF cardinality(v_changed) > 0 THEN v_closed := v_closed + private.aka_agent_tiktok_event_bot_close_pending(p_account_id, 'rule_changed', v_changed); END IF;
    IF v_default_changed THEN
      v_closed := v_closed + private.aka_agent_tiktok_event_bot_close_pending(p_account_id,
        CASE WHEN v_cfg->'defaultReply'->'enabled' = 'true'::jsonb THEN 'rule_changed' ELSE 'rule_off' END, NULL, true);
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'data', private.aka_agent_tiktok_event_bot_get(p_staff_id, p_organization_id, p_account_id)
    || jsonb_build_object('closedJobs', v_closed));
END;
$function$;

CREATE FUNCTION public.aka_agent_control_tiktok_event_bot(p_staff_id bigint, p_organization_id bigint, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '5s'
SET statement_timeout TO '15s'
AS $function$
DECLARE
  v_payload jsonb := CASE WHEN jsonb_typeof(p_payload) = 'object' THEN p_payload ELSE '{}'::jsonb END;
  v_acc bigint;
  v_n integer;
  v_days integer;
  v_limit integer;
  v_before bigint;
  v_items jsonb;
  v_res jsonb;
  v_msg text;
  v_detail text;
  v_d jsonb;
  v_code text;
BEGIN
  IF p_staff_id IS NULL OR p_staff_id <= 0 OR p_organization_id IS NULL OR p_organization_id <= 0 THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('invalid_request');
  END IF;
  IF p_action = 'access' THEN
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
      'enabled', private.aka_agent_tiktok_event_bot_access(p_organization_id, p_staff_id)));
  END IF;
  IF NOT private.aka_agent_event_bot_access(p_organization_id, p_staff_id)
     OR NOT private.aka_agent_event_bot_runtime_on(private.aka_agent_event_bot_config(), 'desktop') THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('not_enabled');
  END IF;
  IF NOT public.aka_agent_tiktok_org_enabled(p_organization_id) THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('tiktok_off');
  END IF;

  IF p_action = 'accounts' THEN
    RETURN jsonb_build_object('ok', true, 'data', COALESCE((
      SELECT jsonb_agg(private.aka_agent_tiktok_event_bot_account_json(a.id) ORDER BY a.name, a.id)
      FROM public.auto_accounts a
      WHERE a.staff_id = p_staff_id AND a.organization_id = p_organization_id
        AND lower(btrim(COALESCE(a.flatform_type, ''))) = 'tiktok' AND NOT COALESCE(a.is_delete, false)), '[]'::jsonb));
  END IF;

  IF p_action NOT IN ('get', 'save', 'stop', 'exclusion_add', 'exclusion_remove', 'log', 'log_detail', 'report') THEN
    PERFORM private.aka_agent_tiktok_event_bot_fail('unknown_action');
  END IF;
  v_acc := private.aka_agent_tiktok_event_bot_owned_account(p_staff_id, p_organization_id, v_payload);

  IF p_action = 'get' THEN
    RETURN jsonb_build_object('ok', true, 'data', private.aka_agent_tiktok_event_bot_get(p_staff_id, p_organization_id, v_acc));

  ELSIF p_action = 'save' THEN
    RETURN private.aka_agent_tiktok_event_bot_save(p_staff_id, p_organization_id, v_acc, v_payload);

  ELSIF p_action = 'stop' THEN
    PERFORM 1 FROM public.auto_tiktok_event_bot_settings s WHERE s.account_id = v_acc FOR UPDATE;
    UPDATE public.auto_tiktok_event_bot_settings SET enabled = false, revision = revision + 1, updated_by = p_staff_id, updated_at = clock_timestamp()
    WHERE account_id = v_acc AND enabled;
    v_n := private.aka_agent_tiktok_event_bot_close_pending(v_acc, 'bot_off');
    RETURN jsonb_build_object('ok', true, 'data', private.aka_agent_tiktok_event_bot_get(p_staff_id, p_organization_id, v_acc)
      || jsonb_build_object('closedJobs', v_n));

  ELSIF p_action = 'exclusion_add' THEN
    IF jsonb_typeof(v_payload->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'items') > 5000 THEN
      PERFORM private.aka_agent_tiktok_event_bot_fail('invalid_request');
    END IF;
    WITH raw AS (
      SELECT e->>'kind' AS kind, btrim(COALESCE(e->>'value', '')) AS value, left(NULLIF(btrim(COALESCE(e->>'name', '')), ''), 80) AS name,
        CASE WHEN e->>'source' = 'log' THEN 'log' ELSE 'manual' END AS source
      FROM jsonb_array_elements(v_payload->'items') e WHERE jsonb_typeof(e) = 'object'
    )
    SELECT jsonb_agg(jsonb_build_object('kind', kind,
      'value', CASE WHEN kind = 'username' THEN lower(regexp_replace(value, '^@', '')) ELSE value END,
      'name', name, 'source', source)) INTO v_items FROM raw;
    IF v_items IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_items) i
       WHERE NOT ((i->>'kind' = 'uid' AND COALESCE(i->>'value', '') ~ '^[0-9]{5,25}$')
               OR (i->>'kind' = 'username' AND COALESCE(i->>'value', '') ~ '^[a-z0-9._]{2,24}$'))) THEN
      PERFORM private.aka_agent_tiktok_event_bot_fail('exclusion_invalid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('aka-agent-tiktok-event-bot-exclusions:' || v_acc::text, 0));
    IF (SELECT count(*) FROM public.auto_tiktok_event_bot_exclusions x WHERE x.account_id = v_acc)
       + (SELECT count(DISTINCT (i->>'kind', i->>'value')) FROM jsonb_array_elements(v_items) i
          WHERE NOT EXISTS (SELECT 1 FROM public.auto_tiktok_event_bot_exclusions x WHERE x.account_id = v_acc
                            AND x.kind = i->>'kind' AND x.value = i->>'value')) > 5000 THEN
      PERFORM private.aka_agent_tiktok_event_bot_fail('exclusion_limit');
    END IF;
    INSERT INTO public.auto_tiktok_event_bot_exclusions (account_id, kind, value, name, source, created_by)
    SELECT DISTINCT ON (i->>'kind', i->>'value') v_acc, i->>'kind', i->>'value', i->>'name', i->>'source', p_staff_id
    FROM jsonb_array_elements(v_items) i
    ON CONFLICT (account_id, kind, value) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('added', v_n, 'exclusions', private.aka_agent_tiktok_event_bot_exclusions_json(v_acc)));

  ELSIF p_action = 'exclusion_remove' THEN
    IF jsonb_typeof(v_payload->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'ids') > 5000 THEN
      PERFORM private.aka_agent_tiktok_event_bot_fail('invalid_request');
    END IF;
    DELETE FROM public.auto_tiktok_event_bot_exclusions x
    WHERE x.account_id = v_acc AND x.id IN (SELECT private.aka_agent_event_bot_int(e) FROM jsonb_array_elements(v_payload->'ids') e);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('removed', v_n, 'exclusions', private.aka_agent_tiktok_event_bot_exclusions_json(v_acc)));

  ELSIF p_action = 'log' THEN
    v_days := LEAST(90, GREATEST(1, COALESCE(private.aka_agent_event_bot_int(v_payload->'days'), 7)));
    v_limit := LEAST(100, GREATEST(1, COALESCE(private.aka_agent_event_bot_int(v_payload->'limit'), 50)));
    v_before := private.aka_agent_event_bot_int(v_payload->'before');
    SELECT COALESCE(jsonb_agg(x.j ORDER BY x.id DESC), '[]'::jsonb), CASE WHEN count(*) = v_limit THEN min(x.id) END INTO v_items, v_before
    FROM (
      SELECT j.id, jsonb_build_object('id', j.id, 'ruleId', j.rule_id, 'ruleName', r.name, 'videoId', j.video_id, 'commentId', j.comment_id,
        'commentText', j.comment_text, 'recipientName', j.recipient_name, 'recipientUid', j.recipient_uid,
        'recipientUsername', j.recipient_username, 'status', j.status, 'reasonCode', j.reason_code, 'errorCode', j.error_code,
        'replyStatus', j.reply_status, 'sendAfter', j.send_after, 'sentAt', j.sent_at, 'createdAt', j.created_at) AS j
      FROM public.auto_tiktok_event_bot_jobs j
      LEFT JOIN public.auto_tiktok_event_bot_rules r ON r.id = j.rule_id
      WHERE j.account_id = v_acc AND j.created_at > clock_timestamp() - make_interval(days => v_days)
        AND (v_before IS NULL OR j.id < v_before)
        AND (v_payload->>'status' IS NULL OR j.status = v_payload->>'status')
      ORDER BY j.id DESC LIMIT v_limit
    ) x;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('items', v_items, 'nextBefore', v_before));

  ELSIF p_action = 'log_detail' THEN
    SELECT jsonb_build_object('id', j.id, 'ruleId', j.rule_id, 'ruleName', r.name, 'ruleRevision', j.rule_revision, 'videoId', j.video_id,
      'commentId', j.comment_id, 'commentText', j.comment_text, 'commentAt', j.comment_at, 'recipientName', j.recipient_name,
      'recipientUid', j.recipient_uid, 'recipientUsername', j.recipient_username, 'status', j.status, 'reasonCode', j.reason_code,
      'errorCode', j.error_code, 'errorMessage', j.error_message, 'messageTemplate', j.message_template, 'sendAfter', j.send_after,
      'expiresAt', j.expires_at, 'claimedBy', j.claimed_by, 'sentAt', j.sent_at, 'replyId', j.reply_id, 'replyStatus', j.reply_status,
      'createdAt', j.created_at) INTO v_res
    FROM public.auto_tiktok_event_bot_jobs j LEFT JOIN public.auto_tiktok_event_bot_rules r ON r.id = j.rule_id
    WHERE j.account_id = v_acc AND j.id = private.aka_agent_event_bot_int(v_payload->'jobId');
    IF v_res IS NULL THEN PERFORM private.aka_agent_tiktok_event_bot_fail('job_not_found'); END IF;
    RETURN jsonb_build_object('ok', true, 'data', v_res);

  ELSE -- report
    v_days := LEAST(90, GREATEST(1, COALESCE(private.aka_agent_event_bot_int(v_payload->'days'), 7)));
    WITH j AS MATERIALIZED (
      SELECT x.* FROM public.auto_tiktok_event_bot_jobs x
      WHERE x.account_id = v_acc AND x.created_at > clock_timestamp() - make_interval(days => v_days)
    )
    SELECT jsonb_build_object(
      'totals', (SELECT jsonb_build_object('matched', count(*), 'sent', count(*) FILTER (WHERE status = 'sent'),
          'skipped', count(*) FILTER (WHERE status = 'skipped'), 'expired', count(*) FILTER (WHERE status = 'expired'),
          'failed', count(*) FILTER (WHERE status = 'failed'), 'unknown', count(*) FILTER (WHERE status = 'unknown'),
          'hidden', count(*) FILTER (WHERE status = 'sent' AND reply_status = 2)) FROM j),
      'byDay', COALESCE((SELECT jsonb_agg(jsonb_build_object('date', d, 'sent', sent, 'skipped', skipped, 'expired', expired, 'failed', failed) ORDER BY d)
          FROM (SELECT to_char(timezone('Asia/Ho_Chi_Minh', created_at)::date, 'YYYY-MM-DD') AS d,
                  count(*) FILTER (WHERE status = 'sent') sent, count(*) FILTER (WHERE status = 'skipped') skipped,
                  count(*) FILTER (WHERE status = 'expired') expired, count(*) FILTER (WHERE status = 'failed') failed
                FROM j GROUP BY 1) q), '[]'::jsonb),
      'byRule', COALESCE((SELECT jsonb_agg(jsonb_build_object('ruleId', q.rule_id, 'name', COALESCE(r.name, ''),
            'matched', q.matched, 'sent', q.sent) ORDER BY q.matched DESC, q.rule_id NULLS FIRST)
          FROM (SELECT rule_id, count(*) matched, count(*) FILTER (WHERE status = 'sent') sent FROM j
                WHERE COALESCE(reason_code, '') <> 'no_match' GROUP BY rule_id) q
          LEFT JOIN public.auto_tiktok_event_bot_rules r ON r.id = q.rule_id), '[]'::jsonb),
      'byReason', COALESCE((SELECT jsonb_agg(jsonb_build_object('code', reason_code, 'count', n) ORDER BY n DESC, reason_code)
          FROM (SELECT reason_code, count(*) n FROM j WHERE reason_code IS NOT NULL GROUP BY reason_code) q), '[]'::jsonb)
    ) INTO v_res;
    RETURN jsonb_build_object('ok', true, 'data', v_res);
  END IF;
EXCEPTION WHEN raise_exception THEN
  GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT, v_detail = PG_EXCEPTION_DETAIL;
  IF v_msg NOT LIKE 'tiktok_event_bot:%' THEN
    RAISE;
  END IF;
  v_code := substr(v_msg, 18);
  BEGIN
    v_d := NULLIF(v_detail, '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_d := NULL;
  END;
  RETURN jsonb_build_object('ok', false, 'code', v_code,
      'message', COALESCE(v_d->>'message', private.aka_agent_tiktok_event_bot_error_message(v_code)))
    || CASE WHEN v_d ? 'index' THEN jsonb_build_object('index', v_d->'index') ELSE '{}'::jsonb END
    || CASE WHEN v_d ? 'field' THEN jsonb_build_object('field', v_d->'field') ELSE '{}'::jsonb END
    || CASE WHEN v_d ? 'ruleId' THEN jsonb_build_object('ruleId', v_d->'ruleId') ELSE '{}'::jsonb END;
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Quyền
-- ---------------------------------------------------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  private.aka_agent_tiktok_event_bot_access(bigint, bigint),
  private.aka_agent_tiktok_event_bot_config_norm(jsonb),
  private.aka_agent_tiktok_event_bot_excluded(bigint, text, text),
  private.aka_agent_tiktok_event_bot_gap_hit(bigint, text, integer),
  private.aka_agent_tiktok_event_bot_runner_account(bigint, bigint),
  private.aka_agent_tiktok_event_bot_since(timestamptz),
  private.aka_agent_tiktok_event_bot_maintenance(),
  private.aka_agent_tiktok_event_bot_fail(text, jsonb),
  private.aka_agent_tiktok_event_bot_error_message(text),
  private.aka_agent_tiktok_event_bot_account_json(bigint),
  private.aka_agent_tiktok_event_bot_exclusions_json(bigint),
  private.aka_agent_tiktok_event_bot_owned_account(bigint, bigint, jsonb),
  private.aka_agent_tiktok_event_bot_get(bigint, bigint, bigint),
  private.aka_agent_tiktok_event_bot_rule_normalize(jsonb, integer),
  private.aka_agent_tiktok_event_bot_close_pending(bigint, text, bigint[], boolean),
  private.aka_agent_tiktok_event_bot_save(bigint, bigint, bigint, jsonb),
  public.aka_agent_desktop_tiktok_event_bot_sync_v1(),
  public.aka_agent_desktop_tiktok_event_bot_comments_v1(bigint, jsonb, jsonb),
  public.aka_agent_desktop_tiktok_event_bot_claim_v1(text, bigint[], integer),
  public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint, uuid, jsonb),
  public.aka_agent_control_tiktok_event_bot(bigint, bigint, text, jsonb)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.aka_agent_desktop_tiktok_event_bot_sync_v1() TO aka_agent_desktop;
GRANT EXECUTE ON FUNCTION public.aka_agent_desktop_tiktok_event_bot_comments_v1(bigint, jsonb, jsonb) TO aka_agent_desktop;
GRANT EXECUTE ON FUNCTION public.aka_agent_desktop_tiktok_event_bot_claim_v1(text, bigint[], integer) TO aka_agent_desktop;
GRANT EXECUTE ON FUNCTION public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint, uuid, jsonb) TO aka_agent_desktop;
GRANT EXECUTE ON FUNCTION public.aka_agent_control_tiktok_event_bot(bigint, bigint, text, jsonb) TO service_role;

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-tiktok-event-bot-maintenance') THEN
      PERFORM cron.schedule('aka-agent-tiktok-event-bot-maintenance', '* * * * *', 'SELECT private.aka_agent_tiktok_event_bot_maintenance();');
    END IF;
  END IF;
END
$cron$;

DO $postflight$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(t, ', ') INTO v_missing FROM unnest(ARRAY['public.auto_tiktok_event_bot_settings', 'public.auto_tiktok_event_bot_rules',
    'public.auto_tiktok_event_bot_jobs', 'public.auto_tiktok_event_bot_exclusions']) t WHERE to_regclass(t) IS NULL;
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'tiktok_event_bot postflight: missing tables %', v_missing; END IF;
  IF has_function_privilege('anon', 'public.aka_agent_control_tiktok_event_bot(bigint,bigint,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_desktop_tiktok_event_bot_claim_v1(text,bigint[],integer)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.aka_agent_desktop_tiktok_event_bot_claim_v1(text,bigint[],integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.aka_agent_tiktok_event_bot_maintenance()', 'EXECUTE')
     OR NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_desktop_tiktok_event_bot_claim_v1(text,bigint[],integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.aka_agent_control_tiktok_event_bot(bigint,bigint,text,jsonb)', 'EXECUTE')
     OR has_table_privilege('anon', 'public.auto_tiktok_event_bot_jobs', 'SELECT')
     OR has_table_privilege('service_role', 'public.auto_tiktok_event_bot_jobs', 'SELECT') THEN
    RAISE EXCEPTION 'tiktok_event_bot postflight: privileges wrong';
  END IF;
END
$postflight$;

COMMIT;
