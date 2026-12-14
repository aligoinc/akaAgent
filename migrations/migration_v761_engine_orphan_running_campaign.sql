-- V761 (12/12/2026): job dọn mỗi phút của engine v2. SINH TỪ scripts/build-v761-sql.cjs, không sửa tay. docs/ENGINE_V2_ORPHAN_CAMPAIGN_V761.md
-- (1) Trả về "chờ xử lý" chiến dịch engine "đang chạy" không còn ai giữ (lease bị chiến dịch khác cùng tài khoản ghi đè lúc nơi chạy mất mạng):
--     trước đây chiến dịch đó nằm mãi, qua 00:00 làm cổng bảo trì đầu ngày đóng với cả nhân viên.
-- (2) Câu tìm lượt mồ côi (V576) không đọc trọn bảng auto_engine_target_runs: job từ 15–98 giây (trần 120 giây) về dưới 1 giây. Cùng kết quả.
-- Chỉ thay thân public.aka_agent_engine_close_stale_v1(integer); không thêm bảng, thiết lập, chỉ mục; quyền và chủ giữ nguyên.
-- md5 pg_get_functiondef 205a9972f3813796fcc35661675d83b7 → 1ca7ceefbb1c99d6ba6d437474b62de8. Gỡ: rollback_v761_engine_orphan_running_campaign.sql.
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v761\_%') THEN
      RAISE EXCEPTION 'V761 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $pre$
