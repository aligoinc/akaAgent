#!/usr/bin/env node
// Kiểm V711 (lướt newsfeed Facebook: phiên lướt, chọn bài theo dấu, không bấm Thích bài đã thích; đợt 1 của docs/FB_NEWSFEED_LAG_PLAN.md),
// không chạm DB thật:
//   node scripts/engine-v2-facebook/v711-smoke.cjs                   (cần Postgres 16 ở /usr/lib/postgresql/16/bin hoặc PGBIN=<thư mục>)
//   V711_ONLY=sql|feed   chạy một phần; V711_SEEDS=<số kịch bản trang giả, mặc định 4>
// 1. SQL: DB tạm có đúng các dòng production đọc 03/12 (10 block, sổ chép block, dòng danh mục bước block thích); chạy nguyên văn migration:
//    chỉ 10 block + sổ chép + md5 dòng bước đổi, hai bộ giống hệt nhau, không apply lại được; bản gỡ trả về đúng từng byte.
// 2. Chromium: chạy nguyên code các block (bản đang chạy và bản V711) qua một vòng lặp như workflow 325 trên trang newsfeed giả mô phỏng
//    Facebook (gỡ bài cũ khỏi trang khi lướt xuống, tải thêm bài khi gần cuối, hết bài sau một số bài, tải lại trang thì đầu feed lặp lại bài
//    cũ, một số bài đã được thích từ trước). Đồng hồ ảo: giờ của block = giờ thật × hệ số tăng tốc + thời gian ngủ của helpers.sleep.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const V = require('../build-v711-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const ONLY = process.env.V711_ONLY || ''
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

