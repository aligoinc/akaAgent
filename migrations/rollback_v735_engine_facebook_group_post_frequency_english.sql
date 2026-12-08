-- Gỡ migration_v735_engine_facebook_group_post_frequency_english: trả XPath và mô tả element GroupPostFrequencyLimitNotice về bản trước V735 (chỉ câu tiếng Việt). Chỉ chạy khi element đang đúng bản
-- V735 (đã ai sửa sau V735 thì dừng, không ghi đè). Sinh bằng scripts/build-v735-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostFrequencyLimitNotice' AND md5(xpath) = 'dddb59c074c390f10c88c8e33acbfe92') THEN
    RAISE EXCEPTION 'Gỡ V735: element GroupPostFrequencyLimitNotice khác bản V735 (md5 XPath dddb59c074c390f10c88c8e33acbfe92)';
  END IF;
END $pre$;

UPDATE public.auto_elements
   SET xpath = '//*[@role=''dialog'' or self::form]//text()[contains(., ''giới hạn tần suất bạn đăng bài'')][not(ancestor::*[@contenteditable=''true''])]/..',
       description = 'V673: chữ đỏ Facebook ghi trong hộp Tạo bài viết khi giới hạn tần suất đăng bài (FB02); block 2871 dò trong lúc chờ form đóng. Chỉ trong hộp, bỏ ô soạn; GroupPostFrequencyLimitError (cả trang) vẫn dùng khi hết giờ. Thêm bản tiếng Anh bằng | khi có mẫu.',
       updated_at = now()
 WHERE name = 'GroupPostFrequencyLimitNotice' AND md5(xpath) = 'dddb59c074c390f10c88c8e33acbfe92';

DO $post$
BEGIN
  IF (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'GroupPostFrequencyLimitNotice') IS DISTINCT FROM '8826e8339e483da28ba74ce958bfbef3' THEN
    RAISE EXCEPTION 'Gỡ V735 postflight: XPath element GroupPostFrequencyLimitNotice không về md5 8826e8339e483da28ba74ce958bfbef3';
  END IF;
END $post$;
COMMIT;
