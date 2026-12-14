-- rollback_v787_campaign_phone_reuse_uid_setting: bỏ công tắc campaign.phone_reuse_uid của V787. Chỉ xoá khi dòng còn đúng giá trị V787 đặt
-- (tắt); ai đã bật (orgs / all) thì dừng, đặt lại {"mode":"off","organizationIds":[]} rồi mới gỡ. Thiếu dòng = tắt, nên gỡ xong mọi bản app
-- chạy Nhắn tin theo SĐT như cũ (luôn tra số). Chỉ dữ liệu.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $rb$
DECLARE
  v_value jsonb;
BEGIN
  SELECT value::jsonb INTO v_value FROM public.auto_system_settings WHERE key = 'campaign.phone_reuse_uid';
  IF v_value IS NULL THEN
    RAISE NOTICE 'V787 gỡ: không có dòng campaign.phone_reuse_uid, không làm gì';
    RETURN;
  END IF;
  IF v_value IS DISTINCT FROM '{"mode":"off","organizationIds":[]}'::jsonb THEN
    RAISE EXCEPTION 'V787 gỡ: công tắc đang là %, đặt lại {"mode":"off","organizationIds":[]} trước khi gỡ', v_value;
  END IF;
  DELETE FROM public.auto_system_settings WHERE key = 'campaign.phone_reuse_uid';
END
$rb$;

COMMIT;
