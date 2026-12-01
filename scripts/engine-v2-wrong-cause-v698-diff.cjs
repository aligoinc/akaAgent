// V698: so thân aka_agent_engine_report_v1 (và lô aka_agent_engine_report_batch_v1) trước / sau trên MỌI mã lỗi Zalo với chính sách production.
//   node scripts/engine-v2-facebook/export-engine-catalog.cjs <tệp ngoài repo>      # đọc chỉ đọc production
//   CHAT_REPO=… LC_ALL=C node scripts/engine-v2-wrong-cause-v698-diff.cjs <tệp> [--policies-after]
// Mỗi ca chạy trong một giao dịch rồi huỷ: cùng chiến dịch, cùng data, cùng kết quả, một lần với thân cũ, một lần với thân mới. Mọi bảng phải giống hệt,
// chỉ câu cho khách được khác, và chỉ khi câu cũ thiếu giờ (chính sách có {until} mà không in được giờ).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V698 = require('./build-v698-sql.cjs')
const V601 = require('./build-v601-sql.cjs')
const V581 = require('./build-v581-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})
const path = require('node:path')
const ROOT = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')
const file = process.argv.slice(2).find(a => !a.startsWith('--'))
const CATALOG = JSON.parse(fs.readFileSync(file || path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json'), 'utf8'))
const PORT = Number(process.env.V698_DIFF_PORT || 55708)
const TABLES = ['auto_status', 'auto_account_actions', 'auto_error', 'auto_outcome_policies', 'auto_outcome_signal_rules']

async function productionCatalog() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v698-diffcat-', timeoutMs: 300_000 })
  const db = await connect()
  try {
    await makeReplicaBuilder(CATALOG)(db)
    const dump = async () => Object.fromEntries(await (async () => { const out = []; for (const t of TABLES) out.push([t, (await db.query(`SELECT coalesce(json_agg(to_jsonb(x)), '[]') r FROM public.${t} x`)).rows[0].r]); return out })())
    const before = await dump()
    await db.query('SET check_function_bodies = off')
    const cut = V698.migration.slice(V698.migration.indexOf('INSERT INTO public.auto_error'), V698.migration.indexOf('CREATE OR REPLACE FUNCTION'))
    await db.query(cut)
    return { before, after: await dump() }
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const { before, after } = await productionCatalog()
  console.log('danh mục:', Object.entries(before).map(([t, r]) => `${t} ${r.length}`).join(', '))
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v698-diff-', timeoutMs: 900_000 })
  const db = await connect()
  try {
    await buildFixture(db, [])
    await db.query(V495)
    await db.query(chain[499].migration)
    await db.query(read('migrations/migration_v500_zalo_error_policies.sql'))
    await db.query('CREATE TABLE public.org_staff (id bigint PRIMARY KEY, max_running_zalo_web_accounts integer)')
    for (const n of [501, 503, 504, 505, 506, 507, 508, 509, 512, 515]) await db.query(chain[n].migration)
    await db.query(`CREATE SCHEMA cron; CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text NOT NULL, command text NOT NULL, active boolean NOT NULL DEFAULT true);
      CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job (jobname, schedule, command) VALUES (job_name, schedule, command)
        ON CONFLICT (jobname) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command RETURNING jobid $$;
      CREATE FUNCTION cron.unschedule(job_id bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid = job_id RETURNING true $$;`)
    for (const n of [517, 527, 532]) await db.query(chain[n].migration)
    await db.query(V581.migration); await db.query(V601.migration)
    // Danh mục production thay cho danh mục DB thử.
    const load = async set => {
      await db.query('SET session_replication_role = replica')
      for (const t of [...TABLES].reverse()) await db.query(`DELETE FROM public.${t}`)
      for (const t of TABLES) {
        const cols = (await db.query(`SELECT column_name c, is_identity i, is_generated g FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [t])).rows
        const have = new Set(Object.keys(set[t][0] || {}))
        const list = cols.filter(c => have.has(c.c) && c.g === 'NEVER').map(c => `"${c.c}"`).join(', ')
        await db.query(`INSERT INTO public.${t} (${list}) OVERRIDING SYSTEM VALUE SELECT ${list} FROM jsonb_populate_recordset(NULL::public.${t}, $1::jsonb)`, [JSON.stringify(set[t])])
      }
      await db.query('SET session_replication_role = origin')
    }
    await db.query('SET check_function_bodies = off')
    // DB thử dựng tới V532 nên ràng buộc CHECK cũ hơn production: bỏ ràng buộc của các bảng danh mục (dữ liệu production đã qua ràng buộc của production).
    for (const r of await (async () => (await db.query(`SELECT conrelid::regclass t, conname c FROM pg_constraint WHERE contype = 'c' AND conrelid IN (${TABLES.map(t => `'public.${t}'::regclass`).join(', ')})`)).rows)()) {
      await db.query(`ALTER TABLE ${r.t} DROP CONSTRAINT "${r.c}"`)
    }
    await load(process.argv.includes('--policies-after') ? after : before)
    for (const name of ['aka_agent_engine_classify_signal', 'aka_agent_engine_resolve_policy', 'aka_agent_engine_render', 'aka_agent_engine_lock_until', 'aka_agent_engine_format_vn']) {
      await db.query(CATALOG.functions.find(f => f.name === name).def)
    }
    const STAFF = 9701, ORG = 701
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT DO NOTHING', [STAFF])
    const rows = async (sql, a = []) => (await db.query(sql, a)).rows
    const rpc = async (sql, a) => (await db.query(sql, a)).rows[0].r
    const errors = (await rows(`SELECT error_code FROM public.auto_error WHERE NOT is_delete AND is_active ORDER BY id`)).map(r => r.error_code)
    const ACTIONS = [['zalo_message_friend', 'zalo_message_friend'], ['zalo_message_group', 'zalo_message_group'], ['zalo_message_group_member', 'zalo_message_stranger'],
      ['zalo_message_phone', 'zalo_find_phone_user'], ['zalo_add_group_member', 'zalo_add_group_member'], ['zalo_message_phone', 'zalo_add_friend']]
    let id = 700000
    const FIX = {}
    const make = async (actionId, n, share) => {
      const account = ++id, campaign = ++id
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings, images)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Thử', $2, $3, 'chờ xử lý', now() - interval '1 minute', false, $4, $5, 'Chào', $6::jsonb, '[]'::jsonb)`,
        [campaign, actionId, account, STAFF, ORG, JSON.stringify(share ? { zaloMessageSendMode: 'share' } : { enableMessage: true })])
      for (let i = 0; i < n; i++) await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, uid, phone, status, is_delete) OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'Khách', $3, $4, 'chờ xử lý', false)`,
        [++id, campaign, `7000000000000${id}`, `09${id}00`])
      return { account, campaign }
    }
    const snapshot = async c => {
      const strip = `- 'id' - 'created_at' - 'updated_at' - 'campaign_id' - 'account_id' - 'input_data_id' - 'lease_token' - 'target_run_id' - 'last_run_at'`
      const rel = col => `CASE WHEN ${col} IS NULL THEN NULL ELSE round(extract(epoch FROM (${col} - now())) / 60)::int END`
      return {
        camp: (await rows(`SELECT status, note, ${rel('schedule')} sch, to_jsonb(c)->'content_rotation_indexes' r FROM public.auto_campaigns c WHERE id = $1`, [c.campaign])),
        inputs: await rows(`SELECT status, note, ${rel('schedule')} sch FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id`, [c.campaign]),
        details: await rows(`SELECT status, error_code, log, action_code, counts_toward_limit FROM public.auto_campaign_details WHERE campaign_id = $1 ORDER BY id`, [c.campaign]),
        locks: await rows(`SELECT action_code, is_disable, count_action_in_day, ${rel('date_enable')} m, to_jsonb(s)->>'disabled_error_code' e FROM public.auto_account_action_status s WHERE account_id = $1 ORDER BY action_code`, [c.account]),
        acc: await rows('SELECT status, login_status FROM public.auto_accounts WHERE id = $1', [c.account]),
        runs: await rows(`SELECT close_reason, final_response->'campaign' c, final_response->'target' t FROM public.auto_engine_target_runs WHERE campaign_id = $1 ORDER BY id`, [c.campaign]),
        outcomes: await rows(`SELECT error_code, phase, decision->'contrib' c FROM public.auto_engine_outcomes WHERE campaign_id = $1 ORDER BY result_key`, [c.campaign]),
        streak: await rows(`SELECT to_jsonb(s) ${strip} s FROM public.auto_engine_streaks s WHERE campaign_id = $1`, [c.campaign]).catch(() => [])
      }
    }
    const hasStreak = (await rows(`SELECT to_regclass('public.auto_engine_streaks') IS NOT NULL ok`))[0].ok
    let rk = 0
    const runCase = async spec => {
      await db.query('BEGIN')
      try {
        id = 700000 + spec.n * 100; rk = 0
        const { actionId, action, code, phase, mode } = spec
        const share = mode !== 'single'
        const n = mode === 'single' ? 2 : 3
        const c = await make(actionId, n, share)
        const signal = { kind: 'engine', code: 'x', errorCode: code, message: 'câu gốc của Zalo' }
        const bad = () => ({ resultKey: `diff-case:${spec.n}:${++rk}`, actionCode: action, stepKey: 's', ok: false, phase, signal })
        const ok = () => ({ resultKey: `diff-case:${spec.n}:${++rk}`, actionCode: action, stepKey: 's', ok: true, phase: 'after_send', statusCode: 'campaign_detail_success' })
        const ctx = { staffId: STAFF, accountId: c.account, campaignId: c.campaign, runnerId: 'desktop:diff', runtimeTarget: 'desktop', actions: [{ code: action }] }
        let res
        if (!share) {
          const claim = await rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)])
          if (claim.status !== 'claimed') return { skip: claim.reason || claim.status }
          res = await rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, false) AS r', [claim.targetRunId, claim.leaseToken, JSON.stringify([bad()])])
        } else {
          const b = await rpc('SELECT public.aka_agent_engine_claim_batch_v1($1::jsonb) AS r', [JSON.stringify({ ...ctx, maxTargets: 50 })])
          if (!b.items || b.items.length !== n) return { skip: b.reason || b.status }
          const list = mode === 'batch_all' ? [bad, bad, bad] : [ok, bad, bad]
          res = await rpc('SELECT public.aka_agent_engine_report_batch_v1($1::uuid, $2::jsonb, NULL, false) AS r', [b.leaseToken, JSON.stringify(b.items.map((it, i) => ({ targetRunId: it.targetRunId, outcomes: [list[i]()] })))])
        }
        if (res.ok !== true) return { skip: `báo: ${res.reason}` }
        const snap = await snapshot(c)
        if (!hasStreak) delete snap.streak
        return { snap }
      } finally { await db.query('ROLLBACK') }
    }
    const cases = []
    for (const [actionId, action] of ACTIONS) for (const code of errors) for (const phase of ['before_send', 'in_flight', 'after_send']) {
      const modes = ['zalo_message_friend', 'zalo_message_group'].includes(actionId) ? ['single', 'batch_all', 'batch_some'] : ['single']
      for (const mode of modes) cases.push({ n: cases.length + 1, actionId, action, code, phase, mode })
    }
    const pass = async def => { await db.query(def); const out = []; for (const c of cases) out.push(await runCase(c)); return out }
    const A = await pass(V698.REPORT_OLD_DEF)
    const B = await pass(V698.REPORT_NEW_DEF)
    const BLANK = /(tới|lúc|đến|vào|sau|từ) *(\(|\.|,|$)|\{until\}/
    const TIME = /\d\d:\d\d \d\d\/\d\d(\/\d{4})?|\d\d\/\d\d(\/\d{4})?/g
    const texts = s => [...s.outcomes.map(x => x.c?.log), ...s.camp.map(x => x.note), ...s.inputs.map(x => x.note), ...s.details.map(x => x.log)]
    const plain = v => JSON.parse(JSON.stringify(v), (k, x) => (typeof x === 'string' && /note|log|message|text/i.test(k) ? '' : x))
    const bare = s => JSON.stringify({ ...s, camp: s.camp.map(x => ({ ...x, note: x.note === null })), inputs: s.inputs.map(x => ({ ...x, note: x.note === null })), details: s.details.map(x => ({ ...x, log: x.log === null })),
      runs: plain(s.runs), outcomes: plain(s.outcomes) }).replace(/\d{4}-\d\d-\d\dT[\d:.+-]+Z?/g, '<mốc>')
    const stat = { cases: cases.length, skip: 0, same: 0, textFixed: 0, stateDiff: 0, unexpectedText: 0, blankAfter: 0, blankBefore: 0 }
    const samples = new Map(), bad = []
    // Mã của vào group / huỷ lời mời: tên mã (customer_title) cũng có {until}, không bao giờ xảy ra ở gửi chia sẻ (hai loại đó không có dạng chia sẻ).
    const NOT_SHARE = new Set(['err_engine_zalo_join_group_day_limit', 'err_engine_zalo_cancel_friend_day_limit'])
    cases.forEach((c, i) => {
      if (A[i].skip || B[i].skip) { assert.equal(A[i].skip, B[i].skip, JSON.stringify(c)); stat.skip++; return }
      const a = A[i].snap, b = B[i].snap
      const ba = bare(a), bb = bare(b)
      const minutes = t => (t.match(/"(?:m|sch)":-?\d+/g) || []).map(x => Number(x.split(':')[1]))
      const flat = t => t.replace(/"(m|sch)":-?\d+/g, '"$1":0')
      const ma = minutes(ba), mb = minutes(bb)
      // Giờ khoá tới mốc cố định (00:00, 09:45…) tính theo lúc chạy: hai lượt chạy cách nhau vài chục giây nên lệch tối đa 2 phút.
      if (flat(ba) !== flat(bb) || ma.length !== mb.length || ma.some((x, k) => Math.abs(x - mb[k]) > 2)) { stat.stateDiff++; bad.push([c, flat(ba), flat(bb)]); return }
      const ta = texts(a), tb = texts(b)
      if (ta.some(x => x && BLANK.test(x.replace(/\([A-Z0-9]+\)/g, '()').replace(/\(\)/g, '(')))) stat.blankBefore++
      if (!NOT_SHARE.has(c.code) && tb.some(x => x && /(tới|lúc) *(\([A-Z]|\.|$)|\{until\}/.test(x))) { stat.blankAfter++; bad.push([c, 'câu mới thiếu giờ', tb]) }
      const na = JSON.stringify(ta.map(x => x && x.replace(TIME, '<giờ>'))), nb = JSON.stringify(tb.map(x => x && x.replace(TIME, '<giờ>')))
      if (na === nb) { stat.same++; return }
      // Câu khác: câu cũ phải là câu thiếu giờ.
      const lackTime = ta.some(x => x && /(tới|lúc) *(\([A-Z]|\.)/.test(x))
      if (!lackTime) { stat.unexpectedText++; bad.push([c, ta, tb]); return }
      stat.textFixed++
      const key = `${c.code}|${c.action}|${c.mode}`
      if (!samples.has(key)) samples.set(key, (k => [ta[k], tb[k]])(ta.findIndex(x => x && /(tới|lúc) *(\([A-Z]|\.)/.test(x))))
    })
    console.log(stat)
    for (const [k, [x, y]] of samples) console.log(`  ${k}\n    cũ : ${x}\n    mới: ${y}`)
    const short = b => { let x = b[1], y = b[2]; if (typeof x === 'string' && typeof y === 'string') { let i = 0; while (i < x.length && x[i] === y[i]) i++; x = x.slice(Math.max(0, i - 160), i + 240); y = y.slice(Math.max(0, i - 160), i + 240) } return JSON.stringify([b[0], x, y]).slice(0, 1200) }
    if (bad.length) { console.log('LỖI', bad.length); for (const b of bad.slice(0, 12)) console.log(short(b)); process.exitCode = 1 }
  } finally { await db.end().catch(() => {}); stop() }
}
main().catch(error => { console.error(error); process.exit(1) })
