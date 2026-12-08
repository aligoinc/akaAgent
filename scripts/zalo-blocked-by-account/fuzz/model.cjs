// Mô hình độc lập (JS) của luật V729 "Không gửi tin đến Zalo đã bị tài khoản chặn", viết lại từ phương án và từ hành vi của các hàm
// production V729 dựa vào (V657 cùng nick, V668 Global ID tin được, V679 chuẩn hoá Zalo ID). Không đọc SQL của V729.
// Dùng cho fuzz-round.cjs: DB trả gì thì phải trùng mô hình này.
'use strict'

// Ký tự khoảng trắng mà private.aka_agent_uid_guard_norm của production bỏ (đo 07/12/2026 trên akachat, locale en_US.UTF-8:
// mọi code point 1..0x10FFFF chèn giữa hai chữ số).
const PROD_SPACE_CODEPOINTS = [9, 10, 11, 12, 13, 28, 29, 30, 31, 32, 133, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199,
  8200, 8201, 8202, 8203, 8232, 8233, 8239, 8287, 12288, 65279]
const SPACE_SET = new Set(PROD_SPACE_CODEPOINTS)

/** Chuẩn hoá Zalo ID như production: bỏ mọi khoảng trắng, bỏ một đuôi "_0", rỗng = null. */
function norm(value) {
  if (value === null || value === undefined) return null
  let out = ''
  for (const ch of String(value)) if (!SPACE_SET.has(ch.codePointAt(0))) out += ch
  if (out.endsWith('_0')) out = out.slice(0, -2)
  return out === '' ? null : out
}

/** btrim của PostgreSQL: chỉ bỏ dấu cách ' ' hai đầu. */
const btrim = s => String(s).replace(/^ +| +$/g, '')
const nullifBlank = s => (s === null || s === undefined ? null : (btrim(s) === '' ? null : btrim(s)))

/** private.aka_agent_zalo_user_gid_trusted (V668). raw là jsonb (object) hoặc null. */
function gidTrusted(raw, gid) {
  if (nullifBlank(gid ?? '') === null) return false
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const has = k => Object.prototype.hasOwnProperty.call(r, k)
  if (has('zaloGroupId') && !['userId', 'username', 'bizPkg', 'phoneNumber'].some(has)) return false
  const rawGid = r.globalId
  const rawText = rawGid === undefined || rawGid === null ? null : (typeof rawGid === 'string' ? rawGid : JSON.stringify(rawGid))
  if (rawText === null || btrim(rawText) === '') return true
  return btrim(rawText) === btrim(gid)
}

class World {
  constructor() {
    this.staff = new Map() // id -> {organization_id, is_active, deleted}
    this.accounts = new Map() // id -> {name, flatform_type, is_delete, staff_id, organization_id, zalo_account_id}
    this.zaloAccounts = new Map() // id -> zalo_uid
    this.chatAccounts = new Map() // id -> {zalo_id, global_id}
    this.chatLinks = [] // {chat_zalo_account_id, organization_id, auto_account_id}
    this.zaloUsers = [] // {account_id, zalo_uid, display_name, zalo_name, username, is_blocked, global_id, is_fr, raw}
    this.chatUsers = [] // {chat_zalo_account_id, zalo_id, global_id, display_name, zalo_name, alias_name, is_blocked}
    this.campaigns = new Map() // id -> {action_id, account_id, status, is_delete, extra, staff_id, organization_id, mode}
    this.inputs = [] // {id, campaign_id, uid, status, is_delete, note}
    this.setting = null // {value, is_active} | null
  }

  index() {
    this.zuByAccount = new Map()
    for (const z of this.zaloUsers) {
      if (!this.zuByAccount.has(z.account_id)) this.zuByAccount.set(z.account_id, [])
      this.zuByAccount.get(z.account_id).push(z)
    }
    this.cuByChat = new Map()
    for (const u of this.chatUsers) {
      if (!this.cuByChat.has(u.chat_zalo_account_id)) this.cuByChat.set(u.chat_zalo_account_id, [])
      this.cuByChat.get(u.chat_zalo_account_id).push(u)
    }
    this.inputsByCampaign = new Map()
    for (const d of this.inputs) {
      if (!this.inputsByCampaign.has(d.campaign_id)) this.inputsByCampaign.set(d.campaign_id, [])
      this.inputsByCampaign.get(d.campaign_id).push(d)
    }
    for (const list of this.inputsByCampaign.values()) list.sort((a, b) => a.id - b.id)
  }

