-- Ghi tay mốc thả (vps_released_at) cho 10 dòng to_fly kẹt của nhân viên 1322 (tổ chức 1223) và 1461 (tổ chức 1350), đợt 56 tổ chức
-- 02/12/2026. Lúc anh tắt App Server để cài lại (12:42–12:43 VN) App Server không dừng xong runtime hai nhân viên này nên không ghi mốc;
-- chạy lại từ 12:49 VN thì App Server không chạy họ nữa (edge_logs VPS: 0 request cho hai nhân viên / 10 tài khoản 12:43–12:59 VN,
-- trong khi VPS gửi ~10.000 request / phút). Như ca 14/11/2026. ChatApi chép phiên (đã chết) sang Fly trong ~15 giây; khách quét QR lại.
-- Anh yêu cầu 02/12/2026: "ghi mốc thả đi". Không phải DDL.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $rel$
DECLARE
  v_ids bigint[] := ARRAY[6314,7634,6773,6150,5897,6692,6712,6693,6686,6716]::bigint[];
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM private.auto_zalo_server_session_handoff
   WHERE account_id = ANY(v_ids) AND direction = 'to_fly' AND completed_at IS NULL AND vps_released_at IS NULL
     AND staff_id IN (1322, 1461) AND organization_id IN (1223, 1350);
  IF v_n <> 10 THEN RAISE EXCEPTION 'guard: cần 10 dòng to_fly chưa có mốc, thấy %', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_accounts WHERE id = ANY(v_ids) AND login_status = 'đã đăng nhập';
  IF v_n <> 0 THEN RAISE EXCEPTION 'guard: % tài khoản đang đăng nhập', v_n; END IF;
  UPDATE private.auto_zalo_server_session_handoff
     SET vps_released_at = clock_timestamp(), updated_at = clock_timestamp()
   WHERE account_id = ANY(v_ids) AND direction = 'to_fly' AND completed_at IS NULL AND vps_released_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 10 THEN RAISE EXCEPTION 'guard: đã ghi % dòng', v_n; END IF;
END $rel$;
COMMIT;
