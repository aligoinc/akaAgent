#!/usr/bin/env node
// Chạy bộ kiểm của một bản build: nhiều bài cùng lúc, bài dài chỉ chạy khi bản build đổi phần nó kiểm.
// Cách dùng và thứ tự trong quy trình build: docs/agents/reference/build-01.md.
//   node scripts/release-checks/run.cjs --work <thư mục log> --base <commit bản phát hành trước> \
//     --chat-repo <bản ChatApi đã npm ci> --chat-git <checkout git ChatApi> --webapp-repo <bản akaAgentWebApp> \
//     [--inputs <dữ liệu phát lại>] [--jobs 5] [--full] [--only a,b] [--dry-run]
// Kết quả: 03-<mã>.log, 03-checks-summary.log, 03-checks-result.json. Mã thoát 1 khi còn bài hỏng chưa giải thích.
const { spawn, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { CHECKS, LONG, SOLO, ELECTRON, KNOWN } = require('./checks.cjs')

const opts = { jobs: 5 }
for (let i = 2; i < process.argv.length; i++) {
  const name = process.argv[i].replace(/^--/, '')
  if (['full', 'dry-run'].includes(name)) opts[name] = true
  else opts[name] = process.argv[++i]
}
const fail = message => { console.error(message); process.exit(2) }
const ROOT = path.resolve(opts.root || path.join(__dirname, '..', '..'))
if (!opts.work) fail('Thiếu --work')
const WORK = path.resolve(opts.work)
const jobs = Number(opts.jobs)
const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version

const VARS = {
  ROOT, WORK,
  PG: opts.pgbin || '/opt/homebrew/opt/postgresql@17/bin',
  CHROME: opts.chrome || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  CHAT: opts['chat-repo'] && path.resolve(opts['chat-repo']),
  CHATGIT: opts['chat-git'] && path.resolve(opts['chat-git']),
  WEBAPP: opts['webapp-repo'] && path.resolve(opts['webapp-repo']),
  INPUTS: opts.inputs ? path.resolve(opts.inputs) : path.join(WORK, 'replay-inputs'),
}
const fill = text => text.replace(/\{([A-Z]+)\}/g, (all, key) => VARS[key] ?? all)

// ---- Bản build đổi gì
const glob = pattern => new RegExp('^' + pattern.replace(/[.+^$()|[\]\\{}]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*') + '$')
let changed = [], full = !!opts.full || /^\d+\.0\.0$/.test(version), fullWhy = opts.full ? '--full' : full ? `bản ${version}` : ''
if (!full) {
  if (!opts.base) fail('Thiếu --base (commit của bản phát hành trước); muốn chạy hết thì --full')
  changed = git('diff', '--name-only', opts.base, 'HEAD').split('\n').filter(Boolean)
  const before = JSON.parse(git('show', `${opts.base}:package.json`)), after = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const deps = pkg => JSON.stringify([pkg.dependencies, pkg.devDependencies])
  if (deps(before) !== deps(after)) { full = true; fullWhy = 'đổi thư viện trong package.json' }
}

// Điều kiện bắt đầu bằng "!" là loại trừ.
const matches = (patterns, file) => patterns.some(p => p[0] !== '!' && glob(p).test(file)) && !patterns.some(p => p[0] === '!' && glob(p.slice(1)).test(file))

// ---- Kiểm chính danh sách
const tracked = git('ls-files').split('\n')
const ids = new Set(CHECKS.map(row => row[0]))
if (ids.size !== CHECKS.length) fail('Danh sách có mã trùng')
for (const id of [...Object.keys(LONG), ...SOLO, ...ELECTRON, ...Object.keys(KNOWN)]) if (!ids.has(id)) fail(`Mã không có trong CHECKS: ${id}`)
for (const [id, patterns] of Object.entries(LONG))
  for (const pattern of patterns) if (pattern[0] !== '!' && !tracked.some(file => glob(pattern).test(file))) console.log(`CẢNH BÁO ${id}: điều kiện không khớp tệp nào: ${pattern}`)

// ---- Chọn bài
const only = opts.only && new Set(opts.only.split(','))
const plan = [], skipped = []
for (const [id, sec, line] of CHECKS) {
  const words = line.split(' '), env = {}
  while (/^[A-Za-z_]\w*=/.test(words[0])) { const [key, ...rest] = words.shift().split('='); env[key] = fill(rest.join('=')) }
  const argv = words.map(fill)
  const check = { id, sec, env, argv, log: path.join(WORK, `03-${id}.log`) }
  const unfilled = [...argv, ...Object.values(env)].find(text => /\{[A-Z]+\}/.test(text))
  const missing = argv.filter(text => text.startsWith(VARS.INPUTS + path.sep) && !fs.existsSync(text))
  const script = words.find(word => /\.(cjs|mjs|py|sh)$/.test(word) && word.startsWith('scripts/'))
  const hit = LONG[id] && changed.find(file => file === script || matches(LONG[id], file))
  if (only) { if (only.has(id)) plan.push(check); continue }
  if (unfilled) skipped.push([id, `thiếu tham số cho ${unfilled}`, 'missing'])
  else if (missing.length) skipped.push([id, `thiếu dữ liệu ${path.basename(missing[0])}`, 'missing'])
  else if (!full && LONG[id] && !hit) skipped.push([id, `bản này không đổi phần bài kiểm (${sec} giây)`, 'unchanged'])
  else { check.why = hit; plan.push(check) }
}
const seconds = list => list.reduce((sum, check) => sum + check.sec, 0)
console.log(`Bản ${version}${full ? `, chạy đủ bộ (${fullWhy})` : `, đổi ${changed.length} tệp so với ${opts.base}`}: chạy ${plan.length} bài (~${Math.round(seconds(plan) / 60)} phút nếu chạy lần lượt), bỏ qua ${skipped.length}.`)
for (const check of plan) if (check.why) console.log(`  bài dài ${check.id} (${check.sec} giây) chạy vì đổi ${check.why}`)
for (const [id, why] of skipped) console.log(`  bỏ qua ${id}: ${why}`)
if (opts['dry-run']) process.exit(0)

// ---- Chuẩn bị
fs.mkdirSync(WORK, { recursive: true })
const summary = path.join(WORK, '03-checks-summary.log')
const copyPatched = (from, to) => {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name), target = path.join(to, entry.name)
    if (entry.isDirectory()) copyPatched(source, target)
    else fs.writeFileSync(target, fs.readFileSync(source, 'utf8').replaceAll('__PATCHED__', path.join(WORK, 'patched')).replaceAll('__ROOT__', ROOT), { mode: 0o755 })
  }
}
copyPatched(path.join(__dirname, 'patched'), path.join(WORK, 'patched'))
const baseEnv = { ...process.env, CHAT_REPO: VARS.CHAT || '', AKA_CHAT_REPO: VARS.CHAT || '', WEBAPP_REPO: VARS.WEBAPP || '', CHROMIUM_PATH: VARS.CHROME, AKA_AGENT_REPO: ROOT }
const dirtyBefore = new Set(git('status', '--porcelain', '--untracked-files=all').split('\n'))
const clock = date => date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })
const note = line => { fs.appendFileSync(summary, line + '\n') }
fs.writeFileSync(summary, `# ${version} ${git('rev-parse', '--short', 'HEAD')} base ${opts.base || '-'} jobs ${jobs}${full ? ' đủ bộ: ' + fullWhy : ''}\n`)
for (const [id, why] of skipped) note(`${id} | BỎ QUA | ${why}`)

