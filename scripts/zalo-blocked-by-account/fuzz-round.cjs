#!/usr/bin/env node
// Một vòng kiểm thử lặp cho "Không gửi tin đến Zalo đã bị tài khoản chặn" (V729; docs/ZALO_BLOCKED_BY_ACCOUNT_EXCLUSION_PLAN.md mục 11).
// Mỗi vòng: thế giới mới (mẫu dữ liệu thật lấy ngẫu nhiên + dữ liệu tự sinh + dữ liệu cố tình sai lệch), chạy mọi lớp trên PostgreSQL
// cục bộ cùng locale với production, so với mô hình độc lập (fuzz/model.cjs). Lỗi in ra kèm mẫu; mã thoát 1 khi có lỗi.
//   PG_MODULE_DIR=<có node_modules/pg> WEBAPP_REPO=../akaAgentWebApp LC_ALL=C \
//     node scripts/zalo-blocked-by-account/fuzz-round.cjs --seed 1 [--real <thư mục mẫu thật ngoài repo>] [--cases 1500]
// Cần locale en_US.UTF-8 trên máy (localedef -i en_US -f UTF-8 en_US.UTF-8): production dùng locale này, \s của regex phụ thuộc nó.
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { build } = require('esbuild')
const { World, ModelError, norm, PROD_SPACE_CODEPOINTS } = require('./fuzz/model.cjs')
const { rng, synthWorld, realWorld, uidVariant, JUNK_UIDS } = require('./fuzz/gen.cjs')

process.env.PG_LOCALE = process.env.PG_LOCALE || 'en_US.UTF-8'
const { startCluster, ROOT } = require('../zalo-uid-account-guard/pgcluster.cjs')

const args = process.argv.slice(2)
const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def }
const SEED = Number(arg('--seed', '1'))
const REAL = arg('--real', process.env.BLOCKED_REAL_POOL || '')
const CASES = Number(arg('--cases', '1500'))
const WEBAPP = path.resolve(process.env.WEBAPP_REPO || path.join(ROOT, '../akaAgentWebApp'))
const r = rng(SEED)

const findings = []
const counts = {}
function finding(area, message, sample) {
  findings.push({ area, message, sample })
  if (findings.filter(f => f.area === area && f.message === message).length <= 3) {
    console.error(`LỖI [${area}] ${message}${sample === undefined ? '' : `\n   ${JSON.stringify(sample).slice(0, 900)}`}`)
  }
}
const tick = key => { counts[key] = (counts[key] || 0) + 1 }
const setEq = (a, b) => { const x = new Set(a); const y = new Set(b); return x.size === y.size && [...x].every(v => y.has(v)) }

async function bundle(entries, outName, plugins = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blocked-fuzz-'))
  const outfile = path.join(dir, `${outName}.cjs`)
  await build({ stdin: { contents: entries, resolveDir: ROOT, loader: 'ts' }, outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node20',
    logLevel: 'error', plugins })
  const mod = require(outfile)
  return mod
}

// ------------------------------------------------------------------------------------------- ô báo trước khi chia data (Web / iOS / Desktop)
// Số dòng ô báo sẽ bỏ ở từng tài khoản phải bằng số dòng thật sự bị bỏ lúc lưu. Web / iOS: ô dùng campaignInputsForSave như trang
// (CampaignFormPage blockedRowUids / iOS blockedUids), lưu đi qua createCampaign thật của control-client (chia dòng i về tài khoản i % n),
// API bỏ người bị chặn bằng removeBlockedRows. Desktop: ô dùng blockedOptionUids (CampaignFormModal / CampaignAgentFormModal), lưu như
// normalizeCampaignInputDataForSave + dedupeCampaignDataForSplit + splitCampaignDataAcrossAccounts. rowsFor chép từ CampaignBlockedTargetsOption.
function previewRowsFor(uids, accountIds, split, accountId) {
  const index = accountIds.indexOf(accountId)
  const rows = uids.map(uid => ({ uid }))
  return split && accountIds.length > 1 && index >= 0 ? rows.filter((_, i) => i % accountIds.length === index) : rows
}
async function partSplit(m, n) {
  const ACTIONS = m.web.BLOCKED_TARGETS_ACTIONS
  for (let k = 0; k < n; k++) {
    const actionCode = r.pick(ACTIONS)
    const pool = Array.from({ length: r.int(1, 40) }, () => String(r.int(1, 9)) + Array.from({ length: r.int(15, 18) }, () => r.int(0, 9)).join(''))
    const rowCount = r.int(0, 120)
    const rows = Array.from({ length: rowCount }, () => {
      const t = r.next()
      const uid = t < 0.75 ? uidVariant(r, r.pick(pool), 0.4) : t < 0.85 ? r.pick(JUNK_UIDS) : t < 0.9 ? r.pick(['uid', 'UID', ' Zalo ', 'link', null, undefined])
        : r.pick(pool) + r.pick(['/', '//', ' / '])
      return { uid, name: r.pick(['', 'A', 'Khách ' + r.int(1, 99)]), phone: r.chance(0.2) ? '09' + r.int(10000000, 99999999) : '' }
    })
    const accountIds = Array.from({ length: r.int(1, 5) }, (_, i) => 700000 + i * 7 + r.int(0, 3))
    const uniqueAccounts = [...new Set(accountIds)]
    if (uniqueAccounts.length !== accountIds.length) continue
    const blockedBy = new Map(accountIds.map(id => [id, pool.filter(() => r.chance(0.3)).map(u => uidVariant(r, u, 0.5))]))
    const split = r.chance(0.7)

    // Web / iOS: ô báo trước.
    const splitsInputs = split && accountIds.length > 1
    const savedRows = m.core.campaignInputsForSave(actionCode, rows, { enabled: splitsInputs, accountCount: accountIds.length }).rows
    const webUids = (splitsInputs ? savedRows : m.core.filterCampaignInputsForSave(actionCode, rows)).map(row => row.uid ?? null)
    const preview = new Map(accountIds.map(id => [id, m.web.countBlockedRows(previewRowsFor(webUids, accountIds, splitsInputs, id), blockedBy.get(id))]))
    const oldPreview = new Map(accountIds.map(id => [id, m.web.countBlockedRows(previewRowsFor(rows.map(row => row.uid ?? null), accountIds, split, id), blockedBy.get(id))]))
    // Lưu thật: createCampaign của control-client với transport giả làm như API (bỏ người bị chặn).
    const removedBy = new Map(accountIds.map(id => [id, 0]))
    const campaignAccount = new Map()
    let nextId = 1
    const client = m.client.createControlClient({
      baseUrl: 'http://localhost', randomUUID: () => `k${nextId++}`, authenticatedFetch: async () => { throw new Error('không dùng') },
      transport: { request: async (url, opts) => {
        if (url === '/campaigns' && opts?.method === 'POST') {
          const id = nextId++; campaignAccount.set(id, opts.body.accountId)
          return { campaign: { ...opts.body, id, accountId: opts.body.accountId, actionCode, platform: 'zalo', isZaloServer: true, status: 'tạm dừng', createdAt: '2026-12-07T00:00:00Z', updatedAt: '2026-12-07T00:00:00Z' } }
        }
        const hit = /^\/campaigns\/(\d+)\/inputs$/.exec(url)
        if (hit) {
          const accountId = campaignAccount.get(Number(hit[1]))
          const res = m.web.removeBlockedRows(opts.body.items, blockedBy.get(accountId))
          removedBy.set(accountId, removedBy.get(accountId) + res.removed)
          return { inserted: res.kept.length, skippedBlockedCount: res.removed }
        }
        return {}
      } },
    })
    let saveError = null
    try {
      await client.createCampaign({ name: 'thử', actionCode, accountIds, inputs: savedRows, splitDataAcrossAccounts: splitsInputs,
        schedule: { scheduleType: 'daily', schedule: '2026-12-07T08:00:00+07:00' }, content: '', extraSettings: {} })
    } catch (e) { saveError = e }
    if (saveError) {
      // Có người nhận ít hơn số tài khoản thì client từ chối, form cũng chặn trước khi lưu: không phải lỗi của ô.
      if (!(splitsInputs && savedRows.length > 0 && savedRows.length < accountIds.length)) finding('split', `createCampaign lỗi: ${saveError.message}`, { actionCode, rows: rows.length, accounts: accountIds.length })
      tick('split-skip:web'); continue
    }
    for (const id of accountIds) {
      tick('split:web')
      if (preview.get(id) !== removedBy.get(id)) finding('split', 'Web/iOS: ô báo trước khác số dòng bị bỏ lúc lưu', { actionCode, split: splitsInputs, accounts: accountIds.length, account: id, preview: preview.get(id), removed: removedBy.get(id) })
      if (oldPreview.get(id) !== removedBy.get(id)) tick('split-old:web-mismatch')
    }

    // Desktop: ô báo trước (blockedOptionUids) và đường lưu.
    const deskRows = rows.map(d => ({ ...d, uid: String(d.uid ?? '').trim() })).filter(d => d.uid.length > 0)
    const deskUids = (splitsInputs ? m.desk.dedupeCampaignDataForSplit(actionCode, deskRows).rows : deskRows).map(d => d.uid ?? null)
    const deskSaved = splitsInputs ? m.desk.dedupeCampaignDataForSplit(actionCode, deskRows).rows : deskRows
    const chunks = splitsInputs ? m.desk.splitCampaignDataAcrossAccounts(deskSaved, accountIds.length) : accountIds.map(() => deskSaved)
    if (splitsInputs && deskSaved.length > 0 && deskSaved.length < accountIds.length) continue
    accountIds.forEach((id, i) => {
      tick('split:desk')
      const want = m.deskContract.removeBlockedRows(chunks[i], blockedBy.get(id)).removed
      const got = m.deskContract.countBlockedRows(previewRowsFor(deskUids, accountIds, splitsInputs, id), blockedBy.get(id))
      if (got !== want) finding('split', 'Desktop: ô báo trước khác số dòng bị bỏ lúc lưu', { actionCode, split: splitsInputs, accounts: accountIds.length, account: id, preview: got, removed: want })
    })
  }
}

