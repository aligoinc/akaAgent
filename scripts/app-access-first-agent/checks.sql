-- Bài kiểm V763. Biến: phase = before | after.
\set ON_ERROR_STOP on
SET client_min_messages = notice;
SELECT set_config('t.phase', :'phase', false) \g /dev/null
CREATE SCHEMA IF NOT EXISTS t;
CREATE SEQUENCE IF NOT EXISTS t.org_seq START 1000;
CREATE OR REPLACE FUNCTION t.ok(label text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE '% %', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label; END $$;
-- Tổ chức + quản trị viên + n nhân viên, như CRM: nhân viên có trước dòng gói.
CREATE OR REPLACE FUNCTION t.org(extra int DEFAULT 0) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE o bigint := nextval('t.org_seq'); a bigint;
BEGIN
  INSERT INTO public.org_organization (id, customer_id, name, phone, staff_id_created, staff_id_owner, max_staff, use_staff_expiration) VALUES (o, o, 'Thử', '0', 0, 0, 50, false);
  FOR i IN 0..extra LOOP
    INSERT INTO public.org_staff (organization_id, name, username, password, phone, is_active, is_admin) VALUES (o, 'NV' || i, o || '.' || i, 'x', '09' || o || i, true, i = 0) RETURNING id INTO a;
    IF i = 0 THEN UPDATE public.org_organization SET staff_admin_id = a WHERE id = o; END IF;
  END LOOP;
  RETURN o;
END $$;
CREATE OR REPLACE FUNCTION t.pkg(o bigint, p bigint, days int DEFAULT 30, staff int DEFAULT 2) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO public.org_organization_product (organization_id, product_package_id, product_id, max_accounts, max_staff, expiration_date, is_deleted) VALUES (o, 1, p, 5, staff, now() + days * interval '1 day', false) RETURNING id $$;
CREATE OR REPLACE FUNCTION t.agent(o bigint) RETURNS text LANGUAGE sql AS $$ SELECT string_agg(CASE WHEN is_aka_agent_enabled THEN '1' ELSE '0' END, '' ORDER BY id) FROM public.org_staff WHERE organization_id = o $$;
CREATE OR REPLACE FUNCTION t.mark(o bigint) RETURNS text LANGUAGE sql AS $$ SELECT COALESCE(payload->>'agentGrant', '-') FROM private.app_access_requests WHERE organization_id = o AND target_type = 'initialize' $$;

DO $$
DECLARE o bigint; p bigint; s bigint; after boolean := current_setting('t.phase') = 'after'; c text;
BEGIN
  o := t.org(1); PERFORM t.pkg(o, 5);
  PERFORM t.ok('tổ chức chỉ có Chat: không ai có akaAgent', t.agent(o) = '00');
  p := t.pkg(o, 16, 3, 1);
  PERFORM t.ok('thêm gói Zalo sau: ' || CASE WHEN after THEN 'chỉ quản trị viên được bật' ELSE 'tái hiện lỗi, không ai được bật' END, t.agent(o) = CASE WHEN after THEN '10' ELSE '00' END);
  SELECT staff_admin_id INTO s FROM public.org_organization WHERE id = o;
  PERFORM t.ok('quyền đăng nhập hiệu lực của quản trị viên', public.aka_agent_app_access_staff_allowed(s, 'akaAgent') = after);
  IF NOT after THEN RETURN; END IF;
  PERFORM t.ok('ghi dấu đã bật', t.mark(o) = 'admin');
  PERFORM t.ok('tài khoản không bị đổi', NOT EXISTS (SELECT 1 FROM public.auto_accounts a JOIN public.org_staff x ON x.id = a.staff_id WHERE x.organization_id = o AND a.is_aka_agent_enabled));
  UPDATE public.org_staff SET is_aka_agent_enabled = false WHERE id = s;
  UPDATE public.org_organization_product SET expiration_date = now() + interval '400 days' WHERE id = p;
  PERFORM t.pkg(o, 17);
  PERFORM t.ok('quản trị tự tắt, gia hạn và mua thêm không bật lại', t.agent(o) = '00');

  FOREACH p IN ARRAY ARRAY[3,10,13,16,17,18]::bigint[] LOOP
    o := t.org(); PERFORM t.pkg(o, 5); PERFORM t.pkg(o, p); PERFORM t.ok('sản phẩm ' || p || ' là akaAgent', t.agent(o) = '1');
  END LOOP;
  o := t.org(); PERFORM t.pkg(o, 5); PERFORM t.pkg(o, 999); PERFORM t.pkg(o, 5);
  PERFORM t.ok('sản phẩm lạ / thêm gói Chat: không bật', t.agent(o) = '0' AND t.mark(o) = '-');

  o := t.org(); PERFORM t.pkg(o, 5); p := t.pkg(o, 16, -5);
  PERFORM t.ok('gói đã hết hạn lúc thêm: chưa bật', t.agent(o) = '0' AND t.mark(o) = '-');
  UPDATE public.org_organization_product SET expiration_date = now() + interval '30 days' WHERE id = p;
  PERFORM t.ok('gia hạn gói đó: bật', t.agent(o) = '1');
  o := t.org(); PERFORM t.pkg(o, 5); p := t.pkg(o, 16, 30, 0);
  PERFORM t.ok('gói 0 suất nhân viên: chưa bật', t.agent(o) = '0' AND t.mark(o) = '-');
  UPDATE public.org_organization_product SET max_staff = 1 WHERE id = p;
  PERFORM t.ok('tăng suất: bật', t.agent(o) = '1');
  o := t.org(); PERFORM t.pkg(o, 5);
  INSERT INTO public.org_organization_product (organization_id, product_package_id, product_id, max_staff, expiration_date, is_deleted) VALUES (o, 1, 16, 1, now() + interval '9 days', true) RETURNING id INTO p;
  PERFORM t.ok('gói đã xoá mềm: chưa bật', t.agent(o) = '0');
  UPDATE public.org_organization_product SET is_deleted = false WHERE id = p;
  PERFORM t.ok('khôi phục gói: bật', t.agent(o) = '1');

  o := t.org(1); INSERT INTO public.org_organization_product (organization_id, product_package_id, product_id, max_staff, expiration_date, is_deleted) VALUES (o, 1, 5, 2, now() + interval '9 days', false), (o, 1, 16, 2, now() + interval '9 days', false);
  PERFORM t.ok('hai gói trong một lệnh: giữ luật cũ của initialize (bật mọi nhân viên), không ghi dấu', t.agent(o) = '11' AND t.mark(o) = '-');
  o := t.org(1); PERFORM t.pkg(o, 16); PERFORM t.ok('tổ chức không có Chat: không có dòng initialize, không đổi gì', t.mark(o) IS NULL);
  UPDATE public.org_staff SET is_aka_agent_enabled = false WHERE organization_id = o; PERFORM t.pkg(o, 17);
  PERFORM t.ok('tổ chức chưa tách quyền: thêm gói không đụng cờ', t.agent(o) = '00');
  PERFORM t.pkg(o, 5);
  PERFORM t.ok('có akaAgent trước, thêm Chat sau: như cũ, mọi nhân viên', t.agent(o) = '11' AND t.mark(o) = '-');

  o := t.org(); PERFORM t.pkg(o, 5); UPDATE public.org_staff SET is_active = false WHERE organization_id = o; p := t.pkg(o, 16);
  PERFORM t.ok('quản trị viên đang bị khoá: không bật, không ghi dấu', t.agent(o) = '0' AND t.mark(o) = '-');
  UPDATE public.org_staff SET is_active = true WHERE organization_id = o; UPDATE public.org_organization_product SET expiration_date = now() + interval '31 days' WHERE id = p;
  PERFORM t.ok('mở khoá rồi gia hạn: bật', t.agent(o) = '1');
  o := t.org(); PERFORM t.pkg(o, 5); UPDATE public.org_organization SET staff_admin_id = NULL WHERE id = o; PERFORM t.pkg(o, 16);
  PERFORM t.ok('tổ chức không có staff_admin_id: không bật, gói vẫn ghi được', t.agent(o) = '0' AND t.mark(o) = '-');

  -- Lỗi bên trong không làm hỏng lệnh ghi gói.
  o := t.org(); PERFORM t.pkg(o, 5);
  ALTER TABLE public.org_staff ADD CONSTRAINT t_block CHECK (NOT is_aka_agent_enabled) NOT VALID;
  p := t.pkg(o, 16);
  PERFORM t.ok('bước bật quyền lỗi: gói vẫn được ghi, không ghi dấu', p IS NOT NULL AND t.agent(o) = '0' AND t.mark(o) = '-');
  ALTER TABLE public.org_staff DROP CONSTRAINT t_block;
  UPDATE public.org_organization_product SET expiration_date = now() + interval '31 days' WHERE id = p;
  PERFORM t.ok('lần ghi gói sau thử lại được', t.agent(o) = '1');

  SELECT string_agg(has_function_privilege(r, f, 'EXECUTE')::text, ',') INTO c FROM unnest(ARRAY['anon','authenticated','service_role','aka_agent_desktop','aka_agent_chat_api']) r,
    unnest(ARRAY['private.app_access_grant_first_agent(bigint)','private.app_access_agent_package_changed()']) f;
  PERFORM t.ok('không vai trò nào gọi được hai hàm mới', c NOT LIKE '%true%');
END $$;
