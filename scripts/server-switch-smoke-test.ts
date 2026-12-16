// Kiểm công tắc máy chủ Desktop (cloud / Viettel). Chạy: node scripts/run-server-switch-smoke-test.cjs
import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  getSelectedServerTarget,
  parseServerTargetAnswer,
  parseStoredServerTarget,
  resolveSupabaseUrl,
  selectDesktopServerTarget,
  SERVER_ENDPOINTS,
  SERVER_TARGET_FILE,
  type ServerTarget
} from '../src/main/data/serverTarget'
import {
  askServerTarget,
  persistServerTarget,
  SERVER_SWITCH_FLAP_GUARD_MS,
  SERVER_SWITCH_MIN_TRIGGER_GAP_MS,
  SERVER_SWITCH_RECHECK_MS,
  ServerSwitchMonitor,
  type ServerSwitchDeps
} from '../src/main/services/serverSwitchMonitor'

const root = resolve(process.env.SERVER_SWITCH_REPO || process.cwd())
const flush = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve() }
let passed = 0
async function check(name: string, run: () => Promise<void> | void): Promise<void> {
  await run()
  passed++
  console.log(`  ✓ ${name}`)
}

function parsingSmoke(): Promise<void>[] {
  return [
    check('đọc file lựa chọn: đúng / hỏng / lạ', () => {
      assert.deepEqual(parseStoredServerTarget('{"target":"viettel","changedAt":"2026-12-16T00:00:00.000Z"}'),
        { target: 'viettel', changedAt: '2026-12-16T00:00:00.000Z' })
      assert.equal(parseStoredServerTarget('{"target":"viettel"}')?.changedAt, new Date(0).toISOString())
      assert.equal(parseStoredServerTarget('{"target":"https://may-la.example"}'), null)
      assert.equal(parseStoredServerTarget('không phải json'), null)
      assert.equal(parseStoredServerTarget('null'), null)
      assert.equal(parseStoredServerTarget(''), null)
    }),
    check('chỉ nhận câu trả lời rõ: HTTP 200 + cloud/viettel', () => {
      assert.equal(parseServerTargetAnswer(200, { value: 'viettel' }), 'viettel')
      assert.equal(parseServerTargetAnswer(200, { value: 'cloud' }), 'cloud')
      assert.equal(parseServerTargetAnswer(200, null), null)
      assert.equal(parseServerTargetAnswer(200, { value: null }), null)
      assert.equal(parseServerTargetAnswer(200, { value: 'VIETTEL' }), null)
      assert.equal(parseServerTargetAnswer(200, { value: 'https://may-la.example' }), null)
      assert.equal(parseServerTargetAnswer(200, 'viettel'), null)
      assert.equal(parseServerTargetAnswer(404, { value: 'viettel' }), null)
      assert.equal(parseServerTargetAnswer(503, { value: 'viettel' }), null)
    }),
    check('địa chỉ: SUPABASE_URL thắng, rồi lựa chọn, mặc định cloud', () => {
      assert.equal(getSelectedServerTarget(), 'cloud')
      assert.equal(resolveSupabaseUrl(undefined), SERVER_ENDPOINTS.cloud)
      assert.equal(resolveSupabaseUrl(''), SERVER_ENDPOINTS.cloud)
      assert.equal(resolveSupabaseUrl('http://localhost:54321'), 'http://localhost:54321')
      assert.equal(SERVER_ENDPOINTS.cloud, 'https://cgjbsmqtfhqvttudyjzq.supabase.co')
      assert.equal(SERVER_ENDPOINTS.viettel, 'https://supabase.akabiz.biz')
      assert(Object.isFrozen(SERVER_ENDPOINTS))
    })
  ]
}

async function askSmoke(): Promise<void> {
  await check('hỏi máy chủ: đúng địa chỉ, chỉ apikey, không ném lỗi', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const reply = (status: number, body: string): typeof fetch => (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} })
      return new Response(body, { status, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch
    assert.equal(await askServerTarget('viettel', 'sb_publishable_x', reply(200, '{"value":"viettel"}')), 'viettel')
    assert.equal(calls[0].url, 'https://supabase.akabiz.biz/rest/v1/rpc/aka_agent_desktop_server_target')
    assert.equal(calls[0].init.method, 'POST')
    const headers = calls[0].init.headers as Record<string, string>
    assert.equal(headers.apikey, 'sb_publishable_x')
    assert.equal(headers.Authorization, undefined)
    assert(calls[0].init.signal instanceof AbortSignal)
    assert.equal(await askServerTarget('cloud', 'k', reply(200, '{"value":"cloud"}')), 'cloud')
    assert.equal(calls[1].url, 'https://cgjbsmqtfhqvttudyjzq.supabase.co/rest/v1/rpc/aka_agent_desktop_server_target')
    assert.equal(await askServerTarget('cloud', 'k', reply(200, 'null')), null)
    assert.equal(await askServerTarget('cloud', 'k', reply(200, '<html>')), null)
    assert.equal(await askServerTarget('cloud', 'k', reply(404, '{"code":"PGRST202"}')), null)
    assert.equal(await askServerTarget('cloud', 'k', reply(503, '{"message":"AKA_SERVER_MOVED"}')), null)
    const broken = (async () => { throw new TypeError('fetch failed') }) as typeof fetch
    assert.equal(await askServerTarget('cloud', 'k', broken), null)
  })
}

