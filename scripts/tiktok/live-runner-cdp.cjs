#!/usr/bin/env node
// Chạy bộ chạy một data TikTok (tiktokSeedingTarget.ts) trên TikTok thật, với block thật (code V758 sinh ra), qua một trình duyệt đã đăng nhập
// mở cổng CDP. Sổ video, báo kết quả, nội dung comment là bản giả in ra màn hình (không ghi DB). Tắt tiếng video.
//   node scripts/tiktok/live-runner-cdp.cjs [--cdp http://127.0.0.1:9342] [--source accounts|keyword_accounts|keyword_videos] [--posts 1] [--age 30]
//        [--accounts 5]
//        [--keywords "a, b"] [--min-views 0] [--content "Nội dung"] [--dry] <@tài khoản | từ khoá>
// --dry: dừng ngay trước cú bấm Đăng (DB giả không cho ghi dấu). Không --dry thì ĐĂNG comment thật.
'use strict'
const path = require('node:path')
const os = require('node:os')
const ROOT = path.resolve(__dirname, '../..')
const { chromium } = require(path.join(ROOT, 'node_modules/playwright'))
const { buildSync } = require(path.join(ROOT, 'node_modules/esbuild'))
const V = require('../build-v758-sql.cjs')

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const at = args.indexOf(name)
  if (at < 0) return fallback
  const value = args[at + 1]
  args.splice(at, 2)
  return value
}
const flag = name => {
  const at = args.indexOf(name)
  if (at < 0) return false
  args.splice(at, 1)
  return true
}
const CDP = opt('--cdp', 'http://127.0.0.1:9342')
const source = opt('--source', 'accounts')
const posts = Number(opt('--posts', '1'))
const age = Number(opt('--age', '30'))
const keywords = opt('--keywords', '')
const minViews = Number(opt('--min-views', '0'))
const accountsPerKeyword = Number(opt('--accounts', '5'))
const content = opt('--content', 'Nhìn ngon quá')
const dry = flag('--dry')
const target = args.join(' ').trim()
if (!target) throw new Error('thiếu tài khoản / từ khoá')

const out = path.join(os.tmpdir(), `tiktok-live-runner-${process.pid}.cjs`)
buildSync({ entryPoints: [path.join(ROOT, 'src/main/engineAdapters/tiktok/tiktokSeedingTarget.ts')], bundle: true, platform: 'node', format: 'cjs',
  outfile: out, logLevel: 'silent' })
const T = require(out)
const ELEMENTS = Object.fromEntries(V.ELEMENTS.map(e => [e.name, e.xpath]))
const CODE = Object.fromEntries(V.BLOCKS.map(b => [b.name, b.code]))
const short = value => JSON.stringify(value, (k, v) => (typeof v === 'string' && v.length > 140 ? v.slice(0, 140) + '…' : v))

async function mute(pw) {
  await pw.evaluate(() => {
    for (const v of document.querySelectorAll('video, audio')) { v.muted = true; v.volume = 0 }
    if (!window.__akaMute) {
      window.__akaMute = true
      new MutationObserver(() => { for (const v of document.querySelectorAll('video, audio')) { v.muted = true; v.volume = 0 } })
        .observe(document.documentElement, { childList: true, subtree: true })
    }
  }).catch(() => undefined)
}

;(async () => {
  const browser = await chromium.connectOverCDP(CDP)
  const pw = browser.contexts().flatMap(c => c.pages()).find(p => p.url().includes('tiktok.com')) || browser.contexts()[0].pages()[0]
  await mute(pw)
  const controller = new AbortController()
  const runBlock = async (name, input) => {
    const page = {
      open: async (url, timeoutMs = 30000) => { await pw.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs }); await mute(pw) },
      evaluate: async (fnCode, ...fnArgs) => pw.evaluate(`(async function(){ var __args = ${JSON.stringify(fnArgs)}; ${fnCode} })()`),
      insertText: async text => { await pw.keyboard.insertText(text) },
      getURL: async () => pw.url()
    }
    const helpers = {
      element: async n => { if (!ELEMENTS[n]) throw new Error(`không có element ${n}`); return ELEMENTS[n] },
      sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
      log: (...a) => console.error('[block]', ...a)
    }
    const started = Date.now()
    try {
      const fn = new Function('input', 'page', 'helpers', 'signal', 'vars', `return (async () => { ${CODE[name]} })()`)
      const output = await fn(input, page, helpers, controller.signal, {})
      console.log(`  ${name.replace('[engine] ', '')} ${Date.now() - started} ms → ${short(output)}`)
      await mute(pw)
      return { ok: true, output: output && typeof output === 'object' ? output : {} }
    } catch (error) {
      console.log(`  ${name.replace('[engine] ', '')} LỖI ${error.message}`)
      return { ok: false, error: error.message }
    }
  }
  const report = { ok: true, dryRun: false, next: { action: 'continue' }, pace: null, outcomes: [],
    target: { done: false, status: null, note: null, schedule: null }, campaign: { effect: 'none', note: null }, account: { effect: 'none', loginEffect: 'none' } }
  const api = {
    targetRunId: 1, leaseToken: 'live', signal: controller.signal, gateSettings: {},
    target: { id: 1, campaign_id: 1, name: target, uid: target, phone: null, email: null },
    actions: { tiktok_comment: { decision: 'allow', required: true, remainingDaily: 50, remainingWindow: 9 } },
    async beginMilestone(step) { console.log(`DẤU ${step.key}${dry ? ' (--dry: không cho)' : ''}`); return dry ? { refused: 'dry_run' } : 'ok' },
    async reportMilestone(step, raw) { console.log(`BÁO ${step.key} → ${short(raw)}`); return report },
    async reportMilestones() { throw new Error('không dùng') },
    async claimExtraTargets() { throw new Error('không dùng') },
    async beginExtraMilestone() { throw new Error('không dùng') },
    async reportExtra() { throw new Error('không dùng') },
    shouldStop: () => false,
    progress: text => console.log(`TIẾN TRÌNH ${text}`),
    trace: () => undefined
  }
  const end = await T.runTiktokSeedingTarget({
    api,
    settings: { source, maxVideoAgeDays: age, skipPinned: true, accountsPerKeyword, minViews },
    postsPerTarget: posts,
    captionKeywords: keywords,
    captionAiPrompt: '',
    commentMaxChars: 150,
    sleepSeconds: 30,
    runBlock,
    loadCommented: async ids => { console.log(`SỔ đọc ${ids.length} video`); return new Set() },
    markCommented: async (id, url) => { console.log(`SỔ ghi ${id} ${url}`) },
    loadSeenAccounts: async names => { console.log(`SỔ tài khoản đọc ${names.join(', ')}`); return new Set() },
    markSeenAccount: async name => { console.log(`SỔ tài khoản ghi ${name}`) },
    checkCaption: async () => ({ ok: true, matched: true, reason: '', raw: '' }),
    prepareComment: async video => { console.log(`NỘI DUNG cho ${video.authorName}`); return content },
    logSearch: async (entries, summary) => {
      console.log(`LOG ${summary}`)
      for (const e of entries) console.log(`  #${e.index} ${e.status} ${e.videoId} @${e.author}: ${e.reason}`)
    },
    sleep: ms => new Promise(resolve => setTimeout(() => resolve(true), ms)),
    now: () => Date.now()
  })
  console.log('KẾT THÚC', short(end))
  await browser.close()
})().catch(error => { console.error('ERR', error.stack || error.message); process.exit(1) })
