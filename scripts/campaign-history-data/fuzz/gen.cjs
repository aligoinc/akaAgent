'use strict'
// Seeded synthetic dataset and request generator for the V786 fuzz harness.
const { KINDS, RESULTS } = require('./model.cjs')

function rng(seed) {
  let a = (seed >>> 0) || 1
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const r = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (xs) => xs[Math.floor(next() * xs.length)],
    chance: (p) => next() < p,
    weighted: (pairs) => {
      const tot = pairs.reduce((s, p) => s + p[1], 0)
      let x = next() * tot
      for (const [v, w] of pairs) { if ((x -= w) < 0) return v }
      return pairs[pairs.length - 1][0]
    },
    sample: (xs, n) => { const c = xs.slice(); const o = []; while (o.length < n && c.length) o.push(c.splice(Math.floor(next() * c.length), 1)[0]); return o },
  }
  return r
}

const iso = (ms) => new Date(ms).toISOString()
const NOW = Date.parse('2026-12-14T05:00:00Z')
const DAY = 86400000
// VN midnight (00:00+07) for a VN date offset from NOW
const vnMidnight = (daysAgo) => {
  const d = new Date(NOW + 7 * 3600000 - daysAgo * DAY)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 7 * 3600000
}

const ERRORS = [
  ['err_zalo_receiver_blocks_stranger_message', 'Người nhận chặn tin nhắn người lạ', 'target_permanent', 'Z122', 'Người nhận chặn tin nhắn người lạ'],
  ['err_zalo_user_not_found', 'Zalo không tồn tại', 'target_permanent', 'Z216', 'Zalo không tồn tại'],
  ['err_zalo_219_find_phone_invalid', 'Số không hợp lệ', 'target_permanent', 'Z219', 'Số điện thoại không hợp lệ (mã 219)'],
  ['err_engine_unknown_delivery', 'Không xác nhận', 'unknown_delivery', 'UNK01', 'Không xác nhận được tin đã tới'],
  ['err_engine_interrupted_while_sending', 'Bị ngắt', 'unknown_delivery', 'SYS02', 'Bị ngắt khi đang gửi'],
  ['err_network_offline', 'Mạng', 'transient', 'NET01', 'Kết nối mạng bị gián đoạn'],
  ['err_zalo_invalid_param', 'Tham số không hợp lệ', 'target_permanent', 'Z114', 'Tham số không hợp lệ'],
  ['err_engine_zalo_upload_rejected', 'Zalo 112 tải tệp', 'transient', 'Z112', 'Zalo không nhận ảnh, video hoặc tệp'],
  ['err_engine_zalo_send_rejected', 'Zalo 112 gửi tin', 'transient', 'Z112', 'Lỗi tạm thời phía Zalo khi gửi tin'],
  ['err_no_title', 'Lỗi chỉ có tên', 'target_permanent', 'X901', null],
  ['err_no_public_code', 'Không có mã công khai', 'target_permanent', null, 'Có câu mà không có mã'],
  ['err_empty_title', 'Tên khi câu rỗng', 'target_permanent', 'X902', ''],
]

const PHONES = (r) => r.weighted([
  [() => '09' + r.int(10000000, 99999999), 30], [() => '+849' + r.int(10000000, 99999999), 6], [() => '849' + r.int(10000000, 99999999), 6],
  [() => '00849' + r.int(10000000, 99999999), 3], [() => '090 ' + r.int(100, 999) + ' ' + r.int(1000, 9999), 4],
  [() => '090.' + r.int(100, 999) + '.' + r.int(1000, 9999), 3], [() => '9' + r.int(10000000, 99999999), 3],
  [() => '0166' + r.int(1000000, 9999999), 3], [() => 'abc', 2], [() => '12' + r.int(0, 9), 2], [() => '0901' + r.int(1e9, 9e9) + r.int(1e5, 9e5), 1],
  [() => null, 15], [() => '', 4], [() => '   ', 3], [() => '\t', 1], [() => ' 0912345678 ', 2], [() => 'SĐT: 0987654321', 1],
])()
const UIDS = (r, pool) => r.weighted([
  [() => r.pick(pool), 35], [() => null, 25], [() => '', 6], [() => ' ', 3], [() => '\t', 2], [() => ' ', 1],
  [() => ' ' + r.pick(pool) + ' ', 2], [() => 'AbC' + r.int(100, 999), 1],
])()
const NAMES = ['Nguyễn Văn Đạt', 'TRẦN THỊ ẨN', 'lê minh', 'Phạm Ánh Dương', 'Đỗ Quốc Ước', 'Bùi Thu Ỷ', 'Khách 100%', 'a_b\\c', 'Hồ Chí Mẫn']
const NAMEGEN = (r) => r.weighted([[() => r.pick(NAMES) + (r.chance(0.5) ? ' ' + r.int(1, 999) : ''), 70], [() => null, 12], [() => '', 4],
  [() => '   ', 3], [() => '\t', 1], [() => ' ', 1], [() => '  ' + r.pick(NAMES) + '  ', 3], [() => 'ĐẠT ' + r.int(1, 50), 4]])()

