#!/usr/bin/env node
// Kiểm V734 (đăng nhóm: element GroupPostFrequencyLimitNotice nhận thêm câu giới hạn tần suất tiếng Anh; câu 11890 của hộp thư lỗi, 08/12/2026),
// không chạm DB thật:
//   CHAT_REPO=<thư mục có node_modules/pg> CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" LC_ALL=C \
//     node scripts/engine-v2-facebook/v734-smoke.cjs
//   (V734_ONLY=sql|chromium chạy một phần; V734_DOMS=<thư mục .html giải nén từ DOM lỗi thật> chạy thêm block trên các DOM đó, không đưa vào repo)
// 1. PostgreSQL 17 cục bộ: DB engine như production sau V703 (bootstrap + V556–V559, V563, V575, V591, V597, V673, V703 nguyên văn); chạy nguyên văn
//    migration: chỉ XPath + mô tả element GroupPostFrequencyLimitNotice đổi, mọi element / block / bước / dấu hiệu / mã / chính sách khác giữ
//    nguyên, không apply lại được, bản gỡ trả về như cũ.
// 2. Chromium: chạy nguyên code block 2871 production (bản V703, md5 9345a22b…) với element cũ và mới trên trang nhóm giả dựng theo DOM thật.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
const V = require('../build-v734-sql.cjs')
const V703 = require('../build-v703-sql.cjs')

const PORT = Number(process.env.ENGINE_FB_V734_PORT || 55734)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const MIGRATION = readMigration(`${V.NAME}.sql`)
const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
const V673_MIGRATION = readMigration('migration_v673_engine_facebook_group_post_frequency_early.sql')
const V703_MIGRATION = readMigration(`${V703.NAME}.sql`)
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
async function dump(db) {
  const q = async sql => (await db.query(sql)).rows.map(r => r.row)
  return {
    auto_elements: await q(`SELECT jsonb_build_object('name', name, 'xpath', xpath, 'description', description, 'is_builtin', is_builtin) AS row
      FROM public.auto_elements ORDER BY name`),
    blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
    settings: await q(`SELECT jsonb_build_object('key', key, 'value', value) AS row FROM public.auto_system_settings ORDER BY key`),
    auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
    auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)
  }
}

