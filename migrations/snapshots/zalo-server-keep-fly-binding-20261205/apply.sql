-- Dọn một lần, 05/12/2026: bật lại binding Fly cũ (còn phiên) cho 96 tài khoản Zalo Server bị ChatApi trả về App
-- Server khi tổ chức hết gói trong lúc cờ use_new_zalo_runtime còn bật, và đóng dòng chép tương ứng (to_fly đã xong).
-- 94 tài khoản của tổ chức đang hết gói (dòng to_vps): Fly chạy lại khi gia hạn. 12471 (2240) và 12759 (2311): tổ chức
-- đã gia hạn, dòng to_fly chờ App Server thả mãi: Fly chạy lại ngay (phiên chết thì runtime báo "chưa đăng nhập").
-- CHỈ chạy SAU KHI ChatApi api có bản "chỉ trả về App Server khi tắt cờ": bản cũ trả các tài khoản này về VPS lại sau 15 giây.
-- Danh sách lấy lúc kiểm (dấu b1b65053bdcfd61bb60e66905c588da6); dòng nào không còn đúng điều kiện thì cả lượt dừng, không ghi gì.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';
DO $keep_fly$
DECLARE
  v_accounts bigint[] := ARRAY[3697,3801,3828,4011,4083,4142,4191,4288,4293,4427,4430,4538,4539,4540,4705,4706,4733,4852,4882,4923,4944,5069,5075,5132,5671,5777,5802,5842,5846,5950,6009,6017,6632,6680,7626,11742,11748,11800,11826,11931,11947,12109,12195,12197,12215,12272,12279,12332,12461,12471,12486,12549,12556,12572,12576,12577,12578,12579,12621,12634,12646,12673,12690,12706,12710,12723,12759,12784,13026,13065,13066,13067,13068,13107,13179,13196,13245,13280,13294,13302,13319,13332,13333,13334,13373,13378,13381,13432,13487,13552,13741,13884,13885,13886,13900,13901]::bigint[];
  v_bindings bigint[] := ARRAY[1020,1021,1039,731,1040,1041,1042,1025,1102,1103,1043,1026,1027,1028,1029,1030,1044,1045,1046,1031,1047,1049,1032,1054,1057,1104,1058,1086,1087,1059,1060,1061,1063,1071,1070,1176,1163,1179,1190,1213,1217,1281,1311,1312,1322,1338,1343,1374,1424,1427,1435,1454,1457,1467,1470,1471,1472,1473,1494,1496,1504,1526,1534,1549,1550,1558,1576,1592,1707,1736,1737,1739,1740,1760,1800,1803,1819,1830,1835,1842,1846,1849,1850,1851,1861,1863,1865,1879,1903,1948,2141,2232,2231,2228,2233,2234]::bigint[];
  v_expected constant integer := 96;
  v_locked integer;
  v_bad integer;
  v_bindings_on integer;
  v_handoffs_done integer;
BEGIN
  IF cardinality(v_accounts) <> v_expected OR cardinality(v_bindings) <> v_expected
    OR md5(array_to_string(ARRAY(SELECT a::text || ':' || b::text FROM unnest(v_accounts, v_bindings) AS u(a, b) ORDER BY a), ',')) <> 'b1b65053bdcfd61bb60e66905c588da6'
  THEN
    RAISE EXCEPTION 'keep_fly_binding: danh sách không đúng bản đã kiểm';
  END IF;

  -- Khoá dòng chép rồi binding (cùng thứ tự với ChatApi completeToVps), theo id.
  SELECT count(*) INTO v_locked FROM (
    SELECT 1 FROM private.auto_zalo_server_session_handoff AS h
    WHERE h.account_id = ANY(v_accounts) ORDER BY h.account_id FOR UPDATE
  ) AS locked;
  PERFORM 1 FROM public.chat_zalo_account_organization AS b
  WHERE b.id = ANY(v_bindings) ORDER BY b.id FOR UPDATE;

  SELECT count(*) INTO v_bad
        FROM unnest(v_accounts, v_bindings) AS t(account_id, binding_id)
        WHERE NOT EXISTS (
          SELECT 1
          FROM private.auto_zalo_server_session_handoff AS h
          JOIN public.auto_accounts AS a ON a.id = h.account_id AND a.organization_id = h.organization_id
          JOIN public.org_organization AS o ON o.id = h.organization_id
          JOIN public.chat_zalo_account_organization AS b
            ON b.id = t.binding_id AND b.auto_account_id = t.account_id AND b.organization_id = h.organization_id
          WHERE h.account_id = t.account_id
            AND o.use_new_zalo_runtime
            AND NOT public.aka_agent_app_access_chat_runtime(h.organization_id, true)
            AND NOT public.aka_agent_app_access_separate(h.organization_id)
            AND a.flatform_type = 'zalo' AND a.is_zalo_server AND NOT a.is_zalo_show_web AND a.is_active AND NOT a.is_delete
            AND (h.direction = 'to_vps' OR (h.direction = 'to_fly' AND h.completed_at IS NULL))
            AND NOT b.is_active AND b.session_ciphertext IS NOT NULL AND b.session_format_version IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM public.chat_zalo_account_organization AS x
              WHERE x.auto_account_id = t.account_id AND x.organization_id = h.organization_id AND x.is_active
                AND x.session_ciphertext IS NOT NULL AND x.session_format_version IS NOT NULL)
            AND NOT EXISTS (
              SELECT 1 FROM public.chat_zalo_account_organization AS y
              WHERE y.chat_zalo_account_id = b.chat_zalo_account_id AND y.organization_id = h.organization_id
                AND y.is_active AND y.auto_account_id <> t.account_id));
  IF v_locked <> v_expected OR v_bad <> 0 THEN
    RAISE EXCEPTION 'keep_fly_binding: % / % dòng không còn đúng như lúc kiểm (khoá được % dòng chép), không ghi gì',
      v_bad, v_expected, v_locked;
  END IF;

  UPDATE public.chat_zalo_account_organization AS b
     SET is_active = true, updated_at = now()
    FROM unnest(v_accounts, v_bindings) AS t(account_id, binding_id)
   WHERE b.id = t.binding_id AND b.auto_account_id = t.account_id AND NOT b.is_active;
  GET DIAGNOSTICS v_bindings_on = ROW_COUNT;

  UPDATE private.auto_zalo_server_session_handoff AS h
     SET direction = 'to_fly', completed_at = clock_timestamp(),
         vps_released_at = COALESCE(h.vps_released_at, clock_timestamp()),
         last_error = NULL, attempt_count = 0, updated_at = clock_timestamp()
   WHERE h.account_id = ANY(v_accounts);
  GET DIAGNOSTICS v_handoffs_done = ROW_COUNT;

  IF v_bindings_on <> v_expected OR v_handoffs_done <> v_expected THEN
    RAISE EXCEPTION 'keep_fly_binding: bật % binding, đóng % dòng chép, cần %', v_bindings_on, v_handoffs_done, v_expected;
  END IF;
  RAISE NOTICE 'keep_fly_binding: bật % binding, đóng % dòng chép', v_bindings_on, v_handoffs_done;
END
$keep_fly$;
COMMIT;
