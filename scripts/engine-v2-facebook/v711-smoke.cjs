#!/usr/bin/env node
// Kiểm V711 (đăng bài nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm; không phải thì mã mới FB57; anh chốt 03/12/2026), không chạm DB thật:
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v711-smoke.cjs     (V711_ONLY=code|sql chạy một phần)
// 1. Code block 2844: chạy nguyên code (bản đang chạy và bản V711) trong sandbox như BlockExecutor, page giả trả địa chỉ trang theo kịch bản
//    (trang nhóm ngay, trang nhóm tới chậm, trang cảnh báo bảo mật, trang chủ, trang xác minh, /groups/feed, đăng trang cá nhân…), đồng hồ ảo.
// 2. PostgreSQL 17 cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591, V597) → block 2844 đúng bản production; chạy nguyên
//    văn migration: chỉ block 2844 / bước 1 / mã FB57 / một chính sách đổi, FB57 ra đúng chính sách gộp của FB49, tín hiệu ra FB57, không apply lại
//    được, bản gỡ trả về như cũ.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const V = require('../build-v711-sql.cjs')

const ONLY = process.env.V711_ONLY || ''
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

// ---------------------------------------------------------------- 1. Code block 2844 trong sandbox
// urls: địa chỉ trang lần lượt trả về mỗi lần block đọc (lần cuối giữ nguyên). Ghi lại mọi thao tác trên trang để biết block có bấm ô đăng bài không.
async function runBlock(code, { urls, actionCode = 'fb_post_group', composerFound = true }) {
  const ops = []
  let reads = 0
  let clock = 0
  const page = {
    getURL() { const u = urls[Math.min(reads, urls.length - 1)]; reads++; return u },
    async waitForSelector(selector) { ops.push(['wait', selector]); if (!composerFound) throw new Error(`waitForSelector timeout: ${selector}`) },
    async click(selector) { ops.push(['click', selector]) }
  }
  const helpers = {
    async element(name) { return `//*[@data-el='${name}']` },
    async sleep(ms) { clock += ms }
  }
  const sandbox = vm.createContext({ input: { composerActionCode: actionCode }, vars: { inputDataId: 777 }, page, helpers, signal: { aborted: false },
    Promise, JSON, Math, Date, RegExp, Array, Object, String, Number, Boolean, Map, Set, Symbol, Error, URL, URLSearchParams })
  const output = await vm.runInContext(`(async () => {\n${code}\n})()`, sandbox, { timeout: 5000 })
  return { output: JSON.parse(JSON.stringify(output)), ops, waitedMs: clock, clickedComposer: ops.some(o => o[0] === 'click') }
}

const G = 'https://www.facebook.com/groups/123456789012345'
const HOME = 'https://www.facebook.com/'
const HACKED = 'https://www.facebook.com/hacked-protection/details/?ids=1643387069950352%2C29348240568173475&iss=1'

