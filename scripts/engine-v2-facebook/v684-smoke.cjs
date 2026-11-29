#!/usr/bin/env node
// Kiểm V684 (29/11/2026: block 2847 bấm Đăng / 2845 dán nội dung định dạng của engine Facebook), không chạm DB thật:
//   CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/engine-v2-facebook/v684-smoke.cjs
// 1. PostgreSQL cục bộ: bảng tối thiểu nạp đúng bản production đọc 29/11 (fixture), chạy nguyên văn migration: chỉ 2 block + 2 dòng danh mục
//    bước đổi, bộ cũ 28 / 30 giữ nguyên, không apply lại được, bản gỡ trả về như cũ.
// 2. Chromium: chạy nguyên code block bản đang chạy và bản V684 trên hộp Tạo bài viết giả dựng theo ảnh + DOM yêu cầu 23 / 24 / 46 / 47.
//    Block 2847 chạy trên đồng hồ ảo (helpers.sleep đẩy giờ); block 2845 chạy giờ thật vì Facebook đưa nội dung vào ô bằng setTimeout trên trang.
//    V684_ONLY=sql | chromium để chạy một phần.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V = require('../build-v684-sql.cjs')
// V686_CODE=1: chạy phần Chromium với code / element bản V686 (scripts/engine-v2-facebook/v686-fix.cjs) để kiểm bản sửa không làm hỏng ca cũ.
if (process.env.V686_CODE) {
  const FIX = require('./v686-fix.cjs')
  if (V.BLOCKS.paste) V.BLOCKS.paste.newCode = FIX.applyEdits(V.BLOCKS.paste.newCode, FIX.EDITS.paste, 'paste')
  V.BLOCKS.click.newCode = FIX.applyEdits(V.BLOCKS.click.newCode, FIX.EDITS.click, 'click')
  for (const u of V.ELEMENT_UPDATES || []) u.to = FIX.applyXPath(u.name, u.to)
}

const ROOT = path.resolve(__dirname, '../..')
const PORT = Number(process.env.ENGINE_FB_V684_PORT || 55684)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations', `${V.NAME}.sql`), 'utf8')
const ROLLBACK = fs.readFileSync(path.join(ROOT, 'migrations', `${V.ROLLBACK_NAME}.sql`), 'utf8')
const ELEMENTS = new Map(V.LIVE.elements.map(e => [e.name, e.xpath]))
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}
async function rejects(db, sql, pattern) {
  try { await db.query(sql) } catch (error) {
    await db.query('ROLLBACK').catch(() => undefined)
    assert.match(String(error.message), pattern)
    return
  }
  assert.fail('câu lệnh phải bị từ chối')
}

