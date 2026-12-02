-- Gỡ V693: xoá 2 block và 4 element của Bot từ khoá (không block / workflow nào khác dùng). Bot trên máy đang mở báo "Không mở được Messenger".
BEGIN;
SET LOCAL lock_timeout = '3s';
DELETE FROM public.auto_blocks WHERE name IN ('[bot] fb_messenger_listen', '[bot] fb_messenger_reply');
DELETE FROM public.auto_elements WHERE name IN ('FbMessengerAcceptRequestButton', 'FbMessengerRestoreDialogClose', 'FbMessengerRestoreDialogSkip', 'FbMessengerWaitingLimitNotice');
COMMIT;
