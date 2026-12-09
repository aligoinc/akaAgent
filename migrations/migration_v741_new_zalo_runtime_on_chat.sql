-- V741: tổ chức được bật Chat thì tự bật cờ org_organization.use_new_zalo_runtime (09/12/2026).
-- Anh chốt 09/12 ("Chỉ viết trigger"): sau khi bật tay cờ cho 703 và 1783 (hai tổ chức có Chat cuối cùng còn chạy bộ cũ
-- trên Fly), chặn việc bị sót lại bằng trigger, không bật cờ hàng loạt cho tổ chức chưa có Chat.
--
-- Vì sao: Fly chỉ chạy engine v2 cho tổ chức bật cờ (aka_agent_engine_enabled_orgs_v1 và bước nhận lượt của engine).
-- Tổ chức đi đường Chat (gói 16/18 có is_chat_sync còn hạn, hoặc tách quyền app = có gói 5) thì tài khoản Zalo Server
-- chạy trên Fly; nếu cờ còn tắt, worker Fly chạy bộ cũ. Trigger V528 chỉ bật cờ cho tổ chức TẠO MỚI; 1.502 tổ chức cũ
-- đang tắt cờ (09/12) được bật Chat sau này sẽ lại chạy bộ cũ. Không bật cờ hàng loạt được: tổ chức chưa có Chat mà bật
-- cờ thì tài khoản Server đang sống trên VPS bị chép phiên sang Fly (V497), anh đã chốt 14/11 không làm vậy.
--
-- Làm gì:
--   1. Hàm trigger private.aka_agent_org_new_zalo_runtime_on_chat(): sau mỗi lần thêm / sửa dòng gói có thể đưa tổ
--      chức sang đường Chat (gói 5, hoặc gói 16/18 có is_chat_sync), nếu tổ chức THỰC SỰ đang đi đường Chat theo đúng
--      luật định tuyến (aka_agent_app_access_separate hoặc aka_agent_app_access_chat_runtime(org, false), hai nhánh đầu
--      của aka_agent_app_access_chat_organizations mà App Server dùng để thả tổ chức) thì bật cờ. Gói Chat đã hết hạn
--      hay bị xoá thì không bật (tổ chức khi đó vẫn chạy trên VPS, bật cờ sẽ chép phiên sang Fly).
--      Tổ chức đã đi đường Chat thì VPS đã thả nó, nên bật cờ không chép phiên đang sống nào.
--   2. Trigger trg_zz_new_zalo_runtime_on_chat (AFTER INSERT / UPDATE OF product_id, is_chat_sync, is_deleted,
--      expiration_date) trên org_organization_product.
--   3. Bật bù cho tổ chức đang tắt cờ mà đang đi đường Chat (đọc chỉ đọc 09/12: 5 tổ chức tách quyền 1667, 1909, 1920,
--      1963, 1989, không tổ chức nào có chiến dịch Zalo Server chạy trong 7 ngày).
-- Không đổi gì khi Chat bị tắt / hết hạn: cờ đã bật giữ nguyên (tài khoản Server ở lại Fly, như tổ chức tạo mới).
-- Chưa phủ: tổ chức thành tách quyền vì private.app_access_policy_enabled() chuyển từ false sang true (hiện luôn true).
--
-- Bật cờ một tổ chức chạy các trigger của org_organization (khoá đồng bộ đơn hàng, trg_sync_organization_orders); cờ
-- không nằm trong bản chiếu đơn hàng nên không ghi đơn nào (đo 11/11: 692 dòng 2,6 giây).
-- Tạo hàm + trigger làm PostgREST nạp lại schema và cần khoá SHARE ROW EXCLUSIVE ngắn trên org_organization_product:
-- apply ngoài giờ làm việc. Gỡ: rollback_v741_new_zalo_runtime_on_chat.sql (không tắt lại cờ đã bật).
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_md5 text;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v741_%') THEN
      RAISE EXCEPTION 'V741 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regprocedure('private.aka_agent_org_new_zalo_runtime_on_chat()') IS NOT NULL THEN
    RAISE EXCEPTION 'V741: hàm private.aka_agent_org_new_zalo_runtime_on_chat() đã có';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.org_organization_product'::regclass
              AND tgname = 'trg_zz_new_zalo_runtime_on_chat') THEN
    RAISE EXCEPTION 'V741: trigger trg_zz_new_zalo_runtime_on_chat đã có';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.org_organization'::regclass
                  AND attname = 'use_new_zalo_runtime' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'V741: thiếu cột org_organization.use_new_zalo_runtime (V371)';
  END IF;
  -- Luật định tuyến mà trigger dựa vào, đúng bản đọc trên production 09/12/2026 (sửa luật thì xét lại V741).
  v_md5 := md5(pg_get_functiondef('public.aka_agent_app_access_separate(bigint)'::regprocedure));
  IF v_md5 IS DISTINCT FROM '38a487450a871d167f9df67f9a9c393e' THEN
    RAISE EXCEPTION 'V741: aka_agent_app_access_separate khác bản đã đọc (md5 %)', v_md5;
  END IF;
  v_md5 := md5(pg_get_functiondef('public.aka_agent_app_access_chat_runtime(bigint,boolean)'::regprocedure));
  IF v_md5 IS DISTINCT FROM '875dd3c7e002a614dca11d23a979ab58' THEN
    RAISE EXCEPTION 'V741: aka_agent_app_access_chat_runtime khác bản đã đọc (md5 %)', v_md5;
  END IF;
