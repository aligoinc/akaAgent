#!/usr/bin/env node
// Bộ kiểm V754 + lõi engine v2 ("Nhắn tin theo SĐT" không gửi cho người tài khoản đã chặn, tầng 2: sau bước Tìm SĐT).
// Chạy lõi thật (packages/campaign-engine) + cổng Zalo giả trên PostgreSQL cục bộ có chuỗi V495 → … → V532 như các bộ kiểm engine khác,
// cộng bảng Zalo / Chat tối thiểu, hàm thật của production (cùng nick, chuẩn hoá Zalo ID, Global ID tin được, công tắc V729) và hàm
// private.aka_agent_blocked_phone_on của V753. Cổng blockedPeople của Zalo giả gọi RPC thật của V754.
// Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/zalo-blocked-phone/v754-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION, buildFixture, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`../build-v${n}-sql.cjs`) }), {})
const V753 = require('../build-v753-sql.cjs')
const V754 = require('../build-v754-sql.cjs')
const V500 = fs.readFileSync(path.join(ROOT, 'migrations/migration_v500_zalo_error_policies.sql'), 'utf8')
const LIVE = f => fs.readFileSync(path.join(ROOT, 'scripts/fixtures/zalo-blocked-phone-v753', f), 'utf8')
const PORT = Number(process.env.V754_TEST_PORT || 55754)
const ACTION = 'zalo_message_phone'

let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v754-'))
  const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] })
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, 'packages/campaign-engine/tsconfig.json'), '--outDir', out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('tsc: ' + (r.stdout || r.stderr))
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  return import(pathToFileURL(path.join(out, 'index.js')).href)
}

const HEARTBEAT_MS = 61000
function testClock() {
  return {
    now: () => Date.now(),
    sleep: (ms, signal) => new Promise(resolve => {
      if (signal?.aborted) return resolve(false)
      if (ms === HEARTBEAT_MS) return signal?.addEventListener('abort', () => resolve(false), { once: true })
      setImmediate(() => resolve(!signal?.aborted))
    })
  }
}

// Bảng Zalo / Chat tối thiểu (cột V753 / V754 đọc) và hàm thật của production đọc 10/12/2026.
const ZALO_SCHEMA = `
CREATE TABLE IF NOT EXISTS public.zalo_accounts (id bigint PRIMARY KEY, zalo_uid text);
ALTER TABLE public.auto_accounts ADD COLUMN IF NOT EXISTS zalo_account_id bigint;
CREATE TABLE IF NOT EXISTS public.zalo_users (id bigserial PRIMARY KEY, account_id bigint NOT NULL, zalo_uid text NOT NULL, global_id text,
  is_blocked integer, phone_number text, raw_payload jsonb NOT NULL DEFAULT '{}'::jsonb);
CREATE INDEX IF NOT EXISTS idx_zalo_users_account_blocked ON public.zalo_users (account_id) INCLUDE (zalo_uid) WHERE is_blocked = 1;
CREATE TABLE IF NOT EXISTS public.chat_zalo_account (id bigint PRIMARY KEY, zalo_id text, global_id text);
CREATE TABLE IF NOT EXISTS public.chat_zalo_account_organization (id bigserial PRIMARY KEY, chat_zalo_account_id bigint, organization_id bigint, auto_account_id bigint);
CREATE TABLE IF NOT EXISTS public.chat_zalo_account_user (id bigserial PRIMARY KEY, chat_zalo_account_id bigint, zalo_id text, global_id text,
  is_blocked boolean, phone_number text);
CREATE SCHEMA IF NOT EXISTS private;
${LIVE('same-nick-live-20261210.sql')};
${LIVE('uid-guard-norm-live-20261210.sql')};
${LIVE('gid-trusted-live-20261210.sql')};
${LIVE('blocked-mode-live-20261210.sql')};
${V753.BLOCKED_ON};
`

const NOTE = V754.NOTE
const UID = n => `70000000000000${String(n).padStart(4, '0')}`
const PHONE = n => `09110${String(n).padStart(5, '0')}`

