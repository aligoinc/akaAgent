-- Hàm phụ cho bài kiểm V731 (chạy một lần sau khi dựng DB thử). Không phải production.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
CREATE SCHEMA t;
CREATE TABLE t.results (id bigserial PRIMARY KEY, phase text, label text, ok boolean, actual text, expected text);
CREATE SEQUENCE t.org_seq START 1000;

-- Tổ chức thử. Mỗi mục của p_products: '<mã sản phẩm>[:expired][:deleted][:max_accounts=N][:max_staff=N]'.
-- Sản phẩm 5 = akaChat (có dòng này là tổ chức tách quyền), 16 = Zalo, 17 = SMS, 13 = Email của akaAgent.
CREATE FUNCTION t.new_org(p_products text[], p_use_staff_expiration boolean DEFAULT false) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint := nextval('t.org_seq'); v_spec text; v_parts text[]; v_part text; v_max_accounts integer; v_max_staff integer;
BEGIN
  INSERT INTO public.org_organization (id, customer_id, name, phone, staff_id_created, staff_id_owner, max_staff, use_staff_expiration)
  VALUES (v_id, v_id, 'Tổ chức thử ' || v_id, '0', 0, 0, 50, p_use_staff_expiration);
  FOREACH v_spec IN ARRAY p_products LOOP
    v_parts := string_to_array(v_spec, ':'); v_max_accounts := NULL; v_max_staff := 50;
    FOREACH v_part IN ARRAY v_parts LOOP
      IF v_part LIKE 'max_accounts=%' THEN v_max_accounts := split_part(v_part, '=', 2)::integer; END IF;
      IF v_part LIKE 'max_staff=%' THEN v_max_staff := split_part(v_part, '=', 2)::integer; END IF;
    END LOOP;
    INSERT INTO public.org_organization_product (organization_id, product_package_id, product_id, max_accounts, max_staff, expiration_date, is_deleted)
    VALUES (v_id, 1, v_parts[1]::bigint, v_max_accounts, v_max_staff,
            CASE WHEN 'expired' = ANY (v_parts) THEN now() - interval '3 days' ELSE now() + interval '30 days' END, 'deleted' = ANY (v_parts));
  END LOOP;
  RETURN v_id;
END $$;

-- Tài khoản chưa xoá của một nhân viên, kèm kiểm các cột hàm ghi.
CREATE FUNCTION t.accounts(p_staff bigint) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(format('%s agent=%s chat=%s user=%s%s', a.flatform_type, a.is_aka_agent_enabled::text, a.is_akachat_enabled::text,
           CASE WHEN a.username = btrim(s.phone) THEN 'phone' WHEN a.username = s.organization_id || '.' || btrim(s.phone) THEN 'org.phone' ELSE a.username END,
           CASE WHEN a.flatform_type <> 'sms' OR (a.name = btrim(s.phone) AND a.login_status = 'chưa đăng nhập' AND a.status = 'chờ xử lý' AND a.is_active
                      AND NOT a.is_delete AND a.organization_id = s.organization_id AND a.password = '123456' AND NOT a.is_zalo_server
                      AND a.created_at IS NOT NULL AND a.updated_at IS NOT NULL)
                THEN '' ELSE ' CỘT-SAI' END), ' | ' ORDER BY a.id), 'no-account')
    FROM public.auto_accounts a JOIN public.org_staff s ON s.id = a.staff_id
   WHERE a.staff_id = p_staff AND NOT coalesce(a.is_delete, false)
$$;

-- Thêm nhân viên như ứng dụng làm. p_agent / p_chat NULL: không ghi hai cờ (mặc định của cột, như akaAgent tạo); Chat API ghi false / true.
-- Trả 'ok:<tài khoản>' hoặc 'error:<câu lỗi>'; mã nhân viên vừa thêm nằm ở thiết lập t.last_staff.
CREATE FUNCTION t.add_staff(p_org bigint, p_phone text, p_agent boolean DEFAULT NULL, p_chat boolean DEFAULT NULL,
                            p_active boolean DEFAULT true, p_expires timestamptz DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  PERFORM set_config('t.last_staff', '', false);
  BEGIN
    IF p_agent IS NULL AND p_chat IS NULL THEN
      INSERT INTO public.org_staff (organization_id, name, phone, username, is_active, expiration_date)
      VALUES (p_org, 'NV ' || p_phone, p_phone, '', p_active, p_expires) RETURNING id INTO v_id;
    ELSE
      INSERT INTO public.org_staff (organization_id, name, phone, username, is_active, expiration_date, is_aka_agent_enabled, is_akachat_enabled)
      VALUES (p_org, 'NV ' || p_phone, p_phone, '', p_active, p_expires, coalesce(p_agent, true), coalesce(p_chat, false)) RETURNING id INTO v_id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'error:' || SQLERRM;
  END;
  PERFORM set_config('t.last_staff', v_id::text, false);
  RETURN 'ok:' || t.accounts(v_id);
END $$;
CREATE FUNCTION t.last_staff() RETURNS bigint LANGUAGE sql AS $$ SELECT nullif(current_setting('t.last_staff', true), '')::bigint $$;

-- Chạy một câu lệnh trả một giá trị; lỗi thì trả 'error:<câu lỗi>' (phần đã làm trong câu lệnh được huỷ).
CREATE FUNCTION t.try(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'error:' || SQLERRM;
  END;
  RETURN coalesce(v, 'null');
END $$;

-- Ghi kết quả một phép kiểm. Kỳ vọng NULL ở pha đang chạy = bỏ qua.
CREATE FUNCTION t.check(p_phase text, p_label text, p_actual text, p_before text, p_after text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_expected text := CASE p_phase WHEN 'before' THEN p_before ELSE p_after END; v_ok boolean;
BEGIN
  IF v_expected IS NULL THEN RETURN; END IF;
  v_ok := p_actual IS NOT DISTINCT FROM v_expected;
  INSERT INTO t.results (phase, label, ok, actual, expected) VALUES (p_phase, p_label, v_ok, p_actual, v_expected);
  IF v_ok THEN RAISE NOTICE 'PASS [%] %', p_phase, p_label;
  ELSE RAISE NOTICE 'FAIL [%] %: thấy "%", cần "%"', p_phase, p_label, p_actual, v_expected; END IF;
END $$;

-- Cho bài kiểm theo vai trò (v731-role-checks.sql): vai trò ứng dụng thêm nhân viên và gọi được hàm phụ của bài kiểm.
GRANT USAGE ON SCHEMA t TO aka_agent_chat_api, service_role;
GRANT INSERT, SELECT ON t.results TO aka_agent_chat_api, service_role;
GRANT USAGE ON SEQUENCE t.results_id_seq TO aka_agent_chat_api, service_role;
GRANT INSERT, SELECT ON public.org_staff TO aka_agent_chat_api, service_role;
GRANT SELECT ON public.auto_accounts TO aka_agent_chat_api, service_role;
