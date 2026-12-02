#!/usr/bin/env node
// Kiểm V685 (29/11/2026: nút "Gửi" khi nhóm tự bật đăng ẩn danh; Messenger "Tiếp tục"; "Không thể tải file" lúc còn "Đang đăng"),
// không chạm DB thật:
//   CHAT_REPO=<thư mục có node_modules/pg> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v685-smoke.cjs
// 1. PostgreSQL cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591, V597, V603, V684) cộng block / element / dòng dấu hiệu
//    đọc 29/11; chạy nguyên văn migration: chỉ mã mới đổi quyết định chính sách, dữ liệu đổi đúng chỗ, không apply lại được, thiếu V684 thì dừng,
//    bản gỡ trả về như cũ.
// 2. Chromium: chạy nguyên code block (bản đang chạy / sau V684 và bản V685) trên trang giả dựng theo DOM thật yêu cầu 17, 27–31, 34, trên đồng hồ
//    ảo (helpers.sleep đẩy giờ). V685_ONLY=sql | chromium để chạy một phần.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
const V = require('../build-v685-sql.cjs')
// V686_CODE=1: chạy phần Chromium với code / element bản V686 (scripts/engine-v2-facebook/v686-fix.cjs) để kiểm bản sửa không làm hỏng ca cũ.
if (process.env.V686_CODE) {
  const FIX = require('./v686-fix.cjs')
  if (V.BLOCKS.paste) V.BLOCKS.paste.newCode = FIX.applyEdits(V.BLOCKS.paste.newCode, FIX.EDITS.paste, 'paste')
  V.BLOCKS.click.newCode = FIX.applyEdits(V.BLOCKS.click.newCode, FIX.EDITS.click, 'click')
  for (const u of V.ELEMENT_UPDATES || []) u.to = FIX.applyXPath(u.name, u.to)
}
const V684 = require('../build-v684-sql.cjs')
const V603 = require('../build-v603-sql.cjs')

const PORT = Number(process.env.ENGINE_FB_V685_PORT || 55685)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const MIGRATION = readMigration(`${V.NAME}.sql`)
const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
const LIVE = V.LIVE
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
const FB_ACTIONS = [['fb_message_friend', 'facebook_message_friend'], ['fb_message_stranger', 'facebook_message_uid'],
  ['fb_message_page_inbox_customer', 'facebook_page_to_message'], ['fb_post_group', 'facebook_group_post'], ['fb_comment', 'facebook_comment_seeding'],
  ['fb_add_friend', 'facebook_add_friend'], ['fb_post_page', 'facebook_page_post'], ['fb_join_group', 'facebook_join_group'], ['fb_post_my_profile', 'facebook_timeline_post']]
async function policyGrid(db) {
  const codes = (await db.query(`SELECT error_code FROM public.auto_error WHERE is_active AND NOT is_delete ORDER BY error_code`)).rows.map(r => r.error_code)
  const combos = codes.flatMap(code => FB_ACTIONS.flatMap(([a, ca]) => V.PHASES.map(ph => [code, a, ca, 'desktop', ph])))
  const { rows } = await db.query(`SELECT c->>0 AS code, c->>1 AS action, c->>4 AS phase,
      public.aka_agent_engine_resolve_policy(c->>0, NULL, c->>1, c->>2, c->>3, c->>4) - 'policy_ids' - 'revisions' AS p
    FROM jsonb_array_elements($1::jsonb) c`, [JSON.stringify(combos)])
  return new Map(rows.map(r => [`${r.code}|${r.action}|${r.phase}`, r.p]))
}
async function dump(db) {
  const q = async sql => (await db.query(sql)).rows.map(r => r.row)
  return {
    auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
    auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`),
    signs: await q(`SELECT jsonb_build_object('value', value) AS row FROM public.auto_system_settings WHERE key = 'facebook.error_signs'`),
    auto_elements: await q(`SELECT jsonb_build_object('name', name, 'xpath', xpath) AS row FROM public.auto_elements ORDER BY name`),
    blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`)
  }
}
async function insertStep(db, s) {
  if (s.workflow_id) await db.query(`INSERT INTO public.auto_workflows (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [s.workflow_id, `v685 thử ${s.workflow_id}`])
  await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, workflow_id, step_kind, action_code, commit_level, send_ops, result_mode,
    reviewed_code_md5, note) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10) ON CONFLICT (id) DO NOTHING`,
    [s.id, s.block_id, s.workflow_id, s.step_kind, s.action_code, s.commit_level, JSON.stringify(s.send_ops), s.result_mode, s.reviewed_code_md5, s.note])
}

