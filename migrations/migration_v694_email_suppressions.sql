-- V694: email không nhận được thư vào danh sách từ chối nhận tin, theo tổ chức (anh chốt 30/11/2026).
--
-- Email "không tồn tại" (kiểm trước khi gửi: sai định dạng, tên miền không nhận mail, máy chủ thư báo địa chỉ không có)
-- và email bị máy chủ thư trả lại vì địa chỉ không có thật (RCPT TO 5.1.x) được ghi vào public.auto_email_suppressions.
-- Desktop hỏi danh sách trước khi gửi và bỏ qua email đã có, nên lần sau không gửi lại.
--  - Trigger AFTER INSERT trên auto_campaign_details (chỉ dòng email_send "không tồn tại" / "thất bại") tự ghi, nên mọi
--    bản app đều ghi được; lỗi trong trigger không bao giờ làm hỏng lần ghi kết quả.
--  - Đưa luôn email đã bị ghi "không tồn tại" trước đây (đo 30/11: 268 lượt, 231 email, 12 tổ chức).
--  - RPC aka_agent_email_suppressions(action, payload) chỉ cho phiên Desktop: check / list / remove; tổ chức lấy từ phiên.
-- Không sửa hàm hay bảng có sẵn. Tạo bảng + trigger + hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v694_email_suppressions') THEN
    RAISE EXCEPTION 'V694 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regclass('public.auto_email_suppressions') IS NOT NULL
     OR to_regprocedure('public.aka_agent_email_suppressions(text,jsonb)') IS NOT NULL
     OR to_regprocedure('private.aka_agent_email_suppression_reason(text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'V694 preflight: đối tượng đã tồn tại';
  END IF;
  IF to_regprocedure('private.aka_agent_staff_scope_for_request()') IS NULL THEN
    RAISE EXCEPTION 'V694 preflight: thiếu private.aka_agent_staff_scope_for_request()';
  END IF;
END
$preflight$;

CREATE TABLE public.auto_email_suppressions (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL,
  email text NOT NULL CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 320 AND position('@' IN email) > 1),
  reason text NOT NULL CHECK (reason IN ('invalid_format', 'no_domain', 'not_found', 'hard_bounce')),
  detail text CHECK (detail IS NULL OR length(detail) <= 500),
  source_campaign_id bigint,
  source_campaign_name text,
  source_detail_id bigint,
  source_staff_id bigint,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  hit_count integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  removed_at timestamptz,
  removed_by_staff_id bigint,
  UNIQUE (organization_id, email)
);
CREATE INDEX auto_email_suppressions_page_idx ON public.auto_email_suppressions (organization_id, last_seen_at DESC, id DESC)
  WHERE is_active;
ALTER TABLE public.auto_email_suppressions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_email_suppressions FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.auto_email_suppressions_id_seq FROM PUBLIC;
DO $revoke$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.auto_email_suppressions FROM %I', r);
      EXECUTE format('REVOKE ALL ON SEQUENCE public.auto_email_suppressions_id_seq FROM %I', r);
    END IF;
  END LOOP;
END
$revoke$;
COMMENT ON TABLE public.auto_email_suppressions IS
  'V694: email không nhận được thư theo tổ chức (từ chối nhận tin của email). Chỉ đọc / ghi qua trigger và RPC.';