async function persistSmoke(): Promise<void> {
  await check('ghi file lựa chọn: file tạm + rename, đọc lại đúng', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'aka-server-switch-'))
    try {
      assert.equal(await persistServerTarget(directory, 'viettel', new Date('2026-12-20T17:00:00Z')), true)
      const text = await readFile(join(directory, SERVER_TARGET_FILE), 'utf8')
      assert.deepEqual(JSON.parse(text), { target: 'viettel', changedAt: '2026-12-20T17:00:00.000Z' })
      assert.deepEqual(await readdir(directory), [SERVER_TARGET_FILE])
      assert.equal(await persistServerTarget(directory, 'cloud', new Date()), true)
      assert.equal(parseStoredServerTarget(await readFile(join(directory, SERVER_TARGET_FILE), 'utf8'))?.target, 'cloud')
      if (process.platform !== 'win32' && process.getuid?.() !== 0) {
        await chmod(directory, 0o500)
        assert.equal(await persistServerTarget(directory, 'viettel', new Date()), false, 'thư mục không ghi được')
        await chmod(directory, 0o700)
        assert.equal(parseStoredServerTarget(await readFile(join(directory, SERVER_TARGET_FILE), 'utf8'))?.target, 'cloud')
      }
    } finally { await rm(directory, { recursive: true, force: true }) }
  })
}

type Answers = Partial<Record<ServerTarget, ServerTarget | null | 'throw'>>
function harness(current: ServerTarget, answers: Answers, options: { lastChangedAt?: number | null; persistOk?: boolean } = {}) {
  let clock = 1_000_000_000
  const timers: Array<{ at: number; run: () => void }> = []
  const asked: ServerTarget[] = []
  const persisted: ServerTarget[] = []
  const relaunched: ServerTarget[] = []
  const deps: ServerSwitchDeps = {
    current,
    lastChangedAt: options.lastChangedAt ?? null,
    ask: async target => {
      asked.push(target)
      const answer = answers[target]
      if (answer === 'throw') throw new Error('mạng')
      return answer ?? null
    },
    persist: async target => { persisted.push(target); return options.persistOk ?? true },
    relaunch: target => { relaunched.push(target) },
    now: () => clock,
    schedule: (run, delayMs) => { timers.push({ at: clock + delayMs, run }) },
    log: () => {}
  }
  const monitor = new ServerSwitchMonitor(deps)
  return {
    monitor, asked, persisted, relaunched, answers, timers,
    advance: async (ms: number) => {
      clock += ms
      for (const timer of timers.splice(0).filter(t => { if (t.at <= clock) return true; timers.push(t); return false })) timer.run()
      await flush()
    },
    get clock() { return clock }
  }
}

