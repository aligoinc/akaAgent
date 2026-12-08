#!/usr/bin/env node
// V733: lượt engine v2 đang chạy tự kết thúc khi chiến dịch bị tạm dừng sau lúc lượt bắt đầu, kể cả khi chiến dịch đã được cho chạy tiếp
// trước khi lượt kịp hỏi lại DB (phương án "Xem chiến dịch, sửa thì dừng lúc lưu", docs/CAMPAIGN_VIEW_THEN_EDIT_PLAN.md mục 6, cách 1;
// anh: "Đồng ý theo đề xuất, thực thi cho đến khi xong" 07/12/2026).
//
// Trước: bộ chạy đọc cấu hình một lần lúc mở lượt (nội dung, bước gửi, khoảng nghỉ nằm trong RAM tới hết lượt). Lượt chỉ biết chiến dịch
// bị tạm dừng nếu lúc nó hỏi DB (nhận người kế tiếp, heartbeat 60 giây) chiến dịch còn "tạm dừng". Zalo Server (VPS, Fly) đổi trạng thái
// ngay khi khách bấm (aka_agent_set_zalo_server_campaign_status không xét lượt đang chạy) và cho chạy tiếp ngay, nên dừng → lưu → chạy tiếp
// trong vài giây thì lượt đang chạy không thấy gì, gửi tiếp nội dung cũ tới hết lượt. Chiến dịch chạy trên Desktop điều khiển từ Web cũng vậy.
// Sau:
//   - p1: cột auto_campaigns.last_paused_at + trigger BEFORE UPDATE OF status ghi clock_timestamp() mỗi lần chiến dịch chuyển sang
//     "tạm dừng" (mọi đường: khách bấm trên Desktop / Web / App, chính sách lỗi của engine, bộ cũ). Không ghi lúc tạo chiến dịch.
//   - p2: aka_agent_engine_claim_target_v1: lượt đang giữ chỗ (cùng lease token, cùng chiến dịch) mà giữ chỗ từ trước mốc tạm dừng gần nhất
//     thì trả campaign_paused như khi chiến dịch đang tạm dừng. Lõi mọi bản đã xử lý campaign_paused: kết thúc lượt, nhả chỗ (runUnit.ts);
//     worker Fly coi là lượt tự hẹn (SELF_SCHEDULED), lịch trong DB quyết định lần chạy kế. Lượt mới giữ chỗ sau mốc nên chạy bình thường và
//     đọc cấu hình mới. Bước nhận lô (claim_batch_v1) gọi lại claim_target_v1 nên cũng có.
// acquired_at của lease giữ nguyên qua các lần nhận người của cùng lượt (V722), và claim đã đọc sẵn dòng chiến dịch + dòng lease (FOR UPDATE),
// nên không thêm lần đọc nào. Mốc nằm trên dòng chiến dịch, không ghi lên dòng lease (tránh khoá chéo với bước báo kết quả).
// Chưa phủ: lượt đọc cấu hình rồi mới giữ chỗ lần đầu (khoảng vài trăm ms giữa lúc đọc và lần nhận đầu) mà khách lưu trọn trong khoảng đó.
//
// Nguồn: thân claim production = bản V722 (md5 pg_get_functiondef c3f83e2a…, đọc lại 07/12/2026), dựng lại từ scripts/build-v722-sql.cjs.
// Chạy: node scripts/build-v733-sql.cjs (ghi p1, p2 + bản gỡ). Không sửa tay các file đó.
// Kiểm: CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/campaign-pause-marker-v733-smoke.cjs
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const NAME_P1 = 'migration_v733_campaign_pause_marker_p1'
const NAME_P2 = 'migration_v733_campaign_pause_marker_p2'
const ROLLBACK_NAME = 'rollback_v733_campaign_pause_marker'
const SIG = 'public.aka_agent_engine_claim_target_v1(jsonb)'
const LIVE_MD5 = 'c3f83e2ac7971d8722d6942bec9a6745'
const META = {
  owner: 'postgres', secdef: true, volatility: 'v', config: 'search_path=""',
  acl: '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}'
}

