#!/usr/bin/env node
// Lớp nối của app (keywordBotHost.ts + keywordBotHandlers.ts + keywordBotRepository.ts thật) với electron và Supabase giả: danh sách thao tác được phép, phần gửi đi, câu lỗi, bật tắt theo gói.
//   node scripts/keyword-bot/host-smoke.cjs
'use strict'
const path = require('node:path'); const assert = require('node:assert/strict'); const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const G = globalThis.__kb = { rpc: async () => ({ data: { ok: true, data: {} }, error: null }), calls: [], handlers: {}, user: { entitlements: { facebookCore: true } }, sent: [] }
const STUB = {
  electron: "module.exports = { app: { getVersion: () => '10.9.9', getPath: () => '/tmp' }, ipcMain: { handle: (n, f) => { globalThis.__kb.handlers[n] = f } }, BrowserWindow: class {}, session: { fromPartition: () => ({ cookies: { get: async () => [] } }) }, net: {} }",
  supabaseClient: "export const getSupabaseClient = () => ({ rpc: (name, args) => ({ abortSignal: async () => { globalThis.__kb.calls.push([name, args]); return globalThis.__kb.rpc(args.p_action, args.p_payload) } }) })",
  currentUser: 'export const getCurrentUser = () => globalThis.__kb.user; export const requireCurrentUser = () => globalThis.__kb.user; export const setCurrentUser = () => {}',
  blockV2Repository: 'export const listBlocks = async () => []; export const getBlockByName = async () => null; export const getBlock = async () => null',
  elementV2Repository: 'export const resolveXpathByName = async () => "//x"'
}
async function load(file) {
  const out = await esbuild.build({ entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', logLevel: 'error', plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    for (const key of Object.keys(STUB).filter(k => k !== 'electron')) b.onResolve({ filter: new RegExp(`/${key}$`) }, () => ({ path: key, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: STUB[a.path], loader: 'js' }))
  } }] })
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports
}
let pass = 0; const failures = []
const test = async (name, fn) => { try { await fn(); pass += 1; console.log('  ok  ' + name) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n      ')) } }
async function main() {
  const { registerKeywordBotHandlers } = await load('src/main/ipc/handlers/keywordBotHandlers.ts')
  const frame = {}; const contents = { mainFrame: frame, send: (c, s) => G.sent.push([c, s]) }; const win = { webContents: contents, isDestroyed: () => false }
  const bot = registerKeywordBotHandlers(win, { proxyRuntime: { isAccountSessionPrepared: () => true }, canStartWork: () => true })
  const call = (action, payload, event = { sender: contents, senderFrame: frame }) => G.handlers['keyword-bot:call'](event, { action, payload })
  await test('chỉ khung chính của cửa sổ chính gọi được; chưa đăng nhập thì từ chối', async () => {
    await assert.rejects(call('list', {}, { sender: {}, senderFrame: frame })); await assert.rejects(call('list', {}, { sender: contents, senderFrame: {} }))
    const u = G.user; G.user = null; assert.equal((await call('list')).code, 'no_session'); G.user = u
    assert.equal(G.calls.length, 0)
  })
  await test('trang không gọi được thao tác của bộ chạy hay thao tác lạ', async () => {
    for (const a of ['runner_reserve', 'runner_report', 'runner_log', 'runner_config', '', null, 5, {}, 'drop', '__proto__', 'constructor']) assert.equal((await call(a)).ok, false, String(a))
    assert.equal(G.calls.length, 0); assert.equal((await G.handlers['keyword-bot:call']({ sender: contents, senderFrame: frame }, 'x')).ok, false)
  })
  await test('phần gửi đi: kèm app, kênh, bản quy tắc; payload của trang không ghi đè được; chữ hỏng được dọn', async () => {
    await call('get', { botId: 5, client: { kind: 'x', channels: ['zalo'], ruleFormat: 99 }, t: 'a\u0000b\ud83dc😀' })
    const [name, args] = G.calls.at(-1); assert.equal(name, 'aka_agent_desktop_keyword_bot'); assert.equal(args.p_action, 'get')
    assert.deepEqual(args.p_payload, { botId: 5, t: 'abc😀', client: { kind: 'desktop', version: '10.9.9', channels: ['facebook_messenger', 'tiktok_dm'], ruleFormat: 1 } })
    for (const bad of [null, [], 'x', 5]) { await call('list', bad); assert.deepEqual(Object.keys(G.calls.at(-1)[1].p_payload), ['client']) }
  })
  await test('câu lỗi: DB chưa có hàm, mất mạng, trả lạ, lỗi nghiệp vụ', async () => {
    G.rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }); assert.deepEqual(await call('list'), { ok: false, code: 'not_installed', message: 'Bot từ khoá đang được cập nhật.' })
    for (const r of [async () => ({ data: null, error: { code: '', message: 'fetch failed' } }), async () => { throw new Error('x') }, async () => ({ data: 'lạ', error: null }), async () => ({ data: null, error: null }), async () => ({ data: { ok: 'yes' }, error: null })]) { G.rpc = r; assert.equal((await call('list')).code, 'network') }
    G.rpc = async () => ({ data: { ok: false, code: 'name_taken', message: 'Đã có bot dùng tên này.' }, error: null }); assert.deepEqual(await call('create', {}), { ok: false, code: 'name_taken', message: 'Đã có bot dùng tên này.' })
  })
  await test('gói Facebook hoặc bật TikTok: có thì chạy (đọc cấu hình một lần), hết gói / đăng xuất thì dừng; lưu bot thì đọc lại; đọc trang thì không', async () => {
    const configs = () => G.calls.filter(c => c[1].p_action === 'runner_config').length
    G.rpc = async action => ({ data: { ok: true, data: action === 'runner_config' ? { now: new Date().toISOString(), channels: ['facebook_messenger'], bots: [], targets: [] } : {} }, error: null })
    const before = configs(); bot.sync(); await new Promise(r => setTimeout(r, 1500)); assert.equal(configs(), before + 1); assert.equal((await call('states')).data.enabled, true)
    await call('list'); await call('get', { botId: 1 }); await call('log', {}); await new Promise(r => setTimeout(r, 50)); assert.equal(configs(), before + 1)
    for (const a of ['create', 'save', 'save_accounts', 'set_enabled', 'delete', 'resume']) { const n = configs(); await call(a, {}); await new Promise(r => setTimeout(r, 30)); assert.equal(configs(), n + 1, a) }
    G.user = { entitlements: { zalo: true } }; bot.sync(); await new Promise(r => setTimeout(r, 50)); const n = configs(); await new Promise(r => setTimeout(r, 1500)); assert.equal(configs(), n); assert.deepEqual((await call('states')).data, { ready: false, enabled: false, items: [] })
    G.user = { entitlements: { facebookFanpage: true } }; bot.sync(); await new Promise(r => setTimeout(r, 100)); assert.equal(configs(), n + 1); await bot.runtime.stop()
    // Tổ chức chỉ bật TikTok (tiktok.campaigns, V782): không gói Facebook vẫn chạy bộ chạy; DB quyết kênh nào mở.
    G.user = { entitlements: { zalo: true }, tiktokEnabled: true }; bot.sync(); await new Promise(r => setTimeout(r, 100)); assert.equal(configs(), n + 2); await bot.runtime.stop()
    assert.ok(G.sent.every(([c, s]) => c === 'keyword-bot:state' && typeof s.enabled === 'boolean'))
  })
  console.log(`\n${pass} đạt, ${failures.length} hỏng`); process.exit(failures.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