/** Đưa DB thử về đúng phần production V685 đọc 29/11: V603 (block 2855), V684 (block 2845 / 2847), block 2871 sau V673 / V683, element, dấu hiệu. */
async function seedProductionState(db) {
  // V603: dựng phần V603 đọc rồi chạy nguyên văn (ra đúng block 2855 production).
  for (const e of V603.LIVE.elements) {
    await db.query(`INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (name) DO NOTHING`,
      [e.name, e.xpath, e.description, e.category, e.is_builtin])
  }
  await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $5, 'facebook'), ($3, $4, $5, 'facebook')`,
    [V603.BLOCK.sourceId, V603.LIVE.sourceBlock.name, V603.BLOCK.id, V603.BLOCK.name, V603.LIVE.block.code])
  await db.query(`INSERT INTO public.auto_engine_block_copies (engine_block_id, source_block_id, source_md5_at_copy, engine_md5_at_copy) VALUES ($1, $2, $3, $3)`,
    [V603.BLOCK.id, V603.BLOCK.sourceId, V603.BLOCK.oldMd5])
  for (const s of V603.LIVE.steps) await insertStep(db, s)
  await db.query(readMigration(`${V603.NAME}.sql`))
  // Bộ cũ 38 production chưa đổi từ lúc chép (code = bản trước V603).
  // V684: block 28 / 30 / 2845 / 2847 và dòng bước 2 / 3 rồi chạy nguyên văn.
  for (const b of V684.LIVE.blocks) await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $3, 'facebook')`, [b.id, b.name, b.code])
  for (const b of Object.values(V684.BLOCKS)) {
    const live = V684.LIVE.blocks.find(x => x.id === b.id)
    await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $3, 'facebook')`, [b.sourceId, live.name.replace('[engine] ', ''), live.code])
  }
  for (const s of LIVE.steps.filter(x => [2, 3].includes(x.id))) await insertStep(db, s)
  for (const e of V684.LIVE.elements) {
    await db.query(`INSERT INTO public.auto_elements (name, xpath) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`, [e.name, e.xpath])
  }
  await db.query(readMigration(`${V684.NAME}.sql`))
  await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations;
    CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)
  await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129100000', $1)`, [V684.NAME])
  // Block 2871 sau V673 / V683 (production 29/11) và element production.
  const live2871 = LIVE.blocks.find(b => b.id === 2871)
  await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = 2871`, [live2871.code])
  await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = 4`, [live2871.md5])
  for (const e of [...LIVE.elements, { name: 'GroupMemberPostLimitNotice', xpath: '//*[contains(., "Quản trị viên đã giới hạn")]' }]) {
    await db.query(`INSERT INTO public.auto_elements (name, xpath) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET xpath = EXCLUDED.xpath`, [e.name, e.xpath])
  }
  // Dòng dấu hiệu production 29/11 (sau V603 còn các bản sau thêm dấu hiệu; bài kiểm nạp thẳng đúng bản production).
  await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [V.SIGNS_BEFORE_JSON])
}

