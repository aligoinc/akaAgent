#!/usr/bin/env node
// Kiểm V736 (đăng nhóm: Facebook ghi chữ đỏ giới hạn tần suất (FB02) và từ chối cả lần đăng thì data + nhóm chia sẻ kèm về hàng đợi; câu 42392 của
// hộp thư lỗi, anh chốt 08/12/2026), không chạm DB thật:
//   CHAT_REPO=<thư mục có node_modules/pg> CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" LC_ALL=C \
//     node scripts/engine-v2-facebook/v736-smoke.cjs
//   (V736_ONLY=sql|chromium chạy một phần; V736_DOMS=<thư mục .html giải nén từ DOM lỗi thật> chạy thêm block trên các DOM đó, không đưa vào repo)
// 1. PostgreSQL 17 cục bộ: DB engine như production sau V735 (bootstrap + V556–V559, V563, V575, V591, V597, V673, V703, V735 nguyên văn); chạy nguyên
//    văn migration: chỉ block 2871, bước 4 và một dòng chính sách đổi; chỉ FB02 ở đăng nhóm đổi quyết định và chỉ trường target_effect; không apply
//    lại được; bản gỡ trả về như cũ.
// 2. Chromium: chạy nguyên code block 2871 (bản đang chạy và bản V736) trên trang nhóm giả dựng theo DOM thật (yêu cầu 44 / 45 / 78 / 90), đồng hồ ảo.
// Bộ lập lịch Desktop thật (dấu gửi, nhóm chia sẻ kèm, lượt, chiến dịch): FB_DESKTOP_ONLY=V736 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
const V = require('../build-v736-sql.cjs')
const V703 = require('../build-v703-sql.cjs')
const V735 = require('../build-v735-sql.cjs')

const PORT = Number(process.env.ENGINE_FB_V736_PORT || 55736)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const MIGRATION = readMigration(`${V.NAME}.sql`)
const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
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
    auto_elements: await q(`SELECT jsonb_build_object('name', name, 'xpath', xpath, 'description', description) AS row FROM public.auto_elements ORDER BY name`),
    blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
    settings: await q(`SELECT jsonb_build_object('key', key, 'value', value) AS row FROM public.auto_system_settings ORDER BY key`),
    auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
    auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)
  }
}
const FB_ACTIONS = [['fb_post_group', 'facebook_group_post'], ['fb_comment', 'facebook_group_post'], ['fb_comment', 'facebook_comment_seeding'],
  ['fb_message_friend', 'facebook_message_friend'], ['fb_message_stranger', 'facebook_message_uid'], ['fb_message_page_inbox_customer', 'facebook_page_to_message'],
  ['fb_add_friend', 'facebook_add_friend'], ['fb_post_page', 'facebook_page_post'], ['fb_join_group', 'facebook_join_group'], ['fb_post_my_profile', 'facebook_timeline_post']]
