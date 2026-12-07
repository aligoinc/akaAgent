-- V726: khoá API riêng cho Public API akaAgent (05/12/2026). Hợp đồng, rollout, gỡ: docs/PUBLIC_API_KEYS_V726.md.
--
-- Vì sao: `GET /api/aka-agent/public/v1/data-groups` và `POST /data-groups/add-members` chỉ hỏi `username`; ai biết
-- username của một nhân viên là đọc được danh sách Nhóm data và đẩy tới 10.000 dòng mỗi request vào nhóm của người đó,
-- không giới hạn số request. Người dùng chốt 05/12/2026: khoá API riêng cho akaAgent, làm như khoá tổ chức của akaChat
-- (`akachat_org_…`): khoá theo tổ chức, chỉ lưu băm SHA-256, quản trị viên tạo / thu hồi, có hạn tuỳ chọn, tối đa 20
-- khoá đang dùng mỗi tổ chức; mọi mức lưu trong DB để sửa được. Người dùng chốt thêm 05/12/2026: giới hạn tính theo tổ
-- chức, mọi khoá của tổ chức dùng chung một hạn mức (tạo thêm khoá không được thêm lượt).
--
-- Chỉ thêm đối tượng mới:
--   - bảng `auto_public_api_tokens` (chỉ qua RPC; RLS bật, không cấp cho anon / authenticated / Desktop / Chat);
--   - bảng `auto_public_api_organization_usage` (bộ đếm lượt của từng tổ chức, chỉ qua RPC);
--   - `aka_agent_control_public_api_tokens` (Web: list / create / revoke, chỉ quản trị viên tổ chức);
--   - `aka_agent_public_api_authenticate` (API: tra khoá theo selector + băm, tính hạn mức đọc / ghi của tổ chức trong
--     cùng lượt gọi);
--   - `aka_agent_public_api_consume_rows` (API: số dòng đẩy vào Nhóm data mỗi giờ của tổ chức);
--   - 2 dòng `auto_system_settings`: `public_api.limits` (mức) và `public_api.legacy_username_organizations` (tổ chức
--     còn được gọi bằng username không khoá trong lúc chuyển; mặc định rỗng).
-- Ba hàm public chỉ `service_role` (API Web). Không đổi bảng / hàm / quyền có sẵn. Tạo bảng và hàm làm PostgREST nạp lại
-- schema: apply ngoài giờ làm việc. Thiếu V726 thì API Web từ chối mọi request Public API có khoá và trang Khoá API báo
-- chưa sẵn sàng (apply trước deploy API).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'V726 phải chạy bằng postgres';
  END IF;
  -- Hai IF lồng nhau: gộp bằng AND thì PL/pgSQL vẫn phân tích câu đọc bảng sổ và lỗi trên DB không có sổ.
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v726\_%') THEN
      RAISE EXCEPTION 'V726 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.org_organization') IS NULL
     OR to_regclass('public.org_staff') IS NULL
     OR to_regclass('public.auto_system_settings') IS NULL THEN
    RAISE EXCEPTION 'V726: thiếu bảng org_organization / org_staff / auto_system_settings';
  END IF;
  IF to_regclass('public.auto_public_api_tokens') IS NOT NULL
     OR to_regclass('public.auto_public_api_organization_usage') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public'
                  AND p.proname IN ('aka_agent_control_public_api_tokens', 'aka_agent_public_api_authenticate',
                                    'aka_agent_public_api_consume_rows')) THEN
    RAISE EXCEPTION 'V726: đối tượng đích đã tồn tại, kiểm tra trước, không ghi đè';
  END IF;
END;
$preflight$;

-- 1. Bảng khoá. Khoá đầy đủ chỉ hiện một lần lúc tạo; DB giữ selector (12 ký tự) và băm SHA-256 của nguyên chuỗi.
CREATE TABLE public.auto_public_api_tokens (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  organization_id bigint NOT NULL REFERENCES public.org_organization(id) ON DELETE CASCADE,
  selector text NOT NULL UNIQUE CHECK (selector ~ '^[A-Za-z0-9_-]{12}$'),
  token_hash bytea NOT NULL CHECK (octet_length(token_hash) = 32),
  token_prefix text NOT NULL CHECK (token_prefix = 'akaagent_org_' || selector || '.'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  created_by_staff_id bigint,
  revoked_by_staff_id bigint,
  expires_at timestamptz,
  -- Ghi nhiều nhất mỗi phút một lần (trang Khoá API hiện "Lần dùng gần nhất").
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR expires_at > created_at)
);

