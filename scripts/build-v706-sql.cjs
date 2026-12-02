#!/usr/bin/env node
// Sinh migrations/migration_v706_aka_assistant_sales_today_fixes.sql + rollback_v706_...: ba lỗi tìm ra khi kiểm thử "việc bán hàng
// hôm nay" trên dữ liệu thật 02/12/2026 (docs akaAgentWebApp AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 15):
//  1. aka_agent_assistant_sales_today_v1 lấy 300 dòng tương tác mới nhất rồi mới gộp theo người: một người có nhiều dòng (gửi nhiều
//     tin) nên nhân viên lớn bị đếm thiếu khách đang chờ (1988: 35 / 67, 2420: 73 / 112). Nâng lên 3.000 (lớn nhất đo được 919).
//     Cùng lỗi ở aka_agent_proactive_detect_replies (A5, 100 dòng) → 1.000.
//  2. Tin hệ thống "Bạn vừa kết bạn với …" của Chat là message_type webchat, media_action msginfo.actionlist (29% "câu trả lời đầu
//     tiên" trong 20 ngày): hai hàm trên coi là câu trả lời thật. Bỏ như bộ đọc trên máy (isZaloNonReplyMessage).
//  3. private.aka_agent_reply_kind bản 2: sinh từ src/shared/zaloReplyKind.ts (REPLY_KIND_PATTERNS, REPLY_KIND_LONG/SHORT).
// Thân hai hàm plpgsql lấy nguyên văn từ V700 / V701 (md5 trùng production đọc 02/12/2026), chỉ thay đúng các đoạn dưới.
// Dùng: node scripts/build-v706-sql.cjs
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), ts = require('typescript')
const root = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const v700 = read('migrations/migration_v700_aka_assistant_sales_today.sql')
const v701 = read('migrations/migration_v701_aka_assistant_reply_waiting.sql')

