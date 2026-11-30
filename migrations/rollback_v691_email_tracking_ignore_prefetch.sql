-- Gỡ V691: trả hai hàm về thân V368, bỏ trigger sent_confirmed_at, bỏ các cột prefetch_* / sent_confirmed_at.
-- Sinh bằng: node scripts/build-v691-sql.cjs

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $preflight$
BEGIN
  IF to_regprocedure('public.aka_agent_mark_email_open(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)')) <> 'f0d753d0da404f5d72700f66ad4fbdca' THEN
    RAISE EXCEPTION 'Gỡ V691 preflight: thân public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V691 preflight: thuộc tính public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF to_regprocedure('public.aka_agent_mark_email_click(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)')) <> 'f5f99afd81ec96286aa2b04959cc6ad2' THEN
    RAISE EXCEPTION 'Gỡ V691 preflight: thân public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V691 preflight: thuộc tính public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
END
$preflight$;

CREATE TEMP TABLE v691_acl ON COMMIT DROP AS
SELECT p.proname, p.proacl::text AS acl
FROM pg_proc p
WHERE p.oid IN (to_regprocedure('public.aka_agent_mark_email_open(text,text)'), to_regprocedure('public.aka_agent_mark_email_click(text,text)'));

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

DROP TRIGGER IF EXISTS trg_aka_agent_email_tracking_sent_confirmed ON public.auto_email_message_trackings;
DROP FUNCTION IF EXISTS public.aka_agent_email_tracking_stamp_sent_confirmed();
ALTER TABLE public.auto_email_message_trackings
  DROP COLUMN IF EXISTS sent_confirmed_at,
  DROP COLUMN IF EXISTS prefetch_open_count,
  DROP COLUMN IF EXISTS last_prefetch_open_at,
  DROP COLUMN IF EXISTS last_prefetch_open_user_agent,
  DROP COLUMN IF EXISTS prefetch_click_count;

DO $postflight$
BEGIN
  IF to_regprocedure('public.aka_agent_mark_email_open(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)')) <> 'c2a7fb945f665c64b9d1929b46a4c018' THEN
    RAISE EXCEPTION 'Gỡ V691 postflight: thân public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_open(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V691 postflight: thuộc tính public.aka_agent_mark_email_open(text,text) khác bản đã kiểm';
  END IF;
  IF to_regprocedure('public.aka_agent_mark_email_click(text,text)') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)')) <> '73e94921ea3b83c249e9943a2ec5de69' THEN
    RAISE EXCEPTION 'Gỡ V691 postflight: thân public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_mark_email_click(text,text)'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V691 postflight: thuộc tính public.aka_agent_mark_email_click(text,text) khác bản đã kiểm';
  END IF;
  IF EXISTS (
    SELECT 1 FROM v691_acl a JOIN pg_proc p ON p.proname = a.proname AND p.pronamespace = 'public'::regnamespace
    WHERE p.proacl::text IS DISTINCT FROM a.acl
  ) THEN
    RAISE EXCEPTION 'Gỡ V691 postflight: quyền EXECUTE của hàm bị đổi';
  END IF;
END
$postflight$;

DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v691_email_tracking_ignore_prefetch';

COMMIT;