END $pre$;

CREATE FUNCTION private.aka_agent_org_new_zalo_runtime_on_chat()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  -- Chỉ bật khi tổ chức đang thật sự đi đường Chat (Fly) theo luật định tuyến; gói Chat hết hạn / đã xoá thì không.
  IF public.aka_agent_app_access_separate(NEW.organization_id)
     OR public.aka_agent_app_access_chat_runtime(NEW.organization_id, false) THEN
    UPDATE public.org_organization
       SET use_new_zalo_runtime = true
     WHERE id = NEW.organization_id
       AND use_new_zalo_runtime IS NOT TRUE;
  END IF;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION private.aka_agent_org_new_zalo_runtime_on_chat() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_org_new_zalo_runtime_on_chat() FROM anon, authenticated, service_role;

COMMENT ON FUNCTION private.aka_agent_org_new_zalo_runtime_on_chat() IS
  'V741 (09/12/2026): tổ chức đi đường Chat (tách quyền, hoặc gói 16/18 có is_chat_sync còn hạn) thì bật cờ use_new_zalo_runtime để worker Fly chạy engine v2. Không tắt cờ khi Chat tắt.';

CREATE TRIGGER trg_zz_new_zalo_runtime_on_chat
AFTER INSERT OR UPDATE OF product_id, is_chat_sync, is_deleted, expiration_date ON public.org_organization_product
FOR EACH ROW
WHEN (NEW.organization_id IS NOT NULL AND NEW.is_deleted IS NOT TRUE
      AND (NEW.product_id = 5 OR (NEW.product_id IN (16, 18) AND NEW.is_chat_sync IS TRUE)))
EXECUTE FUNCTION private.aka_agent_org_new_zalo_runtime_on_chat();

CREATE TEMP TABLE v741_counts ON COMMIT DROP AS
SELECT count(*) FILTER (WHERE use_new_zalo_runtime) AS flag_true FROM public.org_organization;

CREATE TEMP TABLE v741_backfill ON COMMIT DROP AS
SELECT o.id
  FROM public.org_organization AS o
 WHERE o.use_new_zalo_runtime IS NOT TRUE
   AND (public.aka_agent_app_access_separate(o.id) OR public.aka_agent_app_access_chat_runtime(o.id, false));

UPDATE public.org_organization AS o
   SET use_new_zalo_runtime = true
  FROM v741_backfill AS b
 WHERE o.id = b.id
   AND o.use_new_zalo_runtime IS NOT TRUE;

DO $post$
DECLARE
  v_enabled "char";
  v_definer boolean;
  v_before bigint;
  v_backfill bigint;
  v_after bigint;
  v_left bigint;
  v_ids text;
BEGIN
  SELECT t.tgenabled INTO v_enabled FROM pg_trigger t
   WHERE t.tgrelid = 'public.org_organization_product'::regclass AND t.tgname = 'trg_zz_new_zalo_runtime_on_chat';
  IF v_enabled IS DISTINCT FROM 'O' THEN RAISE EXCEPTION 'V741 postflight: trigger chưa bật (%)', v_enabled; END IF;
  SELECT p.prosecdef INTO v_definer FROM pg_proc p WHERE p.oid = 'private.aka_agent_org_new_zalo_runtime_on_chat()'::regprocedure;
  IF v_definer IS NOT TRUE THEN RAISE EXCEPTION 'V741 postflight: hàm trigger phải SECURITY DEFINER'; END IF;
  IF has_function_privilege('anon', 'private.aka_agent_org_new_zalo_runtime_on_chat()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.aka_agent_org_new_zalo_runtime_on_chat()', 'EXECUTE') THEN
    RAISE EXCEPTION 'V741 postflight: anon / authenticated còn quyền gọi hàm trigger';
  END IF;
  SELECT flag_true INTO v_before FROM v741_counts;
  SELECT count(*), string_agg(id::text, ', ' ORDER BY id) INTO v_backfill, v_ids FROM v741_backfill;
  SELECT count(*) FILTER (WHERE use_new_zalo_runtime) INTO v_after FROM public.org_organization;
  IF v_after <> v_before + v_backfill THEN
    RAISE EXCEPTION 'V741 postflight: số tổ chức bật cờ % → %, bật bù %', v_before, v_after, v_backfill;
  END IF;
  SELECT count(*) INTO v_left FROM public.org_organization AS o
   WHERE o.use_new_zalo_runtime IS NOT TRUE
     AND (public.aka_agent_app_access_separate(o.id) OR public.aka_agent_app_access_chat_runtime(o.id, false));
  IF v_left <> 0 THEN RAISE EXCEPTION 'V741 postflight: còn % tổ chức đi đường Chat mà tắt cờ', v_left; END IF;
  RAISE NOTICE 'V741: bật bù cờ cho % tổ chức: %', v_backfill, coalesce(v_ids, '(không có)');
END $post$;

COMMIT;