async function monitorSmoke(): Promise<void> {
  await check('máy đang dùng trả lời giống: không làm gì', async () => {
    const h = harness('cloud', { cloud: 'cloud', viettel: 'viettel' })
    assert.equal(await h.monitor.check(), 'unchanged')
    assert.deepEqual(h.asked, ['cloud'])
    assert.deepEqual(h.persisted, [])
    assert.deepEqual(h.relaunched, [])
  })
  await check('đêm chuyển: cloud trả lời viettel → ghi, khởi động lại đúng một lần', async () => {
    const h = harness('cloud', { cloud: 'viettel' })
    assert.equal(await h.monitor.check(), 'switching')
    assert.deepEqual(h.persisted, ['viettel'])
    assert.deepEqual(h.relaunched, ['viettel'])
    assert.equal(await h.monitor.check(), 'done')
    h.monitor.trigger()
    await flush()
    assert.deepEqual(h.relaunched, ['viettel'])
    assert.deepEqual(h.asked, ['cloud'])
  })
  await check('cloud đã xoá: chờ 30 giây hỏi lại, rồi mới hỏi Viettel và chuyển', async () => {
    const h = harness('cloud', { cloud: null, viettel: 'viettel' })
    assert.equal(await h.monitor.check(), 'unclear')
    assert.deepEqual(h.asked, ['cloud'], 'chưa hỏi Viettel ngay')
    assert.equal(h.timers.length, 1)
    await h.advance(SERVER_SWITCH_RECHECK_MS - 1)
    assert.deepEqual(h.relaunched, [])
    await h.advance(1)
    assert.deepEqual(h.asked, ['cloud', 'cloud', 'viettel'])
    assert.deepEqual(h.relaunched, ['viettel'])
  })
  await check('cloud chập chờn rồi trả lời lại: không hỏi Viettel, không chuyển', async () => {
    const h = harness('cloud', { cloud: 'throw', viettel: 'viettel' })
    assert.equal(await h.monitor.check(), 'unclear')
    h.answers.cloud = 'cloud'
    await h.advance(SERVER_SWITCH_RECHECK_MS)
    assert.deepEqual(h.asked, ['cloud', 'cloud'])
    assert.deepEqual(h.relaunched, [])
    h.answers.cloud = null
    assert.equal(await h.monitor.check(), 'unclear', 'lại mất: đếm 30 giây từ đầu')
    assert.deepEqual(h.asked, ['cloud', 'cloud', 'cloud'])
  })
  await check('trước đêm chuyển: Viettel chưa mở REST (404) → không chuyển', async () => {
    const h = harness('cloud', { cloud: null, viettel: null })
    await h.monitor.check()
    await h.advance(SERVER_SWITCH_RECHECK_MS)
    assert.deepEqual(h.asked, ['cloud', 'cloud', 'viettel'])
    assert.deepEqual(h.relaunched, [])
    assert.deepEqual(h.persisted, [])
  })
  await check('máy còn lại trả lời đúng máy đang dùng → không chuyển', async () => {
    const h = harness('cloud', { cloud: null, viettel: 'cloud' })
    await h.monitor.check()
    await h.advance(SERVER_SWITCH_RECHECK_MS)
    assert.deepEqual(h.relaunched, [])
  })
  await check('quay về: Viettel trả lời cloud → về cloud', async () => {
    const h = harness('viettel', { viettel: 'cloud' }, { lastChangedAt: 0 })
    assert.equal(await h.monitor.check(), 'switching')
    assert.deepEqual(h.relaunched, ['cloud'])
  })
  await check('quay về khi Viettel hỏng hẳn: sau 30 giây hỏi cloud', async () => {
    const h = harness('viettel', { viettel: 'throw', cloud: 'cloud' }, { lastChangedAt: 0 })
    await h.monitor.check()
    await h.advance(SERVER_SWITCH_RECHECK_MS)
    assert.deepEqual(h.relaunched, ['cloud'])
  })
  await check('cloud đã tắt vẫn trả lời viettel → máy ở Viettel không bị kéo về', async () => {
    const h = harness('viettel', { viettel: 'throw', cloud: 'viettel' }, { lastChangedAt: 0 })
    await h.monitor.check()
    await h.advance(SERVER_SWITCH_RECHECK_MS)
    assert.deepEqual(h.relaunched, [])
  })
  await check('vừa chuyển dưới 10 phút: giữ nguyên (chống lật qua lại)', async () => {
    const h = harness('viettel', { viettel: 'cloud' })
    const recent = harness('viettel', { viettel: 'cloud' }, { lastChangedAt: h.clock - (SERVER_SWITCH_FLAP_GUARD_MS - 1) })
    assert.equal(await recent.monitor.check(), 'held')
    assert.deepEqual(recent.persisted, [])
    assert.deepEqual(recent.relaunched, [])
    const old = harness('viettel', { viettel: 'cloud' }, { lastChangedAt: h.clock - SERVER_SWITCH_FLAP_GUARD_MS })
    assert.equal(await old.monitor.check(), 'switching')
    const skewed = harness('viettel', { viettel: 'cloud' }, { lastChangedAt: h.clock + 365 * 24 * 3600_000 })
    assert.equal(await skewed.monitor.check(), 'switching', 'mốc ở tương lai (giờ máy từng sai) không giữ mãi')
  })
  await check('không ghi được file: không khởi động lại (không vòng lặp), lần sau thử lại', async () => {
    const h = harness('cloud', { cloud: 'viettel' }, { persistOk: false })
    assert.equal(await h.monitor.check(), 'persist_failed')
    assert.deepEqual(h.relaunched, [])
    assert.equal(await h.monitor.check(), 'persist_failed')
    assert.deepEqual(h.persisted, ['viettel', 'viettel'])
  })
  await check('request lỗi dồn dập: mỗi phút kiểm tối đa một lần, lần kiểm đang chạy dùng chung', async () => {
    const h = harness('cloud', { cloud: 'cloud' })
    for (let i = 0; i < 50; i++) h.monitor.trigger()
    await flush()
    assert.deepEqual(h.asked, ['cloud'])
    await h.advance(SERVER_SWITCH_MIN_TRIGGER_GAP_MS - 1)
    h.monitor.trigger()
    await flush()
    assert.deepEqual(h.asked, ['cloud'])
    await h.advance(1)
    h.monitor.trigger()
    await flush()
    assert.deepEqual(h.asked, ['cloud', 'cloud'])
    const [a, b] = [h.monitor.check(), h.monitor.check()]
    assert.equal(a, b)
    await a
  })
  await check('hẹn kiểm lại chỉ một lần dù có nhiều lần kiểm không rõ', async () => {
    const h = harness('cloud', { cloud: null, viettel: null })
    await h.monitor.check()
    await h.advance(10_000)
    await h.monitor.check()
    assert.equal(h.timers.length, 1)
  })
}