const V722 = require('./build-v722-sql.cjs')
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/campaign-next-day-start/claim-live-20261204.json'), 'utf8'))
const LIVE = V722.patchEngine(fixture.functions.find(f => f.signature === 'aka_agent_engine_claim_target_v1(jsonb)').definition)
if (md5(LIVE) !== LIVE_MD5) throw new Error(`thân claim dựng lại không khớp md5 production ${LIVE_MD5}`)

const ANCHOR = "  IF c.status = 'tạm dừng' THEN RETURN jsonb_build_object('status', 'campaign_paused', 'leaseToken', v_token); END IF;\n"
const CHECK = `  -- Lượt đang giữ chỗ từ trước lần tạm dừng gần nhất của chiến dịch (khách dừng để lưu rồi cho chạy tiếp trước khi lượt kịp hỏi lại DB):
  -- lượt đó đọc cấu hình trước lúc lưu, nên kết thúc như khi chiến dịch đang tạm dừng; lượt mới giữ chỗ sau mốc và đọc cấu hình mới.
  IF v_has_lease AND l.lease_token = v_token AND l.campaign_id = v_campaign_id
     AND c.last_paused_at IS NOT NULL AND l.acquired_at < c.last_paused_at THEN
    RETURN jsonb_build_object('status', 'campaign_paused', 'leaseToken', v_token, 'campaignStatus', c.status);
  END IF;
`

/** Vá thân claim đang có (production hoặc DB thử): chèn bước kiểm ngay sau chỗ trả campaign_paused khi chiến dịch đang tạm dừng. */
function patchEngine(def) {
  const n = def.split(ANCHOR).length - 1
  if (n !== 1) throw new Error(`claim: cần đúng 1 chỗ neo, thấy ${n}`)
  for (const need of ['v_has_lease', 'l.acquired_at', 'l.lease_token = v_token']) {
    if (!def.includes(need)) throw new Error(`claim: thân không có ${need}`)
  }
  return def.replace(ANCHOR, () => ANCHOR + CHECK)
}

const NEW = patchEngine(LIVE)
const NEW_MD5 = md5(NEW)

const TRIGGER_FN = `CREATE FUNCTION private.aka_agent_campaign_mark_paused()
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
$function$`
const TRIGGER_FN_MD5 = md5(TRIGGER_FN.replace(/^CREATE FUNCTION/, 'CREATE OR REPLACE FUNCTION') + '\n')

const ledger = (pattern, label) => `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE '${pattern}') THEN
      RAISE EXCEPTION '${label} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`