async function main() {
  const E = await loadEngine()
  assert.equal(E.BLOCKED_BY_ACCOUNT_NOTE, NOTE, 'câu ghi chú của lõi = câu của V754')
  assert.equal(E.BLOCKED_BY_ACCOUNT_ERROR_CODE, V754.CODE.code)
  assert.equal(E.BLOCKED_BY_ACCOUNT_SIGNAL, V754.SIGNAL)
  assert.equal(E.normalizeBlockedUid(` ${UID(1)}_0​`), UID(1))
  assert.equal(E.normalizeBlockedUid(`${UID(1)}\u001c`), UID(1))
  assert.equal(E.blockedPhoneActive({ id: 1, actionId: ACTION, extraSettings: { enableMessage: true } }), true)
  assert.equal(E.blockedPhoneActive({ id: 1, actionId: ACTION, extraSettings: { enableMessage: true, zaloSkipBlockedByAccount: 'false' } }), true)
  assert.equal(E.blockedPhoneActive({ id: 1, actionId: ACTION, extraSettings: { enableMessage: true, zaloSkipBlockedByAccount: false } }), false)
  assert.equal(E.blockedPhoneActive({ id: 1, actionId: ACTION, extraSettings: { enableMessage: false, enableAddFriend: true } }), false)
  assert.equal(E.blockedPhoneActive({ id: 1, actionId: 'zalo_message_friend', extraSettings: { enableMessage: true } }), false)
  pass('lõi: điều kiện bật (SĐT, có nhắn tin, ô không bỏ tích kiểu JSON false), chuẩn hoá Zalo ID như V679')

  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v754-' })
  const db = await connect()
  try {
    assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V754.NAME}.sql`), 'utf8'), V754.migration, 'file migration = bản sinh')
    assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V754.ROLLBACK_NAME}.sql`), 'utf8'), V754.rollback, 'file gỡ = bản sinh')
    await buildFixture(db, [])
    await db.query(MIGRATION)
    await db.query(chain[499].migration)
    await db.query(V500)
    await db.query(`CREATE TABLE public.org_staff (id bigint PRIMARY KEY, max_running_zalo_web_accounts integer)`)
    for (const n of [501, 503, 504, 505, 506, 507, 508, 509, 512, 515]) await db.query(chain[n].migration)
    await db.query(`CREATE SCHEMA cron;
      CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text NOT NULL, command text NOT NULL, active boolean NOT NULL DEFAULT true);
      CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE sql AS $$
        INSERT INTO cron.job (jobname, schedule, command) VALUES (job_name, schedule, command)
        ON CONFLICT (jobname) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command RETURNING jobid $$;
      CREATE FUNCTION cron.unschedule(job_id bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid = job_id RETURNING true $$;`)
    for (const n of [517, 527, 532]) await db.query(chain[n].migration)
    await db.query(ZALO_SCHEMA)
    const hasLedger = (await db.query(`SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS x`)).rows[0].x

    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
    const classify = (action, signal, phase = 'before_send') => val(`SELECT cs.error_code FROM public.aka_agent_engine_classify_signal('zalo', $1, $2, $3::jsonb) cs`,
      [action, phase, JSON.stringify(signal)])
    const policy = async (code, action, rt = 'desktop', phase = 'before_send') => val(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, $4)`,
      [code, action, rt, phase])
    const SIG = { kind: 'engine', code: V754.SIGNAL, message: NOTE }

    // ---- 1. Trước V754 / chặn khi thiếu V753 / apply ---------------------------------------------------------------------
    assert.equal(await classify('zalo_message_stranger', SIG), 'err_network_offline', 'trước V754: tín hiệu lạ trước khi gửi rơi vào NET01')
    if (hasLedger) {
      const err = await db.query(V754.migration).then(() => null, e => e.message)
      await db.query('ROLLBACK').catch(() => {})
      assert.match(err || '', /cần V753/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261210999998', 'migration_v753_zalo_blocked_phone_precheck')`)
    }
    await db.query('ALTER FUNCTION private.aka_agent_blocked_phone_on(public.auto_campaigns,bigint) RENAME TO tam_blocked_on')
    const missing = await db.query(V754.migration).then(() => null, e => e.message)
    await db.query('ROLLBACK').catch(() => {})
    assert.match(missing || '', /thiếu hàm private.aka_agent_blocked_phone_on/)
    await db.query('ALTER FUNCTION private.tam_blocked_on(public.auto_campaigns,bigint) RENAME TO aka_agent_blocked_phone_on')
    await db.query(V754.migration)
    for (const a of ['zalo_find_phone_user', 'zalo_message_stranger', 'zalo_add_friend']) {
      for (const ph of ['before_send', 'after_send']) assert.equal(await classify(a, SIG, ph), V754.CODE.code, `${a} ${ph}`)
    }
    const strip = p => { const q = { ...p }; for (const k of ['revisions', 'policy_ids']) delete q[k]; return q }
    for (const rt of ['desktop', 'fly', 'server']) {
      assert.deepEqual(strip(await policy(V754.CODE.code, 'zalo_message_stranger', rt)), strip(await policy(V754.BASE, 'zalo_message_stranger', rt)), `EXC07 ${rt}: như EXC01`)
    }
    const p = await policy(V754.CODE.code, 'zalo_message_stranger')
    assert.deepEqual([p.target_effect, p.quota_effect, p.target_streak_effect, p.campaign_effect, p.remaining_steps, p.detail_mode, p.log_template],
      ['hold', 'no_count', 'ignore', 'none', 'skip', 'suppress', '{message}'])
    const err = (await rows(`SELECT public_code, error_class, customer_title, customer_help FROM public.auto_error WHERE error_code = $1`, [V754.CODE.code]))[0]
    assert.deepEqual(err, { public_code: 'EXC07', error_class: 'target_permanent', customer_title: 'Bỏ qua vì tài khoản đã chặn người này', customer_help: null })
    const acl = (await rows(`SELECT proacl::text acl FROM pg_proc WHERE oid = to_regprocedure($1)`, [V754.RPC_SIG]))[0].acl
    assert.ok(!/(^|[{,])=X/.test(acl), `PUBLIC không gọi được: ${acl}`)
    pass('V754: thiếu V753 thì dừng; tín hiệu blocked_by_account ra EXC07 ở mọi bước / pha; chính sách y hệt EXC01; PUBLIC không gọi được hàm mới')

    // ---- 2. Lõi + RPC thật ----------------------------------------------------------------------------------------------
    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    let nextId = 754000
    const STAFF = 9754, ORG = 754
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query(`INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [STAFF])
    const newAccount = async ({ nick = null } = {}) => {
      const account = ++nextId
      let za = null
      if (nick) { za = ++nextId; await db.query(`INSERT INTO public.zalo_accounts(id, zalo_uid) VALUES ($1, $2)`, [za, nick]) }
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server, zalo_account_id)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false, $4)`, [account, STAFF, ORG, za])
      return account
    }
    const make = async ({ account, extra = {}, phones }) => {
      account ??= await newAccount()
      const campaign = ++nextId
      const extraSettings = { enableMessage: true, ...extra }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
        extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'SĐT', $2, $3, 'chờ xử lý', now() - interval '1 minute', false,
        $4, $5, 'Chào bạn', $6::jsonb, '[]'::jsonb)`, [campaign, ACTION, account, STAFF, ORG, JSON.stringify(extraSettings)])
      for (const [i, phone] of phones.entries()) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [++nextId, campaign, `Khách ${i + 1}`, phone])
      }
      return { account, campaign, extra: extraSettings }
    }
    // SĐT n → Zalo ID UID(n), Global ID g-n.
    const found = phone => { const n = Number(String(phone).slice(-5)); return E.normalizeZaloFoundUser({ userId: UID(n), display_name: `Lan ${n}`, zalo_name: `Lan ${n}`, globalId: `g-${n}` }) }
    let rpcCalls = 0
    const realBlocked = async ctx => {
      rpcCalls++
      const r = await rpc('SELECT public.aka_agent_engine_blocked_people_v1($1, $2) AS r', [ctx.targetRunId, ctx.leaseToken])
      if (r.ok !== true) throw new Error(`blocked_people: ${r.reason}`)
      return { enabled: r.enabled === true, uids: r.uids, globalIds: r.globalIds }
    }
    const run = async (c, b = {}) => {
      E.resetBlockedPeopleCache()
      rpcCalls = 0
      const calls = [], lines = [], traces = []
      const port = {
        findUser: async (_ctx, phone) => { calls.push(`find:${phone}`); return found(phone) },
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {},
        getUserProfile: async () => null,
        sendExclusionSnapshot: async () => { throw new Error('không dùng') },
        sendExclusionFacts: async () => ({}),
        labelMembership: async () => null, friendRequestStatus: async () => null,
        saveResolvedProfile: async () => {},
        isOptedOut: async (_ctx, identity) => { calls.push(`optout:${identity.phone ?? identity.globalId}`); return false },
        prepareOptOutLink: async () => ({ id: 'x', isOptedOut: false }),
        takeContentIndex: async () => 0,
        businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => { calls.push(`text:${uid}`); return { response: { msgId: 'mt' }, msgId: 'mt' } },
        prepareMedia: async () => [], sendMedia: async () => { throw new Error('không có tệp') },
        sendFriendRequest: async (_ctx, uid) => { calls.push(`friend:${uid}`); return {} },
        friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: 'Khách' }), mirrorLabel: async () => {}, changeAlias: async () => '',
        applyAkaBizTags: async () => 1,
        trace: event => traces.push(event),
        ...(b.noPort ? {} : { blockedPeople: b.blockedPeople ?? realBlocked })
      }
      const core = { id: c.campaign, actionId: ACTION, accountId: c.account, content: 'Chào bạn', extraSettings: c.extra, images: [], dataTargetSourceMode: null }
      const type = E.zaloCampaignType(ACTION)
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v754', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign, actionId: ACTION,
        campaignName: 'SĐT', accountName: 'Zalo', campaignNote: null, targetLabel: type.targetLabel,
        actionName: code => type.actionNames[code] ?? code, ...type.claimPlan(core),
        buildSteps: () => type.buildSteps(core, port, { account: { id: c.account, name: 'Zalo' } }),
        validateCampaign: () => type.validate?.(core, { zaloWeb: false }) ?? [],
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: b.stepTimeoutMs ?? 5000, heartbeatMs: HEARTBEAT_MS, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [c.campaign]))[0]
      return {
        result, calls, lines, traces, rpcCalls, campaign: camp.status,
        inputs: (await rows(`SELECT phone, status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id`, [c.campaign])),
        details: (await rows(`SELECT d.action_code, d.status, d.counts_toward_limit FROM public.auto_campaign_details d
          JOIN public.auto_campaign_input_data i ON i.id = d.input_data_id WHERE d.campaign_id = $1 ORDER BY d.id`, [c.campaign]))
          .map(d => `${d.action_code}|${d.status}|${d.counts_toward_limit}`)
      }
    }
    const sent = r => r.calls.filter(x => x.startsWith('text:')).map(x => Number(x.slice(-4)))

    // Tài khoản chặn người 2 (zalo_users theo Zalo ID, đuôi _0), người 3 (bảng Chat theo Global ID), người 5 (Global ID không tin được: không
    // tính), người 4 không chặn, người 6 cờ trống. Mỗi kịch bản một tài khoản riêng (hạn mức mỗi giờ của tài khoản).
    let chatId = 90
    const blockedAccount = async () => {
      const nick = `nick-${++nextId}`
      const account = await newAccount({ nick })
      await db.query(`INSERT INTO public.zalo_users(account_id, zalo_uid, global_id, is_blocked, raw_payload) VALUES
        ($1, $2, 'g-2', 1, '{"userId":"x"}'), ($1, 'khac-5', 'g-5', 1, '{"zaloGroupId":"grp"}'), ($1, $3, 'g-4', 0, '{"userId":"x"}'),
        ($1, $4, 'g-6', NULL, '{"userId":"x"}')`, [account, `${UID(2)}_0`, UID(4), UID(6)])
      const chat = ++chatId
      await db.query(`INSERT INTO public.chat_zalo_account(id, zalo_id, global_id) VALUES ($1, $2, 'gn')`, [chat, nick])
      await db.query(`INSERT INTO public.chat_zalo_account_organization(chat_zalo_account_id, organization_id, auto_account_id) VALUES ($1, $2, $3)`, [chat, ORG, account])
      await db.query(`INSERT INTO public.chat_zalo_account_user(chat_zalo_account_id, zalo_id, global_id, is_blocked) VALUES ($1, 'khac-3', 'g-3', true), ($1, 'khac-7', 'g-7', false)`, [chat])
      return { account, nick }
    }
    const { account: A, nick: NICK } = await blockedAccount()
    const r1 = await run(await make({ account: A, extra: { enableAddFriend: true }, phones: [1, 2, 3, 4, 5, 6, 7].map(PHONE) }))
    assert.deepEqual(sent(r1), [1, 4, 5, 6, 7], JSON.stringify(r1.calls))
    assert.deepEqual(r1.calls.filter(x => x.startsWith('friend:')).map(x => Number(x.slice(-4))), [1, 4, 5, 6, 7], 'kết bạn của người bị chặn cũng không chạy')
    assert.equal(r1.calls.filter(x => x.startsWith('find:')).length, 7, 'mọi data vẫn tra số')
    assert.equal(r1.calls.some(x => x === `optout:${PHONE(2)}` || x === `optout:${PHONE(3)}`), false, 'người bị chặn: không gọi DB từ chối nhận tin')
    assert.equal(r1.rpcCalls, 1, 'danh sách đọc một lần mỗi lượt')
    assert.deepEqual(r1.inputs.map(i => [i.status, i.note]).filter((_, i) => i === 1 || i === 2), [['tạm dừng', `${NOTE} (EXC07)`], ['tạm dừng', `${NOTE} (EXC07)`]])
    assert.deepEqual(r1.inputs.filter((_, i) => i !== 1 && i !== 2).map(i => i.status), ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành'])
    const skipLines = r1.lines.filter(l => l.startsWith('🚫 Bỏ qua'))
    assert.deepEqual(skipLines, [`🚫 Bỏ qua "${PHONE(2)}": ${NOTE} (EXC07)`, `🚫 Bỏ qua "${PHONE(3)}": ${NOTE} (EXC07)`], JSON.stringify(r1.lines))
    assert.equal(r1.campaign, 'hoàn thành')
    assert.equal(r1.details.filter(d => d.startsWith('zalo_find_phone_user|thành công')).length, 7, 'dòng lịch sử Tìm SĐT vẫn ghi cho người bị chặn')
    pass(`lõi + V754: người bị chặn theo Zalo ID / Global ID bảng Chat bị bỏ sau Tìm SĐT (data tạm dừng, ghi chú, dòng 🚫 EXC07), không nhắn tin / kết bạn; Global ID không tin được, cờ trống, không chặn thì gửi; đọc danh sách 1 lần`)

    // Tài khoản B cùng nick với A (bản Server cùng nick): thấy danh sách chặn của A.
    const B = await newAccount({ nick: NICK })
    const r2 = await run(await make({ account: B, phones: [2, 3, 4].map(PHONE) }))
    assert.deepEqual(sent(r2), [4])
    pass('tài khoản cùng nick dùng chung danh sách chặn')

    // Bỏ tích (JSON false): không đọc danh sách, gửi hết. Chuỗi "false" vẫn là tích (như V729 / V753).
    const r3 = await run(await make({ account: (await blockedAccount()).account, extra: { zaloSkipBlockedByAccount: false }, phones: [2, 3].map(PHONE) }))
    assert.deepEqual(sent(r3), [2, 3])
    assert.equal(r3.rpcCalls, 0)
    const r3b = await run(await make({ account: (await blockedAccount()).account, extra: { zaloSkipBlockedByAccount: 'false' }, phones: [2].map(PHONE) }))
    assert.deepEqual(sent(r3b), [])
    pass('bỏ tích thì gửi và không đọc danh sách; khoá kiểu chữ "false" vẫn là tích')

    // Chỉ kết bạn (không nhắn tin): bước này không chạy (như tầng 1).
    const r4 = await run(await make({ account: (await blockedAccount()).account, extra: { enableMessage: false, enableAddFriend: true }, phones: [2].map(PHONE) }))
    assert.deepEqual(r4.calls.filter(x => x.startsWith('friend:')).length, 1)
    assert.equal(r4.rpcCalls, 0)
    pass('chiến dịch chỉ kết bạn: không kiểm (như tầng 1)')

    // Công tắc tắt: DB trả enabled false, gửi hết (đọc danh sách vẫn 1 lần).
    await db.query(`INSERT INTO public.auto_system_settings(key, value) VALUES ('campaign.skip_blocked_by_account', 'off')`)
    const r5 = await run(await make({ account: (await blockedAccount()).account, phones: [2, 3].map(PHONE) }))
    assert.deepEqual(sent(r5), [2, 3])
    assert.equal(r5.rpcCalls, 1)
    await db.query(`DELETE FROM public.auto_system_settings WHERE key = 'campaign.skip_blocked_by_account'`)
    pass('công tắc campaign.skip_blocked_by_account = off: gửi như thường')

    // Tài khoản không chặn ai: DB trả enabled false.
    const r6 = await run(await make({ phones: [2, 3].map(PHONE) }))
    assert.deepEqual(sent(r6), [2, 3])
    pass('tài khoản không chặn ai: gửi như thường')

    // Nơi chạy chưa có cổng (bản cũ) / đọc lỗi (DB chưa có V754): gửi như thường, đọc lỗi thì ghi vết và không đọc lại trong 1 phút.
    const r7 = await run(await make({ account: (await blockedAccount()).account, phones: [2, 3].map(PHONE) }), { noPort: true })
    assert.deepEqual(sent(r7), [2, 3])
    let failCalls = 0
    const r8 = await run(await make({ account: (await blockedAccount()).account, phones: [2, 3, 4].map(PHONE) }), { blockedPeople: async () => { failCalls++; throw new Error('Could not find the function public.aka_agent_engine_blocked_people_v1') } })
    assert.deepEqual(sent(r8), [2, 3, 4])
    assert.equal(failCalls, 1, 'đọc lỗi: không đọc lại cho từng data')
    assert.equal(r8.traces.filter(t => t.type === 'blocked_people_failed').length, 1)
    const r8b = await run(await make({ account: (await blockedAccount()).account, phones: [2].map(PHONE) }), { blockedPeople: async () => new Promise(() => {}) })
    assert.deepEqual(sent(r8b), [2], 'đọc treo: hết 15 giây thì gửi')
    pass('nơi chạy chưa có cổng / đọc lỗi / đọc treo: gửi như thường, không đọc lại cho từng data')

    // RPC: lease sai / lượt đã đóng thì từ chối.
    const run9 = await db.query(`SELECT id, lease_token FROM public.auto_engine_target_runs WHERE completed_at IS NOT NULL ORDER BY id DESC LIMIT 1`)
    const closed = await rpc('SELECT public.aka_agent_engine_blocked_people_v1($1, $2) AS r', [run9.rows[0].id, run9.rows[0].lease_token])
    assert.deepEqual(closed, { ok: false, reason: 'run_closed' })
    const bad = await rpc('SELECT public.aka_agent_engine_blocked_people_v1($1, gen_random_uuid()) AS r', [run9.rows[0].id])
    assert.equal(bad.ok, false)
    assert.deepEqual(await rpc('SELECT public.aka_agent_engine_blocked_people_v1(NULL, NULL) AS r'), { ok: false, reason: 'invalid_request' })
    pass('RPC: lượt đã đóng / lease sai / thiếu tham số thì từ chối')

    // Gỡ rồi apply lại.
    await db.query(V754.rollback)
    assert.equal(await classify('zalo_message_stranger', SIG), 'err_network_offline')
    assert.equal(await val(`SELECT to_regprocedure($1) IS NULL`, [V754.RPC_SIG]), true)
    const r10 = await run(await make({ account: (await blockedAccount()).account, phones: [2].map(PHONE) }))
    assert.deepEqual(sent(r10), [2], 'sau khi gỡ: đọc lỗi, gửi như thường')
    const again = await db.query(V754.rollback).then(() => null, e => e.message)
    await db.query('ROLLBACK').catch(() => {})
    assert.match(again || '', /Chưa có V754/)
    await db.query(V754.migration)
    assert.equal(await classify('zalo_message_stranger', SIG), V754.CODE.code)
    const r11 = await run(await make({ account: (await blockedAccount()).account, phones: [1, 2].map(PHONE) }))
    assert.deepEqual(sent(r11), [1])
    pass('gỡ: hàm và mã bỏ, lõi gửi như thường; gỡ lần hai bị chặn; apply lại được')

    // ---- 3. Hiệu năng (--perf): mức xấu nhất 5.000 người bị chặn ở mỗi nơi, nền 300.000 dòng zalo_users ------------------------
    if (process.argv.includes('--perf')) {
      const stat = xs => { const a = [...xs].sort((x, y) => x - y); const q = p => a[Math.min(a.length - 1, Math.floor(p * a.length))]
        return { n: a.length, avg: +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(3), p50: +q(0.5).toFixed(3), p99: +q(0.99).toFixed(3), max: +a[a.length - 1].toFixed(3) } }
      const SIZE = Number(process.env.V754_PERF_BLOCKED || 5000)
      await db.query(`INSERT INTO public.zalo_users(account_id, zalo_uid, global_id, is_blocked, raw_payload)
        SELECT 900000 + (g % 3000), 'bg-' || g, 'bgg-' || g, CASE WHEN g % 97 = 0 THEN 1 END, '{"userId":"x"}'::jsonb FROM generate_series(1, 300000) g`)
      const P = await newAccount({ nick: 'nick-perf' })
      await db.query(`INSERT INTO public.zalo_users(account_id, zalo_uid, global_id, is_blocked, phone_number, raw_payload)
        SELECT $1, 'p-' || g || '_0', 'pg-' || g, 1, '0912' || lpad(g::text, 6, '0'), '{"userId":"x"}'::jsonb FROM generate_series(1, $2) g`, [P, SIZE])
      await db.query(`INSERT INTO public.zalo_users(account_id, zalo_uid, global_id, is_blocked, raw_payload)
        SELECT $1, 'q-' || g, 'qg-' || g, NULL, '{"userId":"x"}'::jsonb FROM generate_series(1, 50000) g`, [P])
      await db.query(`INSERT INTO public.chat_zalo_account(id, zalo_id, global_id) VALUES (9999, 'nick-perf', 'gp')`)
      await db.query(`INSERT INTO public.chat_zalo_account_organization(chat_zalo_account_id, organization_id, auto_account_id) VALUES (9999, $1, $2)`, [ORG, P])
      await db.query(`INSERT INTO public.chat_zalo_account_user(chat_zalo_account_id, zalo_id, global_id, is_blocked, phone_number)
        SELECT 9999, 'pc-' || g, 'pcg-' || g, true, '0913' || lpad(g::text, 6, '0') FROM generate_series(1, $1) g`, [SIZE])
      await db.query('ANALYZE public.zalo_users; ANALYZE public.chat_zalo_account_user; ANALYZE public.chat_zalo_account_organization')
      const few = (await blockedAccount()).account
      const report = {}

      // a) Tầng 1 (V753): phần V753 thêm vào hàm nhận lượt là blocked_phone_on (mỗi lần nhận) và blocked_phone_match (mỗi data ứng viên khi
      //    bật). Đo trong DB, không tính mạng; data không khớp ai nên phải xét hết người bị chặn (trường hợp xấu nhất).
      if (!(await val(`SELECT to_regprocedure('private.aka_agent_blocked_phone_match(public.auto_campaigns,bigint,text,text)') IS NOT NULL`))) {
        if (!(await val(`SELECT to_regprocedure('public.normalize_phone(text)') IS NOT NULL`))) await db.query(LIVE('normalize-phone-live-20261210.sql'))
        await db.query(`CREATE TABLE IF NOT EXISTS private.auto_zalo_phone_identity (phone text PRIMARY KEY, global_id text)`)
        await db.query(V753.BLOCKED_MATCH)
      }
      await db.query(`CREATE TEMP TABLE perf_t (k text, ms float8)`)
      const t1 = async account => {
        const c = await make({ account, phones: [PHONE(1)] })
        await db.query('TRUNCATE perf_t')
        await db.query(`DO $p$ DECLARE c public.auto_campaigns; t0 timestamptz; b boolean; v text; BEGIN
          SELECT * INTO c FROM public.auto_campaigns WHERE id = ${Number(c.campaign)};
          FOR g IN 1..300 LOOP
            t0 := clock_timestamp(); b := private.aka_agent_blocked_phone_on(c, ${Number(account)});
            INSERT INTO perf_t VALUES ('on', extract(epoch FROM clock_timestamp() - t0) * 1000);
            t0 := clock_timestamp(); v := private.aka_agent_blocked_phone_match(c, ${Number(account)}, '0988' || lpad(g::text, 6, '0'), 'zz-' || g);
            INSERT INTO perf_t VALUES ('match', extract(epoch FROM clock_timestamp() - t0) * 1000);
          END LOOP; END $p$`)
        const r = await rows(`SELECT k, array_agg(ms) ms FROM perf_t GROUP BY k`)
        return Object.fromEntries(r.map(x => [x.k === 'on' ? 'blocked_on' : 'blocked_match', stat(x.ms.map(Number))]))
      }
      report.tang1_5000 = await t1(P)
      report.tang1_it = await t1(few)
      report.tang1_khong_chan = await t1(await newAccount())

      // b) RPC V754 (một lần mỗi lượt): nối tiếp và 12 kết nối song song, trên lượt thật đang mở.
      const extra = []
      for (let i = 0; i < 12; i++) extra.push(await connect())
      const timeRpc = async (ctx, label) => {
        const serial = []
        const sizes = new Set()
        for (let i = 0; i < 200; i++) { const t = performance.now(); const r = await rpc('SELECT public.aka_agent_engine_blocked_people_v1($1, $2) AS r', [ctx.targetRunId, ctx.leaseToken]); serial.push(performance.now() - t); sizes.add(`${r.ok}:${r.reason ?? ''}:${r.uids?.length}`) }
        assert.deepEqual([...sizes], [`true::${label === 'rpc_5000' ? 5000 : 0}`], 'mọi lần đo trên lượt còn mở')
        const par = []
        const t0 = performance.now()
        await Promise.all(extra.map(async c => { for (let i = 0; i < 25; i++) { const t = performance.now(); const r = (await c.query('SELECT public.aka_agent_engine_blocked_people_v1($1, $2) AS r', [ctx.targetRunId, ctx.leaseToken])).rows[0].r; par.push(performance.now() - t); assert.equal(r.ok, true) } }))
        report[label] = { serial: stat(serial), parallel12: stat(par), parallel_calls_per_s: Math.round(par.length / ((performance.now() - t0) / 1000)) }
        return realBlocked(ctx)
      }
      let size = null
      await run(await make({ account: P, phones: [PHONE(11)] }), { stepTimeoutMs: 300000, blockedPeople: async ctx => { const v = await timeRpc(ctx, 'rpc_5000'); size = { uids: v.uids.length, globalIds: v.globalIds.length }; return v } })
      assert.deepEqual(size, { uids: Math.min(5000, SIZE * 2), globalIds: Math.min(5000, SIZE * 2) }, 'lõi nhận đủ danh sách (trần 5.000 mỗi loại)')
      await run(await make({ account: await newAccount(), phones: [PHONE(12)] }), { stepTimeoutMs: 300000, blockedPeople: ctx => timeRpc(ctx, 'rpc_khong_chan') })
      for (const c of extra) await c.end()

      // c) Lõi: dựng danh sách một lần mỗi lượt rồi so trên máy.
      const big = { enabled: true, uids: Array.from({ length: SIZE * 2 }, (_, i) => `u-${i}`), globalIds: Array.from({ length: SIZE * 2 }, (_, i) => `g-${i}`) }
      E.resetBlockedPeopleCache()
      const ctx = { targetRunId: 1, leaseToken: 'perf', target: { id: 1 }, signal: new AbortController().signal, remainingMs: () => 60000 }
      const camp = { id: 1, actionId: ACTION, extraSettings: { enableMessage: true } }
      let t = performance.now()
      await E.checkBlockedPerson({ blockedPeople: async () => big }, ctx, { campaign: camp, uid: 'x', globalId: 'y' })
      const first = performance.now() - t
      t = performance.now()
      let hits = 0
      for (let i = 0; i < 100000; i++) if (await E.checkBlockedPerson({ blockedPeople: async () => big }, ctx, { campaign: camp, uid: `u-${i * 7}`, globalId: `z-${i}` })) hits++
      report.loi = { first_call_ms: +first.toFixed(2), per_lookup_us: +((performance.now() - t) * 1000 / 100000).toFixed(2), hits }
      console.log('PERF', JSON.stringify(report, null, 1))
      pass('hiệu năng: đã đo (xem PERF)')
    }
  } finally {
    await db.end().catch(() => {})
    stop()
  }
  console.log(`${checks} nhóm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
