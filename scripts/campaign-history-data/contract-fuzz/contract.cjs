// Target 1: shared contract src/shared/campaignHistoryData.ts (= WebApp packages/control-api/src/campaignHistoryData.ts).
// normalizeCampaignHistoryRequest (invariants + differential against the real V786 function on PG16), normalizeCampaignHistoryPhone
// (parity with SQL public.normalize_phone), planCampaignHistoryAdd / campaignHistoryUidForAccount (independent model),
// campaignHistoryOpenConfig.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { ROOT, bundle, startCluster, show } = require('./lib.cjs')

const MOBILE_RE = /^0[35789][0-9]{8}$/
// Old 11-digit mobile prefixes (0162 → 032 ...): a 10-digit input "162xxxxxxx" is mapped by the form and may not be by SQL (accepted).
const OLD_PREFIX_10 = /^01(2[0-9]|6[2-9]|8[689]|99)$/

async function loadContract() {
  return bundle(path.join(ROOT, 'src/shared/campaignHistoryData.ts'), 'campaignHistoryData')
}

// ---------------------------------------------------------------------------------------------------------------------
// Generators
const GARBAGE = () => [null, undefined, NaN, Infinity, -Infinity, -1, 0, 1.5, 2 ** 53, 2 ** 53 + 2, '12', ' 12 ', '0x1f', '1e3', true, false,
  [], [5], {}, 'abc', '\u0000', '​', 'x'.repeat(5000), [[1]], '١٢']

function genDate(r) {
  const base = Date.UTC(2026, 11, 14)
  const roll = r.next()
  if (roll < 0.7) return new Date(base - r.int(-5, 200) * 86400000).toISOString().slice(0, 10)
  return r.pick(['2026-02-30', '2026-02-29', '2026-04-31', '0000-01-01', '9999-12-31', '2026-13-01', '2026-1-1', '20261201', '',
    '2026-12-01T00:00:00Z', ' 2026-12-01', '2026-12-01 ', null, 5, '２０２６-12-01', '2025-12-31', '1970-01-01', '2024-02-29'])
}

function genIdList(r, pool) {
  const roll = r.next()
  if (roll < 0.15) return r.pick(GARBAGE())
  if (roll < 0.25) return []
  if (roll < 0.75) return r.shuffle(pool).slice(0, r.int(0, pool.length))
  const n = r.chance(0.1) ? r.int(150, 700) : r.int(1, 12)
  const out = []
  for (let i = 0; i < n; i++) out.push(r.chance(0.6) ? r.int(1, 400) : r.pick(GARBAGE()))
  if (r.chance(0.3)) out.push(...out.slice(0, 3))
  return out
}

function genStrList(r, allowed) {
  const roll = r.next()
  if (roll < 0.1) return r.pick(GARBAGE())
  const out = r.shuffle(allowed).slice(0, r.int(0, allowed.length))
  if (r.chance(0.3)) out.push(r.pick(['bad', '', null, 1, 'SUCCESS', ' success', 'none', 'z122', 'Z1', 'ZZZZZZ999', 'Z1234', 'Z122']))
  if (r.chance(0.2)) out.push(...out)
  return out
}

function genSearch(r) {
  const roll = r.next()
  if (roll < 0.3) return ''
  if (roll < 0.4) return r.pick(GARBAGE())
  const parts = ['An', ' 0901', 'U1', '%', '_', '\\', "'", '"', 'Nguyễn', '\u0000', '​', '\uD83D', '😀', '\t', '\n', ' ', 'İ', 'ß', 'ﬃ']
  let s = ''
  const n = r.int(1, 8)
  for (let i = 0; i < n; i++) s += r.pick(parts)
  if (r.chance(0.15)) s = 'a'.repeat(99) + '😀' + 'b'
  if (r.chance(0.05)) s = 'x'.repeat(r.int(100, 300))
  return s
}

function genCursor(r, real) {
  const roll = r.next()
  if (roll < 0.4) return undefined
  if (roll < 0.55 && real.length) return r.pick(real)
  return r.pick(['', 'abc', '1:', ':1', '5', '-5', '0', '18:1810', '99999999999999999999:1', '18:99999999999999999999', '2147483648', '1:2:3',
    '1.5', ' 1:2', '18 :1810', 'null', null, 12, 'x'.repeat(201), '٥', '0x10', '1e2', '18:1810\u0000'])
}

