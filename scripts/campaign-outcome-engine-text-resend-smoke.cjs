#!/usr/bin/env node
// Nhắn người lạ: album đã tới mà Zalo từ chối phần chữ vì gửi quá nhanh (127) → lõi chờ 6 phút rồi gửi lại ĐÚNG PHẦN CHỮ một lần, trong cùng lượt data.
// Lõi engine thật (packages/campaign-engine) + cổng Zalo giả + đồng hồ ảo, trên PostgreSQL 17 có chuỗi V495 → V769 (thân hàm như production).
// Kiểm: gửi lại được / vẫn bị chặn / tắt công tắc; dừng trong lúc chờ (tạm dừng trên máy, trên Web, thoát app, mất lease, máy ngủ, quá giờ dừng trong
// ngày) thì không gửi và ghi đúng như khi tắt công tắc; loại khác (bạn bè, group, mã khác, một ảnh, chữ trước ảnh) không đổi; chạy ngẫu nhiên có lỗi
// tiêm: không người nhận nào nhận hai album hay hai phần chữ.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-text-resend-smoke.cjs [--seeds 40] [--full]
// --full: DB dựng bằng bộ kịch bản với mọi hàm engine như production (chạy cùng lúc, dấu bộ cũ, job dọn V761…) thay cho chuỗi ngắn.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V769 = require('./build-v769-sql.cjs')
const V759 = require('./build-v759-sql.cjs')
const V732 = require('./build-v732-sql.cjs')
const V727 = require('./build-v727-sql.cjs')
const V725 = require('./build-v725-sql.cjs')
const V698 = require('./build-v698-sql.cjs')
const V687 = require('./build-v687-sql.cjs')
const V677 = require('./build-v677-sql.cjs')
const V601 = require('./build-v601-sql.cjs')
const V581 = require('./build-v581-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})


const FULL = process.argv.includes('--full')
const SEEDS = Number((process.argv[process.argv.indexOf('--seeds') + 1]) || 0) || 40
const PORT = Number(process.env.RESEND_TEST_PORT || (FULL ? 55773 : 55771))
const WAIT_MS = 360_000
// Lệch với 6 phút chờ: không có nhịp tim nào rơi đúng lúc sắp gửi, nên việc hỏi lại DB ngay trước khi gửi phải tự đứng được.
const HEARTBEAT_MS = 70_000
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-resend-'))
  const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] })
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, 'packages/campaign-engine/tsconfig.json'), '--outDir', out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('tsc: ' + (r.stdout || r.stderr))
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  return import(pathToFileURL(path.join(out, 'index.js')).href)
}

const V679_TEXT = 'Người nhận nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'
const V679_DATA = `UPDATE public.auto_outcome_policies SET target_effect = 'hold', log_template = '${V679_TEXT}', campaign_note_template = '${V679_TEXT}'
  WHERE error_code = 'err_engine_zalo_uid_other_account' AND action_code IS NULL`
const guardFunction = `CREATE SCHEMA IF NOT EXISTS private;
  ${V698.GUARD_OLD};
  REVOKE ALL ON FUNCTION ${V698.GUARD_SIG} FROM PUBLIC`


/**
 * Đồng hồ ảo: lần ngủ của lượt chạy đẩy thời gian lên, nhịp tim tới hạn thì chạy. hooks: [{ at, fn }] chạy khi thời gian ảo (tính từ lúc bắt đầu chờ
 * gửi lại chữ) vượt mốc at; fn trả { jump } thì thời gian nhảy thêm (máy ngủ).
 */
function virtualClock(hooks = []) {
  let now = Date.now(), waitStart = null
  const beats = [], pending = [...hooks]
  const settle = () => new Promise(resolve => setTimeout(resolve, 4))
  const clock = {
    slept: 0,
    waited: () => waitStart === null ? 0 : now - waitStart,
    startWait() { waitStart = now },
    now: () => now,
    sleep: (ms, signal) => new Promise((resolve, reject) => {
      if (signal?.aborted) return resolve(false)
      if (ms === HEARTBEAT_MS) {
        const beat = { due: now + ms, resolve }
        beats.push(beat)
        signal?.addEventListener('abort', () => resolve(false), { once: true })
        return
      }
      ;(async () => {
        now += ms; clock.slept += ms
        while (pending.length && waitStart !== null && now - waitStart >= pending[0].at) {
          const effect = await pending.shift().fn()
          if (effect?.jump) now += effect.jump
        }
        let fired = false
        for (const beat of beats.splice(0)) { if (beat.due <= now) { fired = true; beat.resolve(true) } else beats.push(beat) }
        // Nhịp tim gọi DB thật: cho nó chạy xong trước khi thời gian ảo đi tiếp (chỉ cần ở các giây có nhịp tim).
        if (fired) { for (let i = 0; i < 4; i++) await settle() } else await new Promise(r => setImmediate(r))
        resolve(!signal?.aborted)
      })().catch(reject)
    })
  }
  return clock
}

