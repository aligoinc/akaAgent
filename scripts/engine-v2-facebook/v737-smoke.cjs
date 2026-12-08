#!/usr/bin/env node
// Kiểm V737 (đăng nhóm ra FB56 "bài có thể đã lên nhóm" thì nhóm chia sẻ kèm đóng "không rõ đã đăng" như FB30; câu UNK01 riêng cho Đăng bài; anh chốt
// 08/12/2026), không chạm DB thật:
//   CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/engine-v2-facebook/v737-smoke.cjs
// PostgreSQL 17 cục bộ: DB engine như production sau V735 (bootstrap + V556–V559, V563, V575, V591, V597, mã + chính sách V685, V673, V703, V735 nguyên
// văn); chạy nguyên văn migration: chỉ mã FB56 đổi lớp và thêm một dòng chính sách; chỉ FB56 (lớp) và UNK01 đăng nhóm (câu) đổi quyết định; không apply
// lại được; bản gỡ trả về như cũ.
// Bộ lập lịch Desktop thật (bài chính FB56 kèm nhóm chia sẻ, trước / sau V737): FB_DESKTOP_ONLY=V737 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs.
'use strict'
const assert = require('node:assert/strict')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
const V = require('../build-v737-sql.cjs')
const V685 = require('../build-v685-sql.cjs')
const V703 = require('../build-v703-sql.cjs')
const V735 = require('../build-v735-sql.cjs')

const PORT = Number(process.env.ENGINE_FB_V737_PORT || 55737)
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

async function dump(db) {
  const q = async sql => (await db.query(sql)).rows.map(r => r.row)
  return {
    blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
    auto_elements: await q(`SELECT jsonb_build_object('name', name, 'xpath', xpath) AS row FROM public.auto_elements ORDER BY name`),
    settings: await q(`SELECT jsonb_build_object('key', key, 'value', value) AS row FROM public.auto_system_settings ORDER BY key`),
    rules: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_outcome_signal_rules t ORDER BY id`),
    auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
    auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)
  }
}
const FB_ACTIONS = [['fb_post_group', 'facebook_group_post'], ['fb_comment', 'facebook_group_post'], ['fb_comment', 'facebook_comment_seeding'],
  ['fb_message_friend', 'facebook_message_friend'], ['fb_message_stranger', 'facebook_message_uid'], ['fb_message_page_inbox_customer', 'facebook_page_to_message'],
  ['fb_add_friend', 'facebook_add_friend'], ['fb_post_page', 'facebook_page_post'], ['fb_join_group', 'facebook_join_group'], ['fb_post_my_profile', 'facebook_timeline_post'],
  ['zalo_message_stranger', 'zalo_message_phone'], ['zalo_find_phone_user', 'zalo_message_phone']]
// Mọi mã × thao tác × pha, có và không có trạng thái kết quả gửi lên (21 = "thất bại", 22 = "lỗi").
async function policyGrid(db) {
  const codes = (await db.query(`SELECT error_code FROM public.auto_error WHERE is_active AND NOT is_delete ORDER BY error_code`)).rows.map(r => r.error_code)
  const combos = codes.flatMap(code => FB_ACTIONS.flatMap(([a, ca]) => V.PHASES.flatMap(ph => V.STATUSES.map(st => [code, st, a, ca, 'desktop', ph]))))
  const { rows } = await db.query(`SELECT c->>0 AS code, c->>1 AS st, c->>2 AS action, c->>3 AS ca, c->>5 AS phase,
      public.aka_agent_engine_resolve_policy(c->>0, (c->>1)::bigint, c->>2, c->>3, c->>4, c->>5) - 'policy_ids' - 'revisions' AS p
    FROM jsonb_array_elements($1::jsonb) c`, [JSON.stringify(combos)])
  return new Map(rows.map(r => [`${r.code}|${r.action}|${r.ca}|${r.st}|${r.phase}`, r.p]))
}
const resolve = async (db, code, phase, st = null, action = V.ACTION, campaignAction = V.CAMPAIGN_ACTION) =>
  (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, $2, $3, $4, 'desktop', $5) - 'revisions' AS p`,
    [code, st, action, campaignAction, phase])).rows[0].p
const simulate = async (db, signal, phase = 'after_send') => (await db.query(`SELECT public.aka_agent_engine_simulate_v1($1, 'desktop', $2) AS r`,
  [V.CAMPAIGN_ACTION, JSON.stringify({ ok: false, actionCode: V.ACTION, phase, statusCode: 'campaign_detail_failed', signal })])).rows[0].r
const FB56_SIGNAL = { kind: 'block', code: V.FB56.code, errorCode: V.FB56.code, message: `Đăng bài thất bại vào Nhóm 1: ${V.FB56.title}` }