function genRequest(r, realCursors) {
  if (r.chance(0.03)) return r.pick([null, undefined, 'catalog', 5, [], [{ mode: 'catalog' }], true])
  const req = {}
  const set = (k, v) => { if (v !== undefined || r.chance(0.5)) req[k] = v }
  req.mode = r.chance(0.92) ? r.pick(['catalog', 'summary', 'page', 'ids']) : r.pick(['CATALOG', 'list', '', null, 1, ['page']])
  const from = genDate(r)
  req.from = from
  const fromMs = Date.parse(`${from}T00:00:00Z`)
  req.to = r.chance(0.8) && /^\d{4}-\d{2}-\d{2}$/.test(String(from)) && Number.isFinite(fromMs) && Math.abs(fromMs) < 2.5e14
    ? new Date(fromMs + r.int(-2, 130) * 86400000).toISOString().slice(0, 10)
    : genDate(r)
  if (Number.isNaN(Date.parse(`${req.to}T00:00:00Z`))) req.to = genDate(r)
  set('accountIds', r.chance(0.5) ? r.pick([[], [1], [2], [1, 2], [7], [1, 7], [3], [1, 5]]) : genIdList(r, [1, 2, 3, 5, 7, 99]))
  set('kinds', genStrList(r, ['zalo_message_phone', 'zalo_message_friend', 'zalo_message_group_member', 'zalo_message_remarketing_customer',
    'zalo_message_friend_recommendation', 'zalo_message_group_realtime']))
  set('campaignIds', r.chance(0.5) ? r.pick([[], [10], [18], [10, 18], [11], [12], [13], [14], [10, 11, 12, 15, 16, 18], [17]]) : genIdList(r, [10, 11, 12, 13, 14, 15, 16, 17, 18]))
  set('results', genStrList(r, ['pending', 'held', 'success', 'no_zalo', 'failed', 'unknown', 'closed']))
  set('codes', genStrList(r, ['Z122', 'UNK01', 'Z216', 'FB02']))
  set('engagements', genStrList(r, ['seen', 'replied', 'friend_accepted', 'friend_rejected', 'none']))
  set('search', genSearch(r))
  set('catalogSearch', r.chance(0.5) ? genSearch(r) : undefined)
  set('requirePhone', r.pick([true, false, 'true', 1, undefined]))
  set('requireUid', r.pick([true, false, 'true', 1, undefined]))
  set('groupBy', r.pick(['data', 'customer', 'customer', 'CUSTOMER', null, undefined]))
  if (req.groupBy === 'customer' && r.chance(0.7)) req.accountIds = [r.pick([1, 2, 7])]
  // Boundary values come from the contract constants (GEN_LIMITS); the model below keeps its own literals (V786 SQL bounds).
  set('minDaysSinceLast', r.pick([undefined, null, '', 0, 3, GEN_LIMITS.maxDays, GEN_LIMITS.maxDays + 1, -1, 1.5, '7', '  ', false, true, [], [2], 1e20, String(GEN_LIMITS.maxDays)]))
  set('maxSends', r.pick([undefined, null, '', 0, 2, GEN_LIMITS.maxSends, GEN_LIMITS.maxSends + 1, -1, '5', false, [], true, String(GEN_LIMITS.maxSends)]))
  set('friend', r.pick([undefined, null, 'yes', 'no', 'YES', true]))
  set('cursor', genCursor(r, realCursors))
  set('limit', r.pick([undefined, 20, 200, 500, 19, 501, 0, -5, '100', 50.5, NaN, 1e9, '  ', true]))
  if (r.chance(0.1)) Object.assign(req, { p_staff_id: 999, staffId: 999, organizationId: 999, p_organization_id: 999, extra: 'x'.repeat(100) })
  if (r.chance(0.03)) Object.defineProperty(req, 'toJSON', { value: () => ({}), enumerable: false })
  return req
}

