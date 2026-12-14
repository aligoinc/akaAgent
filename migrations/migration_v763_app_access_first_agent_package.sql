-- V763 (12/12/2026): tổ chức mua akaBiz Chat trước, thêm gói akaAgent sau thì quản trị viên được tự bật quyền dùng akaAgent.
--   Lỗi: khi có dòng sản phẩm 5 đầu tiên, private.app_access_initialize chia quyền ĐÚNG MỘT LẦN theo gói đang có lúc đó. Tổ chức
--   chỉ có Chat thì mọi nhân viên bị tắt akaAgent; gói akaAgent thêm sau không bật lại, nên không ai đăng nhập được Web / Desktop
--   ("Nhân viên chưa có quyền dùng akaAgent.", tổ chức 2637 ngày 12/12/2026).
--   Sửa: lần ĐẦU TIÊN tổ chức loại này có gói akaAgent còn hạn và còn suất, bật akaAgent cho quản trị viên (staff_admin_id), cùng cách
--   initialize đang bật akaChat cho quản trị viên khi tổ chức chỉ có Chat. Không bật cho nhân viên khác, không đụng tài khoản.
--   * Một lần duy nhất: ghi dấu payload.agentGrant vào dòng initialize của tổ chức. Quản trị viên tự tắt sau đó thì gia hạn không bật lại.
--   * Đã có nhân viên đang bật akaAgent thì chỉ ghi dấu, không đổi quyền ai.
--   * Lỗi ở bước này không bao giờ làm hỏng lệnh ghi gói (chỉ RAISE WARNING); chưa ghi dấu nên lần ghi gói sau thử lại.
--   Chỉ thêm 2 hàm private + 1 trigger. KHÔNG sửa hàm, bảng, quyền gọi nào đang có.
-- Có DDL nên PostgREST nạp lại schema: apply NGOÀI giờ làm việc. Gỡ: rollback_v763_app_access_first_agent_package.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
DECLARE d record; v_md5 text;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v763\_%') THEN
      RAISE EXCEPTION 'V763 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regprocedure('private.app_access_grant_first_agent(bigint)') IS NOT NULL
     OR to_regprocedure('private.app_access_agent_package_changed()') IS NOT NULL THEN
    RAISE EXCEPTION 'V763: hàm của V763 đã có trên DB, không chạy lại';
  END IF;
  -- Hàm mới dựa vào hành vi của các hàm này: khác bản đã đọc 12/12/2026 thì dừng để đọc lại.
  FOR d IN SELECT * FROM (VALUES
    ('private.app_access_initialize(bigint)', '269bd4f827904e096f9900ed689544a0'),
    ('private.app_access_product_added()', '05bf6647a5c9b6471cb1360329c94d82'),
    ('private.app_access_packages(bigint,text,text)', 'cd703da7511ee10b8a545223358eadb6'),
    ('private.app_access_quota(bigint,bigint,text,text,text)', '0ac3b350f4c7871e4661b6a23a495e8a'),
    ('private.app_access_guard_flags()', 'aacbeba11f54e46705182d61915ff928'),
    ('public.aka_agent_app_access_separate(bigint)', '38a487450a871d167f9df67f9a9c393e'),
    ('public.aka_agent_staff_time_allowed(bigint)', '7569f2b3816985cac48c114c891b5672')
  ) AS t(sig, expected) LOOP
    v_md5 := md5(pg_get_functiondef(to_regprocedure(d.sig)));
    IF v_md5 IS DISTINCT FROM d.expected THEN
      RAISE EXCEPTION 'V763: % khác bản đã đọc 12/12/2026 (md5 %, cần %), dừng', d.sig, COALESCE(v_md5, 'không có'), d.expected;
    END IF;
  END LOOP;
END $preflight$;

-- Trả: not_needed | no_package | no_admin | already_enabled | admin.
CREATE FUNCTION private.app_access_grant_first_agent(p_org bigint) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private SET lock_timeout = '2s' AS $$
DECLARE
  v_request uuid := md5('aka-app-access-initialize:' || p_org::text)::uuid;
  v_cap integer;
  v_outcome text;
