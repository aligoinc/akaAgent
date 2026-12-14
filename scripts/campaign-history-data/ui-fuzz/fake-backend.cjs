// Fake backend for the "Lấy data từ chiến dịch cũ" UI fuzz harness.
// Pure JS (no deps): used inside the browser bundle (fixture) and in Node (runner oracle).
// Semantics mirror migrations/migration_v786_campaign_history_data.sql (catalog / summary / page / ids, data + customer view).
'use strict'

const KINDS = ['zalo_message_phone', 'zalo_message_friend', 'zalo_message_group_member', 'zalo_message_remarketing_customer',
  'zalo_message_friend_recommendation', 'zalo_message_group_realtime']
const RESULTS = ['pending', 'held', 'success', 'no_zalo', 'failed', 'unknown', 'closed']
const ENGAGEMENTS = ['seen', 'replied', 'friend_accepted', 'friend_rejected']
const DAY = 86_400_000

function rng(seed) {
  let s = (seed >>> 0) || 1
  const next = () => {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    return s / 4294967296
  }
  const r = {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    pick: xs => xs[Math.floor(next() * xs.length)],
    chance: p => next() < p,
    shuffle: xs => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a },
  }
  return r
}

const vnDate = ms => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10)

const NAMES = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Hoàng', 'Phạm Minh Châu', 'Đỗ Quỳnh', 'Hoàng Anh Tuấn', 'Võ Thị Hồng', 'Bùi Đức',
  'Ngô Thanh Hà', 'Đặng Gia Huy', 'Lý Mỹ Linh', 'Trịnh Công Sơn']
const WEIRD_NAMES = ['', '   ', 'A'.repeat(260), 'Tên rất dài '.repeat(25), 'مرحبا بالعالم', 'שלום', '😀🔥 Khách VIP 🎉', '<b>Đậm</b>',
  '<script>window.__xss=1</script>', '<img src=x onerror="window.__xss=2">', '"; DROP TABLE x; --', 'Tên\nxuống dòng', '‮RTL override',
  '&lt;amp&gt;', 'null', 'undefined', '0']
const CODES = [
  ['Z122', 'Người nhận chặn tin nhắn từ người lạ', 'failed'], ['Z216', 'Số không có Zalo', 'no_zalo'], ['UNK01', 'Không rõ đã gửi', 'unknown'],
  ['NET01', 'Kết nối mạng bị gián đoạn', 'failed'], ['DAT04', 'UID thuộc tài khoản khác', 'failed'], ['EXC01', 'Từ chối nhận tin', 'held'],
  ['Z127', 'Gửi quá nhanh', 'failed'], ['RUN01', 'Đã dừng theo yêu cầu', 'closed'], ['SYS02', 'Dừng khi đang gửi', 'unknown'],
]

function phoneFor(r, i) {
  const base = `09${String(10000000 + ((i * 7919) % 89999999)).padStart(8, '0')}`
  const roll = r.next()
  if (roll < 0.62) return base
  if (roll < 0.70) return `+84${base.slice(1)}`
  if (roll < 0.75) return `84${base.slice(1)}`
  if (roll < 0.80) return ` ${base.slice(0, 4)} ${base.slice(4, 7)} ${base.slice(7)} `
  if (roll < 0.85) return '0241234567' // landline: not a valid mobile
  if (roll < 0.88) return '12345'
  return ''
}

/**
 * Build a dataset. scenario.shape: 'normal' | 'empty_catalog' | 'zero_rows' | 'exact200' | 'over200' | 'big' | 'tiny'
 * Returns { accounts, campaigns, rows, friends, now }.
 */
