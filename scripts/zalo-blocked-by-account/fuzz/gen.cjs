// Sinh thế giới thử cho fuzz-round.cjs: dữ liệu thật (mẫu đọc từ production, ngoài repo) + dữ liệu mẫu tự sinh + dữ liệu cố tình sai lệch.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { World } = require('./model.cjs')

function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const r = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: list => list[Math.floor(next() * list.length)],
    chance: p => next() < p,
    shuffle: list => { const a2 = [...list]; for (let i = a2.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a2[i], a2[j]] = [a2[j], a2[i]] } return a2 },
    digits: n => { let s = String(1 + Math.floor(next() * 9)); while (s.length < n) s += Math.floor(next() * 10); return s },
  }
  return r
}

// Khoảng trắng / ký tự lạ hay gặp khi dán từ Excel, web, Zalo (cả loại production bỏ lẫn loại không bỏ).
const ODD = [' ', '\t', '\n', '\r\n', ' ', '​', ' ', '　', '﻿', ' ', '\u0085', '\u001c', '\u001f', '᠎', '⁠', '­', '‌']

/** Biến thể của một Zalo ID: thường là nguyên văn, đôi khi có khoảng trắng, đuôi _0, ký tự lạ. */
function uidVariant(r, base, wild = 0.25) {
  if (!r.chance(wild)) return base
  switch (r.int(0, 9)) {
    case 0: return ` ${base} `
    case 1: return `${base}_0`
    case 2: return `${r.pick(ODD)}${base}${r.pick(ODD)}`
    case 3: return base.slice(0, 5) + r.pick(ODD) + base.slice(5)
    case 4: return `${base}_0_0`
    case 5: return `${base} _0`
    case 6: return `${base}_0 `
    case 7: return base.toUpperCase()
    case 8: return `\t${base}_0\n`
    default: return `${base}${r.pick(ODD)}_0`
  }
}

const JUNK_UIDS = ['', ' ', '​', '_0', ' _0 ', '0', '0_0', '00000', 'null', 'undefined', 'NaN', '0912345678', '+84912345678', '84 912 345 678',
  '1.0E+18', '1234567890123456789012345678901234567890', 'x'.repeat(300), '😀', 'Nguyễn Văn A', "'; drop table zalo_users; --", '\\N', '1e18',
  'https://zalo.me/1234567890', '123,456', '  　  ']

const NAMES = ['Minh Anh', '  Hà  ', '', '   ', null, 'Nguyễn Thị Ngọc Bích 🌸', 'O\'Neil', '"Quoted"', 'Tên rất dài '.repeat(20), '​Ẩn', 'Ánh́', '李小龙']

