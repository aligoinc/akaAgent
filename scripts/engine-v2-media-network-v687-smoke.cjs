// V687: không tải được tệp của chiến dịch từ kho vì mạng (chưa gửi gì) thì thử lại thay vì dừng ngay: mã err_engine_media_unreachable mang câu, mã
// công khai và cách xử lý của NET01; thử lại 4 lần không được thì câu dừng là CFG01 "chọn lại ảnh…". PostgreSQL 17 cục bộ, không chạm DB thật.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-media-network-v687-smoke.cjs
// A. Bản sao danh mục production (26/11/2026 + V659) chạy nguyên văn migration: mọi phân loại trước / sau, gỡ, chặn chạy lại.
// B. Câu lỗi THẬT: code tải tệp của Desktop / App Server (campaignMediaSource.ts) gọi một máy chủ cục bộ lỗi nhiều kiểu.
// C. Lõi engine thật + RPC engine thật: chiến dịch không dừng vì một nhịp đứt mạng, data về hàng đợi, khoá 5 phút, lần thứ 4 mới dừng, câu khách thấy.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V687 = require('./build-v687-sql.cjs')
const V659 = require('./build-v659-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})

const PORT = Number(process.env.V687_TEST_PORT || 55687)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const CATALOG = JSON.parse(read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json'))
const { MEDIA_CODE, NET01, RETRY } = V687
const LOCAL_CODE = 'err_media_local_file_missing'
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

const media = (reason, extra = {}) => ({ kind: 'engine', code: 'media_unavailable', errorCode: MEDIA_CODE,
  message: `Không dùng được media "a.jpg": không có local path và cloud URL không tải được (${reason})`, ...extra })
const fly = reason => ({ kind: 'fly_command', code: 'campaign_media_download_failed', message: `Không tải được media chiến dịch tổng quan (bản 2): x.jpg: ${reason}` })
const exception = message => ({ kind: 'exception', message })
const CERTAIN = ['terminated', 'HTTP 408', 'HTTP 425', 'HTTP 429', 'HTTP 500', 'HTTP 502', 'HTTP 503', 'HTTP 504', 'HTTP 524']
const UNCERTAIN = ['fetch failed', 'fetch failed (read ECONNRESET)', 'The operation was aborted due to timeout', 'This operation was aborted']
const PERMANENT = ['HTTP 400', 'HTTP 401', 'HTTP 403', 'HTTP 404', 'HTTP 410', 'ENOSPC: no space left on device, write', 'Failed to parse URL from x',
  'EPERM: operation not permitted, open']
/** [nền tảng, thao tác, tín hiệu, mã ở before_send sau V687 (null = như trước V687)]. */
const CASES = []
for (const [reason, expected] of [...CERTAIN, ...UNCERTAIN].map(r => [r, RETRY])) {
  for (const [platform, action] of [['zalo', 'zalo_message_stranger'], ['zalo', 'zalo_message_friend'], ['zalo', 'zalo_message_group'],
    ['facebook', 'fb_post_group'], ['facebook', 'fb_message_page_inbox_customer']]) {
    CASES.push([platform, action, media(reason), expected])
    CASES.push([platform, action, media(reason, { message: media(reason).message.replace('không có local path', 'local path không tồn tại') }), expected])
  }
  CASES.push(['facebook', 'fb_post_group', exception(media(reason).message), expected])
  CASES.push(['zalo', 'zalo_message_stranger', fly(reason), expected])
  CASES.push(['zalo', 'zalo_message_group', fly(reason), expected])
}
for (const reason of PERMANENT) {
  CASES.push(['zalo', 'zalo_message_stranger', media(reason), null], ['facebook', 'fb_post_group', exception(media(reason).message), null],
    ['zalo', 'zalo_message_stranger', fly(reason), null])
}
for (const [platform, action, signal] of [
  ['zalo', 'zalo_message_stranger', media('', { message: 'Không dùng được media "a.jpg": không có local path hoặc cloud URL hợp lệ' })],
  ['zalo', 'zalo_message_stranger', media('', { errorCode: LOCAL_CODE, message: 'Không dùng được media "a.jpg": local path không tồn tại và không có cloud URL fallback' })],
  // Mã nơi chạy gửi kèm là mã khác: không bao giờ bị đổi dù câu có chữ giống.
  ['zalo', 'zalo_message_stranger', media('fetch failed', { errorCode: LOCAL_CODE })],
  ['zalo', 'zalo_message_stranger', media('fetch failed', { errorCode: 'err_cfg_zalo_web_image_only' })],
  ['zalo', 'zalo_message_stranger', { kind: 'engine', code: 'media_unavailable', errorCode: MEDIA_CODE, message: 'Media a.jpg chỉ có local path; Zalo Server cần cloud URL.' }],
  ['zalo', 'zalo_message_stranger', { kind: 'engine', code: 'media_unavailable', errorCode: MEDIA_CODE, message: 'Mỗi lượt gửi Zalo Server chỉ hỗ trợ tối đa 10 tệp.' }],
  ['zalo', 'zalo_message_stranger', { kind: 'fly_command', code: 'campaign_media_download_failed', message: 'Không đọc được kích thước ảnh chiến dịch a.jpg.' }],
  ['zalo', 'zalo_message_stranger', { kind: 'fly_command', code: 'campaign_media_download_failed', message: 'Không tải được media chiến dịch fetch failed.jpg: HTTP 404' }],
  ['zalo', 'zalo_message_stranger', media('HTTP 404', { message: 'Không dùng được media "fetch failed.jpg": không có local path và cloud URL không tải được (HTTP 404)' })],
  ['zalo', 'zalo_message_stranger', { kind: 'message_like', message: 'fetch failed (other side closed)' }],
  ['zalo', 'zalo_message_stranger', { kind: 'zalo_code', code: '114' }],
  ['facebook', 'fb_post_group', { kind: 'block', code: 'wait:fb_post_button', message: 'waitForSelector timeout: //div' }],
  ['facebook', 'fb_post_group', exception('Đăng bài thất bại: fetch failed')]
]) CASES.push([platform, action, signal, null])
const PHASES = ['before_send', 'in_flight', 'after_send']

async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v687-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V687.NAME}.sql`), V687.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V687.ROLLBACK_NAME}.sql`), V687.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    await db.query(read(`migrations/${V659.NAME}.sql`))
    // Thân report_v1 production 30/11 (sau V671), view lint production (bảng trạng thái hệ thống để trống: chỉ so trước / sau), quyền hàm.
    await db.query(V687.REPORT_OLD_DEF)
    await db.query('CREATE TABLE public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(`DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
      REVOKE ALL ON FUNCTION ${V687.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V687.SIG} TO service_role;
      REVOKE ALL ON FUNCTION ${V687.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO service_role;
      GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO aka_agent_desktop`)
    const reportMd5 = async () => md5((await db.query(`SELECT pg_get_functiondef('${V687.REPORT_SIG}'::regprocedure) d`)).rows[0].d)
    assert.equal(await reportMd5(), V687.REPORT_OLD_MD5)
    const owner = (await db.query(`SELECT pg_get_userbyid(proowner) o, proacl::text a FROM pg_proc WHERE oid = '${V687.SIG}'::regprocedure`)).rows[0]
    assert.deepEqual([owner.o, owner.a], [V687.META.owner, V687.META.acl])
    const def = async () => md5((await db.query(`SELECT pg_get_functiondef('${V687.SIG}'::regprocedure) d`)).rows[0].d)
    assert.equal(await def(), V687.OLD_MD5)
    pass('bản sao có đúng thân hàm phân loại, chủ và quyền như production đọc 30/11/2026')

    const grid = async () => {
      const combos = CASES.flatMap(([platform, action, signal], i) => PHASES.map(phase => ({ i, platform, action, phase, signal })))
      const { rows } = await db.query(`SELECT (c->>'i')::int i, c->>'phase' phase, s.error_code code, s.rule_id, s.matched_by, s.is_catch_all
        FROM jsonb_array_elements($1::jsonb) c
        LEFT JOIN LATERAL public.aka_agent_engine_classify_signal(c->>'platform', c->>'action', c->>'phase', c->'signal') s ON true`, [JSON.stringify(combos)])
      return new Map(rows.map(r => [`${r.i}|${r.phase}`, r]))
    }
    const dump = async () => {
      const out = {}
      for (const t of ['auto_error', 'auto_outcome_policies', 'auto_outcome_signal_rules', 'auto_status', 'auto_system_settings']) {
        out[t] = md5(JSON.stringify((await db.query(`SELECT to_jsonb(t) r FROM public.${t} t ORDER BY id`)).rows))
      }
      return out
    }
    // Thiết lập bộ kiểm lỗi Facebook như production 30/11/2026 (rút gọn danh sách mã).
    const WATCH = { fire: true, enabled: true, knownCodes: ['err_engine_cancelled', NET01, MEDIA_CODE], maxPerDay: 10 }
    await db.query(`DELETE FROM public.auto_system_settings WHERE key = 'engine.error_watch'`)
    await db.query(`INSERT INTO public.auto_system_settings (id, key, value) OVERRIDING SYSTEM VALUE VALUES (990687, 'engine.error_watch', $1::jsonb::text)`, [JSON.stringify(WATCH)])
    const watch = async () => (await db.query(`SELECT value FROM public.auto_system_settings WHERE key = 'engine.error_watch'`)).rows[0].value
    const watchBefore = await watch()
    const before = await grid()
    const tables = await dump()
    for (const [i, [platform, , signal, expected]] of CASES.entries()) {
      if (expected && platform === 'zalo') assert.equal(before.get(`${i}|before_send`).code, MEDIA_CODE, `trước V687: ${JSON.stringify(signal)}`)
    }
    pass('trước V687: mọi lần không tải được tệp từ kho (Desktop / App Server / Fly) đều ra CFG01 dừng ngay')

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V687.NAME}')`)
    await assert.rejects(db.query(V687.migration), /V687 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V687.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal(await def(), V687.OLD_MD5, 'apply rồi ROLLBACK không đổi gì')
    await db.query(`UPDATE public.auto_outcome_policies SET streak_threshold = 9 WHERE error_code = '${NET01}' AND action_code = 'fb_post_group'`)
    await assert.rejects(db.query(V687.migration), /Chính sách NET01 của fb_post_group khác bản đã đọc/)
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.auto_outcome_policies SET streak_threshold = 4 WHERE error_code = '${NET01}' AND action_code = 'fb_post_group'`)
    pass('kiểm trước khi chạy: đã có trong sổ / chính sách NET01 khác thì từ chối, không đổi gì')

    await db.query(V687.migration)
    assert.equal(await def(), V687.NEW_MD5)
    assert.equal(await reportMd5(), V687.REPORT_NEW_MD5)
    await assert.rejects(db.query(V687.migration), /khác bản đã đọc 30\/11\/2026/)
    await db.query('ROLLBACK')
    const after = await grid()
    let changed = 0
    for (const [i, [platform, action, signal, expected]] of CASES.entries()) {
      for (const phase of PHASES) {
        const b = before.get(`${i}|${phase}`), a = after.get(`${i}|${phase}`)
        if (phase === 'before_send' && expected) {
          assert.deepEqual([a.code, a.rule_id, a.is_catch_all], [expected, null, false], `${platform} ${action} ${JSON.stringify(signal)}`)
          changed++
        } else {
          assert.deepEqual(a, b, `giữ nguyên: ${platform} ${action} ${phase} ${JSON.stringify(signal)}`)
        }
      }
    }
    pass(`sau V687: ${changed} tín hiệu ở pha chưa gửi đổi sang mã thử lại (câu NET01); ${CASES.length * 3 - changed} tín hiệu khác (404 / 403, hết đĩa, tệp trên máy, đã / đang gửi…) giữ nguyên`)
    assert.deepEqual((await dump()).auto_outcome_signal_rules, tables.auto_outcome_signal_rules)
    const codes = (await db.query(`SELECT error_code, public_code, error_class, customer_title, customer_help FROM public.auto_error
      WHERE error_code IN ('${NET01}', '${RETRY}') ORDER BY error_code`)).rows
    assert.equal(codes.length, 2)
    assert.deepEqual({ ...codes[0], error_code: '' }, { ...codes[1], error_code: '' }, 'mã mới dùng đúng mã công khai, nhóm, câu của NET01')
    assert.equal(codes[0].public_code, 'NET01')
    const others = async () => md5(JSON.stringify((await db.query(`SELECT to_jsonb(e) r FROM public.auto_error e WHERE error_code <> '${RETRY}' ORDER BY id`)).rows)
      + JSON.stringify((await db.query(`SELECT to_jsonb(p) r FROM public.auto_outcome_policies p WHERE source <> 'v687' ORDER BY id`)).rows))
    const untouched = await others()
    assert.deepEqual(JSON.parse(await watch()), { ...WATCH, knownCodes: [...WATCH.knownCodes, RETRY] })
    pass('bộ kiểm lỗi Facebook: mã mới vào knownCodes cùng NET01 và CFG01 (không thành ca mới), các thiết lập khác giữ nguyên')
    pass('mã mới: cùng mã công khai NET01, cùng câu, cùng nhóm với NET01 (trang mã lỗi công khai vẫn một dòng)')

    for (const action of V687.POLICY_ACTIONS) {
      for (const rt of action.startsWith('zalo_') ? ['desktop', 'fly', 'server'] : ['desktop']) {
        for (const code of [NET01, RETRY]) {
          const p = (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, 'before_send') p`, [code, action, rt])).rows[0].p
          assert.deepEqual([p.target_effect, p.lock_minutes, p.streak_threshold, p.target_streak_effect, p.campaign_effect, p.quota_effect],
            ['requeue', 5, 4, 'increment', 'pause', 'no_count'], `${code} ${action} ${rt}`)
          assert.equal(p.log_template, 'Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới {until}', `${code} ${action} ${rt}`)
        }
      }
    }
    pass('NET01 và mã mới, mọi thao tác gửi tệp, mọi nơi chạy: data về hàng đợi, khoá 5 phút, không tính lượt, 4 lần liền mới dừng')

    await db.query(V687.rollback)
    assert.equal(await def(), V687.OLD_MD5)
    assert.equal(await reportMd5(), V687.REPORT_OLD_MD5)
    assert.equal(await others(), untouched, 'gỡ không đụng mã / chính sách khác')
    assert.equal(await watch(), watchBefore, 'gỡ trả knownCodes như cũ')
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.auto_outcome_policies WHERE error_code = '${RETRY}'`)).rows[0].n, 0)
    const back = await grid()
    for (const [key, value] of before) assert.deepEqual(back.get(key), value)
    await assert.rejects(db.query(V687.rollback), /không phải bản V687/)
    await db.query('ROLLBACK')
    await db.query(V687.migration)
    assert.equal(await def(), V687.NEW_MD5)
    assert.equal(await others(), untouched, 'apply lại không đụng mã / chính sách khác')
    assert.equal(JSON.parse(await watch()).knownCodes.filter(x => x === RETRY).length, 1)
    pass('bản gỡ trả đúng thân cũ và mọi phân loại như trước, gỡ lần hai bị từ chối, apply lại được')
    return { db, stop }
  } catch (error) { await stop(); throw error }
}

async function realMessages(db) {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v687-'))
  const out = path.join(dir, 'media.cjs')
  await esbuild.build({ entryPoints: [path.join(ROOT, 'src/main/services/campaignMediaSource.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error' })
  const m = require(out)
  const server = http.createServer((req, res) => {
    const kind = req.url.slice(1).split('?')[0]
    if (/^\d+$/.test(kind)) { res.statusCode = Number(kind); return res.end('x') }
    if (kind === 'reset') return req.socket.destroy()
    if (kind === 'cut') { res.writeHead(200, { 'content-type': 'image/png', 'content-length': '100000' }); res.write('abc'); return setTimeout(() => req.socket.destroy(), 30) }
    if (kind === 'ok') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end('ok') }
    // 'hang': không trả lời (hết hạn chờ).
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const realTimeout = AbortSignal.timeout
  const codeOf = async url => {
    const temp = []
    try { await m.resolveCampaignMediaSource({ name: 'ảnh 1.png', cloudUrl: url }, temp); m.cleanupCampaignMediaTempFiles(temp); return ['ok', 'ok'] } catch (error) {
      const signal = { kind: 'engine', code: 'media_unavailable', errorCode: m.campaignMediaErrorCode(error), message: error.message }
      const { rows } = await db.query(`SELECT error_code FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', $1::jsonb)`, [JSON.stringify(signal)])
      return [rows[0].error_code, error.message]
    }
  }
  try {
    AbortSignal.timeout = () => realTimeout.call(AbortSignal, 250)
    const expected = { reset: RETRY, cut: RETRY, hang: RETRY, 429: RETRY, 500: RETRY, 503: RETRY, 404: MEDIA_CODE, 403: MEDIA_CODE, ok: 'ok' }
    const seen = []
    for (const [kind, code] of Object.entries(expected)) {
      const [got, message] = await codeOf(`${base}/${kind}`)
      assert.equal(got, code, `${kind}: ${message}`)
      seen.push(`${kind} → ${got}`)
    }
    const [dns, dnsMessage] = await codeOf('http://khong-co-ten-mien.invalid/a.png')
    assert.equal(dns, RETRY, dnsMessage)
    const [refused, refusedMessage] = await codeOf('http://127.0.0.1:1/a.png')
    assert.equal(refused, RETRY, refusedMessage)
    pass(`câu lỗi thật của code tải tệp Desktop / App Server: ${seen.join(', ')}, không phân giải được tên miền và bị từ chối kết nối → ${RETRY}`)
  } finally {
    AbortSignal.timeout = realTimeout
    server.closeAllConnections(); server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  const chat = [process.env.CHAT_REPO, path.resolve(ROOT, '../akaAgentChatApi'), path.resolve(ROOT, '../../../../akaAgentChatApi')].filter(Boolean)
    .map(d => path.join(d, 'packages/zalo-zca-adapter/src/index.ts')).find(f => fs.existsSync(f))
  assert.ok(chat, 'cần CHAT_REPO để đối chiếu câu của Fly')
  const source = fs.readFileSync(chat, 'utf8')
  assert.equal(source.split('`Không tải được media chiến dịch ${file.fileName}: ${message}`').length - 1, 2)
  assert.equal(source.split('`Không tải được media chiến dịch ${file.fileName}: HTTP ${response.status}`').length - 1, 1)
  assert.match(source, /code = "campaign_media_download_failed"/)
  pass('câu và mã của runtime Fly trong code ChatApi đúng dạng V687 nhận')
}