DECLARE
  v_oid oid := to_regprocedure('public.aka_agent_engine_close_stale_v1(integer)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '205a9972f3813796fcc35661675d83b7' THEN
    RAISE EXCEPTION 'V761: thân close_stale khác bản production đã đọc 12/12/2026 (sau V681), dừng (md5 %, cần 205a9972f3813796fcc35661675d83b7)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(x.proowner) AS owner, x.prosecdef, x.provolatile, x.proconfig, x.proacl::text AS acl INTO p FROM pg_catalog.pg_proc x WHERE x.oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS NOT TRUE OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'V761: chủ / quyền / cấu hình của hàm khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.aka_agent_engine_close_stale_v1(p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_stale interval := make_interval(mins => greatest(1, public.aka_agent_engine_setting('engine.stale_target_minutes', '10')::integer));
  v_orphan_setting text := btrim(public.aka_agent_engine_setting('engine.orphan_target_seconds', '120'));
  v_orphan_age interval;
  v_id bigint;
  v_kind text;
  v_closed integer := 0;
  v_orphans integer := 0;
  v_final integer := 0;
  v_released integer := 0;
  v_lease record;
  v_recovered integer := 0;
  v_camp record;
  v_engine boolean;
BEGIN
  v_orphan_age := make_interval(secs => CASE WHEN v_orphan_setting ~ '^[0-9]{1,6}$' THEN greatest(30, v_orphan_setting::integer) ELSE 120 END);
  -- V576 (B): lượt mồ côi. Claim đã tạo lượt nhưng nơi chạy không nhận được câu trả lời, gọi lại claim cùng lease và chạy data kế: lượt cũ
  -- chưa ghi dấu, chưa có kết quả, trong khi cùng lease đã có lượt bắt đầu sau nó ≥ 3 giây (khác lần nhận cả lô: cả lô nhận trong một lần
  -- gọi ≤ 1,5 giây) và đã chốt. Nơi chạy làm data tuần tự nên không còn làm lượt cũ: trả về hàng đợi ngay, không chờ lease hết hạn.
  FOR v_id IN
    SELECT tr.id FROM public.auto_engine_target_runs tr
     WHERE tr.completed_at IS NULL AND tr.input_data_id IS NOT NULL AND tr.started_at < v_now - v_orphan_age
       AND tr.marks = '[]'::jsonb
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_outcomes eo WHERE eo.target_run_id = tr.id)
       -- V761: câu con có LIMIT 1, không phải EXISTS: EXISTS bị đổi thành nối băm đọc trọn bảng lượt (3,9 triệu dòng, tới 98 giây, trần của job
       -- 120 giây) mỗi khi có một lượt mở quá 2 phút chưa ghi dấu. Câu con chỉ đọc 15 phút theo chỉ mục started_at cho từng lượt đang mở.
       AND (SELECT true FROM public.auto_engine_target_runs n
             WHERE n.account_id = tr.account_id AND n.lease_token = tr.lease_token
               AND n.started_at >= tr.started_at + interval '3 seconds' AND n.started_at <= tr.started_at + interval '15 minutes'
               AND n.completed_at IS NOT NULL AND n.close_reason = 'reported'
             ORDER BY n.started_at LIMIT 1)
     ORDER BY tr.id LIMIT greatest(1, p_limit)
     FOR UPDATE OF tr SKIP LOCKED
  LOOP
    v_kind := public.aka_agent_engine_close_run_v1(v_id, 'orphan');
    IF v_kind <> 'skipped' THEN v_orphans := v_orphans + 1; END IF;
  END LOOP;

  FOR v_id IN
    SELECT tr.id FROM public.auto_engine_target_runs tr
     WHERE tr.completed_at IS NULL AND tr.started_at < v_now - v_stale
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases l
                        WHERE l.account_id = tr.account_id AND l.lease_token = tr.lease_token AND l.expires_at > v_now - v_stale)
     ORDER BY tr.id LIMIT greatest(1, p_limit)
     FOR UPDATE SKIP LOCKED
  LOOP
    v_kind := public.aka_agent_engine_close_run_v1(v_id, 'stale');
    IF v_kind = 'final' THEN v_final := v_final + 1; END IF;
    IF v_kind <> 'skipped' THEN v_closed := v_closed + 1; END IF;
  END LOOP;

  FOR v_lease IN
    SELECT l.account_id, l.campaign_id, l.lease_token, l.lane FROM public.auto_engine_leases l
     WHERE l.expires_at < v_now - v_stale
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_target_runs tr WHERE tr.account_id = l.account_id AND tr.lease_token = l.lease_token AND tr.completed_at IS NULL)
     ORDER BY l.expires_at LIMIT greatest(1, p_limit)
     FOR UPDATE SKIP LOCKED
  LOOP
    -- "Chạy cùng lúc": tài khoản đang có làn riêng thì khoá dòng chiến dịch rồi dòng tài khoản mà không chờ; đang bị giữ (làn khác đang nhận
    -- lượt / nhả chỗ) thì để lease này cho lần chạy sau. Không chờ: job đang giữ khoá các lease của lô, claim khoá chiến dịch → tài khoản → lease.
    IF v_lease.lane <> 'main'
       OR EXISTS (SELECT 1 FROM public.auto_engine_leases ol WHERE ol.account_id = v_lease.account_id AND ol.lane <> 'main') THEN
      PERFORM 1 FROM public.auto_campaigns WHERE id = v_lease.campaign_id FOR UPDATE SKIP LOCKED;
      IF NOT FOUND AND EXISTS (SELECT 1 FROM public.auto_campaigns WHERE id = v_lease.campaign_id) THEN CONTINUE; END IF;
      PERFORM 1 FROM public.auto_accounts WHERE id = v_lease.account_id FOR UPDATE SKIP LOCKED;
      IF NOT FOUND AND EXISTS (SELECT 1 FROM public.auto_accounts WHERE id = v_lease.account_id) THEN CONTINUE; END IF;
    END IF;
    DELETE FROM public.auto_engine_leases WHERE account_id = v_lease.account_id AND lease_token = v_lease.lease_token;
    UPDATE public.auto_campaigns SET status = 'chờ xử lý', updated_at = v_now WHERE id = v_lease.campaign_id AND status = 'đang chạy' AND runtime_claim_token IS NULL AND runtime_unit_token IS NULL;
    -- "Chạy cùng lúc": làn khác của tài khoản chưa tới lúc dọn thì tài khoản vẫn "đang chạy". Khoá dòng tài khoản trước bằng câu riêng (như
    -- release_v1; tài khoản có làn riêng đã khoá ở đầu vòng thì câu này không chờ gì) để câu cập nhật thấy lease của làn khác.
    PERFORM 1 FROM public.auto_accounts WHERE id = v_lease.account_id AND status = 'đang chạy' FOR UPDATE;
    -- Dấu giữ lượt của bộ cũ đã quá hạn (luật V527 của bước nhận lượt) không giữ tài khoản: private.aka_agent_engine_legacy_hold_v1.
    UPDATE public.auto_accounts SET status = 'chờ xử lý', updated_at = v_now WHERE id = v_lease.account_id AND status = 'đang chạy' AND runtime_operation_claim_token IS NULL
       AND NOT private.aka_agent_engine_legacy_hold_v1(auto_accounts.id, v_now)
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases ol WHERE ol.account_id = auto_accounts.id AND ol.expires_at > v_now - v_stale);
    v_released := v_released + 1;
  END LOOP;

  -- V761: chiến dịch mồ côi. Nơi chạy mất mạng giữa lượt của chiến dịch A, lease của A hết hạn rồi bị chiến dịch khác cùng tài khoản ghi đè trước
  -- khi vòng trên kịp dọn (mỗi tài khoản, mỗi làn một dòng lease), hoặc claim bị chặn quyền ứng dụng giữa lượt xoá lease: không bước nào trả A
  -- về "chờ xử lý", bộ lập lịch không lấy A nữa, và qua 00:00 cổng bảo trì đầu ngày đếm A nên mọi chiến dịch của nhân viên đứng.
  -- A mồ côi khi: "đang chạy", chưa xoá, không token bộ cũ, không lease ở làn nào, không lượt engine còn mở, lần ghi cuối quá
  -- engine.stale_target_minutes phút (bằng thời gian vòng trên chờ một lease hết hạn). Chỉ đổi trạng thái chiến dịch: data dở đã do hai vòng đầu
  -- đóng. Đặt cuối hàm để giữ khoá ngắn nhất và thấy các lượt vừa đóng ở trên.
  FOR v_camp IN
    SELECT c.id, c.account_id, c.updated_at FROM public.auto_campaigns c
     WHERE c.status = 'đang chạy' AND coalesce(c.is_delete, false) = false
       AND c.runtime_claim_token IS NULL AND c.runtime_unit_token IS NULL
       AND c.action_id IS DISTINCT FROM 'sms_send' AND c.action_id IS DISTINCT FROM 'voice_call'
       AND c.updated_at < v_now - v_stale
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases l WHERE l.campaign_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_target_runs tr WHERE tr.campaign_id = c.id AND tr.completed_at IS NULL)
     ORDER BY c.updated_at DESC LIMIT greatest(1, p_limit)
  LOOP
    -- Không phải lượt bộ cũ: bộ cũ nhận chiến dịch luôn ghi updated_at (kể cả bản không ghi token), nên lần ghi cuối của dòng chiến dịch không
    -- muộn hơn lúc kết thúc một lượt engine của chính nó nghĩa là engine là bên đặt "đang chạy" sau cùng. Lượt theo lịch (newsfeed, dài nhiều
    -- giờ) tìm theo chiến dịch; lượt data tìm quanh lần ghi cuối theo chỉ mục started_at, từ gần nhất.
    v_engine := EXISTS (SELECT 1 FROM public.auto_engine_target_runs s
                         WHERE s.campaign_id = v_camp.id AND s.slot_at IS NOT NULL AND s.completed_at >= v_camp.updated_at);
    IF NOT v_engine THEN
      v_engine := (SELECT true FROM public.auto_engine_target_runs d
                    WHERE d.campaign_id = v_camp.id AND d.completed_at >= v_camp.updated_at
                      AND d.started_at >= v_camp.updated_at - interval '2 hours' AND d.started_at <= v_camp.updated_at + interval '10 minutes'
                    ORDER BY d.started_at DESC LIMIT 1);
    END IF;
    CONTINUE WHEN v_engine IS NOT TRUE;
    -- Mỗi chiến dịch một khối riêng: lỗi ở một chiến dịch (trigger) không huỷ phần dọn ở trên.
    BEGIN
      -- Khoá dòng chiến dịch không chờ (claim khoá chiến dịch → tài khoản → lease; job đang giữ khoá lease / tài khoản của các vòng trên). Đang bị
      -- giữ thì để lần chạy sau. Giữ được khoá rồi thì không claim nào của chiến dịch này còn dở, nên câu cập nhật (chụp dữ liệu mới) kiểm lại đủ
      -- điều kiện là chắc. Còn data "đang chạy" thì có bên khác đang giữ: không đụng.
      PERFORM 1 FROM public.auto_campaigns WHERE id = v_camp.id FOR NO KEY UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
      UPDATE public.auto_campaigns c SET status = 'chờ xử lý', updated_at = v_now
       WHERE c.id = v_camp.id AND c.status = 'đang chạy' AND coalesce(c.is_delete, false) = false
         AND c.runtime_claim_token IS NULL AND c.runtime_unit_token IS NULL AND c.updated_at = v_camp.updated_at
         AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases l WHERE l.campaign_id = c.id)
         AND NOT EXISTS (SELECT 1 FROM public.auto_engine_target_runs tr WHERE tr.campaign_id = c.id AND tr.completed_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_input_data i
                          WHERE i.campaign_id = c.id AND i.status = 'đang chạy' AND coalesce(i.is_delete, false) = false);
      IF FOUND THEN
        INSERT INTO public.auto_engine_target_events (campaign_id, kind, message, data)
        VALUES (v_camp.id, 'note', 'Chiến dịch "đang chạy" không còn lượt nào giữ; trả về "chờ xử lý"',
                jsonb_build_object('via', 'orphan_campaign', 'accountId', v_camp.account_id, 'lastWriteAt', v_camp.updated_at));
        v_recovered := v_recovered + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'close_stale: không trả được chiến dịch mồ côi % về "chờ xử lý": %', v_camp.id, SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('closedTargets', v_closed, 'releasedLeases', v_released, 'orphanTargets', v_orphans, 'finalizedTargets', v_final,
    'recoveredCampaigns', v_recovered);
END $function$
;

DO $post$
DECLARE
  v_oid oid := to_regprocedure('public.aka_agent_engine_close_stale_v1(integer)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '1ca7ceefbb1c99d6ba6d437474b62de8' THEN
    RAISE EXCEPTION 'V761: thân mới không như bản sinh (md5 %, cần 1ca7ceefbb1c99d6ba6d437474b62de8)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(x.proowner) AS owner, x.prosecdef, x.provolatile, x.proconfig, x.proacl::text AS acl INTO p FROM pg_catalog.pg_proc x WHERE x.oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS NOT TRUE OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'V761: chủ / quyền / cấu hình của hàm khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $post$;
COMMIT;
