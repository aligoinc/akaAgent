// So luật phân loại câu trả lời của app (src/shared/zaloReplyKind.ts) với hàm DB private.aka_agent_reply_kind (bản 2: V706).
// Chạy: node scripts/assistant-sales-today/reply-kind-parity.cjs (cần PostgreSQL 16 ở /usr/lib/postgresql/16/bin hoặc PGBIN).
// 1. Các biểu thức và ngưỡng độ dài trong migration V706 phải trùng từng ký tự với REPLY_KIND_PATTERNS / REPLY_KIND_LONG / SHORT.
// 2. Cùng một bộ câu (viết tay + sinh ngẫu nhiên từ các mảnh của biểu thức + câu có emoji, xuống dòng quanh ngưỡng độ dài) phải
//    ra cùng loại ở JS và PostgreSQL.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), ts = require('typescript')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '../..')
const mod = { exports: {} }
new Function('module', 'exports', ts.transpileModule(fs.readFileSync(path.join(root, 'src/shared/zaloReplyKind.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports)
const { zaloReplyKind, REPLY_KIND_PATTERNS, REPLY_KIND_LONG, REPLY_KIND_SHORT } = mod.exports

const migration = fs.readFileSync(path.join(root, 'migrations/migration_v706_aka_assistant_sales_today_fixes.sql'), 'utf8')
const start = migration.indexOf('CREATE OR REPLACE FUNCTION private.aka_agent_reply_kind')
const fn = migration.slice(start, migration.indexOf('$function$;', start) + '$function$;'.length)
const sqlPatterns = [...fn.matchAll(/WHEN x\.tt? ~ '((?:[^']|'')*)' THEN '(\w+)'/g)].map(m => [m[2], m[1].replace(/''/g, "'")])
assert.deepEqual(Object.fromEntries(sqlPatterns), { ...REPLY_KIND_PATTERNS }, 'biểu thức trong migration khác src/shared/zaloReplyKind.ts')
assert.ok(fn.includes(`char_length(x.tt) > ${REPLY_KIND_LONG} THEN 'other'`) && fn.includes(`char_length(x.tt) <= ${REPLY_KIND_SHORT} THEN 'short'`), 'ngưỡng độ dài khác')

const types = ['webchat', 'chat.photo', 'chat.sticker', 'chat.ecard', 'chat.voice', 'share.file', 'chat.delete', 'Chat.Photo', ' webchat ', '', null]
const texts = ['', '   ', 'ok', 'Dạ', 'giá bao nhiêu vậy?', 'GIÁ BAO NHIÊU', 'Cho mình xin thông tin', 'còn hàng không shop', 'ko cần đâu',
  'k cần', 'Không có nhu cầu', 'đừng nhắn nữa', 'làm phiền quá', 'nhầm số rồi', 'Cảm ơn bạn đã liên hệ, chúng tôi sẽ phản hồi sớm',
  'Tin nhắn tự động: hiện không thể trả lời', 'auto reply', 'ib em nhé', 'sdt của em là', 'gọi lại cho anh', 'ship về Hà Nội được không',
  'Mình ở quận 7, căn 2PN giá sao em', 'hihi', 'Chào em, anh là Nam bên công ty ABC đây, hôm trước em có nhắn', 'vay 50 triệu được không',
  'có', 'Ừ', '👍', 'xem nhà cuối tuần được ko', 'đặt cọc thế nào', 'liên hệ ai', 'thích', 'không thích', 'k thích', 'hông cần nha',
  'Bên em có ưu đãi gì không?', 'xóa kết bạn đi', 'spam à', 'Sai số rồi bạn', 'không đăng ký dịch vụ này', 'cam on da lien he',
  // Bản 2: câu thật đã che (02/12/2026) và ca biên.
  'Chào bạn, bạn cần tư vấn gì ạ?', 'Chào bạn, bạn đang quan tâm tới sản phẩm nào thế? Để mình tư vấn thêm giúp bạn nhé.',
  'Em lộn địa chỉ r đó chị đâu có tiền đâu mà mua', 'Giàu rồi vay làm gì???', 'Anh cảm ơn Em nhé! Anh mua ở HLX rồi', 'M giám đốc kệ mẹ m chứ',
  'Giá ntn e', 'Tấm thơm này có không anh?', 'TƯ VẤN giùm chị nha', 'Bạn vừa kết bạn với Thuỷ', '  Bạn vừa kết bạn với X  ', 'Cái này còn k em?!',
  'St 25 lua tom\nLai mieng cpc \nBao gia cho chị nhé', 'x'.repeat(150), 'x'.repeat(151), 'giá ' + 'x'.repeat(147), 'giá ' + 'x'.repeat(146),
  '😀'.repeat(12), '😀'.repeat(13), 'ok\n', '\tok\t', ' '.repeat(3) + 'giá?' + '\n'.repeat(2), 'giá ' + '😀'.repeat(146), 'giá ' + '😀'.repeat(147)]
const fragments = Object.values(REPLY_KIND_PATTERNS).flatMap(p => p.split(/[|()]/)).map(s => s.replace(/[\^$\[\]?{}0-9,.!]/g, '').trim()).filter(Boolean)
let seed = 7
const rand = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
for (let i = 0; i < 600; i++) {
  const parts = []
  for (let k = rand(4); k >= 0; k--) parts.push(rand(3) === 0 ? texts[rand(texts.length)] : fragments[rand(fragments.length)])
  let t = parts.join(rand(2) ? ' ' : ', ')
  if (rand(5) === 0) t = t.toUpperCase()
  if (rand(6) === 0) t += '?'
  texts.push(t)
}
const cases = []
for (const text of texts) for (const type of rand(3) ? types.slice(0, 2) : types) cases.push([type, text])

const PGBIN = process.env.PGBIN || '/usr/lib/postgresql/16/bin'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reply-kind-'))
const port = String(55000 + (process.pid % 900))
const asPg = (cmd) => process.getuid && process.getuid() === 0 ? execFileSync('su', ['postgres', '-s', '/bin/bash', '-c', cmd], { encoding: 'utf8' }) : execFileSync('bash', ['-c', cmd], { encoding: 'utf8' })
fs.chmodSync(dir, 0o777)
try {
  asPg(`LC_ALL=C ${PGBIN}/initdb -D ${dir}/data -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null`)
  asPg(`LC_ALL=C ${PGBIN}/pg_ctl -D ${dir}/data -o '-p ${port} -k ${dir}' -l ${dir}/log start -w >/dev/null`)
  const sqlFile = path.join(dir, 'parity.sql')
  const json = JSON.stringify(cases).replace(/\$q\$/g, '')
  fs.writeFileSync(sqlFile, `CREATE SCHEMA IF NOT EXISTS private;\n${fn}\nSELECT coalesce(json_agg(private.aka_agent_reply_kind(c->>0, c->>1) ORDER BY o), '[]') FROM jsonb_array_elements($q$${json}$q$::jsonb) WITH ORDINALITY AS a(c, o);\n`)
  fs.chmodSync(sqlFile, 0o644)
  const out = asPg(`psql -X -q -At -v ON_ERROR_STOP=1 -h ${dir} -p ${port} -U postgres -d postgres -f ${sqlFile}`).trim().split('\n').pop()
  const sql = JSON.parse(out)
  const diff = []
  cases.forEach(([type, text], i) => { const js = zaloReplyKind(type, text); if (js !== sql[i]) diff.push({ type, text, js, sql: sql[i] }) })
  const counts = {}
  for (const v of sql) counts[v] = (counts[v] || 0) + 1
  if (diff.length) { console.error(diff.slice(0, 20)); throw new Error(`lệch ${diff.length}/${cases.length} câu`) }
  console.log(`reply-kind-parity: đạt (${cases.length} câu, ${JSON.stringify(counts)})`)
} finally {
  try { asPg(`${PGBIN}/pg_ctl -D ${dir}/data stop -m immediate >/dev/null 2>&1`) } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
}