function buildDataset(seed, scenario = {}) {
  const r = rng(seed * 7919 + 17)
  const now = scenario.now || Date.now()
  const shape = scenario.shape || 'normal'
  const accounts = [
    { id: 11, name: r.pick(['Zalo Chính', 'Zalo bán hàng', 'Shop A']), deleted: false },
    { id: 22, name: r.pick(['Zalo phụ', '😀 Zalo 2', 'B'.repeat(120)]), deleted: false },
    { id: 33, name: r.pick(['Zalo cũ', '<b>Zalo</b>']), deleted: true },
    { id: 44, name: r.pick(['', 'Zalo QR', 'مرحبا']), deleted: false },
  ]
  if (shape === 'empty_catalog') return { accounts, campaigns: [], rows: [], friends: {}, now }
  let campaignCount = { normal: r.int(4, 30), zero_rows: r.int(2, 6), exact200: 200, over200: 201 + r.int(0, 40), big: r.int(3, 6), tiny: r.int(1, 3) }[shape] ?? 10
  const campaigns = []
  for (let c = 0; c < campaignCount; c++) {
    const accountId = r.pick(accounts).id
    const kind = r.chance(0.45) ? 'zalo_message_phone' : r.chance(0.4) ? 'zalo_message_friend' : r.pick(KINDS)
    // created within last 150 days (some outside the default 30-day window)
    const ageDays = shape === 'exact200' || shape === 'over200' ? r.int(0, 25) : r.chance(0.7) ? r.int(0, 28) : r.int(29, 150)
    const createdAt = new Date(now - ageDays * DAY - r.int(0, 86_000) * 1000).toISOString()
    const name = r.chance(0.12) ? r.pick(WEIRD_NAMES.filter(Boolean)) : `Chiến dịch ${c + 1} ${r.pick(['tháng 12', 'Tết', 'khách cũ', 'sale', ''])}`.trim()
    campaigns.push({ id: 1000 + c * r.int(1, 3) + c, name, accountId, kind, createdAt, deleted: false })
  }
  // unique ids
  const seenId = new Set()
  for (const c of campaigns) { while (seenId.has(c.id)) c.id += 1; seenId.add(c.id) }
  // Tên khách + tên chiến dịch dài 260 ký tự liền (kiểm cột bảng không bị bóp).
  if (scenario.longName && campaigns.length) Object.assign(campaigns[0], { name: 'Đ'.repeat(260), kind: 'zalo_message_phone', createdAt: new Date(now - 1000).toISOString(), id: Math.max(...campaigns.map(x => x.id)) + 1 })
  const rows = []
  let dataId = 50000
  const uidPool = []
  for (const c of campaigns) {
    let n
    if (shape === 'zero_rows') n = 0
    else if (shape === 'big') n = r.int(2500, 4500)
    else if (shape === 'exact200' || shape === 'over200') n = r.int(0, 4)
    else if (shape === 'tiny') n = r.int(1, 6)
    else n = r.chance(0.15) ? 0 : r.int(1, r.chance(0.2) ? 420 : 60)
    for (let k = 0; k < n; k++) {
      dataId += r.int(1, 3)
      const i = dataId
      const result = r.chance(0.45) ? 'success' : r.pick(RESULTS)
      const code = (() => {
        if (result === 'success' || result === 'pending') return ''
        const fit = CODES.filter(x => x[2] === result)
        if (fit.length && r.chance(0.8)) return r.pick(fit)[0]
        return r.chance(0.3) ? r.pick(CODES)[0] : ''
      })()
      const codeTitle = code ? (CODES.find(x => x[0] === code) || [code, ''])[1] : ''
      // uid: reuse a pool so customer view has groups
      let uid = ''
      if (result !== 'no_zalo' && r.chance(0.82)) {
        if (uidPool.length && r.chance(0.35)) uid = r.pick(uidPool)
        else { uid = String(7000000000000000000n + BigInt(i) * 7n); uidPool.push(uid) }
        if (r.chance(0.02)) uid = `  ${uid}  `
      }
      const phone = result === 'no_zalo' && r.chance(0.5) ? phoneFor(r, i) : (c.kind === 'zalo_message_friend' && r.chance(0.6) ? '' : phoneFor(r, i))
      // DB trims names (coalesce(nullif(trim(d.name),''), ...)).
      const name = (r.chance(0.1) ? r.pick(WEIRD_NAMES) : `${r.pick(NAMES)} ${i % 1000}`).trim()
      const lastAt = result === 'pending' || result === 'closed' ? (r.chance(0.5) ? null : new Date(Date.parse(c.createdAt) + r.int(0, 20) * DAY).toISOString())
        : new Date(Math.min(now, Date.parse(c.createdAt) + r.int(0, 25) * DAY + r.int(0, 80_000) * 1000)).toISOString()
      const eng = result === 'success' && r.chance(0.5) ? r.shuffle(ENGAGEMENTS).slice(0, r.int(1, 2)).sort() : []
      const sends = result === 'pending' || result === 'closed' ? 0 : r.int(1, 3)
      rows.push({ dataId: i, campaignId: c.id, accountId: c.accountId, name, phone, uid, result, code, codeTitle,
        dataStatus: result === 'pending' ? 'chờ xử lý' : result === 'held' ? 'tạm dừng' : 'hoàn thành', lastAt, eng, sends })
    }
  }
  if (scenario.longName && campaigns.length) {
    const c = campaigns[0]
    for (let k = 0; k < 3; k++) rows.push({ dataId: 900000 + k, campaignId: c.id, accountId: c.accountId, name: 'Đ'.repeat(260), phone: phoneFor(r, 900000 + k), uid: String(7100000000000000000n + BigInt(k)),
      result: 'success', code: '', codeTitle: '', dataStatus: 'hoàn thành', lastAt: new Date(now - 60_000 * (k + 1)).toISOString(), eng: [], sends: 1 })
  }
  const friends = {}
  for (const uid of uidPool) { const roll = r.next(); friends[uid.trim()] = roll < 0.3 ? true : roll < 0.7 ? false : null }
  return { accounts, campaigns, rows, friends, now }
}