async function codeChecks() {
  await check('bộ sinh: file migration / bản gỡ khớp, code mới chỉ thêm đoạn kiểm trang nhóm, gỡ đoạn đó ra đúng code đang chạy', async () => {
    const { execFileSync } = require('node:child_process')
    execFileSync(process.execPath, [require.resolve('../build-v711-sql.cjs'), '--check'], { stdio: 'pipe' })
    assert.equal(V.NEW_CODE.replace(V.EDITS[0].to, V.EDITS[0].from), V.LIVE.block.code)
    assert.equal(V.NEW_CODE.split("input.composerActionCode === 'fb_post_group'").length, 2)
    assert.ok(!V.migration.includes('\r') && !V.rollback.includes('\r'))
  })

  await check('trang nhóm ngay: V711 không chờ, bấm ô đăng bài như bản đang chạy', async () => {
    for (const url of [G, `${G}/`, `${G}?ref=bookmarks`, 'https://www.facebook.com/groups/congdongcudan.starlake/', 'https://web.facebook.com/groups/abc',
      'https://m.facebook.com/groups/123']) {
      const now = await runBlock(V.LIVE.block.code, { urls: [url] })
      const v711 = await runBlock(V.NEW_CODE, { urls: [url] })
      assert.deepEqual(v711.output, { opened: true }, url)
      assert.deepEqual(v711.ops, now.ops, url)
      assert.equal(v711.waitedMs, now.waitedMs, url)
    }
  })

  await check('trang chủ rồi mới tới trang nhóm (6 lượt thật 03/12: nav ghi trang chủ mà bài lên đúng nhóm): V711 chờ rồi đăng bình thường', async () => {
    const r = await runBlock(V.NEW_CODE, { urls: [HOME, HOME, HOME, G] })
    assert.deepEqual(r.output, { opened: true })
    assert.equal(r.clickedComposer, true)
    assert.equal(r.waitedMs - (await runBlock(V.NEW_CODE, { urls: [G] })).waitedMs, 1500)
  })

  await check('trang cảnh báo bảo mật (lượt 8037338): bản đang chạy bấm ô đăng bài (đăng lên trang cá nhân), V711 trả FB57, không bấm gì', async () => {
    const now = await runBlock(V.LIVE.block.code, { urls: [HACKED] })
    assert.equal(now.clickedComposer, true)
    assert.deepEqual(now.output, { opened: true })
    const r = await runBlock(V.NEW_CODE, { urls: [HACKED] })
    assert.equal(r.clickedComposer, false)
    assert.deepEqual(r.ops, [])
    assert.equal(r.waitedMs, 10000)
    assert.deepEqual(r.output, { opened: false, actionResult: {
      actionCode: 'fb_post_group', statusCode: 'campaign_detail_error', errorCode: V.FB57.code, inputDataId: 777, operationState: 'not_committed',
      message: V.FB57.title, data: { currentPath: '/hacked-protection/details/', stage: 'group_page_check', source: 'fb_open_composer' } } })
  })

  await check('trang khác (trang chủ, trang cá nhân, xác minh, đăng nhập, /groups/feed, trang lạ, địa chỉ rỗng): V711 trả FB57, không bấm', async () => {
    for (const url of [HOME, 'https://www.facebook.com/hoanglinh071', 'https://www.facebook.com/checkpoint/828281030927956/',
      'https://www.facebook.com/login/?next=x', 'https://www.facebook.com/groups/feed/', 'https://www.facebook.com/groups/discover',
      'https://www.facebook.com/groups/', 'https://evil.example/groups/123', 'about:blank', '']) {
      const r = await runBlock(V.NEW_CODE, { urls: [url] })
      assert.equal(r.clickedComposer, false, url)
      assert.equal(r.output.opened, false, url)
      assert.equal(r.output.actionResult.errorCode, V.FB57.code, url)
    }
  })

  await check('đăng trang cá nhân (workflow 328) không đổi: trang cá nhân vẫn mở ô đăng bài, không chờ', async () => {
    const url = 'https://www.facebook.com/hoanglinh071'
    const now = await runBlock(V.LIVE.block.code, { urls: [url], actionCode: 'fb_post_my_profile' })
    const r = await runBlock(V.NEW_CODE, { urls: [url], actionCode: 'fb_post_my_profile' })
    assert.deepEqual(r, now)
  })

  await check('trang nhóm mà không thấy ô đăng bài: vẫn FB40 như bản đang chạy', async () => {
    const now = await runBlock(V.LIVE.block.code, { urls: [G], composerFound: false })
    const r = await runBlock(V.NEW_CODE, { urls: [G], composerFound: false })
    assert.deepEqual(r.output, now.output)
    assert.equal(r.output.actionResult.errorCode, 'err_fb_group_composer_editor_not_found')
  })
}