-- Chuẩn hoá địa chỉ: lấy phần trong <...> nếu có, bỏ khoảng trắng, chữ thường. NULL nếu không giống email.
CREATE FUNCTION private.aka_agent_email_suppression_address(p_value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE WHEN v ~ '^[^@\s<>]+@[^@\s<>]+$' AND length(v) BETWEEN 3 AND 320 THEN v END
  FROM (SELECT lower(btrim(COALESCE(substring(p_value FROM '<([^<>]*)>'), p_value))) AS v) x
$function$;

-- Lý do chặn từ một dòng kết quả email_send; NULL = không chặn (lỗi tạm thời, hộp thư đầy, bị chặn vì chính sách...).
CREATE FUNCTION private.aka_agent_email_suppression_reason(p_status text, p_data jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_check text := p_data #>> '{recipientCheck,check}';
  v_error text := lower(COALESCE(p_data ->> 'error', ''));
BEGIN
  IF p_status = 'không tồn tại' THEN
    RETURN CASE v_check WHEN 'format' THEN 'invalid_format' WHEN 'dns' THEN 'no_domain' ELSE 'not_found' END;
  END IF;
  IF p_status IS DISTINCT FROM 'thất bại' THEN RETURN NULL; END IF;
  -- Máy chủ thư từ chối người nhận (bản app mới ghi failureKind; bản cũ chỉ có câu lỗi của nodemailer).
  IF COALESCE(p_data ->> 'failureKind', '') <> 'recipient'
     AND v_error !~ '(all recipients were rejected|recipient rejected)' THEN
    RETURN NULL;
  END IF;
  IF v_error ~ '\m5\.7\.[0-9]+' OR v_error ~ '\m5\.2\.[0-9]+' OR v_error !~ '\m55[0-9]\M' THEN RETURN NULL; END IF;
  IF v_error ~ '\m5\.1\.(1|2|3|10)\M'
     OR v_error ~ '(user unknown|unknown user|unknown recipient|recipient unknown|no such (user|recipient|mailbox|address)|(user|recipient|mailbox|address) not found|invalid recipient|(account|address|mailbox|recipient|user) (does not|doesn''t) exist)' THEN
    RETURN 'hard_bounce';
  END IF;
  RETURN NULL;
END
$function$;

CREATE FUNCTION private.aka_agent_capture_email_suppression()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_reason text;
  v_email text;
  v_campaign record;
BEGIN
  -- Dòng do chính danh sách này bỏ qua thì không ghi lại.
  IF NEW.data ? 'emailSuppression' THEN RETURN NEW; END IF;
  BEGIN
    v_reason := private.aka_agent_email_suppression_reason(NEW.status, NEW.data);
    IF v_reason IS NULL THEN RETURN NEW; END IF;
    v_email := private.aka_agent_email_suppression_address(NEW.data ->> 'to');
    IF v_email IS NULL THEN RETURN NEW; END IF;
    SELECT c.organization_id, c.staff_id, c.name INTO v_campaign FROM public.auto_campaigns c WHERE c.id = NEW.campaign_id;
    IF v_campaign.organization_id IS NULL THEN RETURN NEW; END IF;
    INSERT INTO public.auto_email_suppressions AS s (organization_id, email, reason, detail, source_campaign_id,
      source_campaign_name, source_detail_id, source_staff_id)
    VALUES (v_campaign.organization_id, v_email, v_reason,
      left(COALESCE(NULLIF(NEW.data #>> '{recipientCheck,reason}', ''), NULLIF(NEW.data ->> 'error', ''), NEW.log), 500),
      NEW.campaign_id, left(v_campaign.name, 300), NEW.id, v_campaign.staff_id)
    ON CONFLICT (organization_id, email) DO UPDATE
      SET last_seen_at = now(), hit_count = s.hit_count + 1, is_active = true, removed_at = NULL, removed_by_staff_id = NULL,
          reason = EXCLUDED.reason, detail = EXCLUDED.detail, source_campaign_id = EXCLUDED.source_campaign_id,
          source_campaign_name = EXCLUDED.source_campaign_name, source_detail_id = EXCLUDED.source_detail_id,
          source_staff_id = EXCLUDED.source_staff_id;
  EXCEPTION WHEN OTHERS THEN
    -- Không bao giờ làm hỏng lần ghi kết quả gửi.
    RAISE WARNING 'aka_agent_capture_email_suppression: %', SQLERRM;
  END;
  RETURN NEW;
END
$function$;

CREATE TRIGGER trg_aka_agent_capture_email_suppression
  AFTER INSERT ON public.auto_campaign_details
  FOR EACH ROW
  WHEN (NEW.action_code = 'email_send' AND NEW.status IN ('không tồn tại', 'thất bại') AND NEW.is_delete IS NOT TRUE)
  EXECUTE FUNCTION private.aka_agent_capture_email_suppression();

-- RPC cho Desktop: {action: 'check', emails: [...]} | {action: 'list', search, page} | {action: 'remove', id}.
CREATE FUNCTION public.aka_agent_email_suppressions(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET statement_timeout TO '8s'
AS $function$
DECLARE
  v_staff bigint := private.aka_agent_staff_scope_for_request();
  v_org bigint;
  v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
  v_emails text[];
  v_search text;
  v_page integer;
  v_size constant integer := 50;
  v_total bigint;
  v_items jsonb;
  v_id bigint;
BEGIN
  IF v_staff IS NULL OR v_staff <= 0 THEN RETURN jsonb_build_object('ok', false, 'code', 'no_session'); END IF;
  SELECT s.organization_id INTO v_org FROM public.org_staff s WHERE s.id = v_staff;
  IF v_org IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'no_session'); END IF;
  IF jsonb_typeof(v_payload) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_payload'); END IF;

  IF p_action = 'check' THEN
    IF jsonb_typeof(v_payload -> 'emails') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload -> 'emails') > 200 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid_payload');
    END IF;
    SELECT array_agg(DISTINCT a) INTO v_emails
    FROM jsonb_array_elements(v_payload -> 'emails') e
    CROSS JOIN LATERAL (SELECT private.aka_agent_email_suppression_address(CASE WHEN jsonb_typeof(e) = 'string' THEN e #>> '{}' END) AS a) x
    WHERE a IS NOT NULL;
    RETURN jsonb_build_object('ok', true, 'suppressed', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('email', s.email, 'reason', s.reason, 'firstSeenAt', s.first_seen_at,
        'sourceCampaignName', s.source_campaign_name) ORDER BY s.email)
      FROM public.auto_email_suppressions s
      WHERE s.organization_id = v_org AND s.is_active AND s.email = ANY (COALESCE(v_emails, '{}'))), '[]'::jsonb));
  END IF;

  IF p_action = 'list' THEN
    v_search := left(btrim(COALESCE(v_payload ->> 'search', '')), 200);
    v_page := CASE WHEN COALESCE(v_payload ->> 'page', '') ~ '^[0-9]{1,7}$' THEN greatest(1, (v_payload ->> 'page')::integer) ELSE 1 END;
    SELECT count(*) INTO v_total FROM public.auto_email_suppressions s
    WHERE s.organization_id = v_org AND s.is_active
      AND (v_search = '' OR s.email ILIKE '%' || v_search || '%' OR s.source_campaign_name ILIKE '%' || v_search || '%');
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'email', x.email, 'reason', x.reason, 'detail', x.detail,
      'firstSeenAt', x.first_seen_at, 'lastSeenAt', x.last_seen_at, 'hitCount', x.hit_count,
      'sourceCampaignId', x.source_campaign_id, 'sourceCampaignName', x.source_campaign_name) ORDER BY x.last_seen_at DESC, x.id DESC), '[]'::jsonb)
    INTO v_items
    FROM (SELECT * FROM public.auto_email_suppressions s
      WHERE s.organization_id = v_org AND s.is_active
        AND (v_search = '' OR s.email ILIKE '%' || v_search || '%' OR s.source_campaign_name ILIKE '%' || v_search || '%')
      ORDER BY s.last_seen_at DESC, s.id DESC LIMIT v_size OFFSET (v_page - 1) * v_size) x;
    RETURN jsonb_build_object('ok', true, 'items', v_items, 'total', v_total, 'page', v_page, 'pageSize', v_size);
  END IF;

  IF p_action = 'remove' THEN
    IF COALESCE(v_payload ->> 'id', '') !~ '^[0-9]{1,18}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_payload'); END IF;
    UPDATE public.auto_email_suppressions s SET is_active = false, removed_at = now(), removed_by_staff_id = v_staff
    WHERE s.id = (v_payload ->> 'id')::bigint AND s.organization_id = v_org AND s.is_active
    RETURNING s.id INTO v_id;
    IF v_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);
  END IF;

  RETURN jsonb_build_object('ok', false, 'code', 'invalid_action');