async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v687-'))
  const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] })
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, 'packages/campaign-engine/tsconfig.json'), '--outDir', out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('tsc: ' + (r.stdout || r.stderr))
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  return import(pathToFileURL(path.join(out, 'index.js')).href)
}

async function enginePart() {
  const E = await loadEngine()
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v687-engine-', timeoutMs: 600_000 })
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
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9687, ORG = 687
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 987000
    const make = async (targets = 3) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const images = [{ name: 'x.jpg', cloudUrl: 'https://cdn/x.jpg' }]
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
        extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Gửi tệp', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false,
        $3, $4, 'Chào', '{"enableMessage": true}'::jsonb, $5::jsonb)`, [campaign, account, STAFF, ORG, JSON.stringify(images)])
      for (let i = 0; i < targets; i++) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, 'Khách', $3, 'chờ xử lý', false)`, [++nextId, campaign, `09${String(nextId).padStart(8, '0')}`])
      }
      return { account, campaign, images }
    }
    /** prepare: mảng lỗi lần lượt của từng lần tải tệp (null = tải được), hết mảng thì lặp phần tử cuối. */
    const run = async (c, prepare, opts = {}) => {
      const calls = [], lines = []
      let at = 0
      const port = {
        findUser: async (_ctx, phone) => {
          if (opts.findFail) throw E.zaloPortErrorFrom(Object.assign(new Error('fetch failed (read ECONNRESET)'), { code: 'ECONNRESET' }), { operation: 'read', answered: false })
          return E.normalizeZaloFoundUser({ userId: `uid-${phone}`, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${phone}` })
        },
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, isOptedOut: async () => false,
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => { calls.push(`text:${uid}`); return { response: { msgId: 'mt' }, msgId: 'mt' } },
        prepareMedia: async (_ctx, items) => {
          const reason = prepare[Math.min(at++, prepare.length - 1)]
          calls.push(`prepare:${reason ?? 'ok'}`)
          if (reason) throw E.mediaUnavailableError(media(reason).message)
          return items.map(item => ({ name: E.campaignMediaName(item), ref: '/tmp/x.jpg' }))
        },
        sendMedia: async (_ctx, input) => { calls.push(`media:${input.threadId}`); return { response: { msgId: 'mm' }, msgId: 'mm' } },
        sendFriendRequest: async () => ({}), rewriteMessage: async () => '', friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {}, changeAlias: async () => '', applyAkaBizTags: async () => 1
      }
      const core = { id: c.campaign, actionId: 'zalo_message_phone', accountId: c.account, content: 'Chào', extraSettings: { enableMessage: true }, images: c.images,
        dataTargetSourceMode: null }
      const clock = { now: () => Date.now(), sleep: (ms, signal) => new Promise(resolve => {
        if (signal?.aborted) return resolve(false)
        if (ms === 61000) return signal?.addEventListener('abort', () => resolve(false), { once: true })
        setImmediate(() => resolve(!signal?.aborted))
      }) }
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock, events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v687', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign,
        campaignName: 'Gửi tệp', accountName: 'Zalo', campaignNote: null, targetLabel: E.zaloMessagePhoneTargetLabel,
        actionName: code => E.ZALO_MESSAGE_PHONE_ACTION_NAMES[code] ?? code, ...E.zaloMessagePhoneClaimPlan(core),
        buildSteps: () => E.buildZaloMessagePhoneSteps(core, port, { account: { id: c.account, name: 'Zalo' }, mediaStepTimeoutMs: 600000 }),
        validateCampaign: () => E.validateZaloMessagePhone(core, { zaloWeb: false }),
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: 61000, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      const inputs = (await rows('SELECT status FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])).map(r => r.status)
      const locks = await rows(`SELECT action_code, extract(epoch FROM time_enable - now())/60 AS minutes, disabled_error_code code FROM public.auto_account_action_status
        WHERE account_id = $1 AND time_enable > now() ORDER BY action_code`, [c.account]).catch(async () => [])
      const streak = Number(await val('SELECT coalesce((SELECT count_consecutive_bad_targets FROM public.auto_campaign_error_state WHERE campaign_id = $1), 0)', [c.campaign]))
      return { result, calls, lines, status: camp.status, note: camp.note, inputs, locks, streak }
    }
    const runFindFail = c => run(c, [null], { findFail: true })
    const unlock = c => db.query(`UPDATE public.auto_account_action_status SET time_enable = now() - interval '1 second', is_enable = true WHERE account_id = $1`, [c.account])
      .catch(() => db.query('DELETE FROM public.auto_account_action_status WHERE account_id = $1', [c.account]))

    // Trước V687: một lần đứt mạng là dừng chiến dịch.
    const old = await make()
    const r0 = await run(old, ['fetch failed'])
    assert.deepEqual([r0.status, r0.inputs], ['tạm dừng', ['chờ xử lý', 'chờ xử lý', 'chờ xử lý']])
    assert.ok(!r0.calls.some(x => x.startsWith('media:')))
    pass('trước V687 (lõi + RPC thật): một lần đứt mạng lúc tải tệp → chiến dịch tạm dừng ngay')

    // Phần dữ liệu và hàm phân loại nguyên văn migration; report_v1 của DB thử là bản V532 nên thay đúng đoạn nối câu dừng của bản production.
    await db.query(`UPDATE public.auto_error SET customer_title = 'Kết nối mạng bị gián đoạn', customer_help = NULL WHERE error_code = '${NET01}'`)
    await db.query(`UPDATE public.auto_outcome_policies SET log_template = 'Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới {until}' WHERE error_code = '${NET01}' AND action_code IS NOT NULL`)
    const insertError = V687.migration.slice(V687.migration.indexOf('INSERT INTO public.auto_error'), V687.migration.indexOf('CREATE OR REPLACE FUNCTION'))
    await db.query(`UPDATE public.auto_error SET customer_title = 'Không tải được ảnh, video hoặc tệp của chiến dịch',
      customer_help = 'Mở chiến dịch, chọn lại ảnh, video hoặc tệp rồi bấm Tiếp tục chiến dịch.' WHERE error_code = '${MEDIA_CODE}'`)
    await db.query(insertError)
    await db.query(V687.NEW)
    assert.equal(V687.REPORT_NEW_DEF.split(V687.REPORT_TO).length, 2)
    const reportDef = (await db.query(`SELECT pg_get_functiondef('${V687.REPORT_SIG}'::regprocedure) d`)).rows[0].d
    assert.equal(reportDef.split("        || coalesce(v_note, 'Lỗi không xác định');").length, 2)
    await db.query(reportDef.replace("        || coalesce(v_note, 'Lỗi không xác định');", () => V687.REPORT_TO))
    const c = await make()
    const r1 = await run(c, ['The operation was aborted due to timeout'])
    assert.notEqual(r1.status, 'tạm dừng')
    assert.deepEqual(r1.inputs, ['chờ xử lý', 'chờ xử lý', 'chờ xử lý'])
    assert.equal(r1.streak, 1)
    assert.equal(r1.calls.filter(x => x.startsWith('prepare')).length, 1, 'không chạy tiếp data khác khi đang khoá')
    assert.ok(!r1.calls.some(x => x.startsWith('media:') || x.startsWith('text:')), 'chưa gửi gì')
    assert.ok(r1.lines.some(l => /Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới .*\(NET01\)/.test(l)) && !r1.lines.some(l => /CFG01|ảnh|⏸/.test(l)), r1.lines.join(' / '))
    const wait = await run(c, [null])
    assert.match(String(wait.note), /^⏳ Kết nối mạng bị gián đoạn, chạy tiếp lúc .*\(NET01\)$/)
    assert.ok(!wait.calls.some(x => x.startsWith('prepare')), 'còn khoá 5 phút: chưa chạy lại')
    assert.notEqual(wait.status, 'tạm dừng')
    await unlock(c)
    const r2 = await run(c, [null])
    assert.deepEqual(r2.inputs, ['hoàn thành', 'hoàn thành', 'hoàn thành'])
    assert.equal(r2.calls.filter(x => x.startsWith('media:')).length, 3, 'mỗi người một tin, không trùng')
    assert.equal(r2.streak, 0)
    pass(`sau V687: một lần không nối được tới kho → data về hàng đợi, tài khoản khoá, chiến dịch không dừng; hết khoá chạy lại gửi đủ 3 người, mỗi người một lần; khách thấy "${r1.lines.find(l => /NET01/.test(l))}" và "${wait.note}"`)

    const d = await make()
    const four = async (target, reason) => {
      let last
      for (let i = 1; i <= 4; i++) {
        last = await run(target, [reason])
        assert.equal(last.streak, i)
        if (i < 4) {
          assert.notEqual(last.status, 'tạm dừng', `lần ${i} chưa dừng`)
          assert.ok(!last.lines.some(l => /CFG01|ảnh/.test(l)) && !/CFG01|ảnh/.test(String(last.note)), `lần ${i} còn thử lại: chỉ nói mạng`)
          await unlock(target)
        }
      }
      assert.equal(last.status, 'tạm dừng')
      assert.ok(!last.calls.some(x => x.startsWith('media:')))
      return last
    }
    const STOP = 'Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Không tải được ảnh, video hoặc tệp của chiến dịch (CFG01). '
      + 'Mở chiến dịch, chọn lại ảnh, video hoặc tệp rồi bấm Tiếp tục chiến dịch.'
    const stopped = await four(d, 'fetch failed')
    assert.equal(stopped.note, STOP)
    for (const reason of ['The operation was aborted due to timeout', 'terminated', 'HTTP 503']) assert.equal((await four(await make(), reason)).note, STOP, reason)
    pass(`thử lại 4 lần vẫn không tải được (không nối được, quá 60 giây, đứt giữa lúc tải, kho 503) → tạm dừng, ba lần đầu chỉ nói mạng, ghi chú dừng: ${stopped.note}`)
    console.log('     tiến trình lần thứ 4: ' + stopped.lines.filter(l => /⚠️|⏸|❌/.test(l)).join(' | '))
    console.log('     ghi chú data sau khi dừng: ' + (await rows('SELECT note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [d.campaign])).map(r => r.note).join(' | '))

    // Khách đã thay ảnh rồi bấm Tiếp tục: chạy được thì chuỗi về 0. Chưa sửa mà bấm Tiếp tục: lần hỏng kế tiếp dừng lại ngay, vẫn chỉ ảnh.
    const resume = c => db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [c.campaign])
    await unlock(d); await resume(d)
    const again = await run(d, ['fetch failed'])
    assert.deepEqual([again.status, again.streak], ['tạm dừng', 5])
    assert.match(String(again.note), /Không tải được ảnh, video hoặc tệp của chiến dịch \(CFG01\)/)
    await unlock(d); await resume(d)
    const fixed = await run(d, [null])
    assert.deepEqual([fixed.streak, fixed.inputs], [0, ['hoàn thành', 'hoàn thành', 'hoàn thành']])
    assert.equal(fixed.calls.filter(x => x.startsWith('media:')).length, 3)
    pass('bấm Tiếp tục khi ảnh vẫn hỏng: dừng lại ngay với câu chọn lại ảnh; ảnh đã tải được: gửi đủ, chuỗi lỗi về 0, không gửi trùng')

    // Hai chiến dịch cùng tài khoản: cái hỏng ảnh làm cái kia chờ 5 phút mỗi lần; cái hỏng dừng sau 4 lần thì cái kia chạy tiếp bình thường.
    const bad = await make(2)
    const good = { account: bad.account, campaign: ++nextId, images: bad.images }
    await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
      extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Gửi tệp 2', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false,
      $3, $4, 'Chào', '{"enableMessage": true}'::jsonb, $5::jsonb)`, [good.campaign, good.account, STAFF, ORG, JSON.stringify(good.images)])
    for (let i = 0; i < 2; i++) await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
      VALUES ($1, $2, 'Khách', $3, 'chờ xử lý', false)`, [++nextId, good.campaign, `09${String(nextId).padStart(8, '0')}`])
    for (let i = 1; i <= 4; i++) {
      const b = await run(bad, ['fetch failed'])
      const g = await run(good, [null])
      assert.ok(!g.calls.some(x => x.startsWith('media:')), `lần ${i}: tài khoản đang khoá nên chiến dịch kia chờ`)
      assert.notEqual(g.status, 'tạm dừng')
      assert.equal(g.streak, 0, 'chuỗi lỗi tính riêng từng chiến dịch')
      assert.equal(b.streak, i)
      await unlock(bad)
    }
    const g = await run(good, [null])
    assert.deepEqual(g.inputs, ['hoàn thành', 'hoàn thành'])
    assert.equal((await rows('SELECT status FROM public.auto_campaigns WHERE id = $1', [bad.campaign]))[0].status, 'tạm dừng')
    pass('hai chiến dịch một tài khoản: chỉ cái hỏng ảnh bị dừng sau 4 lần; cái kia chờ hết khoá rồi gửi đủ, chuỗi lỗi không lây sang')

    // Mất mạng kiểu khác (không phải tải tệp) đủ 4 lần: câu dừng vẫn là NET01 như trước.
    const other = await make()
    for (let i = 0; i < 3; i++) { await run(other, ['fetch failed']); await unlock(other) }
    const mixedStop = await runFindFail(other)
    assert.equal(mixedStop.status, 'tạm dừng')
    assert.match(String(mixedStop.note), /Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới .*\(NET01\)$/)
    pass('lần cuối là mất mạng tới Zalo (không phải tải tệp): câu dừng giữ NET01 như trước')

    const e = await make()
    const r404 = await run(e, ['HTTP 404'])
    assert.equal(r404.status, 'tạm dừng')
    assert.match(String(r404.note), /CFG01|tải được/)
    pass('tệp không còn trên kho (404) vẫn dừng ngay với CFG01')
    // Gửi dạng chia sẻ: tệp tải một lần trước cả lô; tải hỏng thì cả lô chờ, không tạm dừng.
    const shareData = { ...data,
      claimBatch: ctx => rpc('SELECT public.aka_agent_engine_claim_batch_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      reportBatch: (tok, items, size, stopped) => rpc('SELECT public.aka_agent_engine_report_batch_v1($1, $2::jsonb, $3, $4) AS r', [tok, JSON.stringify(items), size, stopped]) }
    const GROUP = 'zalo_message_group'
    const makeShare = async () => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const extra = { zaloMessageSendMode: 'share', actionLimits: { byActionCode: { [GROUP]: { dailyLimit: 500, rateLimitCount: 500, rateLimitMinutes: 60 } } } }
      const images = [{ name: 'x.jpg', cloudUrl: 'https://cdn/x.jpg' }]
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings, images)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Chia sẻ', $2, $3, 'chờ xử lý', now() - interval '1 minute', false, $4, $5, 'Chào', $6::jsonb, $7::jsonb)`,
      [campaign, GROUP, account, STAFF, ORG, JSON.stringify(extra), JSON.stringify(images)])
      for (let i = 0; i < 3; i++) await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, uid, status, is_delete) OVERRIDING SYSTEM VALUE
        VALUES ($1, $2, 'Nhóm', $3, 'chờ xử lý', false)`, [++nextId, campaign, `g${nextId}`])
      return { account, campaign, extra, images }
    }
    const runShare = async (s, reason) => {
      const calls = [], lines = []
      const port = {
        getUserProfile: async () => null, saveResolvedProfile: async () => {}, isOptedOut: async () => false, takeContentIndex: async () => 0,
        prepareMedia: async (_ctx, items) => {
          calls.push('prepare')
          if (reason) throw E.mediaUnavailableError(media(reason).message)
          return items.map(item => ({ name: E.campaignMediaName(item), ref: item.cloudUrl }))
        },
        rewriteMessage: async (_ctx, content) => content,
        sendMedia: async (_ctx, input) => { calls.push(`media:${input.threadId}`); return { response: { attachment: [{ msgId: 'm' }] }, msgId: null } },
        forwardMessage: async (_ctx, input) => { calls.push('forward'); return { response: {}, results: input.threadIds.map(threadId => ({ threadId, ok: true })) } }
      }
      const cc = { id: s.campaign, actionId: GROUP, accountId: s.account, content: 'Chào', extraSettings: s.extra, images: s.images, dataTargetSourceMode: null }
      const type = E.zaloCampaignType(GROUP)
      await E.runUnit({ data: shareData, journal: new E.MemoryJournal(), events: { progress: l => lines.push(l.text), trace: () => {} },
        clock: { now: () => Date.now(), sleep: (ms, signal) => new Promise(resolve => {
          if (signal?.aborted) return resolve(false)
          if (ms === 61000) return signal?.addEventListener('abort', () => resolve(false), { once: true })
          setImmediate(() => resolve(!signal?.aborted))
        }) } }, {
        runnerId: 'desktop:v687-share', runtimeTarget: 'desktop', staffId: STAFF, accountId: s.account, campaignId: s.campaign, actionId: GROUP,
        campaignName: 'Chia sẻ', accountName: 'Zalo', campaignNote: null, targetLabel: type.targetLabel, actionName: code => type.actionNames[code] ?? code,
        ...type.claimPlan(cc), buildSteps: () => [],
        batch: type.buildBatch(cc, port, { sleepBetweenBatchesSeconds: 0, readTimeoutMs: 5000, mediaTimeoutMs: 5000, sendTimeoutMs: 5000 }),
        validateCampaign: () => type.validate?.(cc, { zaloWeb: false }) ?? [],
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [s.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: 61000, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      return { calls, lines, status: await val('SELECT status FROM public.auto_campaigns WHERE id = $1', [s.campaign]),
        inputs: (await rows('SELECT status FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [s.campaign])).map(r => r.status) }
    }
    const s = await makeShare()
    const s1 = await runShare(s, 'fetch failed')
    assert.notEqual(s1.status, 'tạm dừng', s1.lines.join(' / '))
    assert.deepEqual(s1.inputs, ['chờ xử lý', 'chờ xử lý', 'chờ xử lý'])
    assert.ok(!s1.calls.some(x => x !== 'prepare'), 'chưa gửi ai')
    await unlock(s)
    const s2 = await runShare(s, null)
    assert.deepEqual(s2.inputs, ['hoàn thành', 'hoàn thành', 'hoàn thành'], s2.lines.join(' / '))
    assert.equal(s2.calls.filter(x => x.startsWith('media:')).length, 3)
    pass('gửi dạng chia sẻ: đứt mạng lúc tải tệp → cả lô chờ, không dừng; chạy lại gửi đủ 3 nhóm, mỗi nhóm một lần')

    // Lỗi rồi được rồi lỗi: chuỗi về 0 sau khi gửi được.
    const f = await make(4)
    await run(f, ['fetch failed']); await unlock(f)
    const mixed = await run(f, [null, 'terminated'])
    assert.equal(mixed.streak, 1, 'gửi được một người thì chuỗi lỗi tính lại từ đầu')
    assert.notEqual(mixed.status, 'tạm dừng')
    assert.equal(mixed.inputs.filter(s => s === 'hoàn thành').length, 1)
    pass('mạng chập chờn (được rồi lỗi): chuỗi lỗi tính lại từ đầu, chiến dịch không dừng')
  } finally { await db.end().catch(() => {}); await stop() }
}

async function main() {
  const { db, stop } = await catalogPart()
  try { await realMessages(db) } finally { await db.end().catch(() => {}); await stop() }
  await enginePart()
  console.log(`V687: ${checks} nhóm đạt`)
}
main().catch(error => { console.error(error); process.exit(1) })
