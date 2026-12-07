-- migration_v730_facebook_page_inbox_conversation_xpath: element FbPageInboxConversationResult (bấm mở hội thoại sau khi chọn kết quả tìm ở inbox Page).
-- Kiểm trên Business Inbox thật 07/12/2026: chọn kết quả tìm xong, Facebook đặt mục hội thoại trong data-pagelet GenericBizInboxThreadListViewBody;
-- XPath V67 (uiScrollableAreaContent) khớp 0 phần tử nên block "[engine] fb_send_page_inbox_message" (2885) không mở được hội thoại, header vẫn là khách
-- trước, ra wrong_conversation "Không tìm thấy đúng khách hàng trong inbox page". Cùng sửa với akaBizFacebook (PR aligoinc/akaBizFacebook#96, bản 7.4).
--   * XPath mới = nhánh GenericBizInboxThreadListViewBody | XPath V67 (giữ cho giao diện cũ). Hợp XPath trả theo thứ tự tài liệu: giao diện cũ có ô kết quả
--     uiScrollableAreaContent ở phần đầu danh sách (GenericBizInboxThreadListViewHeader) nên vẫn đứng trước.
--   * Chỉ dữ liệu 1 dòng auto_elements theo name (khoá duy nhất); không đổi block / workflow / RPC / schema / ACL, không nạp lại schema PostgREST.
--   * Chạy khi xpath live đúng bản V67; đã đúng bản đích thì không đổi gì; khác cả hai thì dừng (có người đã sửa ở màn Element, đối chiếu trước).
-- Gỡ: rollback_v730_facebook_page_inbox_conversation_xpath.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

DO $v730$
DECLARE
  v_old constant text := $x$//*[@class='uiScrollableAreaContent']//*[@role='presentation']$x$;
  v_new constant text := $x$//*[@data-pagelet='GenericBizInboxThreadListViewBody']//*[@role='presentation']|//*[@class='uiScrollableAreaContent']//*[@role='presentation']$x$;
  v_id bigint;
  v_xpath text;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v730_%') THEN
    RAISE EXCEPTION 'V730: sổ migration đã có migration_v730_%%, không chạy lại';
  END IF;
  IF (SELECT count(*) FROM public.auto_elements WHERE name = 'FbPageInboxConversationResult') <> 1 THEN
    RAISE EXCEPTION 'V730: thiếu hoặc trùng element FbPageInboxConversationResult';
  END IF;
  SELECT id, xpath INTO v_id, v_xpath
  FROM public.auto_elements WHERE name = 'FbPageInboxConversationResult' FOR UPDATE;

  IF v_xpath = v_new THEN
    RAISE NOTICE 'V730: FbPageInboxConversationResult đã đúng bản V730, không đổi';
  ELSIF v_xpath = v_old THEN
    UPDATE public.auto_elements SET xpath = v_new, updated_at = now() WHERE id = v_id AND xpath = v_old;
  ELSE
    RAISE EXCEPTION 'V730: FbPageInboxConversationResult khác bản V67 (đã có người sửa), dừng để đối chiếu';
  END IF;

  IF (SELECT xpath FROM public.auto_elements WHERE id = v_id) IS DISTINCT FROM v_new THEN
    RAISE EXCEPTION 'V730 postflight: xpath FbPageInboxConversationResult chưa đúng bản V730';
  END IF;
END $v730$;

COMMIT;
