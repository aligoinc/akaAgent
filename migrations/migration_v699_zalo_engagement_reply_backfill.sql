-- V699: sửa lùi "Đã phản hồi" của theo dõi tương tác Zalo bị tính từ tin hệ thống (thẻ "… đã đồng ý kết bạn", tin xoá / thu hồi).
--
-- Bối cảnh (đo chỉ đọc 01/12/2026, docs akaAgentWebApp AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 3.2, 6.1): bộ đọc sự kiện
-- normalizeEngagementEvent coi mọi tin của người nhận là phản hồi, kể cả thẻ hệ thống "chat.ecard". Bộ đọc đã sửa ở code
-- (src/shared/zaloCampaignEngagement.ts isZaloNonReplyMessage). Migration này chỉ sửa dữ liệu đã ghi:
--   * Chỉ tổ chức có Chat (đọc được loại tin thật ở chat_zalo_message). Tổ chức không Chat KHÔNG sửa: điều kiện "trả lời trùng
--     giờ đồng ý kết bạn" sai 79% trên tổ chức có Chat (358 / 454 lượt trùng giờ là tin thật), vượt ngưỡng 5% anh chốt.
--   * Lượt mà tin đầu tiên người nhận gửi sau tin chiến dịch là chat.ecard / chat.delete / chat.undo, hoặc tin hệ thống Chat
--     "Bạn vừa kết bạn với …" (message_type webchat, media_action msginfo.actionlist; bổ sung 02/12/2026 khi kiểm thử dữ liệu thật:
--     403 / 1.385 "câu trả lời đầu tiên" trong 20 ngày): responded_at đổi thành giờ tin thật đầu tiên trong hạn theo dõi, không có
--     thì NULL. Lúc viết (chỉ ba loại đầu): 131 lượt (115 thành NULL, 16 dời giờ).
--   * Giữ bản lưu private.auto_zalo_engagement_reply_fix_v699 (giá trị cũ) để hoàn tác; bảng tự xoá 23:00 VN 31/12/2026.
-- Trigger trg_auto_journey_late_engagement chỉ chạy khi responded_at từ NULL thành có giá trị: migration này không kích nó.
-- Chỉ dữ liệu + một bảng private; không đổi hàm, không nạp lại schema PostgREST.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '110s';

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v699_%') THEN
    RAISE EXCEPTION 'V699 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regclass('public.auto_campaign_detail_zalo_engagement') IS NULL OR to_regclass('public.chat_zalo_message') IS NULL
     OR to_regclass('public.chat_zalo_account_conversation') IS NULL OR to_regclass('public.chat_zalo_conversation') IS NULL THEN
    RAISE EXCEPTION 'V699: thiếu bảng theo dõi tương tác hoặc bảng Chat';
  END IF;
END
$pre$;

