-- Gỡ V731: public.ensure_sms_auto_account_for_staff(bigint) về thân production đọc 07/12/2026
-- (md5 dbe56be11e651351e435676dc09043e5 → 734f2729275a42f020bfa6b79222abb4). SINH TỪ scripts/build-v731-sql.cjs, không sửa tay.
-- Sau khi gỡ, tổ chức tách quyền không có gói SMS của akaAgent lại không thêm được nhân viên ("app_access_package_required").
-- Tài khoản SMS đã tạo trong lúc V731 chạy giữ nguyên. Thay thân hàm: PostgREST nạp lại schema, chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
DECLARE
  v_oid oid := to_regprocedure('public.ensure_sms_auto_account_for_staff(bigint)');
  v_md5 text;
  v_role text;
  p record;
BEGIN
  IF v_oid IS NULL THEN RAISE EXCEPTION 'Gỡ V731: thân public.ensure_sms_auto_account_for_staff(bigint) không phải bản V731, dừng: không có hàm public.ensure_sms_auto_account_for_staff(bigint)'; END IF;
  v_md5 := md5(pg_get_functiondef(v_oid));
  IF v_md5 IS DISTINCT FROM 'dbe56be11e651351e435676dc09043e5' THEN
    RAISE EXCEPTION 'Gỡ V731: thân public.ensure_sms_auto_account_for_staff(bigint) không phải bản V731, dừng (md5 %, cần dbe56be11e651351e435676dc09043e5)', v_md5;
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
  PERFORM set_config('aka_agent.v731_acl', p.acl, true);
END $preflight$;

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
    updated_at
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
    now()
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
  IF v_oid IS NULL THEN RAISE EXCEPTION 'Gỡ V731 postflight: thân sau khi gỡ không về bản đã đọc 07/12/2026: không có hàm public.ensure_sms_auto_account_for_staff(bigint)'; END IF;
  v_md5 := md5(pg_get_functiondef(v_oid));
  IF v_md5 IS DISTINCT FROM '734f2729275a42f020bfa6b79222abb4' THEN
    RAISE EXCEPTION 'Gỡ V731 postflight: thân sau khi gỡ không về bản đã đọc 07/12/2026 (md5 %, cần 734f2729275a42f020bfa6b79222abb4)', v_md5;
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
  IF p.acl IS DISTINCT FROM current_setting('aka_agent.v731_acl', true) THEN
    RAISE EXCEPTION 'Quyền của public.ensure_sms_auto_account_for_staff(bigint) bị đổi trong lúc thay thân hàm: % (trước: %)', p.acl, current_setting('aka_agent.v731_acl', true);
  END IF;
END $postflight$;

COMMIT;
