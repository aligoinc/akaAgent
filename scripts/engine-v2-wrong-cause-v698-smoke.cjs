// V698: ba chỗ engine Zalo xử lý sai nguyên nhân (Thêm thành viên vào group: CFG21 / DAT03 / DAT04; câu thiếu giờ khi gửi chia sẻ; EXC06 che lỗi hết
// phiên). PostgreSQL 17 cục bộ, lõi engine thật + thân hàm production đọc 01/12/2026, không chạm DB thật, không mạng:
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-wrong-cause-v698-smoke.cjs
// A. Bản sao danh mục production (26/11/2026 + V659, V677, V679, V687): chạy nguyên văn migration, mọi phân loại và chính sách trước / sau, gỡ, chặn chạy lại.
// B. Lõi thật + RPC thật: Thêm thành viên (link group, chính mình, UID tài khoản khác, Z114 lẻ), nhắn thành viên nhóm cần hồ sơ mà hết phiên.
// C. Lô gửi chia sẻ: câu NET01 / NET03 / Z120 khi cả lô hỏng, khi lô có người nhận được.
// D. Cổng Desktop: lỗi ở bước lấy link group mới thành tín hiệu riêng, bộ chạy cũ vẫn thấy đúng lỗi cũ.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V698 = require('./build-v698-sql.cjs')
const V687 = require('./build-v687-sql.cjs')
const V677 = require('./build-v677-sql.cjs')
const V659 = require('./build-v659-sql.cjs')
const V601 = require('./build-v601-sql.cjs')
const V581 = require('./build-v581-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})

const PORT = Number(process.env.V698_TEST_PORT || 55698)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
// V698_CATALOG=<tệp của export-engine-catalog.cjs>: chạy phần A trên danh mục production mới đọc (đã có V659, V677, V679, V687) thay cho bản 26/11.
const FRESH = process.env.V698_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json'))
const { ADD_MEMBER, GROUP_LINK, OTHER_ACCOUNT, OTHER_ACCOUNT_TEXT, SELF, SESSION, PROFILE, CFG_NOTE } = V698
const Z114 = 'err_zalo_invalid_param'
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }
/** Câu DAT04 chung của V679 (chỉ dữ liệu, không chạy lại cả V679 vì cần bảng nghiệp vụ). */
const V679_TEXT = 'Người nhận nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'
const V679_DATA = `UPDATE public.auto_outcome_policies SET target_effect = 'hold', log_template = '${V679_TEXT}', campaign_note_template = '${V679_TEXT}'
  WHERE error_code = '${OTHER_ACCOUNT}' AND action_code IS NULL`
const guardFunction = `CREATE SCHEMA IF NOT EXISTS private;
  ${V698.GUARD_OLD};
  REVOKE ALL ON FUNCTION ${V698.GUARD_SIG} FROM PUBLIC`
const roles = `DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
  REVOKE ALL ON FUNCTION ${V687.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V687.SIG} TO service_role;
  REVOKE ALL ON FUNCTION ${V687.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO service_role;
  GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO aka_agent_desktop`

