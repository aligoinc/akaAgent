#!/usr/bin/env node
// Thử phần ĐỌC TRANG của V716 (lướt newsfeed Facebook) trên DOM Facebook thật đã lưu (ảnh + DOM lỗi engine, bảng auto_desktop_diagnostic_doms;
// DOM đã bỏ script / style nên trang đứng yên, không tải thêm bài): XPath bài, tách bài với khung chứa / bài lồng, khoá người đăng, nội dung,
// nút Thích của chính bài, nhận ra bài đã thích; rồi chạy nguyên code các block (chọn bài → đọc bài → thích → cuối vòng) như workflow 325,
// bản V716 và bản đang chạy, đếm cú bấm Thích thật trên trang. Không chạm DB, không chạm Facebook.
//
//   node scripts/engine-v2-facebook/v716-real-dom-check.cjs <thư mục chứa *.html, ĐỂ NGOÀI REPO> [--max 12] [--json <tệp kết quả>]
// DOM lấy bằng câu chỉ đọc: select image_id, encode(content,'base64') from auto_desktop_diagnostic_doms where image_id in (...), giải gzip.
// Chromium: CHROMIUM_PATH hoặc /opt/pw-browsers/chromium. Mã thoát 1 khi bản V716 vi phạm.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const V = require('../build-v716-sql.cjs')

const dir = process.argv[2]
if (!dir || !fs.existsSync(dir)) { console.error('Cần thư mục chứa các tệp .html (DOM Facebook thật, để ngoài repo)'); process.exit(2) }
const argv = process.argv.slice(3)
const opt = name => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined }
const MAX = Number(opt('max') || 12)
const HOME = 'https://www.facebook.com/'

function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

// Đọc cấu trúc trang bằng đúng XPath của production, độc lập với code block (để so với kết quả block).
const SURVEY = `(() => {
  const E = __E;
  const all = (xp, root) => { const o = []; const r = document.evaluate(xp, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); for (let i = 0; i < r.snapshotLength; i++) o.push(r.snapshotItem(i)); return o };
  const norm = s => String(s || '').replace(/\\s+/g, ' ').trim();
  const matches = all(E.fb_newsfeed_post);
  const rows = matches.map((p, i) => {
    const nested = matches.filter(q => q !== p && p.contains(q));
    const inNested = el => nested.some(q => q.contains(el));
    const authors = all(E.fb_newsfeed_post_author_link, p);
    const likes = all(E.fb_newsfeed_like_button, p);
    const ownLikes = likes.filter(b => !inNested(b));
    const content = all(E.fb_newsfeed_post_content, p)[0];
    const labels = Array.from(p.querySelectorAll('[role="button"][aria-label]')).map(b => b.getAttribute('aria-label')).filter(l => /thích|like|cảm xúc|reaction/i.test(l)).slice(0, 6);
    return {
      i, tag: p.tagName, role: p.getAttribute('role') || '', parent: matches.findIndex(q => q !== p && q.contains(p)), nested: nested.length,
      authors: authors.length, ownAuthors: authors.filter(a => !inNested(a)).length, firstAuthorOwn: authors.length ? !inNested(authors[0]) : null,
      likes: likes.length, ownLikes: ownLikes.length, pressed: ownLikes.map(b => b.getAttribute('aria-pressed')), likeLabels: labels,
      contentLen: content ? norm(content.innerText || content.textContent).length : 0, textLen: norm(p.innerText || p.textContent).length
    };
  });
  return { url: location.href, total: matches.length, feed: all("//*[@role='feed']").length, articles: all("//*[@role='article']").length, rows };
})()`

// Đếm cú bấm thật vào nút Thích (trang đứng yên nên bấm không đổi gì; ghi lại bài nào bị bấm, nút có thuộc bài lồng không).
const CLICK_SPY = `(() => {
  window.__clicks = [];
  const E = __E;
  const all = (xp, root) => { const o = []; const r = document.evaluate(xp, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); for (let i = 0; i < r.snapshotLength; i++) o.push(r.snapshotItem(i)); return o };
  document.addEventListener('click', ev => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('[role="button"]') : null;
    if (!btn) return;
    const posts = all(E.fb_newsfeed_post);
    const owners = posts.filter(p => p.contains(btn));
    const innermost = owners.find(p => !owners.some(q => q !== p && p.contains(q))) || null;
    const current = document.querySelector('[data-aka-newsfeed-current="1"]');
    window.__clicks.push({
      label: btn.getAttribute('aria-label') || String(btn.textContent || '').trim().slice(0, 30), pressed: btn.getAttribute('aria-pressed'),
      innermost: innermost ? posts.indexOf(innermost) : -1, current: current ? posts.indexOf(current) : -1,
      inCurrent: current ? current.contains(btn) : false, inComment: Boolean(btn.closest('[role="article"]') && current && btn.closest('[role="article"]') !== current && current.contains(btn.closest('[role="article"]')))
    });
  }, true);
})()`

