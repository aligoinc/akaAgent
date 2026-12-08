-- V733 p2 bản gọn để gửi qua MCP (bản đầy đủ 62 KB: migrations/migration_v733_campaign_pause_marker_p2.sql). Cùng kết quả:
-- đọc thân claim đang chạy, kiểm md5 c3f83e2a…, chèn bước kiểm last_paused_at ngay sau chỗ trả campaign_paused (đúng patchEngine của
-- scripts/build-v733-sql.cjs), chạy lại, kiểm md5 thân mới df8abcf6… và chủ / quyền / cấu hình như bản đầy đủ.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v733\_%\_p2') THEN
      RAISE EXCEPTION 'V733 p2 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $needp1$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.auto_campaigns'::regclass AND attname = 'last_paused_at' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.auto_campaigns'::regclass AND tgname = 'trg_aka_agent_campaign_mark_paused') THEN
    RAISE EXCEPTION 'Chưa có V733 p1 (cột last_paused_at + trigger), dừng';
  END IF;
END $needp1$;
DO $patch$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_claim_target_v1(jsonb)');
  v_def text := pg_get_functiondef(v_oid);
  v_anchor text := $a$  IF c.status = 'tạm dừng' THEN RETURN jsonb_build_object('status', 'campaign_paused', 'leaseToken', v_token); END IF;
$a$;
  v_check text := $c$  -- Lượt đang giữ chỗ từ trước lần tạm dừng gần nhất của chiến dịch (khách dừng để lưu rồi cho chạy tiếp trước khi lượt kịp hỏi lại DB):
  -- lượt đó đọc cấu hình trước lúc lưu, nên kết thúc như khi chiến dịch đang tạm dừng; lượt mới giữ chỗ sau mốc và đọc cấu hình mới.
  IF v_has_lease AND l.lease_token = v_token AND l.campaign_id = v_campaign_id
     AND c.last_paused_at IS NOT NULL AND l.acquired_at < c.last_paused_at THEN
    RETURN jsonb_build_object('status', 'campaign_paused', 'leaseToken', v_token, 'campaignStatus', c.status);
  END IF;
$c$;
  v_new text;
  p record;
BEGIN
  IF md5(v_def) IS DISTINCT FROM 'c3f83e2ac7971d8722d6942bec9a6745' THEN
    RAISE EXCEPTION 'Thân claim khác bản đã đọc 07/12/2026 (md5 %), dừng', coalesce(md5(v_def), 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của claim khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'Cần đúng 1 chỗ neo trong thân claim';
  END IF;
  v_new := replace(v_def, v_anchor, v_anchor || v_check);
  EXECUTE v_new;
  IF md5(pg_get_functiondef(v_oid)) IS DISTINCT FROM 'df8abcf632bcab8afe71cd0776093c2a' THEN
    RAISE EXCEPTION 'Thân mới không như bản sinh (md5 %)', md5(pg_get_functiondef(v_oid));
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình sau khi thay khác bản cũ: %', row_to_json(p);
  END IF;
END $patch$;
COMMIT;