async function sqlChecks() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v685-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    await seedProductionState(db)

    await check('DB thử khớp các điểm V685 kiểm trước (block 2847 bản V684, 2855, 2871, bộ cũ, dấu hiệu, chính sách FB49 / FB19)', async () => {
      for (const b of Object.values(V.BLOCKS)) {
        assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [b.id])).rows[0].m, b.oldMd5, `block ${b.id}`)
        assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [b.sourceId])).rows[0].m, b.sourceMd5, `bộ cũ ${b.sourceId}`)
      }
      assert.equal((await db.query(`SELECT md5(value) AS m FROM public.auto_system_settings WHERE key = 'facebook.error_signs'`)).rows[0].m, V.SIGNS_BEFORE_MD5)
    })

    const before = await dump(db)
    const gridBefore = await policyGrid(db)
    await check('bản gỡ từ chối khi V685 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V685: block 2847 khác bản V685/) })
    await check('sổ migration chưa có V684 thì V685 dừng', async () => {
      await db.query(`UPDATE supabase_migrations.schema_migrations SET name = 'khac' WHERE name = $1`, [V684.NAME])
      await rejects(db, MIGRATION, /V685: chưa apply V684/)
      await db.query(`UPDATE supabase_migrations.schema_migrations SET name = $1 WHERE name = 'khac'`, [V684.NAME])
    })

    await db.query(MIGRATION)
    const after = await dump(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ hai mã mới đổi quyết định chính sách, mọi mã khác giữ nguyên (gồm FB49, FB19, FB42)', async () => {
      const changed = []
      for (const [key, p] of gridAfter) {
        if (!gridBefore.has(key) || JSON.stringify(p) !== JSON.stringify(gridBefore.get(key))) changed.push(key)
      }
      const newCodes = new Set(V.NEW_CODES.map(c => c.code))
      assert.deepEqual(changed.filter(k => !newCodes.has(k.split('|')[0])), [])
      for (const p of V.POLICIES) {
        const ca = FB_ACTIONS.find(([a]) => a === p.action_code)[1]
        for (const ph of V.PHASES) {
          const r = (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, $3, 'desktop', $4) - 'policy_ids' - 'revisions' AS p`,
            [p.error_code, p.action_code, ca, ph])).rows[0].p
          for (const k of ['target_effect', 'target_streak_effect', 'campaign_effect', 'quota_effect', 'run_effect', 'remaining_steps', 'log_template']) {
            assert.equal(r[k], p[k], `${p.error_code} ${p.action_code} ${ph} ${k}`)
          }
        }
      }
      // FB56 như FB49 về chuỗi lỗi và ngưỡng (anh chốt giữ cơ chế 4 data lỗi liền thì tạm dừng), khác ở data đóng và tính lượt.
      for (const ph of V.PHASES) {
        const p49 = gridAfter.get(`err_fb_group_post_upload_failed|fb_post_group|${ph}`)
        const p57 = gridAfter.get(`${V.FB56.code}|fb_post_group|${ph}`)
        assert.equal(p57.target_streak_effect, p49.target_streak_effect)
        assert.equal(p57.streak_threshold ?? null, p49.streak_threshold ?? null)
        assert.equal(p49.target_effect, 'requeue'); assert.equal(p57.target_effect, 'complete')
      }
    })

    await check('apply: dữ liệu đổi đúng chỗ (2 element mới, 2 XPath sửa, 3 block, dòng bước 2 / 3 / 4 / 15 / 16, dấu hiệu, 2 mã, 3 chính sách)', async () => {
      const newNames = new Set(V.ELEMENTS.map(e => e.name))
      const updated = new Map(V.ELEMENT_UPDATES.map(u => [u.name, u.to]))
      assert.deepEqual(after.auto_elements.filter(e => newNames.has(e.name)).map(e => e.xpath).sort(), V.ELEMENTS.map(e => e.xpath).sort())
      for (const e of after.auto_elements) {
        if (newNames.has(e.name)) continue
        const b = before.auto_elements.find(x => x.name === e.name)
        assert.equal(e.xpath, updated.get(e.name) ?? b.xpath, e.name)
      }
      const changed = new Map(Object.values(V.BLOCKS).map(b => [b.id, b.newMd5]))
      for (const b of after.blocks) assert.equal(b.md5, changed.get(b.id) ?? before.blocks.find(x => x.id === b.id).md5, `block ${b.id}`)
      for (const s of after.steps) {
        const blk = Object.values(V.BLOCKS).find(b => b.id === s.block_id)
        const bs = before.steps.find(x => x.id === s.id)
        assert.equal(s.reviewed_code_md5, blk ? blk.newMd5 : bs.reviewed_code_md5, `bước ${s.id}`)
        assert.deepEqual({ ...s, reviewed_code_md5: null }, { ...bs, reviewed_code_md5: null })
      }
      assert.equal(after.signs[0].value, V.SIGNS_AFTER_JSON)
      const newErrors = after.auto_error.filter(e => !before.auto_error.some(b => b.id === e.id))
      assert.deepEqual(newErrors.map(e => [e.error_code, e.public_code, e.customer_title, e.customer_help]),
        V.NEW_CODES.map(c => [c.code, c.pub, c.title, c.help]))
      assert.deepEqual(after.auto_error.filter(e => before.auto_error.some(b => b.id === e.id)), before.auto_error)
      assert.equal(after.auto_outcome_policies.length, before.auto_outcome_policies.length + V.POLICIES.length)
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
    })

    await check('dòng lịch sử khách thấy ra đúng mã mới', async () => {
      const cases = [
        ...V.MESSENGER_ACTIONS.flatMap(a => [V.FB55].map(c => [a.code, c, `Lỗi nhắn tin đến Khách Thử: ${c.title}`])),
        ['fb_post_group', V.FB56, `Đăng bài thất bại vào Nhóm A: ${V.FB56.title}`]
      ]
      for (const [action, c, message] of cases) {
        const signal = { kind: 'block', code: c.code, errorCode: c.code, message }
        const cls = (await db.query(`SELECT c.error_code FROM public.aka_agent_engine_classify_signal('facebook', $1, 'before_send', $2::jsonb) c`,
          [action, JSON.stringify(signal)])).rows[0].error_code
        assert.equal(cls, c.code)
      }
    })

    await check('apply lần hai bị từ chối; sổ migration có V685 cũng bị từ chối', async () => {
      await rejects(db, MIGRATION, /V685: block 2847 khác bản đã đọc/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129999999', $1)`, [V.NAME])
      await rejects(db, MIGRATION, /V685: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261129999999'`)
    })

    await db.query(ROLLBACK)
    const restored = await dump(db)
    await check('bản gỡ: block, bước, element, dấu hiệu về đúng bản trước; mã mới và chính sách mới chỉ bị tắt', async () => {
      assert.deepEqual(restored.blocks, before.blocks)
      assert.deepEqual(restored.steps, before.steps)
      assert.deepEqual(restored.signs, before.signs)
      assert.deepEqual(restored.auto_elements, before.auto_elements)
      assert.deepEqual(restored.auto_error.filter(e => before.auto_error.some(b => b.id === e.id)), before.auto_error)
      assert.deepEqual(restored.auto_error.filter(e => !before.auto_error.some(b => b.id === e.id)).map(e => e.is_active), V.NEW_CODES.map(() => false))
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => p.is_active), V.POLICIES.map(() => false))
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- 2. Chromium: chung
const ELEMENTS = new Map([
  ...V684.LIVE.elements.map(e => [e.name, e.xpath]),
  ...LIVE.elements.map(e => [e.name, e.xpath]),
  ['GroupMemberPostLimitNotice', "//*[@role='main']//text()[contains(., 'Quản trị viên đã giới hạn')]/.."],
  ...V.ELEMENTS.map(e => [e.name, e.xpath])
])
const OLD_ELEMENTS = new Map(ELEMENTS)
for (const e of V.ELEMENTS) OLD_ELEMENTS.delete(e.name)
for (const u of V.ELEMENT_UPDATES) { ELEMENTS.set(u.name, u.to); OLD_ELEMENTS.set(u.name, u.from) }
const isXPath = sel => /^[(/]/.test(String(sel).trim())
const T0 = 1_800_000_000_000

/** Chạy code block trên trang giả theo mô hình model: model.html(nowMs) dựng trang, model.click(kind, nowMs) đổi mô hình. */
async function runBlock(pw, code, model, opts = {}) {
  const clock = { now: T0 }
  const elements = opts.elements || ELEMENTS
  let shown = null
  const render = async () => {
    const html = model.html(clock.now - T0)
    if (html !== shown) { await pw.setContent(html); shown = html }
  }
  await render()
  const count = sel => pw.evaluate(([x, xp]) => xp
    ? document.evaluate(x, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength
    : document.querySelectorAll(x).length, [sel, isXPath(sel)])
  const advance = async ms => { clock.now += ms; await render() }
  const signal = { aborted: false }
  const page = {
    evaluate: async (body, ...args) => { await render(); return pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`) },
    $: async sel => { await render(); return (await count(sel)) > 0 ? {} : null },
    waitForSelector: async (sel, o = {}) => {
      const until = clock.now + Number(o.timeout ?? 15000)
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
      model.click(model.kindOf(sel), clock.now - T0)
      await render()
    },
    fill: async () => { model.filled = true },
    dropFile: async () => undefined,
    press: async key => { if (key === 'Enter') model.click('enter', clock.now - T0) }
  }
  const logs = []
  const helpers = {
    element: async n => { if (!elements.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return elements.get(n) },
    sleep: async (ms, sig) => { if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep'); await advance(Number(ms)) },
    log: line => { logs.push(line) }
  }
  const vars = { images: ['C:/anh/a.jpg', 'C:/anh/b.jpg'], ...(opts.vars || {}) }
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

// ---------------------------------------------------------------- 2a. block 2847: nút "Gửi" khi nhóm tự bật đăng ẩn danh (DOM yêu cầu 34)
// Hộp Tạo bài viết theo DOM yêu cầu 34: role=dialog > form, công tắc <input role="switch" aria-checked aria-labelledby> có nhãn "Đăng ẩn danh",
// nút <div aria-label="Gửi" role="button"> khi công tắc bật, "Đăng" khi tắt.
function anonymousModel(o) {
  const m = { anonOn: o.anonOn, posts: [], switchClicks: 0, postClicks: 0 }
  m.kindOf = sel => sel === ELEMENTS.get('fb_group_post_anonymous_switch') ? 'switch' : (sel === ELEMENTS.get('FbComposerNextButton') ? 'next' : 'post')
  m.html = () => {
    if (m.posts.length) return '<!doctype html><html><head><meta charset="utf-8"></head><body><div role="main"></div></body></html>'
    const label = o.hasSwitch && m.anonOn ? 'Gửi' : 'Đăng'
    const sw = o.hasSwitch ? `<div><span id="anonlbl">Đăng ẩn danh</span><input type="checkbox" role="switch" aria-checked="${m.anonOn}" aria-labelledby="anonlbl"></div>` : ''
    return `<!doctype html><html><head><meta charset="utf-8"></head><body><div role="main"></div><div role="dialog" aria-label="Tạo bài viết"><form method="POST">
      <h2>Tạo bài viết</h2>${sw}<div contenteditable="true" role="textbox">Nhượng studio Hà Đông</div>
      <div role="button" aria-label="${label}" tabindex="0" style="width:200px;height:30px"><span>${label}</span></div></form></div></body></html>`
  }
  m.click = kind => {
    if (kind === 'switch') { m.switchClicks++; if (!o.switchStuck) m.anonOn = !m.anonOn; return }
    if (kind === 'post') { m.postClicks++; m.posts.push({ anonymous: Boolean(o.hasSwitch && m.anonOn) }) }
  }
  return m
}
const ANON_CASES = [
  { id: 'yêu cầu 34: nhóm tự bật ẩn danh, chiến dịch không bật → bản V684 không thấy nút Đăng (hết giờ); V685 tắt công tắc rồi đăng tên thật',
    m: { hasSwitch: true, anonOn: true }, vars: {}, old: { posts: [], result: /^throw:waitForSelector timeout/ },
    neu: { posts: [{ anonymous: false }], switchClicks: 1, anonymousSwitchOff: true } },
  { id: 'công tắc không tắt được → V685 vẫn bấm "Gửi" (anh chốt: nút Gửi và nút Đăng là một)',
    m: { hasSwitch: true, anonOn: true, switchStuck: true }, vars: {}, old: { posts: [], result: /^throw:waitForSelector timeout/ },
    neu: { posts: [{ anonymous: true }], switchClicks: 1, anonymousSwitchOff: false } },
  { id: 'chiến dịch bật đăng ẩn danh, nút "Gửi" → V685 không đụng công tắc, bấm "Gửi"',
    m: { hasSwitch: true, anonOn: true }, vars: { groupPostAnonymous: true }, old: { posts: [], result: /^throw:waitForSelector timeout/ },
    neu: { posts: [{ anonymous: true }], switchClicks: 0, anonymousSwitchOff: null } },
  { id: 'nhóm có công tắc đang tắt → như cũ, không đụng công tắc',
    m: { hasSwitch: true, anonOn: false }, vars: {}, old: { posts: [{ anonymous: false }], result: /^ok$/ },
    neu: { posts: [{ anonymous: false }], switchClicks: 0, anonymousSwitchOff: null } },
  { id: 'nhóm không có công tắc (đa số) → như cũ',
    m: { hasSwitch: false, anonOn: false }, vars: {}, old: { posts: [{ anonymous: false }], result: /^ok$/ },
    neu: { posts: [{ anonymous: false }], switchClicks: 0, anonymousSwitchOff: null } }
]
async function anonymousChecks(pw) {
  for (const kase of ANON_CASES) {
    await check(`block 2847: ${kase.id}`, async () => {
      const oldModel = anonymousModel(kase.m)
      const oldRun = await runBlock(pw, V.BLOCKS.click.oldCode, oldModel, { vars: kase.vars, elements: OLD_ELEMENTS })
      assert.deepEqual(oldModel.posts, kase.old.posts, `bản V684: ${oldRun.result}`)
      assert.match(oldRun.result, kase.old.result)
      const newModel = anonymousModel(kase.m)
      const newRun = await runBlock(pw, V.BLOCKS.click.newCode, newModel, { vars: kase.vars })
      assert.deepEqual(newModel.posts, kase.neu.posts, `bản V685: ${newRun.result} ${JSON.stringify(newRun.logs)}`)
      assert.equal(newModel.switchClicks, kase.neu.switchClicks)
      assert.equal(newRun.result, 'ok')
      assert.equal(newRun.output.anonymousSwitchOff, kase.neu.anonymousSwitchOff)
      assert.equal(newModel.postClicks, 1)
    })
  }
}

// ---------------------------------------------------------------- 2b. block 2871: "Không thể tải file" lúc còn "Đang đăng" (DOM yêu cầu 27–31)
function verifyModel(o) {
  const m = { kindOf: () => 'x', click: () => undefined }
  const label = o.sendLabel ? 'Gửi' : 'Đăng'
  const sw = o.sendLabel ? '<div><span id="anonlbl">Đăng ẩn danh</span><input type="checkbox" role="switch" aria-checked="true" aria-labelledby="anonlbl"></div>' : ''
  const posting = o.posting ? '<div role="alert"><span>Đang đăng</span></div>' : ''
  const upload = o.upload ? '<div><span style="color:#e41e3f">Không thể tải file của bạn lên: photo_3.jpg</span></div>' : ''
  m.html = () => `<!doctype html><html><head><meta charset="utf-8"></head><body><div role="main"></div><div role="dialog" aria-label="Tạo bài viết">
    <form method="POST"><h2>Tạo bài viết</h2>${sw}<div contenteditable="true" role="textbox">Bài thử</div>${posting}
    <div role="button" aria-label="${label}"${o.disabled ? ' aria-disabled="true"' : ''} tabindex="0" style="width:200px;height:30px"><span>${label}</span></div>${upload}</form></div></body></html>`
  return m
}
const FB49_MESSAGE = 'Facebook không tải được ảnh hoặc video lên'
const VERIFY_CASES = [
  { id: 'yêu cầu 27 / 31: "Không thể tải file" + vòng quay "Đang đăng" → bản cũ FB49 (data về hàng đợi, có thể đăng trùng), V685 câu FB56',
    m: { upload: true, posting: true, disabled: true }, old: FB49_MESSAGE, neu: V.FB56.title, posted: false },
  { id: 'yêu cầu 28–30: "Không thể tải file", không vòng quay → cả hai FB49 (giữ nguyên)',
    m: { upload: true, disabled: true }, old: FB49_MESSAGE, neu: FB49_MESSAGE, posted: false },
  { id: 'chỉ vòng quay "Đang đăng" quá hạn, không chữ đỏ → cả hai như cũ (Form đăng bài chưa đóng)',
    m: { posting: true, disabled: true }, old: 'Form đăng bài chưa đóng sau 60 giây', neu: 'Form đăng bài chưa đóng sau 60 giây', posted: false },
  { id: 'nút "Gửi" (ẩn danh), hộp chưa đóng → bản cũ tưởng đã đăng (không thấy nút "Đăng"), V685 chờ như nút Đăng',
    m: { sendLabel: true }, old: 'Form đăng bài đã đóng', oldPosted: true, neu: 'Form đăng bài chưa đóng sau 60 giây', posted: false }
]
async function verifyChecks(pw) {
  for (const kase of VERIFY_CASES) {
    await check(`block 2871: ${kase.id}`, async () => {
      const opts = { vars: { facebookPostPublishStartedAt: T0 - 61000 } }
      const oldRun = await runBlock(pw, V.BLOCKS.verify.oldCode, verifyModel(kase.m), { ...opts, elements: OLD_ELEMENTS })
      const newRun = await runBlock(pw, V.BLOCKS.verify.newCode, verifyModel(kase.m), opts)
      assert.equal(oldRun.output.message, kase.old, `bản đang chạy: ${oldRun.result}`)
      assert.equal(oldRun.output.posted, Boolean(kase.oldPosted))
      assert.equal(newRun.output.message, kase.neu, `bản V685: ${newRun.result}`)
      assert.equal(newRun.output.posted, kase.posted)
    })
  }
}

// ---------------------------------------------------------------- 2c. block 2855: Messenger "Tiếp tục" (DOM yêu cầu 17)
// Trang theo DOM yêu cầu 17: cột trái role=navigation có khung "Thiếu lịch sử chat – Nhập mã PIN" (có nút đóng aria-label="Đóng"); khung chat
// role=main có câu tin nhắn cũ trước mã hoá đầu cuối và <div aria-label="Tiếp tục" role="button">. Thanh đầu trang có khung Messenger
// (role=dialog aria-label="Messenger") chứa "Nhập mã PIN để khôi phục lịch sử chat" như các DOM thật trên trang nhóm (yêu cầu 27, 34, …).
// Bấm "Tiếp tục" thì (tuỳ ca) hiện ô nhập tin hoặc không đổi.
const OLD_CONTINUE = '//*[@role="button" and .="Tiếp tục"]'
const GLOBAL_CLOSE = '[aria-label="Đóng"], [aria-label="Close"]'
function messengerModel(o) {
  const m = { banner: true, continueClicks: 0, open: Boolean(o.openAtStart), sent: false }
  m.kindOf = sel => {
    if (sel === OLD_CONTINUE || sel === ELEMENTS.get('FbMessengerContinueButton')) return 'continue'
    if (sel === GLOBAL_CLOSE) return 'banner-close'
    return 'other'
  }
  m.html = now => {
    const continueShown = !m.open && now >= (o.continueAppearsAt ?? 0)
    const banner = m.banner ? `<div><span>Thiếu lịch sử chat</span><span>Hãy nhập mã PIN để xem tin nhắn chưa tải được trên thiết bị này.</span>
      <div role="button" aria-label="Đóng" style="width:20px;height:20px">x</div><div role="button" style="width:80px;height:20px">Nhập mã PIN</div></div>` : ''
    const header = o.headerPinPanel ? `<div role="banner"><div role="dialog" aria-label="Messenger"><span>Đoạn chat</span>
      <span>Nhập mã PIN để khôi phục lịch sử chat.</span><input aria-label="Mã PIN"><span>Quên mã PIN?</span>
      <div role="button" aria-label="Đóng thông báo khôi phục lịch sử chat" style="width:20px;height:20px">x</div></div></div>` : ''
    const chat = m.open
      ? '<div role="textbox" contenteditable="true" style="width:300px;height:30px"></div>'
      : (continueShown ? `<span>Những tin nhắn này được gửi trước khi đoạn chat được bảo mật bằng tính năng mã hóa đầu cuối.</span>
        <div aria-label="Tiếp tục" role="button" tabindex="0" style="width:200px;height:30px"><div role="none"><span dir="auto"><span>Tiếp tục</span></span></div></div>` : '')
    return `<!doctype html><html><head><meta charset="utf-8"></head><body>${header}<div role="navigation">${banner}</div><div role="main">${chat}</div></body></html>`
  }
  m.click = kind => {
    if (kind === 'banner-close') m.banner = false
    else if (kind === 'continue') {
      m.continueClicks++
      if (o.continue === 'open' && m.continueClicks >= (o.clicksNeeded ?? 1)) m.open = true
    } else if (kind === 'enter' && m.open) m.sent = true
  }
  return m
}
const TIMEOUT_MESSAGE = 'waitForSelector timeout: [role="textbox"][contenteditable="true"]'
const MSG_CASES = [
  { id: 'đoạn chat thường (có ô nhập tin) → cả hai gửi', m: { openAtStart: true }, old: { sent: true }, neu: { sent: true, result: 'ok', clicks: 0 } },
  { id: 'nút "Tiếp tục", bấm một lần là mở → cả hai gửi', m: { continue: 'open' }, old: { sent: true }, neu: { sent: true, result: 'ok', clicks: 1 } },
  { id: 'nút "Tiếp tục" hiện muộn (9 giây, trang tải chậm; bản cũ thôi tìm ở khoảng giây thứ 7) → bản cũ đã thôi tìm nút (hết giờ), V685 bấm và gửi',
    m: { continue: 'open', continueAppearsAt: 9000 }, old: { sent: false, result: `returned:${TIMEOUT_MESSAGE}` }, neu: { sent: true, result: 'ok', clicks: 1 } },
  { id: 'phải bấm "Tiếp tục" hai lần → bản cũ hết giờ, V685 gửi',
    m: { continue: 'open', clicksNeeded: 2 }, old: { sent: false, result: `returned:${TIMEOUT_MESSAGE}` }, neu: { sent: true, result: 'ok', clicks: 2 } },
  { id: 'yêu cầu 17 / 18: bấm "Tiếp tục" mà không đổi → bản cũ FB42 (cộng chuỗi), V685 FB55 (bỏ qua người này)',
    m: { continue: 'none' }, old: { sent: false, result: `returned:${TIMEOUT_MESSAGE}` }, neu: { sent: false, result: `returned:${V.FB55.title}`, clicks: 3 } },
  { id: 'thanh đầu trang có khung Messenger "Nhập mã PIN để khôi phục lịch sử chat" (như DOM thật trên trang nhóm) → V685 vẫn bấm "Tiếp tục" và gửi, không bấm gì trong khung đó',
    m: { continue: 'open', headerPinPanel: true }, old: { sent: true }, neu: { sent: true, result: 'ok', clicks: 1 } },
  { id: 'chỉ có khung "Nhập mã PIN" ở cột trái, chat không mở được, không có nút "Tiếp tục" → không báo FB55 (giữ lỗi hết giờ như cũ)',
    m: { continue: 'none', continueAppearsAt: 1e9 }, old: { sent: false, result: `returned:${TIMEOUT_MESSAGE}` },
    neu: { sent: false, result: `returned:${TIMEOUT_MESSAGE}`, clicks: 0 } }
]
async function messengerChecks(pw) {
  for (const kase of MSG_CASES) {
    await check(`block 2855: ${kase.id}`, async () => {
      const opts = { input: { text: 'Chào bạn, shop gửi bảng giá' } }
      const oldModel = messengerModel(kase.m)
      const oldRun = await runBlock(pw, V.BLOCKS.message.oldCode, oldModel, { ...opts, elements: OLD_ELEMENTS })
      assert.equal(oldModel.sent, kase.old.sent, `bản đang chạy: ${oldRun.result}`)
      if (kase.old.result) assert.equal(oldRun.result, kase.old.result)
      const newModel = messengerModel(kase.m)
      const newRun = await runBlock(pw, V.BLOCKS.message.newCode, newModel, opts)
      assert.equal(newModel.sent, kase.neu.sent, `bản V685: ${newRun.result}`)
      assert.equal(newRun.result, kase.neu.result)
      assert.equal(newModel.continueClicks, kase.neu.clicks, 'số lần bấm Tiếp tục')
      assert.equal(newRun.output.continueClicks, kase.neu.clicks, 'continueClicks trong kết quả bước')
    })
  }
}

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  try {
    await anonymousChecks(pw)
    await verifyChecks(pw)
    await messengerChecks(pw)
  } finally {
    await browser.close()
  }
}

async function main() {
  const only = process.env.V685_ONLY
  if (only !== 'chromium') await sqlChecks()
  if (only !== 'sql') await chromiumChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi (md5 migration ${md5(MIGRATION)})`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
