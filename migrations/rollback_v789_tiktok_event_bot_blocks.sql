-- Gỡ V789: xoá block "[bot] tiktok_comment_reply". Bot sự kiện TikTok trên máy đang chạy báo "Không đọc được block" và không trả lời.
BEGIN;
SET LOCAL lock_timeout = '3s';
DELETE FROM public.auto_blocks WHERE name IN ('[bot] tiktok_comment_reply');
COMMIT;