async function sqlChecks() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v734-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    await db.query(V673_MIGRATION)
    // Phần production V703 đọc 01/12 (block 2871 bản V685, bước 4, element, dấu hiệu) rồi chạy nguyên văn V703 như production.
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V703.LIVE.block.code, V703.BLOCK.id])
    await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = $2`, [V703.BLOCK.oldMd5, V703.STEP.id])
    for (const e of V703.LIVE.elements) {
      await db.query(`INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (name) DO UPDATE SET xpath = EXCLUDED.xpath, description = EXCLUDED.description, is_builtin = EXCLUDED.is_builtin`,
      [e.name, e.xpath, e.description, e.category, e.is_builtin])
    }
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [V703.LIVE.signs.value])
    await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations;
      CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)
    await db.query(V703_MIGRATION)

    await check('DB thử khớp production đọc 08/12: block 2871 bản V703, element 1823 / 1710 như production', async () => {
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].m, V.BLOCK.md5)
      for (const e of V.LIVE.elements) {
        const row = (await db.query(`SELECT xpath, description, is_builtin FROM public.auto_elements WHERE name = $1`, [e.name])).rows[0]
        assert.deepEqual([row.xpath, row.is_builtin], [e.xpath, true], e.name)
        if (e.name === V.OLD.name) assert.equal(row.description, e.description)
      }
    })

    const before = await dump(db)
    await check('bản gỡ từ chối khi V734 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V734: element GroupPostFrequencyLimitNotice khác bản V734/) })

    await db.query(MIGRATION)
    const after = await dump(db)
    await check('apply: chỉ XPath + mô tả element GroupPostFrequencyLimitNotice đổi; block, bước, cài đặt (dấu hiệu), mã lỗi, chính sách, element khác giữ nguyên', async () => {
      const changed = after.auto_elements.filter(e => !before.auto_elements.some(b => JSON.stringify(b) === JSON.stringify(e)))
      assert.deepEqual(changed, [{ name: V.OLD.name, xpath: V.NEW.xpath, description: V.NEW.description, is_builtin: true }])
      assert.equal(after.auto_elements.length, before.auto_elements.length)
      for (const key of ['blocks', 'steps', 'settings', 'auto_error', 'auto_outcome_policies']) assert.deepEqual(after[key], before[key], key)
      assert.equal(md5(after.auto_elements.find(e => e.name === V.OLD.name).xpath), V.NEW_MD5)
    })

    await check('apply lần hai bị từ chối (element đã khác bản đã đọc); sổ migration có V734 cũng bị từ chối; block 2871 khác bản đã đọc bị từ chối', async () => {
      await rejects(db, MIGRATION, /V734: element GroupPostFrequencyLimitNotice khác bản đã đọc/)
      await db.query(ROLLBACK)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261208999997', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V734: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261208999997'`)
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [V.BLOCK.id])
      await rejects(db, MIGRATION, /V734: block 2871 khác bản đã đọc/)
      await db.query(`UPDATE public.auto_blocks SET code = left(code, length(code) - 1) WHERE id = $1`, [V.BLOCK.id])
      await db.query(MIGRATION)
    })

    await db.query(ROLLBACK)
    const restored = await dump(db)
    await check('bản gỡ: mọi thứ về đúng như trước V734', async () => {
      for (const key of Object.keys(before)) assert.deepEqual(restored[key], before[key], key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- 2. Chromium: code block 2871 production với element cũ / mới
// Dựng theo DOM thật (yêu cầu 78): hộp "Create post" (role=dialog), nút Post bấm được, chữ đỏ ngay dưới nút Post trong hộp, trang nhóm phía sau.
const RED = 'style="color:#e41e3f"'
const EN_TEXT = 'We limit how often you can post, comment or do other things in a given amount of time in order to help protect the community from spam. You can try again later.'
const VI_TEXT = 'Để bảo vệ cộng đồng khỏi spam, chúng tôi giới hạn tần suất bạn đăng bài, bình luận hoặc làm các việc khác trong khoảng thời gian nhất định. Bạn có thể thử lại sau.'
const NOTICES = {
  en: `<div ${RED}><div><span>${EN_TEXT} <a href="#">Learn More</a></span></div><div><span>If you think that this doesn't go against our Community Standards, let us know.</span></div></div>`,
  vi: `<div ${RED}><div><span><div style="display: inline;">${VI_TEXT}</div> <a href="#">Tìm hiểu thêm</a></span></div></div>`
}
function pageHtml({ closed = false, notice = '', body = 'Nội dung bài', feed = '' }) {
  const main = `<div role="main"><div role="feed">${feed}</div></div>`
  const dialog = closed ? '' : `<div role="dialog"><form>
  <h2>Create post</h2><div role="button" aria-label="Close">x</div>
  <div contenteditable="true" role="textbox">${body}</div>
  <div role="button" aria-label="Post" tabindex="0"><span>Post</span></div>
  ${notice}
</form></div>`
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${closed ? main : `<div aria-hidden="true">${main}</div>`}${dialog}</body></html>`
}
const STUCK = 'Form đăng bài chưa đóng sau 60 giây'
const FB02_MSG = 'throw:Facebook báo giới hạn tần suất bạn đăng bài'
const CLICK_MS = 3_000

function blockRunner(pw, elements) {
  return async (code, kase, html = pageHtml) => {
    const t0 = 1_800_000_000_000
    const clock = { now: t0 + CLICK_MS }
    const timeline = kase.timeline.map(([at, page]) => [t0 + at, page])
    const signal = { aborted: false }
    let shown = null
    const render = async () => {
      let next = null
      for (const [at, page] of timeline) if (at <= clock.now) next = page
      if (next && next !== shown) { await pw.setContent(html(next)); shown = next }
    }
    await render()
    const page = { evaluate: (body, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`) }
    const helpers = {
      element: async n => { if (!elements.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return elements.get(n) },
      sleep: async (ms, sig) => {
        if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep')
        clock.now += Number(ms)
        await render()
      },
      log: () => undefined
    }
    const FakeDate = { now: () => clock.now }
    const vars = { images: [], facebookPostPublishStartedAt: t0 }
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    try {
      const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, {}, signal, FakeDate)
      return { result: out.ok === true ? 'ok' : out.message, at: clock.now - t0, vars }
    } catch (error) {
      return { result: `throw:${error.message}`, at: clock.now - t0, vars }
    }
  }
}

