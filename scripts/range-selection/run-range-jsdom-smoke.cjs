// Chọn data theo khoảng STT: cùng các ca kiểm với run-range-ui-smoke.cjs (range-ui-scenarios.ts) nhưng chạy trong jsdom, cho máy
// không mở được Chromium (vd sandbox macOS chặn Mach port của Chromium / Electron). Màn thật của Desktop, IPC giả lập, không mạng.
// jsdom không tính bố cục (mọi kích thước = 0) nên không thay được bản Chromium cho phần hiển thị; phần logic, thứ tự đọc trang,
// câu báo, hộp hỏi và Hoàn tác thì giống hệt.
// Chạy: node scripts/range-selection/run-range-jsdom-smoke.cjs [màn ...]
//   JSDOM_MODULE=<thư mục gói jsdom> nếu repo này chưa cài jsdom (mặc định tìm ../akaAgentWebApp/node_modules/jsdom).
const { existsSync, readFileSync, rmSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { webcrypto } = require('node:crypto')
const { TextEncoder, TextDecoder } = require('node:util')
const { buildRangeUi, VIEWS } = require('./build-range-ui.cjs')

function loadJsdom() {
  if (process.env.JSDOM_MODULE) return require(process.env.JSDOM_MODULE)
  try { return require('jsdom') } catch { /* tìm ở repo bên cạnh */ }
  for (let dir = __dirname; dir !== dirname(dir); dir = dirname(dir)) {
    const candidate = join(dir, 'akaAgentWebApp', 'node_modules', 'jsdom')
    if (existsSync(join(candidate, 'package.json'))) return require(candidate)
  }
  throw new Error('Không tìm thấy jsdom. Đặt JSDOM_MODULE=<đường dẫn tới node_modules/jsdom>.')
}

function installBrowserStubs(window) {
  const noop = () => {}
  class ObserverStub { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  window.ResizeObserver = window.ResizeObserver || ObserverStub
  window.IntersectionObserver = window.IntersectionObserver || ObserverStub
  window.matchMedia = window.matchMedia || (query => ({ matches: false, media: query, onchange: null,
    addListener: noop, removeListener: noop, addEventListener: noop, removeEventListener: noop, dispatchEvent: () => false }))
  window.scrollTo = noop
  window.scrollBy = noop
  window.Element.prototype.scrollIntoView = noop
  window.Element.prototype.scrollTo = noop
  window.Element.prototype.scrollBy = noop
  window.HTMLElement.prototype.focus = window.HTMLElement.prototype.focus || noop
  if (!window.structuredClone) window.structuredClone = globalThis.structuredClone
  if (!window.crypto?.randomUUID) Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true })
  if (!window.TextEncoder) window.TextEncoder = TextEncoder
  if (!window.TextDecoder) window.TextDecoder = TextDecoder
  window.requestIdleCallback = window.requestIdleCallback || (cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 1))
  window.cancelIdleCallback = window.cancelIdleCallback || (id => clearTimeout(id))
  window.URL.createObjectURL = window.URL.createObjectURL || (() => 'blob:smoke')
  window.URL.revokeObjectURL = window.URL.revokeObjectURL || noop
  window.CSS = window.CSS || { supports: () => false, escape: value => String(value) }
  window.HTMLCanvasElement.prototype.getContext = () => null
  window.open = () => null
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 1100, configurable: true })
}

async function runView(jsdom, script, html, view) {
  const { JSDOM, VirtualConsole } = jsdom
  const consoleErrors = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on('jsdomError', error => {
    if (!/Not implemented/.test(String(error?.message))) consoleErrors.push(String(error?.message || error))
  })
  virtualConsole.on('error', (...args) => {
    const text = args.map(String).join(' ')
    // React cảnh báo ở chế độ dev (key, act…) không phải lỗi của tính năng: chỉ giữ lỗi ném ra.
    if (/^Error:|Uncaught/.test(text)) consoleErrors.push(text.slice(0, 400))
  })
  const dom = new JSDOM('<!doctype html><html lang="vi"><body><div id="root"></div></body></html>', {
    url: `${pathToFileURL(html).href}#${view}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole
  })
  const { window } = dom
  installBrowserStubs(window)
  try {
    window.eval(script)
    const deadline = Date.now() + 15000
    while (!window.rangeSmoke?.run) {
      if (Date.now() > deadline) throw new Error('Trang không dựng xong')
      await new Promise(r => setTimeout(r, 20))
    }
    const lines = await window.rangeSmoke.run()
    if (consoleErrors.length) throw new Error(`Lỗi trong trang:\n${consoleErrors.join('\n')}`)
    return Array.from(lines)
  } finally {
    window.close()
  }
}

async function main() {
  const views = process.argv.slice(2).length ? process.argv.slice(2) : VIEWS
  const jsdom = loadJsdom()
  const { directory, script: scriptPath, html } = await buildRangeUi()
  const script = readFileSync(scriptPath, 'utf8')
  let passed = 0
  try {
    for (const view of views) {
      const started = Date.now()
      try {
        const lines = await runView(jsdom, script, html, view)
        for (const line of lines) console.log(`PASS ${line}`)
        passed += lines.length
        console.log(`  (${view}: ${Date.now() - started} ms)`)
      } catch (error) {
        throw new Error(`[${view}] ${error.message}`)
      }
    }
    console.log(`\n${passed} nhóm kiểm đạt (jsdom)`)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
main().then(() => process.exit(process.exitCode || 0)).catch(error => { console.error(error.message || error); process.exit(1) })