function genTarget(r, uidPool) {
  return r.weighted([
    [() => undefined, 15],
    [() => ({ uid: r.pick(uidPool), phone: '09' + r.int(10000000, 99999999), displayName: r.pick(NAMES) }), 35],
    [() => ({ uid: r.pick(uidPool) }), 15],
    [() => ({ phone: r.pick(['+84 912 345 678', '0912345678', '84987654321']) }), 5],
    [() => ({ displayName: 'Tên lịch sử ' + r.int(1, 99) }), 5],
    [() => ({ uid: Number(String(r.int(1e9, 9e9))), phone: 912345678 }), 3],
    [() => ({ uid: { x: 1 }, phone: ['0912'], displayName: true }), 3],
    [() => ({ uid: '  ', phone: '\t', displayName: '   ' }), 4],
    [() => ({ uid: null, phone: null, displayName: null }), 3],
    [() => ({ uid: '', phone: '', displayName: '' }), 3],
    [() => ({ uid: ' ' + r.pick(uidPool), displayName: ' Ánh ' }), 2],
  ])()
}

function genDataset(seed, scale = 1) {
  const r = rng(seed * 7919 + 13)
  const ds = { staff: [], accounts: [], campaigns: [], data: [], details: [], engagement: [], zalo_users: [], errors: [],
    separateOrgs: [3], products: [{ organization_id: 3, product_id: 5 }], desktopUsers: [['00000000-0000-0000-0000-000000000001', 1]] }
  ds.errors = ERRORS.map(([error_code, error_name, error_class, public_code, customer_title]) => ({ error_code, error_name, error_class, public_code, customer_title }))
  ds.staff = [{ id: 1, organization_id: 1 }, { id: 2, organization_id: 1 }, { id: 3, organization_id: 3 }, { id: 4, organization_id: 4 }]
  let aid = 100
  const acc = (staff, org, type, extra = {}) => { const a = { id: ++aid, staff_id: staff, organization_id: org, flatform_type: type, name: `TK ${aid}`, is_delete: false, is_aka_agent_enabled: true, ...extra }; ds.accounts.push(a); return a }
  const s1 = [acc(1, 1, 'zalo'), acc(1, 1, 'zalo'), acc(1, 1, 'zalo'), acc(1, 1, 'zalo', { is_delete: true }), acc(1, 1, 'zalo', { is_delete: null })]
  acc(1, 1, 'email'); acc(1, 1, 'facebook'); const s1other = acc(1, 4, 'zalo')
  const s2 = [acc(2, 1, 'zalo'), acc(2, 1, 'zalo')]
  const s3 = [acc(3, 3, 'zalo'), acc(3, 3, 'zalo', { is_aka_agent_enabled: false }), acc(3, 3, 'zalo')]
  const s4 = [acc(4, 4, 'zalo')]
  const uidPools = new Map()
  for (const a of ds.accounts) uidPools.set(a.id, Array.from({ length: 60 }, () => String(r.int(1e15, 9e15)) + r.int(0, 999)))
  const otherKinds = ['zalo_message_group', 'zalo_message_birthday', 'facebook_group_post', null]
  // campaign ids not monotonic in created_at
  let cidBase = 5000
  const camps = []
  const mkCampaign = (staff, org, account, n, maxDays = 170) => {
    for (let i = 0; i < n; i++) {
      const daysAgo = r.int(0, maxDays)
      let t = vnMidnight(daysAgo) + r.int(0, DAY - 1)
      const edge = r.next()
      if (edge < 0.05) t = vnMidnight(daysAgo) // exactly 00:00 VN
      else if (edge < 0.10) t = vnMidnight(daysAgo) + DAY - 1 // 23:59:59.999 VN
      camps.push({ id: 0, staff_id: staff, organization_id: org, account_id: account, created_at: iso(t),
        action_id: r.chance(0.12) ? r.pick(otherKinds) : r.pick(KINDS),
        name: r.pick(['Chiến dịch ', 'CHIẾN DỊCH ', 'Gửi khách ', 'Đợt ']) + r.int(1, 999) + r.pick(['', ' Đà Nẵng', ' %_\\', ' Ấn']),
        is_delete: r.weighted([[false, 88], [true, 8], [null, 4]]), status: 'hoàn thành' })
    }
  }
  const N1 = Math.round(250 * scale)
  for (let i = 0; i < N1; i++) mkCampaign(1, 1, r.weighted([[s1[0].id, 40], [s1[1].id, 25], [s1[2].id, 15], [s1[3].id, 8], [s1[4].id, 5], [s1other.id, 3], [s2[0].id, 2], [ds.accounts.find((a) => a.flatform_type === 'email').id, 2]]), 1)
  for (const a of s2) mkCampaign(2, 1, a.id, 8)
  for (const a of s3) mkCampaign(3, 3, a.id, 10)
  mkCampaign(4, 4, s4[0].id, 6)
  // burst: > 200 campaigns of one account inside 40 days, so the '200 newest' cut matters
  const burstStart = camps.length
  mkCampaign(1, 1, s1[0].id, Math.round(230 * scale), 40)
  for (let i = burstStart; i < camps.length; i++) { camps[i].small = true; if (!KINDS.includes(camps[i].action_id)) camps[i].action_id = 'zalo_message_phone' }
  // shuffled ids
  const ids = camps.map((_, i) => cidBase + i * 3 + r.int(0, 2))
  for (let i = ids.length - 1; i > 0; i--) { const j = r.int(0, i); [ids[i], ids[j]] = [ids[j], ids[i]] }
  camps.forEach((c, i) => { c.id = ids[i] })
  // a few same created_at ties
  for (let i = 0; i < 6; i++) { const a = r.pick(camps), b = r.pick(camps); b.created_at = a.created_at }
  ds.campaigns = camps
  let did = 100000, xid = 9000000
  const statuses = [['hoàn thành', 55], ['chờ xử lý', 15], ['đang chạy', 3], ['tạm dừng', 8], ['lỗi', 1], ['', 1], [null, 1], ['Hoàn thành', 1], [' hoàn thành', 1]]
  const pool = (accId) => uidPools.get(accId) || uidPools.get(s1[0].id)
  for (const c of camps) {
    const n = c.small ? r.int(0, 6) : r.weighted([[0, 5], [r.int(1, 10), 30], [r.int(10, 60), 50], [r.int(60, 160), 15]])
    const up = pool(c.account_id)
    for (let i = 0; i < n; i++) {
      const d = { id: ++did + r.int(0, 3), campaign_id: c.id, name: NAMEGEN(r), phone: PHONES(r), uid: UIDS(r, up),
        status: r.weighted(statuses), date_action: r.chance(0.6) ? iso(Date.parse(c.created_at) + r.int(0, 20 * DAY)) : null,
        is_delete: r.weighted([[false, 92], [true, 6], [null, 2]]) }
      did = d.id
      ds.data.push(d)
      // history
      const hasHist = d.status === 'hoàn thành' ? r.chance(0.8) : r.chance(0.35)
      if (!hasHist) continue
      const steps = []
      const base = Date.parse(c.created_at) + r.int(0, 10 * DAY)
      let t = base
      const push = (action_code, status, report_group, error_code, extra = {}) => {
        t += r.int(-2000, 60000) // occasionally earlier than previous row => id order != time order
        steps.push({ id: 0, campaign_id: c.id, account_id: c.account_id, input_data_id: d.id, action_code, created_at: iso(t), status,
          report_group, error_code, target: genTarget(r, up), dataShape: r.weighted([['obj', 95], ['null', 2], ['array', 2], ['scalar', 1]]),
          is_delete: r.chance(0.04), ...extra })
      }
      const phoneCampaign = c.action_id === 'zalo_message_phone' || r.chance(0.2)
      if (phoneCampaign) {
        const f = r.weighted([['ok', 70], ['nz', 15], ['bad', 8], ['net', 7]])
        if (f === 'ok') push('zalo_find_phone_user', 'thành công', 'success', null)
        else if (f === 'nz') { push('zalo_find_phone_user', r.pick(['không tồn tại', 'Không tồn tại', 'KHÔNG TỒN TẠI']), 'failure', r.pick(['err_zalo_user_not_found', 'err_zalo_219_find_phone_invalid', null])); }
        else if (f === 'bad') push('zalo_find_phone_user', 'thất bại', 'failure', r.pick(['err_zalo_invalid_param', 'err_unknown_code_xyz', null]))
        else push('zalo_find_phone_user', 'lỗi', r.pick(['failure', null, 'stopped']), 'err_network_offline')
        if (f !== 'ok' && r.chance(0.7)) { if (r.chance(0.3)) push('zalo_tag_contact', 'thành công', 'success', null); continueSends(); continue }
      }
      continueSends()
      function continueSends() {
        const k = r.weighted([[0, 10], [1, 60], [2, 20], [3, 10]])
        for (let j = 0; j < k; j++) {
          const act = r.pick(['zalo_message_stranger', 'zalo_message_friend', 'zalo_add_friend', 'zalo_message_group'])
          const o = r.weighted([['ok', 50], ['fail', 25], ['unk', 10], ['unkstatus', 6], ['weird', 9]])
          if (o === 'ok') push(act, 'thành công', r.chance(0.95) ? 'success' : 'failure', null)
          else if (o === 'fail') push(act, 'thất bại', 'failure', r.pick(['err_zalo_receiver_blocks_stranger_message', 'err_zalo_invalid_param', 'err_engine_zalo_send_rejected', 'err_engine_zalo_upload_rejected', 'err_no_title', 'err_no_public_code', 'err_empty_title', 'err_unknown_code_xyz']))
          else if (o === 'unk') push(act, 'thất bại', 'failure', r.pick(['err_engine_unknown_delivery', 'err_engine_interrupted_while_sending']))
          else if (o === 'unkstatus') push(act, r.pick(['chưa rõ kết quả', 'Chưa rõ kết quả', 'CHƯA RÕ KẾT QUẢ']), r.pick(['failure', null]), null)
          else push(act, r.pick(['bỏ qua', 'thất bại', 'tạm dừng']), r.pick(['skipped', 'stopped', null, 'Success', 'success ']), r.pick([null, 'err_network_offline']))
        }
        if (r.chance(0.25)) push(r.pick(['zalo_tag_contact', 'zalo_change_alias', 'zalo_join_group']), r.pick(['thành công', 'thất bại']), r.pick(['success', 'failure']), r.pick([null, 'err_zalo_invalid_param']))
      }
      // assign ids increasing in creation order (with occasional reversed timestamps above)
      for (const s of steps) { s.id = ++xid; ds.details.push(s) }
    }
  }
  // engagement: on any send row
  for (const x of ds.details) {
    if (!['zalo_message_stranger', 'zalo_message_friend', 'zalo_add_friend', 'zalo_message_group'].includes(x.action_code)) continue
    if (!r.chance(0.35)) continue
    const t = iso(Date.parse(x.created_at) + 60000)
    ds.engagement.push({ campaign_detail_id: x.id, seen_at: r.chance(0.6) ? t : null, responded_at: r.chance(0.25) ? t : null,
      friended_at: r.chance(0.15) ? t : null, rejected_at: r.chance(0.08) ? t : null })
  }
  // zalo_users
  const seen = new Set()
  for (const a of ds.accounts) for (const u of uidPools.get(a.id)) {
    if (!r.chance(0.7)) continue
    const k = `${a.id}|${u}`
    if (seen.has(k)) continue
    seen.add(k)
    ds.zalo_users.push({ account_id: a.id, zalo_uid: u, is_fr: r.weighted([[1, 40], [0, 30], [2, 3], [null, 30]]) })
  }
  return ds
}

