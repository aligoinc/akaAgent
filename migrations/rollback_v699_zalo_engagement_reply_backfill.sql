-- Gỡ V699: trả responded_at về giá trị cũ từ bản lưu (chỉ các lượt chưa bị ghi đè sau đó). Không xoá dòng sổ migration.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $chk$ BEGIN
  IF to_regclass('private.auto_zalo_engagement_reply_fix_v699') IS NULL THEN RAISE EXCEPTION 'Không còn bản lưu V699'; END IF;
END $chk$;
UPDATE public.auto_campaign_detail_zalo_engagement e
SET responded_at = b.old_responded_at, updated_at = now()
FROM private.auto_zalo_engagement_reply_fix_v699 b
WHERE e.campaign_detail_id = b.campaign_detail_id AND e.responded_at IS NOT DISTINCT FROM b.new_responded_at;
COMMIT;
