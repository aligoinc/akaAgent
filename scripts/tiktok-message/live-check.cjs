#!/usr/bin/env electron
// THỬ THẬT TikTok - Nhắn tin: bộ chạy tiktokMessageTarget.ts + BlockExecutor + PageController + đúng code 5 block V800 trên TikTok thật,
// cửa sổ ẩn như BackgroundPageManager, phiên tài khoản lưu trong akaAgent. Không đăng nhập akaAgent, không DB (sổ đã nhắn giả trong RAM,
// mỗi lần chạy một sổ mới). Phải tắt app akaAgent.
//   Chỉ đọc (liệt kê video của người nhận, không gửi):
//     node_modules/.bin/electron scripts/tiktok-message/live-check.cjs --account 14842 --only-to ke77299 --discover
//   Gửi THẬT (chỉ khi chủ tài khoản cho phép từng lần; chỉ gửi khi người nhận đọc ra đúng --only-to):
//     ... --account 14842 --only-to ke77299 --target @ke77299 --text "…" [--image a.jpg --image b.jpg] --send-real-messages
'use strict'
const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const argv = process.argv
const arg = name => { const i = argv.indexOf('--' + name); return i > 0 ? argv[i + 1] : null }
const args = name => argv.flatMap((v, i) => v === '--' + name ? [argv[i + 1]] : [])
const ACCOUNT = Number(arg('account'))
const ONLY_TO = String(arg('only-to') || '').replace(/^@/, '').toLowerCase()
const TARGET = arg('target')
const TEXT = (arg('text') || '').replace(/\\n/g, '\n')
const IMAGES = args('image')
const SEND = argv.includes('--send-real-messages')
const DISCOVER = argv.includes('--discover')
if (!ACCOUNT || !ONLY_TO) { console.log('Cần --account và --only-to'); process.exit(2) }
if (!DISCOVER && !argv.includes('--inspect') && (!TARGET || !SEND)) { console.log('Gửi tin thật cần --target và --send-real-messages (chỉ khi chủ tài khoản đã cho phép).'); process.exit(2) }
app.setName('aka-biz-auto')
app.setPath('userData', path.join(app.getPath('appData'), 'aka-biz-auto'))
if (!app.requestSingleInstanceLock()) { console.log('App akaAgent (hoặc một script khác) đang mở phiên: tắt rồi chạy lại.'); app.exit(3) }
app.on('window-all-closed', () => {})
const { BLOCKS, ELEMENTS } = require('./blocks/index.cjs')
globalThis.__xpaths = Object.fromEntries([
  ...require('../build-v758-sql.cjs').ELEMENTS, ...require('../build-v782-sql.cjs').ELEMENTS, ...ELEMENTS
].map(e => [e.name, e.xpath]))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a.map(x => typeof x === 'string' ? x : JSON.stringify(x)))

