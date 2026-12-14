-- Gỡ riêng V783 khi cần, giữ nguyên lịch sử triển khai.
-- XPath cũ có thể mở nhầm "Chia sẻ lên nhóm".
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL timezone = 'UTC';

DO $undo783$
DECLARE
  old_xpath constant text := $x$//*[@role='button' and (contains(.,'Next') or contains(.,'Tiếp'))]$x$;
  new_xpath constant text := $x$//*[@role='button' and (normalize-space(.)='Tiếp' or normalize-space(.)='Tiếp theo' or normalize-space(.)='Next')]$x$;
  elem public.auto_elements%ROWTYPE;
BEGIN
  SELECT * INTO STRICT elem FROM public.auto_elements
   WHERE name = 'FbComposerNextButton' OR id = 1546 FOR UPDATE;
  IF md5((to_jsonb(elem) - 'xpath' - 'updated_at')::text) <> '0882649b0035683bb61847f6efaf9913' THEN
    RAISE EXCEPTION 'Gỡ V783: metadata đã thay đổi';
  END IF;
  IF elem.xpath = old_xpath THEN
    RETURN;
  END IF;
  IF elem.xpath IS DISTINCT FROM new_xpath THEN
    RAISE EXCEPTION 'Gỡ V783: XPath đã thay đổi';
  END IF;
  UPDATE public.auto_elements SET xpath = old_xpath, updated_at = now()
   WHERE id = elem.id AND xpath = new_xpath;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.auto_elements e WHERE e.id = elem.id AND e.xpath = old_xpath
      AND (to_jsonb(e) - 'xpath' - 'updated_at') = (to_jsonb(elem) - 'xpath' - 'updated_at')
  ) THEN
    RAISE EXCEPTION 'Gỡ V783: hậu kiểm thất bại';
  END IF;
END $undo783$;

COMMIT;
