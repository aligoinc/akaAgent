#!/usr/bin/env node
// Kiểm V702 (đăng nhóm bật "chia sẻ bài nguồn": block 2920 làm lại khi hộp chia sẻ tự đóng mà hộp chọn nhóm không mở; câu 17235, 01/12/2026), không chạm DB
// thật và không vào Facebook:
//   CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" LC_ALL=C node scripts/engine-v2-facebook/v702-smoke.cjs
// 1. Chromium: chạy nguyên code block (bản đang chạy và V702) trên trang chia sẻ giả dựng theo Facebook thật đo 01/12 (hộp chia sẻ giữ nguyên phần tử khi sang
//    hộp chọn nhóm; truy vấn danh sách nhóm lỗi thì hộp đóng sau ~0,6 giây, câu báo lỗi hiện ~3 giây; lỗi mạng thì đóng sau ~4,1 giây; hộp "Messenger" không
//    có aria-modal). Đồng hồ ảo: helpers.sleep và vòng chờ đẩy giờ, không chờ thật. resolveSelector lấy nguyên văn từ pageController.ts.
//    V702_FUZZ=<số ca> V702_SEED=<hạt giống>: thêm giả lập ngẫu nhiên so với mô hình độc lập. V702_ONLY=chromium | sql: chỉ chạy một phần.
// 2. PostgreSQL 17 cục bộ: migration chỉ đổi block 2920, bộ cũ 2835 / bước / workflow / mã lỗi / chính sách giữ nguyên; câu lỗi vẫn ra FB44; không apply lại; bản gỡ.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const V = require('../build-v702-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const PORT = Number(process.env.ENGINE_FB_V702_PORT || 55702)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

// ---------------------------------------------------------------- Chromium
const RESOLVER = /const SELECTOR_RESOLVER_JS = `([\s\S]*?)\n`\n/.exec(fs.readFileSync(path.join(ROOT, 'src/main/v2/runtime/pageController.ts'), 'utf8'))[1]
  .replace(/\\\\/g, '\\')
const EL = V.LIVE.elements
const SEARCH = `//*[@role='dialog']${EL.SearchAddGroupToPostInp}`
const TIMEOUT = xpath => `throw:waitForSelector timeout: ${xpath}`
const SOURCE_URL = 'https://www.facebook.com/share/p/nguon/'
const TARGET = { name: 'Nhóm đích', keys: ['9001', 'nhom-dich'], url: 'https://www.facebook.com/groups/9001' }