CREATE TABLE IF NOT EXISTS private.auto_zalo_engagement_reply_fix_v699 (
  campaign_detail_id bigint PRIMARY KEY,
  old_responded_at timestamptz NOT NULL,
  new_responded_at timestamptz,
  fixed_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.auto_zalo_engagement_reply_fix_v699 FROM PUBLIC;
COMMENT ON TABLE private.auto_zalo_engagement_reply_fix_v699 IS
  'V699: giá trị responded_at cũ của các lượt bị tính "Đã phản hồi" từ tin hệ thống Zalo. Hoàn tác: rollback_v699.';

INSERT INTO private.auto_zalo_engagement_reply_fix_v699 (campaign_detail_id, old_responded_at, new_responded_at)
WITH ao AS MATERIALIZED (
  SELECT DISTINCT ON (o.auto_account_id, o.organization_id) o.auto_account_id, o.organization_id, o.chat_zalo_account_id
  FROM public.chat_zalo_account_organization o WHERE o.auto_account_id IS NOT NULL
  ORDER BY o.auto_account_id, o.organization_id, o.id DESC
), e AS MATERIALIZED (
  SELECT e.campaign_detail_id, e.organization_id, e.account_id, e.target_zalo_uid, e.sent_at, e.responded_at, e.tracking_until, ao.chat_zalo_account_id
  FROM public.auto_campaign_detail_zalo_engagement e
  JOIN ao ON ao.auto_account_id = e.account_id AND ao.organization_id = e.organization_id
  WHERE e.responded_at IS NOT NULL AND e.action_type = 'message'
), conv AS MATERIALIZED (
  SELECT e.*, c.id AS conversation_id
  FROM e
  CROSS JOIN LATERAL (SELECT cac.id FROM public.chat_zalo_account_conversation cac
    WHERE cac.chat_zalo_account_id = e.chat_zalo_account_id AND cac.zalo_id = e.target_zalo_uid AND cac.conversation_type <> 'group' LIMIT 1) cac
  CROSS JOIN LATERAL (SELECT c.id FROM public.chat_zalo_conversation c
    WHERE c.organization_id = e.organization_id AND c.chat_zalo_account_conversation_id = cac.id LIMIT 1) c
), first_in AS MATERIALIZED (
  SELECT v.*, f.message_type
  FROM conv v
  CROSS JOIN LATERAL (SELECT m.message_type, m.media_action FROM public.chat_zalo_message m
    WHERE m.organization_id = v.organization_id AND m.chat_zalo_conversation_id = v.conversation_id
      AND m.zalo_sent_at >= v.sent_at AND m.zalo_sent_at <= v.responded_at + interval '60 seconds' AND NOT m.is_self
    ORDER BY m.zalo_sent_at ASC, m.id ASC LIMIT 1) f
  WHERE f.message_type IN ('chat.ecard', 'chat.delete', 'chat.undo') OR coalesce(f.media_action, '') = 'msginfo.actionlist'
)
SELECT fi.campaign_detail_id, fi.responded_at AS old_responded_at, r.zalo_sent_at AS new_responded_at
FROM first_in fi
LEFT JOIN LATERAL (SELECT m.zalo_sent_at FROM public.chat_zalo_message m
  WHERE m.organization_id = fi.organization_id AND m.chat_zalo_conversation_id = fi.conversation_id
    AND m.zalo_sent_at > fi.responded_at AND m.zalo_sent_at <= fi.tracking_until AND NOT m.is_self
    AND m.message_type NOT IN ('chat.ecard', 'chat.delete', 'chat.undo') AND coalesce(m.media_action, '') <> 'msginfo.actionlist'
  ORDER BY m.zalo_sent_at ASC, m.id ASC LIMIT 1) r ON true
ON CONFLICT (campaign_detail_id) DO NOTHING;

UPDATE public.auto_campaign_detail_zalo_engagement e
SET responded_at = b.new_responded_at, updated_at = now()
FROM private.auto_zalo_engagement_reply_fix_v699 b
WHERE e.campaign_detail_id = b.campaign_detail_id AND e.responded_at = b.old_responded_at;

DO $post$
DECLARE v_backup bigint; v_left bigint;
BEGIN
  SELECT count(*) INTO v_backup FROM private.auto_zalo_engagement_reply_fix_v699;
  SELECT count(*) INTO v_left FROM private.auto_zalo_engagement_reply_fix_v699 b
    JOIN public.auto_campaign_detail_zalo_engagement e USING (campaign_detail_id)
    WHERE e.responded_at IS DISTINCT FROM b.new_responded_at AND e.responded_at = b.old_responded_at;
  IF v_left > 0 THEN RAISE EXCEPTION 'V699: còn % lượt chưa sửa', v_left; END IF;
  RAISE NOTICE 'V699: đã sửa % lượt', v_backup;
END
$post$;

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-v699-backup-drop') THEN
      PERFORM cron.schedule('aka-agent-v699-backup-drop', '0 16 31 12 *',
        'DROP TABLE IF EXISTS private.auto_zalo_engagement_reply_fix_v699; SELECT cron.unschedule(''aka-agent-v699-backup-drop'');');
    END IF;
  END IF;
END
$cron$;

COMMIT;