const started = Date.now(), results = []
function run(check, tag) {
  return new Promise(resolve => {
    const begin = new Date(), log = tag ? check.log.replace(/\.log$/, `.${tag}.log`) : check.log
    const out = fs.openSync(log, 'w')
    const child = spawn(check.argv[0], check.argv.slice(1), {
      cwd: ROOT, stdio: ['ignore', out, out], detached: true,
      env: { ...baseEnv, ...(check.argv.some(arg => arg.startsWith(path.join(WORK, 'patched'))) ? { NODE_PATH: path.join(ROOT, 'node_modules') } : {}), ...check.env },
    })
    let timedOut = false
    const kill = signal => { try { process.kill(-child.pid, signal) } catch {} }
    const timer = setTimeout(() => { timedOut = true; kill('SIGTERM'); setTimeout(() => kill('SIGKILL'), 5000).unref() }, Math.max(240, check.sec * 4) * 1000)
    const finish = code => {
      clearTimeout(timer); fs.closeSync(out)
      const end = new Date(), exit = timedOut ? 124 : code
      note(`${check.id}${tag ? ` (${tag})` : ''} | ${clock(begin)}-${clock(end)} VN | exit=${exit} | ${check.argv.join(' ').replaceAll(WORK, '{WORK}')}`)
      resolve({ exit, sec: Math.round((end - begin) / 1000), log })
    }
    child.on('error', error => { fs.writeSync(out, String(error)); finish(127) })
    child.on('exit', code => finish(code ?? 1))
  })
}