CREATE INDEX idx_auto_public_api_tokens_org_active
  ON public.auto_public_api_tokens (organization_id, created_at DESC, id DESC)
  WHERE revoked_at IS NULL;

COMMENT ON TABLE public.auto_public_api_tokens IS
  'V726: khoá API tổ chức của Public API akaAgent (akaagent_org_<selector>.<secret>). Chỉ lưu băm SHA-256; chỉ đọc / ghi qua RPC aka_agent_control_public_api_tokens, aka_agent_public_api_authenticate, aka_agent_public_api_consume_rows.';

-- Bộ đếm lượt theo tổ chức (cửa sổ cố định): mọi khoá của một tổ chức dùng chung, nên tạo thêm khoá không được thêm lượt.
-- Mỗi tổ chức một dòng, tạo ở lượt gọi đầu tiên; cập nhật bằng INSERT … ON CONFLICT DO UPDATE … WHERE nên đếm đúng cả
-- khi nhiều request cùng lúc (khoá dòng của tổ chức, xét lại trên bản mới nhất).
CREATE TABLE public.auto_public_api_organization_usage (
  organization_id bigint PRIMARY KEY REFERENCES public.org_organization(id) ON DELETE CASCADE,
  rate_window_started_at timestamptz NOT NULL DEFAULT date_trunc('minute', clock_timestamp()),
  rate_read_count integer NOT NULL DEFAULT 0 CHECK (rate_read_count >= 0),
  rate_write_count integer NOT NULL DEFAULT 0 CHECK (rate_write_count >= 0),
  rows_window_started_at timestamptz NOT NULL DEFAULT date_trunc('hour', clock_timestamp()),
  rows_count integer NOT NULL DEFAULT 0 CHECK (rows_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE public.auto_public_api_organization_usage IS
  'V726: bộ đếm lượt Public API akaAgent theo tổ chức (đọc / ghi mỗi phút, số dòng đẩy vào Nhóm data mỗi giờ), mọi khoá của tổ chức dùng chung. Chỉ ghi qua RPC aka_agent_public_api_authenticate, aka_agent_public_api_consume_rows.';

ALTER TABLE public.auto_public_api_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_public_api_organization_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auto_public_api_tokens FROM PUBLIC;
REVOKE ALL ON TABLE public.auto_public_api_organization_usage FROM PUBLIC;
DO $lock$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.auto_public_api_tokens FROM %I', role_name);
      EXECUTE format('REVOKE ALL PRIVILEGES ON SEQUENCE public.auto_public_api_tokens_id_seq FROM %I', role_name);
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.auto_public_api_organization_usage FROM %I', role_name);
    END IF;
  END LOOP;
END;
$lock$;

-- 2. Quản lý khoá cho Web: chỉ quản trị viên tổ chức (org_staff.is_admin hoặc org_organization.staff_admin_id), kiểm
-- lại từ DB mỗi lần gọi. API Web sinh selector + bí mật và băm; DB không bao giờ thấy chuỗi khoá đầy đủ.
CREATE FUNCTION public.aka_agent_control_public_api_tokens(
  p_staff_id bigint,
  p_organization_id bigint,
  p_action text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET statement_timeout = '10s'
AS $function$
DECLARE
  v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
  v_admin boolean;
  v_selector text;
  v_hash text;
  v_name text;
  v_expires_text text;
  v_expires timestamptz;
  v_active integer;
  v_token public.auto_public_api_tokens%ROWTYPE;
  v_public_id uuid;
  v_revoked integer;
BEGIN
  IF p_staff_id IS NULL OR p_organization_id IS NULL OR p_staff_id <= 0 OR p_organization_id <= 0 THEN
    RAISE EXCEPTION 'public_api_token_admin_required';
  END IF;
  SELECT (COALESCE(staff.is_admin, false) OR organization.staff_admin_id = staff.id)
  INTO v_admin
  FROM public.org_staff AS staff
  JOIN public.org_organization AS organization ON organization.id = staff.organization_id
  WHERE staff.id = p_staff_id
    AND staff.organization_id = p_organization_id
    AND COALESCE(staff.is_active, false)
    AND staff.deleted_at IS NULL;
  IF NOT COALESCE(v_admin, false) THEN
    RAISE EXCEPTION 'public_api_token_admin_required';
  END IF;

  IF p_action = 'list' THEN
    RETURN jsonb_build_object('tokens', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'tokenId', token.public_id,
        'name', token.name,
        'prefix', token.token_prefix,
        'expiresAt', token.expires_at,
        'lastUsedAt', token.last_used_at,
        'revokedAt', token.revoked_at,
        'createdAt', token.created_at,
        'active', token.revoked_at IS NULL AND (token.expires_at IS NULL OR token.expires_at > clock_timestamp())
      ) ORDER BY token.created_at DESC, token.id DESC)
      FROM (
        SELECT *
        FROM public.auto_public_api_tokens
        WHERE organization_id = p_organization_id
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      ) AS token
    ), '[]'::jsonb));
  END IF;

  IF p_action = 'create' THEN
    v_selector := v_payload->>'selector';
    v_hash := lower(COALESCE(v_payload->>'tokenHash', ''));
    v_name := btrim(COALESCE(v_payload->>'name', ''));
    v_expires_text := NULLIF(v_payload->>'expiresAt', '');
    IF v_selector IS NULL OR v_selector !~ '^[A-Za-z0-9_-]{12}$'
       OR v_hash !~ '^[0-9a-f]{64}$'
       OR char_length(v_name) NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'public_api_token_invalid_payload';
    END IF;
    IF v_expires_text IS NOT NULL THEN
      BEGIN
        v_expires := v_expires_text::timestamptz;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'public_api_token_invalid_payload';
      END;
      IF v_expires <= clock_timestamp() OR v_expires > clock_timestamp() + interval '367 days' THEN
        RAISE EXCEPTION 'public_api_token_invalid_payload';
      END IF;
    END IF;
    -- Hai lần tạo cùng lúc của một tổ chức không cùng vượt 20.
    PERFORM pg_advisory_xact_lock(hashtextextended('aka-agent:public-api-token:' || p_organization_id::text, 0));
    SELECT count(*)::integer INTO v_active
    FROM public.auto_public_api_tokens
    WHERE organization_id = p_organization_id
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > clock_timestamp());
    IF v_active >= 20 THEN
      RAISE EXCEPTION 'public_api_token_limit_reached';
    END IF;
    BEGIN
      INSERT INTO public.auto_public_api_tokens (
        organization_id, selector, token_hash, token_prefix, name, created_by_staff_id, expires_at
      ) VALUES (
        p_organization_id, v_selector, decode(v_hash, 'hex'), 'akaagent_org_' || v_selector || '.', v_name, p_staff_id, v_expires
      )
      RETURNING * INTO v_token;
    EXCEPTION WHEN unique_violation THEN
      -- Selector trùng (rất hiếm): API sinh selector mới rồi gọi lại.
      RAISE EXCEPTION 'public_api_token_selector_conflict';
    END;
    RETURN jsonb_build_object('token', jsonb_build_object(
      'tokenId', v_token.public_id,
      'name', v_token.name,
      'prefix', v_token.token_prefix,
      'expiresAt', v_token.expires_at,
      'lastUsedAt', v_token.last_used_at,
      'revokedAt', v_token.revoked_at,
      'createdAt', v_token.created_at,
      'active', true
    ));
  END IF;

  IF p_action = 'revoke' THEN
    BEGIN
      v_public_id := (v_payload->>'tokenId')::uuid;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'public_api_token_invalid_payload';
    END;
    IF v_public_id IS NULL THEN
      RAISE EXCEPTION 'public_api_token_invalid_payload';
    END IF;
    UPDATE public.auto_public_api_tokens
    SET revoked_at = clock_timestamp(),
        revoked_by_staff_id = p_staff_id,
        updated_at = clock_timestamp()
    WHERE public_id = v_public_id
      AND organization_id = p_organization_id
      AND revoked_at IS NULL;
    GET DIAGNOSTICS v_revoked = ROW_COUNT;
    IF v_revoked = 0 AND NOT EXISTS (
      SELECT 1 FROM public.auto_public_api_tokens WHERE public_id = v_public_id AND organization_id = p_organization_id
    ) THEN
      RAISE EXCEPTION 'public_api_token_not_found';
    END IF;
    RETURN jsonb_build_object('revoked', true);
  END IF;

  RAISE EXCEPTION 'public_api_token_invalid_action';
