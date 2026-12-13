#!/usr/bin/env node
// Form "TikTok - Comment seeding" trên Electron ẩn (component thật, IPC giả lập, chặn mọi request http):
//   node scripts/tiktok/run-form-ui-smoke.cjs     (TIKTOK_FORM_SHOTS=<thư mục> để chụp màn hình; TIKTOK_FORM_EXPLORE=1 in nội dung form)
'use strict'
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { _electron } = require('playwright')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-tiktok-form-ui-'))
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
      await open(ex === '1' ? 'tiktok_comment_seeding' : ex === 'chip' ? null : ex)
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
    const targets = () => page.locator('textarea[data-tiktok-targets]')
    const comment = () => group('Nội dung comment').locator('textarea').first()
    const save = async () => {
      await page.getByRole('button', { name: 'Lưu chiến dịch', exact: true }).click()
      await page.waitForFunction(() => window.tiktokSmoke.state.alerts.length > 0, null, { timeout: 20000 })
    }
    const rowsSaved = async () => (await calls('createCampaignInputDataBatch')).flatMap(args => args[0])

    // 1. Nút nền tảng "TikTok": có đúng loại TikTok - Comment seeding, chỉ tài khoản TikTok.
    await open(null, 'new', {}, [], [])
    await page.getByRole('button', { name: 'TikTok', exact: true }).click()
    const options = await page.locator('select').first().locator('option').allInnerTexts()
    assert.deepEqual(options.filter(o => !o.startsWith('--')), ['TikTok - Comment seeding'])
    await page.locator('select').first().selectOption({ label: 'TikTok - Comment seeding' })
    await page.getByText('Comment theo', { exact: true }).first().waitFor()
    await page.getByText('-- Chọn tài khoản --', { exact: true }).click()
    const accountNames = await page.locator('.account-select-menu').innerText()
    assert.ok(accountNames.includes('TikTok 1') && accountNames.includes('TikTok 2') && !accountNames.includes('Facebook 1'), accountNames)
    assert.deepEqual(await errors(), [])
    await shot('chip')
    pass('nút TikTok: một loại chiến dịch, chỉ tài khoản TikTok')

    // 2. Tạo mới theo danh sách tài khoản: chuẩn hoá, bỏ trùng, báo dòng sai, lưu đủ cài đặt.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Seeding quán cà phê')
    await targets().fill('@Shop.ABC\nhttps://www.tiktok.com/@boodiann?lang=vi\nquán ăn\nhttps://vm.tiktok.com/ZSabc/\n@shop.abc\n')
    const rejected = await page.locator('[data-tiktok-rejected]').innerText()
    assert.ok(rejected.includes('Dòng 3 "quán ăn": không đọc được tài khoản TikTok'), rejected)
    assert.ok(rejected.includes('Dòng 4 "https://vm.tiktok.com/ZSabc/": link rút gọn, hãy dán link trang tài khoản'), rejected)
    assert.equal(await input('Chỉ video đăng trong').inputValue(), '7')
    await comment().fill('Nhìn ngon quá|Quán xinh ghê')
    await shot('accounts-new')
    await save()
    assert.deepEqual(await alerts(), [])
    let created = (await calls('createCampaign'))[0][0]
    assert.equal(created.actionId, 'tiktok_comment_seeding')
    assert.equal(created.accountId, 31)
    assert.deepEqual(created.extraSettings.tiktokSeeding, { source: 'accounts', maxVideoAgeDays: 7, skipPinned: true, accountsPerKeyword: 5, minViews: 0,
      collect: { enabled: false, groups: {}, fields: ['nickname', 'username', 'profileUrl', 'bio', 'followers', 'videoUrl'],
      infoMap: { info1: 'username', info2: 'profileUrl', info3: 'followers', info4: 'videoUrl', info5: '' } } })
    assert.notEqual(created.extraSettings.enablePostLike, true)
    assert.equal(created.extraSettings.commentContent, 'Nhìn ngon quá|Quán xinh ghê')
    assert.equal(Number(created.extraSettings.postsPerTarget), 3)
    assert.equal(Number(created.extraSettings.actionLimits.sleepBetweenActions), 30)
    assert.deepEqual((await rowsSaved()).map(r => r.uid), ['@shop.abc', '@boodiann'])
    assert.deepEqual(await errors(), [])
    pass('tạo mới theo tài khoản: chuẩn hoá @username, bỏ trùng, báo dòng sai, lưu cài đặt TikTok')

    // 3. Tìm theo từ khoá: tiêu đề / nhãn đổi, mặc định 30 ngày, có ô lượt xem tối thiểu, data là từ khoá.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Seeding từ khoá')
    await page.getByText('Tìm theo từ khoá', { exact: true }).click()
    await page.getByText('Danh sách từ khoá', { exact: true }).first().waitFor()
    await page.getByText('Tìm video, rồi comment vào video đó', { exact: true }).click()
    assert.equal(await input('Chỉ video đăng trong').inputValue(), '30')
    await input('Lượt xem tối thiểu').fill('1000')
    await targets().fill('cà phê sài gòn\ntrà sữa hà nội\ncà phê sài gòn')
    await comment().fill('Quán xinh ghê')
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.extraSettings.tiktokSeeding.source, 'keyword_videos')
    assert.equal(created.extraSettings.tiktokSeeding.maxVideoAgeDays, 30)
    assert.equal(created.extraSettings.tiktokSeeding.minViews, 1000)
    assert.deepEqual((await rowsSaved()).map(r => r.uid), ['cà phê sài gòn', 'trà sữa hà nội'])
    assert.deepEqual(await errors(), [])
    pass('tìm theo từ khoá: 30 ngày, lượt xem tối thiểu, từ khoá bỏ trùng thành data')

    // 3b. Tìm tài khoản theo từ khoá (chọn sẵn khi bấm "Tìm theo từ khoá"): 7 ngày, số tài khoản mỗi từ khoá, bỏ video ghim, không có ô
    // lượt xem; dòng "tối đa M × N" dưới ô số video; đổi qua lại hai cách tìm giữ danh sách, không hỏi.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Seeding tìm tài khoản')
    await page.getByText('Tìm theo từ khoá', { exact: true }).click()
    await page.getByText('Danh sách từ khoá', { exact: true }).first().waitFor()
    assert.equal(await page.getByRole('radio', { name: 'Tìm tài khoản, rồi comment video mới nhất của họ' }).isChecked(), true)
    assert.equal(await input('Chỉ video đăng trong').inputValue(), '7')
    assert.equal(await input('Số tài khoản lấy trên mỗi từ khoá').inputValue(), '5')
    assert.equal(await page.getByText('Lượt xem tối thiểu', { exact: true }).count(), 0)
    assert.equal(await page.getByRole('checkbox', { name: 'Bỏ qua video ghim' }).isChecked(), true)
    await targets().fill('quán ăn quận 7\ntrà sữa')
    await page.getByText('Tìm video, rồi comment vào video đó', { exact: true }).click()
    await page.getByText('Tìm tài khoản, rồi comment video mới nhất của họ', { exact: true }).click()
    assert.equal(await targets().inputValue(), 'quán ăn quận 7\ntrà sữa')
    assert.deepEqual(await confirms(), [])
    await input('Số tài khoản lấy trên mỗi từ khoá').fill('4')
    await input('Số video cần comment trên mỗi tài khoản').fill('2')
    const maxLine = await page.locator('[data-tiktok-keyword-max]').innerText()
    assert.equal(maxLine, 'Mỗi từ khoá comment tối đa 4 tài khoản × 2 video = 8 video, và không quá số lượt "Comment TikTok" còn lại trong ngày / trong giờ.')
    await comment().fill('Quán xinh ghê')
    await shot('keyword-accounts')
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.deepEqual(created.extraSettings.tiktokSeeding, { source: 'keyword_accounts', maxVideoAgeDays: 7, skipPinned: true, accountsPerKeyword: 4, minViews: 0,
      collect: { enabled: false, groups: {}, fields: ['nickname', 'username', 'profileUrl', 'bio', 'followers', 'videoUrl'],
      infoMap: { info1: 'username', info2: 'profileUrl', info3: 'followers', info4: 'videoUrl', info5: '' } } })
    assert.equal(Number(created.extraSettings.postsPerTarget), 2)
    assert.deepEqual((await rowsSaved()).map(r => r.uid), ['quán ăn quận 7', 'trà sữa'])
    assert.deepEqual(await errors(), [])
    pass('tìm tài khoản theo từ khoá: chọn sẵn, 7 ngày, số tài khoản, bỏ ghim, dòng tối đa M × N, đổi cách tìm giữ danh sách')

    // 4. Comment dài hơn trần (150 ký tự): hỏi một lần rồi vẫn lưu.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Comment dài')
    await targets().fill('@shop.abc')
    await comment().fill('Ngon '.repeat(40).trim())
    await save()
    const asked = await confirms()
    assert.ok(asked.some(m => /dài 199 ký tự, quá giới hạn 150 ký tự của TikTok/.test(m)), JSON.stringify(asked))
    assert.equal((await calls('createCampaign')).length, 1)
    pass('comment quá dài: hỏi một lần (199 > 150 ký tự), không chặn lưu')

    // 5. Lọc caption bằng từ khoá + AI: lưu vào đúng khoá bộ chạy đọc.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Lọc caption')
    await targets().fill('@shop.abc')
    await comment().fill('Hay quá')
    await page.getByRole('checkbox', { name: 'Caption phải chứa 1 trong các từ khoá (cách nhau dấu phẩy)' }).check()
    await group('Caption phải chứa').locator('input[type="text"]').fill('cà phê, trà sữa')
    await page.getByRole('checkbox', { name: 'Ý nghĩa caption là (dùng AI)' }).check()
    await group('Ý nghĩa caption là').locator('textarea').fill('Video giới thiệu quán cà phê')
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.extraSettings.isFindPostByKeywords, true)
    assert.equal(created.extraSettings.postKeywords, 'cà phê, trà sữa')
    assert.equal(created.extraSettings.isFindPostByContentAI, true)
    assert.equal(created.extraSettings.postContentAI, 'Video giới thiệu quán cà phê')
    pass('lọc caption bằng từ khoá + AI: lưu isFindPostByKeywords / postKeywords / isFindPostByContentAI / postContentAI')

    // 6. Chọn mẫu: chỉ mẫu có kênh Comment TikTok, áp vào ô nội dung comment.
    await open('tiktok_comment_seeding')
    await page.getByRole('button', { name: 'Chọn mẫu', exact: true }).first().click()
    await page.getByText('Mẫu comment TikTok').first().waitFor()
    assert.equal(await page.getByText('Mẫu comment Facebook').count(), 0)
    await shot('template-picker')
    await page.getByText('Mẫu comment TikTok').first().click()
    const applyButton = page.getByRole('button', { name: /^(Dùng mẫu|Áp dụng|Chọn mẫu này)/ }).last()
    if (await applyButton.count()) await applyButton.click()
    await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some(t => t.value.includes('Nhìn ngon quá')), null, { timeout: 8000 })
    assert.deepEqual(await errors(), [])
    pass('chọn mẫu: chỉ mẫu kênh Comment TikTok, nội dung vào ô comment')

    // 7. Sửa chiến dịch nguồn từ khoá: hiện lại cài đặt, danh sách khoá (không sửa danh sách đã lưu), lưu giữ tiktokSeeding.
    await open('tiktok_comment_seeding', 'edit', { tiktokSeeding: { source: 'keyword_videos', maxVideoAgeDays: 14, skipPinned: true, minViews: 500 },
      commentContent: 'Quán xinh ghê', postsPerTarget: 2, actionLimits: { sleepBetweenActions: 90 } },
      [{ id: 5, campaignId: 9, uid: 'cà phê sài gòn', name: 'cà phê sài gòn', status: 'chờ xử lý', isDelete: false }])
    await page.getByText('Danh sách từ khoá', { exact: true }).first().waitFor()
    assert.equal(await input('Chỉ video đăng trong').inputValue(), '14')
    assert.equal(await input('Lượt xem tối thiểu').inputValue(), '500')
    await page.waitForTimeout(400)
    await input('Số video cần comment trên mỗi từ khoá').fill('4')
    await page.getByRole('button', { name: 'Lưu chiến dịch', exact: true }).click()
    await page.waitForTimeout(300)
    await page.evaluate(() => window.tiktokSmoke.selectSaveStatus('tạm dừng'))
    await page.waitForFunction(() => window.tiktokSmoke.state.calls.some(call => call.method === 'updateCampaign'), null, { timeout: 20000 })
    const kept = (await calls('updateCampaign'))[0][1].extraSettings
    assert.equal(Number(kept.postsPerTarget), 4)
    assert.equal(kept.tiktokSeeding.source, 'keyword_videos')
    assert.equal(kept.tiktokSeeding.minViews, 500)
    assert.deepEqual(await errors(), [])
    pass('sửa chiến dịch từ khoá: hiện lại cài đặt, lưu giữ tiktokSeeding')

    // 8. Hai tài khoản TikTok: mỗi tài khoản một chiến dịch, cùng danh sách data.
    await open('tiktok_comment_seeding', 'new', {}, [], [31, 32])
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Hai tài khoản')
    await targets().fill('@shop.abc\n@quan.b')
    await comment().fill('Hay quá')
    await save()
    assert.deepEqual(await alerts(), [])
    const made = (await calls('createCampaign')).map(args => args[0].accountId).sort()
    assert.deepEqual(made, [31, 32])
    assert.deepEqual(await errors(), [])
    pass('hai tài khoản TikTok: mỗi tài khoản một chiến dịch')

    // 9. Cài đặt thêm: "Thả tim video khi comment" lưu enablePostLike.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Thả tim')
    await targets().fill('@shop.abc')
    await comment().fill('Hay quá')
    await page.getByRole('checkbox', { name: 'Thả tim video khi comment' }).check()
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.extraSettings.enablePostLike, true)
    assert.deepEqual(await errors(), [])
    pass('cài đặt thêm: thả tim video khi comment')

    // 10. Lấy data đẩy vào Nhóm data: bật mà chưa chọn nhóm thì chặn lưu; tạo nhóm mới ngay trong ô, chỉnh Info, lưu đủ cài đặt.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Lấy data')
    await targets().fill('@shop.abc')
    await comment().fill('Hay quá')
    await page.getByRole('checkbox', { name: 'Đẩy chủ các video đã comment vào Nhóm data' }).check()
    await page.getByRole('button', { name: 'Lưu chiến dịch', exact: true }).click()
    await page.waitForFunction(() => window.tiktokSmoke.state.alerts.length > 0, null, { timeout: 20000 })
    assert.deepEqual(await alerts(), [{ message: 'Chọn ít nhất một Nhóm data để đẩy data', type: 'error' }])
    assert.equal((await calls('createCampaign')).length, 0)
    await page.evaluate(() => { window.tiktokSmoke.state.alerts = [] })
    const accountRow = page.locator('[data-tiktok-collect="account"]')
    await accountRow.getByRole('button', { name: 'Tạo nhóm mới', exact: true }).click()
    await page.getByRole('button', { name: 'Tạo và chọn nhóm', exact: true }).click()
    await accountRow.getByText(/^Nhóm "Tài khoản TikTok đã comment/).waitFor()
    await page.getByRole('checkbox', { name: 'Số video', exact: true }).check()
    await page.getByLabel('Info5').selectOption({ label: 'Giới thiệu' })
    if (shots) {
      await accountRow.scrollIntoViewIfNeeded()
      await page.locator('[data-tiktok-collect="account"]').evaluate(el => el.closest('.stepper-section')?.scrollIntoView({ block: 'start' }))
    }
    await shot('collect')
    await page.evaluate(() => { window.tiktokSmoke.state.alerts = [] })
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    const collect = created.extraSettings.tiktokSeeding.collect
    assert.equal(collect.enabled, true)
    assert.equal(collect.groups.account.groupId, 88)
    assert.ok(collect.groups.account.groupName.startsWith('Tài khoản TikTok đã comment'), collect.groups.account.groupName)
    assert.deepEqual(collect.fields, ['nickname', 'username', 'profileUrl', 'bio', 'followers', 'videoCount', 'videoUrl'])
    assert.equal(collect.infoMap.info5, 'bio')
    const typed = (await calls('createDataGroup'))[0][0]
    assert.equal(typed.dataTypeCategoryItemId, 101)
    assert.deepEqual(await errors(), [])
    pass('lấy data: chặn lưu khi chưa chọn nhóm, tạo nhóm "TikTok · Tài khoản" ngay trong ô, lưu trường + Info')

    // 11. Nội dung nâng cao cho TikTok: mỗi mục là một comment, không có ô media.
    await open('tiktok_comment_seeding')
    await page.getByRole('group', { name: 'Chế độ nội dung' }).getByRole('button', { name: 'Nâng cao', exact: true }).click()
    await page.getByText('Thêm các biến thể nội dung comment riêng trong modal.').waitFor()
    assert.equal(await page.getByText(/media/i).count(), 0)
    assert.deepEqual(await errors(), [])
    pass('nội dung nâng cao: bật được cho TikTok, không nhắc media')

    // 12. Chạy bằng Nhóm data (V768): chỉ hiện nhóm đúng nguồn (và nhóm mọi loại), lưu chiến dịch gắn nhóm; đổi nguồn thì bỏ nhóm sai loại.
    const picker = () => page.locator('[role="dialog"]').filter({ has: page.getByRole('button', { name: 'Chọn nhóm data', exact: true }) }).last()
    const groupNames = async () => {
      const text = await picker().innerText()
      return ['Khách TikTok', 'Từ khoá quán ăn', 'Gom chung', 'SĐT khách', 'Video hay'].filter(name => text.includes(name))
    }
    const pick = async name => {
      await picker().getByText(name, { exact: true }).first().click()
      await picker().getByRole('button', { name: 'Chọn nhóm data', exact: true }).click()
      await picker().waitFor({ state: 'detached' })
    }
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Chạy bằng nhóm')
    await page.getByText('Chọn nhóm data để chạy', { exact: true }).click()
    await page.getByRole('button', { name: /Chọn nhóm$/ }).click()
    await picker().getByText('Khách TikTok').first().waitFor()
    assert.deepEqual(await groupNames(), ['Khách TikTok', 'Gom chung'])
    await shot('group-picker')
    await pick('Khách TikTok')
    await page.getByText(/3 data hợp lệ cho chiến dịch · TikTok · Tài khoản/).waitFor()
    await shot('group-source')
    await page.getByText('Tìm theo từ khoá', { exact: true }).click()
    await page.waitForFunction(() => window.tiktokSmoke.state.alerts.length > 0)
    assert.deepEqual(await alerts(), [{ message: 'Nhóm “Khách TikTok” không hỗ trợ loại dữ liệu của hành động mới và đã được bỏ chọn.', type: 'info' }])
    await page.evaluate(() => { window.tiktokSmoke.state.alerts = [] })
    await page.getByRole('button', { name: /Chọn nhóm$/ }).click()
    await picker().getByText('Từ khoá quán ăn').first().waitFor()
    assert.deepEqual(await groupNames(), ['Từ khoá quán ăn', 'Gom chung'])
    await pick('Từ khoá quán ăn')
    await page.getByText(/3 data hợp lệ cho chiến dịch · TikTok · Từ khoá/).waitFor()
    await comment().fill('Hay quá')
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.dataTargetSourceMode, 'data_group')
    assert.equal(created.dataGroupId, 202)
    assert.equal(created.extraSettings.tiktokSeeding.source, 'keyword_accounts')
    assert.deepEqual(await rowsSaved(), [])
    assert.equal((await calls('bindCampaignDataGroupSource')).length, 1)
    assert.deepEqual(await errors(), [])
    pass('chạy bằng Nhóm data: chỉ nhóm đúng nguồn, đổi nguồn bỏ nhóm sai loại, lưu gắn nhóm')

    // 13. "Thêm bằng nhóm" ở danh sách nhập trực tiếp: nhóm chờ thêm đi cùng danh sách gõ tay; đổi sang từ khoá thì bỏ nhóm tài khoản,
    // nhóm mọi loại giữ lại; "Xoá hết" xoá cả ô nhập lẫn nhóm.
    await open('tiktok_comment_seeding')
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Thêm bằng nhóm')
    await targets().fill('@shop.abc')
    for (const name of ['Khách TikTok', 'Gom chung']) {
      await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).click()
      await picker().getByText(name).first().waitFor()
      await pick(name)
    }
    assert.equal(await page.getByRole('button', { name: /^Bỏ nhóm/ }).count(), 2)
    assert.equal(await page.getByRole('button', { name: 'Thêm data', exact: true }).count(), 0)
    await shot('append-group')
    await page.evaluate(() => { window.tiktokSmoke.state.alerts = [] })
    await page.getByText('Tìm theo từ khoá', { exact: true }).click()
    assert.deepEqual(await confirms(), ['Danh sách đang nhập là tài khoản, đổi sang từ khoá sẽ xoá danh sách. Đổi?'])
    assert.equal(await targets().inputValue(), '')
    assert.deepEqual(await page.getByRole('button', { name: /^Bỏ nhóm/ }).evaluateAll(els => els.map(el => el.getAttribute('aria-label'))), ['Bỏ nhóm Gom chung'])
    assert.deepEqual(await alerts(), [{ message: '1 nhóm data chờ thêm không còn tương thích và đã được bỏ chọn.', type: 'info' }])
    await targets().fill('trà sữa')
    await page.getByRole('button', { name: 'Xoá hết', exact: true }).click()
    assert.equal(await targets().inputValue(), '')
    assert.equal(await page.getByRole('button', { name: /^Bỏ nhóm/ }).count(), 0)
    await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).click()
    await picker().getByText('Từ khoá quán ăn').first().waitFor()
    await pick('Từ khoá quán ăn')
    await targets().fill('trà sữa')
    await comment().fill('Hay quá')
    await page.evaluate(() => { window.tiktokSmoke.state.alerts = [] })
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.dataTargetSourceMode, 'direct')
    assert.equal((await calls('snapshotDataGroupToCampaign'))[0][0].groupId, 202)
    assert.deepEqual((await calls('addCampaignInputDataRows'))[0][0].rows.map(row => row.uid), ['trà sữa'])
    assert.deepEqual(await errors(), [])
    pass('thêm bằng nhóm: đi cùng danh sách gõ tay, đổi nguồn bỏ nhóm sai loại, Xoá hết')

    // 14. Mở form từ một nhóm từ khoá rồi chọn loại chiến dịch: chọn sẵn "Tìm theo từ khoá", nhóm giữ nguyên.
    await open(null, 'new', {}, [], [], 202)
    await page.getByRole('button', { name: 'TikTok', exact: true }).click()
    await page.locator('select').first().selectOption({ label: 'TikTok - Comment seeding' })
    await page.getByText('Comment theo', { exact: true }).first().waitFor()
    await page.waitForTimeout(400)
    assert.equal(await page.getByRole('radio', { name: 'Tìm tài khoản, rồi comment video mới nhất của họ' }).isChecked(), true)
    assert.ok((await body()).includes('Từ khoá quán ăn'))
    assert.deepEqual(await alerts(), [])
    pass('mở form từ nhóm từ khoá: chọn sẵn "Tìm theo từ khoá"')

    // 15. Sửa chiến dịch đang chạy bằng nhóm: nguồn và nhóm giữ nguyên, kể cả khi DB trả loại chiến dịch chưa khai báo.
    await open('tiktok_comment_seeding', 'edit', { tiktokSeeding: { source: 'accounts' }, commentContent: 'Hay quá', postsPerTarget: 2 }, [], [31], 201)
    await page.waitForTimeout(600)
    assert.equal(await page.getByRole('radio', { name: /Chọn nhóm data để chạy/ }).isChecked(), true)
    assert.ok((await body()).includes('Khách TikTok'))
    assert.deepEqual(await alerts(), [])
    assert.deepEqual(await errors(), [])
    pass('sửa chiến dịch chạy bằng nhóm: giữ nguồn và nhóm')

    // 16. DB chưa có V768: form như trước, không có lựa chọn Nhóm data.
    await page.evaluate(() => window.tiktokSmoke.setMapped(false))
    await open('tiktok_comment_seeding')
    await targets().waitFor()
    assert.equal(await page.getByText('Cách thêm data vào chiến dịch', { exact: true }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).count(), 0)
    await page.evaluate(() => window.tiktokSmoke.setMapped(true))
    pass('DB chưa có V768: không hiện lựa chọn Nhóm data')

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
