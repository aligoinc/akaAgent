// Electron thật: node scripts/server-switch-electron-smoke.cjs  (cần node_modules/.bin/electron)
const { mkdtempSync, readFileSync, rmSync, existsSync } = require('fs')
const { tmpdir } = require('os')
const { join, resolve } = require('path')
const { spawnSync } = require('child_process')
const { buildSync } = require('esbuild')
const assert = require('assert/strict')

const root = resolve(__dirname, '..')
const electron = require(join(root, 'node_modules/electron'))
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

function scenario(dialogMode) {
  const dir = mkdtempSync(join(tmpdir(), 'aka-server-switch-electron-'))
  try {
    const bundle = join(dir, 'harness.cjs')
    buildSync({ entryPoints: [join(__dirname, 'server-switch-electron-harness.ts')], outfile: bundle, bundle: true,
      platform: 'node', format: 'cjs', target: 'node20', external: ['electron'], logLevel: 'warning' })
    const env = { ...process.env, SWITCH_TEST_DIR: dir, SWITCH_TEST_DIALOG: dialogMode, ELECTRON_ENABLE_LOGGING: '0' }
    delete env.SUPABASE_URL
    delete env.ELECTRON_RUN_AS_NODE
    const started = Date.now()
    const first = spawnSync(electron, [bundle], { cwd: dir, env, stdio: 'ignore', timeout: 60_000 })
    const events = () => existsSync(join(dir, 'events.jsonl'))
      ? readFileSync(join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []
    for (let i = 0; i < 300 && !events().some(e => e.phase === 'after' && ['done', 'error', 'timeout'].includes(e.event)); i++) sleep(100)
    const all = events()
    const before = all.filter(e => e.phase === 'before')
    const after = all.filter(e => e.phase === 'after')
    assert.equal(first.status, 0, `lần mở đầu thoát mã ${first.status}`)
    assert.equal(before.find(e => e.event === 'url').url, 'https://cgjbsmqtfhqvttudyjzq.supabase.co')
    assert.equal(before.find(e => e.event === 'url').available, true)
    assert(before.some(e => e.event === 'fetch' && e.url === 'https://cgjbsmqtfhqvttudyjzq.supabase.co/rest/v1/rpc/aka_agent_desktop_server_target'))
    const dialog = before.find(e => e.event === 'dialog')
    assert.deepEqual([dialog.message, dialog.detail, dialog.buttons], ['Hệ thống đã chuyển máy chủ.',
      'Ứng dụng sẽ tự khởi động lại sau 15 giây để kết nối máy chủ mới.', ['Khởi động lại ngay']])
    assert.equal(before.filter(e => e.event === 'relaunch').length, 1, 'khởi động lại đúng một lần')
    const relaunchAt = before.find(e => e.event === 'relaunch').at
    if (dialogMode === 'hang') assert(relaunchAt - dialog.at >= 14_500, 'không bấm nút thì tự khởi động lại sau 15 giây')
    else assert(relaunchAt - dialog.at < 2_000, 'bấm nút thì khởi động lại ngay')
    const stored = JSON.parse(readFileSync(join(dir, 'userData', 'server-target.json'), 'utf8'))
    assert.equal(stored.target, 'viettel')
    assert.equal(after.find(e => e.event === 'url')?.url, 'https://supabase.akabiz.biz', 'lần mở sau dùng địa chỉ Viettel')
    assert(after.some(e => e.event === 'fetch' && e.url.startsWith('https://supabase.akabiz.biz/rest/v1/rpc/aka_agent_desktop_startup_policy')))
    assert(!after.some(e => e.event === 'fetch' && e.url.startsWith('https://cgjbsmqtfhqvttudyjzq')), 'lần mở sau không gọi cloud')
    assert(after.some(e => e.event === 'done'))
    console.log(`  ✓ hộp báo ${dialogMode === 'hang' ? 'không ai bấm (tự khởi động lại sau 15 giây)' : 'bấm nút'}: chuyển và mở lại bằng Electron thật (${Math.round((Date.now() - started) / 1000)} giây)`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

console.log('Công tắc máy chủ trong Electron thật')
scenario('click')
scenario('hang')
console.log('Đạt 2 kịch bản.')
