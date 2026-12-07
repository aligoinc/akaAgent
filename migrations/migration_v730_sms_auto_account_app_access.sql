-- V730 (07/12/2026): tài khoản SMS tự tạo cho nhân viên mới theo quyền tách akaAgent / akaChat (người dùng duyệt 07/12/2026: "Ok, viết migration đi").
-- SINH TỪ scripts/build-v730-sql.cjs, không sửa tay.
--   Lỗi: ở tổ chức tách quyền (có dòng sản phẩm 5) mà không có gói SMS của akaAgent (sản phẩm 17) còn hạn, thêm nhân viên báo
--   "app_access_package_required". Trigger sau khi thêm nhân viên gọi public.ensure_sms_auto_account_for_staff(bigint) để tạo một tài khoản SMS;
--   dòng mới lấy mặc định is_aka_agent_enabled = true, private.app_access_validate_account từ chối, cả lệnh thêm nhân viên bị huỷ.
--   Sửa: public.ensure_sms_auto_account_for_staff(bigint) (md5 734f2729275a42f020bfa6b79222abb4 → dbe56be11e651351e435676dc09043e5) ghi rõ hai cờ quyền.
--     * Tổ chức tách quyền: bật akaAgent chỉ khi nhân viên được dùng akaAgent và tổ chức còn gói SMS của akaAgent còn suất
--       (đúng điều kiện hàm kiểm quyền dùng lúc ghi); không đủ thì vẫn tạo tài khoản SMS nhưng tắt akaAgent. akaChat luôn tắt.
--     * Tổ chức chưa tách quyền: true / false, trùng mặc định của cột, dòng ghi ra như cũ.
--   Không đổi: chữ ký, chủ, SECURITY DEFINER, search_path, quyền gọi hàm, khoá, cách chọn tên đăng nhập, trigger, hàm kiểm quyền.
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Gỡ: rollback_v730_sms_auto_account_app_access.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v730\_%') THEN
      RAISE EXCEPTION 'V730 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $preflight$
DECLARE
  v_oid oid := to_regprocedure('public.ensure_sms_auto_account_for_staff(bigint)');
  v_md5 text;
  v_role text;
  p record;
