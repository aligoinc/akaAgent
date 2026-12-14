-- Gỡ V782: còn nơi áp dụng kênh tiktok_dm thì dừng (tắt bằng công tắc). Trả ba hàm về bản V692, bỏ công tắc kênh, block, element.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_keyword_bot_targets WHERE channel = 'tiktok_dm') THEN
    RAISE EXCEPTION 'Gỡ v782: còn tài khoản TikTok trong bot; tắt bằng công tắc (audience off) thay vì gỡ';
  END IF;
END
$pre$;
ALTER TABLE public.auto_keyword_bot_targets DROP CONSTRAINT auto_keyword_bot_targets_channel_check;
ALTER TABLE public.auto_keyword_bot_targets ADD CONSTRAINT auto_keyword_bot_targets_channel_check CHECK (channel IN ('facebook_messenger'));
CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_channels(p_organization_id bigint, p_staff_id bigint)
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
CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_owned_account(p_staff_id bigint, p_organization_id bigint, p_account_id bigint, p_channel text)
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
CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_error_message(p_code text)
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
UPDATE public.auto_system_settings s SET value = (s.value::jsonb #- '{channels,tiktok_dm}')::text WHERE s.key = 'keyword_bot';
DELETE FROM public.auto_blocks WHERE name IN ('[bot] tiktok_dm_listen', '[bot] tiktok_dm_reply');
DELETE FROM public.auto_elements WHERE name IN ('TiktokDmTextbox', 'TiktokDmAcceptButton', 'TiktokDmMediaButton', 'TiktokDmMediaSendButton', 'TiktokDmBlockedNotice', 'TiktokDmSuspendedNotice', 'TiktokDmCannotMessageNotice');
COMMIT;
