-- V691: email chiến dịch không tính lượt tải ảnh / bấm link do máy chủ thư tự làm ngay khi thư vừa tới.
--
-- Đo 30/11/2026 (chỉ đọc): 6.627/7.132 lượt mở đầu tiên đến trong 10 giây sau khi gửi, 6.283 lượt cùng chuỗi nhận
-- dạng Chrome 42 + Edge 12 và chỉ tải một lần. Đó là máy chủ thư tự tải ảnh, nên "đã xem" gần như luôn sai.
-- Từ V691, lượt mở / bấm trong 60 giây đầu sau khi thư đi (hoặc trước khi app đánh dấu gửi xong, hoặc bằng chuỗi
-- nhận dạng trên) chỉ được đếm ở cột prefetch_*; trạng thái phụ "đã xem" / "đã click" và open_count / click_count
-- chỉ đổi theo lượt sau đó. Bấm link vẫn được chuyển hướng như cũ.
-- Mốc "đã gửi" theo giờ DB: cột sent_confirmed_at do trigger mới ghi (sent_at là giờ máy khách, có máy lệch giờ).
-- Dữ liệu cũ không sửa. Không đổi chữ ký, quyền của hai hàm; trigger V366 giữ nguyên.
-- Sinh bằng: node scripts/build-v691-sql.cjs (thân cũ lấy từ migration_v368_email_status_observations.sql).
-- DDL (thêm cột + thay thân hàm) làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v691_email_tracking_ignore_prefetch') THEN
    RAISE EXCEPTION 'V691 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regprocedure('public.aka_agent_mark_email_open(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)')) <> 'c2a7fb945f665c64b9d1929b46a4c018' THEN
    RAISE EXCEPTION 'V691 preflight: thân public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'V691 preflight: thuộc tính public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF to_regprocedure('public.aka_agent_mark_email_click(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)')) <> '73e94921ea3b83c249e9943a2ec5de69' THEN
    RAISE EXCEPTION 'V691 preflight: thân public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'V691 preflight: thuộc tính public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
  IF to_regclass('public.auto_email_message_trackings') IS NULL THEN
    RAISE EXCEPTION 'V691 preflight: thiếu bảng auto_email_message_trackings';
  END IF;
  IF to_regprocedure('public.aka_agent_email_tracking_stamp_sent_confirmed()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
       AND table_name = 'auto_email_message_trackings' AND column_name = 'sent_confirmed_at') THEN
    RAISE EXCEPTION 'V691 preflight: đã có sent_confirmed_at / hàm trigger, không chạy lại';
  END IF;
END
$preflight$;

CREATE TEMP TABLE v691_acl ON COMMIT DROP AS
SELECT p.proname, p.proacl::text AS acl
FROM pg_proc p
WHERE p.oid IN (to_regprocedure('public.aka_agent_mark_email_open(text,text)'), to_regprocedure('public.aka_agent_mark_email_click(text,text)'));

ALTER TABLE public.auto_email_message_trackings
  ADD COLUMN IF NOT EXISTS prefetch_open_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_prefetch_open_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_prefetch_open_user_agent text,
  ADD COLUMN IF NOT EXISTS prefetch_click_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sent_confirmed_at timestamptz;

COMMENT ON COLUMN public.auto_email_message_trackings.sent_confirmed_at IS
  'V691: giờ DB lúc app báo thư đã gửi (sent_at) hoặc liên kết dòng lịch sử, lần đầu. Do trigger ghi; app không ghi được.';

CREATE FUNCTION public.aka_agent_email_tracking_stamp_sent_confirmed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.sent_confirmed_at IS NULL AND (NEW.sent_at IS NOT NULL OR NEW.campaign_detail_id IS NOT NULL) THEN
    NEW.sent_confirmed_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.aka_agent_email_tracking_stamp_sent_confirmed() FROM PUBLIC;
DO $revoke$
DECLARE r text;
BEGIN
  -- Supabase tự cấp EXECUTE cho anon / authenticated / service_role khi tạo hàm trong public; hàm trigger không cần.
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_email_tracking_stamp_sent_confirmed() FROM %I', r);
    END IF;
  END LOOP;
END
$revoke$;

CREATE TRIGGER trg_aka_agent_email_tracking_sent_confirmed
  BEFORE INSERT OR UPDATE OF sent_at, campaign_detail_id ON public.auto_email_message_trackings
  FOR EACH ROW EXECUTE FUNCTION public.aka_agent_email_tracking_stamp_sent_confirmed();

COMMENT ON COLUMN public.auto_email_message_trackings.prefetch_open_count IS
  'V691: lượt tải ảnh theo dõi bị bỏ qua vì đến ngay khi thư vừa tới (máy chủ thư tự tải), không tính là đã xem.';