const guard = (label, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${SIG}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${META.owner}' OR p.prosecdef IS DISTINCT FROM ${META.secdef} OR p.provolatile IS DISTINCT FROM '${META.volatility}'
     OR p.proconfig IS DISTINCT FROM ARRAY['${META.config.replace(/'/g, "''")}']::text[] OR p.acl IS DISTINCT FROM '${META.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của claim khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
END $${label}$;`

const p1 = `-- V733 p1 (07/12/2026): mốc lần gần nhất chiến dịch chuyển sang "tạm dừng" (auto_campaigns.last_paused_at) + trigger ghi mốc.
-- Chỉ thêm: cột nullable (không viết lại bảng), một hàm trigger trong private, một trigger BEFORE UPDATE OF status. Không đổi dòng nào.
-- Giao dịch ngắn: ALTER / CREATE TRIGGER giữ khoá bảng auto_campaigns (bảng nóng) tới hết giao dịch, nên tách khỏi p2 (thay thân claim).
-- Sau p1, p2 dùng mốc để kết thúc lượt engine giữ chỗ từ trước mốc. Sinh bằng: node scripts/build-v733-sql.cjs. Gỡ: migrations/${ROLLBACK_NAME}.sql
-- ALTER TABLE làm PostgREST nạp lại schema: apply ngoài giờ làm việc, cùng lượt với p2.
BEGIN;
SET LOCAL lock_timeout = '3s';
${ledger('migration\\_v733\\_%\\_p1', 'V733 p1')}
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

${TRIGGER_FN};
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
  IF md5(pg_get_functiondef('private.aka_agent_campaign_mark_paused()'::regprocedure)) IS DISTINCT FROM '${TRIGGER_FN_MD5}' THEN
    RAISE EXCEPTION 'Hàm trigger không như bản sinh';
  END IF;
  IF has_function_privilege('authenticated', 'private.aka_agent_campaign_mark_paused()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated còn quyền gọi hàm trigger';
  END IF;
END $post$;
COMMIT;
`

const p2 = `-- V733 p2 (07/12/2026): public.aka_agent_engine_claim_target_v1 kết thúc lượt đang giữ chỗ từ trước lần tạm dừng gần nhất của chiến dịch
-- (auto_campaigns.last_paused_at, p1): trả campaign_paused như khi chiến dịch đang tạm dừng, kể cả khi chiến dịch đã được cho chạy tiếp.
-- Chỉ chèn một bước kiểm ngay sau "IF c.status = 'tạm dừng' THEN RETURN … campaign_paused"; phần còn lại nguyên văn.
-- md5 pg_get_functiondef ${LIVE_MD5} → ${NEW_MD5}. Cùng chữ ký, chủ, quyền, cấu hình. Có hiệu lực ngay cho mọi nơi chạy engine
-- (Desktop, App Server, Fly; claim_batch_v1 gọi lại hàm này).
-- Sinh bằng: node scripts/build-v733-sql.cjs   Kiểm: scripts/campaign-pause-marker-v733-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc, ngay sau p1.
BEGIN;
SET LOCAL lock_timeout = '3s';
${ledger('migration\\_v733\\_%\\_p2', 'V733 p2')}
DO $needp1$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.auto_campaigns'::regclass AND attname = 'last_paused_at' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.auto_campaigns'::regclass AND tgname = 'trg_aka_agent_campaign_mark_paused') THEN
    RAISE EXCEPTION 'Chưa có V733 p1 (cột last_paused_at + trigger), dừng';
  END IF;
END $needp1$;
${guard('pre', LIVE_MD5, 'Thân public.aka_agent_engine_claim_target_v1 khác bản đã đọc 07/12/2026, dừng')}

${NEW.replace(/\n$/, '')};

${guard('post', NEW_MD5, 'Thân mới không như bản sinh')}
COMMIT;
`

const rollback = `-- Gỡ V733: trả public.aka_agent_engine_claim_target_v1 về thân V722 (md5 ${LIVE_MD5}), rồi bỏ trigger, hàm trigger và cột last_paused_at.
-- Sinh bằng scripts/build-v733-sql.cjs. Thay thân hàm / ALTER TABLE làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
-- Hai giao dịch: trả thân claim trước (claim mới đọc cột), bỏ cột sau.
BEGIN;
SET LOCAL lock_timeout = '3s';
${guard('pre', NEW_MD5, 'Thân claim không phải bản V733, dừng')}

${LIVE.replace(/\n$/, '')};

${guard('post', LIVE_MD5, 'Thân claim sau khi gỡ không như bản V722')}
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';
DROP TRIGGER IF EXISTS trg_aka_agent_campaign_mark_paused ON public.auto_campaigns;
DROP FUNCTION IF EXISTS private.aka_agent_campaign_mark_paused();
ALTER TABLE public.auto_campaigns DROP COLUMN IF EXISTS last_paused_at;
COMMIT;
`

module.exports = { NAME_P1, NAME_P2, ROLLBACK_NAME, SIG, LIVE, LIVE_MD5, NEW, NEW_MD5, META, TRIGGER_FN, TRIGGER_FN_MD5, ANCHOR, CHECK, patchEngine, p1, p2, rollback }

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME_P1}.sql`), p1)
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME_P2}.sql`), p2)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME_P1}.sql md5 ${md5(p1)}`)
  console.log(`${NAME_P2}.sql md5 ${md5(p2)}`)
  console.log(`${ROLLBACK_NAME}.sql md5 ${md5(rollback)}`)
  console.log(`claim ${LIVE_MD5} → ${NEW_MD5}; trigger fn ${TRIGGER_FN_MD5}`)
}