class BackendError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status }
}

function createBackend(dataset) {
  const { accounts, campaigns, rows, friends, now } = dataset
  const rowsByCampaign = new Map()
  for (const row of rows) {
    if (!rowsByCampaign.has(row.campaignId)) rowsByCampaign.set(row.campaignId, [])
    rowsByCampaign.get(row.campaignId).push(row)
  }
  const campById = new Map(campaigns.map(c => [c.id, c]))

  function scope(req) {
    const want = req.accountIds || []
    const list = accounts.filter(a => want.length === 0 || want.includes(a.id))
    if (want.length && list.length !== want.length) throw new BackendError('campaign_history_account', 403)
    const sorted = [...list].sort((a, b) => Number(a.deleted) - Number(b.deleted) || a.id - b.id)
    return { list: sorted, sources: list.map(a => a.id) }
  }
  function validate(req) {
    if (!['catalog', 'summary', 'page', 'ids'].includes(req.mode)) throw new BackendError('campaign_history_mode')
    const f = Date.parse(`${req.from}T00:00:00Z`), t = Date.parse(`${req.to}T00:00:00Z`)
    if (Number.isNaN(f) || Number.isNaN(t) || (t - f) / DAY < 0 || (t - f) / DAY > 119) throw new BackendError('campaign_history_dates')
    if ((req.campaignIds || []).length > 200) throw new BackendError('campaign_history_campaigns')
    if (req.groupBy === 'customer' && (req.accountIds || []).length !== 1) throw new BackendError('campaign_history_customer_account')
  }
  const kindsOf = req => { const k = (req.kinds || []).filter(x => KINDS.includes(x)); return k.length ? k : KINDS }
  const inDate = (c, req) => { const d = vnDate(Date.parse(c.createdAt)); return d >= req.from && d <= req.to }

  function camps(req, sources) {
    const kinds = kindsOf(req)
    const chosen = req.campaignIds || []
    // Like V786: the 200 newest by created_at (ties: higher id), then walked by id descending (the page cursor relies on it).
    const list = campaigns.filter(c => sources.includes(c.accountId) && kinds.includes(c.kind) && inDate(c, req) && (chosen.length === 0 || chosen.includes(c.id)))
      .sort((a, b) => (b.createdAt < a.createdAt ? -1 : b.createdAt > a.createdAt ? 1 : b.id - a.id)).slice(0, 200)
      .sort((a, b) => b.id - a.id)
    if (chosen.length && list.length !== chosen.length) throw new BackendError('campaign_history_campaign', 403)
    return list
  }
  const search = req => String(req.search || '').toLowerCase()
  const baseFilter = (req, row) => {
    const s = search(req)
    return (!req.requirePhone || row.phone !== '') && (!req.requireUid || row.uid !== '') &&
      (s === '' || row.name.toLowerCase().includes(s) || row.phone.includes(s) || row.uid.toLowerCase().includes(s))
  }
  const engFilter = (req, row) => {
    const e = req.engagements || []
    return e.length === 0 || row.eng.some(x => e.includes(x)) || (e.includes('none') && row.eng.length === 0)
  }
  const resFilter = (req, row) => ((req.results || []).length === 0 || req.results.includes(row.result)) && ((req.codes || []).length === 0 || req.codes.includes(row.code))
  const toRow = row => {
    const c = campById.get(row.campaignId)
    return { key: String(row.dataId), dataId: row.dataId, campaignId: row.campaignId, campaignName: c.name, campaignKind: c.kind, accountId: row.accountId,
      name: row.name, phone: row.phone, uid: row.uid, dataStatus: row.dataStatus, result: row.result, code: row.code, codeTitle: row.codeTitle,
      lastAt: row.lastAt, engagement: [...row.eng] }
  }

  function read(req) {
    validate(req)
    const { list: accountList, sources } = scope(req)
    if (req.mode === 'catalog') {
      const kinds = kindsOf(req)
      const cs = String(req.catalogSearch || '').toLowerCase()
      const m = campaigns.filter(c => sources.includes(c.accountId) && kinds.includes(c.kind) && inDate(c, req) && c.name.toLowerCase().includes(cs))
        .sort((a, b) => (b.createdAt < a.createdAt ? -1 : b.createdAt > a.createdAt ? 1 : b.id - a.id))
      return { mode: 'catalog', accounts: accountList.map(a => ({ ...a })), campaignTotal: m.length,
        campaigns: m.slice(0, 200).map(c => ({ id: c.id, name: c.name, accountId: c.accountId, kind: c.kind, createdAt: c.createdAt, deleted: false,
          size: (rowsByCampaign.get(c.id) || []).length })) }
    }
    const cl = camps(req, sources)
    const customer = req.groupBy === 'customer'
    if (req.mode === 'summary') {
      const f = []
      for (const c of cl) for (const row of rowsByCampaign.get(c.id) || []) if (baseFilter(req, row) && engFilter(req, row)) f.push(row)
      const results = Object.fromEntries(RESULTS.map(k => [k, f.filter(x => x.result === k).length]))
      const codeMap = new Map()
      for (const x of f) {
        if (!x.code || ((req.results || []).length && !req.results.includes(x.result))) continue
        const e = codeMap.get(x.code) || { code: x.code, titles: new Map(), count: 0 }
        e.count += 1; e.titles.set(x.codeTitle, (e.titles.get(x.codeTitle) || 0) + 1)
        codeMap.set(x.code, e)
      }
      // Like V786 mode(): the most frequent title among the filtered rows, ties by smallest UTF-8 byte order.
      const utf8 = new TextEncoder()
      const byteCmp = (x, y) => { const p = utf8.encode(x), q = utf8.encode(y); for (let i = 0; i < Math.min(p.length, q.length); i++) if (p[i] !== q[i]) return p[i] - q[i]; return p.length - q.length }
      const topTitle = m => [...m.entries()].sort((a, b) => (b[1] - a[1]) || byteCmp(a[0], b[0]))[0][0]
      const codes = [...codeMap.values()].map(e => ({ code: e.code, title: topTitle(e.titles), count: e.count }))
        .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1))
      return { mode: 'summary', total: f.length, campaigns: cl.length, results, codes }
    }
    if (!customer) {
      const limit = req.mode === 'ids' ? 10000 : Math.min(500, Math.max(20, Number(req.limit) || 200))
      const want = req.mode === 'ids' ? 10001 : limit + 1
      let curCamp = null, curId = null
      if (req.cursor) { const [a, b] = String(req.cursor).split(':'); curCamp = Number(a); curId = Number(b) }
      const out = []
      for (const c of cl) {
        if (curCamp !== null && c.id > curCamp) continue
        const part = (rowsByCampaign.get(c.id) || []).filter(row => baseFilter(req, row) && resFilter(req, row) && engFilter(req, row) &&
          (curCamp === null || c.id < curCamp || row.dataId < curId)).sort((a, b) => b.dataId - a.dataId)
        for (const row of part) { if (out.length >= want) break; out.push(toRow(row)) }
        if (out.length >= want) break
      }
      if (req.mode === 'ids') return { mode: 'ids', truncated: out.length > 10000, rows: out.slice(0, 10000) }
      if (out.length > limit) {
        const page = out.slice(0, limit)
        const last = page[page.length - 1]
        return { mode: 'page', rows: page, cursor: `${last.campaignId}:${last.dataId}` }
      }
      return { mode: 'page', rows: out, cursor: null }
    }
    // customer view
    const f = []
    for (const c of cl) for (const row of rowsByCampaign.get(c.id) || []) {
      const uidOk = row.uid !== ''
      if (uidOk && (!req.requirePhone || row.phone !== '') && baseFilterSearch(req, row) && resFilter(req, row) && engFilter(req, row)) f.push(row)
    }
    const groups = new Map()
    for (const row of f) { if (!groups.has(row.uid)) groups.set(row.uid, []); groups.get(row.uid).push(row) }
    const byLast = (a, b) => {
      const la = a.lastAt ? Date.parse(a.lastAt) : null, lb = b.lastAt ? Date.parse(b.lastAt) : null
      if (la === null && lb !== null) return 1
      if (lb === null && la !== null) return -1
      if (la !== lb) return lb - la
      return b.dataId - a.dataId
    }
    const cust = []
    for (const [uid, list] of groups) {
      const sorted = [...list].sort(byLast)
      const top = sorted[0]
      const name = (sorted.find(x => x.name !== '') || { name: '' }).name
      const phone = (sorted.find(x => x.phone !== '') || { phone: '' }).phone
      const lastAt = sorted.map(x => x.lastAt).filter(Boolean).sort().pop() || null
      const sends = list.reduce((s, x) => s + x.sends, 0)
      const eng = [...new Set(list.flatMap(x => x.eng))].sort()
      const isFr = Object.prototype.hasOwnProperty.call(friends, uid.trim()) ? friends[uid.trim()] : null
      const c = campById.get(top.campaignId)
      cust.push({ key: uid, dataId: top.dataId, campaignId: top.campaignId, campaignName: c.name, campaignKind: c.kind, accountId: top.accountId,
        name, phone, uid, dataStatus: top.dataStatus, result: top.result, code: top.code, codeTitle: top.codeTitle, lastAt, engagement: eng,
        sends, campaignCount: new Set(list.map(x => x.campaignId)).size, isFriend: isFr, dataIds: list.map(x => x.dataId).sort((a, b) => a - b) })
    }
    const minDays = req.minDaysSinceLast, maxSends = req.maxSends, friend = req.friend
    const kept = cust.filter(x => (minDays == null || x.lastAt === null || Date.parse(x.lastAt) <= now - minDays * DAY) &&
      (maxSends == null || x.sends <= maxSends) &&
      (friend == null || (friend === 'yes' && x.isFriend === true) || (friend === 'no' && x.isFriend !== true)))
    kept.sort((a, b) => {
      if (a.lastAt === null && b.lastAt !== null) return 1
      if (b.lastAt === null && a.lastAt !== null) return -1
      if (a.lastAt !== b.lastAt) return a.lastAt < b.lastAt ? 1 : -1
      return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0
    })
    const total = kept.length
    if (req.mode === 'ids') return { mode: 'ids', total, truncated: total > 10000, rows: kept.slice(0, 10000) }
    const limit = Math.min(500, Math.max(20, Number(req.limit) || 200))
    const offset = req.cursor ? Math.max(0, parseInt(req.cursor, 10) || 0) : 0
    return { mode: 'page', total, cursor: total > offset + limit ? String(offset + limit) : null, rows: kept.slice(offset, offset + limit) }
  }
  // Số dòng (theo data) / số khách (theo khách) khớp bộ lọc, không cắt ở 10.000.
  function matchCount(req) {
    validate(req)
    const { sources } = scope(req)
    if (req.groupBy === 'customer') return read({ ...req, mode: 'ids', cursor: null }).total
    let n = 0
    for (const c of camps(req, sources)) for (const row of rowsByCampaign.get(c.id) || []) if (baseFilter(req, row) && resFilter(req, row) && engFilter(req, row)) n++
    return n
  }
  function baseFilterSearch(req, row) {
    const s = search(req)
    return s === '' || row.name.toLowerCase().includes(s) || row.phone.includes(s) || row.uid.toLowerCase().includes(s)
  }
  return { read, matchCount, dataset }
}