  /** Công tắc khẩn campaign.skip_blocked_by_account: off / false, kể cả kiểu JSON ("off", {"mode":"off"}, {"audience":"off"}, {"enabled":false}). */
  mode() {
    const s = this.setting
    if (!s || s.is_active !== true || s.value === null || s.value === undefined) return 'on'
    const v = String(s.value).replace(/^[\t\n\v\f\r ]+|[\t\n\v\f\r ]+$/g, '').toLowerCase()
    if (v === 'off' || v === 'false') return 'off'
    let j
    try { j = JSON.parse(v) } catch { return 'on' }
    if (typeof j === 'string' && (j === 'off' || j === 'false')) return 'off'
    if (j && typeof j === 'object' && !Array.isArray(j) && (j.enabled === false || j.mode === 'off' || j.audience === 'off')) return 'off'
    return 'on'
  }

  /** V657: tài khoản cùng nick (gồm chính nó). */
  sameNick(accountId) {
    const a = this.accounts.get(accountId)
    const out = new Set([accountId])
    if (!a) return out
    const zuid = a.zalo_account_id != null ? this.zaloAccounts.get(a.zalo_account_id) : undefined
    const link = this.chatLinks.find(l => l.auto_account_id === accountId)
    const czid = link ? this.chatAccounts.get(link.chat_zalo_account_id)?.zalo_id : undefined
    const keys = [zuid, czid].map(v => (v === undefined || v === null ? null : nullifBlank(v))).filter(v => v !== null)
    if (a.organization_id === null || a.organization_id === undefined || keys.length === 0) return out
    for (const [id, b] of this.accounts) {
      if (b.zalo_account_id === null || b.zalo_account_id === undefined || b.organization_id !== a.organization_id) continue
      const u = this.zaloAccounts.get(b.zalo_account_id)
      if (u !== undefined && u !== null && keys.includes(u)) out.add(id)
    }
    for (const l of this.chatLinks) {
      const z = this.chatAccounts.get(l.chat_zalo_account_id)?.zalo_id
      if (z !== undefined && z !== null && keys.includes(z) && l.organization_id === a.organization_id && l.auto_account_id != null) out.add(l.auto_account_id)
    }
    return out
  }

  /** Người tài khoản chặn, đối chiếu danh sách uid đã chuẩn hoá. Lỗi: ném 'blocked_account_not_found'. */
  account(org, staff, accountId, uids) {
    const a = this.accounts.get(accountId)
    if (!a || a.organization_id !== org || a.staff_id !== staff || btrim(a.flatform_type ?? '').toLowerCase() !== 'zalo' || a.is_delete === true) {
      throw new ModelError('blocked_account_not_found')
    }
    const nick = this.sameNick(accountId)
    const chats = new Set(this.chatLinks.filter(l => nick.has(l.auto_account_id) && l.organization_id === org && l.chat_zalo_account_id != null)
      .map(l => l.chat_zalo_account_id))
    const b = []
    for (const n of nick) for (const z of this.zuByAccount.get(n) ?? []) {
      if (z.is_blocked !== 1) continue
      b.push({ uid: norm(z.zalo_uid), gid: gidTrusted(z.raw, z.global_id) ? btrim(z.global_id) : null,
        nm: nullifBlank(z.display_name) ?? nullifBlank(z.zalo_name) ?? nullifBlank(z.username) })
    }
    for (const c of chats) for (const u of this.cuByChat.get(c) ?? []) {
      if (u.is_blocked !== true) continue
      b.push({ uid: norm(u.zalo_id), gid: nullifBlank(u.global_id ?? ''),
        nm: nullifBlank(u.alias_name) ?? nullifBlank(u.display_name) ?? nullifBlank(u.zalo_name) })
    }
    const inp = [...new Set(uids.filter(u => u !== null && u !== undefined))]
    const anyGid = b.some(x => x.gid !== null)
    const gidsOf = uid => {
      const out = new Set()
      if (!anyGid) return out
      for (const n of nick) for (const z of this.zuByAccount.get(n) ?? []) {
        if ((z.zalo_uid === uid || z.zalo_uid === `${uid}_0`) && gidTrusted(z.raw, z.global_id)) out.add(btrim(z.global_id))
      }
      for (const c of chats) for (const u of this.cuByChat.get(c) ?? []) {
        if (u.zalo_id === uid && nullifBlank(u.global_id ?? '') !== null) out.add(btrim(u.global_id))
      }
      return out
    }
    const people = []
    for (const uid of inp) {
      const byUid = b.filter(x => x.uid === uid)
      const gids = gidsOf(uid)
      const byGid = b.filter(x => x.gid !== null && gids.has(x.gid))
      if (byUid.length === 0 && byGid.length === 0) continue
      const uidNames = byUid.map(x => x.nm).filter(x => x !== null)
      const names = uidNames.length ? uidNames : byGid.map(x => x.nm).filter(x => x !== null)
      people.push({ uid, names: names.length ? [...new Set(names)] : [''] })
    }
    const known = b.length > 0
      || [...nick].some(n => (this.zuByAccount.get(n) ?? []).some(z => z.is_fr === 1 && z.is_blocked !== null && z.is_blocked !== undefined))
      || [...chats].some(c => (this.cuByChat.get(c) ?? []).some(u => u.is_blocked !== null && u.is_blocked !== undefined))
    return {
      accountId, accountName: a.name ?? '', known,
      blockedTotal: new Set(b.map(x => x.uid).filter(x => x !== null)).size,
      people,
    }
  }