// Requests in the shape normalizeCampaignHistoryRequest produces (valid traffic).
function genRequest(r, ds, model, ctx) {
  const staffId = ctx.staffWeights ? r.weighted(ctx.staffWeights) : r.pick(ds.staff).id
  const st = ds.staff.find((s) => s.id === staffId)
  const orgId = r.chance(0.03) ? st.organization_id + 1 : st.organization_id
  const own = ds.accounts.filter((a) => a.staff_id === staffId && a.flatform_type === 'zalo' && a.organization_id === st.organization_id)
  const mode = r.weighted([['catalog', 15], ['summary', 25], ['page', 40], ['ids', 20]])
  const span = r.weighted([[r.int(0, 3), 10], [r.int(10, 60), 40], [r.int(60, 119), 45], [120, 2], [r.int(121, 200), 2], [-1, 1]])
  const toAgo = r.weighted([[0, 40], [r.int(0, 60), 50], [r.int(60, 200), 10]])
  const dayStr = (ago) => new Date(NOW + 7 * 3600000 - ago * DAY).toISOString().slice(0, 10)
  const to = dayStr(toAgo), from = dayStr(toAgo + span)
  const customer = r.chance(0.25)
  let accountIds = []
  if (customer) accountIds = [r.pick(own).id]
  else if (r.chance(0.4)) accountIds = r.sample(own, r.int(1, own.length)).map((a) => a.id)
  if (r.chance(0.03)) accountIds = [...accountIds, r.pick(ds.accounts.filter((a) => a.staff_id !== staffId || a.flatform_type !== 'zalo')).id]
  if (customer && r.chance(0.03)) accountIds = []
  const kinds = r.chance(0.6) ? [] : r.sample(KINDS.concat(['zalo_message_group']), r.int(1, 4))
  const req = { mode, accountIds, kinds, from, to, campaignIds: [], results: [], codes: [], engagements: [], search: '',
    requirePhone: false, requireUid: false, groupBy: customer ? 'customer' : 'data', minDaysSinceLast: null, maxSends: null, friend: null,
    cursor: null, limit: mode === 'ids' ? 10000 : r.weighted([[200, 40], [20, 20], [r.int(20, 500), 40]]), catalogSearch: '' }
  if (mode === 'catalog' && r.chance(0.4)) req.catalogSearch = r.pick(['chiến', 'CHIẾN', 'đà', 'Đợt', '%', '_', '\\', 'ấn', 'xyz'])
  // pick campaigns from the model's scope
  if (mode !== 'catalog' && r.chance(0.35)) {
    const cat = model.run({ ...req, mode: 'catalog' }, staffId, orgId, 0n)
    if (cat.value && cat.value.campaigns.length) {
      req.campaignIds = r.sample(cat.value.campaigns, r.int(1, Math.min(cat.value.campaigns.length, 30))).map((c) => c.id)
      if (r.chance(0.04)) req.campaignIds.push(r.pick(ds.campaigns).id)
    }
  }
  if (r.chance(0.5)) req.results = r.sample(RESULTS, r.int(1, 5))
  if (r.chance(0.15)) req.codes = r.sample(ctx.codes.concat(['ZZ999']), r.int(1, 3))
  if (r.chance(0.25)) req.engagements = r.sample(['seen', 'replied', 'friend_accepted', 'friend_rejected', 'none'], r.int(1, 3))
  if (r.chance(0.25)) {
    const d = r.pick(ds.data)
    const frag = (s) => { s = String(s || ''); if (!s.trim()) return 'đ'; const i = r.int(0, Math.max(0, s.length - 3)); return s.slice(i, i + r.int(2, 6)) }
    req.search = r.pick(['nguyễn', 'NGUYỄN', 'đạt', 'ĐẠT', 'ẩn', 'TRẦN', '0912', '84', '+84', 'abc', '100%', '_', 'a_b\\c',
      'tên lịch sử', 'ánh', String(r.int(10, 99)), 'ỷ', 'ước', 'khách đ', 'KHÁCH Đ', frag(d.name), frag(d.name).toUpperCase(), frag(d.phone), frag(d.uid)]).trim().slice(0, 100)
  }
  req.requirePhone = r.chance(0.25)
  req.requireUid = customer ? r.chance(0.8) : r.chance(0.2)
  if (customer) {
    if (r.chance(0.4)) req.minDaysSinceLast = r.pick([0, 1, 3, 7, 30, 3650])
    if (r.chance(0.3)) req.maxSends = r.pick([0, 1, 2, 5])
    if (r.chance(0.4)) req.friend = r.pick(['yes', 'no'])
  }
  return { staffId, orgId, req }
}