async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v698-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V698.NAME}.sql`), V698.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V698.ROLLBACK_NAME}.sql`), V698.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    if (!FRESH) {
      await db.query(read(`migrations/${V659.NAME}.sql`))
      await db.query(V687.REPORT_OLD_DEF)
    }
    await db.query('CREATE TABLE IF NOT EXISTS public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(roles)
    if (!FRESH) { await db.query(V677.migration); await db.query(V679_DATA) }
    await db.query(`INSERT INTO public.auto_system_settings (id, key, value) OVERRIDING SYSTEM VALUE SELECT 990698, 'engine.error_watch', '{"knownCodes":["err_network_offline","err_media_file_missing"]}'
      WHERE NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch')`)
    if (!FRESH) await db.query(V687.migration)
    await db.query(guardFunction)
    const def = async sig => md5((await db.query(`SELECT pg_get_functiondef('${sig}'::regprocedure) d`)).rows[0].d)
    const bodies = async () => [await def(V698.SIG), await def(V698.REPORT_SIG), await def(V698.GUARD_SIG)]
    const BEFORE = [V698.OLD_MD5, V698.REPORT_OLD_MD5, V698.GUARD_OLD_MD5]
    const AFTER = [V698.NEW_MD5, V698.REPORT_NEW_MD5, V698.GUARD_NEW_MD5]
    assert.deepEqual(await bodies(), BEFORE)
    pass('bản sao có đúng thân ba hàm như production đọc 01/12/2026 (md5)')

    const profile = message => ({ kind: 'engine', code: 'profile_unavailable', message: `Không đọc được hồ sơ Zalo của người nhận: ${message}` })
    const ACTIONS = (await db.query(`SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo' ORDER BY code`)).rows.map(r => r.code)
    const SIGNALS = [profile('zpw_sek bị thiếu hoặc không đúng'), profile('Chưa có session Zalo'), profile('Zalo không trả hồ sơ'), profile('fetch failed (read ECONNRESET)'),
      profile('Vượt quá số request cho phép'), profile('Lỗi không xác định'), { kind: 'engine', code: GROUP_LINK.signal, message: 'Tham số không hợp lệ' },
      { kind: 'engine', code: 'uid_other_account', message: 'x' }, { kind: 'engine', code: 'target_is_self', message: 'x' }, { kind: 'engine', code: 'send_exclusion_unknown', message: 'zpw_sek bị thiếu hoặc không đúng' },
      { kind: 'zalo_code', code: '114', message: 'Tham số không hợp lệ' }, { kind: 'zalo_code', code: '600', message: 'zpw_sek bị thiếu hoặc không đúng' }, { kind: 'zalo_code', code: '164' },
      { kind: 'zalo_code', code: '221' }, { kind: 'message_like', message: 'zpw_sek bị thiếu hoặc không đúng' }, { kind: 'message_like', message: 'Chưa có session Zalo' },
      { kind: 'errno', code: 'ECONNRESET', message: 'fetch failed' }, { kind: 'exception', message: 'zpw_sek bị thiếu hoặc không đúng' },
      { kind: 'engine', code: 'profile_unavailable', errorCode: 'err_network_offline', message: 'zpw_sek bị thiếu hoặc không đúng' }, { kind: 'engine', code: 'profile_unavailable' }]
    const PHASES = ['before_send', 'in_flight', 'after_send']
    const grid = async () => {
      const combos = SIGNALS.flatMap((signal, i) => ACTIONS.flatMap(action => PHASES.map(phase => ({ i, action, phase, signal }))))
      const { rows } = await db.query(`SELECT (c->>'i')::int i, c->>'action' action, c->>'phase' phase, s.error_code code, s.rule_id, s.matched_by, s.is_catch_all
        FROM jsonb_array_elements($1::jsonb) c LEFT JOIN LATERAL public.aka_agent_engine_classify_signal('zalo', c->>'action', c->>'phase', c->'signal') s ON true`, [JSON.stringify(combos)])
      return new Map(rows.map(r => [`${r.i}|${r.action}|${r.phase}`, r]))
    }
    const dump = async () => md5(JSON.stringify([
      (await db.query(`SELECT to_jsonb(e) r FROM public.auto_error e WHERE error_code <> '${GROUP_LINK.code}' ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) r FROM public.auto_outcome_policies p WHERE source <> 'v698' ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) r FROM public.auto_outcome_signal_rules p WHERE source <> 'v698' ORDER BY id`)).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_status p ORDER BY id')).rows, (await db.query('SELECT to_jsonb(p) r FROM public.auto_system_settings p ORDER BY id')).rows]))
    const before = await grid()
    const untouched = await dump()
    for (const action of ['zalo_message_stranger', 'zalo_message_friend']) {
      assert.equal(before.get(`0|${action}|before_send`).code, PROFILE, 'trước V698: hết phiên lúc đọc hồ sơ ra EXC06')
    }

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V698.NAME}')`)
    await assert.rejects(db.query(V698.migration), /V698 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V698.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual(await bodies(), BEFORE, 'apply rồi ROLLBACK không đổi gì')
    assert.equal(await dump(), untouched)
    await db.query(`UPDATE public.auto_outcome_policies SET is_active = false WHERE error_code = '${SELF}' AND action_code = '${ADD_MEMBER}'`)
    await assert.rejects(db.query(V698.migration), /Cần đúng một dòng err_engine_zalo_target_is_self/)
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.auto_outcome_policies SET is_active = true WHERE error_code = '${SELF}' AND action_code = '${ADD_MEMBER}'`)
    await db.query(`GRANT EXECUTE ON FUNCTION ${V698.GUARD_SIG} TO service_role`)
    await assert.rejects(db.query(V698.migration), /Chủ \/ quyền \/ cấu hình của private.aka_agent_uid_guard_action/)
    await db.query('ROLLBACK')
    await db.query(`REVOKE EXECUTE ON FUNCTION ${V698.GUARD_SIG} FROM service_role`)
    pass('kiểm trước khi chạy: đã có trong sổ / thiếu dòng DAT03 / quyền hàm khác thì từ chối, không đổi gì')

    const base = await dump()
    await db.query(V698.migration)
    assert.deepEqual(await bodies(), AFTER)
    assert.equal(await dump(), base, 'mã, chính sách, luật khác giữ nguyên')
    await assert.rejects(db.query(V698.migration), /khác bản đã đọc 01\/12\/2026/)
    await db.query('ROLLBACK')
    const after = await grid()
    let changed = 0
    for (const [key, a] of after) {
      const b = before.get(key)
      const [i, , ] = key.split('|').map(Number)
      if (i === 0 || i === 1) { assert.deepEqual([a.code, a.is_catch_all], [SESSION, false], key); changed++ }
      else if (i === 6) { assert.deepEqual([a.code, a.is_catch_all], [GROUP_LINK.code, false], key); changed++ }
      else assert.deepEqual(a, b, `giữ nguyên: ${key} ${JSON.stringify(SIGNALS[i])}`)
    }
    pass(`sau V698: ${changed} tín hiệu đổi (hết phiên lúc đọc hồ sơ → Z600, lấy link group → CFG21); ${after.size - changed} tín hiệu khác giữ nguyên`)
    const policy = async (code, action, rt, phase) => (await db.query('SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, $4) p', [code, action, rt, phase])).rows[0].p
    for (const rt of ['desktop', 'fly', 'server']) {
      const cfg = await policy(GROUP_LINK.code, ADD_MEMBER, rt, 'before_send')
      assert.deepEqual([cfg.campaign_effect, cfg.target_effect, cfg.streak_threshold ?? null, cfg.target_streak_effect, cfg.quota_effect, cfg.detail_mode, cfg.campaign_note_template, cfg.log_template],
        ['pause', 'requeue', null, 'ignore', 'no_count', 'suppress', CFG_NOTE, GROUP_LINK.title])
      const dat = await policy(OTHER_ACCOUNT, ADD_MEMBER, rt, 'after_send')
      assert.deepEqual([dat.campaign_effect, dat.target_effect, dat.streak_threshold, dat.target_streak_effect, dat.quota_effect, dat.log_template],
        ['pause', 'hold', 4, 'increment', 'no_count', OTHER_ACCOUNT_TEXT])
      const others = await policy(OTHER_ACCOUNT, 'zalo_message_stranger', rt, 'after_send')
      assert.equal(others.log_template, V679_TEXT, 'câu DAT04 của nhắn tin giữ nguyên')
    }
    assert.equal(CFG_NOTE, 'Không lấy được link của group cần thêm thành viên (CFG21). Kiểm tra tài khoản còn trong group không hoặc chọn lại group, rồi bấm Tiếp tục chiến dịch.')
    pass('CFG21: dừng ngay, data về hàng đợi, đúng câu anh chọn; DAT04 Thêm thành viên: giữ data, 4 liền thì dừng, câu riêng; DAT04 nhắn tin giữ nguyên')
    const guard = async a => (await db.query('SELECT private.aka_agent_uid_guard_action($1) v', [a])).rows[0].v
    for (const a of [ADD_MEMBER, 'zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer', 'zalo_cancel_sent_friend_request']) assert.equal(await guard(a), true, a)
    for (const a of ['zalo_message_phone', 'zalo_message_group', 'zalo_join_group', 'facebook_group_post']) assert.equal(await guard(a), false, a)
    pass('danh sách chặn lúc lưu: thêm đúng Thêm thành viên vào group')

    await db.query(V698.rollback)
    assert.deepEqual(await bodies(), BEFORE)
    assert.equal(await dump(), base, 'gỡ trả mọi dữ liệu như trước')
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.auto_outcome_policies WHERE source = 'v698'`)).rows[0].n, 0)
    const back = await grid()
    for (const [key, value] of before) assert.deepEqual(back.get(key), value, `sau khi gỡ: ${key}`)
    await assert.rejects(db.query(V698.rollback), /không phải bản V698/)
    await db.query('ROLLBACK')
    await db.query(V698.migration)
    assert.deepEqual(await bodies(), AFTER)
    pass('bản gỡ trả đúng thân và dữ liệu cũ, gỡ lần hai bị từ chối, apply lại được')
  } finally { await db.end().catch(() => {}); stop() }
}

