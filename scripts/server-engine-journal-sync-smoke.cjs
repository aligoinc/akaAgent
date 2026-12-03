#!/usr/bin/env node
// Sự cố App Server 03/12/2026: nhật ký engine v2 trên VPS ghi với synchronous = NORMAL, Desktop giữ FULL.
// Chạy đúng code thật của engineJournalSync.ts, không Electron. Kiểm thêm trên SQLite thật (node:sqlite) rằng NORMAL ở WAL
// không mất dòng khi tiến trình bị kill, và đo thời gian một lần ghi FULL / NORMAL trên máy chạy bài kiểm.
//   node scripts/server-engine-journal-sync-smoke.cjs
'use strict'
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { spawnSync } = require('node:child_process')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'server-journal-sync-smoke-'))

function load(relative) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText
  const file = path.join(work, relative.replace(/[\\/]/g, '__').replace(/\.ts$/, '.cjs'))
  fs.writeFileSync(file, output)
  return require(file)
}

const { resolveServerEngineJournalSync, SERVER_ENGINE_JOURNAL_SYNC_ENV } = load('src/main/engineAdapters/engineJournalSync.ts')
const results = []
function check(name, fn) {
  fn()
  results.push(name)
}

check('App Server mặc định NORMAL; AKA_AGENT_SERVER_JOURNAL_SYNC=full (không phân biệt hoa thường) trả lại FULL', () => {
  assert.equal(SERVER_ENGINE_JOURNAL_SYNC_ENV, 'AKA_AGENT_SERVER_JOURNAL_SYNC')
  assert.equal(resolveServerEngineJournalSync(undefined), 'NORMAL')
  assert.equal(resolveServerEngineJournalSync(''), 'NORMAL')
  assert.equal(resolveServerEngineJournalSync('normal'), 'NORMAL')
  assert.equal(resolveServerEngineJournalSync('off'), 'NORMAL')
  assert.equal(resolveServerEngineJournalSync('full'), 'FULL')
  assert.equal(resolveServerEngineJournalSync(' FULL '), 'FULL')
})

check('Desktop giữ FULL: nhật ký mặc định FULL, chỉ entry App Server gọi configureServerEngineJournal()', () => {
  const journal = fs.readFileSync(path.join(root, 'src/main/engineAdapters/desktopEngineJournal.ts'), 'utf8')
  assert.match(journal, /let journalSync: EngineJournalSync = 'FULL'/)
  assert.match(journal, /opened\.pragma\(`synchronous = \$\{journalSync\}`\)/)
  assert.doesNotMatch(journal, /pragma\('synchronous = FULL'\)/)
  const callers = spawnSync('git', ['grep', '-l', 'configureServerEngineJournal(', '--', 'src'], { cwd: root, encoding: 'utf8' })
  assert.equal(callers.status, 0, callers.stderr)
  assert.deepEqual(callers.stdout.trim().split('\n').sort(), [
    'src/main/engineAdapters/desktopEngineJournal.ts',
    'src/server/main/index.ts'
  ])
  const server = fs.readFileSync(path.join(root, 'src/server/main/index.ts'), 'utf8')
  const configured = server.indexOf('const engineJournalSync = configureServerEngineJournal()')
  assert.ok(configured > 0 && configured < server.indexOf('app.whenReady()'), 'App Server phải chọn mức trước khi engine chạy')
  assert.match(server, /Engine journal synchronous=\$\{engineJournalSync\}/)
})

// SQLite thật: node:sqlite (Node >= 22.13) dùng cùng định dạng WAL như better-sqlite3 của app.
let sqlite = null
try { sqlite = require('node:sqlite') } catch { /* Node cũ: bỏ qua phần đo */ }
if (sqlite) {
  const childScript = path.join(work, 'child.cjs')
  fs.writeFileSync(childScript, `
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(process.argv[2])
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA synchronous = NORMAL')
    db.exec('CREATE TABLE IF NOT EXISTS engine_journal (scope TEXT NOT NULL, id TEXT NOT NULL, entry TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (scope, id))')
    const insert = db.prepare('INSERT OR IGNORE INTO engine_journal (scope, id, entry, created_at) VALUES (?, ?, ?, ?)')
    for (let i = 0; i < 500; i++) insert.run('s', String(i), JSON.stringify({ i }), i)
    process.kill(process.pid, 'SIGKILL')
  `)

  check('WAL + NORMAL: tiến trình bị kill ngay sau khi ghi vẫn giữ đủ dòng', () => {
    const file = path.join(work, 'killed.db')
    spawnSync(process.execPath, [childScript, file], { encoding: 'utf8' })
    const db = new sqlite.DatabaseSync(file)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM engine_journal').get().n, 500)
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    db.close()
  })

  const timing = {}
  for (const mode of ['FULL', 'NORMAL']) {
    const db = new sqlite.DatabaseSync(path.join(work, `timing-${mode}.db`))
    db.exec('PRAGMA journal_mode = WAL')
    db.exec(`PRAGMA synchronous = ${mode}`)
    db.exec('CREATE TABLE engine_journal (scope TEXT NOT NULL, id TEXT NOT NULL, entry TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (scope, id))')
    const insert = db.prepare('INSERT OR IGNORE INTO engine_journal (scope, id, entry, created_at) VALUES (?, ?, ?, ?)')
    const remove = db.prepare('DELETE FROM engine_journal WHERE scope = ? AND id = ?')
    const entry = JSON.stringify({ result: 'sent', detail: 'x'.repeat(400) })
    const startedAt = process.hrtime.bigint()
    for (let i = 0; i < 200; i++) { insert.run('s', String(i), entry, i); remove.run('s', String(i)) }
    timing[mode] = Number(process.hrtime.bigint() - startedAt) / 1e6 / 400
    db.close()
  }
  console.log(`  đo trên máy này: FULL ${timing.FULL.toFixed(3)} ms/lần ghi, NORMAL ${timing.NORMAL.toFixed(3)} ms/lần ghi`)
} else {
  console.log('  bỏ qua phần SQLite thật: Node chưa có node:sqlite')
}

fs.rmSync(work, { recursive: true, force: true })
for (const name of results) console.log(`ok - ${name}`)
console.log(`${results.length} bài kiểm đạt`)