// Raw malformed requests (bypassing normalizeCampaignHistoryRequest). Each must succeed or raise a campaign_history_* error.
function malformed(ctx) {
  const A = ctx.acct
  const ok = { mode: 'page', groupBy: 'data', from: '2026-11-20', to: '2026-12-14', accountIds: [], kinds: [], campaignIds: [], results: [], codes: [], engagements: [] }
  const m = (patch) => ({ ...ok, ...patch })
  const list = [
    ['limit abc', m({ limit: 'abc' })], ['limit 1e9', m({ limit: 1e9 })], ['limit 1e10', m({ limit: 1e10 })], ['limit -5', m({ limit: -5 })],
    ['limit 1.5', m({ limit: 1.5 })], ['limit true', m({ limit: true })], ['limit object', m({ limit: { a: 1 } })],
    ['cursor x:y', m({ cursor: 'x:y' })], ['cursor 1:', m({ cursor: '1:' })], ['cursor :', m({ cursor: ':' })], ['cursor 5', m({ cursor: '5' })],
    ['cursor overflow', m({ cursor: '99999999999999999999:1' })], ['cursor 1:2:3', m({ cursor: '1:2:3' })], ['cursor number', m({ cursor: 12 })],
    ['customer cursor -5', m({ groupBy: 'customer', accountIds: [A], cursor: '-5' })],
    ['customer cursor abc', m({ groupBy: 'customer', accountIds: [A], cursor: 'abc' })],
    ['customer cursor 1.5', m({ groupBy: 'customer', accountIds: [A], cursor: '1.5' })],
    ['customer cursor huge', m({ groupBy: 'customer', accountIds: [A], cursor: '99999999999' })],
    ['minDays x', m({ groupBy: 'customer', accountIds: [A], minDaysSinceLast: 'x' })],
    ['minDays -1', m({ groupBy: 'customer', accountIds: [A], minDaysSinceLast: -1 })],
    ['minDays huge', m({ groupBy: 'customer', accountIds: [A], minDaysSinceLast: 2000000000 })],
    ['minDays 1e12', m({ groupBy: 'customer', accountIds: [A], minDaysSinceLast: 1e12 })],
    ['maxSends string', m({ groupBy: 'customer', accountIds: [A], maxSends: 'two' })],
    ['maxSends 1.5', m({ groupBy: 'customer', accountIds: [A], maxSends: 1.5 })],
    ['friend maybe', m({ groupBy: 'customer', accountIds: [A], friend: 'maybe' })],
    ['accountIds ["a"]', m({ accountIds: ['a'] })], ['accountIds scalar', m({ accountIds: 5 })], ['accountIds object', m({ accountIds: { a: 1 } })],
    ['accountIds 1.5', m({ accountIds: [1.5] })], ['accountIds dup', m({ accountIds: [A, A] })], ['accountIds null elem', m({ accountIds: [null] })],
    ['campaignIds 201', m({ campaignIds: Array.from({ length: 201 }, (_, i) => i + 1) })], ['campaignIds dup', m({ campaignIds: [ctx.campOwn, ctx.campOwn] })],
    ['campaignIds ["x"]', m({ campaignIds: ['x'] })], ['campaignIds string', m({ campaignIds: '1,2' })], ['campaignIds other staff', m({ campaignIds: [ctx.campOther] })],
    ['from invalid', m({ from: '2026-13-40' })], ['from text', m({ from: 'yesterday' })], ['dates reversed', m({ from: '2026-12-14', to: '2026-11-20' })],
    ['span 120', m({ from: '2026-08-16', to: '2026-12-14' })], ['from infinity', m({ from: 'infinity', to: '2026-12-14' })],
    ['to infinity', m({ to: 'infinity' })], ['from -infinity', m({ from: '-infinity' })], ['from number', m({ from: 20261120 })],
    ['from missing', (() => { const x = m({}); delete x.from; return x })()], ['dates year 1', m({ from: '0001-01-01', to: '0001-01-10' })],
    ['dates bc', m({ from: '2026-11-20 BC', to: '2026-11-25 BC' })],
    ['mode unknown', m({ mode: 'delete' })], ['mode missing', (() => { const x = m({}); delete x.mode; return x })()], ['mode number', m({ mode: 1 })],
    ['search %', m({ search: '%' })], ['search _', m({ search: '_' })], ['search backslash', m({ search: '\\' })],
    ['search long', m({ search: 'đ'.repeat(5000) })], ['search ctrl', m({ search: '\u0001\u0002' })], ['search number', m({ search: 12345 })],
    ['engagements unknown', m({ engagements: ['foo'] })], ['engagements scalar', m({ engagements: 'seen' })], ['results unknown', m({ results: ['bogus'] })],
    ['results scalar', m({ results: 'success' })], ['codes scalar', m({ codes: 'Z122' })], ['codes number', m({ codes: [122] })],
    ['kinds scalar', m({ kinds: 'zalo_message_phone' })], ['kinds number', m({ kinds: [1] })],
    ['requirePhone yes', m({ requirePhone: 'yes' })], ['requirePhone 1', m({ requirePhone: 1 })], ['requireUid string t', m({ requireUid: 't' })],
    ['groupBy customer no account', m({ groupBy: 'customer' })], ['groupBy missing', (() => { const x = m({}); delete x.groupBy; return x })()],
    ['groupBy null', m({ groupBy: null })], ['groupBy weird', m({ groupBy: 'CUSTOMER' })],
    ['request null fields', m({ accountIds: null, kinds: null, campaignIds: null, results: null, codes: null, engagements: null })],
    ['summary with junk cursor', m({ mode: 'summary', cursor: 'junk' })], ['catalog junk cursor', m({ mode: 'catalog', cursor: 'junk', catalogSearch: 5 })],
    ['ids customer huge offset', m({ mode: 'ids', groupBy: 'customer', accountIds: [A], cursor: '2147483647' })],
    ['customer limit max offset', m({ groupBy: 'customer', accountIds: [A], cursor: '2147483600', limit: 500 })],
    ['request json null', null], ['request array', [1, 2]], ['request string', 'page'], ['request number', 5], ['request empty object', {}],
    ['accountIds [0]', m({ accountIds: [0] })], ['accountIds [-1]', m({ accountIds: [-1] })], ['accountIds ["5"]', m({ accountIds: [String(A)] })],
    ['accountIds 1e30', m({ accountIds: [1e30] })], ['accountIds nested', m({ accountIds: [[A]] })], ['accountIds bool', m({ accountIds: [true] })],
    ['campaignIds 300 dups', m({ campaignIds: Array.from({ length: 300 }, () => ctx.campOwn) })], ['campaignIds [0]', m({ campaignIds: [0] })],
    ['limit 20.5', m({ limit: 20.5 })], ['limit 1e400', JSON.parse('{"mode":"page","from":"2026-11-20","to":"2026-12-14","limit":1e300}')], ['limit null', m({ limit: null })], ['limit string 50', m({ limit: '50' })],
    ['cursor empty', m({ cursor: '' })], ['cursor newline', m({ cursor: '1:2\n' })], ['cursor arabic digits', m({ cursor: '\u0663:\u0664' })],
    ['cursor spaces', m({ cursor: ' 1:2 ' })], ['cursor negative', m({ cursor: '-1:-2' })], ['cursor array', m({ cursor: ['1:2'] })],
    ['cursor 19 digits', m({ cursor: '9999999999999999999:1' })], ['cursor valid unknown campaign', m({ cursor: '999999999999999999:1' })],
    ['customer cursor data-shaped', m({ groupBy: 'customer', accountIds: [A], cursor: '1:2' })], ['customer cursor 0', m({ groupBy: 'customer', accountIds: [A], cursor: '0' })],
    ['customer cursor 999999999', m({ groupBy: 'customer', accountIds: [A], cursor: '999999999', limit: 500 })],
    ['ids data junk cursor', m({ mode: 'ids', cursor: 'junk' })],
    ['minDays string 5', m({ groupBy: 'customer', accountIds: [A], minDaysSinceLast: '5' })], ['minDays 3650', m({ groupBy: 'customer', accountIds: [A], minDaysSinceLast: 3650 })],
    ['minDays 3651', m({ groupBy: 'customer', accountIds: [A], minDaysSinceLast: 3651 })], ['maxSends 10000', m({ groupBy: 'customer', accountIds: [A], maxSends: 10000 })],
    ['maxSends 10001', m({ groupBy: 'customer', accountIds: [A], maxSends: 10001 })], ['maxSends -1', m({ groupBy: 'customer', accountIds: [A], maxSends: -1 })],
    ['maxSends bool', m({ groupBy: 'customer', accountIds: [A], maxSends: true })], ['minDays junk in data view', m({ minDaysSinceLast: 'x', maxSends: 'y', friend: 5 })],
    ['friend number', m({ groupBy: 'customer', accountIds: [A], friend: 1 })], ['friend object', m({ groupBy: 'customer', accountIds: [A], friend: { a: 1 } })],
    ['groupBy object', m({ groupBy: { a: 1 } })], ['groupBy number', m({ groupBy: 1 })],
    ['from feb 30', m({ from: '2026-02-30', to: '2026-03-05' })], ['from year 0', m({ from: '0000-01-01', to: '0000-01-05' })],
    ['from trailing space', m({ from: '2026-11-20 ' })], ['from timestamp', m({ from: '2026-11-20T00:00:00Z' })], ['to null', m({ to: null })],
    ['dates year 9999', m({ from: '9999-12-01', to: '9999-12-31' })],
    ['search object', m({ search: { a: 1 } })], ['search whitespace', m({ search: ' \t\u00a0 ' })], ['search null', m({ search: null })],
    ['catalog search array', m({ mode: 'catalog', catalogSearch: ['x'] })],
    ['results mixed', m({ results: ['success', 'bogus', 5, null, { a: 1 }, 'success'] })], ['results nested', m({ results: [['success']] })],
    ['engagements none+junk', m({ engagements: ['none', 'x'] })], ['codes mixed', m({ codes: ['Z122', 'z122', 122, null, 'Z122', '%', "'; --"] })],
    ['kinds object', m({ kinds: { a: 1 } })], ['requirePhone null', m({ requirePhone: null })], ['requirePhone object', m({ requirePhone: { a: 1 } })],
    ['mode object', m({ mode: { a: 1 } })], ['mode null', m({ mode: null })], ['mode uppercase', m({ mode: 'PAGE' })],
  ]
  return list
}