async function main() {
  const rank = check => /^typecheck/.test(check.id) ? 1e9 : check.sec
  const queue = plan.filter(check => !SOLO.has(check.id)).sort((a, b) => rank(b) - rank(a))
  const retry = []
  let electronBusy = false, running = 0
  await new Promise(resolve => {
    const pump = () => {
      while (running < jobs) {
        const index = queue.findIndex(check => !(ELECTRON.has(check.id) && electronBusy))
        if (index < 0) break
        const [check] = queue.splice(index, 1), electron = ELECTRON.has(check.id)
        if (electron) electronBusy = true
        running++
        run(check).then(result => {
          running--; if (electron) electronBusy = false
          if (result.exit !== 0 && !isKnown(check, result)) { retry.push(check); console.log(`  ${check.id}: hỏng lúc chạy song song (exit ${result.exit}), sẽ chạy lại một mình`) }
          else settle(check, result)
          pump()
        })
      }
      if (!running && !queue.length) resolve()
    }
    pump()
  })
  for (const check of plan.filter(item => SOLO.has(item.id))) settle(check, await run(check))
  for (const check of retry) { const result = await run(check, 'chạy lại'); settle(check, result, result.exit === 0 ? 'đạt khi chạy một mình' : '') }

  const ok = results.filter(row => row.status === 'ok'), known = results.filter(row => row.status === 'known'), bad = results.filter(row => row.status === 'failed')
  const minutes = ((Date.now() - started) / 60000).toFixed(1)
  const dirty = git('status', '--porcelain', '--untracked-files=all').split('\n').filter(line => !dirtyBefore.has(line))
  fs.writeFileSync(path.join(WORK, '03-checks-result.json'), JSON.stringify({ version, head: git('rev-parse', 'HEAD'), base: opts.base || null, full, fullWhy, jobs, minutes: Number(minutes), results, skipped: skipped.map(([id, why, kind]) => ({ id, why, kind })), dirty }, null, 1))
  const last = `Xong ${minutes} phút: ${ok.length} đạt, ${known.length} hỏng đã biết, ${bad.length} hỏng chưa giải thích, ${skipped.filter(row => row[2] === 'unchanged').length} bỏ qua vì không đổi, ${skipped.filter(row => row[2] === 'missing').length} bỏ qua vì thiếu dữ liệu.`
  note('# ' + last); console.log(last)
  for (const row of results) if (row.note) console.log(`  ${row.id}: ${row.note}`)
  for (const row of bad) console.log(`  HỎNG ${row.id} (exit ${row.exit}): ${row.log}`)
  if (dirty.length) console.log(`  Bài kiểm làm đổi tệp trong repo:\n    ${dirty.join('\n    ')}`)
  process.exit(bad.length ? 1 : 0)
}
const isKnown = (check, result) => KNOWN[check.id] && result.exit !== 0 && fs.readFileSync(result.log, 'utf8').includes(KNOWN[check.id][0])
function settle(check, result, text = '') {
  const status = result.exit === 0 ? 'ok' : isKnown(check, result) ? 'known' : 'failed'
  if (status === 'ok' && KNOWN[check.id]) text = 'trước đây hỏng, giờ đạt: bỏ khỏi KNOWN'
  if (status === 'known') text = KNOWN[check.id][1]
  results.push({ id: check.id, status, exit: result.exit, sec: result.sec, note: text, log: result.log })
  if (status === 'failed') console.log(`  HỎNG ${check.id} (exit ${result.exit})`)
}
main().catch(error => { console.error(error); process.exit(2) })
