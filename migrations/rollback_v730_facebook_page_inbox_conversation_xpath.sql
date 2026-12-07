-- Gỡ migration_v730_facebook_page_inbox_conversation_xpath: trả element FbPageInboxConversationResult về XPath V67 (uiScrollableAreaContent).
-- Chỉ chạy khi xpath live đúng bản V730; đã là bản V67 thì không đổi gì; khác cả hai (có người sửa sau V730) thì dừng.
-- Không đổi block / workflow / RPC / schema / ACL, không nạp lại schema PostgREST. Dòng sổ migration_v730_* (nếu có) xoá riêng theo quy trình gỡ.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

DO $rollback_v730$
DECLARE
  v_old constant text := $x$//*[@class='uiScrollableAreaContent']//*[@role='presentation']$x$;
  v_new constant text := $x$//*[@data-pagelet='GenericBizInboxThreadListViewBody']//*[@role='presentation']|//*[@class='uiScrollableAreaContent']//*[@role='presentation']$x$;
  v_id bigint;
  v_xpath text;
BEGIN
  IF (SELECT count(*) FROM public.auto_elements WHERE name = 'FbPageInboxConversationResult') <> 1 THEN
    RAISE EXCEPTION 'Gỡ V730: thiếu hoặc trùng element FbPageInboxConversationResult';
  END IF;
  SELECT id, xpath INTO v_id, v_xpath
  FROM public.auto_elements WHERE name = 'FbPageInboxConversationResult' FOR UPDATE;

  IF v_xpath = v_old THEN
    RAISE NOTICE 'Gỡ V730: FbPageInboxConversationResult đã là bản V67, không đổi';
  ELSIF v_xpath = v_new THEN
    UPDATE public.auto_elements SET xpath = v_old, updated_at = now() WHERE id = v_id AND xpath = v_new;
  ELSE
    RAISE EXCEPTION 'Gỡ V730: FbPageInboxConversationResult khác bản V730 (đã có người sửa sau V730), dừng để đối chiếu';
  END IF;

  IF (SELECT xpath FROM public.auto_elements WHERE id = v_id) IS DISTINCT FROM v_old THEN
    RAISE EXCEPTION 'Gỡ V730 postflight: xpath FbPageInboxConversationResult chưa về bản V67';
  END IF;
END $rollback_v730$;

COMMIT;
