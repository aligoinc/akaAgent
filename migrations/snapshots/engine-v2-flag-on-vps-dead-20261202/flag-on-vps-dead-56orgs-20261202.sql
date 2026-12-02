-- Bật cờ engine v2 (org_organization.use_new_zalo_runtime) cho 56 tổ chức chạy Zalo Server trên VPS (App Server)
-- mà MỌI tài khoản Zalo Server đều "chưa đăng nhập" (anh yêu cầu 02/12/2026: "nếu tài khoản đã logout hết rồi thì chuyển qua chạy fly đi";
-- cùng luật anh chốt 14/11/2026 08:20 VN). Danh sách đọc chỉ đọc 02/12/2026 12:15–12:23 VN: còn gói 16 / 18 + quyền Server, chưa đi Fly / Chat,
-- có tài khoản Server chưa xoá và không tài khoản nào đăng nhập. Bỏ 548 (nhân viên dùng Desktop 9.5.0, bản này không quét QR qua Fly được)
-- và 1312 (nick của tài khoản Server đang đăng nhập ở tài khoản QR 6433 cùng tổ chức). ChatApi tạo dòng to_fly, App Server thả tổ chức
-- trong <= 60 giây; khách quét QR lại trên Fly (Web / iOS / Desktop >= 9.6.0). Không phải DDL (không nạp lại schema PostgREST).
-- Gỡ: UPDATE public.org_organization SET use_new_zalo_runtime = false WHERE id = ANY(ARRAY[51,507,710,719,865,1063,1064,1141,1174,1223,1275,1301,1329,1335,1350,1358,1407,1411,1447,1468,1492,1502,1520,1541,1548,1550,1591,1601,1606,1614,1636,1647,1654,1656,1660,1720,1729,1751,1760,1782,1786,1792,1807,1813,1815,1878,1900,1923,1932,1939,1940,1947,1973,2028,2092,2099]);
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $flag$
DECLARE
  v_ids bigint[] := ARRAY[51,507,710,719,865,1063,1064,1141,1174,1223,1275,1301,1329,1335,1350,1358,1407,1411,1447,1468,1492,1502,1520,1541,1548,1550,1591,1601,1606,1614,1636,1647,1654,1656,1660,1720,1729,1751,1760,1782,1786,1792,1807,1813,1815,1878,1900,1923,1932,1939,1940,1947,1973,2028,2092,2099]::bigint[];
  v_n integer;
BEGIN
  IF array_length(v_ids, 1) <> 56 THEN RAISE EXCEPTION 'guard: danh sách phải có 56 tổ chức, có %', array_length(v_ids, 1); END IF;
  SELECT count(*) INTO v_n FROM public.org_organization WHERE id = ANY(v_ids) AND use_new_zalo_runtime IS NOT TRUE;
  IF v_n <> 56 THEN RAISE EXCEPTION 'guard: cần 56 tổ chức đang tắt cờ, thấy %', v_n; END IF;
  SELECT count(*) INTO v_n FROM unnest(v_ids) AS x(id) WHERE EXISTS (SELECT 1 FROM public.aka_agent_app_access_chat_organizations(ARRAY[x.id]));
  IF v_n <> 0 THEN RAISE EXCEPTION 'guard: % tổ chức đã đi Fly / Chat', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_accounts a WHERE a.organization_id = ANY(v_ids) AND coalesce(a.is_delete, false) = false
     AND lower(btrim(coalesce(a.flatform_type, ''))) = 'zalo' AND coalesce(a.is_zalo_server, false) AND coalesce(a.is_zalo_show_web, false) = false
     AND a.login_status = 'đã đăng nhập';
  IF v_n <> 0 THEN RAISE EXCEPTION 'guard: % tài khoản Zalo Server đang đăng nhập', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_campaigns c JOIN public.auto_accounts a ON a.id = c.account_id
   WHERE a.organization_id = ANY(v_ids) AND coalesce(a.is_zalo_server, false) AND coalesce(c.is_delete, false) = false AND c.status = 'đang chạy';
  IF v_n <> 0 THEN RAISE EXCEPTION 'guard: % chiến dịch Server đang chạy', v_n; END IF;
  UPDATE public.org_organization SET use_new_zalo_runtime = true WHERE id = ANY(v_ids) AND use_new_zalo_runtime IS NOT TRUE;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 56 THEN RAISE EXCEPTION 'guard: đã đổi % dòng', v_n; END IF;
  SELECT count(*) INTO v_n FROM unnest(v_ids) AS x(id) WHERE public.aka_agent_zalo_server_flag_route(x.id);
  IF v_n <> 56 THEN RAISE EXCEPTION 'guard: chỉ % / 56 tổ chức có đường đi Fly sau khi bật', v_n; END IF;
END $flag$;
COMMIT;
