// "Nhắn tin theo SĐT" chạy bằng UID có sẵn trong data (docs/CAMPAIGN_HISTORY_DATA_PICKER_PLAN.md mục 5.1, công tắc
// `campaign.phone_reuse_uid`): lõi thật (packages/campaign-engine) + cổng Zalo giả, không DB, không mạng. Các bước chạy bằng một vòng
// chạy thu nhỏ theo đúng luật của runUnit (requires, enabled, cổng kiểm không tạo kết quả, quyết định "skip" của claim).
// Chạy: node scripts/campaign-engine-phone-reuse-uid-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')

const ROOT = path.resolve(__dirname, '..')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-reuse-uid-'))
  const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] })
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, 'packages/campaign-engine/tsconfig.json'), '--outDir', out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('tsc: ' + (r.stdout || r.stderr))
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  return { E: await import(pathToFileURL(path.join(out, 'index.js')).href), out }
}

const UID = '4213006823217895530'
const OWN = '7700000000000000001'
const PHONE = '0912345678'

function makePort(opts = {}) {
  const calls = { findUser: 0, belongs: 0, enabled: 0, profile: 0, sendText: [], optOut: [], saveFound: 0 }
  const port = {
    findUser: async (_ctx, phone) => {
      calls.findUser++
      if (opts.findUserNull) return null
      return { uid: '9999000000000000999', phone, globalId: 'G-PHONE', displayName: 'Tra so', raw: {} }
    },
    phoneSearchLimitScope: async () => null,
    saveFoundUser: async () => { calls.saveFound++ },
    getUserProfile: async (_ctx, uid) => {
      calls.profile++
      if (opts.profileThrows) throw new Error('Zalo 221')
      if (opts.profileNull) return null
      return { uid, globalId: 'G-UID', displayName: 'Lan Zalo', raw: { userId: uid } }
    },
    saveResolvedProfile: async () => {},
    ownZaloUid: async () => OWN,
    isOptedOut: async (_ctx, identity) => { calls.optOut.push(identity); return false },
    prepareOptOutLink: async () => ({ id: 'link', isOptedOut: false }),
    takeContentIndex: async () => 0,
    businessNow: async () => new Date('2026-12-14T03:00:00Z'),
    sendText: async (_ctx, uid, message) => { calls.sendText.push({ uid, message: typeof message === 'string' ? message : message.msg }); return { response: { msgId: 'm1' }, msgId: 'm1' } },
    sendFriendRequest: async () => ({}),
    prepareMedia: async () => [],
    sendMedia: async () => ({ response: {}, msgId: 'm2' }),
    trace: () => {}
  }
  if (opts.withReuse !== false) {
    port.phoneReuseUidEnabled = async () => {
      calls.enabled++
      if (opts.settingThrows) throw new Error('DB down')
      if (opts.settingHangs) return new Promise(() => {})
      return opts.enabled !== false
    }
    port.uidBelongsToAccount = async (_ctx, uid) => {
      calls.belongs++
      if (opts.belongsThrows) throw new Error('fetch failed')
      if (opts.belongsHangs) return new Promise(() => {})
      return opts.belongs !== false && uid.replace(/_0$/, '') === UID
    }
  }
  return { port, calls }
}

/** Vòng chạy thu nhỏ theo luật runTargetSteps của runUnit.ts (không DB): mỗi kết quả không ok coi như DB chốt data (dừng). */
async function runSteps(steps, target, actions = {}) {
  const state = {}
  const succeeded = new Set()
  const reports = []
  const signal = new AbortController().signal
  for (const step of steps) {
    const gate = step.gate ? undefined : actions[step.actionCode]
    const ctx = { targetRunId: 1, leaseToken: 'l', target, state, signal, gate, gateSettings: {}, progress: () => {} }
    if (step.requires?.some(key => !succeeded.has(key))) continue
    if (step.enabled && !step.enabled(ctx)) continue
    const raw = gate?.decision === 'skip' ? { ok: true, statusCode: 'campaign_detail_skipped' } : await step.run(ctx)
    if (raw.ok && raw.state) Object.assign(state, raw.state)
    if (raw.ok && raw.noOutcome && !step.gate) continue
    if (step.gate && raw.ok) { succeeded.add(step.key); continue }
    reports.push({ key: step.key, actionCode: step.actionCode, ok: raw.ok, signal: raw.signal })
    if (raw.ok && gate?.decision !== 'skip') succeeded.add(step.key)
    if (!raw.ok) break
  }
  return { reports, state }
}