BEGIN
  IF v_oid IS NULL THEN RAISE EXCEPTION 'V730: thân public.ensure_sms_auto_account_for_staff(bigint) khác bản đã đọc 07/12/2026, dừng: không có hàm public.ensure_sms_auto_account_for_staff(bigint)'; END IF;
  v_md5 := md5(pg_get_functiondef(v_oid));
  IF v_md5 IS DISTINCT FROM '734f2729275a42f020bfa6b79222abb4' THEN
    RAISE EXCEPTION 'V730: thân public.ensure_sms_auto_account_for_staff(bigint) khác bản đã đọc 07/12/2026, dừng (md5 %, cần 734f2729275a42f020bfa6b79222abb4)', v_md5;
  END IF;
  SELECT pg_get_userbyid(pr.proowner) AS owner, pr.prosecdef, pr.provolatile, pr.proparallel, pr.proleakproof, pr.proisstrict,
         pr.procost, pr.prorows, pr.proconfig, pr.prokind, pr.prorettype::regtype::text AS returns, l.lanname,
         COALESCE(pr.proacl::text, '<mặc định>') AS acl
    INTO p FROM pg_proc pr JOIN pg_language l ON l.oid = pr.prolang WHERE pr.oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proparallel IS DISTINCT FROM 'u' OR p.proleakproof IS DISTINCT FROM false OR p.proisstrict IS DISTINCT FROM false
     OR p.procost IS DISTINCT FROM 100 OR p.prorows IS DISTINCT FROM 0 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public']::text[]
     OR p.prokind IS DISTINCT FROM 'f' OR p.returns IS DISTINCT FROM 'bigint' OR p.lanname IS DISTINCT FROM 'plpgsql' THEN
    RAISE EXCEPTION 'Chủ / thuộc tính / cấu hình của public.ensure_sms_auto_account_for_staff(bigint) khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
  -- Quyền gọi hàm không đổi qua CREATE OR REPLACE. Bản đã đọc 07/12/2026: không cấp cho PUBLIC, anon, authenticated, aka_agent_desktop.
  IF EXISTS (SELECT 1 FROM pg_proc pr, aclexplode(COALESCE(pr.proacl, acldefault('f', pr.proowner))) a
              WHERE pr.oid = v_oid AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
    RAISE EXCEPTION 'public.ensure_sms_auto_account_for_staff(bigint) đang cấp EXECUTE cho PUBLIC, khác bản đã đọc 07/12/2026';
  END IF;
  FOR v_role IN SELECT rolname FROM pg_roles WHERE rolname = ANY (ARRAY['anon', 'authenticated', 'aka_agent_desktop']::text[]) LOOP
    IF has_function_privilege(v_role, v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'public.ensure_sms_auto_account_for_staff(bigint) đang cho vai trò % gọi, khác bản đã đọc 07/12/2026', v_role;
    END IF;
  END LOOP;
  PERFORM set_config('aka_agent.v730_acl', p.acl, true);
END $preflight$;

DO $depends$
DECLARE
  d record;
  v_oid oid;
  v_md5 text;
  v_default text;
BEGIN
  -- Thân mới gọi ba hàm đầu và lặp lại điều kiện của hàm kiểm quyền thứ tư: một hàm khác bản đã đọc 07/12/2026 thì dừng để đọc lại.
  FOR d IN SELECT * FROM (VALUES
    ('public.aka_agent_app_access_separate(bigint)', '38a487450a871d167f9df67f9a9c393e'),
    ('public.aka_agent_app_access_staff_allowed(bigint,text)', '1cfd48cf50e988665a42b1f80aa7b408'),
    ('private.app_access_quota(bigint,bigint,text,text,text)', '0ac3b350f4c7871e4661b6a23a495e8a'),
    ('private.app_access_validate_account(public.auto_accounts,public.auto_accounts)', 'f9f8f66c263a45c7196808f1781a64cf')
  ) AS t(sig, expected) LOOP
    v_oid := to_regprocedure(d.sig);
    IF v_oid IS NULL THEN RAISE EXCEPTION 'V730: không có hàm %', d.sig; END IF;
    v_md5 := md5(pg_get_functiondef(v_oid));
    IF v_md5 IS DISTINCT FROM d.expected THEN
      RAISE EXCEPTION 'V730: % khác bản đã đọc 07/12/2026 (md5 %, cần %), đọc lại trước khi apply', d.sig, v_md5, d.expected;
    END IF;
  END LOOP;
  -- Tổ chức chưa tách quyền: thân mới ghi rõ true / false, phải trùng mặc định của cột thì dòng ghi ra mới như cũ.
  FOR d IN SELECT * FROM (VALUES ('is_aka_agent_enabled', 'true'), ('is_akachat_enabled', 'false')) AS t(col, expected) LOOP
    SELECT pg_get_expr(ad.adbin, ad.adrelid) INTO v_default
      FROM pg_attribute a LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
     WHERE a.attrelid = 'public.auto_accounts'::regclass AND a.attname = d.col AND NOT a.attisdropped
       AND a.atttypid = 'boolean'::regtype AND a.attnotnull;
    IF NOT FOUND OR v_default IS DISTINCT FROM d.expected THEN
      RAISE EXCEPTION 'V730: cột public.auto_accounts.% không phải boolean NOT NULL mặc định % (thấy %)', d.col, d.expected, coalesce(v_default, 'không có');
    END IF;
  END LOOP;
END $depends$;

CREATE OR REPLACE FUNCTION public.ensure_sms_auto_account_for_staff(p_staff_id bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_staff public.org_staff%ROWTYPE;
  v_phone text;
  v_primary_username text;
  v_fallback_username text;
  v_selected_username text;
  v_existing_account_id bigint;
  v_agent_enabled boolean := true;
  v_sms_quota jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('auto_accounts_sms_username', 0));

  SELECT * INTO v_staff
  FROM public.org_staff
  WHERE id = p_staff_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_phone := btrim(coalesce(v_staff.phone, ''));
  IF v_phone = '' THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_existing_account_id
  FROM public.auto_accounts
  WHERE staff_id = v_staff.id
    AND flatform_type = 'sms'
    AND coalesce(is_delete, false) = false
  ORDER BY id
  LIMIT 1;

  IF v_existing_account_id IS NOT NULL THEN
    RETURN v_existing_account_id;
  END IF;

  v_primary_username := v_phone;
  v_fallback_username := v_staff.organization_id::text || '.' || v_phone;

  IF NOT EXISTS (
    SELECT 1
    FROM public.auto_accounts
    WHERE flatform_type = 'sms'
      AND coalesce(is_delete, false) = false
      AND btrim(coalesce(username, '')) = v_primary_username
  ) THEN
    v_selected_username := v_primary_username;
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.auto_accounts
    WHERE flatform_type = 'sms'
      AND coalesce(is_delete, false) = false
      AND btrim(coalesce(username, '')) = v_fallback_username
  ) THEN
    v_selected_username := v_fallback_username;
  ELSE
    RAISE EXCEPTION 'Cannot create SMS account for staff %, username candidates already exist: %, %',
      v_staff.id, v_primary_username, v_fallback_username;
  END IF;

  -- Tổ chức tách quyền akaAgent / akaChat: tài khoản SMS tự tạo chỉ bật akaAgent khi nhân viên được dùng akaAgent và tổ chức
  -- còn gói SMS của akaAgent còn suất, đúng các điều kiện private.app_access_validate_account kiểm lúc ghi. Không đủ thì vẫn
  -- tạo nhưng tắt akaAgent, để việc tạo nhân viên không bị chặn vì một tài khoản SMS chưa ai dùng. akaChat luôn tắt.
  -- Tổ chức chưa tách quyền: true / false như mặc định của cột.
  IF public.aka_agent_app_access_separate(v_staff.organization_id) THEN
    v_sms_quota := private.app_access_quota(v_staff.organization_id, v_staff.id, 'akaAgent', 'account', 'sms');
    v_agent_enabled := COALESCE(
      public.aka_agent_app_access_staff_allowed(v_staff.id, 'akaAgent')
      AND (v_sms_quota->>'hasPackage')::boolean
      AND (v_sms_quota->>'limit' IS NULL OR (v_sms_quota->>'used')::integer < (v_sms_quota->>'limit')::integer),
      false);
  END IF;

  INSERT INTO public.auto_accounts (
    name,
    flatform_type,
    login_status,
    status,
    is_active,
    is_delete,
    staff_id,
    organization_id,
    username,
    password,
    created_at,
    updated_at,
    is_aka_agent_enabled,
    is_akachat_enabled
  ) VALUES (
    v_phone,
    'sms',
    'chưa đăng nhập',
    'chờ xử lý',
    true,
    false,
    v_staff.id,
    v_staff.organization_id,
    v_selected_username,
    '123456',
    now(),
    now(),
    v_agent_enabled,
    false
  )
  RETURNING id INTO v_existing_account_id;

  RETURN v_existing_account_id;
END;
$function$;

DO $postflight$
DECLARE
  v_oid oid := to_regprocedure('public.ensure_sms_auto_account_for_staff(bigint)');
  v_md5 text;
  v_role text;
  p record;
BEGIN
  IF v_oid IS NULL THEN RAISE EXCEPTION 'V730 postflight: thân mới không như bản sinh: không có hàm public.ensure_sms_auto_account_for_staff(bigint)'; END IF;
  v_md5 := md5(pg_get_functiondef(v_oid));
  IF v_md5 IS DISTINCT FROM 'dbe56be11e651351e435676dc09043e5' THEN
    RAISE EXCEPTION 'V730 postflight: thân mới không như bản sinh (md5 %, cần dbe56be11e651351e435676dc09043e5)', v_md5;
  END IF;
  SELECT pg_get_userbyid(pr.proowner) AS owner, pr.prosecdef, pr.provolatile, pr.proparallel, pr.proleakproof, pr.proisstrict,
         pr.procost, pr.prorows, pr.proconfig, pr.prokind, pr.prorettype::regtype::text AS returns, l.lanname,
         COALESCE(pr.proacl::text, '<mặc định>') AS acl
    INTO p FROM pg_proc pr JOIN pg_language l ON l.oid = pr.prolang WHERE pr.oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proparallel IS DISTINCT FROM 'u' OR p.proleakproof IS DISTINCT FROM false OR p.proisstrict IS DISTINCT FROM false
     OR p.procost IS DISTINCT FROM 100 OR p.prorows IS DISTINCT FROM 0 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public']::text[]
     OR p.prokind IS DISTINCT FROM 'f' OR p.returns IS DISTINCT FROM 'bigint' OR p.lanname IS DISTINCT FROM 'plpgsql' THEN
    RAISE EXCEPTION 'Chủ / thuộc tính / cấu hình của public.ensure_sms_auto_account_for_staff(bigint) khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
  -- Quyền gọi hàm không đổi qua CREATE OR REPLACE. Bản đã đọc 07/12/2026: không cấp cho PUBLIC, anon, authenticated, aka_agent_desktop.
  IF EXISTS (SELECT 1 FROM pg_proc pr, aclexplode(COALESCE(pr.proacl, acldefault('f', pr.proowner))) a
              WHERE pr.oid = v_oid AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
    RAISE EXCEPTION 'public.ensure_sms_auto_account_for_staff(bigint) đang cấp EXECUTE cho PUBLIC, khác bản đã đọc 07/12/2026';
  END IF;
  FOR v_role IN SELECT rolname FROM pg_roles WHERE rolname = ANY (ARRAY['anon', 'authenticated', 'aka_agent_desktop']::text[]) LOOP
    IF has_function_privilege(v_role, v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'public.ensure_sms_auto_account_for_staff(bigint) đang cho vai trò % gọi, khác bản đã đọc 07/12/2026', v_role;
    END IF;
  END LOOP;
  IF p.acl IS DISTINCT FROM current_setting('aka_agent.v730_acl', true) THEN
    RAISE EXCEPTION 'Quyền của public.ensure_sms_auto_account_for_staff(bigint) bị đổi trong lúc thay thân hàm: % (trước: %)', p.acl, current_setting('aka_agent.v730_acl', true);
  END IF;
END $postflight$;

COMMIT;
