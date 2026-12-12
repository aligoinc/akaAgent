#!/usr/bin/env node
// Kiểm V776 (anh chốt 12/12/2026): FB24 hộp thư Page ghi "Thất bại" với câu mới; Page có nhiều cuộc trò chuyện đúng y tên khách thì dừng ngay sau
// bước chọn dòng, trả mã FB61 thẳng. Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591, mã + chính sách V774) cộng khối 2885 bản V775, dòng
//    dấu hiệu và engine.error_watch đọc 12/12; chạy nguyên văn migration rồi so mọi quyết định chính sách trước / sau (chỉ FB61 mới và FB24 ở hộp
//    thư Page đổi), bản gỡ trả về như cũ, không apply lại được.
// B. Chromium, hộp thư giả của bài kiểm V773: mọi ca V773 chạy y như V775 trừ ca trùng tên (ra FB61, không nhập, không gửi); ca khung chat đang
//    là khách trước cùng tên: V775 gửi nhầm cho khách trước, V776 không gửi.
// C. Cố tình làm hỏng chốt mới: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v776-smoke.cjs        (V776_ONLY=sql | chromium)
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, readMigration, ROOT } = require('./fixture.cjs')
const V774 = require('../build-v774-sql.cjs')
const V775 = require('../build-v775-sql.cjs')
const V = require('../build-v776-sql.cjs')

const only = process.env.V776_ONLY || ''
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

// ---------------------------------------------------------------- A. PostgreSQL
const FB_ACTIONS = [['fb_message_page_inbox_customer', 'facebook_page_to_message'], ['fb_post_group', 'facebook_group_post'],
  ['fb_comment', 'facebook_comment_seeding'], ['fb_message', 'facebook_message_uid'], ['fb_add_friend', 'facebook_add_friend'],
  ['fb_post_page', 'facebook_page_post'], ['fb_join_group', 'facebook_join_group']]
const PHASES = ['before_send', 'in_flight', 'after_send']