// Mọi mã × thao tác × pha, có và không có trạng thái kết quả gửi lên (22 = "lỗi", 21 = "thất bại").
async function policyGrid(db) {
  const codes = (await db.query(`SELECT error_code FROM public.auto_error WHERE is_active AND NOT is_delete ORDER BY error_code`)).rows.map(r => r.error_code)
  const combos = codes.flatMap(code => FB_ACTIONS.flatMap(([a, ca]) => V.PHASES.flatMap(ph => [null, 21, 22].map(st => [code, st, a, ca, 'desktop', ph]))))
  const { rows } = await db.query(`SELECT c->>0 AS code, c->>1 AS st, c->>2 AS action, c->>3 AS ca, c->>5 AS phase,
      public.aka_agent_engine_resolve_policy(c->>0, (c->>1)::bigint, c->>2, c->>3, c->>4, c->>5) - 'policy_ids' - 'revisions' AS p
    FROM jsonb_array_elements($1::jsonb) c`, [JSON.stringify(combos)])
  return new Map(rows.map(r => [`${r.code}|${r.action}|${r.ca}|${r.st}|${r.phase}`, r.p]))
}
const resolve = async (db, phase, st = V.ERROR_STATUS.id) => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, $2, $3, $4, 'desktop', $5)
  - 'policy_ids' - 'revisions' AS p`, [V.FB02.code, st, V.ACTION, V.CAMPAIGN_ACTION, phase])).rows[0].p

async function sqlChecks() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v736-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    await db.query(readMigration('migration_v673_engine_facebook_group_post_frequency_early.sql'))
    // Phần production V703 đọc 01/12 (block 2871 bản V685, bước 4, element, dấu hiệu) rồi chạy nguyên văn V703 và V735 như production.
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
    await db.query(readMigration(`${V703.NAME}.sql`))
    await db.query(readMigration(`${V735.NAME}.sql`))

    await check('DB thử khớp production đọc 08/12: block 2871, bộ cũ 2624, element, chính sách gộp FB02 ở đăng nhóm (dòng "lỗi") mọi pha', async () => {
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].m, V.BLOCK.oldMd5)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.sourceId])).rows[0].m, V.BLOCK.sourceMd5)
      for (const e of V.LIVE.elements) {
        assert.equal((await db.query(`SELECT xpath FROM public.auto_elements WHERE name = $1`, [e.name])).rows[0].xpath, e.xpath, e.name)
      }
      for (const phase of V.PHASES) {
        const { policy_ids: _ids, ...want } = V.LIVE.resolved[phase]
        assert.deepEqual(await resolve(db, phase), want, phase)
      }
    })

    const before = await dump(db)
    const gridBefore = await policyGrid(db)
    await check('bản gỡ từ chối khi V736 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V736: block 2871 khác bản V736/) })

    await db.query(MIGRATION)
    const after = await dump(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ đổi block 2871 (đúng code V736), bước 4, thêm một dòng chính sách; bộ cũ 2624, element, cài đặt, mã lỗi giữ nguyên', async () => {
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(s => s.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual(after.steps.filter(s => s.id !== V.STEP.id), before.steps.filter(s => s.id !== V.STEP.id))
      for (const key of ['auto_elements', 'settings', 'auto_error']) assert.deepEqual(after[key], before[key], key)
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      const added = after.auto_outcome_policies.slice(before.auto_outcome_policies.length)
      assert.deepEqual(added.map(p => [p.error_code, p.action_code, p.error_class, p.campaign_action_id, p.runtime_target, p.status_id, p.target_effect,
        p.detail_mode, p.quota_effect, p.campaign_effect, p.source, p.is_active]),
      [[V.FB02.code, V.ACTION, null, null, null, null, 'requeue', null, null, null, V.SOURCE, true]])
    })

    await check('chính sách: chỉ FB02 ở đăng nhóm đổi, chỉ target_effect (về hàng đợi); mọi mã × thao tác × trạng thái × pha khác giữ nguyên', async () => {
      assert.equal(gridAfter.size, gridBefore.size)
      const changed = []
      for (const [key, p] of gridAfter) {
        const b = gridBefore.get(key)
        if (JSON.stringify(p) === JSON.stringify(b)) continue
        changed.push(key)
        const { target_effect: ta, ...restA } = p
        const { target_effect: tb, ...restB } = b
        assert.deepEqual(restA, restB, `${key}: chỉ được đổi target_effect`)
        assert.equal(ta, 'requeue', key)
      }
      assert.ok(changed.length > 0)
      assert.ok(changed.every(k => k.startsWith(`${V.FB02.code}|${V.ACTION}|`)), changed.join('\n'))
    })

    await check('FB02 đăng nhóm sau V736: về hàng đợi, không tính lượt, tạm dừng chiến dịch, dòng "lỗi", câu ghi chú như cũ, mọi pha', async () => {
      for (const phase of V.PHASES) {
        const p = await resolve(db, phase)
        assert.deepEqual([p.target_effect, p.quota_effect, p.campaign_effect, p.run_effect, p.detail_status_id, p.error_class],
          ['requeue', 'no_count', 'pause', 'end_unit', 22, V.FB02.cls], phase)
        assert.equal(p.campaign_note_template, V.LIVE.resolved[phase].campaign_note_template)
        assert.equal(p.log_template, V.LIVE.resolved[phase].log_template)
      }
    })

    await check('apply lần hai bị từ chối; sổ migration có V736 bị từ chối; block 2871 khác bản đã đọc bị từ chối', async () => {
      await rejects(db, MIGRATION, /V736: block 2871 khác bản đã đọc/)
      await db.query(ROLLBACK)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261208999996', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V736: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261208999996'`)
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [V.BLOCK.id])
      await rejects(db, MIGRATION, /V736: block 2871 khác bản đã đọc/)
      await db.query(`UPDATE public.auto_blocks SET code = left(code, length(code) - 1) WHERE id = $1`, [V.BLOCK.id])
      // Lần thứ hai sau khi gỡ: dòng chính sách nguồn v736 (đã tắt) còn đó nên preflight dừng; gỡ dòng thử để kiểm tiếp.
      await rejects(db, MIGRATION, /V736: đã có chính sách nguồn v736/)
      await db.query(`DELETE FROM public.auto_outcome_policies WHERE source = $1`, [V.SOURCE])
      // Chính sách gộp FB02 đã khác bản đã đọc (ai đó sửa chính sách sau lúc đọc) thì dừng.
      await db.query(`UPDATE public.auto_outcome_policies SET quota_effect = 'count' WHERE source = 'v559_fb_draft' AND error_code = $1 AND action_code IS NULL`, [V.FB02.code])
      await rejects(db, MIGRATION, /V736: chính sách gộp FB02 ở đăng nhóm/)
      await db.query(`UPDATE public.auto_outcome_policies SET quota_effect = NULL WHERE source = 'v559_fb_draft' AND error_code = $1 AND action_code IS NULL`, [V.FB02.code])
      await db.query(MIGRATION)
    })

    await db.query(ROLLBACK)
    const restored = await dump(db)
    await check('bản gỡ: block, bước về bản V703; dòng chính sách nguồn v736 tắt, không xoá; mọi quyết định về như cũ', async () => {
      for (const key of ['blocks', 'steps', 'auto_elements', 'settings', 'auto_error']) assert.deepEqual(restored[key], before[key], key)
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.LIVE.block.code)
      assert.deepEqual(restored.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.source, p.is_active]), [[V.SOURCE, false]])
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- 2. Chromium: code block 2871 bản đang chạy / V736
// Dựng theo DOM thật (yêu cầu 44 / 45 / 78 / 90): hộp "Tạo bài viết" (role=dialog), nút Đăng, chữ đỏ ngay dưới nút Đăng trong hộp, trang nhóm phía sau.
const RED = 'style="color:#e41e3f"'
const NOTICES = {
  vi: `<div ${RED}><div><span><div style="display: inline;">${V735.VI_TEXT}</div> <a href="#">Tìm hiểu thêm</a></span></div></div>`,
  en: `<div ${RED}><div><span>${V735.EN_TEXT} <a href="#">Learn More</a></span></div></div>`
}
function pageHtml({ closed = false, notice = '', disabled = false, posting = false, outside = '' }) {
  const main = `<div role="main"><div role="feed">${outside}</div></div>`
  const dialog = closed ? '' : `<div role="dialog"><form>
  <h2>Tạo bài viết</h2><div role="button" aria-label="Đóng">x</div>
  <div contenteditable="true" role="textbox">Nội dung bài</div>
  <div role="button" tabindex="0"${disabled ? ' aria-disabled="true"' : ''}><span>Đăng</span></div>
  ${posting ? '<div role="alert">Đang đăng</div>' : ''}
  ${notice}
</form></div>`
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${closed ? main : `<div aria-hidden="true">${main}</div>`}${dialog}</body></html>`
}
const FB02_MSG = 'Facebook báo giới hạn tần suất bạn đăng bài'
const THROW = `throw:${FB02_MSG}`
const REQUEUE = `requeue:${FB02_MSG}`
const CLICK_MS = 3_000

function blockRunner(pw, elements) {
  return async (code, timeline, html = pageHtml) => {
    const t0 = 1_800_000_000_000
    const clock = { now: t0 + CLICK_MS }
    const steps = timeline.map(([at, page]) => [t0 + at, page])
    let shown = null
    const render = async () => {
      let next = null
      for (const [at, page] of steps) if (at <= clock.now) next = page
      if (next && next !== shown) { await pw.setContent(html(next)); shown = next }
    }
    await render()
    const page = { evaluate: (body, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`) }
    const helpers = {
      element: async n => { if (!elements.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return elements.get(n) },
      sleep: async (ms, sig) => { if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep'); clock.now += Number(ms); await render() },
      log: () => undefined
    }
    const vars = { images: [], facebookPostPublishStartedAt: t0 }
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    try {
      const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, {}, { aborted: false }, { now: () => clock.now })
      const result = out.ok === true ? 'ok' : out.actionResult ? `requeue:${out.message}` : out.message
      return { result, at: clock.now - t0, out, vars }
    } catch (error) {
      return { result: `throw:${error.message}`, at: clock.now - t0, vars }
    }
  }
}