BEGIN
  -- Đường thường gặp (tổ chức không tách quyền, hoặc đã có akaAgent từ đầu): một lần tra khoá chính, không khoá gì.
  IF p_org IS NULL OR NOT EXISTS (
    SELECT 1 FROM private.app_access_requests r WHERE r.request_id = v_request AND r.target_type = 'initialize'
      AND r.status = 'completed' AND r.payload->>'hadAgent' = 'false' AND NOT r.payload ? 'agentGrant'
  ) THEN RETURN 'not_needed'; END IF;
  -- Cùng khoá với initialize và màn quản lý nhân viên; đọc lại dấu sau khi có khoá.
  PERFORM pg_advisory_xact_lock(hashtextextended('aka-agent-staff-management:' || p_org::text, 0));
  PERFORM 1 FROM private.app_access_requests r WHERE r.request_id = v_request AND NOT r.payload ? 'agentGrant' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_needed'; END IF;
  SELECT COALESCE(max(greatest(max_staff, 0)), 0) INTO v_cap FROM private.app_access_packages(p_org, 'akaAgent');
  IF v_cap = 0 THEN RETURN 'no_package'; END IF;
  IF EXISTS (SELECT 1 FROM public.org_staff s WHERE s.organization_id = p_org AND s.deleted_at IS NULL AND s.is_aka_agent_enabled) THEN
    v_outcome := 'already_enabled';
  ELSE
    UPDATE public.org_staff s SET is_aka_agent_enabled = true
      FROM public.org_organization o
     WHERE o.id = p_org AND s.id = o.staff_admin_id AND s.organization_id = p_org
       AND s.is_active = true AND s.deleted_at IS NULL AND public.aka_agent_staff_time_allowed(s.id);
    IF NOT FOUND THEN RETURN 'no_admin'; END IF;
    v_outcome := 'admin';
  END IF;
  UPDATE private.app_access_requests SET payload = payload || jsonb_build_object('agentGrant', v_outcome), updated_at = clock_timestamp()
   WHERE request_id = v_request;
  RETURN v_outcome;
END $$;

CREATE FUNCTION private.app_access_agent_package_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private AS $$
BEGIN
  BEGIN
    PERFORM private.app_access_grant_first_agent(NEW.organization_id);
  EXCEPTION WHEN OTHERS THEN
    -- Việc bán / gia hạn gói không được hỏng vì bước tiện ích này; quản trị viên vẫn bật tay được.
    RAISE WARNING 'app_access_first_agent_failed org=% state=% %', NEW.organization_id, SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION private.app_access_grant_first_agent(bigint) FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
REVOKE ALL ON FUNCTION private.app_access_agent_package_changed() FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;

-- Gia hạn, khôi phục hay tăng suất của dòng gói cũ cũng có thể là lần đầu có gói akaAgent dùng được. Loại sản phẩm nào là akaAgent do
-- private.app_access_packages quyết định, không chép lại danh sách ở đây. Sản phẩm 5 là akaChat, đã có trigger app_access_product_added.
CREATE TRIGGER app_access_agent_package_changed
AFTER INSERT OR UPDATE OF organization_id, product_id, expiration_date, is_deleted, max_staff ON public.org_organization_product
FOR EACH ROW WHEN (NEW.is_deleted IS NOT TRUE AND NEW.product_id IS DISTINCT FROM 5)
EXECUTE FUNCTION private.app_access_agent_package_changed();

-- Tổ chức đang có: ai đã bật tay thì ghi dấu; ai có gói mà chưa ai được bật thì bật cho quản trị viên.
DO $existing$
DECLARE r record; v_outcome text;
BEGIN
  FOR r IN SELECT organization_id FROM private.app_access_requests
            WHERE target_type = 'initialize' AND status = 'completed' AND payload->>'hadAgent' = 'false' ORDER BY organization_id LOOP
    v_outcome := private.app_access_grant_first_agent(r.organization_id);
    RAISE NOTICE 'V763 tổ chức %: %', r.organization_id, v_outcome;
  END LOOP;
END $existing$;
COMMIT;
