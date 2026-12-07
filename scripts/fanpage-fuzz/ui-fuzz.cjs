#!/usr/bin/env node
// Kiểm thử lặp giao diện đăng fanpage nhiều nick (docs/FANPAGE_PLAN.md bản 3, mục 0): form Desktop thật (scripts/fanpage-form-ui-smoke.tsx)
// trong Chromium với IPC giả; mỗi ca chọn ngẫu nhiên 1–4 nick, danh sách Page của từng nick lấy từ mẫu thật (Page dùng chung giữa nick,
// tên có ký tự lạ) cộng dữ liệu lệch cố ý (nick đọc danh sách lỗi, nick chưa lấy Page, trùng tên nick, Page trùng trong một nick), bấm ngẫu
// nhiên trong hộp "Chọn page", lưu, rồi đối chiếu với mô hình độc lập: nhóm Page theo nick, dòng đếm, dòng tóm tắt, câu hỏi, chiến dịch tạo ra.
//   node scripts/fanpage-fuzz/ui-fuzz.cjs --seed N [--cases 10] [--real <thư mục mẫu thật>]   (FANPAGE_UI_CHROMIUM=<Chrome>)
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')
const { ROOT, rng, argValue } = require('./common.cjs')

const SEED = Number(argValue('--seed', '1'))
const CASES = Number(argValue('--cases', '10'))
const REAL = argValue('--real', '')

function realPages(dir) {
  if (!dir) return []
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf8')).filter(p => !p.del) } catch { return [] }
}

const NAMES = ['Ngọc Anh', 'Minh Hà', 'Thu Trang', 'Hoàng "Bin"', 'Đức 🐉', 'Lan Ánh', 'Ngọc Anh']

/** Dữ liệu một ca: nick, thứ tự chọn, danh sách Page của từng nick (theo mẫu thật + lệch cố ý). */
function makeCase(r, pool) {
  const byAcc = new Map()
  for (const p of pool) { if (!byAcc.has(p.acc)) byAcc.set(p.acc, []); byAcc.get(p.acc).push(p) }
  const realAccs = [...byAcc.keys()]
  const count = r.int(1, 4)
  const accounts = []
  const pages = {}
  const used = new Set()
  for (let i = 0; i < count; i++) {
    const id = 300 + i
    accounts.push({ id, name: r.pick(NAMES) })
    const mode = r.pick(['real', 'real', 'real', 'shared', 'empty', 'error'])
    let list = []
    if ((mode === 'real' || mode === 'shared') && realAccs.length) {
      let acc = r.pick(realAccs)
      for (let t = 0; t < 5 && used.has(acc); t++) acc = r.pick(realAccs)
      used.add(acc)
      list = r.shuffle(byAcc.get(acc)).slice(0, r.int(1, 8))
    } else if (mode === 'real' || mode === 'shared') {
      list = Array.from({ length: r.int(1, 5) }, () => ({ uid: String(1e14 + r.int(1, 1e8)), name: 'Page ' + r.int(1, 99), url: '' }))
    }
    // Page dùng chung với nick trước (như 52 Page dùng chung trong mẫu thật).
    if (mode === 'shared' && i > 0) {
      const prev = pages[300 + r.int(0, i - 1)]
      if (Array.isArray(prev) && prev.length) list = [...list, ...r.shuffle(prev).slice(0, r.int(1, Math.min(3, prev.length)))]
    }
    if (mode === 'error') { pages[id] = 'error'; continue }
    const contacts = list.map((p, k) => ({ id: id * 1000 + k, accountId: id, contactType: 'page', uid: String(p.uid), name: String(p.name || ''),
      url: p.url || `https://www.facebook.com/${p.uid}`, isDelete: false }))
    if (contacts.length && r.bool(0.15)) contacts.push({ ...contacts[0], id: id * 1000 + 999 })
    pages[id] = contacts
  }
  return { accounts, accountIds: r.shuffle(accounts.map(a => a.id)), pages }
}

