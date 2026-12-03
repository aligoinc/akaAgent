#!/usr/bin/env node
// Sinh migration V713 + bản gỡ: trigger aka_agent_enqueue_campaign_detail_automations (AFTER INSERT / UPDATE trên auto_campaign_details)
// không ghi lại dòng danh mục trạng thái (auto_campaign_action_detail_statuses) khi dòng đó đã đúng.
// Trước V713: mỗi dòng kết quả chạy INSERT … ON CONFLICT DO NOTHING rồi UPDATE … SET updated_at lên đúng một dòng danh mục của cặp
// (loại chiến dịch, thao tác, trạng thái), kể cả khi không đổi gì. UPDATE giữ khoá dòng tới hết giao dịch ghi kết quả, nên mọi lần ghi
// cùng cặp (vd "thành công" của Tìm SĐT trong Nhắn tin theo SĐT, ~2,4 lần/giây, của mọi khách) xếp hàng chờ nhau; lần nào chờ quá trần
// (Desktop 3 giây) thì cả lần ghi kết quả bị huỷ (EXCEPTION WHEN OTHERS không bắt lỗi quá giờ). Production 24 giờ tới 03/12/2026 16:30 VN:
// 83 lần quá giờ trong trigger này, 65 lần ở hai câu trên dòng danh mục; 14 ngày ~370 lần, tăng dần.
// Bản mới: đọc trước (không khoá); dòng đã có, đang bật, cùng nhãn, đã có status_id (hoặc không có status_id nào để điền) thì bỏ qua cả
// INSERT lẫn UPDATE. Mọi trường hợp khác chạy nguyên hai câu cũ. Kết quả các cột khác updated_at giữ nguyên; không ai đọc updated_at
// của bảng này (rà 03/12/2026: Desktop, WebApp, ChatApi, CRM, gateway, các hàm DB).
// Nguồn: thân production đọc 03/12/2026 (scripts/fixtures/detail-status-catalog-v713/enqueue-live-20261203.sql, md5 kiểm trước khi thay).
// Chạy: node scripts/build-v713-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/detail-status-catalog-v713-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s).digest('hex')

const NAME = 'migration_v713_detail_status_catalog_skip_unchanged'
const ROLLBACK_NAME = 'rollback_v713_detail_status_catalog_skip_unchanged'
const SIG = 'public.aka_agent_enqueue_campaign_detail_automations()'
const OLD_MD5 = '8f00d3496adbc0f1a82c5261f7824018'
// Thuộc tính production 03/12/2026; CREATE OR REPLACE giữ chủ và quyền, câu kiểm sau vẫn so lại để chắc.
const META = {
  owner: 'postgres', secdef: true, volatility: 'v',
  config: 'search_path=pg_catalog, public',
  acl: '{postgres=X/postgres,service_role=X/postgres}'
}

const OLD = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/detail-status-catalog-v713/enqueue-live-20261203.sql'), 'utf8')
if (md5(OLD) !== OLD_MD5) throw new Error(`thân production đã lưu không khớp md5 ${OLD_MD5}`)

const BLOCK_START = '    INSERT INTO public.auto_campaign_action_detail_statuses (\n'
const BLOCK_END = '      AND status_mapping.is_delete = false;\n'
const count = (text, part) => text.split(part).length - 1
if (count(OLD, BLOCK_START) !== 1) throw new Error('câu INSERT danh mục không xuất hiện đúng một lần')
if (count(OLD, BLOCK_END) !== 1) throw new Error('cuối câu UPDATE danh mục không xuất hiện đúng một lần')
const start = OLD.indexOf(BLOCK_START)
const end = OLD.indexOf(BLOCK_END, start) + BLOCK_END.length
const block = OLD.slice(start, end)
if (!block.includes('ON CONFLICT DO NOTHING;') || !block.includes('UPDATE public.auto_campaign_action_detail_statuses AS status_mapping')) {
  throw new Error('khối danh mục không như bản đã đọc')
}
if (!OLD.slice(end).startsWith('  EXCEPTION\n    WHEN OTHERS THEN\n')) throw new Error('khối danh mục không nằm ngay trước EXCEPTION')