// ---------------------------------------------------------------------------------------------------------------------
// Invariants of a normalized request (what the DB function V786 needs, read from the migration)
function requestProblems(C, q) {
  const p = []
  const posInt = n => Number.isSafeInteger(n) && n > 0
  if (!['catalog', 'summary', 'page', 'ids'].includes(q.mode)) p.push('mode')
  for (const k of ['from', 'to']) if (!/^\d{4}-\d{2}-\d{2}$/.test(q[k])) p.push(`${k}_format`)
  const span = (Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`)) / 86400000
  if (!(span >= 0 && span <= 119)) p.push('span')
  for (const k of ['accountIds', 'campaignIds']) {
    if (!Array.isArray(q[k]) || !q[k].every(posInt)) p.push(`${k}_type`)
    else if (new Set(q[k]).size !== q[k].length) p.push(`${k}_dup`)
  }
  if (q.campaignIds.length > C.CAMPAIGN_HISTORY_MAX_CAMPAIGNS) p.push('campaignIds_len')
  if (!q.kinds.length || !q.kinds.every(k => C.CAMPAIGN_HISTORY_KINDS.includes(k))) p.push('kinds')
  if (!q.results.every(k => C.CAMPAIGN_HISTORY_RESULTS.includes(k))) p.push('results')
  if (!q.engagements.every(k => C.CAMPAIGN_HISTORY_ENGAGEMENTS.includes(k))) p.push('engagements')
  if (!q.codes.every(c => /^[A-Z]{1,5}[0-9]{2,3}$/.test(c)) || q.codes.length > 100) p.push('codes')
  for (const k of ['search', 'catalogSearch']) {
    if (typeof q[k] !== 'string' || Array.from(q[k]).length > 100 || q[k] !== q[k].trim()) p.push(`${k}_shape`)
    if (typeof q[k] === 'string' && /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(q[k])) p.push(`${k}_control`)
    if (typeof q[k] === 'string' && q[k].includes('\u0000')) p.push(`${k}_nul`)
    if (typeof q[k] === 'string' && /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(q[k])) p.push(`${k}_lone_surrogate`)
  }
  if (typeof q.requirePhone !== 'boolean' || typeof q.requireUid !== 'boolean') p.push('bools')
  if (q.groupBy !== 'data' && q.groupBy !== 'customer') p.push('groupBy')
  if (q.groupBy === 'customer' && q.accountIds.length !== 1) p.push('customer_needs_one_account')
  const nn = (v, max) => v === null || (Number.isInteger(v) && v >= 0 && v <= max)
  if (!nn(q.minDaysSinceLast, 3650) || !nn(q.maxSends, 10000)) p.push('customer_numbers')
  if (q.groupBy === 'data' && (q.minDaysSinceLast !== null || q.maxSends !== null || q.friend !== null)) p.push('customer_filters_in_data_view')
  if (q.friend !== null && q.friend !== 'yes' && q.friend !== 'no') p.push('friend')
  if (q.mode === 'ids' ? q.limit !== 10000 : !(Number.isInteger(q.limit) && q.limit >= 20 && q.limit <= 500)) p.push('limit')
  if (q.cursor !== null) {
    if (q.mode !== 'page') p.push('cursor_outside_page')
    if (typeof q.cursor !== 'string') p.push('cursor_type')
    else if (q.groupBy === 'customer' ? !/^(0|[1-9][0-9]{0,6})$/.test(q.cursor) : !/^[1-9][0-9]{0,17}:[1-9][0-9]{0,17}$/.test(q.cursor)) p.push('cursor_format')
  }
  if (q.accountIds.length > 500) p.push('accountIds_len500')
  // Payload sent to the DB: no NUL, every string well formed (jsonb text cannot hold either).
  const payload = JSON.stringify(C.campaignHistoryRpcPayload(q))
  if (payload.includes('\\u0000')) p.push('payload_nul')
  const strings = []
  const walk = v => { if (typeof v === 'string') strings.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk) }
  walk(C.campaignHistoryRpcPayload(q))
  if (!strings.every(x => x.isWellFormed())) p.push('payload_not_well_formed')
  return p
}

class ModelReject extends Error { constructor(code) { super(code); this.code = code } }
const reject = code => { throw new ModelReject(code) }

/** Strict reading of the ids contract: missing = []; any element that is not a safe positive integer or a canonical decimal string
 * rejects the whole request (dropping it would silently widen the read); de-duplicated, order kept. */
function strictIds(xs, max, overCode) {
  if (xs === undefined || xs === null) return []
  if (!Array.isArray(xs)) reject('campaign_history_request')
  const out = []
  for (const x of xs) {
    let n
    if (typeof x === 'number' && Number.isSafeInteger(x) && x > 0) n = x
    else if (typeof x === 'string' && /^[1-9][0-9]{0,15}$/.test(x) && Number.isSafeInteger(Number(x))) n = Number(x)
    else reject('campaign_history_request')
    if (!out.includes(n)) out.push(n)
  }
  if (out.length > max) return overCode ? reject(overCode) : out.slice(0, max)
  return out
}

/** Real calendar day yyyy-mm-dd, year 0001..9999. */
function modelDate(s) {
  if (typeof s !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1 || mo < 1 || mo > 12 || d < 1) return false
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]
  return d <= dim
}

/** Text fields: lone surrogates dropped, controls / line separators → space, trimmed, 100 code points. */
function modelText(v) {
  if (typeof v !== 'string') return ''
  const parts = []
  for (const ch of Array.from(v)) {
    if (/^\p{Cs}$/u.test(ch)) continue
    parts.push(/^[\u0000-\u001f\u007f\u0085\u2028\u2029]$/.test(ch) ? ' ' : ch)
  }
  return Array.from(parts.join('').trim()).slice(0, 100).join('').trim()
}

// Set from the loaded contract in run(); defaults equal V786 so genRequest works before the contract is loaded.
const GEN_LIMITS = { maxDays: 3650, maxSends: 10000 }

function modelCustomerNumber(v, max) {
  if (v === null || v === undefined) return null
  if (typeof v === 'string') {
    if (v.trim() === '') return null
    if (/^[0-9]{1,4}$/.test(v) && Number(v) <= max) return Number(v)
    return reject('campaign_history_request')
  }
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max) return v
  return reject('campaign_history_request')
}

/** Independent model of normalizeCampaignHistoryRequest (plan D). Returns the expected request or { reject: code }. */
function modelNormalize(C, raw) {
  try {
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
    if (!['catalog', 'summary', 'page', 'ids'].includes(r.mode)) reject('campaign_history_mode')
    if (!modelDate(r.from) || !modelDate(r.to)) reject('campaign_history_dates')
    const span = Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86400000)
    if (!(span >= 0 && span <= 119)) reject('campaign_history_dates')
    const accountIds = strictIds(r.accountIds, 500)
    const campaignIds = strictIds(r.campaignIds, 200, 'campaign_history_campaigns')
    const groupBy = r.groupBy === 'customer' ? 'customer' : 'data'
    if (groupBy === 'customer' && accountIds.length !== 1) reject('campaign_history_customer_account')
    let limit = 200
    if (r.mode === 'ids') limit = 10000
    else if (typeof r.limit === 'number' && Number.isSafeInteger(r.limit)) limit = Math.min(500, Math.max(20, r.limit))
    else if (typeof r.limit === 'string' && /^[0-9]{1,3}$/.test(r.limit)) limit = Math.min(500, Math.max(20, Number(r.limit)))
    let cursor = null
    if (r.mode === 'page' && !(r.cursor === null || r.cursor === undefined || r.cursor === '')) {
      const re = groupBy === 'customer' ? /^(0|[1-9][0-9]{0,6})$/ : /^[1-9][0-9]{0,17}:[1-9][0-9]{0,17}$/
      if (typeof r.cursor !== 'string' || !re.test(r.cursor)) reject('campaign_history_cursor')
      cursor = r.cursor
    }
    const sel = (xs, allowed) => (Array.isArray(xs) ? allowed.filter(a => xs.includes(a)) : [])
    const kinds = sel(r.kinds, C.CAMPAIGN_HISTORY_KINDS)
    const codes = Array.isArray(r.codes) ? [...new Set(r.codes.filter(x => typeof x === 'string' && /^[A-Z]{1,5}[0-9]{2,3}$/.test(x)))].slice(0, 100) : []
    const minDaysSinceLast = groupBy === 'customer' ? modelCustomerNumber(r.minDaysSinceLast, 3650) : null
    const maxSends = groupBy === 'customer' ? modelCustomerNumber(r.maxSends, 10000) : null
    return {
      mode: r.mode, accountIds, kinds: kinds.length ? kinds : [...C.CAMPAIGN_HISTORY_KINDS], from: r.from, to: r.to, campaignIds,
      results: sel(r.results, C.CAMPAIGN_HISTORY_RESULTS), codes, engagements: sel(r.engagements, C.CAMPAIGN_HISTORY_ENGAGEMENTS),
      search: modelText(r.search), requirePhone: r.requirePhone === true, requireUid: r.requireUid === true, groupBy, minDaysSinceLast, maxSends,
      friend: groupBy === 'customer' && (r.friend === 'yes' || r.friend === 'no') ? r.friend : null, cursor, limit, catalogSearch: modelText(r.catalogSearch),
    }
  } catch (error) {
    if (error instanceof ModelReject) return { reject: error.code }
    throw error
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Phone strings
function genPhone(r) {
  const mobilePrefix = r.pick(['3', '5', '7', '8', '9'])
  const body = mobilePrefix + r.digits(8)
  const sep = () => r.pick(['', ' ', '.', '-', ' ', '​', ' - '])
  const grouped = s => s.replace(/(\d{3,4})(?=\d)/g, `$1${sep()}`)
  const forms = [
    () => '0' + body,
    () => '+84' + body,
    () => '84' + body,
    () => '0084' + body,
    () => '+84 ' + grouped(body),
    () => '(+84) ' + grouped(body),
    () => grouped('0' + body),
    () => body, // missing leading 0 (Excel)
    () => '01' + r.pick(['62', '63', '64', '65', '66', '67', '68', '69', '20', '21', '22', '26', '28', '23', '24', '25', '27', '29', '86', '88', '99']) + r.digits(7), // old 11-digit
    () => '02' + r.digits(9), // landline 11 digits
    () => '02' + r.digits(8),
    () => '0' + r.pick(['1', '2', '4', '6']) + r.digits(8),
    () => r.digits(r.int(1, 14)),
    () => '0' + body + ' / 0' + mobilePrefix + r.digits(8),
    () => '0' + body.slice(0, 4) + '+' + body.slice(4),
    () => '０' + '９' + r.digits(8),
    () => 'Tel: 0' + body,
    () => '0' + body + 'abc',
    () => '+' + '0' + body,
    () => '+840' + body,
    () => '840' + body,
    () => '++84' + body,
    () => '',
    () => '   ',
    () => '84' + r.digits(9),
    () => '0' + body + r.digits(1),
  ]
  return r.pick(forms)()
}

// ---------------------------------------------------------------------------------------------------------------------
// planCampaignHistoryAdd independent model
// UID key: whitespace / zero-width / separators removed, one trailing "_0" dropped, 5–30 digits; else ''.
const UID_STRIP = /[\s\u001c-\u001f\u0085\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]/g
function modelUidKey(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  const s = String(v).replace(UID_STRIP, '')
  const t = s.endsWith('_0') ? s.slice(0, -2) : s
  return /^[0-9]{5,30}$/.test(t) ? t : ''
}

function modelPlan(C, target, picked, accounts, existing, dropUnknown, formPhone) {
  const byPhone = target === 'zalo_message_phone'
  const havePhones = new Set([...existing.phones].map(formPhone).filter(Boolean))
  const haveUids = new Set([...existing.uids].map(modelUidKey).filter(Boolean))
  const one = accounts.length === 1 ? accounts[0] : null
  const seen = new Set()
  const rows = []
  const c = { missing: 0, duplicates: 0, existing: 0, unknown: 0, otherAccount: 0, withUid: 0, phoneOnly: 0 }
  for (const p of picked) {
    if (p.result === 'unknown') { c.unknown++; if (dropUnknown) continue }
    const phone = formPhone(p.phone)
    const uid = modelUidKey(p.uid)
    const key = byPhone ? phone : uid
    if (!key) { c.missing++; continue }
    if (!byPhone && (one === null || p.accountId !== one)) { c.otherAccount++; continue }
    if (seen.has(key)) { c.duplicates++; continue }
    seen.add(key)
    if ((byPhone ? havePhones : haveUids).has(key)) { c.existing++; continue }
    const keptUid = byPhone && one !== null && p.accountId !== one ? '' : uid
    rows.push({ name: String(p.name ?? '').trim(), phone, uid: keptUid, sourceAccountId: p.accountId })
  }
  const kept = rows.slice(0, C.CAMPAIGN_HISTORY_MAX_ROWS)
  if (byPhone && one !== null) for (const row of kept) { if (row.uid) c.withUid++; else c.phoneOnly++ }
  return { rows, kept, ...c }
}

function genPick(r, uidPool, phonePool) {
  const result = r.chance(0.95) ? r.pick(['pending', 'held', 'success', 'no_zalo', 'failed', 'unknown', 'closed']) : r.pick(['bad', undefined, null])
  return {
    name: r.pick(['An', ' Bình ', '', null, undefined, 'x'.repeat(300), '​', 12]),
    phone: r.chance(0.8) ? r.pick(phonePool) : r.pick([null, undefined, '', 'abc']),
    uid: r.chance(0.75) ? r.pick(uidPool) : r.pick([null, undefined, '', '   ', '\t', '​', 123, 4213006823217895, '1234', 'U1', '42 13 00 68 23']),
    accountId: r.chance(0.9) ? r.pick([1, 2, 3]) : r.pick([NaN, '1', 0, null, undefined]),
    result,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
async function run(r, F, opts) {
  const C = await loadContract()
  const stats = {}
  const inc = k => { stats[k] = (stats[k] || 0) + 1 }
  if (C.CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS !== undefined) {
    GEN_LIMITS.maxDays = C.CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS
    GEN_LIMITS.maxSends = C.CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS
    // The contract constants must equal what V786 SQL enforces (stated independently here).
    if (GEN_LIMITS.maxDays !== 3650 || GEN_LIMITS.maxSends !== 10000 || C.CAMPAIGN_HISTORY_MAX_SEARCH !== 100) {
      F.add('contract.limits', 'customer / search limits in the contract differ from the V786 SQL bounds', { maxDays: GEN_LIMITS.maxDays, maxSends: GEN_LIMITS.maxSends, search: C.CAMPAIGN_HISTORY_MAX_SEARCH })
    }
  }
  // Number boxes of the form: whatever the user types, the value the box produces is null or accepted by the strict model.
  if (typeof C.campaignHistoryNumberInput === 'function') {
    const parts = ['0', '7', '9', '00', '-', '.', ',', 'e', '+', ' ', 'x', 'ngày', '٣', '１', '\u0000', '😀', '99999', '1e400', '3651', '10001']
    for (let i = 0; i < 2000; i++) {
      let text = ''
      for (let k = r.int(0, 10); k > 0; k--) text += r.pick(parts)
      for (const [field, max] of [['minDaysSinceLast', 3650], ['maxSends', 10000]]) {
        const v = C.campaignHistoryNumberInput(text, field === 'minDaysSinceLast' ? C.CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS : C.CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS)
        let modelOk = true
        try { modelCustomerNumber(v, max) } catch { modelOk = false }
        if (!modelOk || (v !== null && typeof v !== 'number')) F.add('number_input.out_of_range', 'campaignHistoryNumberInput produced a value the V786 bounds reject', { text: show(text), field, v: show(v) })
      }
      inc('number_input_checked')
    }
  }

  // ---- 0. Byte parity of the two copies ------------------------------------------------------------------------------
  const webRepo = process.env.WEBAPP_REPO || path.resolve(ROOT, '../akaAgentWebApp')
  const md5 = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex')
  const a = path.join(ROOT, 'src/shared/campaignHistoryData.ts')
  const b = path.join(webRepo, 'packages/control-api/src/campaignHistoryData.ts')
  if (fs.existsSync(b)) {
    if (md5(a) !== md5(b)) F.add('contract.md5', 'akaAgent src/shared/campaignHistoryData.ts differs from WebApp packages/control-api copy', { a: md5(a), b: md5(b) })
    inc('md5_checked')
  }

  // ---- 1. normalizeCampaignHistoryRequest --------------------------------------------------------------------------
  const N = opts.cases ?? 6000
  const accepted = []
  for (let i = 0; i < N; i++) {
    const raw = genRequest(r, [])
    const model = modelNormalize(C, raw)
    let q
    try {
      q = C.normalizeCampaignHistoryRequest(raw)
    } catch (error) {
      if (!(error instanceof C.CampaignHistoryRequestError)) F.add('normalize.throw', 'normalizeCampaignHistoryRequest threw a non-contract error', { raw: show(raw), error: String(error) })
      else {
        inc(`reject:${error.code}`)
        if (model.reject !== error.code) F.add(model.reject ? 'normalize.reject_code' : 'normalize.rejects_valid', 'normalizer rejects differently from the strict model', { raw: show(raw), got: error.code, model: show(model) })
      }
      continue
    }
    inc('accepted')
    if (model.reject) F.add(`normalize.lenient_${model.reject.replace('campaign_history_', '')}`, 'normalizer accepts a request the strict model rejects', { raw: show(raw), out: show(q) })
    else for (const k of Object.keys({ ...model, ...q })) {
      if (show(model[k]) !== show(q[k])) F.add(`normalize.model.${k}`, `normalized "${k}" differs from the strict model`, { in: show(raw && raw[k]), got: show(q[k]), model: show(model[k]) })
    }
    for (const prob of requestProblems(C, q)) F.add(`normalize.invariant.${prob}`, `normalized request breaks invariant "${prob}"`, { raw: show(raw), out: show(q) })
    accepted.push({ raw, q })
  }

  // ---- 1b. Differential: the normalized request against the real V786 function ---------------------------------------
  if (opts.db) {
    const pg = startCluster()
    try {
      pg.psql(path.join(__dirname, 'setup.sql'))
      const client = await pg.client()
      await client.query('SET ROLE service_role')
      const call = async (q) => {
        try {
          const res = await client.query('SELECT public.aka_agent_campaign_history_v1(1, 3, $1::jsonb) AS r', [JSON.stringify(C.campaignHistoryRpcPayload(q))])
          return { ok: true, data: res.rows[0].r }
        } catch (error) {
          return { ok: false, code: error.code, message: String(error.message) }
        }
      }
      const dbCases = accepted.slice(0, opts.dbCases ?? 2500)
      // Bias: also feed requests rebuilt around real data so deeper paths (paging, customer view) are hit.
      for (let i = 0; i < Math.min(800, dbCases.length); i++) {
        const base = { ...dbCases[i].raw }
        Object.assign(base, { from: '2026-11-20', to: '2026-12-10', accountIds: r.pick([[1], [], [1, 2]]), campaignIds: r.pick([[], [18], [10, 18]]) })
        try { dbCases.push({ raw: base, q: C.normalizeCampaignHistoryRequest(base) }) } catch { /* rejected */ }
      }
      let cursorTrips = 0
      for (const { raw, q } of dbCases) {
        const res = await call(q)
        if (!res.ok) {
          const m = /^(campaign_history_[a-z_]+)/.exec(res.message)
          if (m) { inc(`db_reject:${m[1]}`); continue }
          const cause = /json|Unicode/i.test(res.message) ? 'text_field' : q.cursor !== null && /integer|bigint|out of range/i.test(res.message) ? 'cursor' : 'other'
          F.add(`db.internal_error.${res.code}.${cause}`, `normalized request makes V786 fail with a non-contract DB error (Web: 502 campaign_history_failed; Desktop: campaign_history_failed) [cause: ${cause}]`,
            { dbError: `${res.code} ${res.message}`, cursor: q.cursor, search: q.search, catalogSearch: q.catalogSearch, groupBy: q.groupBy, mode: q.mode, raw: show(raw) })
          continue
        }
        inc(`db_ok:${q.mode}${q.groupBy === 'customer' ? ':customer' : ''}`)
        const d = res.data
        if (d === null || typeof d !== 'object') { F.add('db.null_result', 'V786 returned null / non-object for a valid request', { sent: show(q), data: show(d) }); continue }
        // Shape checks per mode
        const need = { catalog: ['accounts', 'campaigns', 'campaignTotal'], summary: ['results', 'codes', 'total', 'campaigns'], page: ['rows'], ids: ['rows', 'truncated'] }[q.mode]
        for (const k of need) if (!(k in d)) F.add(`db.shape.${q.mode}.${k}`, `V786 ${q.mode} response lacks "${k}"`, { sent: show(q), keys: Object.keys(d) })
        if (q.mode === 'summary' && d.results) {
          const sum = Object.values(d.results).reduce((s, x) => s + Number(x), 0)
          if (sum !== Number(d.total)) F.add('db.summary_sum', 'summary results do not add up to total', { sent: show(q), results: d.results, total: d.total })
        }
        if (q.mode === 'page' && Array.isArray(d.rows) && d.rows.length > q.limit) F.add('db.page_over_limit', 'page returned more rows than limit', { sent: show(q), n: d.rows.length })
        // Cursor round-trip: the cursor V786 hands out must be accepted back and must move forward without overlap.
        if (q.mode === 'page' && typeof d.cursor === 'string') {
          cursorTrips++
          const next = { ...raw, cursor: d.cursor }
          let q2
          try { q2 = C.normalizeCampaignHistoryRequest(next) } catch (e) { F.add('cursor.normalize_rejects_own', 'normalizer rejects a cursor produced by V786', { cursor: d.cursor, error: String(e) }); continue }
          if (q2.cursor !== d.cursor) F.add('cursor.normalize_changes', 'normalizer changes a V786 cursor', { cursor: d.cursor, after: q2.cursor })
          const res2 = await call(q2)
          if (!res2.ok) { F.add('cursor.roundtrip_error', 'V786 rejects its own cursor', { sent: show(q2), dbError: res2.message }); continue }
          const k1 = new Set(d.rows.map(x => x.key))
          const overlap = (res2.data.rows || []).filter(x => k1.has(x.key))
          if (overlap.length) F.add('cursor.overlap', 'next page repeats rows of the previous page', { sent: show(q2), overlap: overlap.map(x => x.key) })
        }
        if (q.mode === 'ids' && Array.isArray(d.rows) && d.rows.length > 10000) F.add('db.ids_over', 'ids returned > 10000 rows', { n: d.rows.length })
      }
      stats.cursor_roundtrips = cursorTrips
      // Directed: walk every page with the cursor V786 hands out; the union must equal "ids" (no gap, no repeat, same order).
      for (const groupBy of ['data', 'customer']) {
        for (const limit of [20, 23, 37, 500]) {
          for (const extra of [{}, { results: ['success'] }, { requireUid: true }, { search: '09030000' }, { campaignIds: [10, 18] }]) {
            const base = { from: '2026-11-20', to: '2026-12-10', accountIds: [1], groupBy, limit, ...extra }
            const ids = await call(C.normalizeCampaignHistoryRequest({ ...base, mode: 'ids' }))
            if (!ids.ok) { F.add('walk.ids_error', 'ids mode failed on a valid request', { base, dbError: ids.message }); continue }
            const seen = []
            let cursor = null
            for (let page = 0; page < 200; page++) {
              const res = await call(C.normalizeCampaignHistoryRequest({ ...base, mode: 'page', cursor }))
              if (!res.ok) { F.add('walk.page_error', 'page mode failed while walking cursors', { base, cursor, dbError: res.message }); break }
              seen.push(...res.data.rows.map(x => x.key))
              cursor = res.data.cursor
              if (cursor === null || cursor === undefined) break
            }
            inc('walks')
            const want = ids.data.rows.map(x => x.key)
            if (show(seen) !== show(want)) F.add(`walk.mismatch.${groupBy}`, 'walking all pages does not give the same rows as "ids"', { base, pages: seen.length, ids: want.length, firstDiff: seen.findIndex((k, i) => k !== want[i]) })
            if (groupBy === 'customer' && (ids.data.total ?? null) !== want.length) F.add('walk.customer_total', 'customer view total differs from rows returned by ids', { base, total: ids.data.total, rows: want.length })
          }
        }
      }
      // Directed: hand-made cursors through the normalizer to the DB.
      for (const cursor of ['abc', '1:', '5', '0', '9999999', '18:x', '99999999999999999999:1', '999999999999999999:999999999999999999', '1:1', '2147483648', '1:2:3', ' 18 : 1810 ']) {
        for (const groupBy of ['data', 'customer']) {
          const raw = { mode: 'page', from: '2026-11-20', to: '2026-12-10', accountIds: [1], groupBy, cursor }
          let q
          try { q = C.normalizeCampaignHistoryRequest(raw) } catch (error) {
            if (error.code !== 'campaign_history_cursor') F.add('cursor.reject_code', 'malformed cursor rejected with an unexpected code', { raw: show(raw), code: error.code })
            inc('directed_cursor_rejected')
            continue
          }
          const res = await call(q)
          inc('directed_cursor')
          if (!res.ok && !/^campaign_history_/.test(res.message))
            F.add(`db.cursor_unvalidated.${res.code}`, 'cursor is passed to V786 unvalidated; malformed cursor gives an internal DB error (Web 502 / Desktop "failed") instead of a contract 400', { dbError: `${res.code} ${res.message}`, raw: show(raw) })
        }
      }
      for (const search of ['a\u0000b', 'a'.repeat(99) + '😀', '\uD83D']) {
        const raw = { mode: 'summary', from: '2026-11-20', to: '2026-12-10', search }
        const q = C.normalizeCampaignHistoryRequest(raw)
        const res = await call(q)
        inc('directed_search')
        if (!res.ok && !/^campaign_history_/.test(res.message))
          F.add(`db.search_unsafe.${res.code}`, 'search text that survives normalization makes V786 fail (NUL / lone surrogate cannot be stored in jsonb text)', { dbError: `${res.code} ${res.message}`, sent: show(q.search) })
      }

      // ---- 2. Phone parity with SQL public.normalize_phone ---------------------------------------------------------
      const phones = []
      for (let i = 0; i < (opts.phoneCases ?? 5000); i++) phones.push(genPhone(r))
      const res = await client.query('SELECT x, public.normalize_phone(x) AS n FROM unnest($1::text[]) WITH ORDINALITY u(x, i) ORDER BY i', [phones])
      for (const row of res.rows) {
        const js = C.normalizeCampaignHistoryPhone(row.x)
        inc('phone_cases')
        // The contract follows the form (normalizeVietnamMobilePhone); SQL is compared only when it gives a mobile number.
        if (!MOBILE_RE.test(row.n || '') || js === row.n) continue
        const digits = String(row.x).replace(/\D+/g, '')
        if (digits.length === 10 && /^1[0-9]{2}/.test(digits) && OLD_PREFIX_10.test(`0${digits.slice(0, 3)}`)) { inc('phone_old_prefix_10_whitelisted'); continue }
        const cls = js === '' ? 'js_drops_sql_keeps_mobile' : 'different_number'
        F.add(`phone.parity.${cls}`, `normalizeCampaignHistoryPhone differs from SQL public.normalize_phone where SQL gives a mobile number [${cls}]`, { input: row.x, js, sql: row.n })
      }
      await client.end()
    } finally {
      pg.stop()
    }
  }

  // ---- 2b. Phone: contract copy == form normalizeVietnamMobilePhone (src/shared/phone.ts) ----------------------------
  const P = await bundle(path.join(ROOT, 'src/shared/phone.ts'), 'formPhone')
  const formPhone = P.normalizeVietnamMobilePhone
  {
    const inputs = [...GARBAGE(), 912345678, 1623456789, '1623456789', '０９１２３４５６７８', '84 91 234 5678']
    for (let i = 0; i < (opts.phoneCases ?? 5000); i++) inputs.push(genPhone(r))
    for (const x of inputs) {
      inc('phone_form_cases')
      let js, form
      try { js = C.normalizeCampaignHistoryPhone(x) } catch (error) { F.add('phone.contract_throw', 'normalizeCampaignHistoryPhone threw', { input: show(x), error: String(error) }); continue }
      try { form = formPhone(x) } catch { form = '' }
      if (js !== form) F.add('phone.form_parity', 'normalizeCampaignHistoryPhone differs from the form normalizeVietnamMobilePhone', { input: show(x), js, form })
    }
  }

  // ---- 3. planCampaignHistoryAdd -------------------------------------------------------------------------------------
  const uidBase = Array.from({ length: 40 }, () => r.digits(18))
  const uidPool = [...uidBase, ...uidBase.slice(0, 8).map(u => `${u}_0`), ...uidBase.slice(0, 5).map(u => ` ${u} `), `${uidBase[0]}​`, `${uidBase[1]}\u2060`, 'abc', 'U1', `${uidBase[2]}_0_0`]
  const phonePool = Array.from({ length: 60 }, () => genPhone(r))
  for (let i = 0; i < (opts.planCases ?? 1500); i++) {
    const target = r.pick(['zalo_message_phone', 'zalo_message_friend', 'zalo_message_remarketing_customer'])
    const n = r.chance(0.02) ? r.int(10001, 12500) : r.int(0, 120)
    const picked = []
    if (n > 10000) {
      // many distinct rows to cross the 10000 cap
      for (let k = 0; k < n; k++) picked.push({ name: 'N' + k, phone: '09' + String(10000000 + k).padStart(8, '0'), uid: `1${String(k).padStart(17, '0')}`, accountId: r.pick([1, 2]), result: 'success' })
    } else for (let k = 0; k < n; k++) picked.push(genPick(r, uidPool, phonePool))
    const accounts = r.pick([[], [1], [2], [1, 2], [3, 1]])
    const existing = {
      // Raw form values: the plan normalizes them itself.
      phones: r.shuffle(phonePool).slice(0, r.int(0, 10)),
      uids: r.shuffle(uidPool).slice(0, r.int(0, 10)),
    }
    const dropUnknown = r.chance(0.3)
    let plan
    try {
      plan = C.planCampaignHistoryAdd(target, picked, accounts, existing, { dropUnknown })
    } catch (error) {
      F.add('plan.throw', 'planCampaignHistoryAdd threw', { target, error: String(error) })
      continue
    }
    inc(`plan:${target}`)
    const m = modelPlan(C, target, picked, accounts, existing, dropUnknown, formPhone)
    const over = m.rows.length > C.CAMPAIGN_HISTORY_MAX_ROWS
    const expRows = m.kept
    if (show(expRows) !== show(plan.rows)) F.add('plan.rows_model', 'plan rows differ from the independent model', { target, accounts, firstDiff: plan.rows.findIndex((x, i) => show(x) !== show(expRows[i])) })
    for (const k of ['missing', 'duplicates', 'existing', 'unknown', 'otherAccount', 'withUid', 'phoneOnly']) if (m[k] !== plan[k]) F.add(`plan.count.${k}`, `plan count ${k} differs from model`, { target, model: m[k], plan: plan[k] })
    if (plan.overLimit !== over) F.add('plan.overLimit', 'overLimit flag wrong', { n: m.rows.length })
    if (plan.rows.length > C.CAMPAIGN_HISTORY_MAX_ROWS) F.add('plan.cap', 'plan exceeds 10000 rows', { n: plan.rows.length })
    const keyOf = row => (target === 'zalo_message_phone' ? row.phone : row.uid)
    const keys = plan.rows.map(keyOf)
    if (new Set(keys).size !== keys.length) F.add('plan.dup', 'plan contains duplicate keys', { target })
    const exist = new Set(target === 'zalo_message_phone' ? existing.phones.map(formPhone) : existing.uids.map(modelUidKey))
    if (keys.some(k => exist.has(k))) F.add('plan.existing', 'plan re-adds a row already in the campaign', { target })
    const counted = plan.missing + plan.duplicates + plan.existing + plan.otherAccount + (dropUnknown ? plan.unknown : 0) + m.rows.length
    if (counted !== plan.selected) F.add('plan.accounting', 'selected != missing+duplicates+existing+dropped+added', { target, counted, selected: plan.selected })
    if (target === 'zalo_message_phone' && accounts.length === 1) {
      if (plan.withUid + plan.phoneOnly !== plan.rows.length)
        F.add('plan.confirm_counts_over_limit', 'confirm counts "N dòng thêm tên + SĐT + UID" / "N dòng thêm tên + SĐT" are counted before the 10000 truncation, so they add up to more than the rows actually added', { withUid: plan.withUid, phoneOnly: plan.phoneOnly, added: plan.rows.length, overLimit: plan.overLimit })
      for (const row of plan.rows) if (row.uid && row.sourceAccountId !== accounts[0]) F.add('plan.uid_other_account', 'phone campaign keeps a UID of another account', { row: show(row), accounts })
    }
    if (target === 'zalo_message_phone' && accounts.length !== 1) {
      for (const row of plan.rows) {
        for (const assigned of [...accounts, null, 0]) {
          const u = C.campaignHistoryUidForAccount(row, assigned)
          const expect = row.uid && row.sourceAccountId && assigned && row.sourceAccountId === assigned ? row.uid : ''
          if (u !== expect) F.add('uidForAccount.model', 'campaignHistoryUidForAccount differs from model', { row: show(row), assigned, got: u })
        }
      }
    }
    if (target !== 'zalo_message_phone') {
      if (accounts.length === 1) for (const row of plan.rows) if (row.sourceAccountId !== accounts[0])
        F.add(`plan.${target}.foreign_uid_kept`, `UID-target plan (${target}) keeps rows whose source account differs from the campaign account (relies only on DB filter + V679 at save)`, { row: show(row), accounts })
      if (plan.rows.some(x => x.uid !== modelUidKey(x.uid))) F.add('plan.uid_not_canonical', 'UID-target plan emits a UID that is not in canonical form', { target })
      const stripped = plan.rows.map(x => String(x.uid).replace(/_0$/, ''))
      if (new Set(stripped).size !== stripped.length) F.add('plan.uid_suffix_dup', 'UID dedupe treats "<uid>" and "<uid>_0" (same Zalo user) as different rows', { target })
      if (plan.rows.some(x => /[​‌‍﻿]/.test(x.uid))) F.add('plan.uid_zero_width', 'UID with zero-width characters counts as a valid UID (trim() does not strip U+200B)', { target })
      if (plan.rows.some(x => !/^\d+(_0)?$/.test(x.uid))) F.add('plan.uid_not_numeric', 'UID-target plan accepts non-numeric UID strings', { target, sample: plan.rows.find(x => !/^\d+(_0)?$/.test(x.uid)).uid })
    }
  }
  // Directed: existing form data in other-but-equivalent phone formats (doc: dedupe by normalize_phone).
  {
    const pairs = [['0912345678', '912345678'], ['0332345678', '01632345678'], ['0912345678', '0084912345678']]
    for (const [picked, existing] of pairs) {
      const plan = C.planCampaignHistoryAdd('zalo_message_phone', [{ name: 'x', phone: picked, uid: '', accountId: 1, result: 'success' }], [1],
        { phones: [existing], uids: [] })
      if (plan.rows.length === 1) F.add('plan.existing_format', 'existing form row in an equivalent phone format (normalize_phone would map both to the same number) is not detected; duplicate added', { picked, existing, jsExisting: C.normalizeCampaignHistoryPhone(existing) })
    }
    // Raw existing UIDs in other spellings ("_0", spaces, number) are detected.
    for (const [picked, existing] of [['4213006823217895530', '4213006823217895530_0'], ['4213006823217895530_0', ' 4213006823217895530 '], ['4213006823217895', 4213006823217895]]) {
      const plan = C.planCampaignHistoryAdd('zalo_message_friend', [{ name: 'x', phone: '', uid: picked, accountId: 1, result: 'success' }], [1], { phones: [], uids: [existing] })
      if (plan.rows.length !== 0 || plan.existing !== 1) F.add('plan.existing_uid_format', 'existing form UID in another spelling is not detected', { picked, existing: show(existing) })
    }
  }

  // ---- 4. campaignHistoryOpenConfig ----------------------------------------------------------------------------------
  for (let i = 0; i < 600; i++) {
    const target = r.pick(['zalo_message_phone', 'zalo_message_friend', 'zalo_message_remarketing_customer'])
    const accountId = r.pick([null, 1, 7, 0, -1, NaN, 2 ** 53 + 2, 1.5])
    const now = new Date(Date.UTC(r.int(2025, 2027), r.int(0, 11), r.int(1, 28), r.int(0, 23), r.int(0, 59)))
    const cfg = C.campaignHistoryOpenConfig(target, accountId, now)
    inc('openConfig')
    const valid = typeof accountId === 'number' && Number.isSafeInteger(accountId) && accountId > 0
    const wantNeeds = target !== 'zalo_message_phone' && !valid
    if (cfg.needsAccount !== wantNeeds) F.add('openConfig.needsAccount', 'needsAccount wrong (friend / remarketing without a valid account must ask for one)', { target, accountId: show(accountId), needsAccount: cfg.needsAccount })
    if (target !== 'zalo_message_phone' && cfg.lockedAccountId !== (valid ? accountId : null)) F.add('openConfig.lockedAccountId', 'lockedAccountId wrong', { target, accountId: show(accountId), locked: cfg.lockedAccountId })
    const q = cfg.initial
    if (q.results.some(x => cfg.disabledResults.includes(x))) F.add('openConfig.disabled_ticked', 'initial results include a disabled result', { target })
    if (cfg.lockRequireUid && !q.requireUid) F.add('openConfig.uid', 'locked requireUid but initial false', { target })
    if (cfg.lockRequirePhone && !q.requirePhone) F.add('openConfig.phone', 'locked requirePhone but initial false', { target })
    if (target === 'zalo_message_friend' && show(q.kinds) !== show(['zalo_message_friend'])) F.add('openConfig.friend_kinds', 'friend target must lock kinds to friend campaigns', { kinds: q.kinds })
    if (target === 'zalo_message_remarketing_customer' && show(q.results) !== show(['success', 'failed', 'unknown'])) F.add('openConfig.remarketing_results', 'remarketing initial results differ from decision 9', { results: q.results })
    if (target !== 'zalo_message_remarketing_customer' && q.results.includes('no_zalo')) F.add('openConfig.no_zalo', 'no_zalo ticked by default (decision 5)', { target })
    const today = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10)
    if (q.to !== today) F.add('openConfig.today', 'initial.to is not today (VN)', { now: now.toISOString(), to: q.to })
    if (cfg.lockedAccountId !== null && target !== 'zalo_message_phone' && show(q.accountIds) !== show([cfg.lockedAccountId]))
      F.add('openConfig.lock_mismatch', 'lockedAccountId set but initial.accountIds does not contain it', { accountId, accountIds: q.accountIds })
    if (cfg.needsAccount) {
      if (q.accountIds.length) F.add('openConfig.needs_but_accounts', 'needsAccount config still carries accountIds', { target, accountIds: q.accountIds })
      continue // the form only shows "Chọn một tài khoản…" and reads nothing
    }
    try {
      const n = C.normalizeCampaignHistoryRequest({ ...q, mode: 'page' })
      if (target !== 'zalo_message_phone' && n.accountIds.length !== 1)
        F.add('openConfig.unlocked_account', `${target} opened with accountId=${show(accountId)} normalizes to accountIds=${show(n.accountIds)} (reads every account; friend/remarketing must be one account)`, { target, accountId, lockedAccountId: cfg.lockedAccountId, normalized: n.accountIds })
    } catch (error) {
      F.add(`openConfig.normalize_rejects.${error.code || 'x'}`, 'the initial query of the open config is rejected by the normalizer', { target, accountId: show(accountId), code: error.code })
    }
  }
  return stats
}

module.exports = { run }