const postDialog = '<div role="dialog"><div role="dialog" aria-modal="true" aria-labelledby="t" id="post"><div role="button" aria-label="Chia sẻ bài viết của Trang thử" id="share"><span data-ad-rendering-role="share_button">Chia sẻ</span></div></div></div>'
const reel = '<div role="button" tabindex="0" aria-label="Chia sẻ, 13 lượt chia sẻ" id="share">13</div>'
function sourceHtml(kind, opts = {}) {
  const source = opts.noShare ? '' : kind === 'reel' ? reel : postDialog
  const messenger = opts.messenger ? '<div role="banner"><div role="dialog" aria-label="Messenger">Trò chuyện</div></div>' : '<div role="banner"></div>'
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"></head><body>${messenger}<main>Trang</main>${source}<script>
    window.__events = []; window.__count = { share: 0, group: 0, selected: 0 };
    window.__search = '<input role="combobox" type="search" aria-label="Tìm kiếm nhóm"><div id="results"></div>';
    document.addEventListener('click', event => {
      const t = event.target;
      if (t.closest('#share')) {
        window.__count.share++;
        const d = document.createElement('div');
        d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 's'); d.id = 'sharebox';
        d.innerHTML = '<div role="button" aria-label="Chia sẻ lên nhóm" id="togroup">Nhóm</div>';
        document.body.appendChild(d);
      } else if (t.closest('#togroup')) { window.__count.group++; window.__groupClicked = true; }
      else if (t.closest('[data-g]')) window.__count.selected++;
    });
    document.addEventListener('input', event => {
      if (event.target.tagName !== 'INPUT' || !event.target.value) return;
      document.getElementById('results').innerHTML = window.__results;
    });
  </script></body></html>`
}
const RESULT = key => `<div role="button" data-g="${key}"><a role="link" href="https://www.facebook.com/groups/${key}/">x</a><span>Nhóm đích</span></div>`
const ACTIONS = {
  open: () => { document.getElementById('sharebox').insertAdjacentHTML('beforeend', window.__search) },
  close: () => { const d = document.getElementById('sharebox'); if (d) d.remove() },
  toast: () => { document.body.insertAdjacentHTML('beforeend', '<div role="alert" id="toast"><span>Đã xảy ra lỗi. Việc này có thể là do lỗi kỹ thuật và chúng tôi đang khắc phục rồi.</span></div>') },
  untoast: () => { const d = document.getElementById('toast'); if (d) d.remove() },
  // Phòng khi Facebook thay hộp chia sẻ bằng phần tử mới lúc chuyển sang hộp chọn nhóm.
  replace: () => { const d = document.getElementById('sharebox'); const n = document.createElement('div'); n.setAttribute('role', 'dialog'); n.setAttribute('aria-modal', 'true'); n.id = 'sharebox'; d.replaceWith(n) },
  reopen: () => { const n = document.createElement('div'); n.setAttribute('role', 'dialog'); n.setAttribute('aria-modal', 'true'); n.id = 'sharebox'; document.body.appendChild(n) },
  messenger: () => { document.querySelector('[role=banner]').innerHTML = '<div role="dialog" aria-label="Messenger">Trò chuyện</div>' },
  rerenderPost: () => { const p = document.getElementById('post'); const n = document.createElement('div'); n.setAttribute('role', 'dialog'); n.setAttribute('aria-modal', 'true'); n.id = 'post'; n.innerHTML = p.innerHTML; p.replaceWith(n) }
}
const ok = (ms = 800) => [[ms, 'open']]
const closed = (ms = 600, toast = true) => [[ms, 'close'], ...(toast ? [[ms + 50, 'toast'], [ms + 3000, 'untoast']] : [])]

// plan: việc của trang sau cú bấm "Chia sẻ lên nhóm", theo lần mở bài nguồn (lần cuối lặp lại). old / now: kết quả phải có của code đang chạy / V702.
const OLD_TIMEOUT = TIMEOUT(SEARCH)
const CASES = [
  { name: 'bài thường, hộp chọn nhóm mở sau 0,8 giây: y như cũ, không làm lại', plan: [ok()], old: 'selected', now: 'selected', navs: 1, same: true },
  { name: 'Reel, hộp chọn nhóm mở sau 0,8 giây: y như cũ', kind: 'reel', plan: [ok()], old: 'selected', now: 'selected', navs: 1, same: true },
  { name: 'hộp chọn nhóm mở chậm 9,4 giây: y như cũ, không làm lại', plan: [ok(9400)], old: 'selected', now: 'selected', navs: 1, same: true },
  { name: 'lỗi danh sách nhóm một lần (hộp đóng sau 0,6 giây), lần 2 được', plan: [closed(), ok()], old: OLD_TIMEOUT, now: 'selected', navs: 2, rests: [3000], retries: [{ notice: true, around: 600 }] },
  { name: 'Reel: lỗi một lần, lần 2 được', kind: 'reel', plan: [closed(), ok()], old: OLD_TIMEOUT, now: 'selected', navs: 2, rests: [3000], retries: [{ notice: true, around: 600 }] },
  { name: 'lỗi hai lần, lần 3 được: nghỉ 3 giây rồi 10 giây', plan: [closed(), closed(580), ok()], old: OLD_TIMEOUT, now: 'selected', navs: 3, rests: [3000, 10000], retries: [{ notice: true, around: 600 }, { notice: true, around: 580 }] },
  { name: 'lỗi cả ba lần: đúng câu lỗi như cũ, không chọn nhóm, không làm lại lần 4', plan: [closed(), closed(), closed()], old: OLD_TIMEOUT, now: OLD_TIMEOUT, navs: 3, rests: [3000, 10000] },
  { name: 'lỗi mạng (Facebook tự gọi lại, hộp đóng sau 4,1 giây): làm lại', plan: [closed(4100), ok()], old: OLD_TIMEOUT, now: 'selected', navs: 2, rests: [3000], retries: [{ notice: true, around: 4100 }] },
  { name: 'hộp đóng muộn ở giây 9,7: làm lại', plan: [closed(9700), ok()], old: OLD_TIMEOUT, now: 'selected', navs: 2, rests: [3000], retries: [{ notice: true, around: 9700 }] },
  { name: 'hộp đóng mà không có câu báo lỗi: vẫn làm lại, ghi notice = false', plan: [closed(600, false), ok()], old: OLD_TIMEOUT, now: 'selected', navs: 2, rests: [3000], retries: [{ notice: false, around: 600 }] },
  { name: 'hộp vẫn mở mà không có ô tìm trong 10 giây: câu lỗi như cũ, không làm lại', plan: [[]], old: OLD_TIMEOUT, now: OLD_TIMEOUT, navs: 1, rests: [] },
  { name: 'Facebook thay hộp chia sẻ bằng hộp mới lúc đang tải: không hiểu nhầm là đóng', plan: [[[300, 'replace'], [4000, 'open']]], old: 'selected', now: 'selected', navs: 1 },
  { name: 'hộp mất 0,3 giây rồi hiện lại (vẽ lại): không hiểu nhầm là đóng', plan: [[[600, 'close'], [900, 'reopen'], [1500, 'open']]], old: 'selected', now: 'selected', navs: 1 },
  { name: 'hộp "Messenger" có sẵn trên trang (tài khoản 4878): vẫn nhận ra hộp chia sẻ đóng', messenger: true, plan: [closed(), ok()], old: OLD_TIMEOUT, now: 'selected', navs: 2, rests: [3000], retries: [{ notice: true, around: 600 }] },
  { name: 'hộp "Messenger" hiện thêm sau cú bấm: vẫn nhận ra hộp chia sẻ đóng', kind: 'reel', plan: [[[200, 'messenger'], ...closed()], ok()], old: OLD_TIMEOUT, now: 'selected', navs: 2, rests: [3000], retries: [{ notice: true, around: 600 }] },
  { name: 'hộp bài viết được vẽ lại cùng lúc hộp chia sẻ đóng: coi như còn hộp, câu lỗi như cũ (không làm lại nhầm)', plan: [[[500, 'rerenderPost'], ...closed()]], old: OLD_TIMEOUT, now: OLD_TIMEOUT, navs: 1, rests: [] },
  { name: 'làm lại rồi không tìm thấy nhóm: vẫn "Bỏ qua" đúng câu cũ, ghi lần làm lại', plan: [closed(), ok()], results: RESULT('khac'), old: OLD_TIMEOUT, now: 'skipped', navs: 3, rests: [3000], retries: [{ notice: true, around: 600 }] },
  { name: 'không tìm thấy nhóm ngay lần đầu: y như cũ', plan: [ok()], results: RESULT('khac'), old: 'skipped', now: 'skipped', navs: 2, same: true },
  { name: 'lần 2 trang không có nút Chia sẻ: báo đúng bước đó', plan: [closed(), ok()], noShareFrom: 2, old: OLD_TIMEOUT, now: TIMEOUT(EL.fb_share_button_inner), navs: 2, rests: [3000] },
  { name: 'mở lại bài nguồn gặp lỗi mạng: lỗi đi thẳng ra ngoài như cũ', plan: [closed(), ok()], navFailAt: 2, old: OLD_TIMEOUT, now: 'throw:ERR_INTERNET_DISCONNECTED (-106) loading', navs: 2, rests: [3000] },
  { name: 'app thoát lúc đang nghỉ 3 giây: dừng ngay, không mở lại bài', plan: [closed(), ok()], abortInRest: 3000, old: OLD_TIMEOUT, now: 'throw:Block bị huỷ trong khi sleep', navs: 1 },
  { name: 'lời chờ bị kết thúc vì trang treo (không phải hết giờ): lỗi đi thẳng ra ngoài, không làm lại', plan: [[]], waitThrows: 'Facebook phản hồi quá chậm.', old: 'throw:Facebook phản hồi quá chậm.', now: 'throw:Facebook phản hồi quá chậm.', navs: 1, rests: [] }
]

async function runBlock(pw, code, kase) {
  const clock = { now: 1_800_000_000_000 }
  let events = []
  let attempt = 0
  const navs = []
  const sleeps = []
  const count = { share: 0, group: 0, selected: 0 }
  const signal = { aborted: false, throwIfAborted() { if (this.aborted) throw new Error('Block bị huỷ') } }
  const inPage = body => pw.evaluate(body)
  async function afterPage() {
    const state = await pw.evaluate(() => { const s = { count: window.__count, clicked: window.__groupClicked === true }; window.__groupClicked = false; return s })
    if (state.count) { count.cur = state.count }
    if (state.clicked) {
      const plan = kase.plan[Math.min(attempt, kase.plan.length) - 1]
      events = plan.map(([ms, action]) => ({ at: clock.now + ms, action })).sort((a, b) => a.at - b.at)
    }
  }
  async function advance(ms) {
    const until = clock.now + ms
    while (events.length && events[0].at <= until) { const e = events.shift(); clock.now = Math.max(clock.now, e.at); await pw.evaluate(ACTIONS[e.action]) }
    clock.now = until
  }
  function keep() { if (count.cur) for (const k of ['share', 'group', 'selected']) count[k] += count.cur[k]; count.cur = null }
  const page = {
    async navigate(url) {
      navs.push(url); keep(); events = []
      if (kase.navFailAt === navs.length) throw new Error('ERR_INTERNET_DISCONNECTED (-106) loading')
      if (url === SOURCE_URL) attempt++
      await pw.setContent(url === SOURCE_URL
        ? sourceHtml(kase.kind, { messenger: kase.messenger, noShare: kase.noShareFrom && attempt >= kase.noShareFrom })
        : '<!doctype html><html><body><main>Nhóm</main></body></html>')
      await pw.evaluate(html => { window.__results = html }, kase.results || RESULT('9001'))
      await advance(800)
    },
    async evaluate(body, ...args) {
      const out = await inPage(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`)
      await afterPage()
      return out
    },
    async waitForSelector(selector, opts = {}) {
      const start = clock.now
      while (clock.now - start < opts.timeout) {
        if (kase.waitThrows && selector.includes('Tìm kiếm nhóm')) throw new Error(kase.waitThrows)
        if (await inPage(`(function() { ${RESOLVER}\n return !!resolveSelector(${JSON.stringify(selector)}) })()`)) return true
        await advance(200)
      }
      throw new Error(`waitForSelector timeout: ${selector}`)
    }
  }
  const helpers = {
    element: async name => { if (!EL[name]) throw new Error(`Element không tìm thấy: ${name}`); return EL[name] },
    sleep: async ms => {
      sleeps.push(ms)
      if (kase.abortInRest === ms && navs.length && ms === 3000 && sleeps.filter(s => s === 500).length) {
        signal.aborted = true
        throw new Error('Block bị huỷ trong khi sleep')
      }
      await advance(ms)
    },
    log: () => undefined
  }
  const vars = { groupShareTarget: TARGET, groupShareSourceUrl: SOURCE_URL }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  const t0 = clock.now
  let result
  try {
    const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, {}, signal, { now: () => clock.now })
    result = { kind: out.selected ? 'selected' : out.actionResult?.statusCode === 'campaign_detail_skipped' ? 'skipped' : 'khác', out }
  } catch (error) {
    result = { kind: `throw:${error.message}` }
  }
  keep()
  // Khoảng nghỉ của lần làm lại: sau lần đọc lại 500 ms là khoảng nghỉ 3 / 10 giây (bước nào của block cũng không nghỉ đúng 500 ms trừ lần đọc lại).
  const rests = sleeps.flatMap((ms, i) => ms === 500 && sleeps[i + 1] !== undefined && (sleeps[i + 1] === 3000 || sleeps[i + 1] === 10000) ? [sleeps[i + 1]] : [])
  return { ...result, navs, sourceNavs: navs.filter(u => u === SOURCE_URL).length, rests, count, ms: clock.now - t0, vars }
}

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  try {
    for (const kase of CASES) {
      await check(kase.name, async () => {
        const before = await runBlock(pw, V.OLD_CODE, kase)
        assert.equal(before.kind, kase.old, 'bản đang chạy')
        const now = await runBlock(pw, V.NEW_CODE, kase)
        assert.equal(now.kind, kase.now, 'V702')
        assert.equal(now.navs.length, kase.navs, `số lần mở trang: ${now.navs.join(', ')}`)
        if (kase.rests) assert.deepEqual(now.rests, kase.rests, 'khoảng nghỉ giữa các lần')
        // Mỗi lần mở bài nguồn bấm Chia sẻ và "Chia sẻ lên nhóm" nhiều nhất một lần; chọn nhóm nhiều nhất một lần trong cả lượt.
        assert.ok(now.count.share <= now.sourceNavs && now.count.group <= now.sourceNavs, JSON.stringify(now.count))
        assert.equal(now.count.selected, kase.now === 'selected' ? 1 : 0)
        assert.equal(now.vars.groupShareSelected === true, kase.now === 'selected')
        if (kase.same) {
          assert.deepEqual(now.out, before.out)
          assert.ok(Math.abs(now.ms - before.ms) <= 400, `thời gian ${before.ms} → ${now.ms}`)
        }
        if (kase.retries) {
          assert.equal(now.out.pickerRetries.length, kase.retries.length)
          now.out.pickerRetries.forEach((r, i) => {
            assert.equal(r.notice, kase.retries[i].notice)
            assert.ok(r.closedMs >= kase.retries[i].around && r.closedMs <= kase.retries[i].around + 400, JSON.stringify(r))
          })
        } else if (now.out) assert.equal('pickerRetries' in now.out, false)
        if (kase.now === 'skipped') assert.equal(now.out.actionResult.message, 'Không tìm thấy nhóm để chia sẻ, chưa tham gia nhóm')
        console.log(`     đang chạy: ${before.kind.slice(0, 40)} (${(before.ms / 1000).toFixed(1)} s) → V702: ${now.kind.slice(0, 40)} (${(now.ms / 1000).toFixed(1)} s, ${now.sourceNavs} lần mở bài)`)
      })
    }
    const rounds = Number(process.env.V702_FUZZ || 0)
    if (rounds) await fuzz(pw, rounds, Number(process.env.V702_SEED || 1))
  } finally {
    await browser.close()
  }
}