  /** Chế độ uids (sau khi qua dispatch). */
  checkUids(org, staff, accountIds, rawUids) {
    if (org === null || staff === null) throw new ModelError('blocked_invalid_scope')
    if (!accountIds || accountIds.length === 0 || accountIds.length > 50) throw new ModelError('blocked_invalid_accounts')
    if (rawUids.length > 2000) throw new ModelError('blocked_too_many')
    const uids = [...new Set(rawUids.map(norm).filter(u => u !== null))]
    const accounts = [...new Set(accountIds)].sort((x, y) => x - y).map(id => this.account(org, staff, id, uids))
    return { checked: uids.length, accounts }
  }

  pendingRows(campaignId) {
    return (this.inputsByCampaign.get(campaignId) ?? []).filter(d => d.is_delete !== true && d.status === 'chờ xử lý')
  }

  checkCampaign(org, staff, campaignId) {
    const c = this.campaigns.get(campaignId)
    if (!c || c.staff_id !== staff || (c.organization_id !== null && c.organization_id !== undefined && c.organization_id !== org) || c.is_delete === true) {
      throw new ModelError('blocked_campaign_not_found')
    }
    const applies = ['zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer'].includes(c.action_id)
      && (c.mode ?? 'direct') === 'direct' && c.account_id !== null && c.account_id !== undefined
    if (!applies) return { applies: false }
    const pending = this.pendingRows(campaignId).filter(d => norm(d.uid) !== null)
    const first = pending.slice(0, 5000)
    const uids = [...new Set(first.map(d => norm(d.uid)))]
    const acc = this.account(org, staff, c.account_id, uids)
    const blocked = new Set(acc.people.map(p => p.uid))
    const ids = pending.filter(d => blocked.has(norm(d.uid))).map(d => d.id).slice(0, 5000)
    const extra = c.extra
    const skipEnabled = !(extra && typeof extra === 'object' && !Array.isArray(extra) && extra.zaloSkipBlockedByAccount === false)
    return { applies: true, campaignId, skipEnabled, checkedRows: first.length, truncated: pending.length > 5000, account: acc, ids }
  }

  /** Chế độ apply; trả {held, reason, ids} và cập nhật thế giới khi held > 0. */
  apply(org, staff, campaignId) {
    const c = this.campaigns.get(campaignId)
    if (!c || c.staff_id !== staff || c.is_delete === true) throw new ModelError('blocked_campaign_not_found')
    if (this.mode() === 'off') return { held: 0, reason: 'off' }
    const extra = c.extra
    if (extra && typeof extra === 'object' && !Array.isArray(extra) && extra.zaloSkipBlockedByAccount === false) return { held: 0, reason: 'unchecked' }
    if (c.status === 'đang chạy') return { held: 0, reason: 'running' }
    const r = this.checkCampaign(org, staff, campaignId)
    if (!r.applies) return { held: 0, reason: 'not_applicable' }
    const ids = new Set(r.ids)
    let held = 0
    for (const d of this.inputsByCampaign.get(campaignId) ?? []) {
      if (ids.has(d.id) && d.status === 'chờ xử lý') { d.status = 'tạm dừng'; d.note = 'Không gửi vì tài khoản đã chặn người này.'; held++ }
    }
    return { held }
  }
}

class ModelError extends Error {}

module.exports = { World, ModelError, norm, btrim, nullifBlank, gidTrusted, PROD_SPACE_CODEPOINTS }
