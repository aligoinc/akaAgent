-- V717 p3 (04/12/2026, chạy SAU p2, ngoài giờ làm việc): làm mới bộ nhớ kế hoạch của claim engine v2 ở mọi phiên DB đang mở, để câu chọn
-- data đầu hàng đợi dùng chỉ mục của p2 ngay. KHÔNG đổi thân hàm, chủ, quyền, cấu hình, chi phí. Phương án: docs/ENGINE_CLAIM_COST_V717.md.
--
-- Vì sao cần: plpgsql giữ kế hoạch của từng câu trong hàm theo phiên DB. Phiên nào đã chuyển câu chọn data sang generic plan TRƯỚC khi có
-- chỉ mục p2 thì vẫn giữ generic plan cũ (đọc hết data chờ rồi sắp) sau khi có chỉ mục: plancache giữ số đo custom / generic cũ qua lần làm
-- mới kế hoạch (kiểm cục bộ: 40/40 lần gọi của phiên cũ vẫn đi đường cũ; phiên mới 40/40 đi chỉ mục p2). PostgREST mở lại mọi kết nối sau
-- tối đa 30 phút nên Desktop / App Server tự được; ChatApi đi qua Supavisor, phiên DB phía sau sống lâu (đo 04/12 11:35 VN: trung vị
-- 4,2 giờ, lâu nhất 27 giờ) nên có thể giữ đường cũ nhiều giờ. ALTER FUNCTION ghi lại dòng pg_proc (giữ nguyên giá trị) nên mọi phiên
-- biên dịch lại claim ở lần gọi kế tiếp, kế hoạch tính lại từ đầu (custom plan với chỉ mục p2 rẻ hơn generic, nên không chuyển generic nữa).
-- Câu đếm hạn mức (p1) không cần bước này: generic plan của nó tự dùng chỉ mục p1 khi kế hoạch được làm mới.
--
-- ALTER FUNCTION làm PostgREST nạp lại schema (trigger pgrst_ddl_watch): CHỈ apply ngoài giờ làm việc (luật 03/12/2026 trong AGENTS.md).
-- Chạy được qua `supabase db query --linked` (một khối DO, vài mili giây) hoặc psql. Không cần gỡ: không đổi giá trị nào (bản gỡ chỉ ghi chú).
--
-- Với V722 (nhánh claude/next-day-start-time, thay thân claim 8d45e070… → c3f83e2a…): CREATE OR REPLACE của V722 cũng ghi lại dòng
-- pg_proc, nên V722 apply SAU p2 thì đã làm việc của p3 (bỏ p3, chỉ một lần nạp lại PostgREST). p3 chỉ cần khi chưa có V722, hoặc V722 đã
-- apply TRƯỚC p2; vì vậy kiểm trước nhận cả thân V722.

DO $v717_p3$
DECLARE
  v_sig regprocedure := to_regprocedure('public.aka_agent_engine_claim_target_v1(jsonb)');
  b record;
  a record;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p3_claim_plan_refresh') THEN
      RAISE EXCEPTION 'V717 p3 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF v_sig IS NULL THEN
    RAISE EXCEPTION 'V717 p3: không có public.aka_agent_engine_claim_target_v1(jsonb)';
  END IF;
  -- Chỉ có ích khi chỉ mục p2 đã dựng xong và hợp lệ.
  IF NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = to_regclass('public.idx_campaign_input_data_pending_head_v717')
                    AND x.indisvalid AND x.indisready AND x.indislive) THEN
    RAISE EXCEPTION 'V717 p3: chưa có chỉ mục p2 idx_campaign_input_data_pending_head_v717 hợp lệ, apply p2 trước';
  END IF;
  SELECT md5(pg_get_functiondef(p.oid)) AS def_md5, pg_get_userbyid(p.proowner) AS owner, p.proacl::text AS acl, p.proconfig::text AS cfg,
         p.prosecdef, p.provolatile, p.procost, p.prorows, p.proparallel, p.xmin::text AS xmin
    INTO b FROM pg_proc p WHERE p.oid = v_sig;
  -- Thân đọc 04/12/2026 (V670 đang chạy) hoặc thân V722 (bản sinh 04/12, scripts/build-v722-sql.cjs ở nhánh claude/next-day-start-time).
  -- Thân khác nghĩa là đã có CREATE OR REPLACE khác: dừng, đối chiếu lại (lần thay thân đó đã tự làm mới kế hoạch nếu chạy sau p2).
  IF b.def_md5 NOT IN ('8d45e070990c03a5a98884f5660a19e6', 'c3f83e2ac7971d8722d6942bec9a6745') THEN
    RAISE EXCEPTION 'V717 p3: thân claim không còn là bản đọc 04/12 hay bản V722 (md5 %), dừng để đối chiếu', b.def_md5;
  END IF;
  IF b.owner IS DISTINCT FROM 'postgres' OR NOT b.prosecdef OR b.provolatile <> 'v' OR b.procost <> 100 OR b.prorows <> 0 OR b.proparallel <> 'u'
     OR b.cfg IS DISTINCT FROM '{"search_path=\"\""}'
     OR b.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'V717 p3: thuộc tính claim không còn như lúc đọc (owner %, secdef %, volatile %, cost %, rows %, parallel %, config %, acl %)',
      b.owner, b.prosecdef, b.provolatile, b.procost, b.prorows, b.proparallel, b.cfg, b.acl;
  END IF;

  -- Giữ nguyên chi phí (100, như hiện tại): chỉ ghi lại dòng pg_proc.
  ALTER FUNCTION public.aka_agent_engine_claim_target_v1(jsonb) COST 100;

  SELECT md5(pg_get_functiondef(p.oid)) AS def_md5, pg_get_userbyid(p.proowner) AS owner, p.proacl::text AS acl, p.proconfig::text AS cfg,
         p.prosecdef, p.provolatile, p.procost, p.prorows, p.proparallel, p.xmin::text AS xmin
    INTO a FROM pg_proc p WHERE p.oid = v_sig;
  IF (a.def_md5, a.owner, a.acl, a.cfg, a.prosecdef, a.provolatile, a.procost, a.prorows, a.proparallel)
     IS DISTINCT FROM (b.def_md5, b.owner, b.acl, b.cfg, b.prosecdef, b.provolatile, b.procost, b.prorows, b.proparallel) THEN
    RAISE EXCEPTION 'V717 p3 postflight: thuộc tính claim đổi sau ALTER FUNCTION';
  END IF;
  IF a.xmin = b.xmin THEN
    RAISE EXCEPTION 'V717 p3 postflight: dòng pg_proc không được ghi lại (xmin %)', a.xmin;
  END IF;
END $v717_p3$;