// Giả lập ngẫu nhiên (V702_FUZZ=<số ca> V702_SEED=<hạt giống>): thời điểm mở / đóng hộp, câu báo lỗi, vẽ lại hộp < 0,4 giây, hộp Messenger, Reel / bài thường đều
// ngẫu nhiên; so với mô hình độc lập (lần nào mở được, lần nào đóng, lần nào hộp mở mãi) và với code đang chạy.
async function fuzz(pw, rounds, seed) {
  let state = seed >>> 0
  const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296 }
  const pick = (a, b) => Math.round(a + rnd() * (b - a))
  const tally = {}
  await check(`giả lập ngẫu nhiên ${rounds} ca, hạt giống ${seed}`, async () => {
    for (let n = 0; n < rounds; n++) {
      const kind = rnd() < 0.4 ? 'reel' : undefined
      const model = []
      const plan = []
      for (let i = 0; i < 3; i++) {
        const r = rnd()
        // Tránh vùng quanh mốc 10 giây (9,3–10,9 giây): hai bên đều có thể đúng tùy nhịp 200 ms.
        const type = r < 0.45 ? 'open' : r < 0.9 ? 'closed' : 'stuck'
        const at = pick(50, 9300)
        const events = []
        if (rnd() < 0.25) events.push([pick(0, 9000), 'messenger'])
        // Vẽ lại hộp (mất dưới 0,4 giây) trước thời điểm chính.
        if (at > 1500 && rnd() < 0.3) events.push([pick(100, at - 1000), rnd() < 0.5 ? 'replace' : 'close'])
        const blink = events.find(e => e[1] === 'close')
        if (blink) events.push([blink[0] + pick(50, 350), 'reopen'])
        if (type === 'open') events.push([at, 'open'])
        if (type === 'closed') { events.push([at, 'close']); if (rnd() < 0.7) events.push([at + 50, 'toast'], [at + 3000, 'untoast']) }
        plan.push(events.sort((a, b) => a[0] - b[0]))
        model.push(type)
      }
      const results = rnd() < 0.2 ? RESULT('khac') : undefined
      const kase = { kind, plan, results, messenger: rnd() < 0.3 }
      const first = model.findIndex(t => t !== 'closed')
      const attempts = first < 0 ? 3 : first + 1
      const want = first >= 0 && model[first] === 'open' ? (results ? 'skipped' : 'selected') : OLD_TIMEOUT
      const wantOld = model[0] === 'open' ? (results ? 'skipped' : 'selected') : OLD_TIMEOUT
      const label = JSON.stringify({ n, model, plan, kind, messenger: kase.messenger, results: !!results })
      const before = await runBlock(pw, V.OLD_CODE, kase)
      const now = await runBlock(pw, V.NEW_CODE, kase)
      assert.equal(before.kind, wantOld, `bản đang chạy ${label}`)
      assert.equal(now.kind, want, `V702 ${label}`)
      assert.equal(now.sourceNavs, attempts, `số lần mở bài ${label}`)
      assert.deepEqual(now.rests, [3000, 10000].slice(0, attempts - 1), `khoảng nghỉ ${label}`)
      assert.equal(now.count.share, attempts, label)
      assert.equal(now.count.group, attempts, label)
      assert.equal(now.count.selected, want === 'selected' ? 1 : 0, label)
      assert.equal(now.out?.pickerRetries?.length ?? 0, now.out ? attempts - 1 : 0, label)
      assert.ok(now.ms <= 100_000, `quá lâu ${now.ms} ${label}`)
      if (model[0] === 'open') assert.deepEqual(now.out, before.out, label)
      const key = `${wantOld.slice(0, 8)} → ${want.slice(0, 8)} (${attempts} lần)`
      tally[key] = (tally[key] || 0) + 1
    }
  })
  for (const [key, n] of Object.entries(tally).sort()) console.log(`     ${key}: ${n}`)
}