const CASES = [
  { id: 'chữ đỏ tiếng Anh trong hộp (yêu cầu 78) → bản cũ FB42 ở giây 60, bản mới FB02 sau 2 vòng như câu tiếng Việt',
    timeline: [[0, { notice: NOTICES.en }]], expectOld: [STUCK, 60_000], expectNew: [FB02_MSG, 3_500] },
  { id: 'chữ đỏ tiếng Anh hiện ở giây 20 → bản mới FB02 ở giây 20,5',
    timeline: [[0, {}], [20_000, { notice: NOTICES.en }]], expectOld: [STUCK, 60_000], expectNew: [FB02_MSG, 20_500] },
  { id: 'chữ tiếng Việt giữ như V673 (FB02 sau 2 vòng) ở cả hai bản',
    timeline: [[0, { notice: NOTICES.vi }]], expectOld: [FB02_MSG, 3_500], expectNew: [FB02_MSG, 3_500] },
  { id: 'khách tự gõ câu tiếng Anh trong bài (ô soạn) → không nhận nhầm, vẫn FB42 ở giây 60',
    timeline: [[0, { body: EN_TEXT }]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: 'câu tiếng Anh ở một bài trên trang nhóm (ngoài hộp) → không nhận nhầm',
    timeline: [[0, { feed: `<div role="article">${EN_TEXT}</div>` }]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: 'hộp đóng ở giây 5 → đăng thành công ở cả hai bản',
    timeline: [[0, {}], [5_000, { closed: true }]], expectOld: ['ok', 5_000], expectNew: ['ok', 5_000] }
]

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  const base = new Map([...V703.LIVE.elements.map(e => [e.name, e.xpath]), ...V703.ELEMENTS.map(e => [e.name, e.xpath])])
  assert.equal(base.get(V.OLD.name), V.OLD.xpath, 'element cũ trong bài kiểm phải đúng bản production')
  const oldElements = new Map(base)
  const newElements = new Map(base).set(V.OLD.name, V.NEW.xpath)
  const runOld = blockRunner(pw, oldElements)
  const runNew = blockRunner(pw, newElements)
  const count = async (html, xpath) => {
    await pw.setContent(html)
    return pw.evaluate(x => document.evaluate(x, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength, xpath)
  }
  try {
    await check('code block 2871 trong bài kiểm đúng bản production (md5 9345a22b…)', async () => { assert.equal(md5(V703.NEW_CODE), V.BLOCK.md5) })
    await check('XPath mới: khớp chữ đỏ tiếng Anh và tiếng Việt trong hộp; không khớp ô soạn, bài trên trang', async () => {
      assert.equal(await count(pageHtml({ notice: NOTICES.en }), V.NEW.xpath), 1)
      assert.equal(await count(pageHtml({ notice: NOTICES.en }), V.OLD.xpath), 0)
      assert.equal(await count(pageHtml({ notice: NOTICES.vi }), V.NEW.xpath), 1)
      assert.equal(await count(pageHtml({ notice: NOTICES.vi }), V.OLD.xpath), 1)
      assert.equal(await count(pageHtml({ body: `${EN_TEXT} ${VI_TEXT}` }), V.NEW.xpath), 0)
      assert.equal(await count(pageHtml({ feed: `<div role="article">${EN_TEXT} ${VI_TEXT}</div>` }), V.NEW.xpath), 0)
    })
    for (const kase of CASES) {
      await check(`block 2871: ${kase.id}`, async () => {
        const o = await runOld(V703.NEW_CODE, kase)
        const n = await runNew(V703.NEW_CODE, kase)
        assert.deepEqual([o.result, o.at], kase.expectOld, 'element cũ (đang chạy)')
        assert.deepEqual([n.result, n.at], kase.expectNew, 'element V734')
        if (n.result === FB02_MSG) assert.deepEqual([n.vars.groupPostFrequencyLimitError, n.vars.groupPostSubmitted], [true, false])
      })
    }

    const dir = process.env.V734_DOMS
    if (dir) {
      // DOM thật của lượt lỗi (giải nén ở scratchpad, có dữ liệu khách nên không đưa vào repo). Không có CSS của Facebook nên mọi phần tử đều hiện.
      const summary = {}
      for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort()) {
        const real = fs.readFileSync(path.join(dir, file), 'utf8')
        const english = (await count(real, V.NEW.xpath)) > 0 && (await count(real, V.OLD.xpath)) === 0
        const html = page => page.closed ? pageHtml({ closed: true }) : real
        const o = await runOld(V703.NEW_CODE, { timeline: [[0, {}]] }, html)
        const n = await runNew(V703.NEW_CODE, { timeline: [[0, {}]] }, html)
        await check(`DOM thật ${file}: ${english ? 'có chữ tiếng Anh' : 'không có chữ tiếng Anh'} → ${o.result} @${o.at} → ${n.result} @${n.at}`, async () => {
          if (english) assert.deepEqual([n.result, n.at], [FB02_MSG, 3_500])
          else assert.deepEqual([n.result, n.at], [o.result, o.at], 'giữ như element đang chạy')
        })
        const key = `${o.result} → ${n.result}`
        summary[key] = (summary[key] || 0) + 1
      }
      console.log('DOM thật:', JSON.stringify(summary, null, 1))
    }
  } finally {
    await browser.close()
  }
}

async function main() {
  const only = process.env.V734_ONLY
  if (!only || only === 'sql') await sqlChecks()
  if (!only || only === 'chromium') await chromiumChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi (md5 migration ${md5(MIGRATION)})`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
