#!/usr/bin/env node
// Form "TikTok - Tìm kiếm & tương tác" trên Electron ẩn (component thật, IPC giả lập, AI giả, chặn mọi request http):
//   node scripts/tiktok-search/run-form-ui-smoke.cjs     (TIKTOK_FORM_SHOTS=<thư mục> để chụp màn hình; TIKTOK_FORM_EXPLORE=1 in nội dung form)
'use strict'
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { _electron } = require('playwright')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-tiktok-search-form-ui-'))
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
      await open('tiktok_search')
      await page.waitForTimeout(1500)
      console.log((await body()).slice(0, 8000))
      await shot('explore')
      return
    }
    const errors = () => page.evaluate(() => window.tiktokSmoke.state.errors)
    const calls = method => page.evaluate(m => window.tiktokSmoke.state.calls.filter(call => call.method === m).map(call => call.args), method)
    const alerts = () => page.evaluate(() => window.tiktokSmoke.state.alerts.filter(alert => alert.type !== 'success'))
    const aiRequests = () => page.evaluate(() => window.tiktokSmoke.state.aiRequests)
    const setAi = code => page.evaluate(fn => window.tiktokSmoke.setAiReply(fn), code)
    const targets = () => page.locator('textarea[data-tiktok-search-targets]')
    const save = async () => {
      await page.getByRole('button', { name: 'Lưu chiến dịch', exact: true }).click()
      await page.waitForFunction(() => window.tiktokSmoke.state.alerts.length > 0, null, { timeout: 20000 })
    }
    const rowsSaved = async () => (await calls('createCampaignInputDataBatch')).flatMap(args => args[0])
    const content = () => page.getByPlaceholder(/^Nhập nội dung tin nhắn/).first()
    const comment = () => page.getByPlaceholder(/^Nhập nội dung comment/).first()
    const newCampaign = name => page.getByPlaceholder('Nhập tên chiến dịch...').fill(name)
    const useKeywords = () => page.locator('[data-tiktok-search-source] input[type="radio"]').nth(1).check()
    const sectionTitles = () => page.locator('.stepper-section-title').allInnerTexts()
    // Chiến dịch mới để trống Kiêm comment / Kiêm nhắn tin (anh chốt 17/12/2026): ca cần thì tự tích.
    const enable = async (...kinds) => { for (const kind of kinds) await page.locator(`[data-tiktok-search-${kind}]`).check() }

    // 1. Nút TikTok: có loại mới; chọn thì có mục Nguồn, Danh sách link, Kiêm comment, Kiêm nhắn tin, Nhóm data.
    await open(null, 'new', {}, [], [])
    await page.getByRole('button', { name: 'TikTok', exact: true }).click()
    const options = await page.locator('select').first().locator('option').allInnerTexts()
    assert.ok(options.includes('TikTok - Tìm kiếm & tương tác'), JSON.stringify(options))
    await page.locator('select').first().selectOption({ label: 'TikTok - Tìm kiếm & tương tác' })
    await targets().waitFor()
    const titles = await sectionTitles()
    for (const title of ['Nguồn', 'Danh sách link', 'Kiêm comment', 'Kiêm nhắn tin', 'Lấy data đẩy vào Nhóm data']) {
      assert.ok(titles.includes(title), `thiếu mục ${title}: ${JSON.stringify(titles)}`)
    }
    assert.ok(!titles.includes('Điều kiện tìm kiếm'), 'nguồn link không có điều kiện tìm kiếm')
    // Mặc định chỉ tìm: Kiêm comment, Kiêm nhắn tin, Nhóm data đều để trống, không có ô nội dung.
    assert.equal(await page.locator('[data-tiktok-search-comment]').isChecked(), false)
    assert.equal(await page.locator('[data-tiktok-search-message]').isChecked(), false)
    assert.equal(await comment().count(), 0)
    assert.equal(await content().count(), 0)
    assert.deepEqual(await errors(), [])
    await shot('chip')
    pass('nút TikTok: có loại mới, đủ các mục cho nguồn link')

    // 2. Nguồn link: trộn tài khoản + video, báo dòng sai; lưu đủ cài đặt, comment + tin nhắn, giới hạn hai thao tác.
    await open('tiktok_search')
    await newCampaign('Tương tác khách TikTok')
    await targets().fill(['@Son.Handmade.HN', 'https://www.tiktok.com/@shop.abc/video/7350192837465012345?is_from_webapp=1', '@son.handmade.hn', 'https://www.facebook.com/abc'].join('\n'))
    const summary = await page.locator('[data-tiktok-search-summary]').innerText()
    assert.ok(/1 tài khoản/.test(summary) && /1 video/.test(summary), summary)
    assert.ok((await page.locator('[data-tiktok-search-rejected]').innerText()).includes('Không phải link TikTok.'))
    await enable('comment', 'message')
    await comment().fill('Video hay quá|Ủng hộ shop')
    await content().fill('Chào #{FULL_NAME}, shop gửi ưu đãi')
    assert.ok((await body()).includes('Chủ video vừa được comment cũng được nhắn ngay sau đó.'))
    assert.ok((await body()).includes('Tối đa 9 ảnh.'))
    await shot('links')
    await save()
    assert.deepEqual(await alerts(), [])
    let created = (await calls('createCampaign'))[0][0]
    assert.equal(created.actionId, 'tiktok_search')
    assert.equal(created.content, 'Chào #{FULL_NAME}, shop gửi ưu đãi')
    assert.equal(created.extraSettings.commentContent, 'Video hay quá|Ủng hộ shop')
    assert.equal(created.extraSettings.tiktokSearch.source, 'links')
    assert.equal(created.extraSettings.tiktokSearch.comment, true)
    assert.equal(created.extraSettings.tiktokSearch.message, true)
    assert.equal(created.extraSettings.rewriteContentEachRun, false)
    assert.ok(created.extraSettings.actionLimits.byActionCode.tiktok_comment, 'thiếu giới hạn comment')
    assert.ok(created.extraSettings.actionLimits.byActionCode.tiktok_message, 'thiếu giới hạn nhắn tin')
    assert.deepEqual((await rowsSaved()).map(row => row.uid), ['@son.handmade.hn', 'https://www.tiktok.com/@shop.abc/video/7350192837465012345'])
    assert.deepEqual(await errors(), [])
    pass('nguồn link: chuẩn hoá danh sách, lưu tiktokSearch + commentContent + nội dung, giới hạn comment + nhắn tin')

    // 3. Nguồn từ khoá + khung aka: gợi ý, đánh dấu từ đã có, thêm vào danh sách, lưu mô tả và điều kiện.
    await open('tiktok_search')
    await newCampaign('Tìm quán cà phê')
    await useKeywords()
    assert.ok((await sectionTitles()).includes('Danh sách từ khoá'))
    assert.ok((await sectionTitles()).includes('Điều kiện tìm kiếm'))
    // Chưa có mô tả: ô lọc AI bị khoá; ô caption có câu nhắc để trống; Kiêm nhắn tin có nút Cá nhân hoá.
    await enable('comment', 'message')
    assert.equal(await page.locator('[data-tiktok-search-ai-filter]').isDisabled(), true)
    assert.ok((await page.locator('[data-tiktok-search-cond="content"]').innerText()).includes('Để trống nếu không lọc.'))
    assert.equal(await page.locator('.message-personalization-button').count(), 1)
    await content().fill('Chào ')
    await page.locator('.message-personalization-button').hover()
    await page.locator('.message-personalization-popover .message-template-token', { hasText: '#{FULL_NAME}' }).first().click()
    assert.match(await content().inputValue(), /#\{FULL_NAME\}/)
    await content().fill('')
    await targets().fill('cafe đà lạt')
    await page.locator('[data-tiktok-search-description]').fill('Chủ quán cà phê ở Đà Lạt đang tìm khách du lịch  ')
    assert.equal(await page.locator('[data-tiktok-search-ai-filter]').isDisabled(), false, 'có mô tả thì mở ô lọc AI')
    await page.locator('[data-tiktok-search-aka-generate]').click()
    await page.locator('[data-tiktok-search-aka-results]').waitFor()
    const resultsText = await page.locator('[data-tiktok-search-aka-results]').innerText()
    assert.ok(resultsText.includes('Sát nhất') && resultsText.includes('Không dấu'), resultsText)
    assert.ok(/cafe đà lạt\s*· đã có/.test(resultsText), resultsText)
    const sent = (await aiRequests())[0]
    assert.deepEqual(sent.existing, ['cafe đà lạt'])
    assert.equal(sent.more, false)
    await shot('aka-results')
    await page.locator('[data-tiktok-search-aka-add]').click()
    await page.locator('[data-tiktok-search-aka-added]').waitFor()
    assert.ok((await page.locator('[data-tiktok-search-aka-added]').innerText()).includes('Đã thêm 3 từ khoá aka gợi ý'))
    assert.equal(await targets().inputValue(), 'cafe đà lạt\nquán cà phê đà lạt\ncafe view đẹp\nquan ca phe da lat')
    await page.locator('[data-tiktok-search-ai-filter]').check()
    await comment().fill('Đẹp quá')
    await content().fill('Chào bạn')
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    const saved = created.extraSettings.tiktokSearch
    assert.equal(saved.source, 'keywords')
    assert.equal(saved.description, 'Chủ quán cà phê ở Đà Lạt đang tìm khách du lịch')
    assert.equal(saved.aiFilter, true)
    assert.equal(saved.suggestCount, 3)
    assert.deepEqual((await rowsSaved()).map(row => row.uid), ['cafe đà lạt', 'quán cà phê đà lạt', 'cafe view đẹp', 'quan ca phe da lat'])
    assert.deepEqual(await errors(), [])
    pass('nguồn từ khoá: aka gợi ý, đánh dấu từ đã có, thêm vào danh sách, lưu mô tả + lọc AI')

    // 4. Đổi nguồn giữ riêng danh sách link và danh sách từ khoá.
    await open('tiktok_search')
    await targets().fill('@shop.abc')
    await useKeywords()
    assert.equal(await targets().inputValue(), '')
    await targets().fill('spa đà lạt')
    await page.locator('[data-tiktok-search-source] input[type="radio"]').nth(0).check()
    assert.equal(await targets().inputValue(), '@shop.abc')
    pass('đổi nguồn: danh sách link và từ khoá giữ riêng')

    // 5. Câu hỏi làm rõ: hiện 2 lựa chọn, bấm lựa chọn thì gửi lại kèm câu trả lời.
    await open('tiktok_search')
    await useKeywords()
    await setAi(`return request.answer ? { ok: true, patch: { kind: 'groups', groups: { close: ['tiệm bánh đà lạt'], broad: [], unaccented: [] } } }
      : { ok: true, patch: { kind: 'question', question: 'Bạn tìm chủ tiệm hay khách mua bánh?', options: ['Chủ tiệm bánh', 'Khách mua bánh'] } }`)
    await page.locator('[data-tiktok-search-description]').fill('tiệm bánh ở Đà Lạt')
    await page.locator('[data-tiktok-search-aka-generate]').click()
    await page.locator('[data-tiktok-search-aka-question]').waitFor()
    assert.ok((await page.locator('[data-tiktok-search-aka-question]').innerText()).includes('Bỏ qua, gợi ý luôn'))
    await page.getByRole('button', { name: 'Chủ tiệm bánh', exact: true }).click()
    await page.locator('[data-tiktok-search-aka-results]').waitFor()
    const requests = await aiRequests()
    assert.equal(requests.length, 2)
    assert.equal(requests[1].answer, 'Chủ tiệm bánh')
    pass('câu hỏi làm rõ: chọn lựa chọn thì gợi ý lại kèm câu trả lời')

    // 6. AI lỗi: câu báo + Thử lại; mọi từ đã có: câu riêng.
    await open('tiktok_search')
    await useKeywords()
    await setAi(`return { ok: false, code: 'unavailable', message: 'AI tạm thời chưa phản hồi. Vui lòng thử lại sau.' }`)
    await page.locator('[data-tiktok-search-description]').fill('quán cà phê đà lạt view đẹp')
    await page.locator('[data-tiktok-search-aka-generate]').click()
    await page.locator('[data-tiktok-search-aka-error]').waitFor()
    const errorText = await page.locator('[data-tiktok-search-aka-error]').innerText()
    assert.ok(errorText.includes('AI tạm thời chưa phản hồi. Vui lòng thử lại sau.') && errorText.includes('Thử lại'), errorText)
    await open('tiktok_search')
    await useKeywords()
    await setAi(`return { ok: true, patch: { kind: 'groups', groups: { close: ['cafe đà lạt'], broad: [], unaccented: [] } } }`)
    await targets().fill('Cafe Đà Lạt')
    await page.locator('[data-tiktok-search-description]').fill('quán cà phê đà lạt view đẹp')
    await page.locator('[data-tiktok-search-aka-generate]').click()
    await page.locator('[data-tiktok-search-aka-all-existing]').waitFor()
    assert.ok((await body()).includes('Các từ khoá aka gợi ý đều đã có trong danh sách.'))
    pass('AI lỗi: câu báo + Thử lại; mọi từ đã có: câu riêng')

    // 7. Kiểm khi lưu.
    await open('tiktok_search')
    await newCampaign('Trống')
    await useKeywords()
    await enable('comment', 'message')
    await comment().fill('Đẹp')
    await content().fill('Chào bạn')
    await save()
    assert.deepEqual(await alerts(), [{ message: 'Vui lòng thêm ít nhất một từ khoá vào danh sách data.', type: 'error' }])
    await open('tiktok_search')
    await newCampaign('Thiếu comment')
    await targets().fill('https://www.tiktok.com/@shop.abc/video/7350192837465012345')
    await enable('comment', 'message')
    await content().fill('Chào bạn')
    await save()
    assert.deepEqual(await alerts(), [{ message: 'Vui lòng nhập nội dung comment.', type: 'error' }])
    await open('tiktok_search')
    await newCampaign('Không loại')
    await useKeywords()
    await targets().fill('spa')
    await page.locator('[data-tiktok-search-find="accounts"]').uncheck()
    await page.locator('[data-tiktok-search-find="videos"]').uncheck()
    assert.ok((await page.locator('[data-tiktok-search-source]').innerText()).includes('Chọn ít nhất một loại.'))
    await enable('message')
    await content().fill('Chào bạn')
    await save()
    assert.ok((await alerts()).some(alert => alert.message === 'Chọn ít nhất một loại.'), JSON.stringify(await alerts()))
    pass('kiểm khi lưu: danh sách trống, thiếu comment, không chọn loại')

    // Chỉ tìm (anh chốt 17/12/2026, như Tìm kiếm data Facebook): không comment, không nhắn tin, không Nhóm data vẫn lưu được.
    await open('tiktok_search')
    await newCampaign('Chỉ tìm')
    await useKeywords()
    await targets().fill('cafe đà lạt')
    assert.ok(!(await body()).includes('Chọn ít nhất một việc'))
    // Không còn hành động nào: ẩn "tiếp tục chạy khi 1 trong các hành động đạt giới hạn" và nút Cá nhân hoá.
    assert.ok(!(await body()).includes('Chiến dịch sẽ tiếp tục chạy khi 1 trong các hành động đạt giới hạn'))
    assert.equal(await page.locator('.message-personalization-button').count(), 0)
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.extraSettings.tiktokSearch.comment, false)
    assert.equal(created.extraSettings.tiktokSearch.message, false)
    assert.equal(created.extraSettings.tiktokSearch.collect.enabled, false)
    assert.equal(created.content, '')
    assert.deepEqual((await rowsSaved()).map(row => row.uid), ['cafe đà lạt'])
    pass('chỉ tìm: không chọn việc nào vẫn lưu được')

    // 8. Chỉ tìm tài khoản: không có mục Kiêm comment; chỉ nhắn tin thì lưu được.
    await open('tiktok_search')
    await newCampaign('Chỉ tài khoản')
    await useKeywords()
    await page.locator('[data-tiktok-search-find="videos"]').uncheck()
    assert.ok(!(await sectionTitles()).includes('Kiêm comment'))
    await enable('message')
    assert.ok((await body()).includes('Nhắn tin cho chủ tài khoản tìm được'))
    await targets().fill('spa đà lạt')
    await content().fill('Chào bạn')
    await save()
    assert.deepEqual(await alerts(), [])
    created = (await calls('createCampaign'))[0][0]
    assert.equal(created.extraSettings.tiktokSearch.findVideos, false)
    pass('chỉ tìm tài khoản: ẩn Kiêm comment, chỉ nhắn tin vẫn lưu được')

    // 9. Sửa chiến dịch từ khoá đã lưu: hiện đúng nguồn, mô tả, danh sách đã lưu.
    await open('tiktok_search', 'edit', {
      tiktokSearch: { version: 1, source: 'keywords', findAccounts: true, findVideos: true, description: 'Chủ spa ở Đà Lạt', comment: false, message: true },
      __campaign: { content: 'Chào bạn' }
    }, [{ id: 5, campaignId: 9, uid: 'spa đà lạt', name: 'spa đà lạt', status: 'chờ xử lý', isDelete: false }])
    await page.waitForTimeout(600)
    assert.equal(await page.locator('[data-tiktok-search-source] input[type="radio"]').nth(1).isChecked(), true)
    const shown = await page.evaluate(() => document.body.innerText + '\n' + [...document.querySelectorAll('input, textarea')].map(el => el.value).join('\n'))
    assert.ok(shown.includes('spa đà lạt'), 'không thấy từ khoá đã lưu')
    assert.ok(shown.includes('Chủ spa ở Đà Lạt'), 'không thấy mô tả đã lưu')
    assert.deepEqual(await errors(), [])
    pass('sửa chiến dịch đã lưu: hiện đúng nguồn, mô tả, danh sách')

    console.log(`\n${cases} ca đạt`)
  } catch (error) {
    try {
      console.error('alerts:', JSON.stringify(await page.evaluate(() => window.tiktokSmoke?.state.alerts)))
      console.error('calls:', JSON.stringify(await page.evaluate(() => window.tiktokSmoke?.state.calls.map(call => call.method).slice(-30))))
      console.error('body:', (await page.evaluate(() => document.body.innerText)).slice(0, 2500))
      console.error('errors:', JSON.stringify(await page.evaluate(() => window.tiktokSmoke?.state.errors)).slice(0, 800))
    } catch {}
    throw error
  } finally { await app.close(); rmSync(directory, { recursive: true, force: true }) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
