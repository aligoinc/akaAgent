#!/usr/bin/env node
// Kiểm V798 (đổi câu bước tiếp theo của FB62) trên PostgreSQL 17 cục bộ dựng như production (như phần SQL của v797-smoke.cjs) rồi apply V797.
// Câu mới hiện đúng trong ghi chú dừng: desktop-fb-smoke.cjs (FB_DESKTOP_ONLY=V797).
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v798-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, readMigration, ROOT } = require('./fixture.cjs')
const V591 = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V776 = require('../build-v776-sql.cjs')
const V795 = require('../build-v795-sql.cjs')
const V797 = require('../build-v797-sql.cjs')
const V = require('../build-v798-sql.cjs')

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

;(async () => {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  const cluster = startCluster({ port: Number(process.env.V798_TEST_PORT || 55798), label: 'aka-v798-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await db.query(`BEGIN;\n${V774.CODES_POLICIES_SQL}\nCOMMIT;`)
    await db.query(`BEGIN;\n${V776.CODES_POLICIES_SQL}\nCOMMIT;`)
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V795.NEW_CODE, V797.BLOCK.id])
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V591.LIVE.block.code, V797.BLOCK.sourceId])
    await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = $2`, [V795.NEW_MD5, V797.STEP.id])
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [V776.LIVE.signs.value])
    await db.query(`DELETE FROM public.auto_system_settings WHERE key = 'engine.error_watch'`)
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES ('engine.error_watch', $1)`, [V776.LIVE.errorWatch.value])

    const errors = async () => (await db.query(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`)).rows.map(r => r.row)
    const policy = async () => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send') AS p`, [V.CODE])).rows[0].p

    await check('chưa có V797 thì từ chối', async () => { await rejects(db, V.migration, /V798: chưa có V797/) })

    await db.query(V797.migration)
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261215092203', '${V797.NAME}')`)
    const before = await errors()
    const policyBefore = await policy()

    await check('câu FB62 khác bản V797 thì từ chối, không đổi gì', async () => {
      await db.query(`UPDATE public.auto_error SET customer_help = customer_help || ' ' WHERE error_code = $1`, [V.CODE])
      try { await rejects(db, V.migration, /V798: dòng FB62 khác bản V797/) } finally {
        await db.query(`UPDATE public.auto_error SET customer_help = left(customer_help, -1) WHERE error_code = $1`, [V.CODE])
      }
      assert.deepEqual(await errors(), before)
    })

    await db.query(V.migration)
    await check('apply: chỉ đổi customer_help của FB62; tiêu đề, chính sách, mã khác giữ nguyên', async () => {
      const after = await errors()
      assert.equal(after.length, before.length)
      for (let i = 0; i < before.length; i++) {
        if (before[i].error_code === V.CODE) {
          assert.deepEqual({ ...after[i], customer_help: null }, { ...before[i], customer_help: null })
          assert.deepEqual([before[i].customer_help, after[i].customer_help, after[i].customer_title], [V.OLD_HELP, V.NEW_HELP, V.TITLE])
        } else assert.deepEqual(after[i], before[i])
      }
      assert.deepEqual(await policy(), policyBefore)
    })

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261215999999', '${V.NAME}')`)
    await check('apply lần hai bị từ chối', async () => { await rejects(db, V.migration, /V798: sổ migration đã có V798/) })

    await db.query(V.rollback)
    await check('bản gỡ trả câu về bản V797, xoá dòng sổ, không gỡ hai lần', async () => {
      assert.deepEqual(await errors(), before)
      assert.equal((await db.query(`SELECT count(*)::int n FROM supabase_migrations.schema_migrations WHERE name = $1`, [V.NAME])).rows[0].n, 0)
      await rejects(db, V.rollback, /Gỡ V798: câu FB62 khác bản V798/)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
  console.log(`${passed} đạt, ${failed} hỏng.`)
  process.exit(failed ? 1 : 0)
})().catch(error => { console.error(error); process.exit(1) })