async function wiringSmoke(): Promise<void> {
  await check('Desktop nạp lựa chọn trước mọi import khác; App Server không nạp', () => {
    const desktop = readFileSync(join(root, 'src/main/index.ts'), 'utf8')
    const firstImport = desktop.split('\n').find(line => line.startsWith('import '))
    assert.equal(firstImport, "import './data/serverTargetBootstrap'")
    assert.match(desktop, /startDesktopServerSwitch\(\(\) => mainWindow\)/)
    const server = readFileSync(join(root, 'src/server/main/index.ts'), 'utf8')
    assert(!server.includes('serverTargetBootstrap') && !server.includes('desktopServerSwitch'))
    const client = readFileSync(join(root, 'src/main/data/supabaseClient.ts'), 'utf8')
    assert(!client.includes("'https://cgjbsmqtfhqvttudyjzq.supabase.co'"), 'không còn địa chỉ cloud dán cứng')
  })
}

async function clientSmoke(): Promise<void> {
  await check('kết nối dữ liệu theo lựa chọn; lỗi mạng / 5xx báo công tắc, 200 / 4xx / tự huỷ thì không', async () => {
    delete process.env.SUPABASE_URL
    selectDesktopServerTarget('viettel')
    const client = await import('../src/main/data/supabaseClient')
    assert.equal(client.getSupabaseUrl(), SERVER_ENDPOINTS.viettel)
    assert.equal(client.isDesktopServerSwitchAvailable(), true)
    let troubles = 0
    client.onDesktopServerTrouble(() => { troubles++ })
    const seen: string[] = []
    let mode: 'ok' | '503' | '404' | 'throw' | 'hang' = 'ok'
    const original = globalThis.fetch
    globalThis.fetch = (async (input: string | URL | Request) => {
      const request = input instanceof Request ? input : new Request(input)
      seen.push(request.url)
      if (mode === 'throw') throw new TypeError('fetch failed')
      if (mode === 'hang') {
        await new Promise((_, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason)))
      }
      const status = mode === '503' ? 503 : mode === '404' ? 404 : 200
      return new Response(status === 200 ? '{"value":null}' : '{"message":"x"}',
        { status, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch
    try {
      const call = (signal?: AbortSignal) => {
        const builder = client.getSupabaseClient().rpc('aka_agent_desktop_startup_policy')
        return signal ? builder.abortSignal(signal) : builder
      }
      await call()
      assert.equal(troubles, 0)
      assert(seen[0].startsWith('https://supabase.akabiz.biz/rest/v1/rpc/aka_agent_desktop_startup_policy'))
      mode = '404'; await call(); assert.equal(troubles, 0)
      mode = '503'; await call(); assert.equal(troubles, 1)
      mode = 'throw'; await call(); assert.equal(troubles, 2)
      mode = 'hang'
      const controller = new AbortController()
      const pending = call(controller.signal)
      setTimeout(() => controller.abort(), 10)
      await pending
      assert.equal(troubles, 2, 'bên gọi tự huỷ không tính là máy chủ lỗi')
      client.onDesktopServerTrouble(() => { throw new Error('bên nghe lỗi') })
      mode = '503'
      const { error } = await call()
      assert(error, 'bên gọi vẫn nhận đúng lỗi 503')
    } finally {
      globalThis.fetch = original
      client.onDesktopServerTrouble(null)
    }
  })
}

async function main(): Promise<void> {
  console.log('Công tắc máy chủ Desktop')
  await Promise.all(parsingSmoke())
  await askSmoke()
  await persistSmoke()
  await monitorSmoke()
  await wiringSmoke()
  await clientSmoke()
  console.log(`Đạt ${passed} nhóm.`)
}

main().catch(error => { console.error(error); process.exitCode = 1 })