// ---------------------------------------------------------------- PostgreSQL
async function rejects(db, sql, pattern) {
  try { await db.query(sql) } catch (error) {
    await db.query('ROLLBACK').catch(() => undefined)
    assert.match(String(error.message), pattern)
    return
  }
  assert.fail('câu lệnh phải bị từ chối')
}
async function dump(db) {
  const q = async sql => (await db.query(sql)).rows.map(r => r.row)
  return {
    errors: await q(`SELECT to_jsonb(t) AS row FROM public.auto_error t ORDER BY id`),
    rules: await q(`SELECT to_jsonb(t) AS row FROM public.auto_outcome_signal_rules t ORDER BY id`),
    blocks: await q(`SELECT jsonb_build_object('id', id, 'name', name, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) AS row FROM public.auto_engine_block_steps t ORDER BY id`),
    copies: await q(`SELECT to_jsonb(t) AS row FROM public.auto_engine_block_copies t ORDER BY engine_block_id`),
    workflows: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(nodes::text)) AS row FROM public.auto_workflows ORDER BY id`),
    policies: await q(`SELECT to_jsonb(t) AS row FROM public.auto_outcome_policies t ORDER BY id`)
  }
}
async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, readMigration } = require('./fixture.cjs')
  const MIGRATION = readMigration(`${V.NAME}.sql`)
  const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v702-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    // Bộ dựng chung chưa có hai block của bước này: chép đúng code production đọc 01/12 (bản engine = bản bộ cũ) và dòng sổ chép của V560.
    await db.query('INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3), ($4, $5, $3)', [V.SOURCE.id, V.SOURCE.name, V.OLD_CODE, V.BLOCK.id, V.BLOCK.name])
    await db.query('INSERT INTO public.auto_engine_block_copies (engine_block_id, source_block_id, source_md5_at_copy, engine_md5_at_copy) VALUES ($1, $2, $3, $3)', [V.BLOCK.id, V.SOURCE.id, V.OLD_MD5])
    await check('DB thử khớp production đọc 01/12: block 2920 + bản sao từ 2835, không có dòng danh mục bước', async () => {
      const { rows } = await db.query(`SELECT b.name, md5(b.code) AS m, c.source_block_id AS s, (SELECT md5(code) FROM public.auto_blocks WHERE id = c.source_block_id) AS sm,
        (SELECT count(*)::int FROM public.auto_engine_block_steps WHERE block_id = b.id) AS n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id WHERE b.id = $1`, [V.BLOCK.id])
      assert.deepEqual(rows.map(r => ({ ...r, s: Number(r.s) })), [{ name: V.BLOCK.name, m: V.OLD_MD5, s: V.SOURCE.id, sm: V.SOURCE.md5, n: 0 }])
    })
    const before = await dump(db)
    await check('bản gỡ từ chối khi V702 chưa apply', () => rejects(db, ROLLBACK, /Gỡ V702: block 2920 không phải bản V702/))
    await db.query(MIGRATION)
    const after = await dump(db)
    await check('apply: chỉ đổi code block 2920; bộ cũ 2835, bước, sổ chép, workflow, mã lỗi, luật, chính sách giữ nguyên', async () => {
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal((await db.query('SELECT code FROM public.auto_blocks WHERE id = $1', [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      for (const key of ['errors', 'rules', 'steps', 'copies', 'workflows', 'policies']) assert.deepEqual(after[key], before[key], key)
    })
    await check('câu lỗi khi cả 3 lần hỏng vẫn ra FB44 (err_engine_fb_ui_not_ready)', async () => {
      const signal = { kind: 'block', code: 'wait:selector', message: "waitForSelector timeout: //*[@role='dialog']{SearchAddGroupToPostInp}" }
      const { rows } = await db.query(`SELECT c.error_code FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', $1::jsonb) c`, [JSON.stringify(signal)])
      assert.equal(rows[0].error_code, 'err_engine_fb_ui_not_ready')
    })
    await check('apply lần hai / sổ migration đã có V702: bị từ chối', async () => {
      await rejects(db, MIGRATION, /V702: block 2920 không còn đúng bản đã đọc/)
      await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations;
        CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text, created_by text)`)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261201999997', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V702 đã có trong sổ migration/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261201999997'`)
    })
    await check('có người sửa block sau V702: bản gỡ từ chối, không ghi đè', async () => {
      await db.query(`UPDATE public.auto_blocks SET code = code || E'\\n// khác' WHERE id = ${V.BLOCK.id}`)
      await rejects(db, ROLLBACK, /không phải bản V702/)
      await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = ${V.BLOCK.id}`, [V.NEW_CODE])
    })
    await db.query(ROLLBACK)
    const restored = await dump(db)
    await check('bản gỡ: về đúng bản trước', async () => {
      assert.deepEqual(restored, before)
      assert.equal((await db.query('SELECT code FROM public.auto_blocks WHERE id = $1', [V.BLOCK.id])).rows[0].code, V.OLD_CODE)
    })
    await check('file migration khớp bộ sinh', async () => { assert.equal(MIGRATION, V.migration); assert.equal(ROLLBACK, V.rollback) })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
  console.log(`md5 migration ${md5(MIGRATION)}`)
}

async function main() {
  const only = process.env.V702_ONLY
  if (only !== 'sql') await chromiumChecks()
  if (only !== 'chromium') await sqlChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi`)
  process.exitCode = failed ? 1 : 0
}
main().catch(error => { console.error(error); process.exitCode = 1 })
