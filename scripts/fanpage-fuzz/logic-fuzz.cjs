#!/usr/bin/env node
// Kiểm thử lặp phần logic form đăng fanpage (docs/FANPAGE_PLAN.md bản 3, mục 0): chia Page theo nick, luật media 1 video, giới hạn 100 MB,
// quy cách Reels. Mỗi vòng sinh ca mới từ hạt giống: data thật (mẫu chỉ đọc, để ngoài repo), data mẫu, ca mô phỏng và data sai lệch cố ý;
// so với một mô hình viết độc lập theo phương án, cộng các bất biến.
//   node scripts/fanpage-fuzz/logic-fuzz.cjs --seed N [--cases 3000] [--real <thư mục có campaigns.json + pages.json>]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { rng, loadTs, argValue } = require('./common.cjs')

const SEED = Number(argValue('--seed', '1'))
const CASES = Number(argValue('--cases', '3000'))
const REAL = argValue('--real', '')
const MB = 1024 * 1024

// ---------------------------------------------------------------- Mô hình độc lập (viết lại từ phương án, không chép code app)
// Mã Page so khớp: số Page lấy từ mọi cách viết link Facebook của Page (www / m / web / mbasic, profile.php?id=, /pages/<tên>/<số>, có / không
// dấu "/" cuối, kèm ?ref=…); tên Page dạng chữ so không phân biệt hoa thường; khoảng trắng hai đầu bỏ.
function modelKey(value) {
  let text = String(value ?? '').trim()
  if (!text) return ''
  if (/^(https?:)?\/\//i.test(text) || /^(www\.|m\.|web\.|mbasic\.)?(facebook|fb)\.com\//i.test(text)) {
    let url
    try { url = new URL(/^https?:/i.test(text) ? text : 'https://' + text.replace(/^\/\//, '')) } catch { return text.toLowerCase() }
    if (!/(^|\.)(facebook|fb)\.com$/i.test(url.hostname)) return text.toLowerCase()
    const id = url.searchParams.get('id')
    if (/^profile\.php$/i.test(url.pathname.replace(/^\/+/, '')) && id && /^\d+$/.test(id)) return id
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] && parts[0].toLowerCase() === 'pages') {
      const last = parts[parts.length - 1]
      return /^\d+$/.test(last) ? last : (parts[1] || '').toLowerCase()
    }
    if (parts[0] && /^(groups|people|watch|story\.php|permalink\.php|photo|photo\.php|reel|share|events|marketplace)$/i.test(parts[0])) return text.toLowerCase()
    return (parts[0] || '').toLowerCase()
  }
  return /^\d+$/.test(text) ? text : text.toLowerCase()
}

function modelResolve({ accountIds, rows, lists, accepted }) {
  if (accountIds.length <= 1) return { kind: 'ok', rowsByAccount: new Map(accountIds.map(id => [id, rows.slice()])) }
  for (const id of accountIds) {
    if (!Array.isArray(lists.get(id))) return { kind: 'error', reason: 'unreadable', accountId: id }
  }
  const keys = new Map(accountIds.map(id => {
    const set = new Set()
    for (const c of lists.get(id)) {
      if (!c || c.contactType !== 'page') continue
      for (const k of [modelKey(c.uid), modelKey(c.url)]) if (k) set.add(k)
    }
    return [id, set]
  }))
  for (const id of accountIds) if (keys.get(id).size === 0) return { kind: 'error', reason: 'not_scanned', accountId: id }
  const rowsByAccount = new Map(accountIds.map(id => [id, []]))
  const unassigned = []
  for (const row of rows) {
    const k = modelKey(row.uid)
    const owner = k ? accountIds.find(id => keys.get(id).has(k)) : undefined
    if (owner === undefined) unassigned.push(row)
    else rowsByAccount.get(owner).push(row)
  }
  if (unassigned.length === rows.length) return { kind: 'error', reason: 'all_unassigned' }
  const empty = accountIds.filter(id => rowsByAccount.get(id).length === 0)
  if ((unassigned.length > 0 || empty.length > 0) && !accepted) return { kind: 'confirm', unassigned, empty, rowsByAccount }
  return { kind: 'ok', rowsByAccount, unassigned }
}

// ---------------------------------------------------------------- Sinh ca
function makeGenerator(r, real) {
  const realStaff = real ? groupRealByStaff(real) : []
  const urlForms = id => {
    const forms = [`https://www.facebook.com/${id}`, `https://m.facebook.com/${id}/`, `https://web.facebook.com/${id}?ref=bookmarks`,
      `facebook.com/${id}`, ` ${id} `, `https://www.facebook.com/profile.php?id=${id}`, `https://www.facebook.com/pages/Ten-Page/${id}`]
    return r.pick(forms)
  }
  function synthetic() {
    const nickCount = r.int(1, 4)
    const accountIds = r.shuffle([11, 12, 13, 14, 15]).slice(0, nickCount)
    const pool = Array.from({ length: r.int(1, 12) }, () => r.bool(0.85) ? String(r.int(1e14, 9.99e14)) : r.pick(['shophoamai', 'Tiem.Banh', 'cafe_gio']))
    const lists = new Map()
    for (const id of accountIds) {
      const own = pool.filter(() => r.bool(0.45))
      lists.set(id, own.map(uid => ({ contactType: 'page', uid, name: 'Page ' + uid, url: r.bool(0.7) ? `https://www.facebook.com/${uid}` : '' })))
    }
    const rows = Array.from({ length: r.int(1, 10) }, () => {
      const known = r.pick(pool)
      const uid = r.bool(0.75) ? known : r.bool(0.5) ? String(r.int(1e14, 9.99e14)) : urlForms(known)
      return { uid, name: 'Dòng ' + uid }
    })
    return { kind: 'synthetic', accountIds, lists, rows }
  }
  function malformed() {
    const base = synthetic()
    const id = r.pick(base.accountIds)
    const mode = r.pick(['throw', 'null', 'object', 'empty', 'junk-contacts', 'junk-rows', 'dup-rows', 'url-only-contacts'])
    if (mode === 'throw') base.lists.set(id, 'THROW')
    if (mode === 'null') base.lists.set(id, null)
    if (mode === 'object') base.lists.set(id, { rows: [] })
    if (mode === 'empty') base.lists.set(id, [])
    if (mode === 'junk-contacts') {
      base.lists.set(id, [...(Array.isArray(base.lists.get(id)) ? base.lists.get(id) : []), null, { contactType: 'group', uid: '999', name: 'Nhóm' },
        { contactType: 'page', uid: null, name: 'Không mã', url: null }, { contactType: 'page', uid: '   ', name: 'Trắng' },
        { contactType: 'page', uid: 12345, name: 'Số' }])
    }
    if (mode === 'junk-rows') base.rows.push({ uid: null, name: 'Không mã' }, { uid: '   ', name: '' }, { uid: 'https://www.facebook.com/groups/123/', name: 'Nhóm' },
      { uid: 'httpsnhadeptechhome.vn', name: 'Sai link' }, { uid: 9876543210, name: 'Số' })
    if (mode === 'dup-rows' && base.rows.length) base.rows.push({ ...base.rows[0] }, { ...base.rows[0], uid: ` ${base.rows[0].uid} ` })
    if (mode === 'url-only-contacts') {
      base.lists.set(id, (Array.isArray(base.lists.get(id)) ? base.lists.get(id) : []).map(c => c && ({ ...c, uid: '', url: c.url || `https://www.facebook.com/${c.uid}` })))
    }
    base.kind = 'malformed:' + mode
    return base
  }
  function fromReal() {
    const staff = r.pick(realStaff)
    const nickCount = Math.min(staff.accounts.length, r.int(1, 4))
    const accountIds = r.shuffle(staff.accounts).slice(0, nickCount)
    const lists = new Map(accountIds.map(id => [id, (real.pagesByAcc.get(id) || []).map(p => ({ contactType: 'page', uid: p.uid, name: p.name, url: p.url }))]))
    const campaign = r.pick(staff.campaigns)
    const rows = (campaign.rows || []).slice(0, r.int(1, 30)).map(row => ({ uid: row.uid, name: row.name }))
    // Thêm Page của nick khác cùng nhân viên và cách viết link khác của Page đã có.
    for (const id of r.shuffle(staff.accounts).slice(0, 2)) {
      for (const p of (real.pagesByAcc.get(id) || []).slice(0, r.int(0, 3))) rows.push({ uid: r.bool(0.7) ? p.uid : urlForms(p.uid), name: p.name })
    }
    if (rows.length === 0) rows.push({ uid: '100000000000001', name: 'Page lạ' })
    return { kind: 'real', accountIds, lists, rows: r.shuffle(rows) }
  }
  return () => {
    const roll = r.next()
    if (real && roll < 0.45) return fromReal()
    if (roll < 0.75) return synthetic()
    return malformed()
  }
}

function groupRealByStaff(real) {
  const byStaff = new Map()
  for (const c of real.campaigns) {
    if (!c.acc || !c.staff) continue
    const s = byStaff.get(c.staff) || { accounts: new Set(), campaigns: [] }
    s.accounts.add(c.acc)
    s.campaigns.push(c)
    byStaff.set(c.staff, s)
  }
  return [...byStaff.values()].filter(s => s.campaigns.some(c => (c.rows || []).length)).map(s => ({ ...s, accounts: [...s.accounts] }))
}

function loadReal(dir) {
  if (!dir) return null
  const campaigns = JSON.parse(fs.readFileSync(path.join(dir, 'campaigns.json'), 'utf8'))
  const pages = JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf8')).filter(p => !p.del)
  const pagesByAcc = new Map()
  for (const p of pages) pagesByAcc.set(p.acc, [...(pagesByAcc.get(p.acc) || []), p])
  return { campaigns, pagesByAcc }
}

// ---------------------------------------------------------------- Kiểm
async function main() {
  const r = rng(SEED)
  const shared = await loadTs('src/shared/facebookPagePost.ts')
  const assign = await loadTs('src/renderer/src/components/CampaignPanels/pagePostAssignment.ts')
  const media = await loadTs('src/renderer/src/components/CampaignPanels/pagePostMedia.ts')
  globalThis.window = { electronAPI: { platform: 'linux', fileExists: p => !String(p).includes('missing'), getPathForFile: f => f.__path } }
  const local = await loadTs('src/renderer/src/components/CampaignPanels/localCampaignMedia.ts')
  const types = await loadTs('src/shared/types.ts')
  const real = loadReal(REAL)
  const gen = makeGenerator(r, real)
  const problems = []
  const note = (kind, detail) => { if (problems.length < 40) problems.push({ kind, detail }) }
  const stats = { cases: 0, kinds: {}, outcomes: {} }

  // 1. Chia Page theo nick: code form so với mô hình.
  for (let i = 0; i < CASES; i++) {
    const c = gen()
    stats.cases++
    stats.kinds[c.kind] = (stats.kinds[c.kind] || 0) + 1
    const listPages = async id => {
      const v = c.lists.get(id)
      if (v === 'THROW') throw new Error('mạng')
      return v
    }
    const nameOf = id => `Nick ${id}`
    const listsForModel = new Map(c.accountIds.map(id => [id, c.lists.get(id) === 'THROW' ? null : c.lists.get(id)]))
    const accepted = r.bool(0.3)
    let got
    let firstSignature = null
    try {
      got = await assign.resolvePagePostAssignment({ accountIds: c.accountIds, rows: c.rows, nameOf, acceptedSignature: null, listPages })
      if (got.kind === 'confirm' && accepted) {
        firstSignature = got.signature
        got = await assign.resolvePagePostAssignment({ accountIds: c.accountIds, rows: c.rows, nameOf, acceptedSignature: got.signature, listPages })
      }
    } catch (error) {
      note('ném lỗi', { kind: c.kind, nicks: c.accountIds.length, error: String(error && error.message || error) })
      continue
    }
    const want = modelResolve({ accountIds: c.accountIds, rows: c.rows, lists: listsForModel, accepted })
    stats.outcomes[want.kind] = (stats.outcomes[want.kind] || 0) + 1
    const show = rows => rows.map(x => String(x.uid))
    const describe = res => res.kind === 'ok'
      ? { kind: 'ok', rows: Object.fromEntries([...res.rowsByAccount.entries()].map(([k, v]) => [k, show(v)])) }
      : res.kind === 'error' ? { kind: 'error', message: res.message ?? res.reason } : { kind: res.kind }
    if (got.kind !== want.kind) {
      note('kết quả khác mô hình', { kind: c.kind, nicks: c.accountIds, rows: show(c.rows), got: describe(got), want: describe(want), accepted })
      continue
    }
    if (got.kind === 'ok') {
      const gotMap = Object.fromEntries([...got.rowsByAccount.entries()].map(([k, v]) => [k, show(v)]))
      const wantMap = Object.fromEntries([...want.rowsByAccount.entries()].filter(([k, v]) => c.accountIds.length === 1 || v.length || true).map(([k, v]) => [k, show(v)]))
      try { assert.deepEqual(gotMap, wantMap) } catch {
        note('chia Page khác mô hình', { kind: c.kind, nicks: c.accountIds, rows: show(c.rows), got: gotMap, want: wantMap })
      }
      // Bất biến: không dòng nào nhân đôi / tự sinh; nick chỉ nhận dòng có trong data.
      const flat = [...got.rowsByAccount.values()].flat()
      if (flat.some(row => !c.rows.includes(row))) note('dòng lạ trong kết quả', { kind: c.kind })
      if (new Set(flat).size !== flat.length) note('một dòng giao hai nick', { kind: c.kind })
    }
    if (got.kind === 'error') {
      const nickName = want.accountId !== undefined ? `Nick ${want.accountId}` : ''
      const expected = want.reason === 'unreadable' ? `Không đọc được danh sách Page của nick "${nickName}". Vui lòng thử lại.`
        : want.reason === 'not_scanned' ? `Nick "${nickName}" chưa có danh sách Page. Bấm "Chọn page" để lấy danh sách Page của nick này rồi lưu lại.`
          : 'Không Page nào trong danh sách thuộc nick đã chọn. Thêm nick quản lý các Page này vào ô Tài khoản.'
      if (got.message !== expected) note('câu lỗi khác', { kind: c.kind, got: got.message, want: expected })
    }
    if (got.kind === 'confirm') {
      const names = [...new Set(want.unassigned.map(row => String(row.name || row.uid || '').trim() || 'Page'))]
      for (const name of names.slice(0, 3)) if (!got.message.includes(`"${name}"`)) note('hỏi thiếu tên Page', { name, message: got.message })
      for (const name of names) if (got.message.split(`"${name}"`).length > 2) note('hỏi lặp tên Page', { name, message: got.message })
      if (want.unassigned.length && !got.title.startsWith(`${names.length} Page`)) note('tiêu đề đếm sai số Page', { title: got.title, names })
      for (const id of want.empty) if (!got.message.includes(`"Nick ${id}"`)) note('hỏi thiếu nick không có Page', { id, message: got.message })
      if (want.empty.length > 1 && !got.message.includes('Các nick ')) note('câu nhiều nick không có Page sai số nhiều', { message: got.message })
      // Lưu lại với lựa chọn đã đồng ý thì không hỏi lại.
      const again = await assign.resolvePagePostAssignment({ accountIds: c.accountIds, rows: c.rows, nameOf, acceptedSignature: got.signature, listPages })
      if (again.kind !== 'ok') note('đồng ý rồi vẫn hỏi', { kind: c.kind, again: again.kind })
    }
    void firstSignature
  }

  // 2. Luật media 1 video: chuỗi thêm ngẫu nhiên, khách chọn ngẫu nhiên; danh sách không bao giờ trộn ảnh + video, chế độ "tất cả" ≤ 1 video.
  const isVideo = item => /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(String(item.name || item.localPath || ''))
  for (let i = 0; i < CASES; i++) {
    let list = []
    const option = r.pick(['all', 'random', 'none'])
    for (let step = 0; step < r.int(1, 6); step++) {
      const additions = Array.from({ length: r.int(1, 4) }, (_, k) => {
        const video = r.bool(0.35)
        const name = `${video ? 'clip' : 'anh'}-${step}-${k}-${r.int(1, 5)}.${video ? r.pick(['mp4', 'MOV', 'webm']) : r.pick(['jpg', 'PNG', 'webp'])}`
        return { name, localPath: '/tmp/' + name }
      })
      const fresh = additions.filter(a => !list.some(b => b.localPath === a.localPath)).filter((a, idx, arr) => arr.findIndex(b => b.localPath === a.localPath) === idx)
      if (!fresh.length) continue
      const plan = media.planPagePostMediaAddition(list, fresh, option === 'none' ? 'all' : option, isVideo)
      if (plan.kind === 'ok') {
        const hasVideo = plan.list.some(isVideo)
        if (!hasVideo && plan.list.length !== list.length + fresh.length) note('media: thêm ảnh bị mất ảnh', { before: list.length, fresh: fresh.length, after: plan.list.length })
        if (hasVideo && !fresh.some(isVideo)) note('media: kế hoạch ok mà danh sách có video cũ lẫn', {})
        list = plan.list
      } else if (plan.kind === 'video_over_images') {
        if (!fresh.some(isVideo)) note('media: hỏi video mà không thêm video', {})
        list = r.bool(0.5) ? plan.useVideo : plan.keepImages
      } else {
        if (!fresh.some(item => !isVideo(item))) note('media: hỏi ảnh mà không thêm ảnh', {})
        list = r.bool(0.5) ? plan.useImages : plan.keepVideo
      }
      const v = list.filter(isVideo).length
      if (v > 0 && list.length !== v) note('media: danh sách trộn ảnh + video', { list: list.map(x => x.name) })
      if ((option === 'all' || option === 'none') && v > 1) note('media: chế độ gửi tất cả có hơn 1 video', { list: list.map(x => x.name) })
      if (new Set(list.map(x => x.localPath)).size !== list.length) note('media: trùng tệp', {})
    }
  }

  // 3. Chọn tệp trên máy: video > 100 MB bị chặn đúng câu, ảnh không bị giới hạn 100 MB, video ≤ 100 MB qua.
  for (let i = 0; i < Math.min(CASES, 2000); i++) {
    const video = r.bool(0.6)
    const ext = video ? r.pick(['mp4', 'MP4', 'mov', 'm4v', 'webm']) : r.pick(['jpg', 'png', 'JPEG'])
    const size = r.pick([0, 1, 100 * MB - 1, 100 * MB, 100 * MB + 1, r.int(1, 300) * MB, 25 * MB + 1, 26 * MB])
    const name = `tệp ${r.int(1, 99)} "x".${ext}`
    const file = { name, size, type: r.bool(0.3) ? '' : video ? 'video/mp4' : 'image/jpeg', __path: '/home/u/' + name }
    const res = local.selectLocalCampaignMedia([file], { mode: 'image-video', actionId: 'facebook_page_post', target: 'post', videoMaxBytes: 100 * MB })
    if (video && size > 100 * MB) {
      if (res.snapshots.length || res.failures[0] !== shared.pageVideoTooLargeMessage(name, size)) note('100 MB: video lớn không bị chặn đúng câu', { name, size, res })
    } else if (video) {
      if (!res.snapshots.length) note('100 MB: video hợp lệ bị chặn', { name, size, res })
    } else if (!video && size <= types.MEDIA_IMAGE_MAX_SIZE_BYTES && !res.snapshots.length) note('ảnh hợp lệ bị chặn', { name, size, res })
    else if (!video && size > types.MEDIA_IMAGE_MAX_SIZE_BYTES && res.snapshots.length) note('ảnh quá giới hạn ảnh vẫn qua', { name, size })
  }

  // 4. Reels: mô hình quy cách so với checkPageReelsVideo, cả thông tin video sai lệch (NaN, âm, 0, xoay).
  for (let i = 0; i < Math.min(CASES, 3000); i++) {
    const meta = r.bool(0.1) ? null : {
      durationSeconds: r.pick([NaN, -1, 0, 2.9, 2.96, 3, 45, 90, 90.4, 90.6, 120, r.int(1, 200) + r.next()]),
      width: r.pick([0, -5, NaN, 540, 539, 720, 1080, 1920, 3840, r.int(100, 4000)]),
      height: r.pick([0, NaN, 960, 959, 1280, 1920, 1080, 2160, r.int(100, 4000)])
    }
    const got = shared.checkPageReelsVideo(meta, 'v.mp4')
    const d = meta && Number(meta.durationSeconds)
    const w = meta && Math.round(Number(meta.width)), h = meta && Math.round(Number(meta.height))
    let wantError = false
    if (meta && Number.isFinite(d) && d > 0 && (d < 2.95 || d > 90.5)) wantError = true
    if (meta && w > 0 && h > 0 && (Math.min(w, h) < 540 || Math.max(w, h) < 960 || w / h < 9 / 16 - 0.01 || w / h > 16 / 9 + 0.01)) wantError = true
    if (!!got.error !== wantError) note('Reels: chặn khác mô hình', { meta, got })
    if (got.error && got.warning) note('Reels: vừa chặn vừa nhắc', { meta })
  }

  const ok = problems.length === 0
  console.log(JSON.stringify({ seed: SEED, cases: stats.cases, kinds: stats.kinds, outcomes: stats.outcomes, problems: problems.length }))
  for (const p of problems.slice(0, 15)) console.log('VẤN ĐỀ', p.kind, JSON.stringify(p.detail).slice(0, 600))
  console.log(ok ? `logic-fuzz seed ${SEED}: sạch` : `logic-fuzz seed ${SEED}: ${problems.length} vấn đề`)
  process.exit(ok ? 0 : 1)
}

main().catch(error => { console.error(error); process.exit(2) })
