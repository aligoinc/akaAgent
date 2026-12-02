#!/usr/bin/env node
// Sự cố App Server 02/12/2026: hàng giới hạn request DB (src/main/data/serverRequestLimiter.ts) và xoay vòng server.log
// (src/server/main/serverFileLogger.ts). Chạy đúng code thật, không mạng, không Electron.
//   node scripts/server-db-request-limiter-smoke.cjs
'use strict'
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'server-db-limiter-smoke-'))

function load(relative) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText
  const file = path.join(work, relative.replace(/[\\/]/g, '__').replace(/\.ts$/, '.cjs'))
  fs.writeFileSync(file, output)
  return require(file)
}

const { createLimitedFetch, resolveServerDbMaxConcurrency, SERVER_DB_MAX_CONCURRENT_REQUESTS_DEFAULT } =
  load('src/main/data/serverRequestLimiter.ts')
const { installServerFileLogger, takeServerFileLogStats } = load('src/server/main/serverFileLogger.ts')

const results = []
async function check(name, fn) {
  await fn()
  results.push(name)
}

const tick = () => new Promise(resolve => setImmediate(resolve))

/** Fetch giả: mỗi lần gọi trả một promise do bài kiểm tự giải; ghi lại số request đang bay lớn nhất. */
function fakeBase() {
  const calls = []
  let inFlight = 0
  let maxInFlight = 0
  const base = (input, init) => {
    inFlight += 1
    if (inFlight > maxInFlight) maxInFlight = inFlight
    return new Promise((resolve, reject) => {
      calls.push({
        input,
        init,
        resolve: value => { inFlight -= 1; resolve(value ?? new Response('ok')) },
        reject: error => { inFlight -= 1; reject(error) }
      })
    })
  }
  return { base, calls, get inFlight() { return inFlight }, get maxInFlight() { return maxInFlight } }
}

