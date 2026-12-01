// V702 (câu 17235): chạy TRONG tiến trình chính của Electron thật (bởi v702-electron-smoke.cjs). Code block 2920 (bản đang chạy và V702) chạy bằng BlockExecutor +
// PageController + PageTrace thật trên cửa sổ chạy ngầm ẩn cấu hình như app (BackgroundPageManager), helpers.sleep thật. Mỗi ca một phiên riêng: mọi yêu cầu https
// của phiên trả trang giả của lần mở thứ mấy (hộp chia sẻ đóng / mở hộp chọn nhóm / không làm gì), không chạm Facebook.
import { app, BrowserWindow, session } from 'electron'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PageController } from '../../src/main/v2/runtime/pageController'
import { BlockExecutor } from '../../src/main/v2/runtime/blockExecutor'
import { PageTrace, tracePage } from '../../src/main/engineAdapters/facebook/pageTrace'

type Behavior = 'open' | 'closed' | 'network' | 'stuck'
interface Case { name: string; plan: Behavior[]; kind?: 'reel'; old: 'selected' | 'fb44'; now: 'selected' | 'fb44'; retries?: number; abortAfterMs?: number }
const CASES: Case[] = [
  { name: 'chạy bình thường: như cũ', plan: ['open'], old: 'selected', now: 'selected' },
  { name: 'Reel chạy bình thường: như cũ', plan: ['open'], kind: 'reel', old: 'selected', now: 'selected' },
  { name: 'hộp đóng một lần, lần 2 được', plan: ['closed', 'open'], old: 'fb44', now: 'selected', retries: 1 },
  { name: 'Reel: hộp đóng hai lần, lần 3 được', plan: ['closed', 'network', 'open'], kind: 'reel', old: 'fb44', now: 'selected', retries: 2 },
  { name: 'hộp đóng cả ba lần: câu lỗi và mã vết như cũ', plan: ['closed', 'closed', 'closed', 'open'], old: 'fb44', now: 'fb44' },
  { name: 'hộp mở mãi không có ô tìm: câu lỗi và mã vết như cũ', plan: ['stuck', 'open'], old: 'fb44', now: 'fb44' }
]
const data = JSON.parse(fs.readFileSync(String(process.env.V702_DATA), 'utf8')) as { old: string; now: string; elements: Record<string, string> }
const SOURCE = 'https://www.facebook.com/share/p/nguon/'
const FB44 = "waitForSelector timeout: //*[@role='dialog']{SearchAddGroupToPostInp}"

