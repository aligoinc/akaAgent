#!/usr/bin/env electron
// THỬ THẬT, CHỈ ĐỌC, chạy lâu: bộ chạy thật (keywordBotRuntime.ts) + cửa sổ tin nhắn TikTok thật (tiktokDmSession.ts, block V782) trên tiktok.com, DB giả
// luôn trả "không gửi" (không bao giờ mở cửa sổ gửi). Kiểm kết nối nhận tin giữ được bao lâu, có báo nhầm "không nghe được", bộ nhớ có tăng dần không.
// Chạy trên BẢN CHÉP phiên tài khoản (không giữ khoá chung của app akaAgent):
//   node_modules/.bin/electron scripts/keyword-bot/tiktok-live-soak.cjs --account 14842 --minutes 120 --copy-session [--report-every 10]
'use strict'
const { app } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
const ACCOUNT = Number(arg('account'))
const MINUTES = Number(arg('minutes', 120))
const EVERY = Number(arg('report-every', 10))
if (!ACCOUNT) { console.log('Cần --account <mã tài khoản TikTok>'); process.exit(2) }
app.setName('aka-biz-auto')
const real = path.join(app.getPath('appData'), 'aka-biz-auto')
if (process.argv.includes('--copy-session')) {
  // Chép phiên (bỏ bộ nhớ đệm) sang thư mục riêng: cookie mã hoá bằng khoá chung của app trên máy (Keychain), đọc được ở thư mục khác.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tt-soak-'))
  const from = path.join(real, 'Partitions', `account_${ACCOUNT}`)
  const to = path.join(dir, 'Partitions', `account_${ACCOUNT}`)
  fs.mkdirSync(to, { recursive: true })
  execFileSync('rsync', ['-a', '--exclude', 'Cache', '--exclude', 'Code Cache', '--exclude', 'GPUCache', '--exclude', 'DawnGraphiteCache', '--exclude', 'DawnWebGPUCache',
    '--exclude', 'Service Worker/CacheStorage', from + '/', to + '/'])
  app.setPath('userData', dir)
} else {
  app.setPath('userData', real)
  if (!app.requestSingleInstanceLock()) { console.log('App akaAgent (hoặc script khác) đang mở phiên: tắt rồi chạy lại, hoặc dùng --copy-session.'); app.exit(3) }
}
app.on('window-all-closed', () => {})
const V782 = require('../build-v782-sql.cjs')
globalThis.__xpaths = Object.assign(Object.fromEntries(V782.ELEMENTS.map(e => [e.name, e.xpath])), {
  tiktok_captcha: "//*[@id='captcha-verify-container' or @id='captcha-verify-container-main-page' or contains(@class,'captcha-verify') or contains(@class,'captcha_verify')] | //iframe[contains(@src,'captcha')]"
})
const t0 = Date.now()
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), `+${Math.round((Date.now() - t0) / 60000)}p`, ...a.map(x => typeof x === 'string' ? x : JSON.stringify(x)))
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function load(entry) {
  const out = await esbuild.build({
    stdin: { resolveDir: ROOT, contents: entry }, bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'],
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'e', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }', loader: 'js' }))
    } }]
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}

app.whenReady().then(async () => {
  const { TiktokDmSession, readTiktokDmListenConfig, KeywordBotRuntime } = await load([
    "export * from './src/main/services/keywordBot/tiktokDmSession'",
    "export { KeywordBotRuntime } from './src/main/services/keywordBot/keywordBotRuntime'"
  ].join('\n'))
  const config = await readTiktokDmListenConfig(V782.BLOCKS[0].code)
  const stats = { events: 0, customer: 0, own: 0, reserve: 0, log: 0, warns: {}, states: {}, sends: 0, opens: 0, lastPackets: 0 }
  let session = null
  const COND = keywords => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords })
  const runtime = new KeywordBotRuntime({
    active: () => true, canStartWork: () => true, mono: () => performance.now(), sleep,
    loadConfig: async () => ({
      now: new Date().toISOString(), channels: ['tiktok_dm'],
      bots: [{ id: 1, revision: 1, replyWhenStaffAnswered: false, rules: [{ id: 11, revision: 1, name: 'Thử', conditions: [COND(['akabot', 'giá', 'còn hàng', 'shop'])], matchWholeWord: true, matchIgnoreAccents: true }] }],
      targets: [{ accountId: ACCOUNT, channel: 'tiktok_dm', endpointKey: '', botId: 1, accountName: 'TikTok thử', proxyId: null, waitSeconds: 20, pausedUntil: null, pauseCode: null, settings: {} }]
    }),
    // Không bao giờ cho gửi: bộ chạy ghi lượt "không gửi", không mở cửa sổ gửi.
    reserve: async p => { stats.reserve += 1; log('XIN GỬI (DB giả từ chối)', { q: p.questionKey, text: p.questionText.slice(0, 60) }); return { decision: 'skip', reason: 'bot_disabled', runId: stats.reserve } },
    report: async () => ({ status: 'skipped', applied: true }),
    log: async items => { stats.log += items.length; for (const item of items) log('NHẬT KÝ', { status: item.status, reason: item.reasonCode, text: item.questionText.slice(0, 60) }) },
    isRpcMissing: () => false,
    createSession: target => {
      const inner = new TiktokDmSession(target.accountId, { blocks: { listenConfig: async () => config, replyCode: async () => { throw new Error('chỉ đọc') } }, isSessionPrepared: () => true })
      session = inner
      return {
        identity: () => inner.identity(), isListenerOpen: () => inner.isListenerOpen(), probe: () => inner.probe(),
        openListener: async () => { stats.opens += 1; log('MỞ TRANG NGHE lần', stats.opens); return inner.openListener() },
        drain: async () => {
          const d = await inner.drain()
          stats.lastPackets = d.packets
          for (const { event, realtime } of d.events) {
            stats.events += 1
            if (event.kind === 'own') stats.own += 1; else stats.customer += 1
            if (Date.now() - event.atMs < 10 * 60_000) log('TIN', { kind: event.kind, uid: event.uid, text: event.text.slice(0, 60), realtime, delayMs: Date.now() - event.atMs })
          }
          return d
        },
        closeListener: () => inner.closeListener(), captureListener: async () => {},
        send: async () => { stats.sends += 1; throw new Error('Bài chỉ đọc không được gửi') },
        closeIdleSender: () => {}, destroy: () => inner.destroy()
      }
    },
    loadMedia: async () => ({ files: [], items: [], failed: [], cleanup: () => {} }),
    newRequestKey: (() => { let n = 0; return () => 'soak-' + (++n) })(),
    onStates: s => { const st = s.items[0]?.state; if (st) { stats.states[st] = (stats.states[st] || 0) + 1; log('TRẠNG THÁI', st) } },
    warn: (kind, detail) => { stats.warns[kind] = (stats.warns[kind] || 0) + 1; log('CẢNH BÁO', kind, detail ?? {}) }
  })
  runtime.start()
  const report = () => {
    const metrics = app.getAppMetrics().map(m => ({ type: m.type, mb: Math.round((m.memory?.workingSetSize ?? 0) / 1024) }))
    log('TÓM TẮT', { ...stats, mainHeapMb: Math.round(process.memoryUsage().heapUsed / 1048576), processes: metrics })
  }
  const timer = setInterval(report, EVERY * 60_000)
  await sleep(MINUTES * 60_000)
  clearInterval(timer)
  report()
  await runtime.stop()
  log(stats.sends === 0 ? 'XONG: không lần gửi nào' : 'HỎNG: có lần gọi gửi')
  app.exit(0)
})
