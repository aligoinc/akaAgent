-- V783: Chỉ nút Tiếp, Tiếp theo, Next. Tránh bấm dòng "Chia sẻ lên nhóm"
-- có mô tả "Tiếp cận nhiều người hơn..." trên trang tạo bài.
-- Dữ liệu duy nhất: FbComposerNextButton. Không đổi bước bấm Đăng.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL timezone = 'UTC';

DO $v783$
DECLARE
  old_xpath constant text := $x$//*[@role='button' and (contains(.,'Next') or contains(.,'Tiếp'))]$x$;
  new_xpath constant text := $x$//*[@role='button' and (normalize-space(.)='Tiếp' or normalize-space(.)='Tiếp theo' or normalize-space(.)='Next')]$x$;
  elem public.auto_elements%ROWTYPE;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name ~ '(^|_)v783(_|$)') THEN
    RAISE EXCEPTION 'V783: đã có phiên bản này trong sổ migration';
  END IF;
  SELECT * INTO STRICT elem FROM public.auto_elements
   WHERE name = 'FbComposerNextButton' OR id = 1546 FOR UPDATE;
  IF md5((to_jsonb(elem) - 'xpath' - 'updated_at')::text) <> '0882649b0035683bb61847f6efaf9913' THEN
    RAISE EXCEPTION 'V783: metadata FbComposerNextButton đã thay đổi';
  END IF;
  IF elem.xpath = new_xpath THEN
    RETURN;
  END IF;
  IF elem.xpath IS DISTINCT FROM old_xpath OR md5(to_jsonb(elem)::text) <> '8a1d7a84fca400e87b1e527b9005367a' THEN
    RAISE EXCEPTION 'V783: FbComposerNextButton khác bản đã đối chiếu';
  END IF;
  UPDATE public.auto_elements SET xpath = new_xpath, updated_at = now()
   WHERE id = elem.id AND xpath = old_xpath;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.auto_elements e WHERE e.id = elem.id AND e.xpath = new_xpath
      AND (to_jsonb(e) - 'xpath' - 'updated_at') = (to_jsonb(elem) - 'xpath' - 'updated_at')
  ) THEN
    RAISE EXCEPTION 'V783: hậu kiểm FbComposerNextButton thất bại';
  END IF;
END $v783$;

COMMIT;