// ---------------------------------------------------------------- 1. SQL
function sqlChecks() {
  const bin = process.env.PGBIN || '/usr/lib/postgresql/16/bin'
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v711-pg-'))
  const port = Number(process.env.V711_PG_PORT || 55711)
  const run = (cmd, args, opts = {}) => {
    const r = spawnSync(path.join(bin, cmd), args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, ...opts })
    if (r.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr || r.stdout}`)
    return r
  }
  const asUser = process.getuid && process.getuid() === 0
  const wrap = (cmd, args, opts) => asUser
    ? (() => {
        const r = spawnSync('su', ['postgres', '-s', '/bin/sh', '-c', [path.join(bin, cmd), ...args].map(a => `'${String(a).replace(/'/g, `'\\''`)}'`).join(' ')],
          { encoding: 'utf8', input: opts && opts.input, env: { ...process.env, LC_ALL: 'C' } })
        if (r.status !== 0 && !(opts && opts.allowFail)) throw new Error(`${cmd}: ${r.stderr || r.stdout}`)
        return r
      })()
    : run(cmd, args, opts)
  if (asUser) spawnSync('chown', ['postgres', dir])
  wrap('initdb', ['-D', dir, '-U', 'postgres', '-A', 'trust', '--no-sync'])
  wrap('pg_ctl', ['-D', dir, '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-l', path.join(dir, 'log'), '-w', 'start'])
  const psql = (sql, allowFail = false) => wrap('psql', ['-h', dir, '-p', String(port), '-U', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-f', '-'],
    { input: sql, allowFail })
  try {
    const lit = s => `'${String(s).replace(/'/g, "''")}'`
    const tag = '$fx$'
    let setup = `
      CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
      CREATE TABLE public.auto_blocks (id bigint PRIMARY KEY, name text UNIQUE, code text, updated_at timestamptz DEFAULT now());
      CREATE TABLE public.auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint, engine_md5_at_copy text, source_md5_at_copy text);
      CREATE TABLE public.auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, commit_level int, send_ops jsonb, reviewed_code_md5 text, updated_at timestamptz);
      INSERT INTO public.auto_blocks VALUES (1, 'other', 'return 1', now());
      INSERT INTO public.auto_engine_block_steps VALUES (22, 2896, 2, '["press:Enter"]', '183af4001118b2caf939ff3f9e1c0a22', now());
      INSERT INTO public.auto_engine_block_steps VALUES (${V.STEP.id}, ${V.STEP.blockId}, ${V.STEP.commitLevel}, '${JSON.stringify(V.STEP.sendOps)}', '${V.STEP.reviewedMd5}', now());
    `
    for (const b of V.BLOCKS) {
      setup += `INSERT INTO public.auto_blocks VALUES (${b.engineId}, ${lit(b.engineName)}, ${tag}${b.code}${tag}, now());
        INSERT INTO public.auto_blocks VALUES (${b.sourceId}, ${lit(b.sourceName)}, ${tag}${b.code}${tag}, now());
        INSERT INTO public.auto_engine_block_copies VALUES (${b.engineId}, ${b.sourceId}, '${b.oldMd5}', '${b.oldMd5}');\n`
    }
    psql(setup)
    const dump = () => psql(`SELECT string_agg(id || ':' || md5(code), ',' ORDER BY id) FROM public.auto_blocks;
      SELECT string_agg(engine_block_id || ':' || engine_md5_at_copy || ':' || source_md5_at_copy, ',' ORDER BY engine_block_id) FROM public.auto_engine_block_copies;
      SELECT string_agg(id || ':' || reviewed_code_md5, ',' ORDER BY id) FROM public.auto_engine_block_steps;`).stdout.trim()
    const before = dump()
    const out = { before }
    const migration = fs.readFileSync(path.join(ROOT, 'migrations', `${V.NAME}.sql`), 'utf8')
    const rollback = fs.readFileSync(path.join(ROOT, 'migrations', `${V.ROLLBACK_NAME}.sql`), 'utf8')
    return {
      async run() {
        await check('SQL: bộ sinh và file migration / bản gỡ khớp nhau', async () => {
          assert.equal(migration, V.migration)
          assert.equal(rollback, V.rollback)
        })
        await check('SQL: bản gỡ từ chối khi V711 chưa apply', async () => {
          const r = psql(rollback, true)
          assert.notEqual(r.status, 0)
          assert.match(r.stderr, /Gỡ V711: block 2886/)
          assert.equal(dump(), before)
        })
        await check('SQL: apply chỉ đổi 10 block (hai bộ giống hệt nhau), sổ chép và md5 dòng bước block thích', async () => {
          psql(migration)
          const after = dump()
          out.after = after
          const rows = psql(`SELECT id, md5(code) FROM public.auto_blocks ORDER BY id`).stdout.trim().split('\n').map(l => l.split('|'))
          const map = Object.fromEntries(rows)
          assert.equal(map['1'], md5('return 1'))
          for (const b of V.BLOCKS) {
            assert.equal(map[String(b.engineId)], b.newMd5)
            assert.equal(map[String(b.sourceId)], b.newMd5)
            assert.equal(psql(`SELECT code FROM public.auto_blocks WHERE id = ${b.engineId}`).stdout.replace(/\n+$/, ''), b.newCode.replace(/\n+$/, ''))
          }
          assert.match(after, new RegExp(`${V.STEP.id}:${V.BLOCKS.find(b => b.key === 'like_post').newMd5}`))
          assert.match(after, /22:183af4001118b2caf939ff3f9e1c0a22/)
          for (const b of V.BLOCKS) assert.match(after, new RegExp(`${b.engineId}:${b.newMd5}:${b.newMd5}`))
        })
        await check('SQL: không apply lại được (sổ migration có V711 / code đã đổi)', async () => {
          psql(`INSERT INTO supabase_migrations.schema_migrations VALUES ('1', '${V.NAME}', NULL)`)
          const r = psql(migration, true)
          assert.notEqual(r.status, 0)
          assert.match(r.stderr, /V711 đã có trong sổ migration/)
          psql(`DELETE FROM supabase_migrations.schema_migrations`)
          const r2 = psql(migration, true)
          assert.notEqual(r2.status, 0)
          assert.match(r2.stderr, /không đúng bản cần có/)
          assert.equal(dump(), out.after)
        })
        await check('SQL: bản gỡ trả mọi dòng về đúng bản trước V711', async () => {
          psql(rollback)
          assert.equal(dump(), before)
          for (const b of V.BLOCKS) {
            assert.equal(psql(`SELECT md5(code) FROM public.auto_blocks WHERE id = ${b.sourceId}`).stdout.trim(), b.oldMd5)
          }
        })
        await check('SQL: sửa tay một block sau V711 thì bản gỡ dừng, không ghi đè', async () => {
          psql(migration)
          psql(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2898`)
          const r = psql(rollback, true)
          assert.notEqual(r.status, 0)
          assert.match(r.stderr, /Gỡ V711: block 2898/)
        })
      },
      stop() {
        wrap('pg_ctl', ['-D', dir, '-m', 'immediate', 'stop'], { allowFail: true })
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  } catch (error) {
    wrap('pg_ctl', ['-D', dir, '-m', 'immediate', 'stop'], { allowFail: true })
    fs.rmSync(dir, { recursive: true, force: true })
    throw error
  }
}

// ---------------------------------------------------------------- 2. Trang newsfeed giả + vòng lặp như workflow 325
const SPEED = 40 // hẹn giờ trong trang chạy nhanh hơn 40 lần; đồng hồ ảo của block tính theo cùng hệ số

function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

// Trang feed: mỗi lần tải trang, đầu feed là TOP bài lặp lại (bài Facebook hay đưa lại), sau đó là bài mới theo lượt tải, cung cấp
// tối đa SUPPLY bài rồi hết. Khi lướt xuống, bài nằm quá 2.500 px phía trên khung nhìn bị gỡ khỏi trang (thay bằng khoảng trống) như
// Facebook (chỉ giữ ~14–26 bài). Gần cuối thì tải thêm 4 bài sau 400 ms. Bài thứ 7, 14… đã được thích từ trước. Một số bài không có chữ,
// một số bài chưa có tên người đăng (khung đang tải).
function feedHtml(load, opts) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>feed</title>
<style>body{margin:0;font:14px sans-serif} .post{height:${opts.postHeight}px;border-bottom:1px solid #ccc;box-sizing:border-box;padding:8px}</style>
<script>
(() => {
  const st = window.setTimeout.bind(window);
  window.setTimeout = (f, ms, ...a) => st(f, Math.max(0, Number(ms || 0) / ${SPEED}), ...a);
})();
</script></head><body>
<div role="main"><div id="top-spacer" style="height:0px"></div><div role="feed" id="feed"></div><div id="loading" style="height:200px">...</div></div>
<script>
(() => {
  const LOAD = ${load};
  const TOP = ${opts.top};
  const SUPPLY = ${opts.supply};
  const ids = [];
  for (let i = 0; i < TOP; i++) ids.push(1 + i);
  for (let i = 0; i < SUPPLY - TOP; i++) ids.push(1000 + LOAD * ${opts.newPerLoad} + i);
  let next = 0;
  let removedHeight = 0;
  let loading = false;
  window.__maxPosts = 0;
  const feed = document.getElementById('feed');
  function make(id) {
    const el = document.createElement('div');
    el.className = 'post';
    el.setAttribute('role', 'article');
    el.dataset.postId = String(id);
    const skeleton = id % ${opts.skeletonEvery} === 0;
    const textless = id % ${opts.textlessEvery} === 0;
    const liked = id % 7 === 0;
    el.innerHTML = (skeleton ? '<div class="skeleton"></div>' : '<h3 class="html-h3"><a href="/user' + (id % 17) + '?__cft__=x' + Math.random() + '">Người ' + (id % 17) + '</a></h3>')
      + (textless ? '<div>ảnh</div>' : '<div dir="auto"><div data-ad-rendering-role="story_message">Bài số ' + id + ' nói về chuyện thứ ' + (id * 7 % 13) + ' trong ngày, có vài chữ để đọc.</div></div>')
      + '<div role="button" aria-label="' + (liked ? 'Gỡ Thích' : 'Thích') + '">Thích</div>';
    const btn = el.querySelector('[role=button]');
    btn.addEventListener('click', () => {
      const was = btn.getAttribute('aria-label');
      btn.setAttribute('aria-label', was === 'Thích' ? 'Gỡ Thích' : 'Thích');
      navigator.sendBeacon('/event', JSON.stringify({ type: was === 'Thích' ? 'like' : 'unlike', id, load: LOAD }));
    });
    if (skeleton) st2(() => { const h = document.createElement('h3'); h.className = 'html-h3'; h.innerHTML = '<a href="/user' + (id % 17) + '">Người</a>'; el.prepend(h); el.querySelector('.skeleton') && el.querySelector('.skeleton').remove(); }, 1500);
    return el;
  }
  function st2(f, ms) { window.setTimeout(f, ms); }
  function append(n) {
    for (let i = 0; i < n && next < ids.length; i++) feed.appendChild(make(ids[next++]));
    window.__maxPosts = Math.max(window.__maxPosts, feed.children.length);
    document.getElementById('loading').style.display = next >= ids.length ? 'none' : 'block';
  }
  function prune() {
    for (const el of Array.from(feed.children)) {
      if (el.getBoundingClientRect().bottom < -2500) {
        removedHeight += el.getBoundingClientRect().height;
        el.remove();
      } else break;
    }
    document.getElementById('top-spacer').style.height = removedHeight + 'px';
  }
  function onScroll() {
    prune();
    const last = feed.lastElementChild;
    if (!loading && next < ids.length && last && last.getBoundingClientRect().bottom < window.innerHeight + 800) {
      loading = true;
      st2(() => { append(4); loading = false; }, 400);
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  append(${opts.initial});
})();
</script></body></html>`
}

// Máy chủ trang feed giả: mỗi GET / là một lần tải trang (đếm lượt), POST /event ghi cú bấm Thích / bỏ thích.
async function startFeedServer(opts) {
  const state = { loads: 0, events: [] }
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/event') {
      let body = ''
      req.on('data', c => { body += c })
      req.on('end', () => { try { state.events.push(JSON.parse(body)) } catch {} res.writeHead(204); res.end() })
      return
    }
    if (req.url !== '/') { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(feedHtml(state.loads++, opts))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  state.base = `http://127.0.0.1:${server.address().port}/`
  state.close = () => new Promise(resolve => server.close(resolve))
  return state
}

// Chạy nguyên code block như workflow 325: khởi tạo, rồi vòng (chọn bài, đọc, chờ đọc, thích, cuối vòng) tới khi block tắt cờ chạy tiếp
// (trần 1.000 vòng như node vòng lặp), rồi kết thúc lượt. Kiểm tra AI "có nên thích" coi như luôn đúng với bài đọc được.
// pageApi: { evaluateWrapped(script) , navigate() , maxPosts() }.
async function runNewsfeedLoop({ pageApi, variant, opts, seed, server }) {
  const random = rng(seed)
  const realStart = Date.now()
  let slept = 0
  const virtualNow = () => realStart + (Date.now() - realStart) * SPEED + slept
  class FakeDate extends Date { static now() { return virtualNow() } }
  const logs = []
  const page = {
    async evaluate(code, ...args) {
      return pageApi.evaluateWrapped(`(async function() { var __args = ${JSON.stringify(args)};\n${code}\n})()`)
    },
    async navigate() { await pageApi.navigate(server.base) }
  }
  const helpers = {
    async element(name) {
      const x = V.LIVE.elements[name]
      if (!x) throw new Error('Element không tồn tại: ' + name)
      return x
    },
    async sleep(ms) { slept += Number(ms || 0); await new Promise(r => setTimeout(r, 0)) },
    randomBetween(min, max) { const lo = Math.ceil(min); const hi = Math.floor(max); return Math.floor(random() * (hi - lo + 1)) + lo },
    log(message) { logs.push(String(message)) }
  }
  const fns = {}
  const codes = {}
  for (const b of V.BLOCKS) codes[b.key] = variant === 'live' ? b.code : b.newCode
  for (const b of V.LIVE.unchanged) codes[b.key] = b.code
  for (const [key, code] of Object.entries(codes)) {
    fns[key] = new Function('page', 'helpers', 'vars', 'input', 'signal', 'Date', `return (async () => {\n${code}\n})()`)
  }
  const vars = { newsfeedTimeMinutes: opts.minutes, enablePostLike: true, newsfeedLikeKind: 'bất kỳ', newsfeedLikeLimit: opts.likeLimit }
  const runBlock = (key, input) => fns[key](page, helpers, vars, input || {}, undefined, FakeDate)

  const stats = { iterations: 0, noPost: 0, liked: 0, maxSelectRealMs: 0 }
  let maxPosts = 0
  await runBlock('init_state', {})
  while (vars.newsfeedState && vars.newsfeedState.shouldContinue === true && stats.iterations < 1000) {
    stats.iterations++
    const t0 = Date.now()
    const sel = await runBlock('select_next_post', {})
    stats.maxSelectRealMs = Math.max(stats.maxSelectRealMs, Date.now() - t0)
    if (sel.hasPost !== true) stats.noPost++
    const read = await runBlock('read_post', sel)
    const wait = await runBlock('wait_read', read)
    const shouldLike = wait.readablePost === true && vars.newsfeedState.remainingLike > 0
    const like = await runBlock('like_post', { shouldLike })
    if (like.liked === true) stats.liked++
    maxPosts = Math.max(maxPosts, Number(await pageApi.maxPosts().catch(() => 0)) || 0)
    await runBlock('advance_cursor', {})
  }
  const finalize = await runBlock('finalize', {})
  await new Promise(r => setTimeout(r, 300))
  const likesById = new Map()
  for (const e of server.events) likesById.set(e.id, (likesById.get(e.id) || []).concat(e.type))
  return {
    stats, events: server.events, likesById, loads: server.loads, finalize, logs, maxPosts,
    virtualMinutes: (virtualNow() - realStart) / 60000,
    state: vars.newsfeedState
  }
}

async function feedScenario(browser, seed, variant, opts) {
  const server = await startFeedServer(opts)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const pw = await ctx.newPage()
  await pw.goto(server.base)
  try {
    return await runNewsfeedLoop({
      seed, variant, opts, server,
      pageApi: {
        evaluateWrapped: script => pw.evaluate(script),
        navigate: url => pw.goto(url).then(() => undefined),
        maxPosts: () => pw.evaluate(() => window.__maxPosts)
      }
    })
  } finally {
    await ctx.close()
    await server.close()
  }
}

async function feedChecks() {
  const { chromium } = require('playwright')
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined)
  const browser = await chromium.launch(executablePath ? { executablePath } : {})
  const seeds = Number(process.env.V711_SEEDS || 4)
  const base = { postHeight: 620, top: 8, supply: 40, newPerLoad: 30, initial: 6, skeletonEvery: 11, textlessEvery: 9, minutes: 110, likeLimit: 50 }
  try {
    const live = await feedScenario(browser, 1, 'live', base)
    await check('đối chứng bản đang chạy: hết bài giả rồi quay rỗng tới hết vòng lặp', async () => {
      console.log(`  bản đang chạy: ${live.stats.iterations} vòng, ${live.stats.noPost} vòng không có bài, ${live.stats.liked} like, `
        + `${live.loads} lần tải trang, ${live.virtualMinutes.toFixed(0)} phút ảo, DOM tối đa ${live.maxPosts} bài`)
      assert.ok(live.stats.noPost >= 50, 'bản đang chạy phải quay rỗng nhiều vòng')
      assert.equal(live.loads, 1, 'bản đang chạy không tải lại trang')
    })

    for (let seed = 1; seed <= seeds; seed++) {
      const r = await feedScenario(browser, seed, 'v711', { ...base, supply: 30 + seed * 7, top: 4 + seed })
      const label = `V711 seed ${seed}`
      await check(`${label}: mỗi bài bấm Thích tối đa một lần, không bỏ thích bài nào, không bấm bài đã thích từ trước`, async () => {
        for (const [id, types] of r.likesById) {
          assert.deepEqual(types, ['like'], `bài ${id}: ${types.join(',')}`)
          assert.notEqual(id % 7, 0, `bài ${id} đã được thích từ trước mà vẫn bấm`)
        }
      })
      await check(`${label}: không quay rỗng (tối đa 3 vòng không có bài mỗi phiên), kết thúc lượt có lý do`, async () => {
        const sessions = Number(r.state.sessionIndex || 1)
        console.log(`  ${label}: ${r.stats.iterations} vòng, ${r.stats.noPost} vòng không có bài, ${r.stats.liked} like, ${sessions} phiên, `
          + `${r.loads} lần tải trang, ${r.virtualMinutes.toFixed(0)} phút ảo, lý do ${r.state.endReason}, bỏ qua bài đã xem ${r.state.skippedSeen}, DOM tối đa ${r.maxPosts} bài`)
        assert.ok(r.stats.noPost <= sessions * 3, `${r.stats.noPost} vòng rỗng / ${sessions} phiên`)
        assert.ok(['no_more_posts', 'limit_reached', 'time_up'].includes(r.state.endReason), r.state.endReason)
        assert.equal(r.finalize.finalReload, true)
        assert.equal(r.loads, Number(r.state.reloads) + 2, 'mỗi phiên mới tải lại trang chủ một lần, xong lượt tải lại một lần')
      })
      await check(`${label}: like nhiều hơn bản đang chạy hoặc đủ số đặt, phiên dài trong khoảng 12–30 bài`, async () => {
        assert.ok(r.stats.liked >= Math.min(base.likeLimit, live.stats.liked), `${r.stats.liked} < ${live.stats.liked}`)
        assert.ok(Number(r.state.sessionPostLimit) >= 12 && Number(r.state.sessionPostLimit) <= 30)
      })
    }

    // Feed không bao giờ hết: lượt kết thúc theo số like đặt hoặc hết giờ, các phiên đều được tải lại.
    const endless = await feedScenario(browser, 9, 'v711', { ...base, supply: 400, likeLimit: 50, minutes: 110 })
    await check('V711 feed dài: đủ 50 like, phiên mới mỗi 12–30 bài, trang không giữ quá nhiều bài', async () => {
      console.log(`  feed dài: ${endless.stats.iterations} vòng, ${endless.stats.liked} like, ${endless.state.sessionIndex} phiên, `
        + `${endless.loads} lần tải trang, ${endless.virtualMinutes.toFixed(0)} phút ảo, lý do ${endless.state.endReason}, DOM tối đa ${endless.maxPosts} bài`)
      assert.equal(endless.stats.liked, 50)
      assert.equal(endless.state.endReason, 'limit_reached')
      assert.ok(Number(endless.state.sessionIndex) >= 2)
      assert.ok(endless.stats.noPost <= Number(endless.state.sessionIndex) * 3)
    })

    // Feed hết bài thật: mỗi lần tải lại vẫn chỉ ra đúng các bài cũ. Hai phiên liền không có bài mới thì kết thúc lượt, không chờ hết giờ.
    const dry = await feedScenario(browser, 3, 'v711', { ...base, supply: 15, top: 15, likeLimit: 50, minutes: 110 })
    await check('V711 feed hết bài: kết thúc lượt sau hai phiên không có bài mới, không quay rỗng, không thích lại bài cũ', async () => {
      console.log(`  feed hết bài: ${dry.stats.iterations} vòng, ${dry.stats.noPost} vòng không có bài, ${dry.stats.liked} like, ${dry.state.sessionIndex} phiên, `
        + `${dry.loads} lần tải trang, ${dry.virtualMinutes.toFixed(1)} phút ảo, lý do ${dry.state.endReason}, bỏ qua bài đã xem ${dry.state.skippedSeen}`)
      assert.equal(dry.state.endReason, 'no_more_posts')
      assert.ok(dry.stats.noPost <= 3, `${dry.stats.noPost}`)
      assert.ok(dry.virtualMinutes < 30, `${dry.virtualMinutes}`)
      assert.ok(Number(dry.state.skippedSeen) >= 10)
      for (const [id, types] of dry.likesById) assert.deepEqual(types, ['like'], `bài ${id}`)
    })

    await check('V711 nghỉ giữa hai phiên trong khoảng 20–90 giây', async () => {
      for (const r of [endless, dry]) {
        const breaks = Number(r.state.reloads || 0)
        const rest = Number(r.state.restMsTotal || 0)
        assert.ok(rest >= breaks * 20000 && rest <= (breaks + 1) * 90000, `${breaks} lần nghỉ, ${rest} ms`)
      }
    })

    // Hết giờ giữa chừng: ít phút, feed dài.
    const short = await feedScenario(browser, 5, 'v711', { ...base, supply: 400, likeLimit: 500, minutes: 10 })
    await check('V711 lượt 10 phút: kết thúc vì hết giờ, không quá giờ đặt nhiều', async () => {
      console.log(`  lượt 10 phút: ${short.stats.liked} like, ${short.virtualMinutes.toFixed(1)} phút ảo, lý do ${short.state.endReason}`)
      assert.equal(short.state.endReason, 'time_up')
      assert.ok(short.virtualMinutes < 14, `${short.virtualMinutes}`)
    })
  } finally {
    await browser.close()
  }
}

module.exports = { feedHtml, startFeedServer, runNewsfeedLoop, V }

if (require.main === module) (async () => {
  let sql = null
  try {
    if (ONLY !== 'feed') { sql = sqlChecks(); await sql.run() }
    if (ONLY !== 'sql') await feedChecks()
  } finally {
    if (sql) sql.stop()
  }
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  process.exit(failed === 0 ? 0 : 1)
})().catch(error => { console.error(error); process.exit(1) })