END;
$function$;

-- 3. Xác thực một request Public API: khoá đúng selector + băm, còn hạn, chưa thu hồi; tính hạn mức đọc / ghi của tổ
-- chức sở hữu khoá (mọi khoá của tổ chức dùng chung) theo cửa sổ cố định 1 phút, trong cùng một lượt gọi DB. Mức do
-- API truyền vào (đọc từ auto_system_settings public_api.limits). Trả status: ok / rate_limited / invalid.
CREATE FUNCTION public.aka_agent_public_api_authenticate(
  p_selector text,
  p_token_hash text,
  p_kind text,
  p_read_limit integer,
  p_write_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET statement_timeout = '5s'
AS $function$
DECLARE
  v_hash bytea;
  v_read boolean := p_kind = 'read';
  v_limit integer;
  v_minute timestamptz := date_trunc('minute', clock_timestamp());
  v_token record;
  v_row record;
BEGIN
  IF p_kind NOT IN ('read', 'write') OR p_read_limit IS NULL OR p_write_limit IS NULL
     OR p_read_limit < 1 OR p_write_limit < 1 THEN
    RAISE EXCEPTION 'public_api_invalid_limits';
  END IF;
  IF p_selector IS NULL OR p_selector !~ '^[A-Za-z0-9_-]{12}$' OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_hash := decode(p_token_hash, 'hex');
  v_limit := CASE WHEN v_read THEN p_read_limit ELSE p_write_limit END;

  SELECT token.id, token.public_id, token.organization_id, token.last_used_at
  INTO v_token
  FROM public.auto_public_api_tokens AS token
  WHERE token.selector = p_selector
    AND token.token_hash = v_hash
    AND token.revoked_at IS NULL
    AND (token.expires_at IS NULL OR token.expires_at > clock_timestamp());
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Còn lượt thì cộng một; hết lượt thì không cộng (WHERE sai: dòng chỉ bị khoá, không đổi).
  INSERT INTO public.auto_public_api_organization_usage AS usage (
    organization_id, rate_window_started_at, rate_read_count, rate_write_count
  ) VALUES (
    v_token.organization_id, v_minute, CASE WHEN v_read THEN 1 ELSE 0 END, CASE WHEN v_read THEN 0 ELSE 1 END
  )
  ON CONFLICT (organization_id) DO UPDATE
  SET rate_window_started_at = CASE
        WHEN usage.rate_window_started_at < v_minute THEN v_minute
        ELSE usage.rate_window_started_at
      END,
      rate_read_count = CASE
        WHEN usage.rate_window_started_at < v_minute THEN CASE WHEN v_read THEN 1 ELSE 0 END
        WHEN v_read THEN usage.rate_read_count + 1
        ELSE usage.rate_read_count
      END,
      rate_write_count = CASE
        WHEN usage.rate_window_started_at < v_minute THEN CASE WHEN v_read THEN 0 ELSE 1 END
        WHEN v_read THEN usage.rate_write_count
        ELSE usage.rate_write_count + 1
      END,
      updated_at = clock_timestamp()
  WHERE usage.rate_window_started_at < v_minute
     OR CASE WHEN v_read THEN usage.rate_read_count < p_read_limit ELSE usage.rate_write_count < p_write_limit END
  RETURNING usage.rate_window_started_at, usage.rate_read_count, usage.rate_write_count
  INTO v_row;

  IF FOUND THEN
    IF v_token.last_used_at IS NULL OR v_token.last_used_at < clock_timestamp() - interval '1 minute' THEN
      UPDATE public.auto_public_api_tokens SET last_used_at = clock_timestamp() WHERE id = v_token.id;
    END IF;
    RETURN jsonb_build_object(
      'status', 'ok',
      'tokenId', v_token.id,
      'tokenPublicId', v_token.public_id,
      'organizationId', v_token.organization_id,
      'limit', v_limit,
      'remaining', greatest(0, v_limit - CASE WHEN v_read THEN v_row.rate_read_count ELSE v_row.rate_write_count END),
      'resetAt', v_row.rate_window_started_at + interval '1 minute'
    );
  END IF;

  SELECT usage.rate_window_started_at
  INTO v_row
  FROM public.auto_public_api_organization_usage AS usage
  WHERE usage.organization_id = v_token.organization_id;
  RETURN jsonb_build_object(
    'status', 'rate_limited',
    'limit', v_limit,
    'remaining', 0,
    'resetAt', COALESCE(v_row.rate_window_started_at, v_minute) + interval '1 minute'
  );
END;
$function$;

-- 4. Số dòng đẩy vào Nhóm data mỗi giờ của tổ chức sở hữu khoá (mọi khoá dùng chung, cửa sổ cố định theo giờ). Còn chỗ
-- cho cả p_rows dòng thì cộng vào và trả allowed; không đủ thì không cộng gì. Khoá đã thu hồi / hết hạn: token_inactive.
CREATE FUNCTION public.aka_agent_public_api_consume_rows(
  p_token_id bigint,
  p_rows integer,
  p_rows_per_hour integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET statement_timeout = '5s'
AS $function$
DECLARE
  v_organization_id bigint;
  v_hour timestamptz := date_trunc('hour', clock_timestamp());
  v_row record;
BEGIN
  IF p_token_id IS NULL OR p_rows IS NULL OR p_rows < 1 OR p_rows_per_hour IS NULL OR p_rows_per_hour < 1 THEN
    RAISE EXCEPTION 'public_api_invalid_limits';
  END IF;
  SELECT token.organization_id
  INTO v_organization_id
  FROM public.auto_public_api_tokens AS token
  WHERE token.id = p_token_id
    AND token.revoked_at IS NULL
    AND (token.expires_at IS NULL OR token.expires_at > clock_timestamp());
  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'token_inactive');
  END IF;

  -- Lô lớn hơn cả mức một giờ thì không đề nghị chèn dòng nào (không có xung đột, không cộng).
  INSERT INTO public.auto_public_api_organization_usage AS usage (organization_id, rows_window_started_at, rows_count)
  SELECT v_organization_id, v_hour, p_rows
  WHERE p_rows <= p_rows_per_hour
  ON CONFLICT (organization_id) DO UPDATE
  SET rows_window_started_at = CASE
        WHEN usage.rows_window_started_at < v_hour THEN v_hour
        ELSE usage.rows_window_started_at
      END,
      rows_count = CASE
        WHEN usage.rows_window_started_at < v_hour THEN p_rows
        ELSE usage.rows_count + p_rows
      END,
      updated_at = clock_timestamp()
  WHERE CASE
    WHEN usage.rows_window_started_at < v_hour THEN p_rows <= p_rows_per_hour
    ELSE usage.rows_count + p_rows <= p_rows_per_hour
  END
  RETURNING usage.rows_window_started_at, usage.rows_count
  INTO v_row;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'limit', p_rows_per_hour,
      'used', v_row.rows_count,
      'resetAt', v_row.rows_window_started_at + interval '1 hour'
    );
  END IF;

  SELECT
    CASE WHEN usage.rows_window_started_at < v_hour THEN v_hour ELSE usage.rows_window_started_at END AS window_started_at,
    CASE WHEN usage.rows_window_started_at < v_hour THEN 0 ELSE usage.rows_count END AS used
  INTO v_row
  FROM public.auto_public_api_organization_usage AS usage
  WHERE usage.organization_id = v_organization_id;
  RETURN jsonb_build_object(
    'allowed', false,
    'reason', 'rows_limit',
    'limit', p_rows_per_hour,
    'used', COALESCE(v_row.used, 0),
    'resetAt', COALESCE(v_row.window_started_at, v_hour) + interval '1 hour'
  );