async function main() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v737-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    // V685: mã FB55 / FB56 và chính sách đúng câu trong migration (phần block / element của V685 do V703 dựng lại bên dưới).
    await db.query(`BEGIN;\n${V685.CODES_POLICIES_SQL}\nCOMMIT;`)
    await db.query(readMigration('migration_v673_engine_facebook_group_post_frequency_early.sql'))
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

    await check('DB thử khớp production đọc 08/12: chính sách gộp FB56 và UNK01 ở đăng nhóm (mọi pha × trạng thái), lớp FB56 / UNK01 / FB30', async () => {
      for (const { phase, st, key } of V.KEYS) {
        const { policy_ids: _a, error_class: cls, ...p56 } = await resolve(db, V.FB56.code, phase, st)
        assert.deepEqual(p56, V.RES56[key], `FB56 ${key}`)
        assert.equal(cls, V.FB56.oldClass)
        const { policy_ids: _b, ...pu } = await resolve(db, V.UNK01.code, phase, st)
        assert.deepEqual(pu, V.RESUNK[key], `UNK01 ${key}`)
      }
      const cls = Object.fromEntries((await db.query(`SELECT error_code, error_class FROM public.auto_error WHERE error_code = ANY($1)`,
        [[V.FB56.code, V.UNK01.code, V.FB30.code]])).rows.map(r => [r.error_code, r.error_class]))
      assert.deepEqual(cls, { [V.FB56.code]: 'transient', [V.UNK01.code]: 'unknown_delivery', [V.FB30.code]: 'unknown_delivery' })
    })

    const before = await dump(db)
    const gridBefore = await policyGrid(db)
    const sim56Before = await simulate(db, FB56_SIGNAL)
    await check('bản gỡ từ chối khi V737 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V737: mã FB56 không ở lớp unknown_delivery/) })
    await check('trước V737: tín hiệu FB56 ở đăng nhóm ra FB56, lớp transient (report_v1 ghi "chưa giao" ⇒ nhóm chia sẻ kèm về hàng đợi)', async () => {
      assert.equal(sim56Before.errorCode, V.FB56.code)
      assert.equal(sim56Before.policy.error_class, 'transient')
    })

    await db.query(MIGRATION)
    const after = await dump(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ đổi lớp mã FB56 và thêm một dòng chính sách; block, bước, element, cài đặt, luật tín hiệu, mã khác giữ nguyên', async () => {
      for (const key of ['blocks', 'steps', 'auto_elements', 'settings', 'rules']) assert.deepEqual(after[key], before[key], key)
      assert.equal(after.auto_error.length, before.auto_error.length)
      for (let i = 0; i < before.auto_error.length; i++) {
        const b = before.auto_error[i]
        const a = after.auto_error[i]
        if (b.error_code === V.FB56.code) assert.deepEqual(a, { ...b, error_class: 'unknown_delivery' })
        else assert.deepEqual(a, b, b.error_code)
      }
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      const added = after.auto_outcome_policies.slice(before.auto_outcome_policies.length)
      assert.deepEqual(added.map(p => [p.error_code, p.error_class, p.action_code, p.campaign_action_id, p.runtime_target, p.status_id, p.log_template,
        p.detail_mode, p.detail_status_id, p.quota_effect, p.target_effect, p.target_streak_effect, p.campaign_effect, p.source, p.is_active]),
      [[V.UNK01.code, null, V.ACTION, null, null, null, V.SHARE_LOG, null, null, null, null, null, null, V.SOURCE, true]])
    })

    await check('chính sách: FB56 đăng nhóm chỉ đổi lớp; UNK01 đăng nhóm chỉ đổi câu; mọi mã × thao tác × trạng thái × pha khác giữ nguyên', async () => {
      assert.equal(gridAfter.size, gridBefore.size)
      const changed = { fb56: [], fb56Other: [], unk: [] }
      for (const [key, p] of gridAfter) {
        const b = gridBefore.get(key)
        if (JSON.stringify(p) === JSON.stringify(b)) continue
        const [code, action] = key.split('|')
        if (code === V.FB56.code && action === V.ACTION) {
          changed.fb56.push(key)
          const { error_class: ca, ...ra } = p
          const { error_class: cb, ...rb } = b
          assert.deepEqual(ra, rb, `${key}: chỉ được đổi lớp`)
          assert.deepEqual([cb, ca], ['transient', 'unknown_delivery'], key)
        } else if (code === V.FB56.code) {
          // FB56 chỉ ra ở đăng nhóm (dấu hiệu chỉ cho fb_post_group, không luật tín hiệu, không block nào trả mã này): thao tác khác không gặp mã này.
          changed.fb56Other.push(key)
        } else if (code === V.UNK01.code && action === V.ACTION) {
          changed.unk.push(key)
          const { log_template: la, ...ra } = p
          const { log_template: lb, ...rb } = b
          assert.deepEqual(ra, rb, `${key}: chỉ được đổi câu`)
          assert.deepEqual([lb, la], [undefined, V.SHARE_LOG], key)
        } else {
          assert.fail(`${key} không được đổi: ${JSON.stringify(b)} → ${JSON.stringify(p)}`)
        }
      }
      assert.equal(changed.fb56.length, V.PHASES.length * V.STATUSES.length * 1)
      assert.equal(changed.unk.length, V.PHASES.length * V.STATUSES.length)
      console.log(`  (FB56 ở thao tác khác đăng nhóm đổi theo lớp: ${changed.fb56Other.length} tổ hợp, mã không ra ở các thao tác đó)`)
    })

    await check('sau V737: tín hiệu FB56 vẫn ra FB56, lớp unknown_delivery (report_v1 ghi "không rõ đã giao"); bài chính giữ data đóng, tính lượt, cộng chuỗi', async () => {
      const sim = await simulate(db, FB56_SIGNAL)
      assert.equal(sim.errorCode, V.FB56.code)
      assert.equal(sim.publicCode, 'FB56')
      assert.equal(sim.policy.error_class, 'unknown_delivery')
      const { error_class: _a, policy_ids: _b, revisions: _c, ...a } = sim.policy
      const { error_class: _d, policy_ids: _e, revisions: _f, ...b } = sim56Before.policy
      assert.deepEqual(a, b)
      assert.deepEqual([a.target_effect, a.quota_effect, a.target_streak_effect, a.campaign_effect, a.detail_status_id], ['complete', 'count', 'increment', 'none', 21])
    })

    await check('sau V737: UNK01 đăng nhóm (nhóm chia sẻ kèm không rõ) đóng data, tính lượt khi không rõ, không cộng chuỗi, câu mới; thao tác khác giữ câu chung', async () => {
      for (const phase of V.PHASES) {
        const p = await resolve(db, V.UNK01.code, phase)
        assert.deepEqual([p.target_effect, p.quota_effect, p.target_streak_effect, p.log_template, p.detail_status_id],
          ['complete', 'count_if_committed', 'ignore', V.SHARE_LOG, 21], phase)
      }
      for (const [a, ca] of V.OTHER_UNK_ACTIONS) assert.equal((await resolve(db, V.UNK01.code, 'in_flight', null, a, ca)).log_template, undefined, a)
    })

    await check('apply lần hai bị từ chối; sổ migration có V737 bị từ chối; mã FB56 đã đổi lớp / chính sách gộp đã đổi bị từ chối', async () => {
      await rejects(db, MIGRATION, /V737: mã FB56 khác bản đã đọc/)
      await db.query(ROLLBACK)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261208999997', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V737: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261208999997'`)
      // Sau khi gỡ, dòng chính sách nguồn v737 (đã tắt) còn đó nên preflight dừng; gỡ dòng thử để kiểm tiếp.
      await rejects(db, MIGRATION, /V737: đã có chính sách nguồn v737/)
      await db.query(`DELETE FROM public.auto_outcome_policies WHERE source = $1`, [V.SOURCE])
      // Chính sách gộp FB56 khác bản đã đọc (ai đó sửa dòng 537 sau lúc đọc) thì dừng.
      await db.query(`UPDATE public.auto_outcome_policies SET quota_effect = 'no_count' WHERE error_code = $1 AND action_code = $2`, [V.FB56.code, V.ACTION])
      await rejects(db, MIGRATION, /V737: chính sách gộp FB56 ở đăng nhóm/)
      await db.query(`UPDATE public.auto_outcome_policies SET quota_effect = 'count' WHERE error_code = $1 AND action_code = $2`, [V.FB56.code, V.ACTION])
      // FB56 có thêm dòng chính sách ngoài đăng nhóm thì dừng.
      await db.query(`INSERT INTO public.auto_outcome_policies (error_code, action_code, source) VALUES ($1, 'fb_comment', 'v737_test')`, [V.FB56.code])
      await rejects(db, MIGRATION, /V737: FB56 có chính sách ngoài dòng đăng nhóm/)
      await db.query(`DELETE FROM public.auto_outcome_policies WHERE source = 'v737_test'`)
      await db.query(MIGRATION)
    })

    await db.query(ROLLBACK)
    const restored = await dump(db)
    await check('bản gỡ: FB56 về lớp transient, dòng chính sách nguồn v737 tắt (không xoá); mọi quyết định về như cũ', async () => {
      for (const key of ['blocks', 'steps', 'auto_elements', 'settings', 'rules', 'auto_error']) assert.deepEqual(restored[key], before[key], key)
      const policies = restored.auto_outcome_policies.filter(p => p.source !== V.SOURCE)
      const beforeIds = new Set(before.auto_outcome_policies.map(p => p.id))
      assert.deepEqual(policies.filter(p => beforeIds.has(p.id)), before.auto_outcome_policies.filter(p => p.source !== 'v737_test'))
      assert.deepEqual(restored.auto_outcome_policies.filter(p => p.source === V.SOURCE).map(p => p.is_active), [false])
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

main().then(() => {
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  process.exit(failed ? 1 : 0)
}, error => { console.error(error); process.exit(1) })