async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v698-'))
  const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] })
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, 'packages/campaign-engine/tsconfig.json'), '--outDir', out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('tsc: ' + (r.stdout || r.stderr))
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  return import(pathToFileURL(path.join(out, 'index.js')).href)
}

const UID = n => `70000000000000${String(n).padStart(4, '0')}`
const OWN_UID = '6111111111111111111'

async function enginePart(E) {
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v698-engine-', timeoutMs: 600_000 })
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
    await db.query(V581.migration)
    await db.query(V601.migration)
    await db.query(V677.migration)
    await db.query(V679_DATA)
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r

    // Câu và thân hàm như production đọc 01/12/2026 (V659 câu NET01 / NET03, V669 Z120 nhắn bạn bè, thân sau V687).
    await db.query(`UPDATE public.auto_error SET customer_title = 'Kết nối mạng bị gián đoạn', customer_help = NULL WHERE error_code = 'err_network_offline'`)
    await db.query(`UPDATE public.auto_outcome_policies SET log_template = 'Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới {until}' WHERE error_code = 'err_network_offline' AND action_code LIKE 'zalo%'`)
    await db.query(`UPDATE public.auto_outcome_policies SET log_template = 'Zalo đang hạn chế nhắn người lạ, sẽ gửi lại người này lúc {until}',
        campaign_note_template = 'Zalo đang hạn chế nhắn người lạ, sẽ gửi lại người này lúc {until}', target_effect = 'requeue_after', requeue_after_minutes = 1440,
        campaign_effect = 'none', streak_threshold = NULL
      WHERE error_code = 'err_zalo_120_message_stranger' AND action_code = 'zalo_message_friend'`)
    await db.query('SET check_function_bodies = off')
    await db.query(V687.REPORT_NEW_DEF)
    await db.query(V687.NEW)
    await db.query(guardFunction)
    assert.equal(md5((await rows(`SELECT pg_get_functiondef('${V698.REPORT_SIG}'::regprocedure) d`))[0].d), V698.REPORT_OLD_MD5)

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9698, ORG = 698
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 998000
    const make = async ({ action = ADD_MEMBER, targets, extra = {}, content = '' }) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const extraSettings = action === ADD_MEMBER
        ? { zaloAddGroupMemberTargetGroupId: '9001', zaloAddGroupMemberTargetGroupName: 'Nhóm Đích', zaloAddGroupMemberUseShareMethod: true, ...extra }
        : { enableMessage: true, ...extra }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings, images)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Thử', $2, $3, 'chờ xử lý', now() - interval '1 minute', false, $4, $5, $6, $7::jsonb, '[]'::jsonb)`,
        [campaign, action, account, STAFF, ORG, content, JSON.stringify(extraSettings)])
      for (const t of targets) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, uid, phone, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4, $5, 'chờ xử lý', false)`, [++nextId, campaign, t.name ?? 'Khách', t.uid ?? null, t.phone ?? null])
      }
      return { account, campaign, action, extraSettings, content }
    }
    const zalo114 = () => E.zaloPortErrorFrom(Object.assign(new Error('Tham số không hợp lệ'), { code: 114 }), { operation: 'send', answered: true })
    const z600 = () => E.zaloPortErrorFrom(Object.assign(new Error('zpw_sek bị thiếu hoặc không đúng'), { code: 600 }), { operation: 'read', answered: true })
    const run = async (c, b = {}) => {
      const calls = [], lines = []
      const port = {
        findUser: async (_ctx, phone) => E.normalizeZaloFoundUser({ userId: `p-${phone}`, display_name: 'Khách SĐT', zalo_name: 'Khách SĐT', globalId: `g-${phone}` }),
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, saveResolvedProfile: async () => {},
        getUserProfile: async (_ctx, uid) => {
          calls.push(`profile:${uid}`)
          if (b.profile) throw b.profile()
          if (b.noProfile) return null
          return E.normalizeZaloFoundUser({ userId: uid, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${uid}` })
        },
        ownZaloUid: async () => { if (b.ownFail) throw new Error('hỏng'); return b.own === undefined ? OWN_UID : b.own },
        ...(b.noOther ? {} : { uidBelongsToOtherAccount: async (_ctx, uid) => { calls.push(`other:${uid}`); if (b.otherFail) throw new Error('hỏng'); return Boolean(b.other?.(uid)) } }),
        addGroupMember: async (_ctx, input) => {
          calls.push(`add:${input.memberId}`)
          const error = b.add?.(input)
          if (error) throw error
          return { groupId: input.groupId, groupName: 'Nhóm Đích', groupType: 2, mode: 'share_group_link', outcome: 'link_sent', message: 'Gửi lời mời thành công', groupLink: 'https://zalo.me/g/x', response: {} }
        },
        isOptedOut: async () => false, prepareOptOutLink: async () => ({ id: '0b5d2f8e-1c2a-4d3b-8e4f-5a6b7c8d9e0f', isOptedOut: false }),
        sendExclusion: async (_ctx, operation) => (operation === 'snapshot' ? { ok: true, snapshot: { needsGlobalId: true } } : { ok: true, verdict: 'unknown', note: 'Chưa xác định được khách để kiểm tra loại trừ.' }),
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => { calls.push(`text:${uid}`); if (b.text) throw b.text(); return { response: { msgId: 'm' }, msgId: 'm' } },
        prepareMedia: async () => [], sendMedia: async () => ({}), sendFriendRequest: async () => ({}), rewriteMessage: async () => '', friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {}, changeAlias: async () => '', applyAkaBizTags: async () => 1,
        trace: e => calls.push(`trace:${e.type}`)
      }
      const core = { id: c.campaign, actionId: c.action, accountId: c.account, content: c.content, extraSettings: c.extraSettings, images: [], dataTargetSourceMode: null }
      const steps = () => E.buildZaloAddGroupMemberSteps(core, port)
      const clock = { now: () => Date.now(), sleep: (ms, signal) => new Promise(resolve => {
        if (signal?.aborted) return resolve(false)
        if (ms === 61000) return signal?.addEventListener('abort', () => resolve(false), { once: true })
        setImmediate(() => resolve(!signal?.aborted))
      }) }
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock, events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v698', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign, campaignName: 'Thử', accountName: 'Zalo', campaignNote: null,
        targetLabel: E.zaloUidTargetLabel, actionName: code => E.ZALO_ADD_GROUP_MEMBER_ACTION_NAMES[code] ?? code, ...E.zaloAddGroupMemberClaimPlan(),
        buildSteps: steps, validateCampaign: () => [],
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: 61000, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      const inputs = await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])
      const details = await rows('SELECT status, error_code, log, counts_toward_limit FROM public.auto_campaign_details WHERE campaign_id = $1 ORDER BY id', [c.campaign])
      return { result, calls, lines, ...camp, inputs, details }
    }
    const people = n => Array.from({ length: n }, (_, i) => ({ name: `Khách ${i + 1}`, uid: UID(i + 1) }))
    const FIVE = people(5)

    // ---- B1. Trước V698 (dữ liệu cũ, lõi mới): tín hiệu lạ rơi vào luật chung, không đốt data ------------------------------------------
    const early = await run(await make({ targets: people(3) }), { add: () => E.zaloGroupLinkUnavailable('Tham số không hợp lệ') })
    assert.ok(early.inputs.every(x => x.status === 'chờ xử lý'), JSON.stringify(early.inputs))
    assert.equal(early.details.length, 0)
    pass('lõi mới chạy khi DB chưa có V698: lỗi link group rơi vào luật chung, data về hàng đợi, không đốt data nào')

    // Dữ liệu + ba thân hàm nguyên văn của migration (bảng sổ, lint view… của production không có trên DB thử nên không chạy cả tệp; phần A đã chạy cả tệp).
    const cut = (from, to) => V698.migration.slice(V698.migration.indexOf(from), V698.migration.indexOf(to))
    await db.query(cut('INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
    await db.query(V698.NEW); await db.query(V698.REPORT_NEW_DEF); await db.query(V698.GUARD_NEW)
    const details = r => r.details.map(d => [d.status, d.error_code])

    // ---- B2. CFG21 ------------------------------------------------------------------------------------------------------------------
    const g = await make({ targets: FIVE })
    const r1 = await run(g, { add: () => E.zaloGroupLinkUnavailable('Tham số không hợp lệ') })
    assert.deepEqual([r1.status, r1.note], ['tạm dừng', CFG_NOTE])
    assert.ok(r1.inputs.every(x => x.status === 'chờ xử lý'), 'không mất data nào')
    assert.equal(r1.calls.filter(x => x.startsWith('add:')).length, 1, 'dừng ngay ở data đầu')
    assert.deepEqual(r1.details, [], 'không ghi lịch sử, không tính lượt')
    assert.equal(Number(await val(`SELECT coalesce(sum(count_action_in_day), 0) FROM public.auto_account_action_status WHERE account_id = $1`, [g.account])), 0, 'lượt giữ trước đã trả lại')
    assert.ok(r1.lines.some(l => l.includes(`${GROUP_LINK.title} (CFG21)`)) && r1.lines.some(l => l.startsWith('⏸')), r1.lines.join(' / '))
    await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [g.campaign])
    const r2 = await run(g)
    assert.deepEqual([r2.status, r2.inputs.map(x => x.status)], ['hoàn thành', Array(5).fill('hoàn thành')])
    assert.deepEqual(r2.details.map(d => d.status), Array(5).fill('thành công'))
    pass(`link group (63328): dừng ngay ở data đầu, 0 data mất, ghi chú "${r1.note}"; vào lại group bấm Tiếp tục thì chạy đủ 5 người`)
    console.log('     tiến trình: ' + r1.lines.filter(l => /⚠️|⏸|❌/.test(l)).join(' | '))

    // Giữa chừng mới rời group: người đã mời giữ nguyên, người còn lại về hàng đợi.
    let sent = 0
    const mid = await run(await make({ targets: FIVE }), { add: () => (++sent > 2 ? E.zaloGroupLinkUnavailable('Tham số không hợp lệ') : null) })
    assert.deepEqual([mid.status, mid.inputs.map(x => x.status)], ['tạm dừng', ['hoàn thành', 'hoàn thành', 'chờ xử lý', 'chờ xử lý', 'chờ xử lý']])
    assert.deepEqual(details(mid), [['thành công', null], ['thành công', null]])
    pass('rời group giữa chừng: 2 người đã mời giữ kết quả, 3 người còn lại ở hàng đợi, không mời trùng')

    // ---- B3. DAT03: chính tài khoản ----------------------------------------------------------------------------------------------------
    const selfTargets = [{ name: 'A', uid: UID(1) }, { name: 'Tôi', uid: `${OWN_UID}_0` }, { name: 'B', uid: UID(2) }]
    const s = await run(await make({ targets: selfTargets }))
    assert.deepEqual(s.calls.filter(x => x.startsWith('add:')), [`add:${UID(1)}`, `add:${UID(2)}`], 'không gọi Zalo cho chính mình')
    assert.deepEqual(details(s), [['thành công', null], ['thất bại', SELF], ['thành công', null]])
    assert.equal(s.details[1].counts_toward_limit, false)
    assert.match(s.inputs[1].note, /^Không gửi cho chính tài khoản đang gửi \(DAT03\)$/)
    assert.equal(s.status, 'hoàn thành')
    const noOwn = await run(await make({ targets: selfTargets }), { own: null })
    assert.equal(noOwn.calls.filter(x => x.startsWith('add:')).length, 3, 'không biết UID của mình thì gọi Zalo như cũ')
    const ownFail = await run(await make({ targets: selfTargets }), { ownFail: true })
    assert.equal(ownFail.calls.filter(x => x.startsWith('add:')).length, 3, 'đọc UID của mình hỏng thì chạy như cũ')
    pass('data là chính tài khoản đang chạy: DAT03, không gọi Zalo, không tính lượt, chiến dịch chạy tiếp; không biết UID của mình thì như cũ')

    // ---- B4. DAT04: UID của tài khoản khác -----------------------------------------------------------------------------------------------
    const f = await run(await make({ targets: people(8) }), { add: zalo114, other: () => true })
    assert.equal(f.status, 'tạm dừng')
    assert.deepEqual(f.inputs.map(x => x.status), [...Array(4).fill('tạm dừng'), ...Array(4).fill('chờ xử lý')], '4 data giữ lại, data sau không bị đốt')
    assert.equal(f.inputs[0].note, `${OTHER_ACCOUNT_TEXT} (DAT04)`)
    assert.equal(f.note, `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): ${OTHER_ACCOUNT_TEXT} (DAT04)`)
    assert.deepEqual(details(f), Array(4).fill(['thất bại', OTHER_ACCOUNT]))
    assert.ok(f.details.every(d => d.counts_toward_limit === false))
    // Một người lẻ của tài khoản khác giữa danh sách đúng: chỉ người đó bị giữ.
    const one = await run(await make({ targets: people(6) }), { add: i => (i.memberId === UID(3) ? zalo114() : null), other: uid => uid === UID(3) })
    assert.deepEqual([one.status, one.inputs.map(x => x.status)], ['hoàn thành', ['hoàn thành', 'hoàn thành', 'tạm dừng', 'hoàn thành', 'hoàn thành', 'hoàn thành']])
    // 114 mà không chứng minh được UID của tài khoản khác: giữ Z114 như cũ, không dừng.
    for (const b of [{ other: () => false }, { otherFail: true }, { noOther: true }]) {
      const z = await run(await make({ targets: people(6) }), { add: zalo114, ...b })
      assert.deepEqual(details(z), Array(6).fill(['thất bại', Z114]), JSON.stringify(b))
      assert.equal(z.status, 'hoàn thành')
    }
    // Data chỉ có SĐT: UID do chính tài khoản tra ra nên không hỏi.
    const ph = await run(await make({ targets: [{ name: 'SĐT', phone: '0912333444' }] }), { add: zalo114, other: () => true })
    assert.ok(!ph.calls.some(x => x.startsWith('other:')))
    assert.deepEqual(ph.details.map(d => d.error_code), [null, Z114])
    // Mã Zalo khác 114 không hỏi.
    const z178 = await run(await make({ targets: people(1) }), { add: () => E.zaloPortErrorFrom(Object.assign(new Error('x'), { code: 164 }), { operation: 'send', answered: true }), other: () => true })
    assert.ok(!z178.calls.some(x => x.startsWith('other:')) && !z178.details.some(d => d.error_code === OTHER_ACCOUNT))
    pass(`UID của tài khoản khác (65686): 4 data liền thì dừng, data giữ lại, data sau không bị đốt, ghi chú "${f.note}"; lẻ một người thì chỉ giữ người đó; không chứng minh được thì vẫn Z114`)

    // ---- B5. EXC06 → Z600 qua RPC thật ----------------------------------------------------------------------------------------------------
    const exc = async (message, action = 'zalo_message_stranger') => {
      const c = await make({ action: 'zalo_message_group_member', targets: people(2), content: 'Chào' })
      const claim = await rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify({ staffId: STAFF, accountId: c.account, campaignId: c.campaign,
        runnerId: 'desktop:v698b', runtimeTarget: 'desktop', actions: [{ code: action }] })])
      assert.equal(claim.status, 'claimed', JSON.stringify(claim))
      const res = await rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, false) AS r', [claim.targetRunId, claim.leaseToken, JSON.stringify([{ resultKey: `v698-exc:${claim.targetRunId}`,
        actionCode: action, stepKey: 'opt_out', ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'profile_unavailable', message: `Không đọc được hồ sơ Zalo của người nhận: ${message}` },
        evidence: { profileError: message } }])])
      assert.equal(res.ok, true, JSON.stringify(res))
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      const input = (await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id LIMIT 1', [c.campaign]))[0]
      const login = await val('SELECT login_status FROM public.auto_accounts WHERE id = $1', [c.account])
      return { res, camp, input, login }
    }
    const dead = await exc('zpw_sek bị thiếu hoặc không đúng')
    assert.deepEqual([dead.input.status, dead.login], ['chờ xử lý', 'chưa đăng nhập'])
    assert.notEqual(dead.camp.status, 'tạm dừng')
    assert.match(dead.input.note, /\(Z600\)$/)
    const other = await exc('Zalo không trả hồ sơ')
    assert.deepEqual([other.input.status, other.login], ['tạm dừng', 'đã đăng nhập'])
    assert.match(other.input.note, /\(EXC06\)$/)
    pass(`đọc hồ sơ hỏng vì hết phiên (63841): data về hàng đợi, tài khoản "chưa đăng nhập", chiến dịch không dừng, khách thấy "${dead.input.note}"; đọc hỏng kiểu khác vẫn EXC06`)

    // ---- B6. Phát lại chuỗi thật (V698_SEQ=<tệp JSON ngoài repo: [{c, a, s}], s = mỗi lượt một ký tự, không có UID>) -------------------------
    // S thành công, E lỗi khác, M chính tài khoản, F UID của tài khoản khác, L không lấy được link, X 114 ở bước gửi mà không rõ vì sao.
    if (process.env.V698_SEQ) {
      const list = JSON.parse(fs.readFileSync(process.env.V698_SEQ, 'utf8'))
      const blocked = () => E.zaloPortErrorFrom(Object.assign(new Error('Người nhận chặn tin nhắn từ người lạ'), { code: 122 }), { operation: 'send', answered: true })
      const sum = { campaigns: 0, targets: 0, sent: 0, burnedBefore: 0, burnedAfter: 0, held: 0, kept: 0, stopped: 0, z114: 0 }
      for (const item of list) {
        const first = item.s.search(/[MFLX]/)
        // Chuỗi dài lấy 150 người quanh lượt hỏng đầu tiên.
        const seq = item.s.length <= 150 ? item.s : item.s.slice(Math.max(0, first - 20), Math.max(0, first - 20) + 150)
        const targets = [...seq].map((ch, i) => ({ name: `T${i}`, uid: ch === 'M' ? OWN_UID : UID(i + 1) }))
        const at = uid => seq[Number(uid.slice(-4)) - 1]
        const c = await make({ targets, extra: { actionLimits: { dailyLimit: 1000, rateLimitCount: 1000, rateLimitMinutes: 65, sleepBetweenActions: 0 } } })
        const r = await run(c, { add: i => ({ S: () => null, E: blocked, F: zalo114, X: zalo114, L: () => E.zaloGroupLinkUnavailable('Tham số không hợp lệ') })[at(i.memberId)](), other: uid => at(uid) === 'F' })
        // Mô hình độc lập: kết quả phải có của từng người.
        const want = []
        let streak = 0, stop = null
        for (const ch of seq) {
          if (stop) { want.push('chờ xử lý'); continue }
          if (ch === 'L') { stop = 'CFG21'; want.push('chờ xử lý'); continue }
          if (ch === 'F') { want.push('tạm dừng'); if (++streak === 4) stop = 'DAT04'; continue }
          if (ch === 'S') streak = 0
          want.push('hoàn thành')
        }
        assert.deepEqual(r.inputs.map(x => x.status).join(), want.join(), `${item.c}: ${seq} n=${r.inputs.filter(x => x.status !== 'chờ xử lý').length} ${r.status} ${r.note} ${JSON.stringify(r.result)} ${r.lines.slice(-3).join(' / ')}`)
        assert.equal(r.status, stop ? 'tạm dừng' : 'hoàn thành', String(item.c))
        if (stop) assert.ok(r.note.includes(`(${stop})`), `${item.c}: ${r.note}`)
        const done = [...seq].filter((ch, i) => want[i] === 'hoàn thành')
        assert.equal(r.details.filter(d => d.status === 'thành công').length, done.filter(ch => ch === 'S').length)
        assert.equal(r.calls.filter(x => x.startsWith('add:')).length, r.calls.filter(x => x.startsWith('add:')).filter((x, i, all) => all.indexOf(x) === i).length, 'không gọi Zalo hai lần cho một người')
        sum.campaigns++; sum.targets += seq.length; sum.sent += done.filter(ch => ch === 'S').length
        sum.burnedBefore += [...seq].filter(ch => 'MFLX'.includes(ch)).length
        sum.burnedAfter += done.filter(ch => 'MX'.includes(ch)).length
        sum.held += want.filter(x => x === 'tạm dừng').length; sum.kept += want.filter(x => x === 'chờ xử lý').length
        sum.stopped += stop ? 1 : 0; sum.z114 += r.details.filter(d => d.error_code === Z114).length
      }
      console.log('     phát lại:', JSON.stringify(sum))
      pass(`phát lại ${sum.campaigns} chuỗi thật qua lõi + RPC thật: kết quả từng người khớp mô hình`)
    }

    // ---- C. Lô gửi chia sẻ --------------------------------------------------------------------------------------------------------------
    let rk = 0
    const NET = { kind: 'errno', code: 'ECONNREFUSED', message: 'fetch failed (connect ECONNREFUSED)' }
    const batch = async ({ action = 'zalo_message_friend', errs }) => {
      const c = await make({ action, targets: people(errs.length), extra: { zaloMessageSendMode: 'share' }, content: 'Chào' })
      const b = await rpc('SELECT public.aka_agent_engine_claim_batch_v1($1::jsonb) AS r', [JSON.stringify({ staffId: STAFF, accountId: c.account, campaignId: c.campaign, runnerId: 'desktop:v698c',
        runtimeTarget: 'desktop', actions: [{ code: action }], maxTargets: 50 })])
      assert.equal(b.items?.length, errs.length, JSON.stringify(b))
      const res = await rpc('SELECT public.aka_agent_engine_report_batch_v1($1::uuid, $2::jsonb, NULL, false) AS r', [b.leaseToken, JSON.stringify(b.items.map((it, i) => ({ targetRunId: it.targetRunId,
        outcomes: [errs[i] ? { resultKey: `v698-batch:${++rk}`, actionCode: action, stepKey: 'share', ok: false, phase: errs[i].phase ?? 'before_send', signal: errs[i].signal }
          : { resultKey: `v698-batch:${++rk}`, actionCode: action, stepKey: 'share', ok: true, phase: 'after_send', statusCode: 'campaign_detail_success' }] })))])
      assert.equal(res.ok, true, JSON.stringify(res))
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      const inputs = await rows('SELECT status, note, schedule FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])
      const locks = Number(await val('SELECT count(*) FROM public.auto_account_action_status WHERE account_id = $1 AND is_disable', [c.account]))
      return { c, res, camp, inputs, locks }
    }
    const net = { signal: NET }
    const BLANK = /tới *\(|lúc *\(|tới *\.|\{until\}/
    await db.query(V698.REPORT_OLD_DEF)
    const oldAll = await batch({ errs: [net, net, net] })
    assert.ok(BLANK.test(oldAll.inputs[1].note) && BLANK.test(oldAll.camp.note), 'trước V698 tái hiện câu thiếu giờ: ' + oldAll.camp.note)
    const oldSome = await batch({ errs: [null, net] })
    assert.ok(BLANK.test(oldSome.inputs[1].note), oldSome.inputs[1].note)
    await db.query(V698.REPORT_NEW_DEF)
    const all = await batch({ errs: Array(5).fill(net) })
    const times = new Set(all.inputs.map(x => /^Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới \d\d:\d\d \d\d\/\d\d \(NET01\)$/.exec(x.note)?.[0]))
    assert.ok(!times.has(undefined) && times.size <= 2, JSON.stringify(all.inputs.map(x => x.note)))
    assert.match(all.camp.note, /^Cả 5 bạn bè đều gửi không thành công(, phần lớn do)?: Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới \d\d:\d\d \d\d\/\d\d \(NET01\)\. Chiến dịch đã tạm dừng\.$/)
    assert.deepEqual([all.camp.status, all.inputs.map(x => x.status)], ['tạm dừng', Array(5).fill('chờ xử lý')])
    assert.ok(all.locks > 0 && all.locks === oldAll.locks, 'khoá thao tác như trước V698')
    pass(`cả lô hỏng vì mạng (62795): mọi người đều có giờ, ghi chú "${all.camp.note}"; khoá, data, tạm dừng như trước`)
    const some = await batch({ errs: [null, net, net] })
    assert.deepEqual(some.inputs.map(x => x.note), [null, 'Kết nối mạng bị gián đoạn (NET01)', 'Kết nối mạng bị gián đoạn (NET01)'])
    assert.equal(some.locks, 0)
    assert.deepEqual([some.inputs[1].status, some.camp.status], ['chờ xử lý', 'đang chạy'])
    pass('lô có người nhận được: tài khoản không bị ngưng nên câu chỉ còn "Kết nối mạng bị gián đoạn (NET01)", data về hàng đợi như trước')
    const z120 = { signal: { kind: 'zalo_code', code: '120', message: 'Zalo: Bạn đang bị cấm nhắn tin cho người lạ.' }, phase: 'after_send' }
    const r120 = await batch({ errs: [null, z120] })
    const at = r120.inputs[1]
    const shown = /^Zalo đang hạn chế nhắn người lạ, sẽ gửi lại người này lúc (\d\d:\d\d \d\d\/\d\d) \(Z120\)$/.exec(at.note)
    assert.ok(shown, at.note)
    assert.equal(shown[1], await val(`SELECT to_char($1::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM')`, [at.schedule]), 'giờ in = giờ data được hẹn lại')
    pass(`hẹn lại từng người trong lô (Z120): giờ in đúng giờ data được hẹn: "${at.note}"`)
    // Gửi thường (không theo lô): câu, khoá y như trước.
    const single = async def => {
      await db.query(def)
      const c = await make({ action: 'zalo_message_group_member', targets: people(1), content: 'Chào' })
      const claim = await rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify({ staffId: STAFF, accountId: c.account, campaignId: c.campaign, runnerId: 'desktop:v698d',
        runtimeTarget: 'desktop', actions: [{ code: 'zalo_message_stranger' }] })])
      await rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, false) AS r', [claim.targetRunId, claim.leaseToken, JSON.stringify([{ resultKey: `v698-single:${claim.targetRunId}`,
        actionCode: 'zalo_message_stranger', stepKey: 'message', ok: false, phase: 'before_send', signal: NET }])])
      const note = await val('SELECT note FROM public.auto_campaign_input_data WHERE campaign_id = $1', [c.campaign])
      const until = await val(`SELECT to_char(max(date_enable) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM') FROM public.auto_account_action_status WHERE account_id = $1 AND is_disable`, [c.account])
      assert.equal(note, `Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới ${until} (NET01)`)
      return note.replace(/\d\d:\d\d \d\d\/\d\d/, '<giờ>')
    }
    assert.equal(await single(V698.REPORT_OLD_DEF), await single(V698.REPORT_NEW_DEF))
    pass('gửi thường không theo lô: câu và khoá y như trước, giờ in = giờ khoá')
  } finally { await db.end().catch(() => {}); stop() }
}