COMMENT ON COLUMN public.auto_email_message_trackings.prefetch_click_count IS
  'V691: lượt bấm link bị bỏ qua vì đến ngay khi thư vừa tới (bộ quét link), không tính là đã click.';

CREATE OR REPLACE FUNCTION public.aka_agent_mark_email_open(p_open_token text, p_user_agent text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, message_tracking_id bigint, campaign_detail_id bigint, open_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_message public.auto_email_message_trackings%ROWTYPE;
  v_now timestamptz := now();
  v_user_agent text := NULLIF(left(COALESCE(p_user_agent, ''), 1000), '');
  v_raw_token text := trim(COALESCE(p_open_token, ''));
  v_open_token uuid;
BEGIN
  IF v_raw_token !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN QUERY SELECT false, NULL::bigint, NULL::bigint, 0;
    RETURN;
  END IF;

  v_open_token := v_raw_token::uuid;

  SELECT *
  INTO v_message
  FROM public.auto_email_message_trackings
  WHERE open_token = v_open_token
    AND is_delete = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::bigint, NULL::bigint, 0;
    RETURN;
  END IF;

  -- Thư vừa tới mà ảnh theo dõi đã được tải: máy chủ thư tự tải hoặc quét, không phải người đọc.
  IF (COALESCE(v_message.sent_confirmed_at, v_message.sent_at) IS NULL AND v_message.campaign_detail_id IS NULL)
     OR v_now < COALESCE(v_message.sent_confirmed_at, v_message.sent_at) + interval '60 seconds'
     OR (v_user_agent LIKE '%Chrome/42.0.2311.135%' AND v_user_agent LIKE '%Edge/12.246%')
     OR v_user_agent LIKE '%HeadlessChrome/%' THEN
    UPDATE public.auto_email_message_trackings AS message_tracking
    SET prefetch_open_count = message_tracking.prefetch_open_count + 1,
        last_prefetch_open_at = v_now,
        last_prefetch_open_user_agent = v_user_agent,
        updated_at = v_now
    WHERE message_tracking.id = v_message.id;
    RETURN QUERY SELECT true, v_message.id, v_message.campaign_detail_id, v_message.open_count;
    RETURN;
  END IF;

  UPDATE public.auto_email_message_trackings AS message_tracking
  SET open_count = message_tracking.open_count + 1,
      first_opened_at = COALESCE(message_tracking.first_opened_at, v_now),
      last_opened_at = v_now,
      last_open_user_agent = v_user_agent,
      updated_at = v_now
  WHERE message_tracking.id = v_message.id
  RETURNING message_tracking.* INTO v_message;

  IF v_message.campaign_detail_id IS NOT NULL THEN
    -- Policy-managed results keep their original main result, log, quota and
    -- report group. A later real observation only changes the secondary ID.
    UPDATE public.auto_campaign_details d
    SET sub_status_id=s.id
    FROM public.auto_status s
    WHERE d.id=v_message.campaign_detail_id AND d.action_code='email_send'
      AND d.status_id IS NOT NULL AND d.policy_snapshot->>'operationState'='committed' AND NOT d.is_delete
      AND s.code='campaign_detail_viewed' AND s.component_type='campaign_detail'
      AND d.sub_status_id IS DISTINCT FROM s.id
      AND NOT EXISTS (SELECT 1 FROM public.auto_status old WHERE old.id=d.sub_status_id AND old.code='campaign_detail_clicked');
    UPDATE public.auto_campaign_details
    SET status = 'đã xem'
    WHERE id = v_message.campaign_detail_id
      AND action_code = 'email_send'
      AND status = 'thành công'
      AND status_id IS NULL
      AND is_delete = false;
  END IF;

  RETURN QUERY SELECT true, v_message.id, v_message.campaign_detail_id, v_message.open_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.aka_agent_mark_email_click(p_click_token text, p_user_agent text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, message_tracking_id bigint, link_tracking_id bigint, original_url text, click_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_link public.auto_email_link_trackings%ROWTYPE;
  v_message public.auto_email_message_trackings%ROWTYPE;
  v_now timestamptz := now();
  v_user_agent text := NULLIF(left(COALESCE(p_user_agent, ''), 1000), '');
  v_raw_token text := trim(COALESCE(p_click_token, ''));
  v_click_token uuid;
BEGIN
  IF v_raw_token !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN QUERY SELECT false, NULL::bigint, NULL::bigint, NULL::text, 0;
    RETURN;
  END IF;

  v_click_token := v_raw_token::uuid;

  SELECT *
  INTO v_link
  FROM public.auto_email_link_trackings
  WHERE click_token = v_click_token
    AND is_delete = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::bigint, NULL::bigint, NULL::text, 0;
    RETURN;
  END IF;

  SELECT *
  INTO v_message
  FROM public.auto_email_message_trackings
  WHERE id = v_link.message_tracking_id
    AND is_delete = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::bigint, v_link.id, NULL::text, 0;
    RETURN;
  END IF;

  -- Link bị mở ngay khi thư vừa tới: bộ quét link của máy chủ thư. Vẫn chuyển hướng, không ghi "đã click".
  IF (COALESCE(v_message.sent_confirmed_at, v_message.sent_at) IS NULL AND v_message.campaign_detail_id IS NULL)
     OR v_now < COALESCE(v_message.sent_confirmed_at, v_message.sent_at) + interval '60 seconds'
     OR (v_user_agent LIKE '%Chrome/42.0.2311.135%' AND v_user_agent LIKE '%Edge/12.246%')
     OR v_user_agent LIKE '%HeadlessChrome/%' THEN
    UPDATE public.auto_email_message_trackings AS message_tracking
    SET prefetch_click_count = message_tracking.prefetch_click_count + 1,
        updated_at = v_now
    WHERE message_tracking.id = v_message.id;
    RETURN QUERY SELECT true, v_message.id, v_link.id, v_link.original_url, v_link.click_count;
    RETURN;
  END IF;

  UPDATE public.auto_email_link_trackings AS link_tracking
  SET click_count = link_tracking.click_count + 1,
      first_clicked_at = COALESCE(link_tracking.first_clicked_at, v_now),
      last_clicked_at = v_now,
      last_click_user_agent = v_user_agent,
      updated_at = v_now
  WHERE link_tracking.id = v_link.id
  RETURNING link_tracking.* INTO v_link;

  UPDATE public.auto_email_message_trackings AS message_tracking
  SET click_count = message_tracking.click_count + 1,
      first_clicked_at = COALESCE(message_tracking.first_clicked_at, v_now),
      last_clicked_at = v_now,
      first_opened_at = COALESCE(message_tracking.first_opened_at, v_now),
      last_opened_at = COALESCE(message_tracking.last_opened_at, v_now),
      open_count = GREATEST(message_tracking.open_count, 1),
      last_click_user_agent = v_user_agent,
      updated_at = v_now
  WHERE message_tracking.id = v_message.id
  RETURNING message_tracking.* INTO v_message;

  IF v_message.campaign_detail_id IS NOT NULL THEN
    -- Policy-managed results keep their original main result, log, quota and
    -- report group. A later real observation only changes the secondary ID.
    UPDATE public.auto_campaign_details d
    SET sub_status_id=s.id
    FROM public.auto_status s
    WHERE d.id=v_message.campaign_detail_id AND d.action_code='email_send'
      AND d.status_id IS NOT NULL AND d.policy_snapshot->>'operationState'='committed' AND NOT d.is_delete
      AND s.code='campaign_detail_clicked' AND s.component_type='campaign_detail'
      AND d.sub_status_id IS DISTINCT FROM s.id
      ;
    UPDATE public.auto_campaign_details
    SET status = 'đã click'
    WHERE id = v_message.campaign_detail_id
      AND action_code = 'email_send'
      AND status IN ('thành công', 'đã xem')
      AND status_id IS NULL
      AND is_delete = false;
  END IF;

  RETURN QUERY SELECT true, v_message.id, v_link.id, v_link.original_url, v_link.click_count;
END;
$function$;

DO $postflight$
BEGIN
  IF to_regprocedure('public.aka_agent_mark_email_open(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)')) <> 'f0d753d0da404f5d72700f66ad4fbdca' THEN
    RAISE EXCEPTION 'V691 postflight: thân public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'V691 postflight: thuộc tính public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF to_regprocedure('public.aka_agent_mark_email_click(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)')) <> 'f5f99afd81ec96286aa2b04959cc6ad2' THEN
    RAISE EXCEPTION 'V691 postflight: thân public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'V691 postflight: thuộc tính public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
  IF EXISTS (
    SELECT 1 FROM v691_acl a JOIN pg_proc p ON p.proname = a.proname AND p.pronamespace = 'public'::regnamespace
    WHERE p.proacl::text IS DISTINCT FROM a.acl
  ) THEN
    RAISE EXCEPTION 'V691 postflight: quyền EXECUTE của hàm bị đổi';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_aka_agent_email_tracking_sent_confirmed'
    AND tgrelid = 'public.auto_email_message_trackings'::regclass) THEN
    RAISE EXCEPTION 'V691 postflight: thiếu trigger sent_confirmed_at';
  END IF;
  IF (SELECT proacl::text FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_email_tracking_stamp_sent_confirmed()'))
     IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'V691 postflight: quyền hàm trigger khác {postgres=X/postgres}';
  END IF;
END
$postflight$;

COMMIT;