function synthWorld(r, world, base) {
  const ORG = [base + 1, base + 2, base + 3, base + 4]
  let staffId = base + 100
  const staff = []
  for (const org of ORG) {
    for (let i = 0; i < 3; i++) {
      const id = staffId++
      const active = r.chance(0.9)
      const deleted = r.chance(0.05)
      world.staff.set(id, { organization_id: org, is_active: active, deleted })
      staff.push(id)
    }
  }
  // Nick Zalo (mỗi nick có thể gắn nhiều tài khoản trong cùng tổ chức: cùng nick V657).
  const nicks = []
  let zaId = base + 1000
  for (let i = 0; i < 18; i++) {
    const uid = r.chance(0.1) ? ` N${base}_${i} ` : `N${base}_${i}`
    world.zaloAccounts.set(zaId, uid)
    nicks.push({ id: zaId++, uid: uid.trim() })
  }
  let chatId = base + 2000
  const chatByNick = new Map()
  for (const nk of nicks) {
    if (!r.chance(0.5)) continue
    world.chatAccounts.set(chatId, { zalo_id: nk.uid, global_id: `GN${nk.uid}` })
    chatByNick.set(nk.uid, chatId++)
  }
  const typeVariants = ['zalo', 'zalo', 'zalo', 'zalo', 'Zalo', ' ZALO ', 'zalo\t', 'facebook', 'email', '']
  let accId = base + 3000
  const accounts = []
  for (let i = 0; i < 46; i++) {
    const owner = r.pick(staff)
    const st = world.staff.get(owner)
    const nk = r.chance(0.8) ? r.pick(nicks) : null
    const org = r.chance(0.05) ? null : (r.chance(0.04) ? r.pick(ORG) : st.organization_id)
    world.accounts.set(accId, {
      name: r.chance(0.1) ? null : `tk ${i}${r.chance(0.1) ? ' 😀' : ''}`, flatform_type: r.pick(typeVariants),
      is_delete: r.chance(0.07) ? true : (r.chance(0.3) ? null : false), staff_id: r.chance(0.04) ? r.pick(staff) : owner, organization_id: org,
      zalo_account_id: nk && r.chance(0.85) ? nk.id : null,
    })
    if (nk && chatByNick.has(nk.uid) && r.chance(0.6)) {
      world.chatLinks.push({ chat_zalo_account_id: chatByNick.get(nk.uid), organization_id: r.chance(0.9) ? org : r.pick(ORG), auto_account_id: accId })
    }
    accounts.push({ id: accId++, nick: nk })
  }
  // Người nhận: Global ID chung, Zalo ID riêng theo nick.
  const people = []
  for (let i = 0; i < 260; i++) {
    const gid = r.chance(0.85) ? `G${base}P${i}` : null
    const uidByNick = new Map()
    for (const nk of nicks) uidByNick.set(nk.uid, r.digits(r.pick([16, 17, 18, 19, 19, 19])))
    people.push({ gid, uidByNick, name: r.pick(NAMES) })
  }
  const nickUid = acc => acc.nick?.uid ?? `solo${acc.id}`
  const uidOf = (person, acc) => {
    const key = nickUid(acc)
    if (!person.uidByNick.has(key)) person.uidByNick.set(key, r.digits(19))
    return person.uidByNick.get(key)
  }
  const blockedVals = [1, 1, 1, 0, 0, null, null, 2, -1]
  const usedZu = new Set()
  for (const acc of accounts) {
    for (const person of r.shuffle(people).slice(0, r.int(0, 90))) {
      const rawUid = uidVariant(r, uidOf(person, acc), 0.15)
      const key = `${acc.id}|${rawUid}`
      if (usedZu.has(key)) continue
      usedZu.add(key)
      const gidChoice = r.int(0, 9)
      const gid = gidChoice < 6 ? person.gid : (gidChoice === 6 ? (person.gid ? ` ${person.gid} ` : null) : (gidChoice === 7 ? '' : (gidChoice === 8 ? `GVIEW${acc.id}` : `GX${r.digits(6)}`)))
      const rawKind = r.int(0, 8)
      const raw = rawKind === 0 ? {} : rawKind === 1 ? { userId: 'u' } : rawKind === 2 ? { zaloGroupId: 'g' } : rawKind === 3 ? { zaloGroupId: 'g', username: 'x' }
        : rawKind === 4 ? { globalId: gid ?? 'x' } : rawKind === 5 ? { globalId: 'OTHER' } : rawKind === 6 ? { globalId: 12345 } : rawKind === 7 ? { userId: 'u', globalId: ` ${gid ?? ''} ` } : { globalId: null }
      world.zaloUsers.push({ account_id: acc.id, zalo_uid: rawUid, display_name: r.chance(0.7) ? person.name : r.pick(NAMES), zalo_name: r.pick(NAMES),
        username: r.chance(0.5) ? null : r.pick(NAMES), is_blocked: r.chance(0.18) ? r.pick(blockedVals) : (r.chance(0.6) ? null : 0),
        global_id: gid, is_fr: r.pick([1, 1, 0, null]), raw })
    }
  }
  const usedCu = new Set()
  for (const [nickId, chat] of chatByNick) {
    const fakeAcc = { nick: { uid: nickId } }
    for (const person of r.shuffle(people).slice(0, r.int(0, 60))) {
      const zid = r.chance(0.08) ? uidVariant(r, uidOf(person, fakeAcc), 1) : uidOf(person, fakeAcc)
      const key = `${chat}|${zid}`
      if (usedCu.has(key)) continue
      usedCu.add(key)
      world.chatUsers.push({ chat_zalo_account_id: chat, zalo_id: zid, global_id: r.chance(0.8) ? person.gid : r.pick([null, '', ' ', `GC${r.digits(5)}`]),
        display_name: r.pick(NAMES), zalo_name: r.pick(NAMES), alias_name: r.chance(0.3) ? r.pick(NAMES) : null, is_blocked: r.pick([true, true, false, false, null]) })
    }
  }
  // Chiến dịch + data.
  const actions = ['zalo_message_group_member', 'zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer', 'zalo_message_phone', 'facebook_group_post']
  const statuses = ['chờ xử lý', 'chờ xử lý', 'tạm dừng', 'đang chạy', 'hoàn thành']
  const extras = [{}, {}, { zaloSkipBlockedByAccount: false }, { zaloSkipBlockedByAccount: true }, { zaloSkipBlockedByAccount: 'false' }, { zaloSkipBlockedByAccount: null },
    { zaloSkipBlockedByAccount: 0 }, [], 'x', null, { zaloFriendTargetMode: 'all_friends' }, { zaloFriendTargetMode: 'selected' }]
  const inputStatuses = ['chờ xử lý', 'chờ xử lý', 'chờ xử lý', 'hoàn thành', 'tạm dừng', 'đang chạy', 'chờ xử lý'.normalize('NFD'), 'Chờ xử lý']
  let campId = base + 5000
  let inputId = base * 10
  for (let i = 0; i < 70; i++) {
    const owner = r.pick(staff)
    const ownAccounts = accounts.filter(a => world.accounts.get(a.id).staff_id === owner)
    const acc = ownAccounts.length && r.chance(0.9) ? r.pick(ownAccounts) : (r.chance(0.5) ? r.pick(accounts) : null)
    const id = campId++
    world.campaigns.set(id, {
      action_id: r.pick(actions), account_id: acc ? acc.id : null, status: r.pick(statuses), is_delete: r.chance(0.05) ? true : (r.chance(0.3) ? null : false),
      extra: r.pick(extras), staff_id: owner, organization_id: r.chance(0.08) ? null : (r.chance(0.03) ? r.pick(ORG) : world.staff.get(owner).organization_id),
      mode: r.pick(['direct', 'direct', 'direct', 'data_group', 'Direct', ' direct']),
    })
    const n = i === 0 && r.chance(0.4) ? r.pick([5000, 5001, 4999]) : r.int(0, 140)
    for (let k = 0; k < n; k++) {
      let uid
      if (acc && r.chance(0.75)) uid = uidVariant(r, uidOf(r.pick(people), acc))
      else if (r.chance(0.5)) uid = r.pick(JUNK_UIDS)
      else uid = r.chance(0.5) ? null : r.digits(19)
      world.inputs.push({ id: inputId++, campaign_id: id, uid, status: n >= 4999 ? 'chờ xử lý' : r.pick(inputStatuses), is_delete: r.chance(0.04) ? true : (r.chance(0.3) ? null : false), note: null })
    }
  }
  return { staff, accounts: accounts.map(a => a.id), people, nicks, uidOf, accountObjs: accounts }
}