/** Independent re-implementation of the confirm step (oracle). Not the product function. */
// Đầu số di động cũ 11 số -> 10 số (như normalizeVietnamMobilePhone).
const OLD_PREFIX = { '0162': '032', '0163': '033', '0164': '034', '0165': '035', '0166': '036', '0167': '037', '0168': '038', '0169': '039',
  '0120': '070', '0121': '079', '0122': '077', '0126': '076', '0128': '078', '0123': '083', '0124': '084', '0125': '085', '0127': '081',
  '0129': '082', '0186': '056', '0188': '058', '0199': '059' }
function oraclePhone(raw) {
  if (raw == null) return ''
  let text = typeof raw === 'number' ? (Number.isFinite(raw) ? String(Math.trunc(raw)) : '') : String(raw).trim()
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(text) && Number.isFinite(Number(text))) text = String(Math.trunc(Number(text)))
  let d = text.replace(/\D+/g, '')
  if (!d) return ''
  if (d.startsWith('0084') && d.length >= 13) d = '0' + d.slice(4)
  else if (d.startsWith('84') && d.length >= 11) d = '0' + d.slice(2)
  if (d.length === 9 && /^[35789]/.test(d)) d = '0' + d
  if (d.length === 10 && OLD_PREFIX['0' + d.slice(0, 3)]) d = OLD_PREFIX['0' + d.slice(0, 3)] + d.slice(3)
  if (d.length === 11 && OLD_PREFIX[d.slice(0, 4)]) d = OLD_PREFIX[d.slice(0, 4)] + d.slice(4)
  return /^0[35789]\d{8}$/.test(d) ? d : ''
}
// UID: bỏ khoảng trắng (kể cả không độ rộng), một đuôi "_0"; 5–30 chữ số.
function oracleUid(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return ''
  const s = String(raw).replace(new RegExp('[\\s\\u001c-\\u001f\\u0085\\u00a0\\u1680\\u2000-\\u200d\\u2028\\u2029\\u202f\\u205f\\u2060\\u3000\\ufeff]+', 'g'), '').replace(/_0$/, '')
  return /^[0-9]{5,30}$/.test(s) ? s : ''
}
function oraclePlan(target, picked, campaignAccountIds, existing, dropUnknown) {
  const byPhone = target === 'zalo_message_phone'
  const one = campaignAccountIds.length === 1 ? campaignAccountIds[0] : null
  const haveP = new Set(existing.phones.map(oraclePhone).filter(Boolean))
  const haveU = new Set(existing.uids.map(oracleUid).filter(Boolean))
  const seen = new Set()
  const out = []
  let unknown = 0, missing = 0, dup = 0, ex = 0, otherAccount = 0
  for (const p of picked) {
    if (p.result === 'unknown') { unknown++; if (dropUnknown) continue }
    const phone = oraclePhone(p.phone)
    const uid = oracleUid(p.uid)
    const key = byPhone ? phone : uid
    if (!key) { missing++; continue }
    if (!byPhone && (one === null || p.accountId !== one)) { otherAccount++; continue }
    if (seen.has(key)) { dup++; continue }
    seen.add(key)
    if (byPhone ? haveP.has(phone) : haveU.has(uid)) { ex++; continue }
    const keptUid = byPhone && one !== null && one !== p.accountId ? '' : uid
    out.push({ name: String(p.name || '').trim(), phone, uid: keptUid, sourceAccountId: p.accountId })
  }
  return { rows: out.slice(0, 10000), selected: picked.length, unknown, missing, duplicates: dup, existing: ex, otherAccount, overLimit: out.length > 10000 }
}

// Ô số của xem theo khách (độc lập với campaignHistoryNumberInput của hợp đồng): chỉ giữ chữ số ASCII, trống = null,
// lớn hơn max = max (so theo độ dài sau khi bỏ số 0 đầu, không qua Number để chuỗi rất dài không thành Infinity).
function expectedCustomerNumber(text, max) {
  const kept = String(text ?? '').split('').filter(ch => ch >= '0' && ch <= '9').join('')
  if (kept === '') return null
  const trimmed = kept.replace(/^0+/, '') || '0'
  const maxText = String(max)
  if (trimmed.length > maxText.length || (trimmed.length === maxText.length && trimmed > maxText)) return max
  return parseInt(trimmed, 10)
}

module.exports = { KINDS, RESULTS, rng, buildDataset, createBackend, BackendError, oraclePhone, oracleUid, oraclePlan, vnDate, expectedCustomerNumber }
