// V703 (câu 11890): chạy TRONG tiến trình chính của Electron thật (bởi v703-electron-smoke.cjs). Code block 2871 (bản V685 đang chạy và bản V703)
// chạy bằng BlockExecutor + PageController + PageTrace thật trên cửa sổ chạy ngầm ẩn cấu hình như app, giờ thật (ca dài nhất hơn 5 phút, các ca chạy
// cùng lúc). Mỗi ca một phiên riêng, mọi yêu cầu https trả trang nhóm giả tự đổi trạng thái theo giờ; không chạm Facebook.
import { app, BrowserWindow, session } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PageController } from '../../src/main/v2/runtime/pageController'
import { BlockExecutor } from '../../src/main/v2/runtime/blockExecutor'
import { PageTrace, tracePage } from '../../src/main/engineAdapters/facebook/pageTrace'

type Label = 'old' | 'new'
const codes = JSON.parse(fs.readFileSync(String(process.env.V703_ELECTRON_CODES), 'utf8')) as Record<Label, string>
interface Case {
  key: string
  label: Label
  /** Trạng thái trang theo mili giây kể từ lúc mở trang. */
  timeline: Array<[number, 'posting' | 'plain' | 'blocked' | 'network' | 'closed']>
  expect: RegExp | 'ok'
  /** Khoảng thời gian (giây) phải kết thúc. */
  between: [number, number]
  abortAt?: number
  destroyAt?: number
}
const CASES: Case[] = [
  { key: 'bản đang chạy: "Đang đăng", hộp đóng ở giây 75 → vẫn báo chưa đóng ở giây 60 (tái hiện)', label: 'old', timeline: [[0, 'posting'], [75_000, 'closed']], expect: /^Form đăng bài chưa đóng sau 60 giây$/, between: [59, 64] },
  { key: '"Đang đăng", hộp đóng ở giây 75 → thành công', label: 'new', timeline: [[0, 'posting'], [75_000, 'closed']], expect: 'ok', between: [74, 78] },
  { key: '"Đang đăng", hộp đóng ở giây 200 (quá lease 180 giây) → thành công', label: 'new', timeline: [[0, 'posting'], [200_000, 'closed']], expect: 'ok', between: [199, 204] },
  { key: '"Đang đăng" mãi → FB30 ở giây 300, không bị hạn 5 phút của block cắt', label: 'new', timeline: [[0, 'posting']], expect: /^Chưa xác nhận được bài đã đăng$/, between: [299, 306] },
  { key: 'hết "Đang đăng" ở giây 70, hộp còn mở → báo chưa đóng ngay', label: 'new', timeline: [[0, 'posting'], [70_000, 'plain']], expect: /^Form đăng bài chưa đóng sau 7\d giây$/, between: [69, 75] },
  { key: 'chữ "tạm thời bị chặn" ở giây 80 → FB05', label: 'new', timeline: [[0, 'posting'], [80_000, 'blocked']], expect: /^Facebook đang tạm chặn tính năng này của tài khoản$/, between: [79, 85] },
  { key: 'chữ "Network request timed out" → FB30 ở giây 60', label: 'new', timeline: [[0, 'network']], expect: /^Chưa xác nhận được bài đã đăng$/, between: [59, 64] },
  { key: 'không "Đang đăng", không chữ đỏ → FB42 ở giây 60 như cũ', label: 'new', timeline: [[0, 'plain']], expect: /^Form đăng bài chưa đóng sau 60 giây$/, between: [59, 64] },
  { key: 'thoát app ở giây 90 lúc đang chờ thêm → block dừng ngay', label: 'new', timeline: [[0, 'posting']], abortAt: 90_000, expect: /Block bị huỷ|Đã dừng chờ/, between: [89, 92] },
  { key: 'cửa sổ chạy ngầm bị đóng ở giây 90 lúc đang chờ thêm → block thoát, không treo', label: 'new', timeline: [[0, 'posting']], destroyAt: 90_000, expect: /Browser page is not connected|Cửa sổ chạy ngầm đã đóng|destroyed/i, between: [89, 95] }
]