END;
$function$;

-- 5. Quyền: ba hàm chỉ service_role (API Web).
REVOKE ALL ON FUNCTION public.aka_agent_control_public_api_tokens(bigint, bigint, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.aka_agent_public_api_authenticate(text, text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.aka_agent_public_api_consume_rows(bigint, integer, integer) FROM PUBLIC;
DO $grants$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_control_public_api_tokens(bigint, bigint, text, jsonb) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_public_api_authenticate(text, text, text, integer, integer) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_public_api_consume_rows(bigint, integer, integer) FROM %I', role_name);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.aka_agent_control_public_api_tokens(bigint, bigint, text, jsonb) TO service_role;
    GRANT EXECUTE ON FUNCTION public.aka_agent_public_api_authenticate(text, text, text, integer, integer) TO service_role;
    GRANT EXECUTE ON FUNCTION public.aka_agent_public_api_consume_rows(bigint, integer, integer) TO service_role;
  END IF;
END;
$grants$;

-- 6. Mức giới hạn (API Web đọc lại mỗi 60 giây; thiếu, sai hoặc ngoài khoảng thì dùng mặc định trong code) và danh sách
-- tổ chức còn được gọi bằng username không khoá trong lúc chuyển. Khoá đã có thì giữ nguyên giá trị đang có.
INSERT INTO public.auto_system_settings (key, value, description, is_active, is_secret)
VALUES
  ('public_api.limits',
   '{"orgReadPerMinute":300,"orgWritePerMinute":120,"orgRowsPerHour":100000,"invalidTokenPerIpPerMinute":20}',
   'V726: mức giới hạn của Public API akaAgent, tính theo tổ chức (mọi khoá của tổ chức dùng chung). orgReadPerMinute / orgWritePerMinute: request đọc / ghi mỗi phút của một tổ chức (1–100000). orgRowsPerHour: số dòng đẩy vào Nhóm data mỗi giờ của một tổ chức (1–10000000). invalidTokenPerIpPerMinute: một IP gửi quá số khoá sai này trong 1 phút thì bị chặn tới hết phút (0 = không chặn). API đọc lại mỗi 60 giây.',
   true, false),
  ('public_api.legacy_username_organizations',
   '[]',
   'V726: mảng ID tổ chức còn được gọi Public API akaAgent chỉ bằng username (không khoá) trong lúc chuyển sang khoá. Rỗng = mọi request phải có khoá. API đọc lại mỗi 60 giây.',
   true, false)
ON CONFLICT (key) DO NOTHING;

-- 7. Hậu kiểm.
DO $postflight$
BEGIN
  IF to_regclass('public.auto_public_api_tokens') IS NULL
     OR to_regclass('public.auto_public_api_organization_usage') IS NULL
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_public_api_tokens'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_public_api_organization_usage'::regclass) THEN
    RAISE EXCEPTION 'V726 hậu kiểm: bảng chưa có hoặc chưa bật RLS';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND (has_table_privilege('anon', 'public.auto_public_api_tokens', 'SELECT')
          OR has_table_privilege('anon', 'public.auto_public_api_organization_usage', 'SELECT')
          OR has_function_privilege('anon', 'public.aka_agent_public_api_authenticate(text,text,text,integer,integer)', 'EXECUTE')
          OR has_function_privilege('anon', 'public.aka_agent_control_public_api_tokens(bigint,bigint,text,jsonb)', 'EXECUTE')) THEN
    RAISE EXCEPTION 'V726 hậu kiểm: anon còn quyền';
  END IF;
  IF (SELECT count(*) FROM public.auto_system_settings
      WHERE key IN ('public_api.limits', 'public_api.legacy_username_organizations')) <> 2 THEN
    RAISE EXCEPTION 'V726 hậu kiểm: thiếu dòng cài đặt';
  END IF;
END;
$postflight$;

COMMIT;