async function main() {
  const E = await loadEngine()

  // ---- 1. Hàm thuần --------------------------------------------------------------------------------------------------------
  const vn = hhmm => new Date(`2026-12-12T${hhmm}:00+07:00`)
  for (const [now, stop, expected] of [['09:00', null, true], ['23:50', null, true], ['23:53', null, false], ['23:58', null, false], ['17:50', '18:00', true],
    ['17:54', '18:00', false], ['17:54', '18:00:00', false], ['18:10', '18:00', false], ['00:05', '', true], ['07:30', '7:33', false], ['09:00', 'sai', true]]) {
    assert.equal(E.withinDispatchDay(vn(now), WAIT_MS, stop), expected, `${now} / ${stop}`)
  }
  assert.equal(E.withinDispatchDay(new Date(NaN), WAIT_MS, null), false)
  assert.equal(E.ZALO_TEXT_RESEND_WAIT_MS, WAIT_MS)
  assert.deepEqual(E.parseZaloMediaSendSwitches({ value: '{"resendText": false}' }), { ...E.ZALO_MEDIA_SEND_DEFAULT_SWITCHES, resendText: false })
  assert.equal(E.parseZaloMediaSendSwitches(null).resendText, true)
  assert.deepEqual(E.disabledZaloMediaSwitches({ ...E.ZALO_MEDIA_SEND_DEFAULT_SWITCHES, resendText: false }), ['resendText'])
  pass('hàm thuần: giờ dừng trong ngày (giờ Việt Nam, không cài thì 23:59), công tắc resendText (thiếu = bật)')

  const { connect, stop } = startCluster({ port: PORT, label: 'aka-resend-', timeoutMs: 900_000 })
  const db = await connect()
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows
  const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
  const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
  const fnMd5 = async sig => md5(await val(`SELECT pg_get_functiondef('${sig}'::regprocedure)`))
  /** Chuỗi ngắn như bài kiểm V769, với thân report_v1 sau V769. */
  const shortChain = async () => {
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
    await db.query(V581.migration)
    await db.query(V601.migration)
    await db.query(V677.migration)
    await db.query(V679_DATA)
    await db.query('SET check_function_bodies = off')
    await db.query(V687.REPORT_NEW_DEF)
    await db.query(V687.NEW)
    await db.query(guardFunction)
    const cut = (from, to) => V698.migration.slice(V698.migration.indexOf(from), V698.migration.indexOf(to))
    await db.query(cut('INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
    await db.query(V698.NEW); await db.query(V698.REPORT_NEW_DEF); await db.query(V698.GUARD_NEW)
    await db.query(V725.POLICY_SQL)
    await db.query(V727.POLICY_SQL)
    await db.query(V732.REPORT_NEW_DEF)
    await db.query(V759.migration.slice(V759.migration.indexOf('INSERT INTO public.auto_error'), V759.migration.indexOf('CREATE OR REPLACE FUNCTION')))
    await db.query(V759.NEW); await db.query(V759.HELPER)
    await db.query('ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS streak_after_delivery text')
    await db.query(V769.CAUSE_STUB)
    await db.query(V769.REPORT_NEW_DEF)
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V769.REPORT_SIG)], [V759.NEW_MD5, V769.REPORT_NEW_MD5])
  }
  /** Mọi hàm engine như production: bộ dựng của bộ kịch bản sự cố (V761 có tác dụng khi build-v761-sql.cjs có trong repo). */
  const fullChain = async () => {
    for (const key of ['FACEBOOK_MIGRATIONS', 'TARGET_CHECK', 'ORPHAN_RUNS', 'PARALLEL_RUN', 'ACCOUNT_HOLD', 'V687', 'V698', 'V732', 'V759', 'V769']) process.env[`SCENARIO_${key}`] = '1'
    if (fs.existsSync(path.join(ROOT, 'scripts/build-v761-sql.cjs'))) process.env.SCENARIO_ORPHAN_CAMPAIGN = '1'
    const notes = []
    await require('./engine-v2-scenarios/bootstrap.cjs').bootstrap(db, notes)
    const skipped = notes.filter(note => /không apply được/.test(note) && !/migration_v51[34]_/.test(note))   // cổng Desktop và danh mục trạng thái: không dính gửi tin
    assert.deepEqual(skipped, [], 'mọi bước dựng đều chạy')
    console.log('     DB như production:', notes.slice(-6).map(n => n.split(' ')[0]).join(', '), '· close_stale', (await fnMd5('public.aka_agent_engine_close_stale_v1(integer)')).slice(0, 8))
  }
  try {
    await (FULL ? fullChain() : shortChain())

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9771, ORG = 771
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 771000
    const make = async ({ images = ['/x/a.jpg', '/x/b.jpg'], n = 1, content = 'Chào #{FULL_NAME}', extra: more = {}, action = 'zalo_message_phone', dailyStopTime = null } = {}) => {
      const account = ++nextId, campaign = ++nextId, byUid = action !== 'zalo_message_phone'
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const extra = { enableMessage: true, ...more }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
        extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Nhắn tin', $8, $2, 'chờ xử lý', now() - interval '1 minute', false,
        $3, $4, $7, $5::jsonb, $6::jsonb)`, [campaign, account, STAFF, ORG, JSON.stringify(extra), JSON.stringify(images), content, action])
      for (let i = 1; i <= n; i++) {
        const key = String(i).padStart(2, '0')
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, uid, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, 'Khách', $3, $4, 'chờ xử lý', false)`, [++nextId, campaign, byUid ? null : `09120000${key}`, byUid ? `71234567890123456${key}` : null])
      }
      return { account, campaign, images, extra, content, action, dailyStopTime }
    }
    const zalo = (code, message = 'Tin nhắn bị trùng lặp hoặc gửi quá nhanh') => E.zaloPortErrorFrom(Object.assign(new Error(message), { code }), { operation: 'send', answered: true })
    const network = () => E.zaloPortErrorFrom(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }), { operation: 'send', answered: false })
    /**
     * b.text(i, uid): lỗi của lần gửi chữ thứ i (null = gửi được, 'hang' = treo tới khi bị huỷ); b.resend: công tắc; b.hooks: việc xảy ra trong lúc chờ;
     * b.stopFlag: yêu cầu tạm dừng còn trên máy. Trả thêm waits: mỗi lần chờ kéo dài bao lâu (thời gian ảo) trước lần gửi chữ kế tiếp.
     */
    const run = async (c, b = {}) => {
      const lines = [], traces = [], sent = [], calls = [], engagement = []
      const clock = virtualClock(b.hooks ?? [])
      const controller = b.controller ?? new AbortController()
      let nText = 0, nMedia = 0
      const uidOf = ctx => ctx.state.zaloTarget?.uid
      const port = {
        findUser: async (_ctx, phone) => E.normalizeZaloFoundUser({ userId: `uid-${phone}`, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${phone}` }),
        getUserProfile: async (_ctx, uid) => E.normalizeZaloFoundUser({ userId: uid, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${uid}` }),
        saveResolvedProfile: async () => {},
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, isOptedOut: async () => false,
        takeContentIndex: async () => 0, businessNow: b.businessNow ?? (async () => vn('10:00')),
        sendText: async (ctx, uid, message, _type, stepKey = 'send_content') => {
          calls.push({ kind: 'text', uid, stepKey, message, waited: clock.waited() })
          const failure = b.text?.(++nText, uid)
          if (failure === 'hang') await new Promise((_resolve, reject) => ctx.signal.aborted ? reject(ctx.signal.reason)
            : ctx.signal.addEventListener('abort', () => reject(ctx.signal.reason), { once: true }))
          if (failure) throw failure
          sent.push(`text:${uid}`)
          return { response: { msgId: `mt-${uid}` }, msgId: `mt-${uid}` }
        },
        prepareMedia: async (_ctx, items) => items.map(item => ({ name: E.campaignMediaName(item), ref: `/tmp/${E.campaignMediaName(item)}` })),
        sendMedia: async (_ctx, input) => {
          calls.push({ kind: 'media', uid: input.threadId, stepKey: input.stepKey, message: input.message ?? null })
          const failure = b.media?.(++nMedia, input.threadId)
          if (failure) throw failure
          sent.push(`media:${input.threadId}`)
          return { response: { msgId: `mm-${input.threadId}` }, msgId: `mm-${input.threadId}` }
        },
        mediaSendSettings: () => ({ retryInPlace: true, ...(b.resend === undefined ? {} : { resendText: b.resend }) }),
        engagementBegin: (_ctx, uid) => { engagement.push(`begin:${uid}`); return { revision: 'r1', sentAt: new Date().toISOString(), accountZaloUid: 'own', operationId: `op-${engagement.length}` } },
        engagementAbandon: () => { engagement.push('abandon') }, engagementStage: () => { engagement.push('stage') }, engagementRegister: () => {},
        sendFriendRequest: async () => ({}), rewriteMessage: async (_ctx, content) => content, friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {}, changeAlias: async () => '', applyAkaBizTags: async () => 1
      }
      const core = { id: c.campaign, actionId: c.action, accountId: c.account, content: c.content, extraSettings: c.extra,
        images: c.images, dataTargetSourceMode: null, dailyStopTime: c.dailyStopTime }
      const type = E.zaloCampaignType(c.action)
      const seenClaims = { heartbeats: 0 }
      const result = await E.runUnit({
        data: { ...data, heartbeat: async (...args) => { seenClaims.heartbeats++; if (b.heartbeat) await b.heartbeat(seenClaims.heartbeats); return data.heartbeat(...args) } },
        journal: new E.MemoryJournal(), clock,
        events: { progress: l => { lines.push(l.text) }, trace: e => { traces.push(e); if (e.type === 'step_resume_wait') clock.startWait() } }
      }, {
        runnerId: 'desktop:resend', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign,
        campaignName: 'Nhắn tin', accountName: 'Zalo', campaignNote: null, targetLabel: type.targetLabel,
        actionName: code => type.actionNames[code] ?? code, ...type.claimPlan(core),
        buildSteps: () => type.buildSteps(core, port, { account: { id: c.account, name: 'Zalo' }, mediaStepTimeoutMs: b.mediaStepTimeoutMs ?? 600000 }),
        validateCampaign: () => type.validate?.(core, { zaloWeb: false }) ?? [],
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: b.pace ?? 0 }, stepTimeoutMs: b.stepTimeoutMs ?? 5000, heartbeatMs: HEARTBEAT_MS, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] },
        drainTimeoutMs: 5000, shouldStopAfterTarget: () => b.stopFlag?.value === true
      }, controller.signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      const details = await rows(`SELECT status, error_code, log, counts_toward_limit, data FROM public.auto_campaign_details
        WHERE campaign_id = $1 AND action_code IN ('zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group') ORDER BY id`, [c.campaign])
      return {
        result, lines, traces, sent, calls, engagement, clock, status: camp.status, note: camp.note,
        texts: calls.filter(x => x.kind === 'text'), medias: calls.filter(x => x.kind === 'media'),
        inputs: await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign]), details,
        locks: await rows(`SELECT action_code, disabled_error_code, round(extract(epoch FROM date_enable - now()) / 60)::int AS minutes FROM public.auto_account_action_status
          WHERE account_id = $1 AND is_disable AND date_enable > now() ORDER BY action_code`, [c.account]),
        used: Number(await val(`SELECT coalesce((SELECT sum(count_action_in_day) FROM public.auto_account_action_status WHERE account_id = $1
          AND action_code IN ('zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group')), 0)`, [c.account])),
        open: Number(await val('SELECT count(*) FROM public.auto_engine_target_runs WHERE campaign_id = $1 AND completed_at IS NULL', [c.campaign])),
        lease: Number(await val('SELECT count(*) FROM public.auto_engine_leases WHERE account_id = $1', [c.account])),
        outcomes: await rows(`SELECT error_code, phase, delivery_state FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code IS NOT NULL ORDER BY created_at, result_key`, [c.campaign])
      }
    }
    const NOTICE = /^⏳ .* nhưng Zalo chưa cho gửi chữ, 6 phút nữa gửi lại phần chữ$/u
    /** Kết quả để so với lúc tắt công tắc: mọi thứ ghi vào DB, trừ dấu đo data.resume. */
    const recorded = r => ({
      status: r.status, note: r.note?.replace(/\d{2}:\d{2}( \d{2}\/\d{2})?/g, 'HH:mm'), inputs: r.inputs, locks: r.locks, used: r.used, open: r.open, outcomes: r.outcomes,
      details: r.details.map(d => ({ status: d.status, error: d.error_code, log: d.log, counts: d.counts_toward_limit,
        partial: d.data.partialSend?.stage ?? null })), lines: r.lines.filter(l => !NOTICE.test(l)).map(l => l.replace(/\d{2}:\d{2}( \d{2}\/\d{2})?/g, 'HH:mm'))
    })
    const first127 = i => i === 1 ? zalo(127) : null

    // ---- 2. Hôm nay (công tắc tắt) ----------------------------------------------------------------------------------------
    const off = await run(await make(), { text: first127, resend: false })
    assert.deepEqual([off.sent, off.texts.length, off.inputs[0].status, off.used], [['media:uid-0912000001'], 1, 'hoàn thành', 1])
    assert.deepEqual([off.details[0].status, off.details[0].error_code, off.details[0].data.partialSend.stage, off.details[0].data.resume], ['thất bại', 'err_zalo_127_message_stranger', 'content_after_media', undefined])
    assert.deepEqual(off.locks, [{ action_code: 'zalo_message_stranger', disabled_error_code: 'err_zalo_127_message_stranger', minutes: 30 }])
    assert.ok(!off.lines.some(l => NOTICE.test(l)))
    const today = recorded(off)
    console.log('     tắt công tắc:', off.lines.filter(l => /⚠️|⏳/.test(l)).join(' | '))
    pass('tắt công tắc: y như hôm nay (album đã tới, chữ bị 127, "thất bại", tính một lượt, khoá nhắn người lạ 30 phút, không gửi lại)')

    // ---- 3. Gửi lại được ---------------------------------------------------------------------------------------------------
    const ok = await run(await make({ n: 2 }), { text: first127 })
    assert.deepEqual(ok.sent, ['media:uid-0912000001', 'text:uid-0912000001', 'media:uid-0912000002', 'text:uid-0912000002'], ok.lines.join('\n'))
    assert.deepEqual(ok.texts.map(x => x.stepKey), ['send_content', 'send_content-retry1', 'send_content'])
    assert.equal(ok.texts[1].message, ok.texts[0].message, 'đúng nội dung của lần đầu')
    assert.ok(ok.texts[1].waited >= WAIT_MS && ok.texts[1].waited < WAIT_MS + 5000, String(ok.texts[1].waited))
    assert.deepEqual(ok.details.map(d => [d.status, d.error_code, d.counts_toward_limit]), [['thành công', null, true], ['thành công', null, true]])
    assert.deepEqual(ok.details[0].data.resume, { kind: 'text_after_media', waitMs: WAIT_MS, result: 'sent' })
    assert.deepEqual([ok.details[0].data.partialSend, ok.details[0].data.response.responses.length, ok.details[1].data.resume], [undefined, 2, undefined])
    assert.deepEqual([ok.used, ok.locks, ok.open, ok.inputs.map(x => x.status), ok.status, ok.outcomes], [2, [], 0, ['hoàn thành', 'hoàn thành'], 'hoàn thành', []])
    assert.deepEqual(ok.lines.filter(l => l.startsWith('⏳')), ['⏳ Lan đã nhận ảnh nhưng Zalo chưa cho gửi chữ, 6 phút nữa gửi lại phần chữ'], 'câu duyệt 12/12/2026')
    assert.ok(ok.lines.includes('✅ Hoàn thành "0912000001"') && !ok.lines.some(l => /⚠️|❌/.test(l)), ok.lines.join('\n'))
    assert.deepEqual(ok.engagement, ['begin:uid-0912000001', 'stage', 'begin:uid-0912000002', 'stage'], 'theo dõi tương tác: giữ chỗ một lần, không bỏ giữa chừng')
    console.log('     gửi lại được:', ok.lines.slice(0, 7).join(' | '))
    pass('gửi lại được: chờ 6 phút rồi gửi đúng phần chữ một lần (khoá lệnh riêng), album không gửi lại; một dòng "thành công", một lượt, không khoá, chạy tiếp người sau')

    // Job dọn lượt treo (mỗi phút) chạy trong lúc chờ. Đồng hồ DB là giờ thật nên mốc của lượt / chiến dịch được lùi về quá khứ.
    const closeStale = () => rpc('SELECT public.aka_agent_engine_close_stale_v1(200) AS r', [])
    const age = async (c, minutes, { lease = false } = {}) => {
      const back = `interval '${minutes} minutes'`
      await db.query(`UPDATE public.auto_engine_target_runs SET started_at = started_at - ${back} WHERE campaign_id = $1`, [c.campaign])
      await db.query(`UPDATE public.auto_campaigns SET updated_at = now() - ${back} WHERE id = $1`, [c.campaign])
      if (lease) await db.query(`UPDATE public.auto_engine_leases SET acquired_at = acquired_at - ${back}, heartbeat_at = heartbeat_at - ${back}, expires_at = expires_at - ${back} WHERE account_id = $1`, [c.account])
    }
    const state = async c => [await val('SELECT status FROM public.auto_campaigns WHERE id = $1', [c.campaign]), await val('SELECT status FROM public.auto_accounts WHERE id = $1', [c.account]),
      Number(await val('SELECT count(*) FROM public.auto_engine_target_runs WHERE campaign_id = $1 AND completed_at IS NULL', [c.campaign]))]
    const heldCampaign = await make({ n: 2 })
    let jobs = 0
    const held = await run(heldCampaign, { text: first127, hooks: [60_000, 180_000, 300_000, 359_000].map(at => ({ at, fn: async () => {
      await age(heldCampaign, 15)
      await closeStale()
      jobs++
      assert.deepEqual(await state(heldCampaign), ['đang chạy', 'đang chạy', 1], `job lúc ${at} ms không đụng lượt đang chờ`)
      assert.equal(Number(await val('SELECT count(*) FROM public.auto_engine_leases WHERE account_id = $1 AND expires_at > now()', [heldCampaign.account])), 1)
    } })) })
    assert.deepEqual([jobs, held.sent.length, held.details.map(d => d.status), held.status], [4, 4, ['thành công', 'thành công'], 'hoàn thành'])
    assert.ok(held.traces.every(t => t.type !== 'heartbeat_failed'))
    pass('đang chờ: nhịp tim vẫn giữ lease, job dọn lượt treo chạy bốn lần giữa chừng không đóng lượt, không trả chiến dịch')

    // Mất mạng tới DB trong lúc chờ: lease hết hạn, job đóng lượt (hoặc chiến dịch khác của tài khoản đã nhận chỗ). Mạng có lại thì không được gửi.
    const offline = Object.assign(new Error('TypeError: fetch failed'), { transient: true })
    for (const taken of [false, true]) {
      const label = taken ? 'chiến dịch khác đã nhận chỗ' : 'job đã đóng lượt'
      const c = await make({ n: 2 })
      const other = ++nextId
      const net = { down: false }
      const r = await run(c, { text: first127, heartbeat: async () => { if (net.down) throw offline }, hooks: [
        { at: 60_000, fn: () => { net.down = true } },
        { at: 200_000, fn: async () => {
          await age(c, taken ? 4 : 15, { lease: true })
          if (!taken) return void await closeStale()
          await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings)
            OVERRIDING SYSTEM VALUE VALUES ($1, 'Khác', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false, $3, $4, 'Chào', '{"enableMessage": true}')`, [other, c.account, STAFF, ORG])
          await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'Khách', '0912999999', 'chờ xử lý', false)`, [++nextId, other])
          const claim = await data.claimTarget({ staffId: STAFF, accountId: c.account, campaignId: other, runnerId: 'desktop:khác', runtimeTarget: 'desktop', actions: [{ code: 'zalo_find_phone_user' }, { code: 'zalo_message_stranger' }] })
          assert.equal(claim.ok, true, `${label}: ${JSON.stringify(claim)}`)
        } },
        { at: 300_000, fn: () => { net.down = false } }] })
      assert.deepEqual([r.sent, r.texts.length], [['media:uid-0912000001'], 1], `${label}: ${r.lines.join('\n')}`)
      assert.ok(r.traces.some(t => t.type === 'step_resume_skipped'), label)
      if (taken) assert.equal(Number(await val('SELECT campaign_id FROM public.auto_engine_leases WHERE account_id = $1', [c.account])), other, 'lease của chiến dịch khác không bị đụng')
      // Job chạy thêm vài lần sau khi mọi mốc đã cũ: người đã nhận ảnh không bao giờ về hàng đợi, chiến dịch chạy tiếp được.
      await age(c, 30, { lease: true })
      for (let i = 0; i < 3; i++) await closeStale()
      const after = await rows('SELECT status FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])
      assert.deepEqual(after.map(x => x.status), ['hoàn thành', 'chờ xử lý'], label)
      const [campaignStatus, , open] = await state(c)
      assert.equal(open, 0, label)
      // Chiến dịch khác đã ghi đè lease: chỉ job của V761 trả được chiến dịch này về hàng đợi (lỗi có từ trước, không do gửi lại chữ).
      if (!taken || process.env.SCENARIO_ORPHAN_CAMPAIGN === '1') assert.equal(campaignStatus, 'chờ xử lý', label)
      else await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý' WHERE id = $1`, [c.campaign])
      await db.query('DELETE FROM public.auto_engine_leases WHERE account_id = $1', [c.account])
      await db.query(`UPDATE public.auto_accounts SET status = 'chờ xử lý' WHERE id = $1`, [c.account])
      // Báo muộn của lượt cũ vẫn khoá nhắn người lạ 30 phút như mọi lần 127: cho qua thời gian đó.
      await db.query('DELETE FROM public.auto_account_action_status WHERE account_id = $1', [c.account])
      const next = await run(c, {})
      assert.deepEqual(next.sent, ['media:uid-0912000002', 'text:uid-0912000002'], `${label}: lượt sau chỉ gửi người còn lại (${next.lines.join(' | ')})`)
    }
    pass('mất mạng trong lúc chờ tới khi lease hết hạn (job đóng lượt, hoặc chiến dịch khác nhận chỗ): có mạng lại không gửi, người đã nhận ảnh không về hàng đợi, chiến dịch chạy tiếp người sau')

    // ---- 4. Gửi lại vẫn hỏng -------------------------------------------------------------------------------------------------
    const again = await run(await make(), { text: () => zalo(127) })
    assert.equal(again.texts.length, 2, 'chỉ gửi lại một lần')
    assert.deepEqual(recorded(again), today)
    assert.equal(again.details[0].data.resume.result, 'failed')
    assert.deepEqual(again.engagement, ['begin:uid-0912000001', 'abandon'])
    for (const [label, failure, error] of [['mạng đứt lúc gửi lại', network, 'err_engine_unknown_delivery'], ['người nhận chặn', () => zalo(122, 'Người nhận chặn'), 'err_zalo_122_message_stranger']]) {
      const r = await run(await make(), { text: i => i === 1 ? zalo(127) : failure() })
      const plain = await run(await make(), { text: failure, resend: false })
      assert.deepEqual([r.texts.length, r.sent, r.inputs[0].status, r.details[0].data.partialSend.stage], [2, ['media:uid-0912000001'], 'hoàn thành', 'content_after_media'], label)
      assert.deepEqual(recorded(r), recorded(plain), label)
      if (error.startsWith('err_engine')) assert.equal(r.details[0].error_code, error)
    }
    const hang = await run(await make(), { text: i => i === 1 ? zalo(127) : 'hang', stepTimeoutMs: 300 })
    assert.deepEqual([hang.texts.length, hang.inputs[0].status, hang.details.length, hang.open, hang.outcomes[0].delivery_state], [2, 'hoàn thành', 1, 0, 'partial'], JSON.stringify(hang.details))
    assert.deepEqual(hang.engagement, ['begin:uid-0912000001', 'abandon'])
    pass('gửi lại vẫn bị 127: ghi y như hôm nay, không gửi lần ba; lỗi khác hoặc treo lúc gửi lại: ghi như chính lỗi đó ở phần chữ, data đóng, không gửi nữa')

    // ---- 5. Dừng trong lúc chờ: không gửi, ghi như hôm nay --------------------------------------------------------------------
    const expectNotSent = (r, label, reason) => {
      assert.deepEqual([r.sent, r.texts.length], [['media:uid-0912000001'], 1], `${label}: ${r.lines.join('\n')}`)
      assert.deepEqual([r.details.length, r.details[0]?.status, r.details[0]?.error_code, r.details[0]?.data.partialSend.stage, r.inputs[0].status, r.used, r.open],
        [1, 'thất bại', 'err_zalo_127_message_stranger', 'content_after_media', 'hoàn thành', 1, 0], `${label}: ${JSON.stringify(r.details)}`)
      assert.equal(r.details[0].data.resume.result, `skipped_${reason}`, label)
      assert.deepEqual(r.locks, off.locks, label)
      assert.deepEqual(r.engagement, ['begin:uid-0912000001', 'abandon'], label)
    }
    const flag = { value: false }
    const pausedLocal = await run(await make({ n: 2 }), { text: first127, stopFlag: flag, hooks: [{ at: 100_000, fn: () => { flag.value = true } }] })
    expectNotSent(pausedLocal, 'tạm dừng trên máy', 'stopping')
    assert.ok(pausedLocal.clock.waited() <= 102_000, 'dừng trong một giây')
    assert.deepEqual([pausedLocal.inputs[1].status, pausedLocal.lease], ['chờ xử lý', 0])

    for (const [label, at, limit] of [['tạm dừng trên Web', 100_000, 142_000], ['tạm dừng trên Web sát lúc gửi', 359_000, 362_000]]) {
      const c = await make({ n: 2 })
      const r = await run(c, { text: first127, hooks: [{ at, fn: () => db.query(`UPDATE public.auto_campaigns SET status = 'tạm dừng' WHERE id = $1`, [c.campaign]).then(() => {}) }] })
      expectNotSent(r, label, 'stopping')
      assert.deepEqual([r.status, r.inputs[1].status], ['tạm dừng', 'chờ xử lý'], label)
      assert.ok(r.clock.waited() <= limit, `${label}: ${r.clock.waited()}`)
    }
    const out = await make()
    const logout = await run(out, { text: first127, hooks: [{ at: 100_000, fn: () => db.query(`UPDATE public.auto_accounts SET login_status = 'chưa đăng nhập' WHERE id = $1`, [out.account]).then(() => {}) }] })
    expectNotSent(logout, 'tài khoản đăng xuất', 'stopping')

    const exit = new AbortController()
    const closed = await run(await make({ n: 2 }), { text: first127, controller: exit, hooks: [{ at: 100_000, fn: () => { exit.abort(new Error('thoát app')) } }] })
    expectNotSent(closed, 'thoát app', 'stopping')
    assert.equal(closed.result.reason, 'cancelled')

    for (const [label, at] of [['mất lease', 100_000], ['mất lease sát lúc gửi', 359_500]]) {
      const c = await make()
      const r = await run(c, { text: first127, hooks: [{ at, fn: () => db.query(`UPDATE public.auto_engine_leases SET lease_token = gen_random_uuid(), runner_id = 'khác' WHERE account_id = $1`, [c.account]).then(() => {}) }] })
      assert.deepEqual([r.sent, r.texts.length], [['media:uid-0912000001'], 1], label)
      assert.ok(r.traces.some(t => t.type === 'step_resume_skipped'), label)
      assert.ok(r.details.length <= 1 && r.inputs[0].status !== 'chờ xử lý', `${label}: data không về hàng đợi (${r.inputs[0].status})`)
      await db.query('DELETE FROM public.auto_engine_leases WHERE account_id = $1', [c.account])
    }
    const asleep = await run(await make(), { text: first127, hooks: [{ at: 100_000, fn: () => ({ jump: 20 * 60_000 }) }] })
    expectNotSent(asleep, 'máy ngủ', 'late')
    const closedRun = await make()
    const byJob = await run(closedRun, { text: first127, hooks: [{ at: 359_000, fn: () => db.query(`UPDATE public.auto_engine_target_runs SET completed_at = now(), close_reason = 'stale' WHERE campaign_id = $1`, [closedRun.campaign]).then(() => {}) }] })
    assert.deepEqual([byJob.sent, byJob.texts.length], [['media:uid-0912000001'], 1], 'lượt đã bị đóng ở nơi khác thì không gửi')
    pass('dừng trong lúc chờ (tạm dừng trên máy ≤ 1 giây, trên Web ≤ 1 nhịp tim hoặc ngay trước lúc gửi, đăng xuất, thoát app, mất lease, máy ngủ, lượt đã đóng): không gửi chữ, ghi như hôm nay')

    // ---- 6. Không chờ: quá giờ dừng trong ngày, không đọc được giờ, loại / mã / thứ tự khác --------------------------------------
    const noWait = async (label, c, b, same = null) => {
      const r = await run(c, b)
      assert.ok(!r.lines.some(l => NOTICE.test(l)) && !r.traces.some(t => t.type === 'step_resume_wait'), `${label}: ${r.lines.join('\n')}`)
      assert.equal(r.calls.filter(x => /retry1/.test(x.stepKey)).length, 0, label)
      const plain = await run({ ...(await make(same ?? { })), }, { ...b, resend: false })
      assert.deepEqual(recorded(r), recorded(plain), label)
      return r
    }
    await noWait('sắp tới giờ dừng', await make({ dailyStopTime: '10:05' }), { text: first127 }, { dailyStopTime: '10:05' })
    await noWait('sắp hết ngày', await make(), { text: first127, businessNow: async () => vn('23:53') })
    await noWait('không đọc được giờ', await make(), { text: first127, businessNow: async () => { throw new Error('fetch failed') } })
    const beforeStop = await run(await make({ dailyStopTime: '10:30' }), { text: first127 })
    assert.equal(beforeStop.details[0].status, 'thành công')
    await noWait('mã 122', await make(), { text: i => i === 1 ? zalo(122, 'Người nhận chặn') : null })
    await noWait('lỗi mạng', await make(), { text: i => i === 1 ? network() : null })
    await noWait('một ảnh kèm chữ (chú thích)', await make({ images: ['/x/a.jpg'] }), { media: i => i === 1 ? zalo(127) : null }, { images: ['/x/a.jpg'] })
    await noWait('chỉ chữ', await make({ images: [] }), { text: first127 }, { images: [] })
    const styled = { images: ['/x/a.jpg'], content: '<p><strong>Chào</strong></p>', extra: { formattedContentEnabled: true } }
    await noWait('chữ định dạng trước, ảnh sau', await make(styled), { media: i => i === 1 ? zalo(127) : null }, styled)
    for (const action of ['zalo_message_friend', 'zalo_message_group']) await noWait(action, await make({ action }), { text: first127 }, { action })
    pass('không chờ, ghi y như hôm nay: chờ xong quá giờ dừng trong ngày / hết ngày, không đọc được giờ, mã khác 127, tin một ảnh, chỉ chữ, chữ trước ảnh, nhắn bạn bè, nhắn group')

    const video = await run(await make({ images: ['/x/a.mp4'] }), { text: first127 })
    assert.deepEqual([video.sent, video.details[0].status], [['media:uid-0912000001', 'text:uid-0912000001'], 'thành công'])
    assert.ok(video.lines.includes('⏳ Lan đã nhận video nhưng Zalo chưa cho gửi chữ, 6 phút nữa gửi lại phần chữ'), video.lines.join('\n'))
    const member = await run(await make({ action: 'zalo_message_group_member' }), { text: first127 })
    assert.deepEqual([member.sent.map(x => x.split(':')[0]), member.details[0].status, member.texts[1].stepKey], [['media', 'text'], 'thành công', 'send_content-retry1'])
    pass('một video kèm chữ (video trước, chữ sau) và nhắn thành viên nhóm theo UID: cũng gửi lại được phần chữ')

    // ---- 7. Chạy ngẫu nhiên --------------------------------------------------------------------------------------------------
    let resent = 0, people = 0, waits = 0
    for (let seed = 1; seed <= SEEDS; seed++) {
      let x = seed * 2654435761 >>> 0
      const rand = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296 }
      const n = 1 + Math.floor(rand() * 4)
      const c = await make({ n, images: rand() < 0.2 ? ['/x/a.mp4'] : ['/x/a.jpg', '/x/b.jpg'] })
      const stopFlag = { value: false }, controller = new AbortController()
      const events = [() => { stopFlag.value = true }, () => { controller.abort(new Error('thoát app')) }, () => ({ jump: Math.floor(rand() * 900_000) }),
        () => db.query(`UPDATE public.auto_campaigns SET status = 'tạm dừng' WHERE id = $1`, [c.campaign]).then(() => {}),
        () => db.query(`UPDATE public.auto_engine_leases SET lease_token = gen_random_uuid() WHERE account_id = $1`, [c.account]).then(() => {})]
      const hooks = rand() < 0.5 ? [{ at: Math.floor(rand() * 362_000), fn: events[Math.floor(rand() * events.length)] }] : []
      const r = await run(c, { hooks, stopFlag, controller, stepTimeoutMs: 400, mediaStepTimeoutMs: 400,
        text: () => { const p = rand(); return p < 0.55 ? zalo(127) : p < 0.62 ? network() : p < 0.66 ? zalo(122) : p < 0.69 ? 'hang' : null },
        media: () => rand() < 0.06 ? zalo(120, 'Không thể gửi') : null })
      people += n
      for (let i = 1; i <= n; i++) {
        const uid = `uid-09120000${String(i).padStart(2, '0')}`
        const texts = r.texts.filter(t => t.uid === uid), medias = r.medias.filter(t => t.uid === uid)
        const label = `seed ${seed}, người ${i}: ${r.lines.join('\n')}`
        assert.ok(r.sent.filter(s => s === `text:${uid}`).length <= 1, `hai phần chữ: ${label}`)
        assert.ok(r.sent.filter(s => s === `media:${uid}`).length <= 1 && medias.length <= 1, `hai album: ${label}`)
        assert.ok(texts.length <= 2, `gửi chữ quá hai lần: ${label}`)
        if (texts.length === 2) { resent++; assert.deepEqual([texts[0].stepKey, texts[1].stepKey, texts[1].waited >= WAIT_MS], ['send_content', 'send_content-retry1', true], label) }
      }
      waits += r.traces.filter(t => t.type === 'step_resume_wait').length
      assert.equal(r.engagement.filter(e => e.startsWith('begin')).length, r.engagement.filter(e => !e.startsWith('begin')).length, `giữ chỗ theo dõi tương tác bị bỏ quên: seed ${seed} ${r.engagement}`)
      const lost = r.traces.some(t => t.type === 'ownership_lost') || r.result.reason === 'ownership_lost'
      // Người nhận đã có album mà lượt còn giữ quyền: data phải đóng, không quay lại hàng đợi (lần sau sẽ gửi lại album).
      for (let i = 1; i <= n; i++) if (r.sent.includes(`media:uid-09120000${String(i).padStart(2, '0')}`)) {
        assert.notEqual(r.inputs[i - 1].status, 'chờ xử lý', `data đã nhận album quay lại hàng đợi: seed ${seed}`)
        if (!lost) assert.equal(r.inputs[i - 1].status, 'hoàn thành', `seed ${seed}: ${r.inputs[i - 1].status} / ${r.result.reason}`)
      }
      await db.query('DELETE FROM public.auto_engine_leases WHERE account_id = $1', [c.account])
    }
    assert.ok(waits > 10 && resent > 5, `quá ít ca: ${waits} / ${resent}`)
    pass(`chạy ngẫu nhiên ${SEEDS} hạt (${people} người nhận, ${waits} lần chờ, ${resent} lần gửi lại chữ): không ai nhận hai album hay hai phần chữ, không ai bị gửi chữ quá hai lần, data đã nhận album không quay lại hàng đợi`)
  } finally { await db.end().catch(() => {}); stop() }
  console.log(`\n${checks} nhóm kiểm tra đạt`)
}
main().catch(error => { console.error(error); process.exit(1) })
