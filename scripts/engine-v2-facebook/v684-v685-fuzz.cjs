#!/usr/bin/env node
// Kiểm thử lặp V684 + V685 (block 2845 dán, 2847 bấm Đăng / tắt ẩn danh, 2855 Messenger "Tiếp tục", 2871 FB56), không chạm DB:
//   node scripts/engine-v2-facebook/v684-v685-fuzz.cjs --seed N [--doms <thư mục DOM thật>] [--contents <contents.json>] [--n 300]
//     [--code live|fixed]
// Mỗi vòng: (1) chạy XPath / block trên DOM lỗi thật đã lưu (auto_desktop_diagnostic_doms, giải nén ra thư mục ngoài repo) và trên DOM thật bị
// sửa ngẫu nhiên; (2) chạy nguyên code block trên mô hình Facebook ngẫu nhiên (đồng hồ ảo), có cả trường hợp cố tình sai; (3) so với kết quả
// tính độc lập (oracle). In mỗi vi phạm một dòng; mã thoát 1 khi có vi phạm.
// --code live = code đang chạy production (bộ sinh V685); --code fixed = bản sửa ở scripts/engine-v2-facebook/v686-*.fragment.js nếu có.
'use strict'
const fs = require('node:fs')
const path = require('node:path')

const args = process.argv.slice(2)
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const SEED = Number(arg('--seed', 1))
const N = Number(arg('--n', 300))
const DOM_DIR = arg('--doms', '')
const CONTENTS = arg('--contents', '')
const CODE = arg('--code', 'live')
const LABELS = arg('--labels', '')

function rng(seed) {
  let a = seed >>> 0
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const R = rng(SEED)
const pick = a => a[Math.floor(R() * a.length)]
const chance = p => R() < p
const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1))

const V685 = require('../build-v685-sql.cjs')
const V684 = require('../build-v684-sql.cjs')
const ELEMENTS = new Map([
  ...V684.LIVE.elements.map(e => [e.name, e.xpath]),
  ...V685.LIVE.elements.map(e => [e.name, e.xpath]),
  ['GroupMemberPostLimitNotice', "//*[@role='main']//text()[contains(., 'Quản trị viên đã giới hạn')]/.."],
  ['FbComposerBackgroundButton', '//none'], ['FbComposerBackgroundOption', '//none'],
  ...V685.ELEMENTS.map(e => [e.name, e.xpath])
])
for (const u of V685.ELEMENT_UPDATES) ELEMENTS.set(u.name, u.to)
let CODES = { click: V685.BLOCKS.click.newCode, paste: V684.BLOCKS.paste.newCode, message: V685.BLOCKS.message.newCode, verify: V685.BLOCKS.verify.newCode }
if (CODE === 'fixed') {
  const fixed = require('./v686-fix.cjs')
  CODES = fixed.codes(CODES)
  for (const [k, v] of Object.entries(fixed.elementsFrom(ELEMENTS))) ELEMENTS.set(k, v)
}

const violations = []
const stats = {}
const bump = k => { stats[k] = (stats[k] || 0) + 1 }
function bad(area, kase, msg) { violations.push(`[${area}] ${msg} :: ${JSON.stringify(kase)}`) }

// ------------------------------------------------------------------ harness: chạy code block thật, đồng hồ ảo
// Trang là DOM thật trong Chromium; page.* mô phỏng pageController (chỉ phần tử hiện mới bấm / chờ được, phần tử đầu tiên theo thứ tự tài liệu).
const T0 = 1_800_000_000_000
const RESOLVE = `
  function vis(el){ if(!el||el.nodeType!==1) return false; var s=getComputedStyle(el); if(s.display==='none'||s.visibility==='hidden'||s.opacity==='0') return false; return el.offsetWidth>0&&el.offsetHeight>0 }
  function all(sel){ var out=[]; if(/^[(/]/.test(sel.trim())){ var r=document.evaluate(sel,document,null,7,null); for(var i=0;i<r.snapshotLength;i++) out.push(r.snapshotItem(i)) } else out=[].slice.call(document.querySelectorAll(sel)); return out }
  function first(sel){ var a=all(sel); for(var i=0;i<a.length;i++) if(vis(a[i])) return a[i]; return null }`