;(async () => {
  await check('đọc giới hạn từ AKA_AGENT_SERVER_DB_MAX_CONCURRENCY (10–1000), sai thì mặc định 150', async () => {
    assert.equal(SERVER_DB_MAX_CONCURRENT_REQUESTS_DEFAULT, 150)
    assert.equal(resolveServerDbMaxConcurrency(undefined), 150)
    assert.equal(resolveServerDbMaxConcurrency(''), 150)
    assert.equal(resolveServerDbMaxConcurrency('200'), 200)
    assert.equal(resolveServerDbMaxConcurrency('10'), 10)
    assert.equal(resolveServerDbMaxConcurrency('1000'), 1000)
    assert.equal(resolveServerDbMaxConcurrency('9'), 150)
    assert.equal(resolveServerDbMaxConcurrency('1001'), 150)
    assert.equal(resolveServerDbMaxConcurrency('12.5'), 150)
    assert.equal(resolveServerDbMaxConcurrency('abc'), 150)
  })

  await check('không quá giới hạn request đang bay; request chờ chạy theo thứ tự đến; số liệu hàng chờ đúng', async () => {
    let clock = 0
    const fake = fakeBase()
    const limited = createLimitedFetch(fake.base, 3, () => clock)
    const responses = Array.from({ length: 10 }, (_, i) => limited.fetch(`https://db.test/${i}`))
    await tick()
    assert.equal(fake.calls.length, 3)
    let stats = limited.takeStats()
    assert.deepEqual({ ...stats }, { active: 3, queued: 7, maxQueued: 7, waited: 7, maxWaitMs: 0 })
    clock = 250
    while (fake.calls.some(call => !call.done)) {
      const next = fake.calls.find(call => !call.done)
      next.done = true
      next.resolve()
      await tick()
      assert.ok(fake.inFlight <= 3)
    }
    await Promise.all(responses)
    assert.equal(fake.maxInFlight, 3)
    assert.deepEqual(fake.calls.map(call => call.input), Array.from({ length: 10 }, (_, i) => `https://db.test/${i}`))
    stats = limited.takeStats()
    assert.equal(stats.active, 0)
    assert.equal(stats.queued, 0)
    assert.equal(stats.waited, 0)
    assert.equal(stats.maxWaitMs, 250)
    assert.deepEqual({ ...limited.takeStats() }, { active: 0, queued: 0, maxQueued: 0, waited: 0, maxWaitMs: 0 })
  })

  await check('request đang chờ bị huỷ theo signal của nơi gọi (init.signal và Request.signal), không giữ lượt', async () => {
    const fake = fakeBase()
    const limited = createLimitedFetch(fake.base, 1)
    const first = limited.fetch('https://db.test/a')
    const viaInit = new AbortController()
    const second = limited.fetch('https://db.test/b', { signal: viaInit.signal })
    const viaRequest = new AbortController()
    const third = limited.fetch(new Request('https://db.test/c', { signal: viaRequest.signal }))
    const fourth = limited.fetch('https://db.test/d')
    await tick()
    assert.equal(limited.takeStats().queued, 3)
    viaInit.abort()
    await assert.rejects(second, error => error.name === 'AbortError')
    viaRequest.abort(new Error('timeout của nơi gọi'))
    await assert.rejects(third, /timeout của nơi gọi/)
    assert.equal(limited.takeStats().queued, 1)
    fake.calls[0].resolve()
    await first
    await tick()
    assert.deepEqual(fake.calls.map(call => call.input), ['https://db.test/a', 'https://db.test/d'])
    fake.calls[1].resolve()
    await fourth
    assert.equal(limited.takeStats().active, 0)
  })

  await check('signal đã huỷ trước khi gửi thì từ chối ngay, không gọi fetch', async () => {
    const fake = fakeBase()
    const limited = createLimitedFetch(fake.base, 2)
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(limited.fetch('https://db.test/x', { signal: controller.signal }), error => error.name === 'AbortError')
    assert.equal(fake.calls.length, 0)
    assert.equal(limited.takeStats().active, 0)
  })

  await check('fetch lỗi (mạng) vẫn nhả lượt cho request đang chờ, lỗi trả nguyên cho nơi gọi', async () => {
    const fake = fakeBase()
    const limited = createLimitedFetch(fake.base, 1)
    const failing = limited.fetch('https://db.test/fail')
    const waiting = limited.fetch('https://db.test/next')
    await tick()
    const offline = new TypeError('fetch failed')
    fake.calls[0].reject(offline)
    await assert.rejects(failing, error => error === offline)
    await tick()
    assert.equal(fake.calls.length, 2)
    fake.calls[1].resolve()
    assert.equal(await (await waiting).text(), 'ok')
    assert.equal(limited.takeStats().active, 0)
  })

  await check('server.log quá 10 MB thì xoay vòng kể cả khi đã có server.log.1 (bản cũ bị thay)', async () => {
    const dir = fs.mkdtempSync(path.join(work, 'logs-'))
    const file = path.join(dir, 'server.log')
    fs.writeFileSync(file, Buffer.alloc(10 * 1024 * 1024 + 1, 'a'))
    fs.writeFileSync(`${file}.1`, 'bản cũ\n')
    const original = { log: console.log, warn: console.warn, error: console.error }
    const sink = []
    console.log = (...args) => sink.push(args)
    console.warn = (...args) => sink.push(args)
    console.error = (...args) => sink.push(args)
    try {
      installServerFileLogger(file)
      console.log('dòng đầu sau xoay vòng')
      console.warn('dòng thứ hai')
    } finally {
      Object.assign(console, original)
    }
    assert.equal(fs.statSync(`${file}.1`).size, 10 * 1024 * 1024 + 1)
    const fresh = fs.readFileSync(file, 'utf8')
    assert.match(fresh, /\[INFO\] dòng đầu sau xoay vòng\n/)
    assert.match(fresh, /\[WARN\] dòng thứ hai\n/)
    assert.ok(fresh.length < 1024)
    const stats = takeServerFileLogStats()
    assert.equal(stats.count, 2)
    assert.ok(stats.fileBytes < 1024)
    assert.equal(sink.length, 2)
  })

  await check('không xoay vòng được (server.log.1 là thư mục) thì vẫn ghi tiếp vào server.log', async () => {
    const dir = fs.mkdtempSync(path.join(work, 'logs-blocked-'))
    const file = path.join(dir, 'server.log')
    fs.writeFileSync(file, Buffer.alloc(10 * 1024 * 1024 + 1, 'a'))
    fs.mkdirSync(`${file}.1`)
    fs.writeFileSync(path.join(`${file}.1`, 'giữ'), 'x')
    const original = { log: console.log, warn: console.warn, error: console.error }
    console.log = () => {}
    try {
      installServerFileLogger(file)
      console.log('vẫn ghi')
    } finally {
      Object.assign(console, original)
    }
    assert.ok(fs.statSync(`${file}.1`).isDirectory())
    assert.ok(fs.statSync(file).size > 10 * 1024 * 1024)
    assert.match(fs.readFileSync(file, 'utf8').slice(-64), /\[INFO\] vẫn ghi\n$/)
  })

  for (const name of results) console.log(`ok - ${name}`)
  console.log(`${results.length}/${results.length} passed`)
  fs.rmSync(work, { recursive: true, force: true })
})().catch(error => {
  console.error(error)
  process.exit(1)
})
