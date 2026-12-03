#!/usr/bin/env node
// Sinh migration V708 + bản gỡ: bước nhận lô của gửi dạng chia sẻ (public.aka_agent_engine_claim_batch_v1) không còn hỏng khi giới hạn
// lượt của chiến dịch lớn hơn kiểu integer.
// Trước V708: sức chứa lô tính bằng floor(<giới hạn> - <đã dùng>)::integer. Form Web cho nhập "giới hạn mỗi khung giờ" 9.999.999.999
// (lớn hơn 2.147.483.647), nên mọi lần nhận lô báo "integer out of range" sau khi lần nhận đầu đã thành công: cả giao dịch huỷ, lõi chỉ
// ghi unit_error, chiến dịch đứng "chờ xử lý" không ghi chú (67234 tổ chức 1835 từ 08:00 VN 03/12/2026, worker Fly thử lại mỗi phút).
// Gửi thường không dính (claim_target_v1 so bằng numeric). Bản mới tính cả biểu thức bằng numeric rồi mới ép: kết quả luôn ≤ v_cap
// (≤ 50) nên vừa kiểu integer; với giới hạn trong khoảng integer, kết quả giống hệt bản cũ.
// Nguồn: thân production đọc 03/12/2026 (scripts/fixtures/engine-share-batch-v708/claim-batch-live-20261203.sql, md5 kiểm trước khi thay).
// Chạy: node scripts/build-v708-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-share-batch-v708-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s).digest('hex')

const NAME = 'migration_v708_engine_share_batch_limit_overflow'
const ROLLBACK_NAME = 'rollback_v708_engine_share_batch_limit_overflow'
const SIG = 'public.aka_agent_engine_claim_batch_v1(jsonb)'
const OLD_MD5 = 'bfc9fe363e95b5992023fde42d85f1ea'
// Thuộc tính production 03/12/2026; CREATE OR REPLACE giữ chủ và quyền, câu kiểm sau vẫn so lại để chắc.
const META = {
  owner: 'postgres', secdef: true, volatility: 'v',
  config: 'search_path=""',
  acl: '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}'
}

const OLD = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-share-batch-v708/claim-batch-live-20261203.sql'), 'utf8')
if (md5(OLD) !== OLD_MD5) throw new Error(`thân production đã lưu không khớp md5 ${OLD_MD5}`)

const REPLACEMENTS = [
  [
    '      IF coalesce(v_daily, 0) > 0 THEN\n',
    '      -- Giới hạn khách nhập có thể lớn hơn kiểu integer: tính bằng numeric, chỉ ép sau khi đã kẹp về v_cap (≤ 50).\n' +
    '      IF coalesce(v_daily, 0) > 0 THEN\n'
  ],
  [
    '        v_cap := least(v_cap, greatest(1, floor(v_daily - coalesce(v_used, 0))::integer));\n',
    '        v_cap := least(v_cap::numeric, greatest(1, floor(v_daily - coalesce(v_used, 0))))::integer;\n'
  ],
  [
    '        v_cap := least(v_cap, greatest(1, floor(v_window_count - coalesce(v_used, 0))::integer));\n',
    '        v_cap := least(v_cap::numeric, greatest(1, floor(v_window_count - coalesce(v_used, 0))))::integer;\n'
  ]
]
const count = (text, part) => text.split(part).length - 1
let NEW = OLD
for (const [from, to] of REPLACEMENTS) {
  if (count(NEW, from) !== 1) throw new Error(`đoạn cần thay không xuất hiện đúng một lần: ${from.trim()}`)
  NEW = NEW.replace(from, to)
}
if (/floor\([^)]*\)::integer/.test(NEW)) throw new Error('bản mới còn floor(...)::integer')
const NEW_MD5 = md5(NEW)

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
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 03/12/2026: %', row_to_json(p);
  END IF;
END $${label}$;`

const migration = `-- V708 (03/12/2026): bước nhận lô của gửi dạng chia sẻ (public.aka_agent_engine_claim_batch_v1) tính sức chứa lô bằng numeric rồi mới ép
-- sang integer. Trước đây floor(<giới hạn> - <đã dùng>)::integer báo "integer out of range" khi giới hạn lượt ngày / khung giờ của chiến
-- dịch lớn hơn 2.147.483.647 (form cho nhập 9.999.999.999): mọi lần nhận lô hỏng, chiến dịch đứng "chờ xử lý" không ghi chú (67234).
-- Chỉ đổi hai câu tính v_cap và thêm một chú thích: với giới hạn trong khoảng integer, kết quả giống hệt; cùng chữ ký, chủ, quyền, cấu hình.
-- md5 pg_get_functiondef ${OLD_MD5} → ${NEW_MD5}. Có hiệu lực ngay cho mọi nơi gọi (Desktop, App Server, Fly).
-- Sinh bằng: node scripts/build-v708-sql.cjs   Kiểm: scripts/engine-share-batch-v708-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v708\\_%') THEN
      RAISE EXCEPTION 'V708 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
${guard('pre', OLD_MD5, 'Thân public.aka_agent_engine_claim_batch_v1 khác bản đã đọc 03/12/2026, dừng')}

${NEW};

${guard('post', NEW_MD5, 'Thân mới không như bản sinh')}
COMMIT;
`

const rollback = `-- Gỡ V708: trả public.aka_agent_engine_claim_batch_v1 về thân đọc 03/12/2026 (md5 ${OLD_MD5}). Sinh bằng scripts/build-v708-sql.cjs.
-- Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
${guard('pre', NEW_MD5, 'Thân public.aka_agent_engine_claim_batch_v1 không phải bản V708, dừng')}

${OLD};

${guard('post', OLD_MD5, 'Thân sau khi gỡ không như bản đã đọc')}
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql: ${OLD_MD5} -> ${NEW_MD5}`)
  console.log(`${ROLLBACK_NAME}.sql`)
}
module.exports = { NAME, ROLLBACK_NAME, SIG, OLD, NEW, OLD_MD5, NEW_MD5, META, migration, rollback }