/** D. Cổng Desktop thật (desktopZaloPort.ts) và zaloRuntimeService: lỗi ở bước lấy link group. */
async function desktopPart(E) {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v698-'))
  try {
    const entry = path.join(dir, 'entry.ts')
    fs.writeFileSync(entry, `export { zaloGroupLinkCall, isZaloGroupLinkError } from ${JSON.stringify(path.join(ROOT, 'src/main/services/zaloGroupLinkError'))}
export { createDesktopZaloPort } from ${JSON.stringify(path.join(ROOT, 'src/main/engineAdapters/desktopZaloPort'))}
export { ZaloApiError } from 'zca-js'`)
    const out = path.join(dir, 'port.cjs')
    // Cổng kéo theo kho dữ liệu / Electron: thay mọi module của app trừ phần đang kiểm bằng bản rỗng.
    const keep = /packages\/campaign-engine|zaloGroupLinkError|zaloPreCallError|desktopZaloPort|campaignMediaExecution|src\/shared\//
    await esbuild.build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error', absWorkingDir: ROOT, nodePaths: [path.join(ROOT, 'node_modules')],
      plugins: [{ name: 'stub', setup(build) {
        build.onResolve({ filter: /^\.{1,2}\// }, async args => {
          if (args.pluginData === 'skip' || args.importer === entry) return undefined
          const r = await build.resolve(args.path, { resolveDir: args.resolveDir, importer: args.importer, kind: args.kind, pluginData: 'skip' })
          if (r.errors.length || !r.path.startsWith(path.join(ROOT, 'src/main')) || keep.test(r.path)) return r
          return { path: r.path, namespace: 'stub' }
        })
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = new Proxy({}, { get: (t, k) => k === "__esModule" ? true : (() => undefined) })', loader: 'js' }))
        build.onResolve({ filter: /^(electron|better-sqlite3)$/ }, args => ({ path: args.path, external: true }))
      } }] })
    const m = require(out)
    const portFor = impl => m.createDesktopZaloPort({ accountId: 7, account: { id: 7, zaloUid: OWN_UID }, campaign: { id: 1, extraSettings: {} }, zaloRuntime: { addMemberToGroup: impl }, saveResolvedProfile: async () => {} })
    const add = async impl => { try { await portFor(impl).addGroupMember({}, { groupId: '9', memberId: '1', useShareMethod: true }); return null } catch (error) { return error } }
    const api = (message, code) => new m.ZaloApiError(message, code)
    const link = await add(() => m.zaloGroupLinkCall(async () => { throw api('Tham số không hợp lệ', 114) }))
    assert.deepEqual([link.signal.kind, link.signal.code, link.phase, link.evidence.zaloCode], ['engine', GROUP_LINK.signal, 'before_send', '114'])
    const sendStep = await add(async () => { throw api('Tham số không hợp lệ', 114) })
    assert.deepEqual([sendStep.signal.kind, String(sendStep.signal.code)], ['zalo_code', '114'], '114 ở bước gửi link cho người: giữ mã Zalo')
    const linkOther = await add(() => m.zaloGroupLinkCall(async () => { throw api('Vượt quá số request cho phép', 221) }))
    assert.deepEqual([linkOther.signal.kind, String(linkOther.signal.code)], ['zalo_code', '221'], 'mã khác ở bước lấy link: giữ nguyên')
    const linkNet = await add(() => m.zaloGroupLinkCall(async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }) }))
    assert.notEqual(linkNet.signal.code, GROUP_LINK.signal, 'đứt mạng lúc lấy link không phải CFG21')
    const raw = api('Tham số không hợp lệ', 114)
    const caught = await m.zaloGroupLinkCall(async () => { throw raw }).catch(e => e)
    assert.equal(caught, raw); assert.equal(caught.code, 114); assert.equal(caught.message, 'Tham số không hợp lệ'); assert.deepEqual(Object.keys(caught).sort(), Object.keys(api('x', 114)).sort())
    assert.equal(m.isZaloGroupLinkError(caught), true); assert.equal(m.isZaloGroupLinkError(api('x', 114)), false)
    assert.equal(await m.zaloGroupLinkCall(async () => 'ok'), 'ok')
    pass('cổng Desktop: 114 ở bước lấy link group → tín hiệu riêng, chưa gửi; 114 ở bước gửi, mã khác, đứt mạng giữ nguyên; bộ chạy cũ thấy đúng đối tượng lỗi cũ')
    const src = read('src/main/services/zaloRuntimeService.ts')
    const body = src.slice(src.indexOf('async addMemberToGroup('), src.indexOf('async addMemberToGroup(') + 2200)
    assert.equal(body.split('zaloGroupLinkCall(() => api.getGroupLinkDetail(groupId))').length, 2)
    assert.equal(src.split('zaloGroupLinkCall(').length, 2, 'chỉ bọc đúng bước lấy link của Thêm thành viên')
    pass('zaloRuntimeService chỉ gắn dấu cho lệnh lấy link group của Thêm thành viên')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  await desktopPart(E)
  console.log(`OK V698: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
