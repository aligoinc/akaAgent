-- V733 p1 (07/12/2026): mốc lần gần nhất chiến dịch chuyển sang "tạm dừng" (auto_campaigns.last_paused_at) + trigger ghi mốc.
-- Chỉ thêm: cột nullable (không viết lại bảng), một hàm trigger trong private, một trigger BEFORE UPDATE OF status. Không đổi dòng nào.
-- Giao dịch ngắn: ALTER / CREATE TRIGGER giữ khoá bảng auto_campaigns (bảng nóng) tới hết giao dịch, nên tách khỏi p2 (thay thân claim).
-- Sau p1, p2 dùng mốc để kết thúc lượt engine giữ chỗ từ trước mốc. Sinh bằng: node scripts/build-v733-sql.cjs. Gỡ: migrations/rollback_v733_campaign_pause_marker.sql
-- ALTER TABLE làm PostgREST nạp lại schema: apply ngoài giờ làm việc, cùng lượt với p2.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v733\_%\_p1') THEN
      RAISE EXCEPTION 'V733 p1 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.auto_campaigns'::regclass AND attname = 'last_paused_at' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'auto_campaigns.last_paused_at đã có, dừng';
  END IF;
  IF to_regprocedure('private.aka_agent_campaign_mark_paused()') IS NOT NULL THEN
    RAISE EXCEPTION 'private.aka_agent_campaign_mark_paused() đã có, dừng';
  END IF;
END $pre$;

ALTER TABLE public.auto_campaigns ADD COLUMN last_paused_at timestamptz;
COMMENT ON COLUMN public.auto_campaigns.last_paused_at IS 'Lần gần nhất chiến dịch chuyển sang "tạm dừng" (trigger trg_aka_agent_campaign_mark_paused, V733). Bước nhận người của engine v2 kết thúc lượt giữ chỗ từ trước mốc này.';

CREATE FUNCTION private.aka_agent_campaign_mark_paused()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
-- Mốc lần gần nhất chiến dịch chuyển sang "tạm dừng" (từ trạng thái khác). Bước nhận người của engine v2 dùng mốc này để kết thúc lượt
-- đã giữ chỗ từ trước mốc, kể cả khi chiến dịch đã được cho chạy tiếp.
BEGIN
  IF NEW.status = 'tạm dừng' AND OLD.status IS DISTINCT FROM 'tạm dừng' THEN
    NEW.last_paused_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.aka_agent_campaign_mark_paused() FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_campaign_mark_paused() FROM %I', r);
    END IF;
  END LOOP;
END $acl$;

CREATE TRIGGER trg_aka_agent_campaign_mark_paused BEFORE UPDATE OF status ON public.auto_campaigns
  FOR EACH ROW EXECUTE FUNCTION private.aka_agent_campaign_mark_paused();

DO $post$
BEGIN
  IF md5(pg_get_functiondef('private.aka_agent_campaign_mark_paused()'::regprocedure)) IS DISTINCT FROM 'd7e07410d3fac9587c24f861f68deab3' THEN
    RAISE EXCEPTION 'Hàm trigger không như bản sinh';
  END IF;
  IF has_function_privilege('authenticated', 'private.aka_agent_campaign_mark_paused()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated còn quyền gọi hàm trigger';
  END IF;
END $post$;
COMMIT;
