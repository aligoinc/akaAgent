#!/usr/bin/env node
// Form "TikTok - Nhắn tin" trên Electron ẩn (component thật, IPC giả lập, chặn mọi request http):
//   node scripts/tiktok-message/run-form-ui-smoke.cjs     (TIKTOK_FORM_SHOTS=<thư mục> để chụp màn hình; TIKTOK_FORM_EXPLORE=1 in nội dung form)
'use strict'
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { _electron } = require('playwright')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-tiktok-message-form-ui-'))
  await build({ entryPoints: [join(__dirname, 'form-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///fixture.js"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="form-ui-smoke.css"><body><div id="root"></div><script src="form-ui-smoke.js"></script></body></html>')
  writeFileSync(join(directory, 'main.cjs'), `const { app, BrowserWindow } = require('electron'); app.whenReady().then(() => {
    const win = new BrowserWindow({ show: !!process.env.TIKTOK_FORM_SHOW, width: 1550, height: 1100, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/.test(details.url) }));
    win.loadFile(${JSON.stringify(join(directory, 'index.html'))});
  });`)
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({ executablePath: require('electron'), args: [join(directory, 'main.cjs')], cwd: resolve(__dirname, '../..'), env })
  const shots = process.env.TIKTOK_FORM_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let page
  let cases = 0
  const pass = name => { cases++; console.log('PASS', name) }
  try {
    page = await app.firstWindow(); page.setDefaultTimeout(15000)
    await page.waitForFunction(() => window.tiktokSmoke)
    const open = (actionId, mode, extra, details, accountIds, groupId) =>
      page.evaluate(args => window.tiktokSmoke.open(...args), [actionId, mode || 'new', extra || {}, details || [], accountIds || [31], groupId || 0])
    const body = () => page.evaluate(() => document.body.innerText)
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, name + '.png'), fullPage: true }) }
    if (process.env.TIKTOK_FORM_EXPLORE) {
      const ex = process.env.TIKTOK_FORM_EXPLORE
      await open(ex === '1' ? 'tiktok_message' : ex === 'chip' ? null : ex)
      await page.waitForTimeout(1500)
      if (process.env.TIKTOK_FORM_INPUTS) {
        console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('input, select, textarea')].map(el => {
          const label = (el.closest('label')?.innerText || el.closest('.stepper-form-group')?.querySelector('label')?.innerText || el.getAttribute('aria-label') || el.placeholder || '').trim().slice(0, 70)
          return [el.tagName, el.type || '', label, el.value?.slice?.(0, 30), el.checked ? 'checked' : '', el.disabled ? 'disabled' : '']
        })), null, 0))
      } else {
        console.log((await body()).slice(0, 6000))
        console.log('BUTTONS', JSON.stringify(await page.getByRole('button').allInnerTexts()).slice(0, 3000))
      }
      await shot('explore')
      return
    }
    const errors = () => page.evaluate(() => window.tiktokSmoke.state.errors)
    const calls = method => page.evaluate(m => window.tiktokSmoke.state.calls.filter(call => call.method === m).map(call => call.args), method)
    const alerts = () => page.evaluate(() => window.tiktokSmoke.state.alerts.filter(alert => alert.type !== 'success'))
    const confirms = () => page.evaluate(() => window.tiktokSmoke.state.confirms)
    const group = label => page.locator('.stepper-form-group').filter({ has: page.locator('label', { hasText: label }) })
    const input = label => group(label).locator('input, select, textarea').first()
    const targets = () => page.locator('textarea[data-tiktok-message-targets]')
    const save = async () => {
      await page.getByRole('button', { name: 'Lưu chiến dịch', exact: true }).click()
      await page.waitForFunction(() => window.tiktokSmoke.state.alerts.length > 0, null, { timeout: 20000 })
    }
    const rowsSaved = async () => (await calls('createCampaignInputDataBatch')).flatMap(args => args[0])

    const content = () => page.getByPlaceholder(/^Nhập nội dung tin nhắn/).first()
    const newCampaign = async name => {
      await page.getByPlaceholder('Nhập tên chiến dịch...').fill(name)
    }

    // 1. Nút nền tảng "TikTok": có cả hai loại TikTok, chọn "TikTok - Nhắn tin" thì có mục danh sách người nhận.
    await open(null, 'new', {}, [], [])
    await page.getByRole('button', { name: 'TikTok', exact: true }).click()
    const options = await page.locator('select').first().locator('option').allInnerTexts()
    assert.deepEqual(options.filter(o => !o.startsWith('--')), ['TikTok - Comment seeding', 'TikTok - Gửi tin nhắn đến tài khoản'])
    await page.locator('select').first().selectOption({ label: 'TikTok - Gửi tin nhắn đến tài khoản' })
    await page.getByText('Danh sách người nhận TikTok', { exact: true }).first().waitFor()
    await targets().waitFor()
    assert.deepEqual(await errors(), [])
    await shot('chip')
    pass('nút TikTok: có loại TikTok - Nhắn tin, hiện ô nhập người nhận')

    // 2. Tạo mới: danh sách trộn tài khoản + video, chuẩn hoá, bỏ trùng, báo dòng sai; lưu đủ cài đặt.
    await open('tiktok_message')
    await newCampaign('Nhắn khách TikTok')
    await targets().fill([
      '@Son.Handmade.HN',
      'https://www.tiktok.com/@matna.organic?lang=vi',
      'https://www.tiktok.com/@shop.abc/video/7350192837465012345?is_from_webapp=1',
      '',
      'https://vm.tiktok.com/ZSabc/',
      'https://www.facebook.com/abc',
      '@son.handmade.hn'
    ].join('\n'))
    const summary = await page.locator('[data-tiktok-message-summary]').innerText()
    assert.ok(summary.includes('Đang có 3 người nhận (2 tài khoản, 1 video), bỏ 1 dòng trùng.'), summary)
    const rejected = await page.locator('[data-tiktok-message-rejected]').innerText()
    assert.ok(rejected.includes('Dòng 5 "https://vm.tiktok.com/ZSabc/": Link rút gọn chưa dùng được'), rejected)
    assert.ok(rejected.includes('Dòng 6 "https://www.facebook.com/abc": Không phải link TikTok.'), rejected)
    assert.ok(!rejected.includes('Dòng 4'), rejected)
    await content().fill('Chào #{FULL_NAME}, shop gửi bạn ưu đãi|Chào bạn, mời ghé shop')
    await shot('new')
    await save()
    assert.deepEqual(await alerts(), [])
    let created = (await calls('createCampaign'))[0][0]
    assert.equal(created.actionId, 'tiktok_message')
    assert.equal(created.accountId, 31)
    assert.equal(created.content, 'Chào #{FULL_NAME}, shop gửi bạn ưu đãi|Chào bạn, mời ghé shop')
    assert.deepEqual(created.extraSettings.tiktokMessage, { version: 1, skipMessaged: true })
    assert.equal(created.extraSettings.rewriteContentEachRun, false)
    assert.equal(created.extraSettings.advancedContentEnabled, false)
    assert.equal(Number(created.extraSettings.actionLimits.sleepBetweenActions), 30)
    const limit = created.extraSettings.actionLimits.byActionCode.tiktok_message
    assert.equal(Number(limit.dailyLimit), 30)
    assert.equal(Number(limit.rateLimitCount), 9)
    assert.equal(Number(limit.rateLimitMinutes), 65)
    assert.deepEqual((await rowsSaved()).map(r => r.uid), ['@son.handmade.hn', '@matna.organic', 'https://www.tiktok.com/@shop.abc/video/7350192837465012345'])
    assert.deepEqual(await errors(), [])
    pass('tạo mới: trộn tài khoản + video, chuẩn hoá, bỏ trùng, báo dòng sai, lưu tiktokMessage + giới hạn 30/9/65, nghỉ 30 giây')

    // 3. Không có người nhận: chặn lưu với câu riêng.
    await open('tiktok_message')
    await newCampaign('Trống')
    await content().fill('Chào bạn')
    await save()
    assert.deepEqual(await alerts(), [{ message: 'Vui lòng thêm ít nhất một link tài khoản hoặc link video TikTok.', type: 'error' }])
    assert.equal((await calls('createCampaign')).length, 0)
    pass('danh sách trống: chặn lưu')

    // 4. Không nội dung, không ảnh: chặn lưu.
    await open('tiktok_message')
    await newCampaign('Không nội dung')
    await targets().fill('@son.handmade.hn')
    await save()
    assert.deepEqual(await alerts(), [{ message: 'Vui lòng nhập nội dung tin nhắn hoặc chọn ít nhất một ảnh.', type: 'error' }])
    assert.equal((await calls('createCampaign')).length, 0)
    pass('không nội dung, không ảnh: chặn lưu')

    // 5. Tin dài hơn trần (setting giả 100 ký tự): hỏi một lần rồi vẫn lưu.
    await open('tiktok_message')
    await newCampaign('Tin dài')
    await targets().fill('@son.handmade.hn')
    await content().fill('Ngon '.repeat(30).trim())
    await save()
    const asked = await confirms()
    assert.ok(asked.some(m => /Tin nhắn thứ 1 dài 149 ký tự, vượt giới hạn 100 ký tự/.test(m)), JSON.stringify(asked))
    assert.equal((await calls('createCampaign')).length, 1)
    pass('tin quá dài: hỏi một lần (149 > 100 ký tự), không chặn lưu')

    // 5b. Ô "Không nhắn lại người đã nhắn trong chiến dịch": bật sẵn; bỏ tích thì lưu skipMessaged false.
    await open('tiktok_message')
    await newCampaign('Cho nhắn lại')
    await targets().fill('@son.handmade.hn')
    await content().fill('Chào bạn')
    const skipBox = page.locator('[data-tiktok-message-skip-messaged]')
    assert.equal(await skipBox.isChecked(), true)
    assert.ok((await body()).includes('Không nhắn lại người đã nhắn trong chiến dịch'))
    await skipBox.uncheck()
    await save()
    const repeatCampaign = (await calls('createCampaign'))[0][0]
    assert.deepEqual(repeatCampaign.extraSettings.tiktokMessage, { version: 1, skipMessaged: false })
    pass('ô không nhắn lại: bật sẵn, bỏ tích thì lưu skipMessaged false')

    // 6. Không có nội dung nâng cao, không có "Viết nội dung cho mỗi lượt chạy".
    await open('tiktok_message')
    await targets().waitFor()
    assert.equal(await page.getByRole('group', { name: 'Chế độ nội dung' }).count(), 0)
    assert.equal(await page.getByText('Viết nội dung cho mỗi lượt chạy', { exact: true }).count(), 0)
    pass('không có nội dung nâng cao / viết lại mỗi lượt')

    // 7. Chọn mẫu: chỉ mẫu có kênh Tin nhắn TikTok, áp vào ô nội dung.
    await open('tiktok_message')
    await page.getByRole('button', { name: 'Chọn mẫu', exact: true }).first().click()
    await page.getByText('Mẫu tin nhắn TikTok').first().waitFor()
    assert.equal(await page.getByText('Mẫu comment TikTok').count(), 0)
    await shot('template-picker')
    await page.getByText('Mẫu tin nhắn TikTok').first().click()
    const applyButton = page.getByRole('button', { name: /^(Dùng mẫu|Áp dụng|Chọn mẫu này)/ }).last()
    if (await applyButton.count()) await applyButton.click()
    await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some(t => t.value.includes('shop gửi ưu đãi')), null, { timeout: 8000 })
    assert.deepEqual(await errors(), [])
    pass('chọn mẫu: chỉ mẫu kênh Tin nhắn TikTok')

    // 8. Hai tài khoản: chia đều data bật sẵn, mỗi tài khoản một chiến dịch, người nhận chia cho hai chiến dịch.
    await open('tiktok_message', 'new', {}, [], [31, 32])
    await newCampaign('Hai tài khoản')
    await targets().fill('@a.shop\n@b.shop\n@c.shop\n@d.shop')
    await content().fill('Chào bạn')
    await save()
    assert.deepEqual(await alerts(), [])
    const made = (await calls('createCampaign')).map(args => args[0].accountId).sort()
    assert.deepEqual(made, [31, 32])
    const batches = (await calls('createCampaignInputDataBatch')).map(args => args[0].map(row => row.uid))
    assert.equal(batches.length, 2, JSON.stringify(batches))
    assert.deepEqual(batches.flat().sort(), ['@a.shop', '@b.shop', '@c.shop', '@d.shop'])
    assert.deepEqual(batches.map(rows => rows.length), [2, 2])
    assert.deepEqual(await errors(), [])
    pass('hai tài khoản: chia đều người nhận cho hai chiến dịch')

    // 9. Quá 9 ảnh (chiến dịch đã lưu có 10 ảnh): chặn lưu.
    const tenImages = Array.from({ length: 10 }, (_, i) => ({ localPath: '', cloudUrl: `https://cdn.example.test/anh-${i + 1}.jpg`, mimeType: 'image/jpeg' }))
    await open('tiktok_message', 'edit', { imageOption: 'all', __campaign: { content: 'Chào bạn', images: tenImages } },
      [{ id: 5, campaignId: 9, uid: '@son.handmade.hn', name: '@son.handmade.hn', status: 'chờ xử lý', isDelete: false }])
    await page.waitForTimeout(600)
    await content().fill('Chào bạn nhé')
    await page.getByRole('button', { name: 'Lưu chiến dịch', exact: true }).click()
    await page.waitForFunction(() => window.tiktokSmoke.state.alerts.length > 0, null, { timeout: 20000 })
    assert.deepEqual(await alerts(), [{ message: 'TikTok cho gửi tối đa 9 ảnh mỗi lần.', type: 'error' }])
    pass('quá 9 ảnh: chặn lưu')

    // 10. Chạy bằng Nhóm data: chỉ nhóm tài khoản / link video TikTok (và nhóm mọi loại).
    const picker = () => page.locator('[role="dialog"]').filter({ has: page.getByRole('button', { name: 'Chọn nhóm data', exact: true }) }).last()
    await open('tiktok_message')
    await newCampaign('Chạy bằng nhóm')
    await page.getByText('Chọn nhóm data để chạy', { exact: true }).click()
    await page.getByRole('button', { name: /Chọn nhóm$/ }).click()
    await picker().getByText('Khách TikTok').first().waitFor()
    const pickerText = await picker().innerText()
    const shown = ['Khách TikTok', 'Từ khoá quán ăn', 'Gom chung', 'SĐT khách', 'Video hay'].filter(name => pickerText.includes(name))
    assert.deepEqual(shown, ['Khách TikTok', 'Gom chung', 'Video hay'])
    await picker().getByText('Video hay', { exact: true }).first().click()
    await picker().getByRole('button', { name: 'Chọn nhóm data', exact: true }).click()
    await picker().waitFor({ state: 'detached' })
    await content().fill('Chào bạn')
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.dataTargetSourceMode, 'data_group')
    assert.equal(created.dataGroupId, 205)
    assert.deepEqual(await rowsSaved(), [])
    assert.deepEqual(await errors(), [])
    pass('chạy bằng Nhóm data: chỉ nhóm tài khoản / link video, lưu gắn nhóm')

    // 11. DB chưa khai loại dữ liệu nhận: không hiện lựa chọn Nhóm data.
    await page.evaluate(() => window.tiktokSmoke.setMapped(false))
    await open('tiktok_message')
    await targets().waitFor()
    assert.equal(await page.getByText('Cách thêm data vào chiến dịch', { exact: true }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).count(), 0)
    await page.evaluate(() => window.tiktokSmoke.setMapped(true))
    pass('DB chưa khai loại dữ liệu: không hiện Nhóm data')

    // 12. Sửa chiến dịch đã lưu: hiện bảng người nhận đã lưu, lưu giữ tiktokMessage.
    await open('tiktok_message', 'edit', { tiktokMessage: { version: 1 }, __campaign: { content: 'Chào bạn' } },
      [{ id: 5, campaignId: 9, uid: '@son.handmade.hn', name: '@son.handmade.hn', status: 'chờ xử lý', isDelete: false }])
    await page.waitForTimeout(600)
    const savedValues = await page.evaluate(() => document.body.innerText + '\n' + [...document.querySelectorAll('input, textarea')].map(el => el.value).join('\n'))
    assert.ok(savedValues.includes('@son.handmade.hn'), 'không thấy người nhận đã lưu')
    await content().fill('Chào bạn, shop có ưu đãi')
    await page.getByRole('button', { name: 'Lưu chiến dịch', exact: true }).click()
    await page.waitForTimeout(300)
    await page.evaluate(() => window.tiktokSmoke.selectSaveStatus('tạm dừng'))
    await page.waitForFunction(() => window.tiktokSmoke.state.calls.some(call => call.method === 'updateCampaign'), null, { timeout: 20000 })
    const updated = (await calls('updateCampaign'))[0][1]
    assert.equal(updated.content, 'Chào bạn, shop có ưu đãi')
    assert.deepEqual(await errors(), [])
    pass('sửa chiến dịch đã lưu: hiện người nhận đã lưu, lưu nội dung mới')

    // 13. Sửa chiến dịch đã tắt ô: ô hiện đúng trạng thái đã lưu (không tích).
    await open('tiktok_message', 'edit', { tiktokMessage: { version: 1, skipMessaged: false }, __campaign: { content: 'Chào bạn' } },
      [{ id: 6, campaignId: 9, uid: '@son.handmade.hn', name: '@son.handmade.hn', status: 'chờ xử lý', isDelete: false }])
    await page.waitForTimeout(600)
    assert.equal(await page.locator('[data-tiktok-message-skip-messaged]').isChecked(), false)
    pass('sửa chiến dịch: ô không nhắn lại hiện đúng trạng thái đã lưu')

    console.log(`\n${cases} ca đạt`)
  } catch (error) {
    try {
      console.error('alerts:', JSON.stringify(await page.evaluate(() => window.tiktokSmoke?.state.alerts)))
      console.error('calls:', JSON.stringify(await page.evaluate(() => window.tiktokSmoke?.state.calls.map(call => call.method).slice(-30))))
      console.error('body:', (await page.evaluate(() => document.body.innerText)).slice(0, 1500))
      console.error('errors:', JSON.stringify(await page.evaluate(() => window.tiktokSmoke?.state.errors)).slice(0, 800))
    } catch {}
    throw error
  } finally { await app.close(); rmSync(directory, { recursive: true, force: true }) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