/** Nạp mẫu dữ liệu thật đã xuất (thư mục --real), lấy ngẫu nhiên một phần, kèm một ít sai lệch cố ý. */
function realWorld(r, world, dir, opts = {}) {
  const read = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
  const A = read('worldA.json')
  const keepCampaign = new Set(A.campaigns.filter(() => r.chance(opts.campaignShare ?? 0.6)).map(c => c.id))
  for (const s of A.staff) world.staff.set(s.id, { organization_id: s.organization_id, is_active: s.is_active, deleted: s.deleted })
  for (const a of A.accounts) world.accounts.set(a.id, { name: a.name, flatform_type: a.flatform_type, is_delete: a.is_delete, staff_id: a.staff_id, organization_id: a.organization_id, zalo_account_id: a.zalo_account_id })
  for (const z of A.zalo_accounts) world.zaloAccounts.set(z.id, z.zalo_uid)
  for (const c of A.chat_accounts) world.chatAccounts.set(c.id, { zalo_id: c.zalo_id, global_id: c.global_id })
  for (const l of A.chat_links) world.chatLinks.push({ chat_zalo_account_id: l.chat_zalo_account_id, organization_id: l.organization_id, auto_account_id: l.auto_account_id })
  for (const c of A.campaigns) {
    if (!keepCampaign.has(c.id)) continue
    world.campaigns.set(c.id, { action_id: c.action_id, account_id: c.account_id, status: c.status, is_delete: c.is_delete, extra: c.extra ?? {},
      staff_id: c.staff_id, organization_id: c.organization_id, mode: c.data_target_source_mode })
  }
  const mutate = opts.mutate ?? 0.03
  const mutations = []
  for (const d of read('inputs.json')) {
    if (!keepCampaign.has(d.campaign_id)) continue
    let uid = d.uid
    if (uid !== null && r.chance(mutate)) { const v = uidVariant(r, uid, 1); mutations.push(['input', d.id, uid, v]); uid = v }
    world.inputs.push({ id: d.id, campaign_id: d.campaign_id, uid, status: d.status, is_delete: d.is_delete, note: null })
  }
  const zuSeen = new Set()
  const pushZu = z => {
    if (zuSeen.has(z.id) || !world.accounts.has(z.account_id)) return
    zuSeen.add(z.id)
    let isBlocked = z.is_blocked
    if (r.chance(mutate)) { isBlocked = r.pick([1, 0, null]); mutations.push(['zu_blocked', z.id, z.is_blocked, isBlocked]) }
    world.zaloUsers.push({ ...z, is_blocked: isBlocked })
  }
  for (const z of read('zu_friends.json')) pushZu({ id: z.id, account_id: z.account_id, zalo_uid: z.zalo_uid, display_name: z.dn, zalo_name: z.zn, username: z.un, is_blocked: z.is_blocked, global_id: z.global_id, is_fr: z.is_fr, raw: z.raw ?? {} })
  for (const z of read('zu_inputs.json')) {
    const raw = {}
    if (z[6]) raw.zaloGroupId = 'g'
    if (z[7]) raw.userId = 'u'
    if (z[8] !== null) raw.globalId = z[8]
    pushZu({ id: z[0], account_id: z[1], zalo_uid: z[2], is_blocked: z[3], is_fr: z[4], global_id: z[5], raw, display_name: z[9], zalo_name: null, username: null })
  }
  // (account_id, zalo_uid) là khoá duy nhất: bỏ dòng trùng (do lấy theo hai đường).
  const zuKey = new Set()
  world.zaloUsers = world.zaloUsers.filter(z => { const k = `${z.account_id}|${z.zalo_uid}`; if (zuKey.has(k)) return false; zuKey.add(k); return true })
  const cuSeen = new Set()
  const chatIds = new Set(world.chatAccounts.keys())
  for (const u of [...read('chat_blocked.json'), ...read('chat_inputs.json')]) {
    if (cuSeen.has(u[0])) continue
    cuSeen.add(u[0])
    if (!chatIds.has(u[1])) continue
    let isBlocked = u[4]
    if (r.chance(mutate)) { isBlocked = r.pick([true, false, null]); mutations.push(['chat_blocked', u[0], u[4], isBlocked]) }
    world.chatUsers.push({ chat_zalo_account_id: u[1], zalo_id: u[2], global_id: u[3], is_blocked: isBlocked, alias_name: u[5], display_name: u[6], zalo_name: u[7] })
  }
  const cuKey = new Set()
  world.chatUsers = world.chatUsers.filter(u => { const k = `${u.chat_zalo_account_id}|${u.zalo_id}`; if (cuKey.has(k)) return false; cuKey.add(k); return true })
  return { mutations, campaigns: [...keepCampaign] }
}

module.exports = { rng, synthWorld, realWorld, uidVariant, JUNK_UIDS, ODD, World }