/** Mô hình độc lập: mỗi Page (theo mã) thuộc nick đứng trước trong ô Tài khoản mà có Page đó. */
function model(c) {
  const owner = new Map()
  const name = new Map()
  for (const id of c.accountIds) {
    const list = Array.isArray(c.pages[id]) ? c.pages[id] : []
    for (const p of list) {
      if (!owner.has(p.uid)) { owner.set(p.uid, id); name.set(p.uid, p.name || p.uid) }
    }
  }
  const managers = new Map()
  for (const id of c.accountIds) for (const p of (Array.isArray(c.pages[id]) ? c.pages[id] : [])) {
    if (!managers.has(p.uid)) managers.set(p.uid, new Set())
    managers.get(p.uid).add(id)
  }
  const groups = new Map(c.accountIds.map(id => [id, [...owner].filter(([, o]) => o === id).map(([uid]) => uid)]))
  return { owner, name, groups, managers }
}

async function main() {
  const r = rng(SEED * 2654435761 + 1)
  const pool = realPages(REAL)
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'akaagent-fanpage-ui-fuzz-'))
  await build({ entryPoints: [path.join(ROOT, 'scripts/fanpage-form-ui-smoke.tsx')], outdir: directory, bundle: true, platform: 'browser', format: 'iife',
    jsx: 'automatic', target: 'chrome120', define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  fs.writeFileSync(path.join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="fanpage-form-ui-smoke.css"><body><div id="root"></div><script src="fanpage-form-ui-smoke.js"></script></body></html>')
  const browser = await chromium.launch({ ...(process.env.FANPAGE_UI_CHROMIUM ? { executablePath: process.env.FANPAGE_UI_CHROMIUM } : {}), args: ['--no-sandbox'] })
  const problems = []
  const stats = { cases: 0, nicks: 0, pages: 0, selected: 0, confirms: 0, campaigns: 0 }
  try {
    for (let n = 0; n < CASES; n++) {
      const c = makeCase(r, pool)
      const m = model(c)
      const nameOf = id => c.accounts.find(a => a.id === id).name
      const where = { seed: SEED, case: n, order: c.accountIds, kinds: c.accountIds.map(id => c.pages[id] === 'error' ? 'error' : (c.pages[id] || []).length) }
      const context = await browser.newContext({ viewport: { width: 1550, height: 1100 }, timezoneId: 'Asia/Ho_Chi_Minh' })
      await context.route(/^https?:/, route => route.abort())
      await context.addInitScript(fx => { window.__FANPAGE_FIXTURE__ = fx }, c)
      const page = await context.newPage()
      page.setDefaultTimeout(15000)
      try {
        await page.goto(pathToFileURL(path.join(directory, 'index.html')).href)
        await page.waitForFunction(() => window.fanpageSmoke)
        await page.getByPlaceholder('Nhập tên chiến dịch...').waitFor()
        await page.waitForTimeout(500)
        stats.cases++
        stats.nicks += c.accountIds.length
        const picker = page.getByRole('dialog', { name: 'Chọn page' })
        const chosen = new Set()
        const anyPages = [...m.groups.values()].some(list => list.length > 0)
        if (c.accountIds.length >= 2) {
          await page.getByRole('button', { name: 'Chọn page' }).click()
          await picker.waitFor()
          for (const id of c.accountIds) {
            const group = picker.locator(`[data-page-picker-account="${id}"]`)
            const labels = group.locator('label')
            const expected = m.groups.get(id)
            const shown = []
            for (let i = 0; i < await labels.count(); i++) shown.push((await labels.nth(i).locator('.schedule-hint').innerText()).split(' · ')[0].trim())
            if (JSON.stringify([...shown].sort()) !== JSON.stringify([...expected].sort())) {
              problems.push({ what: 'hộp chọn: nhóm Page của nick sai', nick: id, shown, expected, ...where })
              continue
            }
            const list = Array.isArray(c.pages[id]) ? c.pages[id] : []
            if (c.pages[id] === 'error') {
              const text = await group.innerText()
              if (!text.includes('Không đọc được danh sách Page của nick này.') || text.includes('chưa có danh sách Page')) {
                problems.push({ what: 'nick đọc danh sách Page lỗi: hộp chọn phải nói không đọc được (không phải "chưa có danh sách")', nick: id, text, ...where })
              }
              continue
            }
            if (!list.length) {
              const text = await group.innerText()
              if (!text.includes('Nick này chưa có danh sách Page.')) problems.push({ what: 'nick chưa có Page: thiếu câu "chưa có danh sách Page"', nick: id, ...where })
              continue
            }
            if (!expected.length) {
              if (!(await group.innerText()).includes('Các Page của nick này đã thuộc nick đứng trước.')) problems.push({ what: 'thiếu câu Page đã thuộc nick đứng trước', nick: id, ...where })
              continue
            }
            // Page dùng chung: dòng ghi nick khác cũng quản lý.
            for (let i = 0; i < shown.length; i++) {
              const others = [...m.managers.get(shown[i])].filter(x => x !== id)
              const hint = await labels.nth(i).locator('.schedule-hint').innerText()
              if (others.length && !hint.includes(`cũng quản lý · đăng bằng ${nameOf(id)}`)) problems.push({ what: 'thiếu ghi chú Page dùng chung', nick: id, hint, ...where })
              if (!others.length && hint.includes('cũng quản lý')) problems.push({ what: 'ghi chú dùng chung sai', nick: id, hint, ...where })
            }
            const how = r.pick(['all', 'some', 'none', 'some'])
            if (how === 'all') {
              await group.getByRole('button', { name: 'Chọn hết' }).click()
              for (const uid of shown) chosen.add(uid)
            } else if (how === 'some') {
              for (let i = 0; i < shown.length; i++) if (r.bool(0.5)) { await labels.nth(i).locator('input[type=checkbox]').click(); chosen.add(shown[i]) }
            }
          }
          const counts = c.accountIds.map(id => [id, m.groups.get(id).filter(uid => chosen.has(uid)).length]).filter(([, k]) => k > 0)
          const footerWant = `Đã chọn ${chosen.size} Page${chosen.size ? ' · ' + counts.map(([id, k]) => `${nameOf(id)} ${k}`).join(', ') : ''}`
          const footer = (await picker.locator('.modal-footer .schedule-hint').innerText()).trim()
          if (footer !== footerWant) problems.push({ what: 'hộp chọn: dòng đếm sai', footer, footerWant, ...where })
          stats.selected += chosen.size
          if (!chosen.size) {
            await picker.getByRole('button', { name: 'Hủy' }).click()
            await picker.waitFor({ state: 'detached' })
          } else {
            await picker.getByRole('button', { name: `Thêm ${chosen.size} Page` }).click()
            await picker.waitFor({ state: 'detached' })
            const summary = (await page.locator('[data-page-owner-summary]').innerText()).split('\n')[0].trim()
            const summaryWant = c.accountIds.map(id => `${nameOf(id)}: ${m.groups.get(id).filter(uid => chosen.has(uid)).length} Page`).join(' · ')
            if (summary !== summaryWant) problems.push({ what: 'bảng data: dòng tóm tắt theo nick sai', summary, summaryWant, ...where })
          }
        } else {
          // Một nick: nút "Chọn page" mở hộp chọn cũ của một nick (không chia); chỉ kiểm lưu thẳng bằng Page của nick đó.
          stats.pages += 0
        }
        stats.pages += [...m.groups.values()].reduce((a, l) => a + l.length, 0)
        if (c.accountIds.length < 2 || !chosen.size) { await context.close(); continue }
        // Lưu.
        await page.getByPlaceholder('Nhập tên chiến dịch...').fill(`Fanpage ngẫu nhiên ${n}`)
        await page.getByPlaceholder(/^Nhập nội dung/).first().fill('Bài đăng thử')
        await page.evaluate(() => { const s = window.fanpageSmoke.state; s.alerts.length = 0; s.confirms.length = 0; s.created.length = 0; s.inserted.length = 0 })
        await page.getByRole('button', { name: 'Lưu chiến dịch' }).click()
        await page.waitForFunction(() => window.fanpageSmoke.state.alerts.length > 0 || window.fanpageSmoke.state.confirms.length > 0, null, { timeout: 15000 })
        const owners = c.accountIds.filter(id => m.groups.get(id).some(uid => chosen.has(uid)))
        const empty = c.accountIds.filter(id => !owners.includes(id))
        let state = await page.evaluate(() => ({ confirms: window.fanpageSmoke.state.confirms.map(x => String(x.message)), alerts: window.fanpageSmoke.state.alerts.map(x => String(x.message)) }))
        // Nick đọc danh sách Page lỗi: không lưu (không biết nick đó quản lý Page nào), báo đúng nick, không tạo chiến dịch nào.
        // Nick chưa lấy danh sách Page: cũng chặn lưu, nêu nick đầu tiên như vậy và chỉ cách lấy danh sách (đúng thiết kế pagePostAssignment).
        const failed = c.accountIds.filter(id => c.pages[id] === 'error')
        const notScanned = c.accountIds.filter(id => Array.isArray(c.pages[id]) && c.pages[id].length === 0)
        if (failed.length || notScanned.length) {
          const created = await page.evaluate(() => window.fanpageSmoke.state.created.length)
          const want = failed.length ? `Không đọc được danh sách Page của nick "${nameOf(failed[0])}". Vui lòng thử lại.`
            : `Nick "${nameOf(notScanned[0])}" chưa có danh sách Page. Bấm "Chọn page" để lấy danh sách Page của nick này rồi lưu lại.`
          if (created || state.confirms.length || JSON.stringify(state.alerts) !== JSON.stringify([want])) {
            problems.push({ what: 'nick đọc lỗi / chưa lấy Page: phải chặn lưu và nêu đúng nick', state, created, want, ...where })
          }
          stats.blocked = (stats.blocked || 0) + 1
          await context.close()
          continue
        }
        if (empty.length) {
          if (state.confirms.length !== 1) problems.push({ what: 'nick không có Page nào được chọn: phải hỏi một lần trước khi lưu', state, empty, ...where })
          else {
            stats.confirms++
            for (const id of empty) if (!state.confirms[0].includes(nameOf(id))) problems.push({ what: 'câu hỏi thiếu tên nick không có Page', nick: id, msg: state.confirms[0], ...where })
            await page.evaluate(() => window.fanpageSmoke.answer('confirm'))
            await page.waitForFunction(() => window.fanpageSmoke.state.alerts.length > 0, null, { timeout: 15000 })
          }
        } else if (state.confirms.length) {
          problems.push({ what: 'hỏi khi mọi nick đều có Page', state, ...where })
          await page.evaluate(() => window.fanpageSmoke.answer('confirm'))
          await page.waitForFunction(() => window.fanpageSmoke.state.alerts.length > 0, null, { timeout: 15000 })
        }
        const saved = await page.evaluate(() => ({
          created: window.fanpageSmoke.state.created.map(x => ({ id: x.id, accountId: x.accountId, accountIds: x.accountIds })),
          inserted: window.fanpageSmoke.state.inserted.map(x => ({ campaignId: x.campaignId, uid: x.uid, name: x.name })),
          alerts: window.fanpageSmoke.state.alerts.map(x => String(x.message)), errors: window.fanpageSmoke.state.errors
        }))
        if (JSON.stringify(saved.alerts) !== JSON.stringify(['Lưu chiến dịch thành công!'])) problems.push({ what: 'lưu không thành công', alerts: saved.alerts, ...where })
        if (saved.errors.length) problems.push({ what: 'lỗi JS trên trang', errors: saved.errors, ...where })
        const got = Object.fromEntries(saved.created.map(x => [x.accountId, saved.inserted.filter(row => row.campaignId === x.id).map(row => row.uid).sort()]))
        const want = Object.fromEntries(owners.map(id => [id, m.groups.get(id).filter(uid => chosen.has(uid)).sort()]))
        if (JSON.stringify(got) !== JSON.stringify(want)) problems.push({ what: 'chiến dịch tạo ra chia Page sai', got, want, ...where })
        if (saved.created.some(x => Array.isArray(x.accountIds) && x.accountIds.length !== 1)) problems.push({ what: 'chiến dịch tạo ra còn nhiều nick', ...where })
        stats.campaigns += saved.created.length
      } catch (error) {
        problems.push({ what: 'ngoại lệ khi chạy ca', error: String(error && error.message || error).slice(0, 400), ...where })
      } finally {
        await context.close().catch(() => undefined)
      }
    }
  } finally {
    await browser.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
  console.log(JSON.stringify({ seed: SEED, ...stats, problems: problems.length }))
  for (const p of problems.slice(0, 20)) console.log('VẤN ĐỀ', JSON.stringify(p).slice(0, 900))
  console.log(problems.length ? `ui-fuzz seed ${SEED}: ${problems.length} vấn đề` : `ui-fuzz seed ${SEED}: sạch`)
  process.exit(problems.length ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(2) })