// ---------------------------------------------------------------- 2. SQL trên PostgreSQL 17
async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
  const MIGRATION = readMigration(`${V.NAME}.sql`)
  const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
  const cluster = startCluster({ port: Number(process.env.ENGINE_FB_V711_PORT || 55711), label: 'aka-fb-v711-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const rejects = async (sql, pattern) => {
    try { await db.query(sql) } catch (error) {
      await db.query('ROLLBACK').catch(() => undefined)
      assert.match(String(error.message), pattern)
      return
    }
    assert.fail('câu lệnh phải bị từ chối')
  }
  const dump = async () => {
    const q = async sql => (await db.query(sql)).rows.map(r => r.row)
    return {
      blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
      steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
      auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
      auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)
    }
  }
  const resolve = async (code, phase) => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, $3, 'desktop', $4)
    - 'policy_ids' - 'revisions' AS p`, [code, V.ACTION, V.CAMPAIGN_ACTION, phase])).rows[0].p
  const classify = async sig => (await db.query(`SELECT c.error_code FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', $1::jsonb) c`,
    [JSON.stringify(sig)])).rows[0]?.error_code ?? null
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    // DB thử chưa có block mở ô đăng bài: thêm đúng bản production đọc 03/12 (bộ cũ 27 và bản "[engine]" 2844 cùng code, sổ chép, dòng danh mục bước).
    const live = V.LIVE
    await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $3, 'facebook'), ($4, $5, $3, 'facebook')`,
      [V.BLOCK.sourceId, live.sourceBlock.name, live.block.code, V.BLOCK.id, V.BLOCK.name])
    await db.query(`INSERT INTO public.auto_engine_block_copies (engine_block_id, source_block_id, source_md5_at_copy, engine_md5_at_copy) VALUES ($1, $2, $3, $3)`,
      [V.BLOCK.id, V.BLOCK.sourceId, V.BLOCK.oldMd5])
    const s = live.step
    await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, step_kind, action_code, commit_level, send_ops, result_mode, reviewed_code_md5, note)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [s.id, s.block_id, s.step_kind, s.action_code, s.commit_level, JSON.stringify(s.send_ops), s.result_mode, s.reviewed_code_md5, s.note])

    await check('DB thử khớp production đọc 03/12: block 2844, bộ cũ 27, bước 1, chính sách gộp FB49 ở đăng nhóm', async () => {
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.LIVE.block.code)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.sourceId])).rows[0].m, V.BLOCK.sourceMd5)
      const step = (await db.query(`SELECT reviewed_code_md5, commit_level FROM public.auto_engine_block_steps WHERE id = $1`, [V.STEP.id])).rows[0]
      assert.deepEqual(step, { reviewed_code_md5: V.BLOCK.oldMd5, commit_level: V.STEP.commitLevel })
      for (const phase of V.PHASES) assert.deepEqual(await resolve(V.FB49.code, phase), V.LIVE.resolvedFb49[phase], phase)
    })

    const before = await dump()
    const fb57Before = await classify(V.SIGNAL)
    await check('bản gỡ từ chối khi V711 chưa apply', async () => { await rejects(ROLLBACK, /Gỡ V711: block 2844 khác bản V711/) })

    await db.query(MIGRATION)
    const after = await dump()
    await check('apply: chỉ đổi block 2844 và bước 1, thêm mã FB57 và một chính sách; bộ cũ 27 và mọi dòng khác giữ nguyên', async () => {
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(s => s.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual(after.steps.filter(s => s.id !== V.STEP.id), before.steps.filter(s => s.id !== V.STEP.id))
      assert.deepEqual(after.auto_error.slice(0, before.auto_error.length), before.auto_error)
      assert.deepEqual(after.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.public_code, e.error_class, e.customer_title,
        e.customer_help, e.counts_toward_limit, e.counts_toward_bad_target, e.is_active]),
      [[V.FB57.code, 'FB57', 'transient', V.FB57.title, V.FB57.help, false, false, true]])
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(after.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.action_code, p.source, p.is_active]),
        [[V.FB57.code, V.ACTION, V.SOURCE, true]])
    })

    await check('chính sách FB57 (mọi pha) = FB49: data về hàng đợi, ghi thất bại, không tính lượt, cộng chuỗi, chiến dịch chạy tiếp', async () => {
      for (const phase of V.PHASES) {
        const p = await resolve(V.FB57.code, phase)
        assert.deepEqual(p, await resolve(V.FB49.code, phase), phase)
        assert.deepEqual({ target_effect: p.target_effect, detail_status_id: p.detail_status_id, quota_effect: p.quota_effect,
          target_streak_effect: p.target_streak_effect, campaign_effect: p.campaign_effect, account_effect: p.account_effect, run_effect: p.run_effect },
        { target_effect: 'requeue', detail_status_id: 21, quota_effect: 'no_count', target_streak_effect: 'increment', campaign_effect: 'none',
          account_effect: 'none', run_effect: 'continue' }, phase)
      }
    })

    await check('tín hiệu block trả FB57 ra FB57 (trước V711 mã chưa có)', async () => {
      assert.notEqual(fb57Before, V.FB57.code)
      assert.equal(await classify(V.SIGNAL), V.FB57.code)
    })

    await check('apply lần hai bị từ chối; sổ migration có V711 cũng bị từ chối', async () => {
      await rejects(MIGRATION, /V711: block 2844 khác bản đã đọc/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203999997', '${V.NAME}')`)
      await rejects(MIGRATION, /V711: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261203999997'`)
    })

    await db.query(ROLLBACK)
    const restored = await dump()
    await check('bản gỡ: block và bước về bản trước; mã FB57 và chính sách nguồn v711 tắt, không xoá; apply lại được sau khi gỡ thì bị chặn vì mã đã có', async () => {
      for (const key of ['blocks', 'steps']) assert.deepEqual(restored[key], before[key], key)
      assert.deepEqual(restored.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.is_active]), [[V.FB57.code, false]])
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.is_active]), [[V.FB57.code, false]])
      await rejects(MIGRATION, /V711: đã có mã FB57/)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

async function main() {
  if (!ONLY || ONLY === 'code') await codeChecks()
  if (!ONLY || ONLY === 'sql') await sqlChecks()
  console.log(`\n${passed} nhóm kiểm tra đạt${failed ? `, ${failed} hỏng` : ''}`)
  if (failed) process.exitCode = 1
}
main().catch(error => { console.error(error); process.exitCode = 1 })