const indented = block.split('\n').map(line => (line ? '  ' + line : line)).join('\n')
const GUARD = [
  '    -- A catalog row that already says exactly this needs no write. Writing it anyway (only to move',
  '    -- updated_at) locked the shared row until the end of the result write, so every concurrent write of',
  '    -- the same action + status waited on it. Missing, deleted, inactive or relabelled rows, and rows that',
  '    -- can still take a semantic status, go through the original INSERT + UPDATE below.',
  '    IF NOT EXISTS (',
  '      SELECT 1',
  '      FROM public.auto_campaign_action_detail_statuses AS status_mapping',
  '      WHERE status_mapping.campaign_action_id = v_source_action_id',
  '        AND status_mapping.action_code IS NOT DISTINCT FROM NEW.action_code',
  '        AND lower(status_mapping.status_value) = lower(NEW.status)',
  '        AND status_mapping.is_delete = false',
  '        AND status_mapping.is_active = true',
  '        AND status_mapping.label = NEW.status',
  '        AND (status_mapping.status_id IS NOT NULL OR v_semantic_status_id IS NULL)',
  '    ) THEN',
  ''
].join('\n')
const NEW = OLD.slice(0, start) + GUARD + indented + '    END IF;\n' + OLD.slice(end)
const NEW_MD5 = md5(NEW)
if (count(NEW, 'IF NOT EXISTS (') !== count(OLD, 'IF NOT EXISTS (') + 1) throw new Error('bản mới thêm chưa đúng một khối kiểm')
// Ngoài khối danh mục, thân mới phải trùng từng ký tự với thân cũ.
if (NEW.slice(0, start) !== OLD.slice(0, start) || NEW.slice(NEW.length - (OLD.length - end)) !== OLD.slice(end)) {
  throw new Error('bản mới đổi ngoài khối danh mục')
}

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
     OR p.proconfig IS DISTINCT FROM ARRAY['${META.config}']::text[] OR p.acl IS DISTINCT FROM '${META.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 03/12/2026: %', row_to_json(p);
  END IF;
END $${label}$;`

// Trigger trên auto_campaign_details phải còn nguyên (hàm được gọi qua trigger này).
const triggerGuard = label => `DO $${label}$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_campaign_details'::regclass
      AND tgname = 'trg_aka_agent_enqueue_campaign_detail_automations'
      AND tgfoid = to_regprocedure('${SIG}')
      AND tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'Trigger trg_aka_agent_enqueue_campaign_detail_automations không còn như bản đã đọc 03/12/2026, dừng';
  END IF;
END $${label}$;`

const migration = `-- V713 (03/12/2026): trigger aka_agent_enqueue_campaign_detail_automations (AFTER INSERT / UPDATE trên auto_campaign_details) không ghi lại
-- dòng danh mục trạng thái auto_campaign_action_detail_statuses khi dòng đó đã đúng. Trước đây mỗi dòng kết quả chạy INSERT … ON CONFLICT
-- DO NOTHING rồi UPDATE … SET updated_at lên đúng một dòng danh mục, kể cả khi không đổi gì; UPDATE giữ khoá dòng tới hết giao dịch ghi
-- kết quả nên mọi lần ghi cùng (loại chiến dịch, thao tác, trạng thái) của mọi khách xếp hàng chờ nhau, chờ quá trần (Desktop 3 giây)
-- là cả lần ghi kết quả bị huỷ (24 giờ tới 03/12/2026 16:30 VN: 83 lần quá giờ trong trigger, 65 lần ở hai câu danh mục).
-- Bản mới đọc trước (không khoá): dòng đã có, đang bật, cùng nhãn, đã có status_id (hoặc không có status_id nào để điền) thì bỏ qua;
-- mọi trường hợp khác chạy nguyên hai câu cũ. Mọi cột trừ updated_at cho kết quả như cũ; không nơi nào đọc updated_at của bảng này.
-- md5 pg_get_functiondef ${OLD_MD5} → ${NEW_MD5}. Chủ, quyền, cấu hình, trigger giữ nguyên.
-- Sinh bằng: node scripts/build-v713-sql.cjs   Kiểm: scripts/detail-status-catalog-v713-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v713\\_%') THEN
      RAISE EXCEPTION 'V713 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
${guard('pre', OLD_MD5, 'Thân public.aka_agent_enqueue_campaign_detail_automations khác bản đã đọc 03/12/2026, dừng')}
${triggerGuard('trg')}

${NEW};

${guard('post', NEW_MD5, 'Thân mới không như bản sinh')}
COMMIT;
`

const rollback = `-- Gỡ V713: trả public.aka_agent_enqueue_campaign_detail_automations về thân đọc 03/12/2026 (md5 ${OLD_MD5}). Sinh bằng scripts/build-v713-sql.cjs.
-- Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
${guard('pre', NEW_MD5, 'Thân public.aka_agent_enqueue_campaign_detail_automations không phải bản V713, dừng')}

${OLD};

${guard('post', OLD_MD5, 'Thân sau khi gỡ không như bản đã đọc')}
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  fs.writeFileSync(path.join(ROOT, 'scripts/fixtures/detail-status-catalog-v713/enqueue-v713.sql'), NEW)
  console.log(`${NAME}.sql: ${OLD_MD5} -> ${NEW_MD5}`)
  console.log(`${ROLLBACK_NAME}.sql`)
}
module.exports = { NAME, ROLLBACK_NAME, SIG, OLD, NEW, OLD_MD5, NEW_MD5, META, migration, rollback }
