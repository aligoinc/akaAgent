#!/usr/bin/env node
// Kiểm V797 (anh chốt 15/12/2026): ô tìm kiếm hộp thư Page không hiện gì kể cả sau lần tìm lại của V772 thì tải lại hộp thư một lần rồi tìm lại;
// vẫn không hiện gì thì trả mã FB62 thẳng (khách về hàng đợi), không đóng khách như FB23. Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591, mã + chính sách V774 / V776) cộng khối 2885 bản V795,
//    dòng dấu hiệu và engine.error_watch; chạy nguyên văn migration rồi so mọi quyết định chính sách trước / sau (chỉ FB62 mới), bản gỡ trả về như cũ,
//    không apply lại được.
// B. Chromium, hộp thư giả của bài kiểm V773: mọi ca V773 / V779 / V795 như V795 trừ ca ô tìm kiếm không hiện gì (V797 tải lại hộp thư); ca kẹt rồi
//    tải lại thì hết, vẫn kẹt (FB62), tải lại xong Facebook báo không có (FB23), lỗi mạng, huỷ.
// C. Cố tình làm hỏng: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v797-smoke.cjs        (V797_ONLY=sql | chromium)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, readMigration, ROOT } = require('./fixture.cjs')
const V591 = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V776 = require('../build-v776-sql.cjs')
const V795 = require('../build-v795-sql.cjs')
const V = require('../build-v797-sql.cjs')

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V797_ONLY || ''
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
  const cluster = startCluster({ port: Number(process.env.V797_TEST_PORT || 55797), label: 'aka-v797-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    // Phần production sau V591 mà V797 đọc: mã + chính sách FB60 (V774), FB61 (V776), khối 2885 bản V795 (bộ cũ 2679 như production), dòng dấu hiệu,
    // engine.error_watch.
    await db.query(`BEGIN;\n${V774.CODES_POLICIES_SQL}\nCOMMIT;`)
    await db.query(`BEGIN;\n${V776.CODES_POLICIES_SQL}\nCOMMIT;`)
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V795.NEW_CODE, V.BLOCK.id])
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V591.LIVE.block.code, V.BLOCK.sourceId])
    await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = $2`, [V795.NEW_MD5, V.STEP.id])
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [V776.LIVE.signs.value])
    await db.query(`DELETE FROM public.auto_system_settings WHERE key = 'engine.error_watch'`)
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES ('engine.error_watch', $1)`, [V776.LIVE.errorWatch.value])
    const watchBefore = JSON.parse(V776.LIVE.errorWatch.value)

    const before = await dump(db)
    const gridBefore = await policyGrid(db)
    await check('bản gỡ từ chối khi V797 chưa apply', async () => { await rejects(db, V.rollback, /Gỡ V797: khối hoặc bước khác bản V797/) })
    await check('preflight từ chối: khối 2885 không phải bản V795, khối bộ cũ 2679 khác, đã có FB62, sổ đã có V797, bước 20 lệch', async () => {
      for (const [setup, undo, pattern] of [
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2885`, `UPDATE public.auto_blocks SET code = left(code, -1) WHERE id = 2885`, /V797: khối 2885 khác bản V795/],
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2679`, `UPDATE public.auto_blocks SET code = left(code, -1) WHERE id = 2679`, /V797: khối 2885 khác bản V795/],
        [`UPDATE public.auto_engine_block_steps SET commit_level = 2 WHERE id = 20`, `UPDATE public.auto_engine_block_steps SET commit_level = 1 WHERE id = 20`, /V797: dòng danh mục bước 20/],
        [`UPDATE public.auto_error SET public_code = 'FB62' WHERE error_code = 'err_fb_page_inbox_duplicate_name'`,
          `UPDATE public.auto_error SET public_code = 'FB61' WHERE error_code = 'err_fb_page_inbox_duplicate_name'`, /V797: đã có mã FB62/],
        [`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261215999998', '${V.NAME}')`,
          `DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261215999998'`, /V797: sổ migration đã có/]
      ]) {
        await db.query(setup)
        try { await rejects(db, V.migration, pattern) } finally { await db.query(undo) }
      }
      assert.deepEqual(await dump(db), before)
    })

    await check('chạy thử (ROLLBACK cuối) không để lại gì', async () => {
      await db.query(V.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
      assert.deepEqual(await dump(db), before)
    })

    await db.query(V.migration)
    const after = await dump(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ thêm quyết định của FB62; mọi quyết định khác giữ nguyên', async () => {
      const changed = []
      for (const [key, p] of gridAfter) {
        if (!gridBefore.has(key) || JSON.stringify(p) !== JSON.stringify(gridBefore.get(key))) changed.push(key)
      }
      assert.deepEqual(changed.sort(), FB_ACTIONS.flatMap(([a]) => PHASES.map(ph => `${V.FB62.code}|${a}|${ph}`)).sort())
    })

    await check('apply: FB62 ở hộp thư Page về hàng đợi hẹn 30 phút, không ghi lịch sử, không tính lượt, cộng chuỗi, 4 lần thì tạm dừng, chạy tiếp không nghỉ', async () => {
      for (const ph of PHASES) {
        const p = gridAfter.get(`${V.FB62.code}|${V.ACTION}|${ph}`)
        assert.deepEqual([p.target_effect, String(p.requeue_after_minutes), p.detail_mode, p.quota_effect, p.target_streak_effect, String(p.streak_threshold),
          p.campaign_effect, p.run_effect, p.remaining_steps, p.pace_mode, p.account_effect, p.login_effect, p.log_template, p.campaign_note_template],
        ['requeue_after', '30', 'suppress', 'no_count', 'increment', '4', 'pause', 'continue', 'skip', 'none', 'none', 'none', V.FB62.title, `${V.FB62.title} (FB62).`], ph)
        assert.deepEqual(p.lock_action_codes || [], [], 'không khoá thao tác')
      }
    })

    await check('apply: dữ liệu đổi đúng chỗ (khối 2885, bước 20, mã FB62, 1 chính sách, knownCodes); dấu hiệu, element, khối khác không đổi', async () => {
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal(after.blocks.find(b => b.id === V.BLOCK.id).md5, V.NEW_MD5)
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.deepEqual(after.steps.map(s => s.id === V.STEP.id ? { ...s, reviewed_code_md5: V795.NEW_MD5 } : s), before.steps)
      assert.equal(after.steps.find(s => s.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual([after.signs, after.auto_elements], [before.signs, before.auto_elements])
      assert.deepEqual(after.auto_error.slice(0, before.auto_error.length), before.auto_error, 'mã cũ không đổi')
      assert.deepEqual(after.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.public_code, e.customer_title, e.customer_help, e.error_class,
        e.is_active, e.counts_toward_limit, e.counts_toward_bad_target]), [[V.FB62.code, 'FB62', V.FB62.title, V.FB62.help, 'transient', true, false, false]])
      assert.equal(after.auto_outcome_policies.length, before.auto_outcome_policies.length + 1)
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      const known = JSON.parse(after.watch[0].value)
      assert.deepEqual(known.knownCodes, [...watchBefore.knownCodes, V.FB62.code])
      const { knownCodes: a, ...restAfter } = known
      const { knownCodes: b, ...restBefore } = watchBefore
      assert.deepEqual(restAfter, restBefore, 'engine.error_watch chỉ đổi knownCodes')
    })

    await check('tín hiệu khối trả mã FB62 thẳng ra đúng FB62', async () => {
      const signal = { kind: 'block', code: V.FB62.code, errorCode: V.FB62.code, message: V.FB62.title }
      const { rows } = await db.query(`SELECT error_code FROM public.aka_agent_engine_classify_signal('facebook', $1, 'before_send', $2::jsonb)`,
        [V.ACTION, JSON.stringify(signal)])
      assert.equal(rows[0].error_code, V.FB62.code)
    })

    await check('apply lần hai bị từ chối (khối đã khác bản V795)', async () => { await rejects(db, V.migration, /V797: khối 2885 khác bản V795/) })

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261215999999', '${V.NAME}')`)
    await db.query(V.rollback)
    const restored = await dump(db)
    await check('bản gỡ: khối, bước, engine.error_watch về đúng bản trước; FB62 và chính sách chỉ bị tắt; xoá dòng sổ', async () => {
      assert.deepEqual([restored.blocks, restored.steps, restored.signs, restored.watch], [before.blocks, before.steps, before.signs, before.watch])
      assert.deepEqual(restored.auto_error.slice(0, before.auto_error.length), before.auto_error)
      assert.deepEqual(restored.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.is_active]), [[V.FB62.code, false]])
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.is_active]), [[V.FB62.code, false]])
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V795.NEW_CODE)
      assert.equal((await db.query(`SELECT count(*)::int n FROM supabase_migrations.schema_migrations WHERE name = $1`, [V.NAME])).rows[0].n, 0)
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
      await rejects(db, V.rollback, /Gỡ V797: khối hoặc bước khác bản V797/)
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
  const { A, B, NAME, BASE } = T
  const C = { id: '100000000000003', name: 'Người Khác Hẳn' }
  const M = { ...B, middle: true }
  const S = { id: B.id, name: 'Khách Nhắn' }
  const PAGE_UID = '11111111111234'
  const RELOAD_URL = `${BASE}?asset_id=${PAGE_UID}`
  const steps = r => ({ error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads,
    searches: r.searches, picks: r.picks })
  const show = r => ({ ...steps(r), result: r.result, searchText: r.searchText, shots: r.shots, log: r.log })
  const fail = (label, old, now, error) => { throw new Error(`[${label}] ${error.message}\n${JSON.stringify({ old: show(old), now: show(now) })}`) }
  // V795 báo FB23 vì ô tìm kiếm không hiện gì sau lần tìm lại: ca V797 đổi (tải lại hộp thư).
  const stuckMiss = r => r.result?.reason === 'not_found' && !r.result.emptyList && r.result.searchRetry && !r.result.searchRetry.found
    && (Number(r.result.searchRetry.count) || 0) === 0 && r.result.searchRetry.noResultText !== true && r.result.searchRetry.ambiguous !== true
  const reloaded = r => r.navigations.includes(RELOAD_URL)
  const V779_CASES = [
    ['danh sách đã lọc trống', { emptyList: true }],
    ['danh sách chưa lọc, không đúng tên', { filterDelay: 'never', recent: [A.id, C.id] }],
    ['1 dòng Messenger + 1 dòng bình luận cùng tên', { sections: { messenger: 1, comments: 1 } }],
    ['chỉ 1 dòng bình luận', { sections: { messenger: 0, comments: 1 } }],
    ['2 dòng Messenger trùng tên', { sections: { messenger: 2, comments: 1 } }]
  ]
  const fb62 = (r, text) => {
    assert.equal(r.error, null, r.error)
    assert.equal(r.result?.reason, 'search_not_responding', JSON.stringify(r.result))
    assert.deepEqual([r.result.ok, r.result.evidenceSample, r.result.error], [false, true, V.FB62.title])
    const ar = r.result.actionResult
    assert.deepEqual([ar.actionCode, ar.statusCode, ar.errorCode, ar.operationState, ar.message, ar.data.reason],
      ['fb_message_page_inbox_customer', 'campaign_detail_failed', V.FB62.code, 'not_committed', V.FB62.title, 'search_not_responding'])
    assert.equal(r.result.searchReload.result, 'stuck')
    assert.deepEqual([r.typed, r.sent, r.rowClicks, r.picks], [[], [], 0, []], 'không bấm, không nhập, không gửi')
    assert.deepEqual(r.navigations, [RELOAD_URL], 'tải lại hộp thư đúng một lần')
    assert.equal(r.searchText, text, 'giữ ô tìm kiếm cho ảnh')
  }
  const notFound = (r, answer) => {
    assert.equal(r.error, null, r.error)
    assert.equal(r.result?.reason, 'not_found', JSON.stringify(r.result))
    assert.equal(r.result.actionResult, undefined)
    assert.deepEqual([r.typed, r.sent], [[], []])
    if (answer) assert.deepEqual([r.result.searchReload.result, r.navigations], [answer, [RELOAD_URL]])
  }
  const stuckLoads = (...after) => [{ search: ['blank', 'blank'] }, ...after]
  try {
    const tab = await T.openTab(browser)
    // Mọi ca cũ: như V795; riêng ca V795 báo FB23 vì ô không hiện gì thì V797 tải lại hộp thư (cùng kiểu trả lời nên vẫn không hiện → FB62).
    let changedCases = 0
    for (const [label, scenario] of [...T.CASES, ...V779_CASES]) {
      const old = await T.run(tab, V795.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        // Kể cả lần tìm lại bị lỗi trang (trang hỏng): tải lại hộp thư, vẫn hỏng thì FB62 (khách về hàng đợi), không đóng khách.
        if (stuckMiss(old)) {
          changedCases++
          assert.ok(reloaded(now), 'phải tải lại hộp thư')
          assert.deepEqual([now.typed.length, now.sent.length].every(n => n <= 1), true)
          if (now.result?.reason === 'search_not_responding') assert.deepEqual([now.typed, now.sent], [[], []])
          else if (now.result?.ok === true) assert.deepEqual(now.sent, [`send:${B.id}`])
          else assert.ok(/huỷ|Aborted|not_found/.test(now.error || now.result?.reason || ''), JSON.stringify(now.result || now.error))
          continue
        }
        // Huỷ lúc chụp ảnh lượt không tìm thấy: V797 tải lại hộp thư trước khi chụp, rồi cũng thoát vì huỷ, không nhập, không gửi.
        if (reloaded(now) && old.result === null && /Aborted|huỷ/.test(old.error || '') && scenario.capture === 'abort') {
          changedCases++
          assert.deepEqual([now.error, now.typed, now.sent, now.shots], [old.error, [], [], old.shots])
          continue
        }
        const { searchReload, ...rest } = now.result || {}
        assert.equal(searchReload, undefined, 'không tải lại khi Facebook đã trả lời')
        assert.deepEqual(now.result ? rest : now.result, old.result, 'kết quả như V795')
        assert.deepEqual(steps(now), steps(old), 'nhập, gửi, bấm dòng, mở lại, đọc tên như V795')
        assert.deepEqual([now.searchText, now.shots], [old.searchText, old.shots])
      } catch (error) { fail(label, old, now, error) }
    }
    assert.ok(changedCases >= 3, 'có ca V773 ô tìm kiếm không hiện gì: ' + changedCases)
    passed++
    console.log(`PASS Chromium: ${T.CASES.length} ca V773 + ${V779_CASES.length} ca V779 / V795 như V795 (${changedCases} ca ô không hiện gì thì tải lại hộp thư)`)

    const short = 'Khách Nhắn'
    // [tên, kịch bản, kiểm(V795, V797)]
    const CASES = [
      ['kẹt rồi tải lại thì tìm ra: gửi được (V795 đóng khách FB23)', { loads: stuckLoads({}) }, (old, now) => {
        assert.ok(stuckMiss(old), 'V795 FB23')
        T.sentTo(B)(now)
        assert.deepEqual(now.navigations, [RELOAD_URL])
        assert.ok(now.log.includes('log:Ô tìm kiếm inbox page không hiện kết quả; đang tải lại hộp thư'))
        assert.equal(now.result.searchReload.result, 'found')
      }],
      ['tên có tên đệm, kẹt rồi tải lại: tìm bằng chữ đầu + chữ cuối, gửi được', { people: [A, M, C], loads: stuckLoads({}) }, (old, now) => {
        T.sentTo(B)(now)
        assert.deepEqual([now.result.searchRetry.kind, now.result.searchReload.result], ['short', 'found'])
      }],
      ['tải lại xong kết quả hiện chậm 5,5 giây: vẫn tìm ra', { loads: stuckLoads({ search: ['late'] }) }, (old, now) => {
        T.sentTo(B)(now)
        assert.ok(now.result.searchReload.reads >= 2, JSON.stringify(now.result.searchReload))
      }],
      ['tên 2 chữ, kẹt rồi tải lại thì ra', { name: S.name, people: [A, S, C], loads: stuckLoads({}) }, (old, now) => {
        assert.ok(stuckMiss(old))
        T.sentTo(B)(now)
        assert.equal(now.result.searchRetry.kind, 'same')
      }],
      ['tải lại vẫn không hiện gì: FB62, khách về hàng đợi (V795 FB23)', { loads: stuckLoads({ search: ['blank'] }) }, (old, now) => {
        assert.ok(stuckMiss(old))
        fb62(now, short)
        assert.equal(now.result.searchReload.reads, 3)
      }],
      ['tải lại vẫn không hiện gì, Desktop tự chụp', { loads: stuckLoads({ search: ['blank'] }), capture: true }, (old, now) => {
        fb62(now, short)
        assert.deepEqual(now.shots, [short], 'chụp lúc ô tìm kiếm còn tên khách')
      }],
      ['tên 2 chữ, tải lại vẫn không hiện gì: FB62', { name: S.name, people: [A, S, C], loads: stuckLoads({ search: ['blank'] }) }, (old, now) => fb62(now, S.name)],
      ['tải lại xong Facebook báo không có kết quả: FB23 như trước', { loads: stuckLoads({ search: ['none'] }) }, (old, now) => notFound(now, 'answered')],
      ['tải lại xong chỉ ra người khác: FB23 như trước', { loads: stuckLoads({ search: ['others'] }) }, (old, now) => {
        notFound(now, 'answered')
        assert.ok(now.result.searchReload.count > 0)
      }],
      ['tìm lại chỉ ra người khác: không tải lại', { search: ['blank', 'others'] }, (old, now) => {
        notFound(now)
        assert.ok(now.result.searchRetry.count > 0)
        assert.deepEqual([now.navigations, now.result.searchReload], [[], undefined])
      }],
      ['Facebook báo không có kết quả ngay: không tải lại', { search: ['none'] }, (old, now) => {
        notFound(now)
        assert.deepEqual([now.navigations, now.result.searchReload], [[], undefined])
      }],
      ['tên 2 chữ, Facebook báo không có kết quả ngay: không tìm lại, không tải lại', { name: S.name, people: [A, S, C], search: ['none'] }, (old, now) => {
        notFound(now)
        assert.deepEqual([now.navigations, now.result.searchRetry, now.result.searchReload], [[], undefined, undefined])
      }],
      ['lỗi mạng khi tải lại: ném lỗi mạng (luật lỗi mạng), không FB62', { loads: stuckLoads({}), nav: { fail: true } }, (old, now) => {
        assert.match(now.error || '', /ERR_INTERNET_DISCONNECTED/)
        assert.deepEqual([now.typed, now.sent], [[], []])
      }],
      ['huỷ lúc tải lại: thoát ngay, không chụp', { loads: stuckLoads({}), abortOnNavigate: true, capture: true }, (old, now) => {
        assert.match(now.error || '', /huỷ|Aborted/)
        assert.deepEqual([now.typed, now.sent, now.shots], [[], [], []])
      }],
      ['gửi được ngay: không tải lại', {}, (old, now) => {
        T.sentTo(B)(now)
        assert.deepEqual(now.navigations, [])
      }]
    ]
    for (const [label, scenario, fn] of CASES) {
      const old = await T.run(tab, V795.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try { await fn(old, now, scenario) } catch (error) { fail(label, old, now, error) }
      passed++
      console.log('PASS', label)
    }

    const MUTATIONS = [
      ['không tải lại', "      await page.navigate(inboxBaseUrl + '?asset_id=' + encodeURIComponent(inboxPageUid))\n", ''],
      ['tải lại cả khi Facebook báo không có kết quả', '\n      && searchResult.noResultText !== true && searchResult.ambiguous !== true) {', ') {'],
      ['tải lại cả khi có kết quả khác tên', '(Number(searchResult.count) || 0) === 0', 'true'],
      ['vẫn kẹt thì đóng khách như FB23', "    if (reload.result === 'stuck') {", '    if (false) {'],
      ['không giữ ô tìm kiếm cho ảnh', '      searchNeedsCleanup = false\n      const stuckMessage', '      const stuckMessage'],
      ['đọc một lần sau khi tải lại', 'for (let read = 0; read < 3; read++)', 'for (let read = 0; read < 1; read++)'],
      ['tìm bằng cả tên sau khi tải lại', "    const reloadText = searchExtra.searchRetry.kind === 'short' ? nameWords[0] + ' ' + nameWords[nameWords.length - 1] : customerName",
        '    const reloadText = customerName'],
      ['đổi lỗi mạng thành FB62', "      if (/ERR_[A-Z_]+ \\(-\\d+\\)/.test(String((error && error.message) || error))) throw error\n", ''],
      ['trả mã đã gửi (không về hàng đợi)', "operationState: 'not_committed', message: stuckMessage", "operationState: 'committed', message: stuckMessage"],
      ['sai mã', `errorCode: '${V.FB62.code}'`, "errorCode: 'err_fb_page_inbox_customer_not_found'"]
    ]
    for (const [label, from, to] of MUTATIONS) {
      assert.equal(V.NEW_CODE.split(from).length, 2, label)
      const code = V.NEW_CODE.replace(from, () => to)
      let caught = null
      for (const [name, scenario, fn] of CASES) {
        const old = await T.run(tab, V795.NEW_CODE, scenario)
        const now = await T.run(tab, code, scenario)
        try { await fn(old, now, scenario) } catch { caught = name; break }
      }
      assert.ok(caught, 'không ca nào bắt được bản hỏng: ' + label)
      passed++
      console.log(`PASS bắt được bản hỏng "${label}" ← ${caught}`)
    }
  } finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 5000))]) }
}

;(async () => {
  if (!only || only === 'sql') await sqlPart()
  if (only !== 'sql') await chromiumPart()
  console.log(`${passed} đạt, ${failed} hỏng. V797 migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5}`)
  process.exit(failed ? 1 : 0)
})().catch(error => { console.error(error); process.exit(1) })