app.whenReady().then(async () => {
  const out = await esbuild.build({
    stdin: { resolveDir: ROOT, contents: [
      "export * from './src/main/engineAdapters/tiktok/tiktokMessageTarget'",
      "export { BlockExecutor } from './src/main/v2/runtime/blockExecutor'",
      "export { PageController } from './src/main/v2/runtime/pageController'"
    ].join('\n') },
    bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'], logLevel: 'silent',
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'e', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ loader: 'js', contents:
        'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }' }))
    } }]
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  const T = m.exports
  const win = new BrowserWindow({ width: 1920, height: 1080, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
    webPreferences: { partition: `persist:account_${ACCOUNT}`, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
  win.webContents.setAudioMuted(true)
  const page = new T.PageController(win.webContents, { immediateScripts: true })
  const watchdog = setTimeout(() => { log('quá giờ, thoát'); app.exit(9) }, 6 * 60_000)
  try {
    if (argv.includes('--inspect')) {
      // Chỉ đọc: cấu trúc các bong bóng cuối của đoạn chat với người nhận (không bấm, không gõ).
      await page.open('https://www.tiktok.com/messages?lang=vi-VN&u=' + arg('uid'), 30_000)
      await new Promise(r => setTimeout(r, 10000))
      const dump = await win.webContents.mainFrame.executeJavaScript(`(() => {
        const items = [...document.querySelectorAll('[data-e2e="dm-new-chat-item"]')].slice(-${Number(arg('last') || 4)})
        const strip = el => { const c = el.cloneNode(true); c.querySelectorAll('svg,style').forEach(x => x.remove()); c.querySelectorAll('*').forEach(x => { for (const a of [...x.attributes]) if (!/^(data-e2e|id|role|href|alt|class)$/.test(a.name)) x.removeAttribute(a.name); if (x.getAttribute('class')) x.setAttribute('class', x.getAttribute('class').slice(0, 40)) }); return c.outerHTML }
        return items.map(el => ({ html: strip(el).slice(0, 2500), imgs: [...el.querySelectorAll('img')].map(i => ({ w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height, avatar: !!i.closest('[data-e2e="chat-avatar"]'), inLink: !!i.closest('a,button') })) }))
      })()`)
      for (const d of dump) { log('ITEM', d.imgs); console.log(d.html + '\n') }
      app.exit(0)
      return
    }
    if (DISCOVER) {
      await page.open('https://www.tiktok.com/@' + ONLY_TO, 30_000)
      await new Promise(r => setTimeout(r, 6000))
      const found = await win.webContents.mainFrame.executeJavaScript(`(() => {
        const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')
        let d = null; try { d = JSON.parse(node.textContent).__DEFAULT_SCOPE__ } catch {}
        const user = d && d['webapp.user-detail'] && d['webapp.user-detail'].userInfo && d['webapp.user-detail'].userInfo.user
        const me = d && d['webapp.app-context'] && d['webapp.app-context'].user
        const links = [...new Set([...document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]')].map(a => a.href.split('?')[0]))].slice(0, 5)
        return { me: me && me.uniqueId, user: user && { id: user.id, uniqueId: user.uniqueId, nickname: user.nickname, privateAccount: user.privateAccount }, links, title: document.title }
      })()`)
      log('ĐỌC', found)
      app.exit(0)
      return
    }
    const code = Object.fromEntries(BLOCKS.map(b => [b.name, b.code]))
    if (argv.includes('--trace')) {
      // Chỉ ghi vết (không đổi luật): in từng lần đọc đoạn chat trong lúc xác nhận.
      const hook = "const view = await readChat({ ...options, confirm: true, anchor: before.anchor }).catch(() => null)"
      for (const name of Object.keys(code)) {
        if (!code[name].includes(hook)) continue
        code[name] = code[name].replace(hook, hook + "\n    helpers.log('VIEW ' + (Date.now() - start) + 'ms ' + JSON.stringify(view && { rows: view.rows.slice(-4), text: view.text, mediaDialog: view.mediaDialog, anchor: view.anchor, before: before.anchor }))")
      }
    }
    const executor = new T.BlockExecutor()
    const controller = new AbortController()
    const vars = { campaignId: 0, inputDataId: 0 }
    const book = new Set()
    let report = null
    const api = {
      signal: controller.signal, target: { id: 1, uid: TARGET }, shouldStop: () => false,
      actions: { tiktok_message: { decision: 'allow', required: true, remainingDaily: 30, remainingWindow: 9 } },
      async beginMilestone() { log('dấu sắp gửi'); return 'ok' },
      async reportMilestone(step, raw) { report = raw; return { ok: true, outcomes: [] } },
      progress(text) { log('TIẾN TRÌNH', text) }
    }
    const runBlock = async (name, input) => {
      const at = Date.now()
      const result = await executor.execute({ code: code[name], blockName: name, timeoutMs: 5 * 60_000 },
        { input: { waitMs: 30_000, ...input }, page, vars, signal: controller.signal, onLog: line => log('  block log', line.slice(0, 600)) })
      const shown = { ...input }; if (shown.files) shown.files = shown.files.length; if (shown.prepareFiles) shown.prepareFiles = shown.prepareFiles.length
      log('BLOCK', name.replace('[engine] tiktok_dm_', ''), shown, '→', result.success ? result.output : { error: result.error }, (Date.now() - at) + ' ms')
      return result.success ? { ok: true, output: result.output || {} } : { ok: false, error: result.error || 'lỗi' }
    }
    const end = await T.runTiktokMessageTarget({
      api, runBlock,
      // Khoá an toàn: người nhận đọc ra phải đúng --only-to, không thì dừng trước khi mở đoạn chat.
      wasMessaged: async uid => {
        const label = T.tiktokMessageLabel(api.target)
        if (label !== '@' + ONLY_TO) throw new Error(`Người nhận đọc ra là ${label}, không phải @${ONLY_TO}: dừng, không gửi`)
        return book.has(uid)
      },
      markMessaged: async uid => { const existed = book.has(uid); book.add(uid); log('ghi sổ (RAM)'); return { existed } },
      prepareMessage: async () => ({ content: TEXT, media: IMAGES.map(f => path.resolve(f)) })
    })
    log('KẾT QUẢ', { end, code: report && (report.ok ? 'sent' : report.signal && report.signal.errorCode), report })
  } catch (e) {
    log('LỖI', e.stack || e.message)
  } finally {
    clearTimeout(watchdog)
    win.destroy()
    app.exit(0)
  }
})