function pageHtml(timeline: Case['timeline']): string {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>(function () {
  var t0 = Date.now(), timeline = ${JSON.stringify(timeline)}, shown = null
  var red = { blocked: 'Bạn tạm thời bị chặn thực hiện thao tác này.', network: 'Network request timed out.' }
  function html(s) {
    var main = '<div role="main"><div role="feed">bài</div></div>'
    if (s === 'closed') return main
    return '<div aria-hidden="true">' + main + '</div><div role="dialog"><form><h2>Tạo bài viết</h2><div contenteditable="true" role="textbox">Nội dung</div>'
      + '<div role="button" aria-label="Đăng"' + (s === 'posting' ? ' aria-disabled="true"' : '') + ' tabindex="0"><span>Đăng</span></div>'
      + (red[s] ? '<div><span style="color:#e41e3f">' + red[s] + '</span></div>' : '') + (s === 'posting' ? '<div role="alert"><span>Đang đăng</span></div>' : '') + '</form></div>'
  }
  function tick() { var now = Date.now() - t0, s = null; timeline.forEach(function (x) { if (x[0] <= now) s = x[1] }); if (s !== shown) { shown = s; document.getElementById('root').innerHTML = html(s) } }
  tick(); setInterval(tick, 50)
})()</script></body></html>`
}

/** Cửa sổ chạy ngầm cấu hình y như BackgroundPageManager.getOrCreate. */
function backgroundWindow(partition: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1920, height: 1080, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
    webPreferences: { partition, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }
  })
  win.webContents.setBackgroundThrottling(false)
  return win
}

async function runCase(c: Case, index: number): Promise<{ text: string; seconds: number; maxIdleMs: number; calls: number; out: Record<string, unknown> | null }> {
  const partition = `persist:v703_${index}`
  session.fromPartition(partition).protocol.handle('https', () => new Response(pageHtml(c.timeline), { headers: { 'content-type': 'text/html; charset=utf-8' } }))
  const win = backgroundWindow(partition)
  const real = new PageController(win.webContents)
  const trace = new PageTrace()
  let calls = 0
  let maxIdleMs = 0
  try {
    await win.loadURL('https://www.facebook.com/groups/v703')
    const started = Date.now()
    const page = tracePage(real, trace)
    trace.beginBlock([])
    const controller = new AbortController()
    if (c.abortAt != null) setTimeout(() => controller.abort(), c.abortAt)
    if (c.destroyAt != null) setTimeout(() => { win.destroy(); trace.abandonPending('Cửa sổ chạy ngầm đã đóng') }, c.destroyAt)
    // Bộ canh block treo của app (facebook.block_hang_minutes = 10 phút): đo khoảng không thao tác dài nhất.
    const watch = setInterval(() => { maxIdleMs = Math.max(maxIdleMs, trace.clock() - trace.lastActivityAt) }, 100)
    const counted = new Proxy(page, { get: (t, k, r) => { const v = Reflect.get(t, k, r); return typeof v === 'function' ? (...a: unknown[]) => { calls++; return v.apply(t, a) } : v } })
    // Không truyền timeoutMs: như đường chạy chiến dịch (mặc định 5 phút của BlockExecutor).
    const vars: Record<string, unknown> = { images: ['C:/a.jpg'], facebookPostPublishStartedAt: undefined }
    const result = await new BlockExecutor().execute({ code: codes[c.label], blockName: 'fb_verify_group_post_form_closed' },
      { input: {}, page: counted as PageController, vars, signal: controller.signal })
    clearInterval(watch)
    const out = result.success ? JSON.parse(JSON.stringify(result.output ?? null)) as Record<string, unknown> : null
    const text = out ? (out.ok === true ? 'ok' : String(out.message)) : String(result.error ?? '')
    return { text, seconds: (Date.now() - started) / 1000, maxIdleMs, calls, out }
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

async function main(): Promise<void> {
  let passed = 0
  let failed = 0
  await Promise.all(CASES.map(async (c, index) => {
    const name = `Electron · ${c.label === 'old' ? 'V685' : 'V703'} · ${c.key}`
    try {
      const r = await runCase(c, index)
      const info = `${r.text} @${r.seconds.toFixed(1)}s, ${r.calls} lần đọc trang, đứng lâu nhất ${r.maxIdleMs} ms${r.out && r.out.waitMs !== undefined ? `, waitMs ${r.out.waitMs}` : ''}`
      const okText = c.expect === 'ok' ? r.text === 'ok' : c.expect.test(r.text)
      if (!okText || r.seconds < c.between[0] || r.seconds > c.between[1]) throw new Error(`ra ${info}`)
      if (r.maxIdleMs > 10_000) throw new Error(`đứng không thao tác ${r.maxIdleMs} ms`)
      passed++
      console.log(`PASS ${name}: ${info}`)
    } catch (error) {
      failed++
      console.log(`FAIL ${name}: ${(error as Error)?.stack ?? error}`)
    }
  }))
  console.log(`\n${passed} kiểm tra đạt${failed ? `, ${failed} lỗi` : ''}`)
  app.exit(failed ? 1 : 0)
}

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-v703-electron-')))
app.dock?.hide()
app.on('window-all-closed', () => { /* chạy tiếp tới khi main gọi app.exit */ })
app.whenReady().then(main).catch(error => { console.log(`FAIL khởi chạy: ${error?.stack ?? error}`); app.exit(1) })