const CASES = [
  { id: 'chữ đỏ tiếng Việt trong hộp, nút Đăng bấm được (DOM 44 / 45 / 90) → bản cũ ném lỗi, bản mới báo chưa gửi (về hàng đợi)',
    timeline: [[0, { notice: NOTICES.vi }]], expectOld: [THROW, 3_500], expectNew: [REQUEUE, 3_500] },
  { id: 'chữ đỏ tiếng Anh (DOM 78) → như tiếng Việt',
    timeline: [[0, { notice: NOTICES.en }]], expectOld: [THROW, 3_500], expectNew: [REQUEUE, 3_500] },
  { id: 'chữ đỏ hiện ở giây 20 → bản mới báo chưa gửi ở giây 20,5',
    timeline: [[0, {}], [20_000, { notice: NOTICES.vi }]], expectOld: [THROW, 20_500], expectNew: [REQUEUE, 20_500] },
  { id: 'chữ đỏ mà nút Đăng có aria-disabled → như cũ (ném lỗi)',
    timeline: [[0, { notice: NOTICES.vi, disabled: true }]], expectOld: [THROW, 3_500], expectNew: [THROW, 3_500] },
  { id: 'chữ đỏ mà còn vòng quay "Đang đăng" → như cũ (ném lỗi)',
    timeline: [[0, { notice: NOTICES.vi, posting: true }]], expectOld: [THROW, 3_500], expectNew: [THROW, 3_500] },
  { id: 'chữ chỉ ở ngoài hộp (nhánh hết giờ, element 1710) → như cũ, ném lỗi ở giây 60',
    timeline: [[0, { outside: `<div role="article">${V735.VI_TEXT}</div>` }]], expectOld: [THROW, 60_000], expectNew: [THROW, 60_000] },
  { id: 'hộp đóng ở giây 5 → đăng thành công ở cả hai bản',
    timeline: [[0, {}], [5_000, { closed: true }]], expectOld: ['ok', 5_000], expectNew: ['ok', 5_000] },
  { id: 'chữ đỏ một vòng rồi hộp đóng → đăng thành công ở cả hai bản (chưa đủ 2 vòng)',
    timeline: [[0, { notice: NOTICES.vi }], [3_300, { closed: true }]], expectOld: ['ok', 3_500], expectNew: ['ok', 3_500] }
]

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  const elements = new Map([...V703.LIVE.elements.map(e => [e.name, e.xpath]), ...V703.ELEMENTS.map(e => [e.name, e.xpath]),
    ...V.LIVE.elements.map(e => [e.name, e.xpath])])
  const run = blockRunner(pw, elements)
  const count = async (html, xpath) => {
    await pw.setContent(html)
    return pw.evaluate(x => document.evaluate(x, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength, xpath)
  }
  const enabledXpath = `(${elements.get('GroupPostSubmitButtonAfterClick')})[not(@aria-disabled='true')]`
  try {
    await check('XPath nút Đăng bấm được: khớp nút không aria-disabled, không khớp nút aria-disabled="true", hộp đóng thì không khớp', async () => {
      assert.equal(await count(pageHtml({ notice: NOTICES.vi }), enabledXpath), 1)
      assert.equal(await count(pageHtml({ notice: NOTICES.vi, disabled: true }), enabledXpath), 0)
      assert.equal(await count(pageHtml({ closed: true }), enabledXpath), 0)
    })
    for (const kase of CASES) {
      await check(`block 2871: ${kase.id}`, async () => {
        const o = await run(V.LIVE.block.code, kase.timeline)
        const n = await run(V.NEW_CODE, kase.timeline)
        assert.deepEqual([o.result, o.at], kase.expectOld, 'bản đang chạy')
        assert.deepEqual([n.result, n.at], kase.expectNew, 'bản V736')
        if (n.result === REQUEUE) {
          assert.deepEqual(n.out.actionResult, { actionCode: V.ACTION, statusCode: V.ERROR_STATUS.code, errorCode: V.FB02.code, operationState: 'not_committed' })
          assert.deepEqual([n.out.ok, n.out.posted, n.out.reason, n.vars.groupPostSubmitted, n.vars.groupPostFrequencyLimitError], [false, false, 'frequency_limit', false, true])
        }
      })
    }

    const dir = process.env.V736_DOMS
    if (dir) {
      // DOM thật của lượt lỗi (giải nén ở scratchpad, có dữ liệu khách nên không đưa vào repo). Không có CSS của Facebook nên mọi phần tử đều hiện.
      const summary = {}
      for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort()) {
        const real = fs.readFileSync(path.join(dir, file), 'utf8')
        const html = page => page.closed ? pageHtml({ closed: true }) : real
        const o = await run(V.LIVE.block.code, [[0, {}]], html)
        const n = await run(V.NEW_CODE, [[0, {}]], html)
        await check(`DOM thật ${file}: ${o.result} @${o.at} → ${n.result} @${n.at}`, async () => {
          if (o.result === THROW && o.at === 3_500) assert.ok([REQUEUE, THROW].includes(n.result))
          else assert.deepEqual([n.result, n.at], [o.result, o.at], 'không phải FB02 dò sớm thì giữ như cũ')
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
  const only = process.env.V736_ONLY
  if (!only || only === 'sql') await sqlChecks()
  if (!only || only === 'chromium') await chromiumChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi (md5 migration ${md5(MIGRATION)})`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