// ---------------------------------------------------------------------------------------------------------------- nạp thế giới vào DB
async function loadWorld(db, w) {
  const q = (sql, rows) => db.query(sql, [JSON.stringify(rows)])
  await q(`INSERT INTO org_staff (id, organization_id, name, is_active, deleted_at)
    SELECT id, organization_id, 'nv', is_active, CASE WHEN deleted THEN now() END FROM jsonb_to_recordset($1::jsonb) x(id bigint, organization_id bigint, is_active boolean, deleted boolean)`,
  [...w.staff].map(([id, s]) => ({ id, ...s })))
  await db.query(`INSERT INTO private.aka_agent_desktop_users SELECT md5(id::text)::uuid, id FROM org_staff`)
  await q(`INSERT INTO zalo_accounts (id, zalo_uid) SELECT id, zalo_uid FROM jsonb_to_recordset($1::jsonb) x(id bigint, zalo_uid text)`,
    [...w.zaloAccounts].map(([id, zalo_uid]) => ({ id, zalo_uid })))
  await q(`INSERT INTO auto_accounts (id, name, flatform_type, is_delete, staff_id, organization_id, zalo_account_id)
    SELECT * FROM jsonb_to_recordset($1::jsonb) x(id bigint, name text, flatform_type text, is_delete boolean, staff_id bigint, organization_id bigint, zalo_account_id bigint)`,
  [...w.accounts].map(([id, a]) => ({ id, ...a })))
  await q(`INSERT INTO chat_zalo_account (id, zalo_id, global_id) SELECT * FROM jsonb_to_recordset($1::jsonb) x(id bigint, zalo_id text, global_id text)`,
    [...w.chatAccounts].map(([id, c]) => ({ id, ...c })))
  await q(`INSERT INTO chat_zalo_account_organization (chat_zalo_account_id, organization_id, auto_account_id)
    SELECT * FROM jsonb_to_recordset($1::jsonb) x(chat_zalo_account_id bigint, organization_id bigint, auto_account_id bigint)`, w.chatLinks)
  for (let i = 0; i < w.zaloUsers.length; i += 20000) {
    await q(`INSERT INTO zalo_users (account_id, zalo_uid, display_name, zalo_name, username, is_blocked, global_id, is_fr, raw_payload)
      SELECT account_id, zalo_uid, display_name, zalo_name, username, is_blocked, global_id, is_fr, coalesce(raw, '{}') FROM jsonb_to_recordset($1::jsonb)
        x(account_id bigint, zalo_uid text, display_name text, zalo_name text, username text, is_blocked integer, global_id text, is_fr integer, raw jsonb)`,
    w.zaloUsers.slice(i, i + 20000))
  }
  await q(`INSERT INTO chat_zalo_account_user (chat_zalo_account_id, zalo_id, global_id, display_name, zalo_name, alias_name, is_blocked)
    SELECT * FROM jsonb_to_recordset($1::jsonb) x(chat_zalo_account_id bigint, zalo_id text, global_id text, display_name text, zalo_name text, alias_name text, is_blocked boolean)`,
  w.chatUsers)
  await q(`INSERT INTO auto_campaigns (id, name, action_id, account_id, status, is_delete, extra_settings, staff_id, organization_id, data_target_source_mode)
    SELECT id, 'cd', action_id, account_id, status, is_delete, extra, staff_id, organization_id, mode FROM jsonb_to_recordset($1::jsonb)
      x(id bigint, action_id text, account_id bigint, status text, is_delete boolean, extra jsonb, staff_id bigint, organization_id bigint, mode text)`,
  [...w.campaigns].map(([id, c]) => ({ id, ...c })))
  for (let i = 0; i < w.inputs.length; i += 20000) {
    await q(`INSERT INTO auto_campaign_input_data (id, campaign_id, name, uid, status, is_delete)
      SELECT id, campaign_id, 'x', uid, status, is_delete FROM jsonb_to_recordset($1::jsonb) x(id bigint, campaign_id bigint, uid text, status text, is_delete boolean)`,
    w.inputs.slice(i, i + 20000))
  }
  await db.query('ANALYZE')
}

async function setSetting(db, w, setting) {
  w.setting = setting
  await db.query(`DELETE FROM auto_system_settings WHERE key = 'campaign.skip_blocked_by_account'`)
  if (setting) await db.query(`INSERT INTO auto_system_settings (key, value, is_active) VALUES ('campaign.skip_blocked_by_account', $1, $2)`, [setting.value, setting.is_active])
}

// ---------------------------------------------------------------------------------------------------------------- so kết quả
function cmpAccount(where, got, want) {
  if (!got || typeof got !== 'object') return finding(where, 'thiếu kết quả tài khoản', { want: want.accountId })
  const bad = []
  if (got.accountId !== want.accountId) bad.push('accountId')
  if (got.accountName !== want.accountName) bad.push('accountName')
  if (got.known !== want.known) bad.push('known')
  if (got.blockedTotal !== want.blockedTotal) bad.push('blockedTotal')
  const wantUids = want.people.map(p => p.uid)
  if (got.blockedUids !== undefined && !setEq(got.blockedUids, wantUids)) bad.push('blockedUids')
  if (!Array.isArray(got.blocked) || !setEq(got.blocked.map(p => p.uid), wantUids)) bad.push('blocked.uid')
  else {
    const byUid = new Map(want.people.map(p => [p.uid, p.names]))
    for (const p of got.blocked) if (!(byUid.get(p.uid) || []).includes(p.name)) { bad.push(`blocked.name:${p.uid}`); break }
  }
  if (bad.length) finding(where, `tài khoản lệch mô hình: ${bad.join(', ')}`, { got: { ...got, blocked: got.blocked?.slice(0, 5) }, want: { ...want, people: want.people.slice(0, 5) } })
}

/** Mô hình của lớp điều phối (dispatch) + kiểm phiên của hàm API Web. */
function modelControl(w, staff, org, payload) {
  const st = w.staff.get(staff)
  if (!st || st.organization_id !== org || st.is_active !== true || st.deleted) throw new ModelError('blocked_no_session')
  return modelDispatch(w, org, staff, payload)
}

const jsonbNumText = n => (Number.isInteger(n) && Math.abs(n) >= 1e21 ? BigInt(n).toString() : String(n))
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const idOk = v => isNum(v) && /^[0-9]{1,18}$/.test(jsonbNumText(v))

