#!/usr/bin/env node
// Chạy code block TikTok (đúng code V758 sinh ra) trên TikTok thật qua một trình duyệt đã đăng nhập mở cổng CDP. Dùng lúc viết block: không
// phải bộ chạy của app (BlockExecutor / PageController), mà là bản giả lập mỏng cùng hợp đồng (page.open / evaluate / insertText,
// helpers.element / sleep). Tắt tiếng video trước khi chạy.
//   node scripts/tiktok/live-blocks-cdp.cjs --cdp http://127.0.0.1:9342 profile <username>
//   node scripts/tiktok/live-blocks-cdp.cjs --cdp ... search <từ khoá>
//   node scripts/tiktok/live-blocks-cdp.cjs --cdp ... accounts <từ khoá>   (tìm tài khoản)
//   node scripts/tiktok/live-blocks-cdp.cjs --cdp ... like <link video>    (THẢ TIM thật)
//   node scripts/tiktok/live-blocks-cdp.cjs --cdp ... video <link video>
//   node scripts/tiktok/live-blocks-cdp.cjs --cdp ... comment <link video> <nội dung>   (ĐĂNG comment thật)
'use strict'
const path = require('node:path')
const ROOT = path.resolve(__dirname, '../..')
const { chromium } = require(path.join(ROOT, 'node_modules/playwright'))
const V = require('../build-v758-sql.cjs')

const args = process.argv.slice(2)
const cdpAt = args.indexOf('--cdp')
const CDP = cdpAt >= 0 ? args.splice(cdpAt, 2)[1] : 'http://127.0.0.1:9342'
const [cmd, ...rest] = args
const ELEMENTS = Object.fromEntries(V.ELEMENTS.map(e => [e.name, e.xpath]))
const block = name => V.BLOCKS.find(b => b.name === `[engine] tiktok_${name}`).code

async function runBlock(pw, code, input) {
  const page = {
    open: async (url, timeoutMs = 30000) => { await pw.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs }); await mute(pw) },
    evaluate: async (fnCode, ...fnArgs) => pw.evaluate(`(async function(){ var __args = ${JSON.stringify(fnArgs)}; ${fnCode} })()`),
    insertText: async text => { await pw.keyboard.insertText(text) },
    getURL: async () => pw.url()
  }
  const helpers = {
    element: async name => { if (!ELEMENTS[name]) throw new Error(`không có element ${name}`); return ELEMENTS[name] },
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    log: (...a) => console.error('[block]', ...a)
  }
  const signal = new AbortController().signal
  const fn = new Function('input', 'page', 'helpers', 'signal', 'vars', `return (async () => { ${code} })()`)
  const started = Date.now()
  const out = await fn(input, page, helpers, signal, {})
  return { ms: Date.now() - started, out }
}
async function mute(pw) {
  await pw.evaluate(() => {
    for (const v of document.querySelectorAll('video, audio')) { v.muted = true; v.volume = 0 }
    if (!window.__akaMute) { window.__akaMute = true; new MutationObserver(() => { for (const v of document.querySelectorAll('video, audio')) { v.muted = true } }).observe(document.documentElement, { childList: true, subtree: true }) }
  }).catch(() => undefined)
}
const short = out => JSON.stringify(out, (k, v) => (typeof v === 'string' && v.length > 160 ? v.slice(0, 160) + '…' : v), 1)

;(async () => {
  const browser = await chromium.connectOverCDP(CDP)
  const pw = browser.contexts().flatMap(c => c.pages()).find(p => p.url().includes('tiktok.com')) || browser.contexts()[0].pages()[0]
  await mute(pw)
  let r
  if (cmd === 'profile') r = await runBlock(pw, block('profile_videos'), { username: rest[0] })
  else if (cmd === 'search') r = await runBlock(pw, block('search_videos'), { keyword: rest.join(' '), want: Number(process.env.TT_WANT || 12), maxScrolls: 3 })
  else if (cmd === 'accounts') r = await runBlock(pw, block('search_accounts'), { keyword: rest.join(' '), want: 25, maxScrolls: 3 })
  else if (cmd === 'video') r = await runBlock(pw, block('open_video'), { url: rest[0], videoId: (rest[0].match(/\/(\d+)/) || [])[1] })
  else if (cmd === 'like') {
    const opened = await runBlock(pw, block('open_video'), { url: rest[0], videoId: (rest[0].match(/\/(\d+)/) || [])[1] })
    console.log('open', short(opened))
    r = await runBlock(pw, block('like_video'), {})
  }
  else if (cmd === 'type') {
    const opened = await runBlock(pw, block('open_video'), { url: rest[0], videoId: (rest[0].match(/\/(\d+)/) || [])[1] })
    console.log('open', short(opened))
    r = await runBlock(pw, block('comment_type'), { text: rest.slice(1).join(' ') })
  } else if (cmd === 'comment') {
    const opened = await runBlock(pw, block('open_video'), { url: rest[0], videoId: (rest[0].match(/\/(\d+)/) || [])[1] })
    console.log('open', short(opened))
    const typed = await runBlock(pw, block('comment_type'), { text: rest.slice(1).join(' ') })
    console.log('type', short(typed))
    if (typed.out.ready !== true) { await browser.close(); return }
    r = await runBlock(pw, block('comment_submit'), { resultWaitMs: 20000 })
  } else throw new Error('lệnh: profile | search | accounts | video | like | type | comment')
  console.log(cmd, short(r))
  await browser.close()
})().catch(error => { console.error('ERR', error.stack || error.message); process.exit(1) })
