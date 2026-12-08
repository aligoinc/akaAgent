#!/usr/bin/env node
// Kiểm V733 (mốc tạm dừng chiến dịch, lượt engine giữ chỗ từ trước mốc tự kết thúc) trên PostgreSQL cục bộ, DB thử dựng như bộ kịch bản
// engine với thân claim trùng production (V670 + V722, md5 c3f83e2a…):
//   1. file migration / bản gỡ = bản sinh của scripts/build-v733-sql.cjs;
//   2. nguyên p1 + p2 chạy được, thân claim ra đúng md5 bản sinh, chủ / quyền / cấu hình giữ nguyên;
//   3. p2 từ chối khi chưa có p1; p1 / p2 từ chối chạy lại;
//   4. trigger ghi mốc cả khi vai trò ghi không có quyền gọi hàm trigger (service_role, aka_agent_chat_api);
//   5. bản gỡ trả thân claim về V722, bỏ trigger / hàm / cột; apply lại sau khi gỡ được.
// Hành vi của lượt chạy (lõi thật + bộ chạy giả): kịch bản S17 của scripts/engine-v2-scenarios/run.cjs (SCENARIO_V733=1 / 0).
//
//   CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C TMPDIR=/tmp node scripts/campaign-pause-marker-v733-smoke.cjs
'use strict'
for (const key of ['SCENARIO_FACEBOOK_MIGRATIONS', 'SCENARIO_TARGET_CHECK', 'SCENARIO_ORPHAN_RUNS', 'SCENARIO_PARALLEL_RUN', 'SCENARIO_ACCOUNT_HOLD', 'SCENARIO_V722']) {
  process.env[key] = '1'
}
process.env.SCENARIO_V733 = '0'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { bootstrap } = require('./engine-v2-scenarios/bootstrap.cjs')
const V = require('./build-v733-sql.cjs')

const PORT = Number(process.env.V733_TEST_PORT || 55733)
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

async function main() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v733-', timeoutMs: 600_000 })
  const db = await connect()
  const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
  const claimMd5 = () => val(`SELECT md5(pg_get_functiondef(to_regprocedure($1)))`, [V.SIG])
  const hasColumn = () => val(`SELECT count(*)::int FROM pg_attribute WHERE attrelid = 'public.auto_campaigns'::regclass AND attname = 'last_paused_at' AND NOT attisdropped`)
  const expectError = async (sql, pattern) => {
    let message = null
    try { await db.query(sql) } catch (error) { message = error.message; await db.query('ROLLBACK').catch(() => {}) }
    assert.ok(message && pattern.test(message), `cần lỗi ${pattern}, được: ${message}`)
  }
  try {
    const notes = []
    await bootstrap(db, notes)
    console.log('Ghi chú dựng DB:', notes.join(' | '))

    await check('file p1 / p2 / bản gỡ = bản sinh (chạy lại build-v733-sql.cjs nếu lệch)', async () => {
      assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V.NAME_P1}.sql`), 'utf8'), V.p1)
      assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V.NAME_P2}.sql`), 'utf8'), V.p2)
      assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V.ROLLBACK_NAME}.sql`), 'utf8'), V.rollback)
    })
    await check('DB thử: thân claim trùng production (V722)', async () => assert.equal(await claimMd5(), V.LIVE_MD5))
    await check('p2 từ chối khi chưa có p1', async () => {
      await expectError(V.p2, /Chưa có V733 p1/)
      assert.equal(await claimMd5(), V.LIVE_MD5)
    })
    await check('p1 + p2 chạy được, thân claim đúng bản sinh', async () => {
      await db.query(V.p1)
      await db.query(V.p2)
      assert.equal(await claimMd5(), V.NEW_MD5)
      assert.equal(await hasColumn(), 1)
      const p = (await db.query(`SELECT pg_get_userbyid(proowner) o, prosecdef s, proconfig c, proacl::text a FROM pg_proc WHERE oid = to_regprocedure($1)`, [V.SIG])).rows[0]
      assert.deepEqual([p.o, p.s, p.c, p.a], [V.META.owner, V.META.secdef, [V.META.config], V.META.acl])
    })
    await check('p1 / p2 từ chối chạy lại', async () => {
      await expectError(V.p1, /đã có/)
      await expectError(V.p2, /khác bản đã đọc/)
    })
    await check('trigger ghi mốc khi vai trò ghi không có quyền gọi hàm trigger', async () => {
      for (const role of ['authenticated', 'service_role', 'aka_agent_chat_api', 'aka_agent_desktop']) {
        assert.equal(await val(`SELECT has_function_privilege($1, 'private.aka_agent_campaign_mark_paused()', 'EXECUTE')`, [role]), false, role)
      }
      await db.query(`INSERT INTO public.auto_campaigns (id, name, action_id, status, is_delete, staff_id, organization_id) OVERRIDING SYSTEM VALUE
        VALUES (733001, 'V733 thử', 'zalo_message_phone', 'tạm dừng', false, 1, 1)`)
      assert.equal(await val(`SELECT last_paused_at FROM public.auto_campaigns WHERE id = 733001`), null, 'tạo mới ở trạng thái tạm dừng không ghi mốc')
      await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý' WHERE id = 733001`)
      for (const role of ['service_role', 'aka_agent_chat_api']) {
        let mark = null
        await db.query('BEGIN')
        try {
          // Chỉ quyền bảng cho riêng phép thử (giao dịch tự huỷ); hàm trigger vẫn không cấp quyền gọi cho vai trò này.
          await db.query(`GRANT SELECT, UPDATE ON public.auto_campaigns TO ${role}`)
          await db.query(`SET LOCAL ROLE ${role}`)
          await db.query(`UPDATE public.auto_campaigns SET status = 'tạm dừng' WHERE id = 733001`)
          await db.query('RESET ROLE')
          mark = await val(`SELECT last_paused_at FROM public.auto_campaigns WHERE id = 733001`)
        } finally {
          await db.query('ROLLBACK')
        }
        assert.ok(mark instanceof Date, `${role}: chưa ghi mốc`)
      }
      await db.query(`DELETE FROM public.auto_campaigns WHERE id = 733001`)
    })
    await check('bản gỡ trả claim về V722, bỏ trigger / hàm / cột', async () => {
      await db.query(V.rollback)
      assert.equal(await claimMd5(), V.LIVE_MD5)
      assert.equal(await hasColumn(), 0)
      assert.equal(await val(`SELECT to_regprocedure('private.aka_agent_campaign_mark_paused()') IS NULL`), true)
      assert.equal(await val(`SELECT count(*)::int FROM pg_trigger WHERE tgname = 'trg_aka_agent_campaign_mark_paused'`), 0)
    })
    await check('apply lại sau khi gỡ', async () => {
      await db.query(V.p1)
      await db.query(V.p2)
      assert.equal(await claimMd5(), V.NEW_MD5)
    })
  } finally {
    await db.end().catch(() => {})
    stop()
  }
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  process.exit(failed ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
