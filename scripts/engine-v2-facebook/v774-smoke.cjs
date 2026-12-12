#!/usr/bin/env node
// Kiểm V774 (anh chốt 12/12/2026): hộp thư Page không thấy ô nhập tin mà khung hội thoại hiện "Đã xảy ra lỗi khi tải trải nghiệm của bạn" thì ra
// FB60 (như FB26) thay FB46. Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591) cộng khối 2885 bản V773, dòng dấu hiệu và
//    engine.error_watch đọc 12/12; chạy nguyên văn migration rồi so mọi quyết định chính sách trước / sau (chỉ FB60 mới), FB60 ở hộp thư Page
//    ra y như FB26 trừ câu, bản gỡ trả về như cũ, không apply lại được.
// B. Chromium: nguyên code khối 2885 (V773 và V774) trên hộp thư giả của bài kiểm V773: mọi ca V773 vẫn đạt với V774; khung hội thoại thay bằng
//    chữ lỗi Facebook (chép từ DOM thật yêu cầu chẩn đoán 109) ra câu FB60, câu đi qua đúng bộ nhận dấu hiệu của Desktop (errorSigns.ts).
// C. DOM thật (tuỳ chọn, ngoài repo): V774_REAL_DOMS=<thư mục .html> thì element mới phải khớp đúng một chỗ ở mỗi DOM, không ô nhập tin nào khớp.
// D. Cố tình làm hỏng chốt mới: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v774-smoke.cjs        (V774_ONLY=sql | chromium)
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, readMigration, ROOT } = require('./fixture.cjs')
const V773 = require('../build-v773-sql.cjs')
const V = require('../build-v774-sql.cjs')