async function runLoop(pw, variant, seed) {
  await pw.goto(HOME, { waitUntil: 'domcontentloaded' })
  const E = JSON.stringify(V.LIVE.elements)
  await pw.evaluate(CLICK_SPY.replace('__E', E))
  const random = rng(seed)
  let slept = 0
  const t0 = Date.now()
  class FakeDate extends Date { static now() { return t0 + (Date.now() - t0) + slept } }
  const page = {
    evaluate: (code, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)};\n${code}\n})()`),
    // Tải lại trang chủ: dựng lại đúng DOM đã lưu (đầu feed lặp lại các bài cũ như Facebook thật).
    async navigate() { await pw.goto(HOME, { waitUntil: 'domcontentloaded' }); await pw.evaluate(CLICK_SPY.replace('__E', E)) }
  }
  const helpers = {
    async element(name) { const x = V.LIVE.elements[name]; if (!x) throw new Error('Element không tồn tại: ' + name); return x },
    async sleep(ms) { slept += Number(ms || 0) },
    randomBetween(min, max) { const lo = Math.ceil(min); const hi = Math.floor(max); return Math.floor(random() * (hi - lo + 1)) + lo },
    log() {}
  }
  const codes = {}
  for (const b of V.BLOCKS) codes[b.key] = variant === 'live' ? b.code : b.newCode
  for (const b of V.LIVE.unchanged) codes[b.key] = b.code
  const fns = {}
  for (const [key, code] of Object.entries(codes)) fns[key] = new Function('page', 'helpers', 'vars', 'input', 'signal', 'Date', `return (async () => {\n${code}\n})()`)
  const vars = { newsfeedTimeMinutes: 30, enablePostLike: true, newsfeedLikeKind: 'bất kỳ', newsfeedLikeLimit: 50 }
  const run = (key, input) => fns[key](page, helpers, vars, input || {}, undefined, FakeDate)
  const rows = []
  await run('init_state', {})
  let n = 0
  while (vars.newsfeedState && vars.newsfeedState.shouldContinue === true && n < MAX) {
    n++
    const sel = await run('select_next_post', {})
    const picked = await pw.evaluate(`(() => { const E = ${E}; const r = document.evaluate(E.fb_newsfeed_post, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); const c = document.querySelector('[data-aka-newsfeed-current="1"]'); for (let i = 0; i < r.snapshotLength; i++) if (r.snapshotItem(i) === c) return i; return -1 })()`)
    const read = await run('read_post', sel)
    const wait = await run('wait_read', read)
    const before = await pw.evaluate('window.__clicks.length')
    const like = await run('like_post', { shouldLike: wait.readablePost === true && vars.newsfeedState.remainingLike > 0 })
    const clicks = await pw.evaluate(`window.__clicks.slice(${before})`)
    const adv = await run('advance_cursor', {})
    rows.push({
      n, hasPost: sel.hasPost === true, picked, total: sel.total, notReady: sel.notReady, noNewPost: sel.noNewPost === true,
      name: String(read.targetName || read.authorName || (vars.newsfeedState.currentPost || {}).authorName || '').length,
      contentLen: String(read.postContent || (vars.newsfeedState.currentPost || {}).content || '').length, readable: wait.readablePost === true,
      liked: like.liked === true, alreadyLiked: like.alreadyLiked === true, skip: like.skipReason || '', clicks,
      sessionEnd: Boolean(adv.sessionEnd), reloaded: adv.reloaded === true, endReason: adv.endReason || (vars.newsfeedState || {}).endReason || ''
    })
    if (sel.hasPost !== true && variant === 'live' && rows.filter(r => !r.hasPost).length >= 3) break
  }
  return { rows, state: vars.newsfeedState }
}

async function main() {
  const { chromium } = require('playwright')
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined)
  const browser = await chromium.launch(executablePath ? { executablePath } : {})
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort()
  const out = []
  let violations = 0
  for (const f of files) {
    const html = fs.readFileSync(path.join(dir, f), 'utf8')
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
    // Trang phải ở đúng địa chỉ https://www.facebook.com/ (block dựng khoá bài từ link tương đối theo location.origin); mọi request khác bị chặn.
    await ctx.route('**/*', route => (route.request().url() === HOME ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : route.abort()))
    const pw = await ctx.newPage()
    await pw.goto(HOME, { waitUntil: 'domcontentloaded' })
    const survey = await pw.evaluate(SURVEY.replace('__E', JSON.stringify(V.LIVE.elements)))
    // Bài "thật" theo cách đếm độc lập: phần tử khớp có tên người đăng của chính nó.
    const real = survey.rows.filter(r => r.ownAuthors > 0)
    const res = {}
    for (const variant of ['v716', 'live']) {
      try { res[variant] = await runLoop(pw, variant, 7) } catch (error) { res[variant] = { error: String(error && error.stack || error), rows: [] } }
    }
    await ctx.close()
    const v = []
    const rows = res.v716.rows
    if (res.v716.error) v.push('block lỗi: ' + res.v716.error.slice(0, 300))
    const pickedList = rows.filter(r => r.hasPost).map(r => r.picked)
    // Trang đứng yên, mỗi lần tải lại ra đúng các bài cũ: một bài chỉ được chọn một lần trong cả lượt (kể cả sau khi tải lại).
    if (new Set(pickedList).size !== pickedList.length) v.push('chọn lại bài đã xử lý: ' + pickedList.join(','))
    for (const r of rows) {
      if (!r.hasPost) continue
      const s = survey.rows[r.picked]
      if (!s) { v.push(`vòng ${r.n}: bài đang xử lý không khớp XPath bài`); continue }
      if (s.ownAuthors === 0) v.push(`vòng ${r.n}: chọn phần tử ${r.picked} không có tên người đăng của chính nó (khung chứa / bài lồng)`)
      if (s.parent >= 0 && survey.rows[s.parent].ownAuthors > 0) v.push(`vòng ${r.n}: chọn phần tử ${r.picked} nằm trong bài ${s.parent}`)
      for (const c of r.clicks) {
        if (!c.inCurrent) v.push(`vòng ${r.n}: bấm nút "${c.label}" ngoài bài đang xử lý`)
        if (c.innermost !== r.picked) v.push(`vòng ${r.n}: bấm nút "${c.label}" của phần tử ${c.innermost}, bài đang xử lý là ${r.picked}`)
        if (c.pressed === 'true' || /^(gỡ|remove)/i.test(String(c.label))) v.push(`vòng ${r.n}: bấm vào nút đang ở trạng thái đã thích ("${c.label}")`)
      }
      if (r.clicks.length > 1) v.push(`vòng ${r.n}: bấm ${r.clicks.length} lần trong một bài`)
      if (s.ownLikes > 0 && r.readable && !r.clicks.length && !r.alreadyLiked && /Không tìm thấy nút Thích/.test(r.skip)) v.push(`vòng ${r.n}: bài có nút Thích mà block báo không thấy`)
    }
    const pickedSet = new Set(pickedList)
    const missed = real.filter(r => !pickedSet.has(r.i) && !(r.parent >= 0 && survey.rows[r.parent].ownAuthors > 0)).map(r => r.i)
    violations += v.length
    const liveRows = res.live.rows
    const sum = rs => ({ vong: rs.length, coBai: rs.filter(r => r.hasPost).length, rong: rs.filter(r => !r.hasPost).length, bam: rs.reduce((a, r) => a + r.clicks.length, 0), daThich: rs.filter(r => r.alreadyLiked).length, baiKhacNhau: new Set(rs.filter(r => r.hasPost).map(r => r.picked)).size })
    const line = {
      file: f, url: survey.url, xpathKhop: survey.total, feed: survey.feed, article: survey.articles, baiCoTenRieng: real.length,
      khungChua: survey.rows.filter(r => r.nested > 0 && r.ownAuthors === 0).length, baiCoNutThich: real.filter(r => r.ownLikes > 0).length,
      v716: sum(rows), live: sum(liveRows), boSot: missed, endReason: (res.v716.state || {}).endReason || '', violations: v
    }
    out.push({ ...line, survey: survey.rows, v716Rows: rows, liveRows })
    console.log(`\n${f}: XPath bài khớp ${line.xpathKhop} phần tử (role=feed ${line.feed}, role=article ${line.article}); ${line.baiCoTenRieng} phần tử có tên người đăng riêng, `
      + `${line.khungChua} khung chứa, ${line.baiCoNutThich} bài có nút Thích riêng`)
    for (const r of survey.rows) console.log(`   [${r.i}] ${r.tag}${r.role ? '[' + r.role + ']' : ''} cha ${r.parent} lồng ${r.nested} | người đăng ${r.ownAuthors}/${r.authors} | Thích ${r.ownLikes}/${r.likes} pressed=${JSON.stringify(r.pressed)} nhãn=${JSON.stringify(r.likeLabels)} | nội dung ${r.contentLen} / chữ ${r.textLen}`)
    console.log(`   V716: ${JSON.stringify(line.v716)} kết thúc "${line.endReason}"; chọn lần lượt ${rows.map(r => r.hasPost ? r.picked : '-').join(',')}; bỏ sót ${JSON.stringify(missed)}`)
    for (const r of rows) console.log(`      vòng ${r.n}: ${r.hasPost ? 'bài ' + r.picked : 'không có bài' + (r.notReady ? ' (chưa đọc được ' + r.notReady + ')' : '')} tên ${r.name} ký tự, nội dung ${r.contentLen}, đọc được ${r.readable}, like ${r.liked}${r.alreadyLiked ? ' (đã thích từ trước)' : ''}${r.skip ? ' [' + r.skip + ']' : ''}, bấm ${r.clicks.map(c => c.label).join('|') || '-'}${r.sessionEnd ? ', hết phiên' : ''}${r.reloaded ? ', tải lại' : ''}`)
    console.log(`   Bản đang chạy: ${JSON.stringify(line.live)}; chọn lần lượt ${liveRows.map(r => r.hasPost ? r.picked : '-').join(',')}`)
    for (const x of v) console.log('   ✗ ' + x)
  }
  await browser.close()
  if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify(out, null, 1))
  console.log(`\n${files.length} trang, ${violations} vi phạm (V716)`)
  process.exit(violations ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
