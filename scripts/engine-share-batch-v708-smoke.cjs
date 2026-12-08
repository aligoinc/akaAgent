// V708: bước nhận lô của gửi dạng chia sẻ (public.aka_agent_engine_claim_batch_v1) không hỏng khi giới hạn lượt lớn hơn kiểu integer.
// PostgreSQL 17 cục bộ, chuỗi migration engine như production + thân hàm production đọc 03/12/2026; không chạm DB thật, không mạng:
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-share-batch-v708-smoke.cjs
// 1. Tệp migration / gỡ = bản sinh; chuỗi migration dựng đúng thân production (md5).
// 2. Cùng dữ liệu, chạy bản cũ rồi bản mới trong giao dịch huỷ: giới hạn trong khoảng integer cho đúng cùng lô; giới hạn lớn hơn thì bản cũ
//    báo "integer out of range", bản mới nhận đủ lô (≤ 50, ≤ maxTargets, ≤ số data).
// 3. Apply trong giao dịch huỷ không để lại gì; apply thật; chạy lại bị chặn; gỡ trả đúng thân cũ; apply lại được; chủ / quyền giữ nguyên.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V708 = require('./build-v708-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})

const PORT = Number(process.env.V708_TEST_PORT || 55708)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }
const INT_MAX = 2147483647