function modelDispatch(w, org, staff, payload) {
  const invalid = () => { throw new ModelError('blocked_invalid_payload') }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) invalid()
  const mode = typeof payload.mode === 'string' ? payload.mode : (payload.mode === undefined || payload.mode === null ? null : JSON.stringify(payload.mode))
  const enabled = w.mode() === 'on'
  if (mode === 'campaign' || mode === 'apply') {
    if (!idOk(payload.campaignId)) invalid()
    const id = Number(jsonbNumText(payload.campaignId))
    if (mode === 'campaign') return { kind: 'campaign', result: w.checkCampaign(org, staff, id), enabled }
    return { kind: 'apply', result: w.apply(org, staff, id), enabled }
  }
  if (mode === 'uids') {
    if (!Array.isArray(payload.accountIds) || !Array.isArray(payload.uids)) invalid()
    if (payload.accountIds.some(v => !idOk(v))) invalid()
    if (payload.uids.some(v => !(typeof v === 'string' || isNum(v)))) invalid()
    const uids = payload.uids.map(v => (typeof v === 'string' ? v : jsonbNumText(v)))
    return { kind: 'uids', result: w.checkUids(org, staff, payload.accountIds.map(Number), uids), enabled }
  }
  invalid()
}

const KNOWN_ERRORS = new Set(['blocked_invalid_payload', 'blocked_invalid_accounts', 'blocked_too_many', 'blocked_account_not_found',
  'blocked_campaign_not_found', 'blocked_invalid_scope', 'blocked_no_session'])

function compareResult(where, got, gotErr, want, wantErr) {
  if (wantErr) {
    if (!gotErr) return finding(where, `cần lỗi ${wantErr.message} nhưng DB trả kết quả`, { got: JSON.stringify(got).slice(0, 400) })
    if (gotErr.message !== wantErr.message) return finding(where, `lỗi khác mô hình: DB ${gotErr.message} / mô hình ${wantErr.message}`, {})
    tick(`${where}:err:${wantErr.message}`)
    return
  }
  if (gotErr) return finding(where, `DB lỗi ${gotErr.message} (${gotErr.code}) nhưng mô hình trả kết quả`, { want: JSON.stringify(want).slice(0, 300) })
  if (got.ok !== true) return finding(where, 'thiếu ok: true', got)
  if (got.enabled !== want.enabled) finding(where, `enabled lệch: DB ${got.enabled} / mô hình ${want.enabled}`, {})
  if (want.kind === 'uids') {
    if (got.checked !== want.result.checked) finding(where, `checked lệch: DB ${got.checked} / mô hình ${want.result.checked}`, {})
    const ids = (got.accounts || []).map(a => a.accountId)
    const wantIds = want.result.accounts.map(a => a.accountId)
    if (JSON.stringify(ids) !== JSON.stringify(wantIds)) return finding(where, 'thứ tự / số tài khoản lệch', { ids, wantIds })
    want.result.accounts.forEach((a, i) => cmpAccount(where, got.accounts[i], a))
    tick(`${where}:uids`)
  } else if (want.kind === 'campaign') {
    const m = want.result
    if (got.applies !== m.applies) return finding(where, `applies lệch: DB ${got.applies} / mô hình ${m.applies}`, {})
    if (!m.applies) { tick(`${where}:campaign:not_applies`); return }
    const bad = []
    if (got.campaignId !== m.campaignId) bad.push('campaignId')
    if (got.skipEnabled !== m.skipEnabled) bad.push('skipEnabled')
    if (got.checkedRows !== m.checkedRows) bad.push(`checkedRows ${got.checkedRows}/${m.checkedRows}`)
    if (got.truncated !== m.truncated) bad.push(`truncated ${got.truncated}/${m.truncated}`)
    if (got.blockedRows !== m.ids.length) bad.push(`blockedRows ${got.blockedRows}/${m.ids.length}`)
    if (JSON.stringify(got.blockedInputIds) !== JSON.stringify(m.ids)) bad.push('blockedInputIds')
    if (got.account && got.account.blockedUids !== undefined) bad.push('account còn blockedUids')
    if (bad.length) finding(where, `chiến dịch lệch: ${bad.join(', ')}`, { campaignId: m.campaignId })
    cmpAccount(where, got.account, m.account)
    tick(`${where}:campaign`)
  } else {
    if (got.held !== want.result.held) finding(where, `apply held lệch: DB ${got.held} / mô hình ${want.result.held}`, {})
    if ((got.reason ?? null) !== (want.result.reason ?? null)) finding(where, `apply reason lệch: DB ${got.reason} / mô hình ${want.result.reason}`, {})
    tick(`${where}:apply:${want.result.reason ?? 'held'}`)
  }
}

async function callControl(db, staff, org, payload) {
  try {
    const res = await db.query('SELECT public.aka_agent_control_campaign_blocked_check($1, $2, $3::jsonb) r', [staff, org, JSON.stringify(payload)])
    return { got: res.rows[0].r }
  } catch (e) {
    return { err: e }
  }
}

