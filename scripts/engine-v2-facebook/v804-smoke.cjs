#!/usr/bin/env node
// Kiểm V804 (FB62 hộp thư Page bỏ qua khách thay vì đưa lại hàng đợi) trên PostgreSQL 17 cục bộ dựng như production (như v798-smoke.cjs) rồi apply
// V797 + V798. Kết quả lượt chạy thật của bộ lập lịch: desktop-fb-smoke.cjs (FB_DESKTOP_ONLY=V804).
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v804-smoke.cjs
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
const V798 = require('../build-v798-sql.cjs')
const V = require('../build-v804-sql.cjs')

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
  const cluster = startCluster({ port: Number(process.env.V804_TEST_PORT || 55804), label: 'aka-v804-', timeoutMs: 600_000 })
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

    const policies = async () => (await db.query(`SELECT to_jsonb(p) - 'updated_at' AS row FROM public.auto_outcome_policies p ORDER BY id`)).rows.map(r => r.row)
    const resolved = async (code, phase = 'before_send') => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', $2) - 'policy_ids' - 'revisions' AS p`, [code, phase])).rows[0].p
    const ledger = async () => (await db.query(`SELECT count(*)::int n FROM supabase_migrations.schema_migrations WHERE name = $1`, [V.NAME])).rows[0].n

    await check('chưa có V797 / V798 thì từ chối', async () => { await rejects(db, V.migration, /V804: chưa có V797 \/ V798/) })

    await db.query(V797.migration)
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261215092203', '${V797.NAME}')`)
    await check('có V797 mà chưa có V798 thì từ chối', async () => { await rejects(db, V.migration, /V804: chưa có V797 \/ V798/) })
    await db.query(V798.migration)
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261215095223', '${V798.NAME}')`)
    const before = await policies()
    const fb62Before = await resolved(V.FB62.code)

    await check('dòng FB62 khác bản V797 thì từ chối, không đổi gì', async () => {
      await db.query(`UPDATE public.auto_outcome_policies SET requeue_after_minutes = 31 WHERE source = 'v797' AND error_code = $1`, [V.FB62.code])
      try { await rejects(db, V.migration, /V804: dòng chính sách FB62 khác bản V797/) } finally {
        await db.query(`UPDATE public.auto_outcome_policies SET requeue_after_minutes = 30 WHERE source = 'v797' AND error_code = $1`, [V.FB62.code])
      }
      const now = await policies()
      assert.deepEqual(now.map(p => ({ ...p, revision: null })), before.map(p => ({ ...p, revision: null })))
    })
    const before2 = await policies()
    const others = ['err_fb_page_inbox_customer_not_found', 'err_fb_page_inbox_duplicate_name', 'err_fb_page_inbox_cannot_reply_blocked_by_user',
      'err_fb_page_inbox_wrong_conversation', 'err_fb_page_inbox_conversation_load_failed', 'err_fb_page_inbox_identity_required']
    const othersBefore = await Promise.all(others.map(c => resolved(c)))

    await db.query(V.migration)
    await check('apply: chỉ đổi dòng FB62 (nguồn v797); chính sách gộp FB62 giống FB61 trừ câu và nhóm lỗi; mã khác giữ nguyên', async () => {
      const after = await policies()
      assert.equal(after.length, before2.length)
      for (let i = 0; i < before2.length; i++) {
        if (before2[i].source === 'v797' && before2[i].error_code === V.FB62.code) {
          const keys = Object.keys(V.NEW)
          const pick = (row, ks) => Object.fromEntries(Object.entries(row).filter(([k]) => !ks.includes(k)))
          assert.deepEqual(pick(after[i], [...keys, 'revision']), pick(before2[i], [...keys, 'revision']), 'chỉ đổi các trường của V804')
          for (const k of keys) assert.deepEqual(after[i][k], V.NEW[k], k)
          assert.equal(after[i].revision, before2[i].revision + 1)
        } else assert.deepEqual(after[i], before2[i])
      }
      const fb62 = await resolved(V.FB62.code)
      const fb61 = await resolved('err_fb_page_inbox_duplicate_name')
      const drop = ({ log_template, campaign_note_template, error_class, ...rest }) => rest
      assert.deepEqual(drop(fb62), drop(fb61), JSON.stringify({ fb62, fb61 }))
      assert.equal(fb62.log_template, V.FB62.title)
      assert.notDeepEqual(fb62, fb62Before)
      assert.deepEqual(await Promise.all(others.map(c => resolved(c))), othersBefore)
    })

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261217999999', '${V.NAME}')`)
    await check('apply lần hai bị từ chối', async () => { await rejects(db, V.migration, /V804: sổ migration đã có V804/) })

    await db.query(V.rollback)
    await check('bản gỡ trả dòng FB62 về bản V797, xoá dòng sổ, không gỡ hai lần', async () => {
      const now = await policies()
      assert.deepEqual(now.map(p => ({ ...p, revision: null })), before2.map(p => ({ ...p, revision: null })))
      assert.deepEqual(await resolved(V.FB62.code), fb62Before)
      assert.equal(await ledger(), 0)
      await rejects(db, V.rollback, /Gỡ V804: dòng chính sách FB62 khác bản V804/)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
  console.log(`${passed} đạt, ${failed} hỏng.`)
  process.exit(failed ? 1 : 0)
})().catch(error => { console.error(error); process.exit(1) })