const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V774_ONLY || ''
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
  const cluster = startCluster({ port: Number(process.env.V774_TEST_PORT || 55774), label: 'aka-v774-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    // Phần production sau V591 mà V774 đọc: khối 2885 bản V773, dòng dấu hiệu và engine.error_watch đọc 12/12.
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V773.NEW_CODE, V.BLOCK.id])
    await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = $2`, [V773.NEW_MD5, V.STEP.id])
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [LIVE.signs.value])
    await db.query(`DELETE FROM public.auto_system_settings WHERE key = 'engine.error_watch'`)
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES ('engine.error_watch', $1)`, [LIVE.errorWatch])

    const before = await dump(db)
    const gridBefore = await policyGrid(db)
    await check('bản gỡ từ chối khi V774 chưa apply', async () => { await rejects(db, V.rollback, /Gỡ V774: khối 2885 khác bản V774/) })
    await check('preflight từ chối khi khối 2885 không phải bản V773', async () => {
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [V.BLOCK.id])
      try { await rejects(db, V.migration, /V774: khối 2885 khác bản V773/) } finally {
        await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V773.NEW_CODE, V.BLOCK.id])
      }
    })

    await db.query(V.migration)
    const after = await dump(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ có thêm quyết định của mã FB60, mọi quyết định khác giữ nguyên', async () => {
      const changed = []
      for (const [key, p] of gridAfter) {
        if (!gridBefore.has(key)) { changed.push(key); continue }
        if (JSON.stringify(p) !== JSON.stringify(gridBefore.get(key))) changed.push(key)
      }
      const expected = FB_ACTIONS.flatMap(([a]) => PHASES.map(ph => `${V.FB60.code}|${a}|${ph}`))
      assert.deepEqual(changed.sort(), expected.sort())
    })

    await check('apply: FB60 ở hộp thư Page ra y như FB26 (trừ câu): thất bại, đóng data, không tính lượt, không cộng chuỗi, chạy tiếp', async () => {
      const strip = p => { const { log_template, campaign_note_template, ...rest } = p; return rest }
      for (const ph of PHASES) {
        const p60 = gridAfter.get(`${V.FB60.code}|${V.ACTION}|${ph}`)
        const p26 = gridAfter.get(`${V.FB26.code}|${V.ACTION}|${ph}`)
        assert.deepEqual(strip(p60), strip(p26), ph)
        assert.equal(p60.target_effect, 'complete'); assert.equal(p60.target_streak_effect, 'ignore'); assert.equal(p60.campaign_effect, 'none')
        assert.equal(p60.quota_effect, 'no_count'); assert.equal(String(p60.detail_status_id), '21'); assert.equal(p60.run_effect, 'continue')
        assert.equal(p60.log_template, V.FB60.title)
        assert.equal(p60.campaign_note_template, `${V.FB60.title} (FB60).`)
      }
    })

    await check('apply: dữ liệu đổi đúng chỗ (1 element, khối 2885, bước 20, dấu hiệu, mã FB60, 1 chính sách, knownCodes)', async () => {
      assert.deepEqual(after.auto_elements.filter(e => !before.auto_elements.some(b => b.name === e.name)), [{ name: V.ELEMENT.name, xpath: V.ELEMENT.xpath }])
      assert.equal(after.auto_elements.length, before.auto_elements.length + 1)
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal(after.blocks.find(b => b.id === V.BLOCK.id).md5, V.NEW_MD5)
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(s => s.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.equal(after.signs[0].value, V.SIGNS_AFTER_JSON)
      const newErrors = after.auto_error.filter(e => !before.auto_error.some(b => b.id === e.id))
      assert.deepEqual(newErrors.map(e => [e.error_code, e.public_code, e.customer_title, e.customer_help, e.error_class, e.is_active]),
        [[V.FB60.code, 'FB60', V.FB60.title, null, 'target_permanent', true]])
      assert.deepEqual(after.auto_error.filter(e => before.auto_error.some(b => b.id === e.id)), before.auto_error, 'mã cũ không đổi')
      assert.equal(after.auto_outcome_policies.length, before.auto_outcome_policies.length + 1)
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      const known = JSON.parse(after.watch[0].value).knownCodes
      assert.deepEqual(known, [...JSON.parse(LIVE.errorWatch).knownCodes, V.FB60.code])
      const { knownCodes: a, ...restAfter } = JSON.parse(after.watch[0].value)
      const { knownCodes: b, ...restBefore } = JSON.parse(before.watch[0].value)
      assert.deepEqual(restAfter, restBefore, 'engine.error_watch chỉ đổi knownCodes')
    })

    await check('apply lần hai bị từ chối (khối đã khác bản V773), sổ migration có V774 cũng bị từ chối', async () => {
      await rejects(db, V.migration, /V774: khối 2885 khác bản V773/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261212999999', '${V.NAME}')`)
      await rejects(db, V.migration, /V774: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261212999999'`)
    })

    await db.query(V.rollback)
    const restored = await dump(db)
    await check('bản gỡ: khối, bước, dấu hiệu, engine.error_watch, element về đúng bản trước; FB60 và chính sách chỉ bị tắt', async () => {
      assert.deepEqual(restored.blocks, before.blocks)
      assert.deepEqual(restored.steps, before.steps)
      assert.deepEqual(restored.signs, before.signs)
      assert.deepEqual(restored.watch, before.watch, 'engine.error_watch về đúng từng ký tự')
      assert.deepEqual(restored.auto_elements, before.auto_elements)
      assert.deepEqual(restored.auto_error.filter(e => before.auto_error.some(b => b.id === e.id)), before.auto_error)
      assert.deepEqual(restored.auto_error.filter(e => !before.auto_error.some(b => b.id === e.id)).map(e => [e.error_code, e.is_active]), [[V.FB60.code, false]])
      const extra = restored.auto_outcome_policies.slice(before.auto_outcome_policies.length)
      assert.deepEqual(extra.map(p => [p.error_code, p.is_active]), [[V.FB60.code, false]])
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V773.NEW_CODE)
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- B. Chromium
// Khung hội thoại lúc lỗi, chép từ DOM thật (yêu cầu chẩn đoán 109, 12/12/2026; bỏ class và ảnh, không có dữ liệu khách).
const LOAD_ERROR_DETAIL = '<div style="height: 100%;"><div><i alt="" data-visualcompletion="css-img" class="img"></i>'
  + '<div aria-level="2" role="heading">Đã xảy ra lỗi.</div><span>Đã xảy ra lỗi khi tải trải nghiệm của bạn. Vui lòng thử lại sau.</span></div></div>'
const DETAILS = {
  loadError: LOAD_ERROR_DETAIL,
  // Cùng chữ nhưng là tin nhắn (không có tiêu đề role=heading): không được nhận nhầm.
  bubble: '<div><div><span>Đã xảy ra lỗi.</span><span>Đã xảy ra lỗi khi tải trải nghiệm của bạn. Vui lòng thử lại sau.</span></div></div>',
  // Như bài kiểm V591 (HTML thật trên trang Page của anh 20/11 và ảnh lỗi tổ chức 441).
  cannot: '<div class="x2b8uid x9orja2"><span class="x1vvvo52">Bạn không thể gửi tin nhắn cho người này nữa. </span><a data-interactable="|click|">Tìm hiểu thêm</a></div>',
  identity: '<div class="x2b8uid x9orja2"><span class="x1vvvo52">Hãy xác nhận danh tính để gửi tin nhắn. Một số hành động đã bị hạn chế do có hoạt động bất thường. </span><a>Cách xác nhận</a></div>',
  none: ''
}
const FB46_MESSAGE = 'Không tìm thấy ô để nhập tin nhắn'
const NOTICE_CASES = [
  // [tên, khung hội thoại, câu V773 ném, câu V774 ném, mã sau V774]
  ['khung hội thoại "Đã xảy ra lỗi khi tải trải nghiệm" → FB60 (V773: FB46)', 'loadError', FB46_MESSAGE, V.LOAD_ERROR_MESSAGE, V.FB60.code],
  ['cùng chữ nhưng không có tiêu đề (tin nhắn) → vẫn FB46', 'bubble', FB46_MESSAGE, FB46_MESSAGE, V.FB46.code],
  ['FB26 như cũ', 'cannot', V.FB26.title, V.FB26.title, V.FB26.code],
  ['FB47 như cũ', 'identity', 'Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin', 'Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin', V.FB47.code],
  ['không có ô nhập tin, không chữ nào → vẫn FB46', 'none', FB46_MESSAGE, FB46_MESSAGE, V.FB46.code]
]

function loadErrorSigns() {
  const esbuild = require('esbuild')
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src/main/engineAdapters/facebook/errorSigns.ts')], bundle: true, platform: 'node',
    format: 'cjs', write: false, logLevel: 'silent' })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}

const MUTATIONS = [
  ['không dò chữ lỗi tải khung hội thoại', 'if (loadErrorNotice && loadErrorNotice.ok === true) {', 'if (false) {'],
  ['dò chữ lỗi bằng element khác', "selector: threadLoadErrorNoticeXpath }", 'selector: cannotSendNoticeXpath }'],
  ['ném câu FB46 thay câu FB60', `throw new Error('${V.LOAD_ERROR_MESSAGE}')`, `throw new Error('${FB46_MESSAGE}')`]
]

async function chromiumPart() {
  const T = require('./v773-smoke.cjs')
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  T.elements.set(V.ELEMENT.name, V.ELEMENT.xpath)
  for (const e of LIVE.elements) if (!T.elements.has(e.name)) T.elements.set(e.name, e.xpath)
  const signs = loadErrorSigns()
  const parsedAfter = signs.parseFacebookErrorSigns(V.SIGNS_AFTER_JSON)
  const parsedBefore = signs.parseFacebookErrorSigns(LIVE.signs.value)
  const pick = (parsed, message) => signs.pickFacebookErrorSign(parsed, { actionCode: V.ACTION, phase: 'in_flight', currentErrorCode: 'err_undefined' },
    { pageTexts: null, messages: [`Lỗi nhắn tin khách inbox page đến Khách Cần Nhắn: ${message}`, message] })?.code ?? null
  try {
    const tab = await T.openTab(browser)
    await check('dòng dấu hiệu sau V774: Desktop đọc được đủ, thêm đúng 1 dấu hiệu', async () => {
      assert.equal(parsedAfter.length, parsedBefore.length + 1)
      assert.deepEqual(parsedAfter.filter(s => !parsedBefore.some(b => b.code === s.code)).map(s => s.code), [V.FB60.code])
    })
    await check(`mọi ca của bài kiểm V773 (${T.CASES.length} ca) vẫn đạt với khối V774`, async () => {
      for (const item of T.CASES) await T.runCase(tab, V.NEW_CODE, item)
    })
    const runNotice = async (code, detail) => {
      const r = await T.run(tab, code, { detail: DETAILS[detail] })
      assert.deepEqual([r.typed, r.sent], [[], []], 'không được nhập hay gửi')
      assert.equal(r.check?.state, 'match', 'đã mở đúng khách trước khi tìm ô nhập tin')
      return r.error
    }
    for (const [label, detail, oldMessage, newMessage, code] of NOTICE_CASES) {
      await check(`hộp thư giả: ${label}`, async () => {
        assert.equal(await runNotice(V773.NEW_CODE, detail), oldMessage)
        assert.equal(await runNotice(V.NEW_CODE, detail), newMessage)
        assert.equal(pick(parsedAfter, newMessage), code)
        // Trước V774: câu của khối V773 ra mã như cũ; câu FB60 gặp dòng dấu hiệu cũ (lượt mở trước lúc áp dụng) thì không khớp, ra SYS99.
        assert.equal(pick(parsedBefore, oldMessage), code === V.FB60.code ? V.FB46.code : code)
        if (code === V.FB60.code) assert.equal(pick(parsedBefore, newMessage), null)
      })
    }
    let caught = 0
    for (const [label, from, to] of MUTATIONS) {
      await check(`làm hỏng bị bắt: ${label}`, async () => {
        assert.equal(V.NEW_CODE.split(from).length, 2, 'đoạn làm hỏng phải có đúng một chỗ')
        const code = V.NEW_CODE.replace(from, () => to)
        let bad = null
        for (const [name, detail, , newMessage] of NOTICE_CASES) {
          if (await runNotice(code, detail).catch(error => error.message) !== newMessage) { bad = name; break }
        }
        assert.ok(bad, 'không ca nào bắt được')
        caught++
      })
    }
    console.log(`  làm hỏng: ${caught} / ${MUTATIONS.length} bị bắt`)

    const dir = process.env.V774_REAL_DOMS
    if (dir) {
      await check('DOM thật: element mới khớp đúng một chỗ, không ô nhập tin / chữ FB26 / FB47 nào khớp; sửa chữ tiêu đề thì không khớp', async () => {
        const files = fs.readdirSync(dir).filter(f => f.endsWith('.html'))
        assert.ok(files.length > 0)
        const page = await browser.newPage()
        const names = ['FbPageInboxMessageInput', 'FbPageInboxMessengerReplyInput', 'FbPageInboxCannotSendNotice', 'FbPageInboxIdentityRequiredNotice']
        for (const f of files) {
          const html = fs.readFileSync(path.join(dir, f), 'utf8')
          for (const [variant, body, want] of [['thật', html, 1], ['sửa tiêu đề', html.replace('>Đã xảy ra lỗi.</div>', '>Có lỗi.</div>'), 0]]) {
            await page.setContent(body, { waitUntil: 'domcontentloaded' })
            const counts = await page.evaluate(list => list.map(x => document.evaluate(x, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength),
              [V.ELEMENT.xpath, ...names.map(n => T.elements.get(n))])
            assert.deepEqual(counts, [want, 0, 0, 0, 0], `${f.slice(0, 8)} ${variant}`)
          }
        }
        await page.close()
        console.log(`  ${files.length} DOM thật`)
      })
    }
  } finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 5000))]) }
}

;(async () => {
  if (!only || only === 'sql') await sqlPart()
  if (only !== 'sql') await chromiumPart()
  console.log(`\n${passed} đạt, ${failed} lỗi (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(failed ? 1 : 0)
})().catch(error => { console.error(error); process.exit(1) })
