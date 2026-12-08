// V712: bỏ 3 chỉ mục thừa (migrations/migration_v712_drop_redundant_run_indexes.sql).
// Mỗi phase một lần gửi `supabase db query` qua Management API sẵn có (--linked): không mở kết nối DB mới, không đổi pool.
// DROP INDEX CONCURRENTLY không chạy trong giao dịch nên không gộp phase.
//   node scripts/apply-v712-drop-redundant-run-indexes.cjs --measure
//   node scripts/apply-v712-drop-redundant-run-indexes.cjs --apply --expect-scans=<node>,<block_name>,<target_type>
// --expect-scans là ba số idx_scan_now của lần --measure vừa xem ("-" nếu chỉ mục đã bỏ ở lần chạy trước): số đổi thì dừng.
// --workdir=<checkout đã `supabase link`> (mặc định repo chứa script; worktree không có supabase/.temp).
// --db-url=postgresql://…@127.0.0.1:<port>/<db> chỉ để diễn tập trên Postgres cục bộ.
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const { resolve, join } = require('node:path')
const { tmpdir } = require('node:os')

const root = resolve(__dirname, '..')
const NAME = 'migration_v712_drop_redundant_run_indexes'
const migration = readFileSync(join(root, 'migrations', NAME + '.sql'), 'utf8')
const phases = Object.fromEntries([...migration.matchAll(/-- @phase (\w+)\n([\s\S]*?)(?=-- @phase |$)/g)].map(m => [m[1], m[2]]))
assert.deepEqual(Object.keys(phases), ['measure_indexes', 'measure_statements', 'preflight',
  'drop_run_steps_node', 'drop_run_steps_block_name', 'drop_run_events_target_type', 'postflight'])
assert.ok(!migration.includes('$v712_history$'))
const TARGETS = ['idx_run_steps_node', 'idx_run_steps_block_name', 'idx_campaign_run_events_target_type']
const DROPS = ['drop_run_steps_node', 'drop_run_steps_block_name', 'drop_run_events_target_type']

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3)
const measureOnly = process.argv.includes('--measure')
const apply = process.argv.includes('--apply')
if (measureOnly === apply) {
  console.log('Chạy --measure (chỉ đọc) trước, rồi --apply --expect-scans=<node>,<block_name>,<target_type> với số idx_scan_now vừa xem.')
  process.exit(0)
}
let target
const dbUrl = option('db-url')
if (dbUrl) {
  assert.match(new URL(dbUrl).hostname, /^(127\.0\.0\.1|localhost|\[::1\])$/, '--db-url chỉ dùng để diễn tập trên máy cục bộ')
  target = ['--db-url', dbUrl]
} else {
  const workdir = resolve(option('workdir') || root)
  const refFile = join(workdir, 'supabase/.temp/project-ref')
  assert.ok(existsSync(refFile), `Không thấy ${refFile}: chạy từ checkout đã supabase link, hoặc thêm --workdir=<checkout đó>`)
  assert.equal(readFileSync(refFile, 'utf8').trim(), 'cgjbsmqtfhqvttudyjzq', 'Chỉ chạy trên akachat cgjbsmqtfhqvttudyjzq')
  target = ['--linked', '--workdir', workdir]
}
let expected = null
if (apply) {
  expected = (option('expect-scans') || '').split(',').map(value => value.trim())
  assert.ok(expected.length === 3 && expected.every(value => /^(\d+|-)$/.test(value)),
    '--apply cần --expect-scans=<node>,<block_name>,<target_type> (số idx_scan_now của lần --measure vừa xem, "-" nếu đã bỏ)')
}

const directory = mkdtempSync(join(tmpdir(), 'akaagent-v712-'))
function query(label, sql) {
  const file = join(directory, label + '.sql')
  writeFileSync(file, sql)
  const result = spawnSync('supabase', ['db', 'query', ...target, '--agent=no', '-f', file, '-o', 'json'],
    { encoding: 'utf8', timeout: 150000, maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0) throw new Error(`${label}: ${result.error?.message || result.stderr || result.stdout}`)
  const start = result.stdout.search(/[[{]/)
  if (start < 0) return [] // DROP / DO không trả dòng
  const value = JSON.parse(result.stdout.slice(start, Math.max(result.stdout.lastIndexOf(']'), result.stdout.lastIndexOf('}')) + 1))
  return Array.isArray(value) ? value : value.rows ?? []
}

let current = 'measure_indexes'
try {
  const indexes = query(current, phases.measure_indexes)
  console.table(indexes)
  current = 'measure_statements'
  const statements = query(current, phases.measure_statements)
  if (statements.length) console.table(statements)
  else console.log('pg_stat_statements: không có câu cấp trên cùng nào chạm hai bảng mà nhắc node_id / block_name / target_type.')
  if (apply) {
    current = 'expect-scans'
    const seen = TARGETS.map(name => {
      const row = indexes.find(item => item.index_name === name)
      return row?.present ? String(Number(row.idx_scan_now)) : '-'
    })
    const changed = TARGETS.filter((name, index) => seen[index] !== expected[index])
    if (changed.length) {
      throw new Error(`Số lượt đọc khác lần đo vừa xem (${changed.join(', ')}: ${seen.join(',')}). Tìm nguồn lượt đọc mới rồi đo lại bằng --measure.`)
    }
    current = 'preflight'
    query(current, phases.preflight)
    console.log('PASS preflight: idx_run_steps_run hợp lệ; ba chỉ mục đúng định nghĩa đã đọc (hoặc đã bỏ), không ràng buộc nào dựa vào.')
    for (const phase of DROPS) {
      current = phase
      const started = Date.now()
      query(phase, phases[phase])
      console.log(`${phase}: xong sau ${Date.now() - started} ms`)
    }
    current = 'postflight'
    query(current, phases.postflight)
    console.log('PASS postflight: ba chỉ mục đã bỏ, idx_run_steps_run hợp lệ, không còn chỉ mục INVALID trên hai bảng.')
    // Mỗi lần gửi một câu (đường --db-url của CLI không nhận nhiều câu); câu ghi sổ tự kiểm lại ba chỉ mục đã bỏ.
    current = 'record'
    const version = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    query(current, `INSERT INTO supabase_migrations.schema_migrations(version, name, statements)
SELECT '${version}', '${NAME}', ARRAY[$v712_history$${migration}$v712_history$]
 WHERE NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${NAME}')
   AND to_regclass('public.idx_run_steps_node') IS NULL
   AND to_regclass('public.idx_run_steps_block_name') IS NULL
   AND to_regclass('public.idx_campaign_run_events_target_type') IS NULL`)
    current = 'ledger'
    const ledger = query(current, `SELECT version, name, md5(statements[1]) AS statements_md5
  FROM supabase_migrations.schema_migrations WHERE name = '${NAME}'`)
    const fileMd5 = createHash('md5').update(migration).digest('hex')
    console.log(JSON.stringify({ ledger, fileMd5 }, null, 2))
    assert.equal(ledger.length, 1)
    assert.equal(ledger[0].statements_md5, fileMd5)
  }
} catch (error) {
  // Không tự dựng lại hay bỏ chỉ mục khác sau một phản hồi không rõ: lệnh bỏ bị ngắt có thể để lại chỉ mục INVALID.
  // Kiểm pg_index.indisvalid của chỉ mục đó rồi chạy lại --measure / --apply (các lệnh bỏ có IF EXISTS).
  console.error(`Dừng ở ${current}: ${error.message}`)
  process.exitCode = 1
} finally {
  rmSync(directory, { recursive: true, force: true })
}