async function policyGrid(db) {
  const codes = (await db.query(`SELECT error_code FROM public.auto_error WHERE is_active AND NOT is_delete ORDER BY error_code`)).rows.map(r => r.error_code)
  const combos = codes.flatMap(code => FB_ACTIONS.flatMap(([a, ca]) => PHASES.map(ph => [code, a, ca, 'desktop', ph])))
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
    watch: await q(`SELECT jsonb_build_object('value', value) AS row FROM public.auto_system_settings WHERE key = 'engine.error_watch'`),
    auto_elements: await q(`SELECT jsonb_build_object('name', name, 'xpath', xpath) AS row FROM public.auto_elements ORDER BY name`),
    blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`)
  }
}

async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  const cluster = startCluster({ port: Number(process.env.V776_TEST_PORT || 55776), label: 'aka-v776-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    // Phần production sau V591 mà V776 đọc: mã + chính sách FB60 (V774), khối 2885 bản V775, dòng dấu hiệu, engine.error_watch, câu mã FB24 đọc 12/12.
    await db.query(`BEGIN;\n${V774.CODES_POLICIES_SQL}\nCOMMIT;`)
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V775.NEW_CODE, V.BLOCK.id])
    await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = $2`, [V775.NEW_MD5, V.STEP.id])
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [LIVE.signs.value])
    await db.query(`DELETE FROM public.auto_system_settings WHERE key = 'engine.error_watch'`)
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES ('engine.error_watch', $1)`, [LIVE.errorWatch.value])
    const live24 = LIVE.errors.find(e => e.error_code === V.FB24.code)
    await db.query(`UPDATE public.auto_error SET customer_title = $2, noti_campaign = $3, noti_running_process = $4 WHERE error_code = $1`,
      [V.FB24.code, live24.customer_title, live24.noti_campaign, live24.noti_running_process])
    const livePolicy24 = LIVE.policies.find(p => p.error_code === V.FB24.code && p.action_code === null)
    await db.query(`UPDATE public.auto_outcome_policies SET log_template = $2, campaign_note_template = $3
      WHERE error_code = $1 AND action_code IS NULL AND source = 'v559_fb_draft'`, [V.FB24.code, livePolicy24.log_template, livePolicy24.campaign_note_template])

    const before = await dump(db)
    const gridBefore = await policyGrid(db)
    await check('bản gỡ từ chối khi V776 chưa apply', async () => { await rejects(db, V.rollback, /Gỡ V776: khối 2885 khác bản V776/) })
    await check('preflight từ chối khi khối 2885 không phải bản V775, khi câu FB24 đã khác', async () => {
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [V.BLOCK.id])
      try { await rejects(db, V.migration, /V776: khối 2885 khác bản V775/) } finally {
        await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V775.NEW_CODE, V.BLOCK.id])
      }
      await db.query(`UPDATE public.auto_error SET customer_title = 'khác' WHERE error_code = $1`, [V.FB24.code])
      try { await rejects(db, V.migration, /V776: mã FB24 khác bản đã đọc/) } finally {
        await db.query(`UPDATE public.auto_error SET customer_title = $2 WHERE error_code = $1`, [V.FB24.code, live24.customer_title])
      }
    })

    await db.query(V.migration)
    const after = await dump(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ có thêm quyết định của FB61 và đổi FB24 ở hộp thư Page; mọi quyết định khác (cả FB24 ở thao tác khác) giữ nguyên', async () => {
      const changed = []
      for (const [key, p] of gridAfter) {
        if (!gridBefore.has(key)) { changed.push(key); continue }
        if (JSON.stringify(p) !== JSON.stringify(gridBefore.get(key))) changed.push(key)
      }
      const expected = [...FB_ACTIONS.flatMap(([a]) => PHASES.map(ph => `${V.FB61.code}|${a}|${ph}`)), ...PHASES.map(ph => `${V.FB24.code}|${V.ACTION}|${ph}`)]
      assert.deepEqual(changed.sort(), expected.sort())
    })

    await check('apply: FB61 ở hộp thư Page ra y như FB26 (trừ câu); FB24 ghi thất bại, đóng data, không tính lượt, không cộng chuỗi, chạy tiếp', async () => {
      const strip = p => { const { log_template, campaign_note_template, ...rest } = p; return rest }
      for (const ph of PHASES) {
        const p61 = gridAfter.get(`${V.FB61.code}|${V.ACTION}|${ph}`)
        assert.deepEqual(strip(p61), strip(gridAfter.get(`${V.FB26.code}|${V.ACTION}|${ph}`)), ph)
        assert.deepEqual([p61.log_template, p61.campaign_note_template], [V.FB61.title, `${V.FB61.title} (FB61).`])
        const p24 = gridAfter.get(`${V.FB24.code}|${V.ACTION}|${ph}`)
        assert.deepEqual([p24.detail_mode, String(p24.detail_status_id), p24.target_effect, p24.target_streak_effect, p24.quota_effect, p24.campaign_effect,
          p24.run_effect, p24.remaining_steps, p24.pace_mode, p24.account_effect, p24.login_effect, p24.log_template, p24.campaign_note_template],
        ['write', '21', 'complete', 'ignore', 'no_count', 'none', 'continue', 'continue', 'full', 'none', 'none', V.FB24.title, `${V.FB24.title} (FB24).`], ph)
        const b24 = gridBefore.get(`${V.FB24.code}|${V.ACTION}|${ph}`)
        assert.deepEqual([b24.detail_mode, b24.log_template], ['inherit', V.FB24.oldTitle], 'trước V776: FB24 theo trạng thái của dòng')
      }
    })

    await check('apply: dữ liệu đổi đúng chỗ (khối 2885, bước 20, mã FB61, câu FB24, 2 chính sách, knownCodes); dấu hiệu, element không đổi', async () => {
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal(after.blocks.find(b => b.id === V.BLOCK.id).md5, V.NEW_MD5)
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(s => s.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual(after.signs, before.signs)
      assert.deepEqual(after.auto_elements, before.auto_elements)
      const newErrors = after.auto_error.filter(e => !before.auto_error.some(b => b.id === e.id))
      assert.deepEqual(newErrors.map(e => [e.error_code, e.public_code, e.customer_title, e.customer_help, e.error_class, e.is_active]),
        [[V.FB61.code, 'FB61', V.FB61.title, null, 'target_permanent', true]])
      const changedOld = after.auto_error.filter(e => before.auto_error.some(b => b.id === e.id && JSON.stringify(b) !== JSON.stringify(e)))
      assert.deepEqual(changedOld.map(e => [e.error_code, e.customer_title, e.noti_campaign, e.noti_running_process]),
        [[V.FB24.code, V.FB24.title, V.FB24.title, V.FB24.title]])
      const b24 = before.auto_error.find(e => e.error_code === V.FB24.code)
      const a24 = after.auto_error.find(e => e.error_code === V.FB24.code)
      const pick = e => { const { customer_title, noti_campaign, noti_running_process, ...rest } = e; return rest }
      assert.deepEqual(pick(a24), pick(b24), 'mã FB24 chỉ đổi câu')
      assert.equal(after.auto_outcome_policies.length, before.auto_outcome_policies.length + 2)
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      const known = JSON.parse(after.watch[0].value).knownCodes
      assert.deepEqual(known, [...JSON.parse(LIVE.errorWatch.value).knownCodes, V.FB61.code])
      const { knownCodes: a, ...restAfter } = JSON.parse(after.watch[0].value)
      const { knownCodes: b, ...restBefore } = JSON.parse(before.watch[0].value)
      assert.deepEqual(restAfter, restBefore, 'engine.error_watch chỉ đổi knownCodes')
    })

    await check('apply lần hai bị từ chối (khối đã khác bản V775), sổ migration có V776 cũng bị từ chối', async () => {
      await rejects(db, V.migration, /V776: khối 2885 khác bản V775/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261212999998', '${V.NAME}')`)
      await rejects(db, V.migration, /V776: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261212999998'`)
    })

    await db.query(V.rollback)
    const restored = await dump(db)
    await check('bản gỡ: khối, bước, câu FB24, engine.error_watch về đúng bản trước; FB61 và hai chính sách chỉ bị tắt', async () => {
      assert.deepEqual(restored.blocks, before.blocks)
      assert.deepEqual(restored.steps, before.steps)
      assert.deepEqual(restored.signs, before.signs)
      assert.deepEqual(restored.watch, before.watch, 'engine.error_watch về đúng từng ký tự')
      assert.deepEqual(restored.auto_error.filter(e => before.auto_error.some(b => b.id === e.id)), before.auto_error)
      assert.deepEqual(restored.auto_error.filter(e => !before.auto_error.some(b => b.id === e.id)).map(e => [e.error_code, e.is_active]), [[V.FB61.code, false]])
      const extra = restored.auto_outcome_policies.slice(before.auto_outcome_policies.length)
      assert.deepEqual(extra.map(p => [p.error_code, p.is_active]), [[V.FB61.code, false], [V.FB24.code, false]])
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V775.NEW_CODE)
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- B. Chromium
async function chromiumPart() {
  const T = require('./v773-smoke.cjs')
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  for (const e of V774.LIVE.elements) if (!T.elements.has(e.name)) T.elements.set(e.name, e.xpath)
  T.elements.set(V774.ELEMENT.name, V774.ELEMENT.xpath)
  const { A, B, C, NAME } = T
  const D = { id: '100000000000004', name: NAME }
  const A2 = { ...A, name: NAME } // khách trước cùng tên với khách lần này
  const strip = r => ({ result: r.result, error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads,
    picks: r.picks, searches: r.searches, searchText: r.searchText })
  const isFb61 = (r, id) => {
    const a = r.result?.actionResult
    assert.equal(r.error, null)
    assert.deepEqual([r.typed, r.sent, r.rowClicks, r.reads, r.navigations], [[], [], 0, [], []], 'không bấm dòng, không đọc tên khung chat, không nhập, không gửi')
    assert.deepEqual([r.result.reason, r.result.error, r.result.ok], ['duplicate_name', V.FB61.title, undefined])
    assert.deepEqual([a.actionCode, a.statusCode, a.errorCode, a.operationState, a.message, a.inputDataId, a.data.reason, a.data.source],
      [V.ACTION, 'campaign_detail_failed', V.FB61.code, 'not_committed', V.FB61.title, id, 'duplicate_name', 'fb_send_page_inbox_message'])
    assert.ok(a.data.rowPick.matches >= 2 && a.data.rowPick.clicks === 0, JSON.stringify(a.data.rowPick))
    assert.equal(r.searchText, '', 'ô tìm kiếm được xoá như mọi lượt')
  }
  try {
    const tab = await T.openTab(browser)
    const changed = []
    for (const [name, scenario] of T.CASES) {
      const old = await T.run(tab, V775.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      if (JSON.stringify(strip(now)) === JSON.stringify(strip(old))) continue
      // Chỉ ca Page có từ 2 dòng đúng y tên khách được đổi, và đổi thành FB61, không nhập không gửi.
      try { isFb61(now, scenario.id ?? 77) } catch (error) { error.message = `[${name}] ${error.message}\n${JSON.stringify({ old: strip(old), now: strip(now) })}`; throw error }
      assert.deepEqual(old.sent, [], `[${name}] V775 cũng không gửi`)
      changed.push(name)
    }
    passed++
    console.log(`PASS Chromium: ${T.CASES.length} ca V773 chạy y như V775 trừ ${changed.length} ca trùng tên ra FB61: ${changed.join(' | ')}`)
    assert.ok(changed.length >= 1)

    const SCENARIOS = [
      ['Page có 2 dòng đúng tên khách (đã lọc), khung chat là người khác tên: V775 FB24, V776 FB61',
        { id: 81, people: [A, B, D], filterDelay: 'never', recent: [B.id, D.id] }, r => assert.equal(r.result?.reason, 'wrong_conversation'), r => isFb61(r, 81)],
      ['khung chat đang là khách trước cùng tên, 2 dòng trùng tên: V775 gửi nhầm cho khách trước, V776 không gửi',
        { id: 82, people: [A2, B, D], before: A2.id, filterDelay: 'never' }, r => assert.deepEqual(r.sent, [`send:${A2.id}`]), r => isFb61(r, 82)],
      ['một dòng đúng tên: bấm và gửi như cũ', { id: 83 }, r => assert.deepEqual(r.sent, [`send:${B.id}`]), r => assert.deepEqual(r.sent, [`send:${B.id}`])],
      ['danh sách không ra dòng nào: FB24 như cũ', { id: 84, filterDelay: 'never', recent: [A.id, C.id] },
        r => assert.equal(r.result?.reason, 'wrong_conversation'), r => assert.equal(r.result?.reason, 'wrong_conversation')]
    ]
    for (const [name, scenario, oldCheck, newCheck] of SCENARIOS) {
      const old = await T.run(tab, V775.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try { oldCheck(old); newCheck(now) } catch (error) { error.message = `[${name}] ${error.message}\n${JSON.stringify({ old: strip(old), now: strip(now) })}`; throw error }
      if (!name.startsWith('Page có 2') && !name.startsWith('khung chat')) assert.deepEqual(strip(now), strip(old), name)
      passed++
      console.log('PASS', name)
    }

    const MUTATIONS = [
      ['không dừng khi trùng tên', 'if (!picked && rowPick.matches >= 2) {', 'if (false) {'],
      ['dừng từ 3 dòng trùng tên', 'if (!picked && rowPick.matches >= 2) {', 'if (!picked && rowPick.matches >= 3) {'],
      ['báo đã gửi', "operationState: 'not_committed', message: duplicateMessage", "operationState: 'committed', message: duplicateMessage"],
      ['sai mã', `errorCode: '${V.FB61.code}'`, "errorCode: 'err_fb_page_inbox_wrong_conversation'"],
      ['dừng cả khi đã bấm được dòng', 'if (!picked && rowPick.matches >= 2) {', 'if (rowPick.matches >= 1) {']
    ]
    for (const [label, from, to] of MUTATIONS) {
      assert.equal(V.NEW_CODE.split(from).length, 2, label)
      const code = V.NEW_CODE.replace(from, () => to)
      let caught = null
      for (const [name, scenario, , newCheck] of SCENARIOS) {
        const r = await T.run(tab, code, scenario)
        try { newCheck(r) } catch { caught = name; break }
      }
      assert.ok(caught, 'không ca nào bắt được bản hỏng: ' + label)
      passed++
      console.log(`PASS bắt được bản hỏng "${label}" ← ${caught}`)
    }
  } catch (error) {
    failed++
    console.log(`FAIL Chromium: ${error.stack || error.message}`)
  } finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 5000))]) }
}

;(async () => {
  if (!only || only === 'sql') await sqlPart()
  if (only !== 'sql') await chromiumPart()
  console.log(`V776: ${passed} đạt, ${failed} hỏng (khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(failed ? 1 : 0)
})().catch(error => { console.error(error); process.exit(1) })
