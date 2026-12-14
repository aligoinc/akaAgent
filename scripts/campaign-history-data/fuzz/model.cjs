'use strict'
// Independent model of V786 written from docs/CAMPAIGN_HISTORY_DATA_V786.md, docs/CAMPAIGN_HISTORY_DATA_PICKER_PLAN.md
// (4.3, 7, 9) and src/shared/campaignHistoryData.ts. It does not copy the SQL. Where the docs are silent the model takes
// the reading written next to `AMBIG:` and the runner reports differences there as "ambiguity" instead of "bug".

const KINDS = ['zalo_message_phone', 'zalo_message_friend', 'zalo_message_group_member', 'zalo_message_remarketing_customer',
  'zalo_message_friend_recommendation', 'zalo_message_group_realtime']
const RESULTS = ['pending', 'held', 'success', 'no_zalo', 'failed', 'unknown', 'closed']
const ENGAGEMENTS = ['seen', 'replied', 'friend_accepted', 'friend_rejected']
const MAIN_STEPS = ['zalo_find_phone_user', 'zalo_message_stranger', 'zalo_message_friend', 'zalo_add_friend', 'zalo_message_group']
const SEND_STEPS = ['zalo_message_stranger', 'zalo_message_friend', 'zalo_add_friend', 'zalo_message_group']
const VN_MS = 7 * 3600 * 1000
const DAY_MS = 86400 * 1000

// Microsecond epoch as BigInt from a PG/ISO timestamp string; null-safe.
function micros(s) {
  if (s === null || s === undefined) return null
  const m = String(s).match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/)
  if (!m) throw new Error('bad timestamp ' + s)
  let tz = m[4] || 'Z'
  if (/^[+-]\d{2}$/.test(tz)) tz += ':00'
  if (/^[+-]\d{4}$/.test(tz)) tz = tz.slice(0, 3) + ':' + tz.slice(3)
  const base = Date.parse(`${m[1]}T${m[2]}${tz}`)
  const frac = (m[3] || '').padEnd(6, '0').slice(0, 6)
  return BigInt(base) * 1000n + BigInt(frac)
}

// Phone normalization re-implemented from the rules of public.normalize_phone (cross-checked against SQL by the runner).
function normalizePhone(p) {
  if (p === null || p === undefined) return null
  let d = String(p).replace(/[^0-9]/g, '')
  if (d === '') return ''
  if (d.startsWith('0084') && d.length >= 13) d = '0' + d.slice(4)
  else if (d.startsWith('84') && d.length >= 11) d = '0' + d.slice(2)
  if (d.length === 9 && '35789'.includes(d[0])) d = '0' + d
  if (d.length === 11 && d[0] === '0') {
    const map = { '0162': '032', '0163': '033', '0164': '034', '0165': '035', '0166': '036', '0167': '037', '0168': '038', '0169': '039',
      '0120': '070', '0121': '079', '0122': '077', '0126': '076', '0128': '078', '0123': '083', '0124': '084', '0125': '085',
      '0127': '081', '0129': '082', '0186': '056', '0188': '058', '0199': '059' }
    d = (map[d.slice(0, 4)] || d.slice(0, 4)) + d.slice(4)
  }
  return d
}

// "Missing" text: null or only whitespace (AMBIG: PG trim() only strips spaces; the model treats tab/NBSP/newline-only as missing too).
const blank = (s) => s === null || s === undefined || String(s).replace(/[\s\u00a0\u200b\ufeff]/g, '') === ''
const tidy = (s) => String(s).replace(/^[\s\u00a0\u200b\ufeff]+|[\s\u00a0\u200b\ufeff]+$/g, '')

// History target value usable as text. AMBIG: only JSON strings / numbers count; objects, arrays, booleans and blank strings are missing.
function targetText(v) {
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string' && !blank(v)) return tidy(v)
  return null
}

// "Literal" reading (MODEL=literal): what the SQL text literally does, used to look past the whitespace / JSON-type findings
// and find the remaining differences. PG trim() strips ASCII spaces only; data#>>'{target,k}' turns any non-null JSON value into text.
const blankL = (s) => s === null || s === undefined || String(s).replace(/^ +| +$/g, '') === ''
const tidyL = (s) => String(s).replace(/^ +| +$/g, '')
function jsonbText(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) return '[' + v.map((x) => (typeof x === 'string' ? JSON.stringify(x) : jsonbText(x))).join(', ') + ']'
  const keys = Object.keys(v).sort((a, b) => (a.length - b.length) || (a < b ? -1 : a > b ? 1 : 0))
  return '{' + keys.map((k) => JSON.stringify(k) + ': ' + (typeof v[k] === 'string' ? JSON.stringify(v[k]) : jsonbText(v[k]))).join(', ') + '}'
}
function targetTextL(v) { const t = jsonbText(v); return t === null || t === '' ? null : t }