END
$function$;

REVOKE ALL ON FUNCTION public.aka_agent_email_suppressions(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_capture_email_suppression() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_email_suppression_reason(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_email_suppression_address(text) FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_email_suppressions(text, jsonb) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_capture_email_suppression() FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_email_suppression_reason(text, jsonb) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_email_suppression_address(text) FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aka_agent_desktop') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION private.aka_agent_capture_email_suppression() FROM aka_agent_desktop';
    EXECUTE 'REVOKE ALL ON FUNCTION private.aka_agent_email_suppression_reason(text, jsonb) FROM aka_agent_desktop';
    EXECUTE 'REVOKE ALL ON FUNCTION private.aka_agent_email_suppression_address(text) FROM aka_agent_desktop';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.aka_agent_email_suppressions(text, jsonb) TO aka_agent_desktop';
  END IF;
END
$grants$;

-- Đưa email đã bị ghi "không tồn tại" / bị trả lại trước đây vào danh sách (dòng mới nhất của mỗi email trong tổ chức).
WITH src AS MATERIALIZED (
  SELECT c.organization_id, c.staff_id, c.name AS campaign_name, d.id AS detail_id, d.campaign_id, d.created_at,
    private.aka_agent_email_suppression_reason(d.status, d.data) AS reason,
    private.aka_agent_email_suppression_address(d.data ->> 'to') AS email,
    left(COALESCE(NULLIF(d.data #>> '{recipientCheck,reason}', ''), NULLIF(d.data ->> 'error', ''), d.log), 500) AS detail
  FROM public.auto_campaigns c
  CROSS JOIN LATERAL (
    SELECT d.id, d.campaign_id, d.created_at, d.status, d.data, d.log FROM public.auto_campaign_details d
    WHERE d.campaign_id = c.id AND d.action_code = 'email_send' AND d.status IN ('không tồn tại', 'thất bại')
      AND d.is_delete IS NOT TRUE
  ) d
  WHERE c.action_id = 'email_send' AND c.organization_id IS NOT NULL
), ranked AS (
  SELECT src.*, count(*) OVER (PARTITION BY organization_id, email) AS hits,
    min(created_at) OVER (PARTITION BY organization_id, email) AS first_at,
    row_number() OVER (PARTITION BY organization_id, email ORDER BY created_at DESC, detail_id DESC) AS rn
  FROM src WHERE reason IS NOT NULL AND email IS NOT NULL
)
INSERT INTO public.auto_email_suppressions (organization_id, email, reason, detail, source_campaign_id, source_campaign_name,
  source_detail_id, source_staff_id, first_seen_at, last_seen_at, hit_count)
SELECT organization_id, email, reason, detail, campaign_id, left(campaign_name, 300), detail_id, staff_id, first_at, created_at, hits
FROM ranked WHERE rn = 1;

DO $postflight$
DECLARE v_count bigint;
BEGIN
  SELECT count(*) INTO v_count FROM public.auto_email_suppressions;
  RAISE NOTICE 'V694: % email vào danh sách', v_count;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_aka_agent_capture_email_suppression'
    AND tgrelid = 'public.auto_campaign_details'::regclass) THEN
    RAISE EXCEPTION 'V694 postflight: thiếu trigger';
  END IF;
  IF (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND has_table_privilege('anon', 'public.auto_email_suppressions', 'SELECT'))
     OR (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aka_agent_desktop')
         AND has_table_privilege('aka_agent_desktop', 'public.auto_email_suppressions', 'SELECT')) THEN
    RAISE EXCEPTION 'V694 postflight: bảng không được mở cho anon / Desktop';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND has_function_privilege('anon', 'public.aka_agent_email_suppressions(text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V694 postflight: anon gọi được RPC';
  END IF;
END
$postflight$;

COMMIT;