const kindModule = { exports: {} }
new Function('module', 'exports', ts.transpileModule(read('src/shared/zaloReplyKind.ts'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(kindModule, kindModule.exports)
const K = kindModule.exports

function fn(src, header, delim) {
  const start = src.indexOf(header)
  if (start < 0 || src.indexOf(header, start + 1) >= 0) throw new Error(`không tìm thấy duy nhất ${header}`)
  const a = src.indexOf(`AS ${delim}`, start) + `AS ${delim}`.length
  const b = src.indexOf(`${delim};`, a)
  return { head: src.slice(start, a), body: src.slice(a, b), tail: `${delim};` }
}
function replace(text, from, to, times = 1) {
  const n = text.split(from).length - 1
  if (n !== times) throw new Error(`đoạn cần thay xuất hiện ${n} lần (cần ${times}): ${from.slice(0, 70)}`)
  return text.split(from).join(to)
}

const OLD = { kind: '55b281ca74ec0f59929e031f4d368f1b', today: '96dfa071ef243c75dc0351357e9e6016', detect: '6939503955bf0abe610997a241f0eb4b' }
const kind = fn(v700, 'CREATE OR REPLACE FUNCTION private.aka_agent_reply_kind(', '$function$')
const today = fn(v700, 'CREATE OR REPLACE FUNCTION public.aka_agent_assistant_sales_today_v1(', '$function$')
const detect = fn(v701, 'CREATE FUNCTION private.aka_agent_proactive_detect_replies(', '$fn$')
for (const [k, f] of Object.entries({ kind, today, detect })) if (md5(f.body) !== OLD[k]) throw new Error(`thân ${k} trong repo khác production`)

const ACTIONLIST = `AND coalesce(m.media_action, '') <> 'msginfo.actionlist'`
let todayBody = today.body
todayBody = replace(todayBody, `ORDER BY e.responded_at DESC LIMIT 300)`, `ORDER BY e.responded_at DESC LIMIT 3000)`)
todayBody = replace(todayBody, `ORDER BY e.friended_at DESC LIMIT 300)`, `ORDER BY e.friended_at DESC LIMIT 3000)`)
todayBody = replace(todayBody,
  `                            AND m.message_type NOT IN ('chat.ecard', 'chat.delete', 'chat.undo')\n                          ORDER BY m.zalo_sent_at, m.id LIMIT 1) fi ON true`,
  `                            AND m.message_type NOT IN ('chat.ecard', 'chat.delete', 'chat.undo')\n                            ${ACTIONLIST}\n                          ORDER BY m.zalo_sent_at, m.id LIMIT 1) fi ON true`)
let detectBody = detect.body
detectBody = replace(detectBody, `ORDER BY e.responded_at DESC LIMIT 100) y`, `ORDER BY e.responded_at DESC LIMIT 1000) y`, 2)
detectBody = replace(detectBody,
  `                              AND m.message_type NOT IN ('chat.ecard', 'chat.delete', 'chat.undo')\n                            ORDER BY m.zalo_sent_at, m.id LIMIT 1) fi ON true`,
  `                              AND m.message_type NOT IN ('chat.ecard', 'chat.delete', 'chat.undo')\n                              ${ACTIONLIST}\n                            ORDER BY m.zalo_sent_at, m.id LIMIT 1) fi ON true`)

const lit = s => { if (s.includes("'") || s.includes('\\')) throw new Error('biểu thức có dấu nháy / gạch ngược'); return `'${s}'` }
const list = a => a.map(x => `'${x}'`).join(', ')
const P = K.REPLY_KIND_PATTERNS
const kindBody = `
  SELECT CASE
    WHEN x.ty IN (${list(K.REPLY_KIND_SYSTEM_TYPES)}) THEN 'system'
    WHEN x.ty IN (${list(K.REPLY_KIND_MEDIA_TYPES)}) AND x.tt = '' THEN 'media'
    WHEN x.tt ~ ${lit(P.system)} THEN 'system'
    WHEN x.t ~ ${lit(P.auto)} THEN 'auto'
    WHEN x.t ~ ${lit(P.refusal)} THEN 'refusal'
    WHEN char_length(x.tt) > ${K.REPLY_KIND_LONG} THEN 'other'
    WHEN x.t ~ ${lit(P.interest)} THEN 'interest'
    WHEN char_length(x.tt) <= ${K.REPLY_KIND_SHORT} THEN 'short'
    ELSE 'other'
  END
  FROM (SELECT lower(btrim(coalesce(p_type, ''))) AS ty, lower(coalesce(p_text, '')) AS t,
               btrim(lower(coalesce(p_text, '')), E' \\t\\n\\r') AS tt) x
`
const NEW = { kind: md5(kindBody), today: md5(todayBody), detect: md5(detectBody) }
const detectHead = detect.head.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
const SIG = { kind: 'private.aka_agent_reply_kind(text,text)', today: 'public.aka_agent_assistant_sales_today_v1(bigint,bigint)',
  detect: 'private.aka_agent_proactive_detect_replies(timestamptz)' }
const check = (want, label) => Object.keys(SIG).map(k => `  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('${SIG[k]}')) IS DISTINCT FROM '${want[k]}' THEN
    RAISE EXCEPTION 'V706: thân % ${label} khác bản đã kiểm', '${k}';
  END IF;`).join('\n')
const ACL = `SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(array_to_string(p.proacl, ','), ''), ' | ' ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p WHERE p.oid IN (${Object.values(SIG).map(s => `to_regprocedure('${s}')`).join(', ')})`

function migration(name, from, to, bodies, ledgerCheck) {
  return `-- ${name}
-- Sinh bằng node scripts/build-v706-sql.cjs, không sửa tay. Chỉ thay thân 3 hàm (CREATE OR REPLACE giữ quyền, chủ, SECURITY DEFINER);
-- làm PostgREST nạp lại schema một lần: áp ngoài giờ cao điểm. md5 thân trước / sau: reply_kind ${from.kind} → ${to.kind},
-- sales_today_v1 ${from.today} → ${to.today}, detect_replies ${from.detect} → ${to.detect}.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TEMP TABLE v706_acl ON COMMIT DROP AS SELECT (${ACL.replace(/\n    /g, ' ')}) AS acl;

DO $pre$
BEGIN
${ledgerCheck}
${check(from, 'trước')}
END
$pre$;

${kind.head.replace('CREATE OR REPLACE FUNCTION', 'CREATE OR REPLACE FUNCTION')}${bodies.kind}${kind.tail}

${today.head}${bodies.today}${today.tail}

${detectHead}${bodies.detect}${detect.tail}

DO $post$
BEGIN
${check(to, 'sau')}
  IF (${ACL}) IS DISTINCT FROM (SELECT acl FROM v706_acl) THEN
    RAISE EXCEPTION 'V706: quyền gọi hàm đổi';
  END IF;
END
$post$;

COMMIT;
`
}
const header = `migration_v706_aka_assistant_sales_today_fixes: Trợ lý aka "việc bán hàng hôm nay", ba lỗi tìm ra khi kiểm thử trên dữ liệu thật
-- 02/12/2026 (docs akaAgentWebApp AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 15): đếm thiếu khách đang chờ (LIMIT trước khi gộp theo người),
-- tin hệ thống Chat "Bạn vừa kết bạn với …" (msginfo.actionlist) bị tính là câu trả lời, luật phân loại câu trả lời bản 2
-- (src/shared/zaloReplyKind.ts; đọc tay câu trả lời thật: "hỏi giá" đúng khoảng 27% → 90%). Gỡ: rollback_v706_….`
const ledger = `  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v701_aka_assistant_reply_waiting') THEN
    RAISE EXCEPTION 'V706 cần V701 trước';
  END IF;
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v706_%') THEN
    RAISE EXCEPTION 'V706 đã có trong sổ migration, không chạy lại';
  END IF;`
fs.writeFileSync(path.join(root, 'migrations/migration_v706_aka_assistant_sales_today_fixes.sql'),
  migration(header, OLD, NEW, { kind: kindBody, today: todayBody, detect: detectBody }, ledger))
fs.writeFileSync(path.join(root, 'migrations/rollback_v706_aka_assistant_sales_today_fixes.sql'),
  migration('Gỡ V706: trả thân 3 hàm về V700 / V701 (không xoá dòng sổ migration).', NEW, OLD,
    { kind: kind.body, today: today.body, detect: detect.body }, '  -- gỡ: không kiểm sổ'))
console.log(JSON.stringify({ OLD, NEW }))