function html(kind: string | undefined, behavior: Behavior): string {
  const source = kind === 'reel'
    ? '<div role="button" tabindex="0" aria-label="Chia sẻ, 13 lượt chia sẻ" id="share">13</div>'
    : '<div role="dialog"><div role="dialog" aria-modal="true" aria-labelledby="t"><div role="button" aria-label="Chia sẻ bài viết" id="share"><span data-ad-rendering-role="share_button">Chia sẻ</span></div></div></div>'
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"></head><body><div role="banner"><div role="dialog" aria-label="Messenger">x</div></div>${source}<script>
  const box = () => document.getElementById('sharebox');
  const toast = () => { const t = document.createElement('div'); t.setAttribute('role', 'alert'); t.textContent = 'Đã xảy ra lỗi. Việc này có thể là do lỗi kỹ thuật.'; document.body.appendChild(t); setTimeout(() => t.remove(), 3000) };
  window.__selected = 0;
  document.addEventListener('click', e => {
    if (e.target.closest('#share')) { const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.id = 'sharebox';
      d.innerHTML = '<div role="button" aria-label="Chia sẻ lên nhóm" id="togroup">Nhóm</div>'; document.body.appendChild(d) }
    else if (e.target.closest('#togroup')) { const b = ${JSON.stringify(behavior)};
      if (b === 'open') setTimeout(() => box().insertAdjacentHTML('beforeend', '<input role="combobox" type="search" aria-label="Tìm kiếm nhóm"><div id="results"></div>'), 900);
      if (b === 'closed') setTimeout(() => { box().remove(); toast() }, 600);
      if (b === 'network') setTimeout(() => { box().remove(); toast() }, 4100) }
    else if (e.target.closest('[data-g]')) window.__selected++;
  });
  document.addEventListener('input', e => { if (e.target.tagName === 'INPUT' && e.target.value) document.getElementById('results').innerHTML = '<div role="button" data-g="1"><a href="https://www.facebook.com/groups/9001/">x</a><span>Nhóm</span></div>' });
  </script></body></html>`
}

async function run(code: string, c: Case, id: string): Promise<{ success: boolean; out: any; message: string; code: string; loads: number; selected: number; trace: any; ms: number }> {
  const partition = `persist:v702_${id}`
  let loads = 0
  session.fromPartition(partition).protocol.handle('https', req => {
    if (new URL(req.url).pathname !== '/share/p/nguon/') return new Response('', { status: 404 })
    loads++
    return new Response(html(c.kind, c.plan[Math.min(loads, c.plan.length) - 1]), { headers: { 'content-type': 'text/html; charset=utf-8' } })
  })
  const win = new BrowserWindow({ width: 1920, height: 1080, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
    webPreferences: { partition, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
  win.webContents.setBackgroundThrottling(false)
  try {
    const real = new PageController(win.webContents)
    const trace = new PageTrace()
    for (const [name, xpath] of Object.entries(data.elements)) trace.noteElement(name, xpath)
    trace.beginBlock([])
    const t0 = Date.now()
    const result = await new BlockExecutor().execute({ code, blockName: 'fb_select_native_share_group', timeoutMs: 180_000 }, { input: {}, page: tracePage(real, trace),
      vars: { facebookStepMs: 1000, groupShareSourceUrl: SOURCE, groupShareTarget: { name: 'Nhóm đích', keys: ['9001'], url: 'https://www.facebook.com/groups/9001' } }, signal: new AbortController().signal })
    const failure = trace.failureSignal(result.error ?? '')
    const selected = Number(await real.evaluate('return window.__selected || 0').catch(() => 0))
    return { success: result.success, out: result.success ? JSON.parse(JSON.stringify(result.output)) : null, message: result.success ? '' : failure.message,
      code: result.success ? '' : failure.code, loads, selected, trace: failure.trace, ms: Date.now() - t0 }
  } finally { win.destroy() }
}

async function main(): Promise<void> {
  let passed = 0
  let failed = 0
  await Promise.all(CASES.map(async (c, i) => {
    try {
      const before = await run(data.old, c, `old_${i}`)
      const now = await run(data.now, c, `new_${i}`)
      for (const [r, want] of [[before, c.old], [now, c.now]] as const) {
        if (want === 'selected') { assert.equal(r.success, true, r.message); assert.equal(r.out.selected, true); assert.equal(r.selected, 1) }
        else { assert.equal(r.success, false); assert.equal(r.message, FB44); assert.equal(r.code, 'wait:selector'); assert.equal(r.selected, 0); assert.equal(r.trace.sendAttempted, false) }
      }
      assert.equal(before.loads, 1)
      assert.equal(now.loads, c.now === 'selected' ? 1 + (c.retries ?? 0) : c.plan[0] === 'stuck' ? 1 : 3)
      assert.equal(now.out?.pickerRetries?.length ?? 0, c.retries ?? 0)
      if (c.retries) assert.ok(now.out.pickerRetries.every((r: any) => r.notice === true && r.closedMs > 400 && r.closedMs < 6000), JSON.stringify(now.out.pickerRetries))
      else if (now.out) assert.deepEqual(now.out, before.out)
      assert.equal(now.trace.dropped, 0)
      passed++
      console.log(`PASS Electron · ${c.name}: ${(before.ms / 1000).toFixed(1)} s → ${(now.ms / 1000).toFixed(1)} s, ${now.loads} lần mở bài, ${now.trace.ops.length} thao tác trong vết${now.out?.pickerRetries ? ' ' + JSON.stringify(now.out.pickerRetries) : ''}`)
    } catch (error) { failed++; console.log(`FAIL Electron · ${c.name}: ${(error as Error)?.stack ?? error}`) }
  }))
  console.log(`\n${passed} kiểm tra đạt${failed ? `, ${failed} lỗi` : ''}`)
  app.exit(failed ? 1 : 0)
}
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-v702-electron-')))
app.dock?.hide()
app.on('window-all-closed', () => { /* chạy tiếp tới khi main gọi app.exit */ })
app.whenReady().then(main).catch(error => { console.log(`FAIL khởi chạy: ${error?.stack ?? error}`); app.exit(1) })