async function main() {
  const { E, out } = await loadEngine()
  try {
    // ---- 1. Công tắc -----------------------------------------------------------------------------------------
    const parse = E.parsePhoneReuseUidSetting
    assert.deepEqual(parse(null), E.PHONE_REUSE_UID_OFF, 'thiếu dòng = tắt')
    const on = { is_active: true, is_secret: false }
    assert.equal(parse({ value: '{"mode":"all"}', ...on }).mode, 'all')
    assert.equal(parse({ value: { mode: 'all' }, is_active: false, is_secret: false }).mode, 'off', 'dòng tắt')
    assert.equal(parse({ value: { mode: 'all' }, is_active: true, is_secret: true }).mode, 'off', 'dòng bí mật coi như thiếu')
    assert.equal(parse({ value: { mode: 'all' }, is_secret: false }).mode, 'off', 'thiếu is_active = tắt')
    assert.equal(parse({ value: { mode: 'all' }, is_active: true }).mode, 'off', 'thiếu is_secret = tắt')
    assert.equal(parse({ value: { mode: 'all' }, is_active: 'true', is_secret: false }).mode, 'off', 'is_active chuỗi = tắt')
    assert.equal(parse({ value: { mode: 'all' }, is_active: 'false', is_secret: false }).mode, 'off', 'is_active "false" = tắt')
    assert.equal(parse({ value: { mode: 'all' }, is_active: true, is_secret: 'false' }).mode, 'off', 'is_secret chuỗi = tắt')
    assert.equal(parse({ value: 'hỏng', ...on }).mode, 'off')
    assert.equal(parse({ value: { mode: 'orgs', organizationIds: [] }, ...on }).mode, 'off', 'orgs rỗng = tắt')
    assert.deepEqual(parse({ value: { mode: 'orgs', organizationIds: [1, '2', 'x', -3, 1] }, ...on }), { mode: 'orgs', organizationIds: [1, 2] })
    assert.deepEqual(parse({ value: { mode: 'orgs', organizationIds: ['12', 7] }, ...on }), { mode: 'orgs', organizationIds: [12, 7] })
    for (const bad of [[true], [[1]], [{}], ['01'], ['1e3'], [' 5'], [1.5], [null], [false], ['']])
      assert.equal(parse({ value: { mode: 'orgs', organizationIds: bad }, ...on }).mode, 'off', `tổ chức sai kiểu: ${JSON.stringify(bad)}`)
    assert.equal(parse({ value: { mode: 'lạ' }, ...on }).mode, 'off')
    assert.equal(E.phoneReuseUidEnabledFor({ mode: 'orgs', organizationIds: [5] }, 5), true)
    assert.equal(E.phoneReuseUidEnabledFor({ mode: 'orgs', organizationIds: [5] }, 6), false)
    assert.equal(E.phoneReuseUidEnabledFor({ mode: 'orgs', organizationIds: [5] }, null), false)
    assert.equal(E.phoneReuseUidEnabledFor({ mode: 'all', organizationIds: [] }, null), true)
    assert.equal(E.phoneReuseUidEnabledFor(E.PHONE_REUSE_UID_OFF, 1), false)
    assert.equal(E.CAMPAIGN_PHONE_REUSE_UID_SETTING_KEY, 'campaign.phone_reuse_uid')
    pass('công tắc: thiếu / tắt / hỏng = tắt; orgs theo tổ chức; all cho mọi tổ chức')

    // ---- 2. Dạng UID -----------------------------------------------------------------------------------------
    for (const phoneLike of ['0912345678', '912345678', '84912345678', '+84912345678', '849123456789', '0912 345 678', '', null, 'abc', '123456789012x',
      '0123456789012', '0421300682321789553', 4213006823217895530, Number(UID), ['4213006823217895530'], { toString: () => UID }])
      assert.equal(E.phoneReuseUidCandidate(phoneLike), null, `không phải UID: ${phoneLike}`)
    assert.equal(E.phoneReuseUidCandidate(UID), UID)
    assert.equal(E.phoneReuseUidCandidate(`${UID}_0`), `${UID}_0`)
    pass('dạng UID: SĐT (có / mất số 0, 84, +84), chữ, quá ngắn đều không dùng')

    const campaign = (extra = {}, actionId = 'zalo_message_phone') => ({ id: 1, actionId, accountId: 7, content: 'Chào #{FULL_NAME}',
      extraSettings: { enableMessage: true, ...extra }, images: [], dataTargetSourceMode: null })
    const target = (uid = UID, phone = PHONE) => ({ id: 101, name: 'Lan', phone, uid })
    const run = async (opts, tgt = target(), actions = {}, camp = campaign()) => {
      const { port, calls } = makePort(opts)
      const steps = E.buildZaloMessagePhoneSteps(camp, port)
      const result = await runSteps(steps, tgt, actions)
      return { ...result, calls, keys: steps.map(s => s.key) }
    }

    // ---- 3. Cấu trúc bước ------------------------------------------------------------------------------------
    {
      const withReuse = E.buildZaloMessagePhoneSteps(campaign(), makePort().port).map(s => s.key)
      const without = E.buildZaloMessagePhoneSteps(campaign(), makePort({ withReuse: false }).port).map(s => s.key)
      assert.deepEqual(without.slice(0, 2), ['lookup', 'opt_out'], 'nơi chạy chưa có cổng (Fly): như cũ')
      assert.deepEqual(withReuse.slice(0, 3), ['reuse_uid', 'lookup', 'opt_out'])
      const noOwnPort = makePort().port
      delete noOwnPort.ownZaloUid
      assert.deepEqual(E.buildZaloMessagePhoneSteps(campaign(), noOwnPort).map(s => s.key).slice(0, 2), ['lookup', 'opt_out'], 'thiếu ownZaloUid: như cũ')
      const lookupOld = E.buildZaloMessagePhoneSteps(campaign(), makePort({ withReuse: false }).port).find(s => s.key === 'opt_out')
      assert.deepEqual(lookupOld.requires, ['lookup'], 'cổng từ chối nhận tin của bản cũ vẫn đòi Tìm SĐT')
      const member = E.buildZaloMessagePhoneSteps(campaign({}, 'zalo_message_group_member'), makePort().port).map(s => s.key)
      assert.equal(member.includes('reuse_uid'), false, 'loại theo UID không có cổng này')
      assert.deepEqual(E.zaloMessagePhoneClaimPlan(campaign()).actions[0], { code: 'zalo_find_phone_user' }, 'kế hoạch claim không đổi')
    }
    pass('cấu trúc: thêm cổng reuse_uid trước Tìm SĐT chỉ khi cổng nơi chạy có đủ ba hàm, loại khác không đổi')

    // ---- 4. Công tắc tắt → tra số ----------------------------------------------------------------------------
    {
      const r = await run({ enabled: false })
      assert.equal(r.calls.enabled, 1)
      assert.equal(r.calls.belongs, 0, 'tắt thì không tra danh bạ')
      assert.equal(r.calls.findUser, 1)
      assert.deepEqual(r.reports.map(x => x.actionCode), ['zalo_find_phone_user', 'zalo_message_stranger'])
      assert.equal(r.calls.sendText[0].uid, '9999000000000000999', 'gửi tới UID tra số')
    }
    pass('công tắc tắt: tra số như cũ, không tra danh bạ')

    // ---- 5. Bật + UID của chính tài khoản → bỏ Tìm SĐT -----------------------------------------------------
    {
      const r = await run({})
      assert.equal(r.calls.findUser, 0, 'không tra số')
      assert.equal(r.calls.saveFound, 0)
      assert.equal(r.calls.belongs, 1)
      assert.equal(r.calls.profile, 1, 'đọc hồ sơ theo UID')
      assert.deepEqual(r.reports.map(x => x.actionCode), ['zalo_message_stranger'], 'không có dòng Tìm SĐT')
      assert.equal(r.reports[0].ok, true)
      assert.equal(r.calls.sendText.length, 1)
      assert.equal(r.calls.sendText[0].uid, UID, 'gửi tới đúng UID của data')
      assert.ok(r.calls.optOut.some(i => i.phone === PHONE), 'cổng từ chối nhận tin kiểm SĐT của data')
      assert.ok(r.calls.optOut.some(i => i.globalId === 'G-UID'), 'cổng từ chối nhận tin kiểm global ID từ hồ sơ')
      assert.equal(r.state.zaloTarget.phone, PHONE, 'người nhận giữ SĐT của data')
      assert.equal(r.state.zaloTarget.raw.resolvedBy, 'uid')
    }
    {
      const r = await run({}, target(`${UID}_0`))
      assert.equal(r.calls.findUser, 0)
      assert.equal(r.calls.sendText[0].uid, `${UID}_0`, 'UID kèm _0 gửi nguyên như data')
    }
    {
      // Có kết bạn: kết bạn cũng chạy bằng UID.
      const sentFriend = []
      const { port, calls } = makePort({})
      port.sendFriendRequest = async (_ctx, uid) => { sentFriend.push(uid); return {} }
      const r = await runSteps(E.buildZaloMessagePhoneSteps(campaign({ enableAddFriend: true, friendRequestMessage: 'Kết bạn nhé' }), port), target())
      assert.equal(calls.findUser, 0)
      assert.deepEqual(r.reports.map(x => x.actionCode), ['zalo_message_stranger', 'zalo_add_friend'])
      assert.deepEqual(sentFriend, [UID])
    }
    pass('bật + UID trong danh bạ của tài khoản: không gọi Tìm SĐT, gửi tới UID của data, cổng từ chối nhận tin vẫn chạy')

    // ---- 6. Không đủ điều kiện / lỗi → tra số ---------------------------------------------------------------
    const fallback = async (label, opts, tgt) => {
      const r = await run(opts, tgt)
      assert.equal(r.calls.findUser, 1, `${label}: tra số`)
      assert.equal(r.reports[0].actionCode, 'zalo_find_phone_user', `${label}: có dòng Tìm SĐT`)
      assert.equal(r.calls.sendText[0]?.uid, '9999000000000000999', `${label}: gửi tới UID tra số`)
      return r
    }
    await fallback('UID không trong danh bạ', { belongs: false })
    await fallback('đọc danh bạ lỗi', { belongsThrows: true })
    await fallback('đọc công tắc lỗi', { settingThrows: true })
    await fallback('hồ sơ không ra', { profileNull: true })
    await fallback('đọc hồ sơ lỗi', { profileThrows: true })
    await fallback('UID của chính tài khoản gửi', {}, target(OWN))
    for (const phoneUid of ['0912345678', '84912345678', '912345678', '']) {
      const r = await fallback(`UID dạng SĐT ${phoneUid}`, {}, target(phoneUid))
      assert.equal(r.calls.belongs, 0, 'UID dạng SĐT không hỏi danh bạ')
      assert.equal(r.calls.enabled, 0, 'UID dạng SĐT không hỏi công tắc')
    }
    pass('không đủ điều kiện (không thuộc tài khoản, lỗi danh bạ / công tắc / hồ sơ, chính mình, dạng SĐT): tra số như cũ')

    // ---- 7. Treo quá hạn → tra số (hạn 5 giây mỗi lần hỏi) -----------------------------------------------------
    {
      const started = Date.now()
      await fallback('đọc danh bạ treo', { belongsHangs: true })
      const ms = Date.now() - started
      assert.ok(ms >= E.PHONE_REUSE_UID_CHECK_TIMEOUT_MS - 50 && ms < E.PHONE_REUSE_UID_CHECK_TIMEOUT_MS + 2000, `cắt đúng hạn (${ms} ms)`)
      await fallback('đọc công tắc treo', { settingHangs: true })
    }
    pass('cổng treo: cắt sau 5 giây rồi tra số như cũ')

    // ---- 8. Đường tra số khi bật: luật cũ giữ nguyên ---------------------------------------------------------
    {
      const r = await run({ belongs: false, findUserNull: true })
      assert.deepEqual(r.reports.map(x => x.actionCode), ['zalo_find_phone_user'], 'Tìm SĐT không ra: dừng, không chạy cổng / gửi')
      assert.equal(r.reports[0].ok, false)
      assert.equal(r.calls.optOut.length, 0)
      const skip = await run({ belongs: false }, target(), { zalo_find_phone_user: { decision: 'skip', gate: 'target_check' } })
      assert.equal(skip.calls.findUser, 0, 'claim bỏ qua Tìm SĐT (V571)')
      assert.equal(skip.calls.optOut.length, 0, 'không có người nhận thì không chạy cổng từ chối nhận tin')
      assert.equal(skip.calls.sendText.length, 0)
    }
    pass('bật mà vẫn tra số: Tìm SĐT không ra / claim bỏ qua thì không chạy cổng và không gửi, như bản cũ')

    // ---- 9. Vòng chạy thật (runUnit): cổng không bao giờ chạm hạn bước, không tạo kết quả, không đốt data ----------------
    {
      const testClock = () => ({
        now: () => Date.now(),
        sleep: (ms, signal) => new Promise(resolve => {
          if (signal?.aborted) return resolve(false)
          if (ms !== 60000) return setImmediate(() => resolve(!signal?.aborted))
          signal?.addEventListener('abort', () => resolve(false), { once: true })
        })
      })
      const hang = () => new Promise(() => {})
      const realRun = async (portOpts = {}, edit = () => {}, abortOn = null) => {
        const { port, calls } = makePort(portOpts)
        edit(port, calls)
        const unitAbort = new AbortController()
        if (abortOn) {
          const original = port[abortOn]
          port[abortOn] = (...args) => { setTimeout(() => unitAbort.abort(new Error('stop')), 30); return original ? original(...args).then(() => hang()) : hang() }
        }
        const reports = []
        let claims = 0
        const data = {
          claimTarget: async () => (++claims === 1
            ? { status: 'claimed', targetRunId: 11, leaseToken: 'l11', leaseExpiresAt: '', target: { id: 101, campaign_id: 1, name: 'Lan', phone: PHONE, uid: UID },
                targetKey: null, actions: {}, campaign: { id: 1, actionId: 'zalo_message_phone', status: 'đang chạy' } }
            : { status: 'no_target', leaseToken: 'l11', nextSchedule: null, runningTargets: 0 }),
          markSending: async () => ({ ok: true }),
          report: async (_id, _tok, outcomes, final) => {
            reports.push(...outcomes.map(o => ({ stepKey: o.stepKey, actionCode: o.actionCode, ok: o.ok, phase: o.phase, signal: o.signal })))
            const done = final || outcomes.some(o => !o.ok)
            return { ok: true, next: done ? 'next_target' : 'next_step', pace: null, outcomes: [], target: { done, status: done ? 'hoàn thành' : null, note: null, schedule: null },
              campaign: { effect: 'none', note: null }, account: { effect: 'none', loginEffect: 'none' }, safety: [] }
          },
          heartbeat: async () => ({ ok: true }),
          release: async () => ({ ok: true })
        }
        const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: () => {}, trace: () => {} } }, {
          runnerId: 'test', runtimeTarget: 'desktop', staffId: 1, accountId: 7, campaignId: 1, campaignName: 'c', accountName: 'a',
          actions: [{ code: 'zalo_find_phone_user' }, { code: 'zalo_message_stranger' }],
          buildSteps: () => E.buildZaloMessagePhoneSteps(campaign(), port),
          pacing: { fullSeconds: 0 }, stepTimeoutMs: 3000, heartbeatMs: 60000
        }, unitAbort.signal)
        return { result, reports, calls }
      }
      const expectLookup = (label, r) => {
        assert.equal(r.reports.some(x => x.stepKey === 'reuse_uid'), false, `${label}: cổng không báo kết quả`)
        assert.equal(r.reports.some(x => x.actionCode === 'zalo_find_phone_user' && !x.ok), false, `${label}: Tìm SĐT không thất bại`)
        assert.equal(r.calls.findUser, 1, `${label}: tra số một lần`)
        assert.equal(r.calls.sendText.length, 1, `${label}: gửi một lần`)
        assert.equal(r.calls.sendText[0].uid, '9999000000000000999', `${label}: gửi tới UID tra số`)
      }
      // a. Hồ sơ treo: cổng tự cắt trước hạn bước (3 giây, chừa 1 giây), Tìm SĐT chạy như cũ.
      {
        const started = Date.now()
        const r = await realRun({}, port => { port.getUserProfile = async () => hang() })
        expectLookup('hồ sơ treo', r)
        assert.ok(Date.now() - started < 6000, 'cắt trước hạn bước')
      }
      pass('runUnit: hồ sơ treo không làm bước cổng quá hạn, tra số như cũ')
      // b. UID của chính tài khoản không chắc chắn.
      const ownCases = {
        throws: port => { port.ownZaloUid = async () => { throw new Error('boom') } },
        hangs: port => { port.ownZaloUid = async () => hang() },
        empty: port => { port.ownZaloUid = async () => '' },
        junk: port => { port.ownZaloUid = async () => 'abc' },
        nullish: port => { port.ownZaloUid = async () => null },
        missing: port => { delete port.ownZaloUid }
      }
      for (const [label, edit] of Object.entries(ownCases)) expectLookup(`UID tài khoản ${label}`, await realRun({}, edit))
      pass('runUnit: không biết chắc UID của chính tài khoản (lỗi / treo / rỗng / sai dạng / thiếu cổng) thì tra số')
      // c. Hồ sơ không đúng UID / không có global ID.
      const profiles = { null: null, empty: {}, string: 'x', number: 42, array: [{ uid: UID, globalId: 'G' }], other: { uid: OWN, globalId: 'G', raw: {} },
        noGlobal: { uid: UID, globalId: '', raw: {} }, blankGlobal: { uid: UID, globalId: '  ', raw: {} }, numberUid: { uid: Number(UID), globalId: 'G', raw: {} } }
      for (const [label, value] of Object.entries(profiles)) expectLookup(`hồ sơ ${label}`, await realRun({}, port => { port.getUserProfile = async () => value }))
      pass('runUnit: hồ sơ rỗng / sai kiểu / khác UID / thiếu global ID thì tra số')
      // d. Đủ điều kiện: không tra số, kiểm từ chối nhận tin bằng SĐT + global ID, gửi tới UID của data.
      {
        const r = await realRun({})
        assert.equal(r.calls.findUser, 0)
        assert.equal(r.reports.some(x => x.stepKey === 'reuse_uid' || x.actionCode === 'zalo_find_phone_user'), false)
        assert.ok(r.calls.optOut.some(i => i.phone === PHONE))
        assert.ok(r.calls.optOut.some(i => i.globalId === 'G-UID'))
        assert.deepEqual(r.calls.sendText.map(x => x.uid), [UID])
      }
      pass('runUnit: đủ điều kiện thì bỏ Tìm SĐT, gửi tới UID của data')
      // e. Huỷ lượt giữa lúc đọc hồ sơ: giống hệt huỷ giữa lúc tra số, không gửi gì.
      {
        const duringProfile = await realRun({}, () => {}, 'getUserProfile')
        const duringLookup = await realRun({ belongs: false }, () => {}, 'findUser')
        assert.equal(duringProfile.calls.sendText.length, 0, 'huỷ lúc đọc hồ sơ: không gửi')
        assert.equal(duringLookup.calls.sendText.length, 0)
        const shape = r => r.reports.map(x => ({ actionCode: x.actionCode, ok: x.ok, phase: x.phase, kind: x.signal?.kind, code: x.signal?.code }))
        assert.deepEqual(shape(duringProfile), shape(duringLookup), 'cùng kết quả huỷ')
        assert.equal(duringProfile.reports.filter(x => !x.ok).length, 1, 'đúng một kết quả huỷ')
      }
      pass('runUnit: huỷ lượt lúc đọc hồ sơ ra cùng kết quả như huỷ lúc tra số')
    }

    console.log(`campaign-engine-phone-reuse-uid smoke: ${checks} nhóm đạt`)
  } finally {
    fs.rmSync(out, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exit(1) })