function vnDate(tsMicros) {
  const ms = Number(tsMicros / 1000n)
  return new Date(ms + VN_MS).toISOString().slice(0, 10)
}

class Model {
  constructor(ds, opts = {}) {
    this.ds = ds
    this.opts = opts
    this.errors = new Map(ds.errors.map((e) => [e.error_code, e]))
    this.accounts = new Map(ds.accounts.map((a) => [a.id, a]))
    this.campaigns = new Map(ds.campaigns.map((c) => [c.id, c]))
    this.staff = new Map(ds.staff.map((s) => [s.id, s]))
    this.separate = new Set(ds.separateOrgs || [])
    this.dataByCampaign = new Map()
    for (const d of ds.data) {
      if (d.is_delete === true) continue
      if (!this.dataByCampaign.has(d.campaign_id)) this.dataByCampaign.set(d.campaign_id, [])
      this.dataByCampaign.get(d.campaign_id).push(d)
    }
    this.detailsByData = new Map()
    for (const x of ds.details) {
      if (!this.detailsByData.has(x.input_data_id)) this.detailsByData.set(x.input_data_id, [])
      this.detailsByData.get(x.input_data_id).push(x)
    }
    this.eng = new Map(ds.engagement.map((g) => [g.campaign_detail_id, g]))
    this.zu = new Map()
    for (const z of ds.zalo_users) this.zu.set(`${z.account_id}|${z.zalo_uid}`, z.is_fr)
    this.rowCache = new Map()
  }

  // One classified row per data (doc table "Luật xếp").
  row(d) {
    if (this.rowCache.has(d.id)) return this.rowCache.get(d.id)
    const c = this.campaigns.get(d.campaign_id)
    const hist = (this.detailsByData.get(d.id) || [])
      .filter((x) => x.is_delete === false && MAIN_STEPS.includes(x.action_code))
      .sort((a, b) => (a.id < b.id ? 1 : -1)) // AMBIG: "dòng cuối" = highest id (not latest created_at)
    const sends = hist.filter((x) => SEND_STEPS.includes(x.action_code))
    const ok = sends.some((x) => x.report_group === 'success')
    const last = hist[0]
    let result
    if (d.status === 'chờ xử lý' || d.status === 'đang chạy') result = 'pending'
    else if (d.status === 'tạm dừng') result = 'held'
    else if (ok) result = 'success'
    else if (!last) result = 'closed'
    else {
      const e = last.error_code != null ? this.errors.get(last.error_code) : null
      const st = String(last.status).toLowerCase()
      if ((e && e.error_class === 'unknown_delivery') || st === 'chưa rõ kết quả') result = 'unknown'
      else if (last.action_code === 'zalo_find_phone_user' && st === 'không tồn tại') result = 'no_zalo'
      else result = 'failed'
    }
    const err = !ok && last && last.error_code != null ? this.errors.get(last.error_code) : null
    const code = ok || !err ? '' : err.public_code || ''
    const title = ok || !err ? '' : err.customer_title ?? err.error_name ?? ''
    const L = this.opts.literal
    const bl = L ? blankL : blank, td = L ? tidyL : tidy, tt = L ? targetTextL : targetText
    const histPick = (k) => {
      for (const x of hist) { const v = tt(x.target ? x.target[k] : undefined); if (v !== null) return v }
      return null
    }
    const name = !bl(d.name) ? td(d.name) : histPick('displayName') ?? ''
    let phone
    if (L) {
      // SQL: normalize_phone(coalesce(nullif(trim(data phone),''), history phone)); a data phone without digits gives ''.
      const src = !bl(d.phone) ? td(d.phone) : histPick('phone')
      phone = src === null ? '' : normalizePhone(src)
    } else {
      // AMBIG: a data phone that holds no digits is treated as missing, so the history phone is used.
      const dp = blank(d.phone) ? '' : normalizePhone(tidy(d.phone))
      phone = dp !== '' ? dp : normalizePhone(histPick('phone') ?? '') ?? ''
    }
    const uid = !bl(d.uid) ? td(d.uid) : histPick('uid') ?? ''
    const lastAtMicros = hist.length ? hist.reduce((m, x) => (micros(x.created_at) > m ? micros(x.created_at) : m), -1n) : micros(d.date_action)
    const lastSend = sends[0]
    const g = lastSend ? this.eng.get(lastSend.id) : null
    const eng = []
    if (g) {
      if (g.seen_at) eng.push('seen')
      if (g.responded_at) eng.push('replied')
      if (g.friended_at) eng.push('friend_accepted')
      if (g.rejected_at) eng.push('friend_rejected')
    }
    const r = {
      dataId: d.id, campaignId: c.id, campaignName: c.name ?? '', campaignKind: c.action_id, accountId: c.account_id,
      name, phone, uid, dataStatus: d.status, result, code, codeTitle: title, lastAtMicros, sends: sends.length, eng,
      // titles that other error codes with the same public code carry (summary may pick any of them)
    }
    this.rowCache.set(d.id, r)
    return r
  }