// Expected outcome of every malformed() label: the typed error it must raise; a label that is not listed must succeed.
const MALFORMED_ERRORS = {
  campaign_history_campaign: ["campaignIds other staff"],
  campaign_history_campaigns: ["campaignIds 201"],
  campaign_history_cursor: ["cursor x:y", "cursor 1:", "cursor :", "cursor 5", "cursor overflow", "cursor 1:2:3", "cursor number", "customer cursor -5", "customer cursor abc", "customer cursor 1.5", "customer cursor huge", "customer limit max offset", "cursor newline", "cursor arabic digits", "cursor spaces", "cursor negative", "cursor array", "cursor 19 digits", "customer cursor data-shaped"],
  campaign_history_customer_account: ["groupBy customer no account"],
  campaign_history_dates: ["from invalid", "from text", "dates reversed", "span 120", "from infinity", "to infinity", "from -infinity", "from number", "from missing", "dates bc", "from feb 30", "from year 0", "from trailing space", "from timestamp", "to null"],
  campaign_history_mode: ["mode unknown", "mode missing", "mode number", "request json null", "request array", "request string", "request number", "request empty object", "mode object", "mode null", "mode uppercase"],
  campaign_history_request: ["minDays x", "minDays -1", "minDays huge", "minDays 1e12", "maxSends string", "maxSends 1.5", "accountIds [\"a\"]", "accountIds scalar", "accountIds object", "accountIds 1.5", "accountIds null elem", "campaignIds [\"x\"]", "campaignIds string", "accountIds [0]", "accountIds [-1]", "accountIds [\"5\"]", "accountIds 1e30", "accountIds nested", "accountIds bool", "campaignIds [0]", "minDays string 5", "minDays 3651", "maxSends 10001", "maxSends -1", "maxSends bool"],
}
const malformedExpect = (label) => { for (const [code, labels] of Object.entries(MALFORMED_ERRORS)) if (labels.includes(label)) return code; return 'ok' }

module.exports = { rng, genDataset, genRequest, malformed, malformedExpect, NOW }