async function callDesktop(db, staff, payload) {
  await db.query('BEGIN')
  try {
    await db.query('SET LOCAL ROLE aka_agent_desktop')
    await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'aka_agent_desktop', sub: md5uuid(staff) })])
    const res = await db.query('SELECT public.aka_agent_campaign_blocked_check_v1($1::jsonb) r', [JSON.stringify(payload)])
    await db.query('COMMIT')
    return { got: res.rows[0].r }
  } catch (e) {
    await db.query('ROLLBACK')
    return { err: e }
  }
}
const md5uuid = id => { const h = createHash('md5').update(String(id)).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` }

// ---------------------------------------------------------------------------------------------------------------- sinh lời gọi
function randomUidList(w, ctx, accountIds, n) {
  const out = []
  const nickUids = []
  for (const id of accountIds) for (const nid of w.sameNick(id)) for (const z of (w.zuByAccount.get(nid) || [])) nickUids.push(z.zalo_uid)
  for (const id of accountIds) for (const d of (ctx.inputsByAccount.get(id) || [])) if (d.uid) nickUids.push(d.uid)
  for (let i = 0; i < n; i++) {
    if (nickUids.length && r.chance(0.7)) out.push(uidVariant(r, String(norm(r.pick(nickUids)) ?? r.pick(nickUids)), 0.2))
    else if (r.chance(0.5)) out.push(r.pick(JUNK_UIDS))
    else out.push(r.digits(r.pick([16, 18, 19])))
  }
  return out
}

function randomPayload(w, ctx) {
  const k = r.int(0, 99)
  const accountsAll = [...w.accounts.keys()]
  if (k < 45) {
    const own = accountsAll.filter(id => w.accounts.get(id).staff_id === ctx.staff)
    const n = r.int(1, 4)
    const ids = []
    for (let i = 0; i < n; i++) ids.push(own.length && r.chance(0.9) ? r.pick(own) : r.pick(accountsAll))
    if (r.chance(0.05)) ids.push(ids[0])
    const uids = randomUidList(w, ctx, ids, r.chance(0.1) ? 0 : r.int(1, 120))
    return { mode: 'uids', accountIds: ids, uids }
  }
  if (k < 75) return { mode: 'campaign', campaignId: r.chance(0.9) ? r.pick(ctx.staffCampaigns.length ? ctx.staffCampaigns : [...w.campaigns.keys()]) : r.pick([0, 1, 999999999]) }
  if (k < 82) return { mode: 'apply', campaignId: r.chance(0.9) ? r.pick(ctx.staffCampaigns.length ? ctx.staffCampaigns : [...w.campaigns.keys()]) : 424242 }
  // Payload sai / lạ.
  const own = accountsAll.filter(id => w.accounts.get(id).staff_id === ctx.staff)
  const a = own.length ? r.pick(own) : r.pick(accountsAll)
  const bad = [
    null, [], 'uids', 42, {}, { mode: 'UIDS', accountIds: [a], uids: [] }, { mode: ['uids'] }, { mode: 'uids' }, { mode: 'uids', accountIds: a, uids: [] },
    { mode: 'uids', accountIds: [String(a)], uids: [] }, { mode: 'uids', accountIds: [a + 0.5], uids: [] }, { mode: 'uids', accountIds: [-a], uids: [] },
    { mode: 'uids', accountIds: [], uids: ['1'] }, { mode: 'uids', accountIds: Array.from({ length: 51 }, (_, i) => i + 1), uids: [] },
    { mode: 'uids', accountIds: [a], uids: [null] }, { mode: 'uids', accountIds: [a], uids: [['1']] }, { mode: 'uids', accountIds: [a], uids: [{ uid: '1' }] },
    { mode: 'uids', accountIds: [a], uids: [true] }, { mode: 'uids', accountIds: [a], uids: Array.from({ length: 2001 }, (_, i) => String(i)) },
    { mode: 'uids', accountIds: [a], uids: Array.from({ length: 2000 }, (_, i) => `x${i}`) }, { mode: 'uids', accountIds: [a], uids: [1.5, 12345678901234567, 1e21, 0] },
    { mode: 'uids', accountIds: [1e21], uids: [] }, { mode: 'uids', accountIds: [9223372036854775807], uids: [] }, { mode: 'uids', accountIds: [0], uids: [] },
    { mode: 'campaign' }, { mode: 'campaign', campaignId: '5' }, { mode: 'campaign', campaignId: 5.5 }, { mode: 'campaign', campaignId: -1 },
    { mode: 'campaign', campaignId: 1e21 }, { mode: 'campaign', campaignId: null }, { mode: 'apply', campaignId: [1] }, { mode: 'campaign', campaignId: 123456789012345678 },
    { mode: 'uids', accountIds: [a], uids: ['​', ' ', '_0', 'x_0_0', '1_0', '1'] }, { mode: 'uids', accountIds: Array.from({ length: 50 }, () => a), uids: ['1'] },
  ]
  return JSON.parse(JSON.stringify(r.pick(bad) ?? null))
}

// ---------------------------------------------------------------------------------------------------------------- các phần kiểm
async function partNorm(db, js) {
  // Chuẩn hoá Zalo ID: DB (locale production) = mô hình (đo trên production) = JS (normalizeGuardUid dùng chung Web / Desktop).
  const res = await db.query(`SELECT coalesce(json_agg(g ORDER BY g), '[]') r FROM generate_series(1, 1114111) g
     WHERE (g < 55296 OR g > 57343) AND private.aka_agent_uid_guard_norm('1' || chr(g) || '2') IS DISTINCT FROM ('1' || chr(g) || '2')`)
  const dbSet = res.rows[0].r
  if (JSON.stringify(dbSet) !== JSON.stringify(PROD_SPACE_CODEPOINTS)) finding('norm', 'DB cục bộ bỏ khoảng trắng khác production (locale?)', { dbSet })
  const jsSet = []
  for (let g = 1; g <= 0x10ffff; g++) {
    if (g >= 0xd800 && g <= 0xdfff) continue
    const s = `1${String.fromCodePoint(g)}2`
    if (js.normalizeGuardUid(s) !== s) jsSet.push(g)
  }
  const missing = PROD_SPACE_CODEPOINTS.filter(g => !jsSet.includes(g))
  const extra = jsSet.filter(g => !PROD_SPACE_CODEPOINTS.includes(g))
  if (missing.length || extra.length) finding('norm', 'normalizeGuardUid (JS) bỏ khoảng trắng khác production', { missing, extra })
  // Chuỗi ngẫu nhiên: DB một lần = mô hình; JS = mô hình.
  const samples = []
  for (let i = 0; i < 3000; i++) samples.push(uidVariant(r, r.digits(r.int(1, 19)), 0.7))
  samples.push(...JUNK_UIDS, '1_0_0', '_0_0', '1__0', '1_00', '1 _ 0', '1_0\u0085', '\u001c1_0')
  const db1 = (await db.query(`SELECT array_agg(private.aka_agent_uid_guard_norm(x) ORDER BY i) r FROM unnest($1::text[]) WITH ORDINALITY u(x, i)`, [samples])).rows[0].r
  samples.forEach((s, i) => {
    if (db1[i] !== norm(s)) finding('norm', 'DB khác mô hình', { s, db: db1[i], model: norm(s) })
    if ((js.normalizeGuardUid(s) ?? null) !== norm(s)) finding('norm', 'JS khác mô hình', { s, js: js.normalizeGuardUid(s), model: norm(s) })
  })
  tick('norm:samples')
}

async function partDb(db, w, ctxs, label, n) {
  for (let i = 0; i < n; i++) {
    const ctx = r.pick(ctxs)
    const payload = randomPayload(w, ctx)
    let want; let wantErr
    const snapshot = payload && payload.mode === 'apply' ? cloneInputs(w) : null
    try { want = modelControl(w, ctx.staff, ctx.org, payload) } catch (e) { if (e instanceof ModelError) wantErr = e; else throw e }
    const { got, err } = await callControl(db, ctx.staff, ctx.org, payload)
    if (err && !KNOWN_ERRORS.has(err.message)) finding(`db:${label}`, `lỗi lạ: ${err.message} (${err.code})`, { payload: JSON.stringify(payload).slice(0, 300) })
    compareResult(`db:${label}`, got, err, want, wantErr)
    if (err && snapshot) restoreInputs(w, snapshot) // DB lỗi thì không đổi gì; mô hình có thể đã đổi trước khi lỗi
    if (payload && payload.mode === 'apply' && !err) await compareCampaignRows(db, w, payload.campaignId, `db:${label}`)
  }
}

function cloneInputs(w) { return w.inputs.map(d => ({ id: d.id, status: d.status, note: d.note })) }
function restoreInputs(w, snap) { const byId = new Map(snap.map(s => [s.id, s])); for (const d of w.inputs) { const s = byId.get(d.id); d.status = s.status; d.note = s.note } }

async function compareCampaignRows(db, w, campaignId, where) {
  const rows = (await db.query('SELECT id, status, note FROM auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [campaignId])).rows
  const model = w.inputsByCampaign.get(Number(campaignId)) || []
  const byId = new Map(model.map(d => [d.id, d]))
  for (const row of rows) {
    const m = byId.get(Number(row.id))
    if (!m || m.status !== row.status || (m.note ?? null) !== (row.note ?? null)) {
      finding(where, 'dòng data sau apply lệch mô hình', { id: row.id, db: row, model: m })
      break
    }
  }
}

async function partDesktopParity(db, w, ctxs) {
  // Desktop (nhân viên lấy từ phiên) = API Web với đúng (nhân viên, tổ chức của nhân viên). Chỉ chế độ đọc.
  for (let i = 0; i < Math.ceil(CASES / 5); i++) {
    const ctx = r.pick(ctxs)
    let payload = randomPayload(w, ctx)
    if (payload && payload.mode === 'apply') payload = { mode: 'campaign', campaignId: payload.campaignId }
    const st = w.staff.get(ctx.staff)
    const desk = await callDesktop(db, ctx.staff, payload)
    const ctl = await callControl(db, ctx.staff, st.organization_id, payload)
    if (!st.is_active || st.deleted) {
      if (!desk.err || desk.err.message !== 'blocked_no_session') finding('desktop', 'nhân viên nghỉ / đã xoá vẫn gọi được', { staff: ctx.staff })
      continue
    }
    const a = desk.err ? `ERR ${desk.err.message}` : JSON.stringify(desk.got)
    const b = ctl.err ? `ERR ${ctl.err.message}` : JSON.stringify(ctl.got)
    if (a !== b) finding('desktop', 'Desktop khác API Web cùng nhân viên', { payload: JSON.stringify(payload).slice(0, 200), a: a.slice(0, 200), b: b.slice(0, 200) })
    else tick('desktop:parity')
  }
  // Không phiên / phiên giả.
  await db.query('BEGIN')
  await db.query('SET LOCAL ROLE aka_agent_desktop')
  try {
    await db.query(`SELECT set_config('request.jwt.claims', '{"role":"aka_agent_desktop","sub":"not-a-uuid"}', true)`)
    await db.query(`SELECT public.aka_agent_campaign_blocked_check_v1('{"mode":"uids","accountIds":[1],"uids":[]}')`)
    finding('desktop', 'phiên giả vẫn gọi được', {})
  } catch (e) { if (e.message !== 'blocked_no_session') finding('desktop', `phiên giả: lỗi lạ ${e.message}`, {}) }
  await db.query('ROLLBACK')
}

async function partConcurrency(cluster, db, w, ctxs) {
  // Hai lượt apply cùng lúc trên một chiến dịch: tổng số dòng chuyển "tạm dừng" = mô hình, không khoá chéo.
  const cands = [...w.campaigns.keys()].filter(id => { const c = w.campaigns.get(id); return c.status !== 'đang chạy' && c.is_delete !== true })
  const c1 = await cluster.connect(); const c2 = await cluster.connect()
  try {
    for (const id of r.shuffle(cands).slice(0, 6)) {
      const c = w.campaigns.get(id)
      const st = w.staff.get(c.staff_id)
      if (!st || !st.is_active || st.deleted) continue
      const snap = cloneInputs(w)
      let want; try { want = w.apply(st.organization_id, c.staff_id, id) } catch (e) { restoreInputs(w, snap); continue }
      const p = { mode: 'apply', campaignId: id }
      const [a, b] = await Promise.all([callControl(c1, c.staff_id, st.organization_id, p), callControl(c2, c.staff_id, st.organization_id, p)])
      if (a.err || b.err) { finding('concurrency', 'apply đồng thời lỗi', { a: a.err?.message, b: b.err?.message }); restoreInputs(w, snap); continue }
      if ((a.got.held || 0) + (b.got.held || 0) !== want.held) finding('concurrency', 'tổng held của hai lượt đồng thời lệch', { a: a.got, b: b.got, want })
      else tick('concurrency:apply')
      await compareCampaignRows(db, w, id, 'concurrency')
    }
  } finally { await c1.end(); await c2.end() }
}

// ---- lớp JS: API Web (apps/api) + dịch vụ Desktop, gọi hàm DB thật ----
async function partServices(db, w, ctxs, mods) {
  const { api, desk, contract } = mods
  let failMode = null
  api.setBlockedTargetsRpcForTest(async (staff, org, payload) => {
    if (failMode === 'throw') throw new Error('mạng đứt')
    if (failMode === 'garbage') return { data: r.pick([null, 'x', [], { ok: false }, { ok: true, enabled: false }, { ok: true, accounts: 'x' }, 42]), error: null }
    if (failMode === 'error') return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
    const { got, err } = await callControl(db, staff, org, payload)
    return err ? { data: null, error: { code: err.code, message: err.message } } : { data: got, error: null }
  })
  let deskStaff = null
  desk.setBlockedTargetsRpcForTest(async payload => {
    if (failMode === 'throw') throw Object.assign(new Error('Could not find the function'), { code: 'PGRST202' })
    if (failMode === 'garbage') return r.pick([null, 'x', [], { ok: false }, { ok: true, enabled: false }, { ok: true, accounts: 'x' }, 42])
    if (failMode === 'error') throw Object.assign(new Error('timeout'), { code: '57014' })
    const { got, err } = await callDesktop(db, deskStaff, payload)
    if (err) throw Object.assign(new Error(err.message), { code: err.code })
    return got
  })
  const silence = console.warn; console.warn = () => {}
  try {
    for (let i = 0; i < Math.ceil(CASES / 6); i++) {
      const ctx = r.pick(ctxs)
      const st = w.staff.get(ctx.staff)
      if (!st || !st.is_active || st.deleted) continue
      const own = [...w.accounts.keys()].filter(id => w.accounts.get(id).staff_id === ctx.staff)
      if (!own.length) continue
      const accountId = r.pick(own)
      const n = r.chance(0.05) ? r.int(2001, 4600) : r.int(1, 150)
      const rows = randomUidList(w, ctx, [accountId], n).map((uid, k) => ({ uid: r.chance(0.03) ? r.pick([null, undefined, 123456789012, { a: 1 }]) : uid, k }))
      failMode = r.chance(0.08) ? r.pick(['throw', 'garbage', 'error']) : null
      // Mô hình: dòng bị bỏ khi Zalo ID (chuẩn hoá) là người tài khoản chặn. Không kiểm được (tài khoản không hợp lệ, công tắc tắt, lỗi) = giữ nguyên.
      let wantRemoved = null
      try {
        const uids = rows.map(x => (typeof x.uid === 'string' || typeof x.uid === 'number' ? String(x.uid) : null))
        const acc = w.account(st.organization_id, ctx.staff, accountId, [...new Set(uids.map(norm).filter(Boolean))])
        if (w.mode() === 'on' && !failMode) {
          const set = new Set(acc.people.map(p => p.uid))
          wantRemoved = rows.filter(x => { const u = (typeof x.uid === 'string' || typeof x.uid === 'number') ? norm(String(x.uid)) : null; return u && set.has(u) }).map(x => x.k)
        }
      } catch (e) { if (!(e instanceof ModelError)) throw e }
      const expectKept = wantRemoved === null ? rows.map(x => x.k) : rows.map(x => x.k).filter(k => !wantRemoved.includes(k))
      let apiRes
      try { apiRes = await api.removeBlockedForAccount(ctx.staff, st.organization_id, accountId, rows) } catch (e) { finding('api', `removeBlockedForAccount ném lỗi: ${e.message}`, {}); continue }
      if (JSON.stringify(apiRes.kept.map(x => x.k)) !== JSON.stringify(expectKept) || apiRes.removed !== rows.length - expectKept.length) {
        finding('api', 'removeBlockedForAccount lệch mô hình', { accountId, failMode, removed: apiRes.removed, want: rows.length - expectKept.length, n: rows.length,
          diff: rows.filter(x => apiRes.kept.includes(x) !== expectKept.includes(x.k)).slice(0, 4).map(x => x.uid) })
      } else tick('api:remove')
      // Desktop: Thêm data của chiến dịch (removeBlockedOnAppend) với cùng danh sách.
      deskStaff = ctx.staff
      const campaign = { id: 1, actionId: r.pick(['zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer', 'zalo_message_phone']),
        accountId, dataTargetSourceMode: r.pick(['direct', 'direct', 'data_group', undefined]), extraSettings: r.pick([{}, { zaloSkipBlockedByAccount: false }, { zaloFriendTargetMode: 'all_friends' }, undefined]) }
      const appliesOnSave = contract.blockedTargetsApplyOnSave(campaign)
      const deskWant = appliesOnSave ? expectKept : rows.map(x => x.k)
      let deskRes
      try { deskRes = await desk.removeBlockedOnAppend(campaign, rows) } catch (e) { finding('desktop-svc', `removeBlockedOnAppend ném lỗi: ${e.message}`, {}); continue }
      if (JSON.stringify(deskRes.kept.map(x => x.k)) !== JSON.stringify(deskWant)) finding('desktop-svc', 'removeBlockedOnAppend lệch mô hình', { campaign, failMode })
      else tick('desktop-svc:append')
      // Báo trước ở form: số dòng sẽ bỏ = countBlockedRows(rows, blockedUids của DB) = lúc lưu bỏ thật.
      const pre = await api.checkBlockedForAccounts(ctx.staff, st.organization_id, [accountId], rows)
      if (pre && wantRemoved !== null) {
        const cnt = contract.countBlockedRows(rows, pre[0].blockedUids)
        if (cnt !== wantRemoved.length) finding('api', 'số dòng báo trước khác số dòng bị bỏ lúc lưu', { cnt, want: wantRemoved.length })
        else tick('api:preview')
      }
    }
    // IPC Desktop với yêu cầu lạ: không bao giờ ném lỗi, luôn { ok }.
    failMode = null
    for (let i = 0; i < 120; i++) {
      const ctx = r.pick(ctxs); deskStaff = ctx.staff
      const req = r.pick([null, 'x', [], {}, { campaignId: r.pick([0, -1, 'x', 1.5, null, r.pick([...w.campaigns.keys()])]) },
        { actionId: r.pick(['zalo_message_friend', 'zalo_message_phone', 7, null]), accountIds: r.pick([[], [1], 'x', [r.pick([...w.accounts.keys()])], [0, -2, 'a']]), uids: r.pick([undefined, [], 'x', ['1', null, 2], Array.from({ length: 3 }, () => r.digits(19))]) }])
      let out
      try { out = await desk.handleBlockedTargetsIpc(req) } catch (e) { finding('desktop-ipc', `IPC ném lỗi: ${e.message}`, { req }); continue }
      if (!out || typeof out.ok !== 'boolean') finding('desktop-ipc', 'IPC trả sai khuôn', { req, out })
      else tick('desktop-ipc')
    }
  } finally { console.warn = silence }
  api.setBlockedTargetsRpcForTest(null); desk.setBlockedTargetsRpcForTest(null)
}

// ---- hợp đồng dùng chung: hàm thuần với dữ liệu rác ----
function partContract(contract, deskContract) {
  const garbage = () => r.pick([undefined, null, 0, 1, -1, NaN, Infinity, '', 'x', '5', true, false, [], [1, 'a', null], {}, { ok: true }, { ok: 'true' },
    { ok: true, enabled: false }, { ok: true, accounts: [null, 1, 'x', { accountId: 'abc' }, { accountId: 5, blocked: [null, { uid: 5 }, { uid: 'u', name: 7 }], blockedUids: [1, 'a', null] }] },
    { ok: true, applies: true, campaignId: '7', blockedRows: 'NaN', account: { accountId: 3 } }, { ok: true, held: -5 }, { ok: true, held: 2.7 }, { ok: true, held: '9' }, { ok: true, held: 1e309 }])
  for (let i = 0; i < 3000; i++) {
    const g = garbage()
    try {
      const a = contract.parseBlockedUidsResult(g)
      if (a !== null && !Array.isArray(a)) finding('contract', 'parseBlockedUidsResult trả sai kiểu', { g })
      for (const x of a || []) if (!(x.accountId > 0) || x.blocked.some(p => typeof p.uid !== 'string' || typeof p.name !== 'string') || x.blockedUids.some(u => typeof u !== 'string')) finding('contract', 'parseBlockedUidsResult để lọt giá trị sai kiểu', { g })
      const c = contract.parseBlockedCampaignResult(g)
      if (c && (!Number.isFinite(c.blockedRows) || !Number.isFinite(c.checkedRows))) finding('contract', 'parseBlockedCampaignResult trả số không hữu hạn', { g })
      const h = contract.parseBlockedApplyResult(g)
      if (!Number.isInteger(h) || h < 0) finding('contract', 'parseBlockedApplyResult trả số sai', { g, h })
      for (const n of [0, 1, 1234, 1e6, -1, NaN, 2.5]) {
        for (const s of [contract.describeBlockedUnchecked(n), contract.describeBlockedRemoved(n), contract.describeBlockedHoldTitle(n), contract.describeBlockedHoldBody(n)]) {
          if (/NaN|undefined|null|Infinity|-\d/.test(s)) { finding('contract', 'câu cho khách chứa NaN / undefined', { n, s }); break }
        }
      }
      const acc = { accountId: r.int(1, 9), accountName: r.pick(['', 'zl A', null]), known: r.chance(0.5), blockedTotal: r.pick([0, 1, 5, NaN]), blockedUids: [], blocked: [] }
      const s = contract.describeBlockedPreview(acc, r.pick([0, 1, 3]))
      if (/NaN|undefined|null|-\d/.test(s)) finding('contract', 'describeBlockedPreview chứa NaN / undefined / null', { acc, s })
    } catch (e) { finding('contract', `hàm hợp đồng ném lỗi: ${e.message}`, { g: String(g) }) }
  }
  // blockedTargetsApplyOnSave: bảng mọi tổ hợp so với luật viết tay.
  const actions = ['zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer', 'zalo_message_phone', 'facebook_group_post', '', null, 5]
  const modes = [undefined, null, '', 'direct', ' direct ', 'data_group', 'Direct', 7]
  const extras = [undefined, null, {}, [], 'x', { zaloSkipBlockedByAccount: false }, { zaloSkipBlockedByAccount: 'false' }, { zaloSkipBlockedByAccount: true },
    { zaloFriendTargetMode: 'all_friends' }, { zaloFriendTargetMode: 'tagged_friends' }, { zaloFriendTargetMode: 'selected' }, { zaloFriendTargetMode: 'all_friends', zaloSkipBlockedByAccount: false }]
  for (const actionId of actions) for (const mode of modes) for (const extra of extras) {
    const m = typeof mode === 'string' && mode.trim() ? mode.trim() : 'direct'
    const applicable = ['zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer'].includes(actionId) && m === 'direct'
    const e = extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {}
    const atRun = actionId === 'zalo_message_friend' && ['all_friends', 'tagged_friends'].includes(e.zaloFriendTargetMode)
    const want = applicable && !atRun && e.zaloSkipBlockedByAccount !== false
    const got = contract.blockedTargetsApplyOnSave({ actionId, dataTargetSourceMode: mode, extraSettings: extra })
    if (got !== want) finding('contract', 'blockedTargetsApplyOnSave sai', { actionId, mode, extra, got, want })
    else tick('contract:applyOnSave')
  }
  // Gộp nhiều lượt = một lượt.
  for (let i = 0; i < 300; i++) {
    const total = r.int(0, 8)
    const parts = Array.from({ length: r.int(1, 4) }, () => [{ accountId: 1, accountName: 'a', known: r.chance(0.5), blockedTotal: total,
      blockedUids: Array.from({ length: r.int(0, 3) }, () => String(r.int(1, 6))), blocked: [] }].map(x => ({ ...x, blocked: x.blockedUids.map(u => ({ uid: u, name: `n${u}` })) })))
    const merged = contract.mergeBlockedAccountResults(parts)[0]
    const allUids = new Set(parts.flatMap(p => p[0].blockedUids))
    if (!setEq(merged.blockedUids, [...allUids]) || !setEq(merged.blocked.map(p => p.uid), [...allUids]) || merged.known !== parts.some(p => p[0].known)) finding('contract', 'mergeBlockedAccountResults sai', { parts })
  }
  tick('contract:garbage')
}

// ---- bước lấy danh sách bạn bè đầu lượt (lõi engine + bộ chạy cũ) ----
async function partAtRun(engine, legacy) {
  const blockedVals = [0, 1, true, false, '1', '0', 'true', null, undefined, 2, -1, ' 1', 1.0, [1], {}]
  for (let i = 0; i < 160; i++) {
    const total = r.pick([0, 3, 40, 499, 500, 501, 999, 1000, 1200])
    const friends = []
    const keys = []
    for (let k = 0; k < total; k++) {
      const base = r.chance(0.05) && keys.length ? r.pick(keys) : r.digits(19)
      keys.push(base)
      const uid = r.chance(0.04) ? ` ${base.toUpperCase()}/ ` : base
      const row = r.chance(0.02) ? { displayName: 'không uid' } : { userId: uid, displayName: r.pick(['An', '', null, 'Bình']), phoneNumber: r.chance(0.3) ? '0912' : undefined }
      const bv = r.chance(0.12) ? r.pick(blockedVals) : r.pick([0, undefined])
      if (bv !== undefined) row.isBlocked = bv
      friends.push(row)
    }
    const tagged = r.chance(0.4)
    const tagUids = tagged ? r.shuffle(keys).slice(0, r.int(0, keys.length)).map(k => (r.chance(0.1) ? ` ${k} ` : k)) : []
    const skip = r.pick([undefined, true, false, 'false', null, 0])
    const extra = { zaloFriendTargetMode: tagged ? 'tagged_friends' : 'all_friends', zaloFriendSourceTagIds: tagged ? ['7'] : undefined }
    if (skip !== undefined) extra.zaloSkipBlockedByAccount = skip
    // Mô hình: khoá = Zalo ID chuẩn hoá (trim, bỏ "/" cuối, chữ thường); bạn bè bị bỏ khi ô tích và BẤT KỲ dòng nào của người đó bị đánh dấu chặn.
    const key = u => String(u ?? '').trim().replace(/\/+$/g, '').toLowerCase()
    const isB = v => v === true || Number(v) === 1
    const allowed = tagged ? new Set(tagUids.map(key).filter(Boolean)) : null
    const skipOn = skip !== false
    const blockedKeys = new Set()
    const order = []
    const firstRow = new Map()
    for (const f of friends) {
      const u = f.userId; if (!u) continue
      const k = key(u); if (!k) continue
      if (allowed && !allowed.has(k)) continue
      if (!firstRow.has(k)) { firstRow.set(k, f); order.push(k) }
      if (skipOn && isB(f.isBlocked)) blockedKeys.add(k)
    }
    const wantUids = order.filter(k => !blockedKeys.has(k))
    const wantBlockedLine = blockedKeys.size > 0 ? `ℹ️ Bỏ qua ${blockedKeys.size} bạn bè tài khoản đã chặn` : null
    const case_ = { friends, tagUids, extra }
    if (tagged && allowed.size === 0) continue
    const e = await engine(case_)
    e.inserted = e.inserted.map(key)
    if (JSON.stringify(e.inserted) !== JSON.stringify(wantUids)) finding('atrun:engine', 'danh sách đưa vào chiến dịch lệch mô hình', { total, tagged, skip, got: e.inserted.length, want: wantUids.length,
      extraIn: e.inserted.filter(u => !wantUids.includes(u)).slice(0, 3) })
    else tick('atrun:engine')
    if ((e.progress.find(t => t.startsWith('ℹ️ Bỏ qua')) ?? null) !== wantBlockedLine) finding('atrun:engine', 'dòng tiến trình "Bỏ qua" lệch', { got: e.progress.filter(t => t.startsWith('ℹ️')), want: wantBlockedLine })
    if (e.contacts !== order.length) finding('atrun:engine', 'danh bạ lưu thiếu / thừa người', { got: e.contacts, want: order.length })
    if (legacy) {
      const l = await legacy(case_)
      l.inserted = l.inserted.map(key)
      if (JSON.stringify(l.inserted) !== JSON.stringify(wantUids)) finding('atrun:legacy', 'bộ chạy cũ: danh sách lệch mô hình', { total, tagged, skip, got: l.inserted.length, want: wantUids.length })
      else tick('atrun:legacy')
      if ((l.logs.find(t => t.startsWith('ℹ️ Bỏ qua')) ?? null) !== wantBlockedLine) finding('atrun:legacy', 'bộ chạy cũ: dòng "Bỏ qua" lệch', { got: l.logs.filter(t => t.startsWith('ℹ️')), want: wantBlockedLine })
      if (l.contacts !== order.length) finding('atrun:legacy', 'bộ chạy cũ: danh bạ lưu thiếu / thừa người', { got: l.contacts, want: order.length })
    }
  }
}

async function loadAtRun() {
  const engineMod = await bundle(`export * from './packages/campaign-engine/src/zalo/materialize'`, 'materialize')
  const PAGE = 500
  const engine = async ({ friends, tagUids, extra }) => {
    const out = { inserted: null, contacts: 0, progress: [] }
    const port = {
      materializeState: async () => ({ vnDate: '2026-12-07', total: 0, pending: 0, running: 0, done: 0, markers: {}, note: null }),
      materializeClear: async () => ({ cleared: 0 }),
      materializeInsert: async (_c, rows) => { out.inserted = rows.map(x => x.uid); return { inserted: rows.length } },
      materializeHold: async () => {},
      getAllFriendsPage: async (_c, count, page) => friends.slice((page - 1) * count, page * count),
      friendTagConversations: async () => tagUids,
      getFriendRecommendations: async () => ({}), getSentFriendRequests: async () => ({}),
      saveFriendContacts: async (_c, raws) => { out.contacts = raws.length },
    }
    const prepare = engineMod.buildZaloPrepareTargets({ id: 1, actionId: 'zalo_message_friend', extraSettings: extra }, port, { campaignName: 'T', random: () => 0 })
    await prepare({ leaseToken: 't', signal: new AbortController().signal, hasTargets: false, sleep: async () => true, progress: t => out.progress.push(t), trace: () => {}, markStarted: () => {} })
    out.inserted = out.inserted ?? []
    return out
  }
  if (PAGE !== engineMod.ZALO_FRIEND_PAGE_SIZE) throw new Error('ZALO_FRIEND_PAGE_SIZE đổi')
  let legacy = null
  try {
    const { loadScheduler } = require('../find-data-push/load-scheduler.cjs')
    const { CampaignScheduler } = loadScheduler()
    legacy = async ({ friends, tagUids, extra }) => {
      const s = Object.create(CampaignScheduler.prototype)
      const out = { inserted: [], contacts: 0, logs: [] }
      s.zaloRuntime = {
        getAllFriendsPage: async (_a, count, page) => friends.slice((page - 1) * count, page * count),
        listLabels: async () => [{ id: 7, conversations: tagUids }],
      }
      s.throwIfZaloRuntimeStopping = () => {}
      s.paceZaloCampaignRead = async () => true
      s.runZaloCampaignReadWith429Retry = async (_a, _c, _l, fn) => ({ status: 'ok', value: await fn() })
      s.logCampaignProgress = async (_c, text) => { out.logs.push(text) }
      s.upsertZaloApiUserContacts = async rows => { out.contacts = rows.length }
      s.mapZaloApiRawUserContact = (_a, raw) => raw
      s.createMaterializedCampaignInputDataBatch = async rows => { out.inserted = rows.map(x => x.uid) }
      s.updateCampaignAndBroadcast = async () => {}
      s.supabase = { listCampaignInputData: async () => [] }
      await s.materializeZaloFriendInputData({ id: 1 }, { id: 1, name: 'T', actionId: 'zalo_message_friend', extraSettings: { ...extra } })
      return out
    }
  } catch (e) {
    finding('atrun:legacy', `không nạp được bộ chạy cũ: ${e.message}`, {})
  }
  return { engine, legacy }
}

// ---- quy mô: tài khoản lớn (nhiều bạn bè chưa có cờ chặn: bước "known" phải duyệt hết), nhiều người bị chặn, Chat lớn ----
async function partScale(db) {
  const accounts = [99000101, 99000102, 99000103, 99000104, 99000105]
  await db.query(`INSERT INTO org_staff (id, organization_id, name) VALUES (99000001, 99000000, 'lớn')`)
  await db.query(`INSERT INTO auto_accounts (id, name, flatform_type, staff_id, organization_id) SELECT a, 'lớn ' || a, 'zalo', 99000001, 99000000 FROM unnest($1::bigint[]) a`, [accounts])
  // Tài khoản 1: 200 nghìn bạn bè, cờ chặn NULL hết (trường hợp xấu nhất của "known"); 2: 3.000 người bị chặn; 3: Chat 150 nghìn người, chưa ai có cờ.
  await db.query(`INSERT INTO zalo_users (account_id, zalo_uid, is_fr, is_blocked, global_id, raw_payload)
    SELECT 99000101, (7000000000000000000 + g)::text, 1, NULL, 'GS' || g, '{"userId":"u"}' FROM generate_series(1, 200000) g`)
  await db.query(`INSERT INTO zalo_users (account_id, zalo_uid, is_fr, is_blocked, global_id, raw_payload)
    SELECT 99000102, (7100000000000000000 + g)::text, 1, CASE WHEN g <= 3000 THEN 1 ELSE 0 END, 'GT' || g, '{"userId":"u"}' FROM generate_series(1, 60000) g`)
  await db.query(`INSERT INTO chat_zalo_account (id, zalo_id) VALUES (99000201, 'NBIG')`)
  await db.query(`INSERT INTO chat_zalo_account_organization (chat_zalo_account_id, organization_id, auto_account_id) VALUES (99000201, 99000000, 99000103)`)
  await db.query(`INSERT INTO chat_zalo_account_user (chat_zalo_account_id, zalo_id, global_id, is_blocked)
    SELECT 99000201, (7200000000000000000 + g)::text, 'GC' || g, NULL FROM generate_series(1, 150000) g`)
  await db.query('ANALYZE zalo_users; ANALYZE chat_zalo_account_user')
  const uids = Array.from({ length: 2000 }, (_, i) => String(7100000000000000000n + BigInt(i * 3 + 1)))
  const t0 = Date.now()
  const res = await callControl(db, 99000001, 99000000, { mode: 'uids', accountIds: accounts, uids })
  const ms = Date.now() - t0
  if (res.err) return finding('perf', `lượt quy mô lớn lỗi ${res.err.message}`, {})
  const a2 = res.got.accounts.find(a => a.accountId === 99000102)
  const want = uids.filter((_, i) => i * 3 + 1 <= 3000).length
  if (a2.blockedUids.length !== want || a2.blockedTotal !== 3000) finding('perf', 'kết quả quy mô lớn sai', { got: a2.blockedUids.length, want, total: a2.blockedTotal })
  if (ms > 3000) finding('perf', `5 tài khoản lớn × 2.000 Zalo ID mất ${ms} ms`, {})
  counts.scaleMs = ms
  console.log(`quy mô: 5 tài khoản lớn × 2.000 Zalo ID: ${ms} ms`)
}

// ---------------------------------------------------------------------------------------------------------------- chạy
async function main() {
  const started = Date.now()
  // md5 hợp đồng dùng chung Desktop = WebApp.
  const md5 = f => createHash('md5').update(fs.readFileSync(f)).digest('hex')
  for (const f of ['campaignBlockedTargets.ts', 'campaignUidAccountGuard.ts']) {
    const a = path.join(ROOT, 'src/shared', f); const b = path.join(WEBAPP, 'packages/control-api/src', f)
    if (md5(a) !== md5(b)) finding('contract', `${f} của Desktop khác bản WebApp`, {})
  }
  const contract = await bundle(`export * from '${path.join(WEBAPP, 'packages/control-api/src/campaignBlockedTargets.ts')}'; export { normalizeGuardUid } from '${path.join(WEBAPP, 'packages/control-api/src/campaignUidAccountGuard.ts')}'`, 'contract')
  const deskContract = await bundle(`export * from './src/shared/campaignBlockedTargets'; export { normalizeGuardUid } from './src/shared/campaignUidAccountGuard'`, 'deskcontract')
  const fakeSupabase = re => ({ name: 'fakes', setup(b) {
    b.onResolve({ filter: re }, () => ({ path: 'supabase', namespace: 'fake' }))
    b.onResolve({ filter: /^@aka-agent\/control-api$/ }, () => ({ path: path.join(WEBAPP, 'packages/control-api/src/campaignBlockedTargets.ts') }))
    b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: 'export const getAkaAgentSupabaseClient = () => { throw new Error("không dùng") }; export const getSupabaseClient = getAkaAgentSupabaseClient', loader: 'js' }))
  } })
  const api = await bundle(`export * from '${path.join(WEBAPP, 'apps/api/src/modules/aka-agent-control/campaignBlockedTargets.ts')}'`, 'api', [fakeSupabase(/db\/akaAgentSupabase$/)])
  const desk = await bundle(`export * from './src/main/services/campaignBlockedTargetsService'`, 'desk', [fakeSupabase(/data\/supabaseClient$/)])

  partContract(contract, deskContract)
  const splitMods = {
    web: contract, deskContract,
    core: await bundle(`export { campaignInputsForSave, filterCampaignInputsForSave } from '${path.join(WEBAPP, 'packages/campaign-core/src/campaignInputRequirement.ts')}'`, 'core'),
    client: await bundle(`export { createControlClient } from '${path.join(WEBAPP, 'packages/control-client/src/index.ts')}'`, 'client'),
    desk: await bundle(`export * from './src/shared/campaignDataSplit'`, 'desksplit'),
  }
  await partSplit(splitMods, Math.ceil(CASES / 2))
  const atRun = await loadAtRun()
  await partAtRun(atRun.engine, atRun.legacy)

  const cluster = await startCluster()
  const db = await cluster.connect()
  try {
    await db.query(fs.readFileSync(path.join(__dirname, 'fixture.sql'), 'utf8'))
    await db.query(fs.readFileSync(path.join(ROOT, 'migrations/migration_v729_zalo_blocked_by_account_index.sql'), 'utf8'))
    await db.query(fs.readFileSync(path.join(ROOT, 'migrations/migration_v729_zalo_blocked_by_account.sql'), 'utf8'))
    await partNorm(db, contract)

    const w = new World()
    let realInfo = null
    if (REAL) realInfo = realWorld(r, w, REAL, { campaignShare: 0.5, mutate: 0.03 })
    const synth = synthWorld(r, w, 90000000)
    w.index()
    await loadWorld(db, w)
    const inputsByAccount = new Map()
    for (const d of w.inputs) { const c = w.campaigns.get(d.campaign_id); if (!c || c.account_id == null) continue; if (!inputsByAccount.has(c.account_id)) inputsByAccount.set(c.account_id, []); inputsByAccount.get(c.account_id).push(d) }
    const ctxs = []
    for (const [id, s] of w.staff) {
      const staffCampaigns = [...w.campaigns].filter(([, c]) => c.staff_id === id).map(([cid]) => cid)
      ctxs.push({ staff: id, org: r.chance(0.95) ? s.organization_id : r.pick([...w.staff.values()]).organization_id, staffCampaigns, inputsByAccount })
    }
    console.log(`thế giới: ${w.staff.size} nhân viên, ${w.accounts.size} tài khoản, ${w.zaloUsers.length} hồ sơ Zalo (${w.zaloUsers.filter(z => z.is_blocked === 1).length} chặn), ` +
      `${w.chatUsers.length} người Chat (${w.chatUsers.filter(u => u.is_blocked === true).length} chặn), ${w.campaigns.size} chiến dịch, ${w.inputs.length} dòng data` +
      (realInfo ? `; mẫu thật ${realInfo.campaigns.length} chiến dịch, ${realInfo.mutations.length} chỗ sai lệch cố ý` : ''))

    const settings = [{ value: 'on', is_active: true }, { value: 'off', is_active: true }, { value: ' OFF ', is_active: true }, { value: 'off', is_active: false },
      { value: null, is_active: true }, { value: 'off\n', is_active: true }, { value: '"off"', is_active: true }, { value: 'tắt', is_active: true },
      { value: '{"mode":"off"}', is_active: true }, { value: '{"audience":"off"}', is_active: true }, { value: '{"enabled":false}', is_active: true },
      { value: '{"enabled":true}', is_active: true }, { value: 'false', is_active: true }, { value: '{bad json', is_active: true }, { value: '["off"]', is_active: true },
      { value: '"on"', is_active: true }, { value: '', is_active: true }]
    await setSetting(db, w, null)
    await partDb(db, w, ctxs, 'setting=none', CASES)
    for (const s of r.shuffle(settings)) {
      await setSetting(db, w, s)
      await partDb(db, w, ctxs, `setting=${JSON.stringify(s.value)}${s.is_active ? '' : ':inactive'}`, Math.ceil(CASES / 8))
    }
    await setSetting(db, w, null)
    await partDesktopParity(db, w, ctxs)
    await partConcurrency(cluster, db, w, ctxs)
    await partServices(db, w, ctxs, { api, desk, contract })
    // Toàn bộ chiến dịch một lượt (đếm dòng chờ trùng người bị chặn).
    for (const [id, c] of w.campaigns) {
      const st = w.staff.get(c.staff_id)
      if (!st) continue
      let want; let wantErr
      try { want = modelControl(w, c.staff_id, st.organization_id, { mode: 'campaign', campaignId: id }) } catch (e) { if (e instanceof ModelError) wantErr = e; else throw e }
      const { got, err } = await callControl(db, c.staff_id, st.organization_id, { mode: 'campaign', campaignId: id })
      compareResult('db:all-campaigns', got, err, want, wantErr)
    }
    // Tốc độ: tài khoản nhiều người bị chặn + 2.000 Zalo ID + 50 tài khoản.
    const big = [...w.accounts.keys()].filter(id => { const a = w.accounts.get(id); const s = w.staff.get(a.staff_id); return s && s.is_active && !s.deleted && a.organization_id === s.organization_id && a.is_delete !== true && /^ *zalo *$/i.test(a.flatform_type) })
    if (big.length) {
      const id = r.pick(big); const a = w.accounts.get(id)
      const t0 = Date.now()
      const res = await callControl(db, a.staff_id, a.organization_id, { mode: 'uids', accountIds: Array.from({ length: 50 }, () => id), uids: randomUidList(w, ctxs[0], [id], 2000) })
      const ms = Date.now() - t0
      if (res.err) finding('perf', `lượt lớn lỗi ${res.err.message}`, {})
      else if (ms > 3000) finding('perf', `lượt 50 tài khoản × 2.000 Zalo ID mất ${ms} ms`, {})
      counts.perfMs = ms
    }
    if (args.includes('--scale')) await partScale(db)
  } finally {
    await db.end()
    cluster.stop()
  }
  const errAreas = [...new Set(findings.map(f => `${f.area}: ${f.message}`))]
  console.log(`\nvòng seed=${SEED} xong sau ${Math.round((Date.now() - started) / 1000)} giây; số lượt kiểm theo nhóm:`)
  const grouped = {}
  for (const [k, v] of Object.entries(counts)) { const g = k.split(':').slice(0, 2).join(':'); grouped[g] = (grouped[g] || 0) + (typeof v === 'number' ? v : 0) }
  console.log(JSON.stringify(grouped))
  if (findings.length) {
    console.log(`\n${findings.length} lỗi, ${errAreas.length} loại:`)
    for (const a of errAreas) console.log(` - ${a} (${findings.filter(f => `${f.area}: ${f.message}` === a).length})`)
    process.exitCode = 1
  } else console.log('\nSẠCH: không có lỗi nào')
}

main().catch(e => { console.error(e); process.exitCode = 2 })