async function runBlock(pw, code, model, opts = {}) {
  const clock = { now: T0 }
  let shown = null
  const render = async () => {
    const html = model.html(clock.now - T0)
    if (html != null && html !== shown) { await pw.setContent(html); shown = html }
    if (model.tick) await model.tick(pw, clock.now - T0)
  }
  await render()
  const resolve = sel => pw.evaluate(`(function(){ ${RESOLVE}; var el=first(${JSON.stringify(sel)}); if(!el) return null; var k=el.closest('[data-k]'); return k?k.getAttribute('data-k'):'?' })()`)
  const advance = async ms => { clock.now += ms; await render() }
  const signal = { aborted: false }
  const page = {
    evaluate: async (body, ...a) => { await render(); return pw.evaluate(`(async function() { var __args = ${JSON.stringify(a)}; ${body} })()`) },
    $: async sel => { await render(); return (await resolve(sel)) != null ? {} : null },
    waitForSelector: async (sel, o = {}) => {
      const until = clock.now + Number(o.timeout ?? 15000)
      while (true) {
        await render()
        if ((await resolve(sel)) != null) return true
        if (clock.now >= until) throw new Error(`waitForSelector timeout: ${sel}`)
        await advance(100)
      }
    },
    click: async sel => {
      await render()
      const kind = await resolve(sel)
      if (kind == null) throw new Error(`Element not found: ${sel}`)
      model.click(kind, clock.now - T0)
      await render()
    },
    focus: async () => undefined,
    insertText: async () => undefined,
    fill: async () => { model.filled = true },
    dropFile: async () => undefined,
    press: async key => { if (key === 'Enter') model.click('enter', clock.now - T0) },
    paste: async (sel, value) => {
      await render()
      if ((await resolve(sel)) == null) throw new Error(`waitForSelector timeout: ${sel}`)
      const r = await model.paste(pw, sel, value, clock.now - T0)
      if (r.waitMs) await advance(r.waitMs)
      if (!r.accepted) throw new Error('Facebook không nhận nội dung HTML đã paste')
    }
  }
  const logs = []
  const helpers = {
    element: async n => { if (!ELEMENTS.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return ELEMENTS.get(n) },
    sleep: async (ms, sig) => { if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep'); await advance(Number(ms)) },
    log: line => { logs.push(line) }
  }
  const vars = { images: opts.images ?? ['C:/anh/a.jpg', 'C:/anh/b.jpg'], ...(opts.vars || {}) }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  let output = null
  let result
  try {
    output = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, opts.input ?? {}, signal,
      { now: () => clock.now })
    result = output && output.ok === false ? `returned:${output.error || output.message || ''}` : 'ok'
  } catch (error) {
    result = `throw:${error.message}`
  }
  return { result, output, vars, logs, at: clock.now - T0 }
}
const doc = body => `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`

// ------------------------------------------------------------------ 1. block 2847 (bấm Đăng, tắt ẩn danh)
function clickModel(o) {
  const m = { accepted: 0, clicks: 0, clicksWhileLocked: 0, clickWhilePosting: 0, lockedClickTimes: [], nextClicked: false, nextAt: null, postedAt: null,
    anonOn: o.anon === 'on', switchClicks: 0, postedAnonymous: null, ignored: 0 }
  const locked = now => now < o.uploadUntil
  m.phase = now => {
    if (m.postedAt != null && now < m.postedAt + o.reactDelayMs) return 'ready'
    if (m.postedAt != null) {
      if (o.react === 'disable_only') return 'locked'
      if (o.react === 'notice') return 'notice'
      if (now >= m.postedAt + o.postingMs) return 'closed'
      return 'posting'
    }
    if (o.nextFlow && !m.nextClicked) return 'next'
    if (o.nextFlow && now < m.nextAt + o.settingsLoadMs) return 'settings_loading'
    if (now < o.buttonAppearsAt) return 'loading'
    return 'ready'
  }
  m.html = now => {
    const ph = m.phase(now)
    if (ph === 'closed') return doc('<div role="main"></div>')
    const hasSwitch = o.anon !== 'none'
    const label = hasSwitch && m.anonOn ? 'Gửi' : 'Đăng'
    const disabled = ph === 'posting' || ph === 'locked' || (ph === 'ready' && locked(now) && o.lockStyle !== 'busy')
    const busy = ph === 'ready' && locked(now) && o.lockStyle !== 'disabled'
    const btn = ph === 'next'
      ? `<div role="button" aria-label="Tiếp" tabindex="0" data-k="next" style="width:90px;height:30px"><span>Tiếp</span></div>`
      : (ph === 'loading' || ph === 'settings_loading' ? '<div style="height:20px;background:#ddd"></div>'
        : `${o.hiddenDup ? `<div role="button" aria-label="${label}" tabindex="0" data-k="ghost" style="display:none"><span>${label}</span></div>` : ''}
           <div role="button" aria-label="${label}"${disabled ? ' aria-disabled="true"' : ''} tabindex="0" data-k="post" style="width:200px;height:30px"><span>${label}</span></div>`)
    const sw = hasSwitch ? `<div><span id="anonlbl">${o.english ? 'Post anonymously' : 'Đăng ẩn danh'}</span><input type="checkbox" role="switch" data-k="switch" aria-checked="${m.anonOn}" aria-labelledby="anonlbl" style="width:30px;height:16px"></div>` : ''
    const progress = busy ? '<div role="progressbar" aria-valuetext="Đang tải lên">..</div>' : ''
    const ticker = o.ticker ? `<span>Đang tải ${Math.floor(now / 1000) % 100}%</span>` : ''
    const notice = ph === 'notice' ? '<div><span style="color:#e41e3f">Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn. Vui lòng thử lại.</span></div>' : ''
    const overlay = ph === 'posting' ? '<div role="alert"><span>Đang đăng</span></div>' : ''
    const messenger = o.messengerSend ? `<div role="dialog" aria-label="Messenger"><div role="textbox" contenteditable="true"></div>${o.messengerSwitch ? '<input role="switch" aria-checked="false" style="width:10px;height:10px">' : ''}<div role="button" aria-label="Gửi" data-k="messenger" style="width:20px;height:20px">Gửi</div></div>` : ''
    const title = o.nextFlow && m.nextClicked ? 'Cài đặt bài viết' : 'Tạo bài viết'
    return doc(`<div role="main"></div>${messenger}<div role="dialog" aria-label="${title}"><form method="POST"><h2>${title}</h2>${sw}
      <div contenteditable="true" role="textbox">Bài thử ${o.id}</div><img alt="a" width="30" height="30">${progress}${ticker}${btn}${notice}</form>${overlay}</div>`)
  }
  m.click = (kind, now) => {
    if (kind === 'next') { if (m.phase(now) === 'next') { m.nextClicked = true; m.nextAt = now } return }
    if (kind === 'switch') { m.switchClicks++; if (!o.switchStuck) m.anonOn = !m.anonOn; return }
    if (kind !== 'post') { m.wrongClicks = (m.wrongClicks || 0) + 1; return }
    m.clicks++
    const ph = m.phase(now)
    if (m.postedAt != null) { m.clickWhilePosting++; return }
    if (ph !== 'ready') { m.ignored++; return }
    if (locked(now)) { m.clicksWhileLocked++; m.lockedClickTimes.push(now); m.ignored++; return }
    if (o.react === 'never' || m.ignored - m.clicksWhileLocked < o.ignoreFirst) { m.ignored++; return }
    m.accepted++
    m.postedAt = now
    m.postedAnonymous = o.anon !== 'none' && m.anonOn
  }
  return m
}
function genClick(i) {
  const files = pick([0, 1, 2, 5, 10, 20])
  const video = chance(0.15)
  const images = [...Array(files)].map((_, k) => `C:/a/${k}.jpg`).concat(video ? ['C:/v/clip.mp4'] : [])
  const limit = video ? 120000 : Math.min(60000, 15000 + images.length * 3000)
  const o = {
    id: i, images, limit,
    nextFlow: chance(0.2), settingsLoadMs: pick([0, 500, 3000, 12000, 20000, 44000, 50000]),
    buttonAppearsAt: pick([0, 0, 0, 2000, 8000, 11000]),
    uploadUntil: pick([0, 0, 2000, 6000, 20000, limit - 2000, limit + 5000, 1e12]),
    lockStyle: pick(['disabled', 'busy', 'both']),
    ignoreFirst: pick([0, 0, 0, 1, 2, 3]), react: pick(['normal', 'normal', 'normal', 'disable_only', 'notice', 'never']),
    postingMs: pick([500, 3000, 20000]), reactDelayMs: pick([0, 0, 0, 300, 1500, 5000, 7000, 9000]),
    anon: pick(['none', 'none', 'off', 'on', 'on']), switchStuck: chance(0.2), groupPostAnonymous: chance(0.2), english: chance(0.1),
    hiddenDup: chance(0.15), ticker: chance(0.1), messengerSend: chance(0.2), messengerSwitch: chance(0.3),
    profile: chance(0.2)
  }
  return o
}
async function clickCase(pw, o) {
  const m = clickModel(o)
  const r = await runBlock(pw, CODES.click, m, { images: o.images, vars: o.groupPostAnonymous ? { groupPostAnonymous: true } : {},
    input: o.profile ? { verifyPostAfterClick: true } : {} })
  const kase = { ...o, result: r.result, clicks: m.clicks, accepted: m.accepted, switchClicks: m.switchClicks, logs: r.logs }
  bump('click')
  // Facebook nhận bài mà hộp không đổi gì quá 8 s: block bấm lại là thiết kế V684 (anh chốt chờ 8 s), chỉ đếm, không tính vi phạm.
  if (m.clickWhilePosting && o.reactDelayMs > 8000) bump('click_known_slow_reaction')
  else if (m.clickWhilePosting) bad('2847', kase, 'bấm khi Facebook đang đăng (đăng trùng)')
  if (m.accepted > 1) bad('2847', kase, 'Facebook nhận bài 2 lần')
  if (m.clicks > 3) bad('2847', kase, 'bấm quá 3 lần')
  if (m.wrongClicks) bad('2847', kase, 'bấm nhầm nút khác (Messenger / nút ẩn)')
  if (r.output && r.output.postClicks != null && r.output.postClicks !== m.clicks) bad('2847', kase, 'postClicks lệch số cú bấm')
  // Mốc bắt đầu chờ nút hết khoá ≈ lúc nút có mặt (cộng 2 s sau Tiếp, cộng thời gian tắt công tắc ≤ 5 s).
  // Tiếp bấm ở ~0, ngủ 2 s, rồi chờ nút Đăng 45 s (không có Tiếp: 10 s). Bảng Cài đặt có nút khi qua settingsLoadMs và buttonAppearsAt.
  const buttonAt = o.nextFlow ? Math.max(2000, o.settingsLoadMs, o.buttonAppearsAt) : o.buttonAppearsAt
  const buttonFound = buttonAt <= (o.nextFlow ? 2000 + 45000 : 10000) - 200
  if (!buttonFound && buttonAt > (o.nextFlow ? 2000 + 45000 : 10000) + 200) {
    if (!/^throw:waitForSelector timeout/.test(r.result)) bad('2847', kase, 'bảng Cài đặt quá 45 s mà không báo hết giờ')
    return
  }
  if (!buttonFound) return
  if (m.clicksWhileLocked && m.lockedClickTimes[0] < buttonAt + o.limit - 1000) bad('2847', kase, 'bấm khi nút còn khoá trước trần chờ')
  const anonBlocks = o.anon === 'on' && o.switchStuck && false
  const shouldPost = o.react !== 'never' && o.uploadUntil + 1000 < buttonAt + o.limit && o.ignoreFirst <= 2 && !anonBlocks
  if (shouldPost && m.accepted !== 1) bad('2847', kase, 'Facebook nhận được mà không đăng')
  if (m.accepted === 1) {
    const wantAnon = o.anon === 'on' && (o.groupPostAnonymous || o.switchStuck)
    if (o.anon !== 'none' && m.postedAnonymous !== wantAnon) bad('2847', kase, `đăng ${m.postedAnonymous ? 'ẩn danh' : 'tên thật'} sai cài đặt`)
    if (o.groupPostAnonymous && m.switchClicks) bad('2847', kase, 'chiến dịch bật ẩn danh mà block vẫn đụng công tắc')
  }
  if (r.result.startsWith('throw:') && !/Form đăng bài chưa đóng|waitForSelector timeout/.test(r.result)) bad('2847', kase, 'ném lỗi lạ: ' + r.result)
}

// ------------------------------------------------------------------ 2. block 2845 (dán nội dung định dạng)
function plainKey(html) { return html }
function pasteModel(o) {
  // Ô soạn là DOM thật; Facebook đưa nội dung vào ô sau delays[i] ms (-1 = bỏ qua lần dán đó). transform: Facebook đổi chữ khi đưa vào ô.
  const m = { pastes: 0, pending: [], inserted: 0 }
  const box = `<div contenteditable="true" role="textbox" data-k="box" style="width:300px;height:60px">${o.prefill || ''}</div>`
  const decoy = o.decoy ? `<div role="dialog" aria-label="Messenger" style="display:none"><div contenteditable="true" role="textbox" data-k="decoy"></div></div>` : ''
  m.base = doc(`${decoy}<div role="dialog" aria-label="Tạo bài viết"><form method="POST">${box}<div role="button" aria-label="Đăng">Đăng</div></form></div>`)
  m.html = () => m.base
  m.click = () => undefined
  const insert = async (pw, value, part) => {
    if (part !== 2) m.inserted++
    await pw.evaluate(([v, t, part]) => {
      const tpl = document.createElement('template'); tpl.innerHTML = v
      let text = tpl.content.textContent || ''
      if (t === 'nfc') text = text.normalize('NFC')
      if (t === 'nfd') text = text.normalize('NFD')
      if (t === 'collapse') text = text.replace(/\s+/g, ' ')
      if (t === 'nbsp') text = text.replace(/ /g, '\u00a0')
      if (t === 'zwsp') text = text.split('').join('\u200b')
      const el = document.querySelector('[data-k="box"]')
      const half = Math.ceil(text.length / 2)
      if (part === 1) text = text.slice(0, half)
      if (part === 2) text = text.slice(half)
      const p = document.createElement('p'); p.textContent = text; el.appendChild(p)
    }, [value, o.transform, part])
  }
  m.tick = async (pw, now) => {
    const due = m.pending.filter(x => x.at <= now)
    m.pending = m.pending.filter(x => x.at > now)
    for (const d of due) await insert(pw, d.value, d.part)
  }
  m.paste = async (pw, sel, value, now) => {
    const d = o.delays[m.pastes] ?? o.delays[o.delays.length - 1]
    m.pastes++
    const textLen = await pw.evaluate(v => { const t = document.createElement('template'); t.innerHTML = v; return String(t.content.textContent || '').replace(/\s+/g, '').length }, value)
    if (d < 0) return { accepted: textLen === 0, waitMs: textLen ? 750 : 0 }
    if (d <= 700) { await insert(pw, value); return { accepted: true, waitMs: Math.min(d, 750) } }
    if (o.chunked) { m.pending.push({ at: now + d, value, part: 1 }); m.pending.push({ at: now + d + 2000, value, part: 2 }) } else m.pending.push({ at: now + d, value })
    if (!textLen) return { accepted: true, waitMs: 0 }
    return { accepted: false, waitMs: 750 }
  }
  return m
}
const MALFORMED = [
  '', '   ', '<p></p>', '<p><br></p>', '😀😀🔥', '<b>!!!</b> ???', '<script>alert(1)</script><p>Xin chào</p>', '&amp;&lt;&gt; 100%',
  'A'.repeat(20000), '<p>Giá: 1.500.000đ</p>'.repeat(50), 'Tiếng Việt có dấu: Nguyễn Văn Ả, Đặng Thị Ổ', 'Nguyễn'.normalize('NFD') + ' Văn Ả'.normalize('NFD'),
  '<p>' + 'x'.repeat(39) + '</p><p>khác</p>', 'العربية שלום 中文 日本語 한국어', '<img src=x onerror=alert(1)>', '\u0000\u0001 control', '#{FULL_NAME} ơi',
  '<a href="https://zalo.me/0912345678">zalo.me/0912345678</a>', '🏠 Nhà 3 tầng 🏠'
]
function genPaste(i, pool) {
  const real = pool.length && chance(0.7)
  const content = real ? pick(pool) : pick(MALFORMED)
  const delays = [pick([0, 50, 400, 900, 1500, 4000, 7900, 8500, 15000, -1]), pick([0, 50, 1500, 8500, -1])]
  const transform = pick(['none', 'none', 'none', 'nfc', 'nfd', 'collapse', 'nbsp', 'zwsp'])
  const prefill = chance(0.08) ? pick(['Bài cũ', '__SAME__']) : ''
  return { id: i, real, content, delays, transform, prefill, decoy: chance(0.15), chunked: chance(0.15) }
}
async function pasteCase(pw, o) {
  const prefill = o.prefill === '__SAME__' ? `<p>${o.content}</p>` : o.prefill
  const m = pasteModel({ ...o, prefill })
  const r = await runBlock(pw, CODES.paste, m, { input: { content: o.content }, vars: { formattedContentEnabled: true, facebookStepMs: 10 } })
  // để nội dung đến muộn kịp vào ô (giờ ảo đã dừng; đẩy tất cả việc chờ)
  for (const p of m.pending) await m.tick(pw, Infinity)
  const textLen = await pw.evaluate(v => { const t = document.createElement('template'); t.innerHTML = v; return String(t.content.textContent || '').replace(/\s+/g, '').length }, o.content)
  const kase = { ...o, content: o.content.slice(0, 80) + (o.content.length > 80 ? `…(${o.content.length})` : ''), result: r.result, pastes: m.pastes, inserted: m.inserted,
    check: r.output?.pasteCheck }
  bump('paste')
  if (!textLen) {
    if (m.inserted > 1) bad('2845', kase, 'nội dung trống mà ô có nhiều bản')
    return
  }
  // Facebook đưa vào ô lần dán đầu (dù muộn) trong cửa sổ block còn chờ (750 ms + 8 s) thì block không được dán lần hai.
  // Nội dung vào ô thành hai phần (cách 2 s): đầu nội dung (40 ký tự đầu block dò) có ngay ở phần một khi nội dung dài.
  const late = o.chunked && textLen <= 80 ? 2000 : 0
  const d0 = o.delays[0] < 0 ? -1 : o.delays[0] + late
  const d1 = o.delays[1] < 0 ? -1 : o.delays[1] + late
  if (d0 >= 0 && d0 <= 750 + 8000 - 300) {
    if (m.inserted !== 1) bad('2845', kase, `lần dán đầu đã vào ô (sau ${d0} ms) mà ô có ${m.inserted} bản`)
    if (!r.result.startsWith('ok')) bad('2845', kase, 'nội dung đã vào ô mà block báo lỗi')
  }
  if (d0 < 0 && d1 >= 0 && d1 <= 750 + 8000 - 300 && !r.result.startsWith('ok')) bad('2845', kase, 'lần dán thứ hai đã vào ô mà block báo lỗi')
  if (m.inserted === 0 && r.result.startsWith('ok')) bad('2845', kase, 'ô trống mà block báo dán xong')
}

// ------------------------------------------------------------------ 3. block 2855 (Messenger "Tiếp tục")
function messengerModel(o) {
  const m = { continueClicks: 0, clickTimes: [], open: o.openAtStart, sent: false, hiddenClicks: 0 }
  m.html = now => {
    if (!m.open && o.textboxAt != null && now >= o.textboxAt) m.open = true
    const shown = !m.open && now >= o.continueAt && !(o.continueGoneAt != null && now >= o.continueGoneAt)
    const label = o.english ? 'Continue' : 'Tiếp tục'
    const cont = shown ? `<span>Những tin nhắn này được gửi trước khi đoạn chat được bảo mật bằng tính năng mã hóa đầu cuối.</span>
      <div aria-label="${label}" role="button" tabindex="0" data-k="continue" style="width:200px;height:30px"><span>${o.english ? 'Continue' : 'Tiếp tục'}</span></div>` : ''
    const ghost = o.ghost ? '<div aria-label="Tiếp tục" role="button" data-k="ghost" style="display:none">Tiếp tục</div>' : ''
    const header = o.headerPanel ? `<div role="banner"><div role="dialog" aria-label="Messenger"><span>Nhập mã PIN để khôi phục lịch sử chat.</span>
      <div role="button" aria-label="Tiếp tục" data-k="header" style="width:20px;height:20px">Tiếp tục</div></div></div>` : ''
    const box = m.open ? '<div role="textbox" contenteditable="true" data-k="box" style="width:300px;height:30px"></div>'
      : (o.hiddenBox ? '<div role="textbox" contenteditable="true" data-k="hiddenbox" style="display:none"></div>' : '')
    const modal = o.modalContinue ? '<div role="dialog" aria-label="Thông báo"><div role="button" aria-label="Tiếp tục" data-k="modal" style="width:50px;height:20px">Tiếp tục</div></div>' : ''
    return doc(`${header}<div role="navigation"></div><div role="main">${ghost}${box}${cont}${modal}</div>`)
  }
  m.click = (kind, now) => {
    if (kind === 'continue') {
      m.continueClicks++; m.clickTimes.push(now)
      if (o.opensAfter != null && m.continueClicks >= o.opensAfter) m.open = true
    } else if (kind === 'enter') { if (m.open) m.sent = true } else if (kind !== 'box') m.wrong = (m.wrong || 0) + 1
  }
  return m
}
function genMessenger(i) {
  const o = { id: i, openAtStart: chance(0.2), continueAt: pick([0, 0, 1500, 6000, 9000, 19000, 25000, 1e12]), opensAfter: pick([1, 1, 2, 3, 4, null]),
    textboxAt: chance(0.15) ? pick([3000, 12000, 19500, 21000]) : null, continueGoneAt: chance(0.1) ? pick([3000, 10000]) : null,
    english: chance(0.1), ghost: chance(0.15), headerPanel: chance(0.3), hiddenBox: chance(0.15), modalContinue: chance(0.15) }
  return o
}
async function messengerCase(pw, o) {
  const m = messengerModel(o)
  const r = await runBlock(pw, CODES.message, m, { input: { text: 'Chào bạn, shop gửi bảng giá' } })
  const kase = { ...o, result: r.result, clicks: m.continueClicks, sent: m.sent, times: m.clickTimes }
  bump('message')
  if (m.wrong) bad('2855', kase, 'bấm nhầm nút (khung Messenger đầu trang / nút ẩn)')
  if (m.continueClicks > 3) bad('2855', kase, 'bấm Tiếp tục quá 3 lần')
  for (let k = 1; k < m.clickTimes.length; k++) if (m.clickTimes[k] - m.clickTimes[k - 1] < 4000) bad('2855', kase, 'hai lần bấm cách nhau < 4 s')
  const fb55 = r.result === `returned:${V685.FB55.title}` || r.result === `throw:${V685.FB55.title}`
  // Có thể mở chat được trong 20 s (bằng bấm hoặc tự có ô nhập) thì phải gửi.
  const opensByClicks = o.continueAt < 20000 - 500 && o.opensAfter != null && o.opensAfter <= 3 && o.continueGoneAt == null &&
    o.continueAt + (o.opensAfter - 1) * 4000 <= 19500
  const canOpen = o.openAtStart || (o.textboxAt != null && o.textboxAt <= 20500) || opensByClicks
  if (canOpen && !m.sent) bad('2855', kase, 'mở được đoạn chat mà không gửi')
  if (fb55 && (m.continueClicks === 0 || m.sent)) bad('2855', kase, 'FB55 khi chưa bấm Tiếp tục / đã gửi')
  if (m.sent && !r.result.startsWith('ok')) bad('2855', kase, 'đã gửi mà kết quả lỗi: ' + r.result)
}

// ------------------------------------------------------------------ 4. block 2871 (FB49 / FB56 / FB48 …)
function verifyModel(o) {
  const label = o.sendLabel ? 'Gửi' : 'Đăng'
  const sw = o.sendLabel || o.switchOff ? `<div><span id="anonlbl">Đăng ẩn danh</span><input type="checkbox" role="switch" aria-checked="${o.sendLabel}" aria-labelledby="anonlbl"></div>` : ''
  const posting = o.posting ? `<div role="alert"><span>${o.postingText}</span></div>` : ''
  const upload = o.upload ? `<div><span style="color:#e41e3f">Không thể tải file của bạn lên: photo_3.jpg</span></div>` : ''
  const reqFail = o.reqFail ? '<div><span>Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn. Vui lòng thử lại.</span></div>' : ''
  const typedUpload = o.typedUpload ? 'Không thể tải file của bạn lên' : 'Bài thử'
  const closed = o.closed
  const body = closed ? '<div role="main"></div>' : `<div role="main"></div><div role="dialog" aria-label="Tạo bài viết"><form method="POST"><h2>Tạo bài viết</h2>${sw}
    <div contenteditable="true" role="textbox">${typedUpload}</div>${o.postingInForm ? posting : ''}
    <div role="button" aria-label="${label}"${o.disabled ? ' aria-disabled="true"' : ''} tabindex="0" style="width:200px;height:30px"><span>${label}</span></div>${upload}${reqFail}</form>${o.postingInForm ? '' : posting}</div>
    ${o.postingOutside ? '<div role="alert">Đang đăng</div>' : ''}${o.memberBanner ? '<div role="main"><span>Quản trị viên đã giới hạn để bạn chỉ được đăng 2 bài viết mỗi ngày</span></div>' : ''}`
  return { html: () => doc(body), click: () => undefined }
}
function genVerify(i) {
  return { id: i, upload: chance(0.5), posting: chance(0.5), postingText: pick(['Đang đăng', 'Đang đăng', ' Đang đăng ', 'Posting', 'Đang đăng…']),
    postingInForm: chance(0.5), postingOutside: chance(0.1), reqFail: chance(0.2), sendLabel: chance(0.2), switchOff: chance(0.2), disabled: chance(0.5),
    typedUpload: chance(0.1), closed: chance(0.1), memberBanner: chance(0.2) }
}
async function verifyCase(pw, o) {
  const r = await runBlock(pw, CODES.verify, verifyModel(o), { vars: { facebookPostPublishStartedAt: T0 - 61000 } })
  const msg = r.output?.message
  bump('verify')
  let want
  const postingSeen = o.posting && ['Đang đăng', ' Đang đăng ', 'Posting'].includes(o.postingText)
  if (o.closed) want = 'Form đăng bài đã đóng'
  else if (o.upload) want = postingSeen ? V685.FB56.title : 'Facebook không tải được ảnh hoặc video lên'
  else if (o.reqFail) want = o.memberBanner ? 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này' : 'Facebook báo gặp sự cố khi đăng bài'
  else want = 'Form đăng bài chưa đóng sau 60 giây'
  if (msg !== want) bad('2871', { ...o, msg, result: r.result }, `câu "${msg}" thay vì "${want}"`)
}

// ------------------------------------------------------------------ 5. DOM thật (và DOM thật bị sửa)
async function realDomChecks(pw) {
  if (!DOM_DIR) return
  const files = []
  for (const d of fs.readdirSync(DOM_DIR)) {
    const p = path.join(DOM_DIR, d)
    if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) if (f.endsWith('.html')) files.push(path.join(p, f))
    else if (d.endsWith('.html')) files.push(p)
  }
  const sample = files.filter(() => chance(0.6))
  for (const f of sample) {
    let html = fs.readFileSync(f, 'utf8')
    const mutation = pick(['none', 'none', 'anon_on', 'anon_off', 'messenger_send', 'messenger_switch_send', 'hide_post'])
    html = mutateDom(html, mutation)
    await pw.setContent(html, { waitUntil: 'domcontentloaded' })
    const facts = await pw.evaluate(([x]) => {
      const all = s => { const r = document.evaluate(s, document, null, 7, null); const a = []; for (let i = 0; i < r.snapshotLength; i++) a.push(r.snapshotItem(i)); return a }
      const post = all(x.post)
      const composerDialog = el => el.closest('[role="dialog"]')
      return {
        post: post.map(e => ({ label: e.getAttribute('aria-label') || e.textContent.trim().slice(0, 10), dialog: composerDialog(e)?.getAttribute('aria-label') || null,
          anonInDialog: !!composerDialog(e) && all(x.anon).some(s => composerDialog(e).contains(s)), inForm: !!e.closest('form') })),
        cont: all(x.cont).map(e => ({ dialog: !!e.closest('[role="dialog"]'), text: e.textContent.trim().slice(0, 20) })),
        anonOn: all(x.anon).filter(s => s.getAttribute('aria-checked') === 'true').length,
        composers: all(x.composer).length
      }
    }, [{ post: ELEMENTS.get('fb_post_button'), anon: ELEMENTS.get('fb_group_post_anonymous_switch'), cont: ELEMENTS.get('FbMessengerContinueButton'),
      composer: ELEMENTS.get('fb_composer_dialog') }])
    const kase = { file: path.basename(f).slice(0, 8), mutation, facts }
    bump('dom')
    for (const p of facts.post) {
      if (p.label === 'Gửi' && !p.anonInDialog) bad('dom', kase, 'fb_post_button khớp nút "Gửi" không nằm trong hộp có công tắc Đăng ẩn danh')
      if (p.dialog === 'Messenger') bad('dom', kase, 'fb_post_button khớp nút trong khung Messenger')
    }
    for (const c of facts.cont) if (c.dialog) bad('dom', kase, 'nút Tiếp tục khớp trong hộp thoại')
    if (facts.composers > 1) bad('dom', kase, `fb_composer_dialog khớp ${facts.composers} ô`)
  }
  // Block 2871 trên DOM thật lúc lỗi (không sửa DOM): câu phải khớp mã production đã ghi cho lượt đó (FB56 khi còn vòng quay "Đang đăng").
  if (!LABELS) return
  const labels = JSON.parse(fs.readFileSync(LABELS, 'utf8'))
  const want = {
    err_fb_account_access_limited: () => 'Facebook đang giới hạn quyền truy cập của tài khoản',
    err_group_post_frequency_limit: () => 'throw:Facebook báo giới hạn tần suất bạn đăng bài',
    // V683 (29/11): trang có băng "Quản trị viên đã giới hạn…" thì FB54, lượt này ghi FB48 trước khi có V683.
    err_fb_group_post_request_failed: html => html.includes('Quản trị viên đã giới hạn') ? 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này' : 'Facebook báo gặp sự cố khi đăng bài',
    err_engine_fb_action_failed: () => 'Form đăng bài chưa đóng sau 60 giây',
    err_fb_group_post_upload_failed: html => /role="alert"[^>]*>(?:<[^>]+>)*\s*Đang đăng\s*</.test(html) ? V685.FB56.title : 'Facebook không tải được ảnh hoặc video lên'
  }
  for (const f of files) {
    const code = labels[path.basename(f).slice(0, 8)]
    if (!want[code] || !chance(0.7)) continue
    const html = fs.readFileSync(f, 'utf8')
    const r = await runBlock(pw, CODES.verify, { html: () => html, click: () => undefined }, { vars: { facebookPostPublishStartedAt: T0 - 61000 } })
    const got = r.result.startsWith('throw:') ? r.result : r.output?.message
    bump('dom2871')
    if (got !== want[code](html)) bad('dom2871', { file: path.basename(f).slice(0, 8), code, got }, `câu "${got}" thay vì "${want[code](html)}"`)
  }
}
function mutateDom(html, mutation) {
  switch (mutation) {
    case 'anon_on': {
      // Như DOM yêu cầu 34: công tắc bật thì nút Đăng thành "Gửi" (cả nhãn lẫn chữ). DOM không có công tắc thì giữ nguyên.
      if (!/role="switch"/.test(html)) return html
      return html.replace(/(role="switch"[^>]*aria-checked=")false"/, '$1true"')
        .replace(/aria-label="Đăng"([^>]*role="button"[^>]*>)((?:<[^>]+>)*)Đăng/, 'aria-label="Gửi"$1$2Gửi')
    }
    case 'anon_off': return html.replace(/(role="switch"[^>]*aria-checked=")true"/, '$1false"')
    case 'messenger_send': return html.replace(/(<div[^>]*role="dialog"[^>]*aria-label="Messenger"[^>]*>)/, '$1<div role="button" aria-label="Gửi">Gửi</div>')
    case 'messenger_switch_send': return html.replace(/(<div[^>]*role="dialog"[^>]*aria-label="Messenger"[^>]*>)/, '$1<input role="switch" aria-checked="false"><div role="button" aria-label="Gửi">Gửi</div>')
    case 'hide_post': return html.replace(/aria-label="Đăng" role="button"/, 'aria-label="Đăng" role="button" style="display:none"')
    default: return html
  }
}

async function main() {
  const pool = CONTENTS ? JSON.parse(fs.readFileSync(CONTENTS, 'utf8')) : []
  const { chromium } = require('playwright')
  const browser = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) })
  const pw = await browser.newPage()
  const t = Date.now()
  try {
    await realDomChecks(pw)
    for (let i = 0; i < N; i++) await verifyCase(pw, genVerify(i))
    for (let i = 0; i < N; i++) await messengerCase(pw, genMessenger(i))
    for (let i = 0; i < N; i++) await pasteCase(pw, genPaste(i, pool))
    for (let i = 0; i < N; i++) await clickCase(pw, genClick(i))
  } finally { await browser.close() }
  const groups = {}
  for (const v of violations) { const k = v.split(' :: ')[0]; (groups[k] = groups[k] || []).push(v) }
  if (process.env.FUZZ_ALL) for (const v of violations) console.log(v.slice(0, 900))
  for (const [k, list] of Object.entries(groups)) console.log(`${list.length}× ${k}\n   vd: ${list[0].split(' :: ')[1].slice(0, 700)}`)
  console.log(`seed ${SEED} code ${CODE}: ${JSON.stringify(stats)} — ${violations.length} vi phạm, ${Math.round((Date.now() - t) / 1000)} s`)
  if (violations.length) process.exit(1)
}
main().catch(e => { console.error(e); process.exit(2) })