// ---------------------------------------------------------------- 1. SQL
async function sqlChecks() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v684-', timeoutMs: 300_000 })
  const db = await cluster.connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text);
      CREATE TABLE public.auto_blocks (id bigint PRIMARY KEY, name text NOT NULL, code text NOT NULL, updated_at timestamptz);
      CREATE TABLE public.auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint NOT NULL, workflow_id bigint, commit_level integer NOT NULL,
        reviewed_code_md5 text, send_ops jsonb, updated_at timestamptz);
      CREATE TABLE public.auto_elements (name text PRIMARY KEY, xpath text)`)
    for (const b of V.LIVE.blocks) await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3)`, [b.id, b.name, b.code])
    // Bộ cũ 28 / 30 cùng code với bản engine lúc đọc (md5 trong fixture bằng nhau).
    for (const b of Object.values(V.BLOCKS)) {
      const live = V.LIVE.blocks.find(x => x.id === b.id)
      await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3)`, [b.sourceId, live.name.replace('[engine] ', ''), live.code])
    }
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES (2871, '[engine] fb_verify_group_post_form_closed', 'khác')`)
    for (const s of V.LIVE.steps) {
      await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, workflow_id, commit_level, reviewed_code_md5, send_ops) VALUES ($1,$2,$3,$4,$5,$6)`,
        [s.id, s.block_id, s.workflow_id, s.commit_level, s.reviewed_code_md5, JSON.stringify(s.send_ops)])
    }
    await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, workflow_id, commit_level, reviewed_code_md5) VALUES (4, 2871, NULL, 1, 'x')`)
    for (const e of V.LIVE.elements) await db.query(`INSERT INTO public.auto_elements (name, xpath) VALUES ($1, $2)`, [e.name, e.xpath])
    const dump = async () => ({
      blocks: (await db.query(`SELECT id, md5(code) AS m FROM public.auto_blocks ORDER BY id`)).rows,
      steps: (await db.query(`SELECT id, block_id, commit_level, reviewed_code_md5, send_ops FROM public.auto_engine_block_steps ORDER BY id`)).rows,
      elements: (await db.query(`SELECT * FROM public.auto_elements ORDER BY name`)).rows
    })
    const before = await dump()
    await check('bản gỡ từ chối khi V684 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V684: block 2845 khác bản V684/) })
    await db.query(MIGRATION)
    const after = await dump()
    await check('apply: chỉ đổi block 2845 / 2847 và md5 dòng bước 2 / 3; bộ cũ 28 / 30, block khác, element giữ nguyên', async () => {
      for (const b of Object.values(V.BLOCKS)) {
        assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [b.id])).rows[0].code, b.newCode)
        assert.equal(after.blocks.find(x => Number(x.id) === b.id).m, b.newMd5)
      }
      const changed = new Set(Object.values(V.BLOCKS).map(b => b.id))
      assert.deepEqual(after.blocks.filter(x => !changed.has(Number(x.id))), before.blocks.filter(x => !changed.has(Number(x.id))))
      assert.deepEqual(after.steps.map(s => [Number(s.id), s.reviewed_code_md5]),
        before.steps.map(s => [Number(s.id), V.STEP_IDS.includes(Number(s.id)) ? V.BLOCKS.click.newMd5 : s.reviewed_code_md5]))
      assert.deepEqual(after.steps.map(s => [s.commit_level, s.send_ops]), before.steps.map(s => [s.commit_level, s.send_ops]))
      assert.deepEqual(after.elements, before.elements)
    })
    await check('apply lần hai bị từ chối; sổ migration đã có V684 cũng bị từ chối', async () => {
      await rejects(db, MIGRATION, /V684: block 2845 khác bản đã đọc/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129999999', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V684: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261129999999'`)
    })
    await db.query(ROLLBACK)
    await check('bản gỡ: block, dòng bước về đúng bản trước V684', async () => {
      assert.deepEqual(await dump(), before)
      for (const b of Object.values(V.BLOCKS)) assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [b.id])).rows[0].code, b.oldCode)
    })
    await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2847`)
    await check('block đã bị sửa khác bản đã đọc: migration dừng, không ghi gì', async () => {
      await rejects(db, MIGRATION, /V684: block 2847 khác bản đã đọc/)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = 2845`)).rows[0].m, V.BLOCKS.paste.oldMd5)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- 2. Chromium: block 2847 (đồng hồ ảo)
// Hộp dựng theo DOM yêu cầu 46 (role=dialog > form, ô soạn contenteditable, nút <div aria-label="Đăng" role="button" tabindex="0">, không
// aria-disabled khi bấm được) và yêu cầu 47 (nút Tiếp; bảng "Cài đặt bài viết" khung xám rồi mới có nút Đăng).
const BODY = 'Bánh mì nóng giòn mỗi sáng, giao tận nơi'
function postPageHtml(s) {
  if (s.phase === 'closed') return '<!doctype html><html><head><meta charset="utf-8"></head><body><div role="main"></div></body></html>'
  let dialog
  if (s.phase === 'settings_loading') {
    dialog = `<div role="dialog" aria-label="Cài đặt bài viết"><h2>Cài đặt bài viết</h2><div style="height:20px;background:#ddd"></div></div>`
  } else if (s.phase === 'settings') {
    dialog = `<div role="dialog" aria-label="Cài đặt bài viết"><h2>Cài đặt bài viết</h2><div>Đối tượng của bài viết</div>
      <div role="button" aria-label="Lưu" tabindex="0">Lưu</div>${postButton(s)}${s.overlay || ''}</div>`
  } else {
    const action = s.nextFlow ? `<div role="button" aria-label="Tiếp" tabindex="0"><span>Tiếp</span></div>` : postButton(s)
    const uploading = s.busy ? '<div role="progressbar" aria-valuetext="Đang tải lên">..</div>' : ''
    dialog = `<div role="dialog" aria-label="Tạo bài viết"><form method="POST"><h2>Tạo bài viết</h2>
      <div contenteditable="true" role="textbox">${BODY}</div><div><img alt="anh-1" width="40" height="40">${uploading}</div>
      ${action}${s.notice || ''}</form>${s.overlay || ''}</div>`
  }
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><div role="main"><div role="feed"></div></div>${dialog}</body></html>`
}
function postButton(s) {
  return `<div role="button" aria-label="Đăng"${s.disabled ? ' aria-disabled="true"' : ''} tabindex="0" style="width:200px;height:30px"><span>Đăng</span></div>`
}

const POSTING_OVERLAY = '<div role="alert"><span>Đang đăng</span></div>'
const REQUEST_FAILED = '<div><span style="color:#e41e3f">Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn. Vui lòng thử lại.</span></div>'
// Mô hình Facebook: trả trạng thái trang theo giờ ảo tính từ lúc block bắt đầu (ms); click(target) đổi mô hình. accepted = số lần Facebook nhận bài (phải ≤ 1).
function makeFacebook(opts) {
  const m = { accepted: 0, clicks: 0, ignored: 0, clickWhilePosting: 0, nextClicked: false, nextAt: null, postedAt: null }
  m.state = now => {
    if (m.postedAt != null) {
      if (opts.react === 'disable_only') return { phase: m.nextClicked ? 'settings' : 'composer', disabled: true }
      if (opts.react === 'notice') return { phase: m.nextClicked ? 'settings' : 'composer', notice: REQUEST_FAILED }
      if (now >= m.postedAt + (opts.postingMs ?? 3000)) return { phase: 'closed' }
      return { phase: m.nextClicked ? 'settings' : 'composer', disabled: true, overlay: POSTING_OVERLAY }
    }
    if (opts.nextFlow && !m.nextClicked) return { phase: 'composer', nextFlow: true }
    if (opts.nextFlow && now < m.nextAt + (opts.settingsLoadMs ?? 1000)) return { phase: 'settings_loading' }
    const uploading = now < (opts.uploadUntil ?? 0)
    return { phase: opts.nextFlow ? 'settings' : 'composer', disabled: uploading && opts.disableWhileUploading !== false, busy: uploading && opts.busyWhileUploading }
  }
  m.click = (target, now) => {
    if (target === 'next') { m.nextClicked = true; m.nextAt = now; return }
    m.clicks++
    const st = m.state(now)
    if (m.postedAt != null) { m.clickWhilePosting++; return }
    if (st.disabled || st.busy || st.phase === 'settings_loading') { m.ignored++; return }
    if (opts.react === 'never' || m.ignored < (opts.ignoreFirst ?? 0)) { m.ignored++; return }
    m.accepted++
    m.postedAt = now
  }
  return m
}

async function runClickBlock(pw, code, kase) {
  const t0 = 1_800_000_000_000
  const clock = { now: t0 }
  const fb = makeFacebook(kase.fb)
  let shown = null
  const render = async () => {
    const html = postPageHtml(fb.state(clock.now - t0))
    if (html !== shown) { await pw.setContent(html); shown = html }
  }
  await render()
  const signal = { aborted: false }
  const count = sel => pw.evaluate(x => document.evaluate(x, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength, sel)
  const advance = async ms => { clock.now += ms; await render() }
  const page = {
    evaluate: async (body, ...args) => { await render(); return pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`) },
    $: async sel => { await render(); return (await count(sel)) > 0 ? {} : null },
    // Như pageController: chờ phần tử có mặt, hết hạn thì ném "waitForSelector timeout: <selector>". Đồng hồ ảo, nhịp 100 ms.
    waitForSelector: async (sel, opts = {}) => {
      const until = clock.now + Number(opts.timeout ?? 15000)
      while (true) {
        await render()
        if ((await count(sel)) > 0) return true
        if (clock.now >= until) throw new Error(`waitForSelector timeout: ${sel}`)
        await advance(100)
      }
    },
    click: async sel => {
      await render()
      if ((await count(sel)) === 0) throw new Error(`Element not found: ${sel}`)
      fb.click(sel === ELEMENTS.get('FbComposerNextButton') ? 'next' : 'post', clock.now - t0)
      await render()
    }
  }
  const helpers = {
    element: async n => { if (!ELEMENTS.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return ELEMENTS.get(n) },
    sleep: async (ms, sig) => {
      if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep')
      await advance(Number(ms))
    },
    log: line => { logs.push(line) }
  }
  const logs = []
  let output = null
  const vars = { images: kase.files ?? ['C:/anh/a.jpg', 'C:/anh/b.jpg'] }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  let result
  try {
    const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, kase.input ?? {}, signal,
      { now: () => clock.now })
    result = out && out.ok === true ? 'ok' : 'returned'
    output = out
  } catch (error) {
    result = `throw:${error.message}`
  }
  return { result, at: clock.now - t0, fb, vars, logs, output }
}

const PROFILE = { verifyPostAfterClick: true }
const NOT_FOUND = `throw:waitForSelector timeout: ${ELEMENTS.get('fb_post_button')}`
const CLICK_CASES = [
  { id: 'yêu cầu 46 (28/11): Facebook bỏ qua cú bấm đầu, hộp không đổi, nút bấm được → bản cũ không đăng (sau đó FB42), bản mới bấm lại và đăng',
    fb: { ignoreFirst: 1 }, old: { accepted: 0, clicks: 1 }, neu: { accepted: 1, clicks: 2 } },
  { id: 'nút Đăng khoá 6 giây khi ảnh đang tải, bấm lúc khoá thì Facebook bỏ qua → bản mới chờ nút hết khoá rồi mới bấm',
    fb: { uploadUntil: 6000 }, old: { accepted: 0, clicks: 1 }, neu: { accepted: 1, clicks: 1, afterMs: 6000 } },
  { id: 'hộp có vòng tải ảnh (progressbar) 5 giây, nút không khoá → bản mới chờ hết tải mới bấm',
    fb: { uploadUntil: 5000, busyWhileUploading: true, disableWhileUploading: false }, old: { accepted: 0, clicks: 1 }, neu: { accepted: 1, clicks: 1 } },
  { id: 'bình thường: Facebook nhận ngay ("Đang đăng" rồi đóng) → một cú bấm, không bấm lại',
    fb: {}, old: { accepted: 1, clicks: 1 }, neu: { accepted: 1, clicks: 1 } },
  { id: 'Facebook nhận, chỉ khoá nút (không thêm chữ) → coi là đã nhận, không bấm lại',
    fb: { react: 'disable_only' }, old: { accepted: 1, clicks: 1 }, neu: { accepted: 1, clicks: 1 } },
  { id: 'Facebook hiện chữ đỏ "gặp sự cố" sau cú bấm → hộp đã đổi, không bấm lại (block 2871 báo FB48 như nay)',
    fb: { react: 'notice' }, old: { accepted: 1, clicks: 1 }, neu: { accepted: 1, clicks: 1 } },
  { id: 'Facebook không bao giờ nhận → bản mới bấm tối đa 3 lần rồi để block 2871 báo như cũ, không ném lỗi ở bước bấm',
    fb: { react: 'never' }, old: { accepted: 0, clicks: 1 }, neu: { accepted: 0, clicks: 3 } },
  { id: 'nút khoá mãi (quá trần 21 giây cho 2 ảnh) → bản mới bấm một lần như cũ, không bấm thêm vào nút đang khoá',
    fb: { uploadUntil: 1e9 }, old: { accepted: 0, clicks: 1 }, neu: { accepted: 0, clicks: 1, afterMs: 21000 } },
  { id: 'trang cá nhân, yêu cầu 47: bảng "Cài đặt bài viết" tải 20 giây → bản cũ hết giờ chờ nút Đăng, bản mới đăng được',
    fb: { nextFlow: true, settingsLoadMs: 20000 }, input: PROFILE, oldResult: NOT_FOUND, newResult: 'ok', old: { accepted: 0, clicks: 0 }, neu: { accepted: 1, clicks: 1 } },
  { id: 'trang cá nhân, bảng tải 3 giây → cả hai đăng được',
    fb: { nextFlow: true, settingsLoadMs: 3000 }, input: PROFILE, oldResult: 'ok', newResult: 'ok', old: { accepted: 1, clicks: 1 }, neu: { accepted: 1, clicks: 1 } },
  { id: 'trang cá nhân, bảng tải 60 giây → cả hai vẫn hết giờ (trần mới 45 giây)',
    fb: { nextFlow: true, settingsLoadMs: 60000 }, input: PROFILE, oldResult: NOT_FOUND, newResult: NOT_FOUND, old: { accepted: 0, clicks: 0 }, neu: { accepted: 0, clicks: 0 } },
  { id: 'trang cá nhân, cú bấm đầu bị bỏ qua → bản cũ "Form đăng bài chưa đóng sau 60 giây", bản mới bấm lại và đăng',
    fb: { ignoreFirst: 1 }, input: PROFILE, oldResult: 'throw:Form đăng bài chưa đóng sau 60 giây', newResult: 'ok', old: { accepted: 0, clicks: 1 }, neu: { accepted: 1, clicks: 2 } },
  { id: 'bài có video, nút khoá 50 giây khi video đang tải → bản mới chờ (trần 120 giây) rồi bấm',
    fb: { uploadUntil: 50000 }, files: ['C:/video/clip.mp4'], old: { accepted: 0, clicks: 1 }, neu: { accepted: 1, clicks: 1, afterMs: 50000 } }
]

async function clickChecks(pw) {
  await check('XPath fb_post_button khớp nút Đăng của hộp giả (cả hộp Tạo bài viết và bảng Cài đặt), XPath nút Tiếp khớp nút Tiếp', async () => {
    const count = async (html, x) => { await pw.setContent(html); return pw.evaluate(s => document.evaluate(s, document, null, 7, null).snapshotLength, x) }
    assert.ok(await count(postPageHtml({ phase: 'composer' }), ELEMENTS.get('fb_post_button')) >= 1)
    assert.ok(await count(postPageHtml({ phase: 'settings' }), ELEMENTS.get('fb_post_button')) >= 1)
    assert.equal(await count(postPageHtml({ phase: 'settings_loading' }), ELEMENTS.get('fb_post_button')), 0)
    assert.equal(await count(postPageHtml({ phase: 'composer', nextFlow: true }), ELEMENTS.get('FbComposerNextButton')), 1)
  })
  for (const kase of CLICK_CASES) {
    await check(`block 2847: ${kase.id}`, async () => {
      const oldRun = await runClickBlock(pw, V.BLOCKS.click.oldCode, kase)
      const newRun = await runClickBlock(pw, V.BLOCKS.click.newCode, kase)
      const pick = r => ({ accepted: r.fb.accepted, clicks: r.fb.clicks })
      assert.deepEqual(pick(oldRun), kase.old, `bản đang chạy: ${oldRun.result}`)
      assert.deepEqual({ accepted: newRun.fb.accepted, clicks: newRun.fb.clicks }, { accepted: kase.neu.accepted, clicks: kase.neu.clicks },
        `bản V684: ${newRun.result} ${JSON.stringify(newRun.logs)}`)
      if (kase.oldResult) assert.equal(oldRun.result, kase.oldResult)
      if (kase.newResult) assert.equal(newRun.result, kase.newResult)
      else assert.equal(newRun.result, 'returned')
      // Không bao giờ bấm khi Facebook đã nhận bài (không đăng trùng).
      assert.equal(newRun.fb.clickWhilePosting, 0, 'bản V684 bấm khi Facebook đang đăng')
      assert.ok(newRun.fb.accepted <= 1)
      if (kase.neu.afterMs != null) assert.ok(newRun.vars.facebookPostPublishStartedAt - 1_800_000_000_000 >= kase.neu.afterMs, 'bấm trước khi nút hết khoá')
      if (newRun.result !== NOT_FOUND) {
        assert.equal(newRun.vars.facebookPostClickCount, kase.neu.clicks)
        assert.equal(newRun.output.postClicks, kase.neu.clicks, 'số cú bấm phải có trong kết quả bước')
      }
    })
  }
}

// ---------------------------------------------------------------- 2b. Chromium: block 2845 (giờ thật)
// Ô soạn dựng theo DOM yêu cầu 23 / 24: trình soạn của Facebook nhận sự kiện paste rồi đưa nội dung vào ô sau `delayMs` (setTimeout trên trang).
const HTML_CONTENT = '<p><b>(C3 Đông Nam view Hồ)</b> 117tr/m² tại VINHOMES</p><p>Inbox em: zalo.me/0942425445 #VinhomesDCapitale</p>'
const PASTE_PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<div role="dialog" aria-label="Tạo bài viết"><form method="POST"><div contenteditable="true" role="textbox" id="box"></div>
<div role="button" aria-label="Đăng" tabindex="0">Đăng</div></form></div>
<script>
  window.__delays = []; window.__pastes = 0;
  document.getElementById('box').addEventListener('paste', function (event) {
    event.preventDefault();
    var html = event.clipboardData.getData('text/html');
    var delay = window.__delays.length ? window.__delays.shift() : 0;
    window.__pastes++;
    if (delay < 0) return;
    var box = this;
    setTimeout(function () { var t = document.createElement('template'); t.innerHTML = html; box.appendChild(t.content); }, delay);
  });
</script></body></html>`

async function runPasteBlock(pw, code, delays) {
  await pw.setContent(PASTE_PAGE)
  await pw.evaluate(d => { window.__delays = d }, delays)
  const signal = { aborted: false }
  const elements = new Map([...ELEMENTS, ['FbComposerBackgroundButton', '//none'], ['FbComposerBackgroundOption', '//none']])
  const page = {
    evaluate: (body, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`),
    waitForSelector: async sel => { if (!(await pw.evaluate(x => document.evaluate(x, document, null, 7, null).snapshotLength, sel))) throw new Error('waitForSelector timeout: ' + sel); return true },
    focus: async () => undefined,
    insertText: async () => undefined,
    fill: async () => { throw new Error('không dùng fill trong bài này') },
    // Như pageController.paste (text/html): bắn sự kiện paste, chờ 750 ms xem ô có đổi không, không đổi thì ném câu FB44.
    paste: async (sel, value) => {
      const accepted = await pw.evaluate(async ([x, v]) => {
        const el = document.evaluate(x, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
        const before = el.innerHTML
        const dt = new DataTransfer()
        dt.setData('text/html', v)
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
        const deadline = performance.now() + 750
        while (performance.now() <= deadline) {
          if (el.innerHTML !== before) return true
          await new Promise(r => setTimeout(r, 25))
        }
        return false
      }, [sel, value])
      if (!accepted) throw new Error('Facebook không nhận nội dung HTML đã paste')
    }
  }
  const logs = []
  const helpers = {
    element: async n => { if (!elements.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return elements.get(n) },
    sleep: (ms, sig) => { if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep'); return new Promise(r => setTimeout(r, ms)) },
    log: line => { logs.push(line) }
  }
  const vars = { formattedContentEnabled: true, facebookStepMs: 10 }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  const started = Date.now()
  let result
  let pasteCheck
  try {
    const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', code)(page, helpers, vars, { content: HTML_CONTENT }, signal)
    result = 'ok'
    pasteCheck = out.pasteCheck
  } catch (error) {
    result = `throw:${error.message}`
  }
  await new Promise(r => setTimeout(r, Math.max(0, ...delays) + 200)) // để nội dung đến muộn kịp vào ô trước khi đếm
  const copies = await pw.evaluate(() => (document.getElementById('box').innerText.match(/VINHOMES/g) || []).length)
  const pastes = await pw.evaluate(() => window.__pastes)
  return { result, copies, pastes, ms: Date.now() - started, logs, pasteCheck }
}

const FB44 = 'throw:Facebook không nhận nội dung HTML đã paste'
const PASTE_CASES = [
  { id: 'yêu cầu 23 / 24: Facebook đưa nội dung vào ô sau 1,5 giây → bản cũ dán hai lần, ô lặp đôi, vẫn báo FB44; bản mới dán một lần, đăng tiếp',
    delays: [1500, 1500], old: { result: FB44, copies: 2, pastes: 2 }, neu: { result: 'ok', copies: 1, pastes: 1 }, check: 'arrived_late' },
  { id: 'nội dung vào ô sau 4 giây → bản mới vẫn chờ được, không dán lại',
    delays: [4000, 4000], old: { result: FB44, copies: 2, pastes: 2 }, neu: { result: 'ok', copies: 1, pastes: 1 }, check: 'arrived_late' },
  { id: 'bình thường (vào ô ngay) → cả hai dán một lần',
    delays: [50], old: { result: 'ok', copies: 1, pastes: 1 }, neu: { result: 'ok', copies: 1, pastes: 1 }, check: null },
  { id: 'lần dán đầu Facebook bỏ qua, lần hai vào ngay → cả hai dán hai lần, ô có một bản',
    delays: [-1, 50], old: { result: 'ok', copies: 1, pastes: 2 }, neu: { result: 'ok', copies: 1, pastes: 2 }, check: 'pasted_twice' },
  { id: 'lần dán đầu bỏ qua, lần hai vào chậm 1,5 giây → bản cũ báo FB44 dù nội dung đã vào, bản mới đăng tiếp',
    delays: [-1, 1500], old: { result: FB44, copies: 1, pastes: 2 }, neu: { result: 'ok', copies: 1, pastes: 2 }, check: 'pasted_twice_arrived_late' },
  { id: 'Facebook không nhận cả hai lần → cả hai báo FB44 như nay, ô trống',
    delays: [-1, -1], old: { result: FB44, copies: 0, pastes: 2 }, neu: { result: FB44, copies: 0, pastes: 2 }, check: undefined }
]

async function pasteChecks(pw) {
  for (const kase of PASTE_CASES) {
    await check(`block 2845: ${kase.id}`, async () => {
      const oldRun = await runPasteBlock(pw, V.BLOCKS.paste.oldCode, kase.delays)
      const newRun = await runPasteBlock(pw, V.BLOCKS.paste.newCode, kase.delays)
      const pick = r => ({ result: r.result, copies: r.copies, pastes: r.pastes })
      assert.deepEqual(pick(oldRun), kase.old, 'bản đang chạy')
      assert.deepEqual(pick(newRun), kase.neu, `bản V684 ${JSON.stringify(newRun.logs)}`)
      assert.equal(newRun.pasteCheck, kase.check, 'pasteCheck trong kết quả bước')
    })
  }
}

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  try {
    await clickChecks(pw)
    await pasteChecks(pw)
  } finally {
    await browser.close()
  }
}

async function main() {
  const only = process.env.V684_ONLY
  if (only !== 'chromium') await sqlChecks()
  if (only !== 'sql') await chromiumChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi (md5 migration ${md5(MIGRATION)})`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