async function main() {
  assert.equal(read(`migrations/${V708.NAME}.sql`), V708.migration, 'tệp migration = bản sinh')
  assert.equal(read(`migrations/${V708.ROLLBACK_NAME}.sql`), V708.rollback, 'tệp gỡ = bản sinh')
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v708-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    await buildFixture(db, [])
    await db.query(V495)
    await db.query(chain[499].migration)
    await db.query(read('migrations/migration_v500_zalo_error_policies.sql'))
    await db.query('CREATE TABLE public.org_staff (id bigint PRIMARY KEY, max_running_zalo_web_accounts integer)')
    for (const n of [501, 503, 504, 505, 506, 507, 508, 509, 512, 515]) await db.query(chain[n].migration)
    await db.query(`CREATE SCHEMA cron;
      CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text NOT NULL, command text NOT NULL, active boolean NOT NULL DEFAULT true);
      CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE sql AS $$
        INSERT INTO cron.job (jobname, schedule, command) VALUES (job_name, schedule, command)
        ON CONFLICT (jobname) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command RETURNING jobid $$;
      CREATE FUNCTION cron.unschedule(job_id bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid = job_id RETURNING true $$;`)
    for (const n of [517, 527, 532]) await db.query(chain[n].migration)

    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const defMd5 = async () => md5(await val(`SELECT pg_get_functiondef($1::regprocedure)`, [V708.SIG]))
    const meta = () => rows(`SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl FROM pg_proc WHERE oid = $1::regprocedure`, [V708.SIG])

    // ---- 1. Thân production -------------------------------------------------------------------------------
    assert.equal(await defMd5(), V708.OLD_MD5, 'chuỗi migration (V505) dựng đúng thân production đọc 03/12/2026')
    await db.query(`REVOKE ALL ON FUNCTION ${V708.SIG} FROM PUBLIC, service_role, aka_agent_chat_api, aka_agent_desktop`)
    for (const role of ['service_role', 'aka_agent_chat_api', 'aka_agent_desktop']) await db.query(`GRANT EXECUTE ON FUNCTION ${V708.SIG} TO ${role}`)
    const before = (await meta())[0]
    assert.deepEqual({ ...before, proconfig: before.proconfig }, {
      owner: V708.META.owner, prosecdef: V708.META.secdef, provolatile: V708.META.volatility, proconfig: [V708.META.config], acl: V708.META.acl })
    pass('chuỗi migration dựng đúng thân production (md5) và cùng chủ / quyền / cấu hình như production')

    // ---- Dữ liệu thử ---------------------------------------------------------------------------------------
    let nextId = 708000
    const STAFF = 9708, ORG = 708
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    const successId = await val(`SELECT id FROM public.auto_status WHERE code = 'campaign_detail_success' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1`)
    const make = async ({ action = 'zalo_message_group', targets = 12, extra = {}, dailyUsed = 0, windowUsed = 0 }) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server, is_zalo_show_web)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo thử', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, true, false)`, [account, STAFF, ORG])
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, schedule_type, continue_next_day, provisioning_state,
          data_target_source_mode, extra_settings, is_delete, staff_id, organization_id)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Chia sẻ thử', $2, $3, 'chờ xử lý', now() - interval '1 minute', 'daily', true, 'ready', 'direct', $4::jsonb, false, $5, $6)`,
        [campaign, action, account, JSON.stringify({ zaloMessageSendMode: 'share', ...extra }), STAFF, ORG])
      for (let i = 0; i < targets; i++) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, uid, status, is_delete)
          OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [++nextId, campaign, `Nhóm ${i + 1}`, String(9100000000 + nextId)])
      }
      if (dailyUsed) {
        await db.query(`INSERT INTO public.auto_account_action_status (account_id, action_code, count_action_in_day, count_date)
          VALUES ($1, $2, $3, (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)`, [account, action, dailyUsed])
      }
      for (let i = 0; i < windowUsed; i++) {
        await db.query(`INSERT INTO public.auto_campaign_details (campaign_id, account_id, action_code, action_name, status, status_id, log, counts_toward_limit, created_at)
          VALUES ($1, $2, $3, 'Nhắn tin group', 'thành công', $4, 'đã gửi', true, now() - interval '5 minutes')`, [campaign, account, action, successId])
      }
      return { account, campaign, action }
    }
    const limits = (action, l) => ({ actionLimits: { byActionCode: { [action]: l } } })
    // Cấu hình giới hạn của 67234 (tổ chức 1835) đọc 03/12/2026: cả actionLimits chung, theo mã và actionLimitsByCode.
    const real67234 = {
      actionLimits: { byActionCode: { zalo_message_group: { dailyLimit: 5000, rateLimitCount: 9999999999, rateLimitMinutes: 65 } },
        continueWhenActionLimitReached: true, dailyLimit: 5000, enabledActionCodes: ['zalo_message_group'], rateLimitCount: 9999999999, rateLimitMinutes: 65, sleepBetweenActions: 30 },
      actionLimitsByCode: { zalo_message_group: { dailyLimit: 5000, rateLimitCount: 9999999999, rateLimitMinutes: 65 } }
    }
    const G = 'zalo_message_group'
    const CASES = [
      // [tên, cấu hình, số lô kỳ vọng sau V708, bản cũ có hỏng không, tuỳ chọn]
      ['cấu hình thật của 67234 (khung giờ 9.999.999.999)', { extra: real67234 }, 12, true],
      ['khung giờ 10^17 (18199 / 21367)', { extra: limits(G, { dailyLimit: 5000, rateLimitCount: 1e17, rateLimitMinutes: 65 }) }, 12, true],
      ['lượt ngày 9.999.999.999', { extra: limits(G, { dailyLimit: 9999999999, rateLimitCount: 50, rateLimitMinutes: 65 }) }, 12, true],
      ['khung giờ đúng 2.147.483.647', { extra: limits(G, { dailyLimit: 5000, rateLimitCount: INT_MAX, rateLimitMinutes: 65 }) }, 12, false],
      ['khung giờ 2.147.483.648', { extra: limits(G, { dailyLimit: 5000, rateLimitCount: INT_MAX + 1, rateLimitMinutes: 65 }) }, 12, true],
      ['khung giờ lớn, đã dùng 7', { extra: limits(G, { dailyLimit: 5000, rateLimitCount: 9999999999, rateLimitMinutes: 65 }), windowUsed: 7 }, 12, true],
      ['khung giờ lớn, 60 data: tối đa 50', { extra: limits(G, { dailyLimit: 9999999999, rateLimitCount: 9999999999, rateLimitMinutes: 65 }), targets: 60 }, 50, true],
      ['khung giờ lớn, maxTargets 3', { extra: limits(G, { dailyLimit: 5000, rateLimitCount: 9999999999, rateLimitMinutes: 65 }), max: 3 }, 3, true],
      ['khung giờ 4', { extra: limits(G, { dailyLimit: 100, rateLimitCount: 4, rateLimitMinutes: 60 }) }, 4, false],
      ['lượt ngày 3, đã dùng 1', { extra: limits(G, { dailyLimit: 3, rateLimitCount: 50, rateLimitMinutes: 60 }), dailyUsed: 1 }, 2, false],
      ['khung giờ 5, đã dùng 3', { extra: limits(G, { dailyLimit: 100, rateLimitCount: 5, rateLimitMinutes: 60 }), windowUsed: 3 }, 2, false],
      ['khung giờ 3, đã dùng 2: còn 1', { extra: limits(G, { dailyLimit: 100, rateLimitCount: 3, rateLimitMinutes: 60 }), windowUsed: 2 }, 1, false],
      ['lượt ngày lẻ 7,9', { extra: limits(G, { dailyLimit: 7.9, rateLimitCount: 50, rateLimitMinutes: 60 }) }, 7, false],
      ['mặc định (không cấu hình)', {}, 9, false],
      ['nhắn bạn bè, khung giờ 9.999.999.999', { action: 'zalo_message_friend', extra: limits('zalo_message_friend', { dailyLimit: 5000, rateLimitCount: 9999999999, rateLimitMinutes: 65 }) }, 12, true],
      ['ít data hơn sức chứa', { extra: limits(G, { dailyLimit: 5000, rateLimitCount: 9999999999, rateLimitMinutes: 65 }), targets: 2 }, 2, true]
    ]
    const made = []
    for (const [name, c, expected, oldFails] of CASES) made.push({ name, c: await make({ ...c, extra: c.extra ?? {} }), expected, oldFails, max: c.max })

    const claim = async ({ c, max }) => {
      await db.query('BEGIN')
      try {
        const r = await val('SELECT public.aka_agent_engine_claim_batch_v1($1::jsonb)', [JSON.stringify({
          staffId: STAFF, accountId: c.account, campaignId: c.campaign, runnerId: 'fly:v708', runtimeTarget: 'fly', leaseToken: null,
          actions: [{ code: c.action }], maxTargets: max ?? 50 })])
        return { status: r.status, capacity: r.capacity, items: (r.items || []).length, ids: (r.items || []).map(i => String(i.target?.id)) }
      } catch (error) {
        return { error: error.message }
      } finally {
        await db.query('ROLLBACK')
      }
    }

    // ---- 2. Bản cũ / bản mới trên cùng dữ liệu --------------------------------------------------------------
    const oldRuns = []
    for (const m of made) oldRuns.push(await claim(m))
    await db.query(V708.migration)
    assert.equal(await defMd5(), V708.NEW_MD5)
    const newRuns = []
    for (const m of made) newRuns.push(await claim(m))
    made.forEach((m, i) => {
      const o = oldRuns[i], n = newRuns[i]
      assert.equal(n.error, undefined, `${m.name}: bản mới hỏng: ${n.error}`)
      assert.equal(n.status, 'claimed', m.name)
      assert.equal(n.items, m.expected, `${m.name}: lô ${n.items}, cần ${m.expected}`)
      assert.ok(n.capacity >= n.items && n.capacity <= (m.max ?? 50), `${m.name}: sức chứa ${n.capacity}`)
      if (m.oldFails) {
        assert.match(o.error ?? '', /integer out of range/, `${m.name}: bản cũ phải hỏng như production`)
      } else {
        assert.equal(o.error, undefined, `${m.name}: bản cũ không được hỏng`)
        assert.deepEqual(o, n, `${m.name}: bản cũ và bản mới phải cho cùng lô`)
      }
      console.log(`  ${m.name}: cũ ${o.error ? 'lỗi ' + o.error : 'lô ' + o.items} → mới lô ${n.items} (sức chứa ${n.capacity})`)
    })
    pass(`${CASES.length} cấu hình: giới hạn trong khoảng integer cho cùng lô như bản cũ; giới hạn lớn hơn thì bản cũ báo "integer out of range", bản mới nhận đủ lô`)

    // ---- 3. Apply / chạy lại / gỡ ---------------------------------------------------------------------------
    await assert.rejects(db.query(V708.migration), /khác bản đã đọc/)
    await db.query('ROLLBACK').catch(() => {})
    pass('chạy lại migration bị chặn ở bước kiểm md5')
    await db.query(V708.rollback)
    assert.equal(await defMd5(), V708.OLD_MD5)
    assert.match((await claim(made[0])).error ?? '', /integer out of range/, 'sau khi gỡ lại hỏng như production')
    await db.query(V708.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal(await defMd5(), V708.OLD_MD5, 'apply trong giao dịch huỷ không để lại gì')
    await db.query(V708.migration)
    assert.equal(await defMd5(), V708.NEW_MD5)
    assert.deepEqual(await meta(), [before], 'chủ / quyền / cấu hình giữ nguyên')
    assert.equal(await db.query(`SELECT has_function_privilege('anon', $1, 'EXECUTE') AS a`, [V708.SIG]).then(r => r.rows[0].a), false)
    pass('gỡ trả đúng thân cũ (và lỗi cũ); apply trong giao dịch huỷ không để lại gì; apply lại được; chủ / quyền / cấu hình như production')

    console.log(`\n${checks} nhóm đạt`)
  } finally {
    await db.end().catch(() => {})
    stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