  // Returns {error} or {value} (value shape like the contract; extra private fields prefixed _).
  run(req, staffId, orgId, now) {
    const st = this.staff.get(staffId)
    if (!st || st.organization_id !== orgId || !(staffId > 0) || !(orgId > 0)) return { error: 'campaign_history_scope' }
    const mode = req.mode
    if (!['catalog', 'summary', 'page', 'ids'].includes(mode)) return { error: 'campaign_history_mode' }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(req.to || '')) return { error: 'campaign_history_dates' }
    const span = (Date.parse(req.to + 'T00:00:00Z') - Date.parse(req.from + 'T00:00:00Z')) / DAY_MS
    if (!(span >= 0 && span <= 119)) return { error: 'campaign_history_dates' }
    const reqAccounts = [...new Set(req.accountIds || [])]
    const chosen = [...new Set(req.campaignIds || [])]
    if (chosen.length > 200) return { error: 'campaign_history_campaigns' }
    const customer = req.groupBy === 'customer'
    if (customer && reqAccounts.length !== 1) return { error: 'campaign_history_customer_account' }
    let kinds = (req.kinds || []).filter((k) => KINDS.includes(k))
    if (!kinds.length) kinds = KINDS.slice()
    const sep = this.separate.has(orgId)
    const own = this.ds.accounts.filter((a) => a.staff_id === staffId && a.organization_id === orgId && a.flatform_type === 'zalo'
      && (a.is_aka_agent_enabled === true || !sep))
    const sources = own.filter((a) => !reqAccounts.length || reqAccounts.includes(a.id))
    if (reqAccounts.length && sources.length !== reqAccounts.length) return { error: 'campaign_history_account' }
    const srcIds = new Set(sources.map((a) => a.id))
    const inWindow = (c) => {
      if (c.created_at == null) return false
      const day = vnDate(micros(c.created_at))
      return day >= req.from && day <= req.to
    }
    const scoped = this.ds.campaigns.filter((c) => c.staff_id === staffId && c.organization_id === orgId && c.is_delete !== true
      && srcIds.has(c.account_id) && kinds.includes(c.action_id) && inWindow(c))
    const newestFirst = (a, b) => {
      const ta = micros(a.created_at), tb = micros(b.created_at)
      if (ta !== tb) return ta < tb ? 1 : -1
      return b.id - a.id
    }
    if (mode === 'catalog') {
      const q = String(req.catalogSearch || '').toLowerCase()
      const m = scoped.filter((c) => (c.name ?? '').toLowerCase().includes(q)).sort(newestFirst)
      return {
        value: {
          accounts: sources.map((a) => ({ id: a.id, name: a.name ?? '', deleted: a.is_delete === true }))
            .sort((x, y) => (x.deleted - y.deleted) || x.id - y.id),
          campaignTotal: m.length,
          campaigns: m.slice(0, 200).map((c) => ({ id: c.id, name: c.name ?? '', accountId: c.account_id, kind: c.action_id,
            createdAtMicros: micros(c.created_at), deleted: false, size: (this.dataByCampaign.get(c.id) || []).length })),
        },
      }
    }
    let camps
    if (chosen.length) {
      const inScope = new Set(scoped.map((c) => c.id))
      if (!chosen.every((id) => inScope.has(id))) return { error: 'campaign_history_campaign' }
      camps = scoped.filter((c) => chosen.includes(c.id))
    } else {
      // "200 chiến dịch mới nhất" = newest by created_at like the catalog. CUT=id mirrors the SQL (highest ids) to look past it.
      camps = scoped.slice().sort(this.opts.cutById ? (a, b) => b.id - a.id : newestFirst).slice(0, 200)
    }
    const search = String(req.search || '').toLowerCase()
    const results = (req.results || []).filter((r) => RESULTS.includes(r))
    const codes = req.codes || []
    const engs = (req.engagements || []).filter((e) => ENGAGEMENTS.includes(e) || e === 'none')
    const base = []
    for (const c of camps) for (const d of this.dataByCampaign.get(c.id) || []) {
      const r = this.row(d)
      if (req.requirePhone && r.phone === '') continue
      if (req.requireUid && r.uid === '') continue
      // AMBIG: search is case-insensitive on name, phone and UID.
      if (search && !(r.name.toLowerCase().includes(search) || r.phone.includes(search) || (this.opts.literal ? r.uid : r.uid.toLowerCase()).includes(search))) continue
      if (engs.length && !(r.eng.some((e) => engs.includes(e)) || (engs.includes('none') && r.eng.length === 0))) continue
      base.push(r)
    }
    if (mode === 'summary') {
      const res = Object.fromEntries(RESULTS.map((k) => [k, 0]))
      for (const r of base) res[r.result]++
      const cc = new Map()
      for (const r of base) {
        if (r.code === '' || (results.length && !results.includes(r.result))) continue
        if (!cc.has(r.code)) cc.set(r.code, { code: r.code, titles: new Set(), count: 0 })
        const e = cc.get(r.code); e.count++; e.titles.add(r.codeTitle)
      }
      return { value: { total: base.length, campaigns: camps.length, results: res, codes: [...cc.values()] } }
    }
    const rows = base.filter((r) => (!results.length || results.includes(r.result)) && (!codes.length || codes.includes(r.code)))
    if (!customer) {
      rows.sort((a, b) => (a.campaignId !== b.campaignId ? b.campaignId - a.campaignId : b.dataId - a.dataId))
      return { value: { rows, kind: 'data' } }
    }
    const groups = new Map()
    for (const r of rows) {
      if (r.uid === '') continue
      if (!groups.has(r.uid)) groups.set(r.uid, [])
      groups.get(r.uid).push(r)
    }
    const nullsLast = (a, b) => {
      if (a.lastAtMicros === b.lastAtMicros) return 0
      if (a.lastAtMicros === null) return 1
      if (b.lastAtMicros === null) return -1
      return a.lastAtMicros < b.lastAtMicros ? 1 : -1
    }
    const acct = sources[0].id
    const minDays = req.minDaysSinceLast, maxSends = req.maxSends, friend = req.friend
    const out = []
    for (const [uid, rs] of groups) {
      const sorted = rs.slice().sort((a, b) => nullsLast(a, b) || b.dataId - a.dataId)
      const latest = sorted[0]
      const pickSet = (k) => {
        const withV = sorted.filter((r) => r[k] !== '')
        if (!withV.length) return new Set([''])
        return new Set(withV.filter((r) => nullsLast(r, withV[0]) === 0).map((r) => r[k]))
      }
      let lastAt = null
      for (const r of rs) if (r.lastAtMicros !== null && (lastAt === null || r.lastAtMicros > lastAt)) lastAt = r.lastAtMicros
      const fr = this.zu.has(`${acct}|${uid}`) ? this.zu.get(`${acct}|${uid}`) : null
      const isFriend = fr === null || fr === undefined ? null : fr === 1 || fr === true
      const sends = rs.reduce((s, r) => s + r.sends, 0)
      if (minDays !== null && minDays !== undefined && lastAt !== null && lastAt > now - BigInt(minDays) * 86400000000n) continue
      if (maxSends !== null && maxSends !== undefined && sends > maxSends) continue
      if (friend === 'yes' && isFriend !== true) continue
      if (friend === 'no' && isFriend === true) continue
      out.push({ uid, latest, nameSet: pickSet('name'), phoneSet: pickSet('phone'), lastAt, sends,
        campaignCount: new Set(rs.map((r) => r.campaignId)).size, eng: [...new Set(rs.flatMap((r) => r.eng))].sort(),
        isFriend, dataIds: rs.map((r) => r.dataId).sort((a, b) => a - b),
        nameTie: pickSet('name').size > 1, phoneTie: pickSet('phone').size > 1 })
    }
    return { value: { customers: out, kind: 'customer' } }
  }
}

module.exports = { Model, micros, normalizePhone, KINDS, RESULTS, ENGAGEMENTS, MAIN_STEPS, SEND_STEPS, vnDate }
