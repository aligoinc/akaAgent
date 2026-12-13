// Trợ lý aka trên Desktop: nút nổi, khung trò chuyện, phím tắt, chế độ chỉ Góp ý, kéo nút; IPC giả lập, không kết nối mạng.
// Dựng renderer bằng esbuild rồi mở bằng Chromium của Playwright (cùng nhân với Electron), không cần binary Electron.
//   node scripts/run-aka-assistant-desktop-ui-smoke.cjs
//   AKA_ASSISTANT_UI_SHOTS=<thư mục> node scripts/run-aka-assistant-desktop-ui-smoke.cjs   # kiểm + chụp màn hình
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, mkdirSync, existsSync, cpSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { chromium } = require('playwright')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-assistant-ui-'))
  const shots = process.env.AKA_ASSISTANT_UI_SHOTS || ''
  if (shots) mkdirSync(shots, { recursive: true })
  await build({ entryPoints: [join(__dirname, 'aka-assistant-desktop-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    // Ảnh nạp bằng new URL(..., import.meta.url) (mã QR iPhone): trỏ vào bản chép thư mục assets cạnh trang thử.
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': JSON.stringify(`file://${directory}/components/IosAppPromo/smoke.js`) },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning' })
  cpSync(join(__dirname, '..', 'src', 'renderer', 'src', 'assets'), join(directory, 'assets'), { recursive: true })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="aka-assistant-desktop-ui-smoke.css"><body><div id="root"></div><script src="aka-assistant-desktop-ui-smoke.js"></script></body></html>')
  const chromiumPath = process.env.AKA_ASSISTANT_UI_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
  const browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath, args: ['--no-sandbox'] } : {})
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(String(error.message)))
    page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text().slice(0, 400)) })
    await page.goto(`file://${join(directory, 'index.html')}`)
    await page.waitForFunction(() => window.akaSmoke)
    const mount = (scenario, pending = false, scope = '9:7') => page.evaluate(args => window.akaSmoke.mount(...args), [scenario, pending, scope])
    const calls = () => page.evaluate(() => window.akaSmoke.state.calls.slice())
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
    const ok = name => { cases += 1; console.log(`PASS ${name}`) }
    const launcher = page.locator('.aka-assistant-launcher')
    const panel = page.locator('.aka-assistant-panel')
    const composer = page.locator('#assistant-composer-input')

    // 1. Đăng nhập: nút ở góc dưới phải, một lượt đọc hộp, không hỏi lặp khi khung đóng.
    await mount('ready')
    await launcher.waitFor()
    await page.waitForFunction(() => window.akaSmoke.store().available === true)
    const box = await launcher.boundingBox()
    assert.equal(Math.round(box.x + box.width), 1280 - 20)
    assert.equal(Math.round(box.y + box.height), 800 - 20)
    await page.waitForTimeout(1500)
    assert.deepEqual(await calls(), ['GET /ai-assistant/stream'], 'khung đóng: chỉ một lượt đọc hộp')
    assert.equal(await panel.count(), 0, 'chưa mở thì chưa dựng khung')
    await shot('1-nut-goc-phai')
    ok('nút góc dưới phải, một lượt đọc hộp')

    // 2. Bấm nút: khung mở, con trỏ ở ô soạn, thấy tin cũ; nút ẩn đi.
    await launcher.click()
    await panel.waitFor({ state: 'visible' })
    await page.getByText('Chào bạn, tôi có thể giúp gì?').waitFor()
    await page.waitForFunction(() => document.activeElement?.id === 'assistant-composer-input')
    assert.match(await launcher.getAttribute('class'), /is-open/)
    await page.waitForTimeout(250) // hết hiệu ứng mở (scale)
    const panelBox = await panel.boundingBox()
    assert.ok(panelBox.width >= 420 && panelBox.width <= 460, `rộng khung ${panelBox.width}`)
    assert.equal(Math.round(panelBox.x + panelBox.width), 1280 - 20)
    await shot('2-khung-mo')
    ok('bấm nút mở khung 440px, con trỏ vào ô soạn')

    // 2b. Desktop bỏ lệnh "/": gõ "/" không mở danh sách agent, không đọc danh bạ agent, gợi ý không nhắc "/".
    assert.doesNotMatch(await composer.getAttribute('placeholder'), /\//)
    await composer.fill('/tao')
    await page.waitForTimeout(300)
    assert.equal(await page.locator('.assistant-command-menu, [role="listbox"]').count(), 0, 'không có danh sách sau "/"')
    assert.ok(!(await calls()).includes('GET /ai-assistant/commands'), 'không đọc danh bạ agent')
    assert.equal(await page.getByText('Gõ / để tạo chiến dịch').count(), 0)
    await composer.fill('')
    ok('gõ "/" không mở danh sách tạo chiến dịch')

    // 3. Gửi câu hỏi: gọi turn và hiện câu trả lời.
    await composer.fill('Chiến dịch A thế nào?')
    await composer.press('Enter')
    await page.getByText('Chiến dịch A đang chạy bình thường.').waitFor()
    assert.ok((await calls()).includes('POST /ai-assistant/turn'))
    ok('gửi câu hỏi, hiện câu trả lời')

    // 4. Esc thu nhỏ, giữ chữ đang soạn; Ctrl+J mở lại.
    await composer.fill('nháp chưa gửi')
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await page.keyboard.press('Control+j')
    await panel.waitFor({ state: 'visible' })
    assert.equal(await composer.inputValue(), 'nháp chưa gửi', 'thu nhỏ rồi mở lại vẫn giữ chữ đang soạn')
    await page.keyboard.press('Control+j')
    await panel.waitFor({ state: 'hidden' })
    await page.keyboard.press('Control+j')
    await panel.waitFor({ state: 'visible' })
    ok('Esc thu nhỏ, Ctrl+J bật / tắt, giữ chữ đang soạn')

    // 5. Mở rộng thành cột bên phải rồi thu lại.
    await panel.getByRole('button', { name: 'Mở rộng thành cột bên phải' }).click()
    assert.match(await panel.getAttribute('class'), /is-docked/)
    const docked = await panel.boundingBox()
    assert.ok(docked.height > 700, `cột phải cao ${docked.height}`)
    await shot('5-dang-cot')
    await panel.getByRole('button', { name: 'Thu về khung nổi' }).click()
    assert.doesNotMatch(await panel.getAttribute('class'), /is-docked/)
    ok('mở rộng thành cột phải và thu lại')

    // 6. Tab Hẹn lịch aka và Cài đặt đọc dữ liệu khi mở.
    await panel.getByRole('button', { name: /Hẹn lịch aka/ }).click()
    await page.waitForFunction(() => window.akaSmoke.state.calls.includes('GET /ai-schedules'))
    await panel.getByRole('button', { name: /Cài đặt/ }).click()
    await panel.getByText('Nút Trợ lý aka').waitFor()
    await page.waitForFunction(() => window.akaSmoke.state.calls.includes('GET /ai-assistant/business-profile'))
    await shot('6-cai-dat')
    await panel.getByRole('button', { name: /Trò chuyện/ }).click()
    ok('tab Hẹn lịch aka, Cài đặt')

    // 7. Menu ⋯ → Báo lỗi mở đúng hộp Góp ý / Báo lỗi cũ.
    await panel.getByRole('button', { name: 'Thêm' }).click()
    await page.getByRole('menuitem', { name: /Báo lỗi/ }).click()
    await page.locator('.customer-feedback-modal').waitFor()
    await shot('7-bao-loi')
    await page.locator('.customer-feedback-modal').getByTitle('Đóng').click()
    await page.locator('.customer-feedback-modal').waitFor({ state: 'detached' })
    ok('menu ⋯ mở hộp Báo lỗi / đề xuất')

    // 8. Số chưa đọc trên nút khi khung đóng.
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await page.evaluate(() => window.akaSmoke.setUnread(12))
    await page.locator('.aka-assistant-badge').waitFor()
    assert.equal(await page.locator('.aka-assistant-badge').innerText(), '9+')
    await shot('8-so-chua-doc')
    ok('số chưa đọc 9+ trên nút')

    // 9. Thông báo nổi đang hiện: nút nhích lên không bị che.
    await page.evaluate(() => document.body.style.setProperty('--nc-toast-offset', '120px'))
    await page.waitForTimeout(300)
    const lifted = await launcher.boundingBox()
    assert.equal(Math.round(lifted.y + lifted.height), 800 - 20 - 120)
    await page.evaluate(() => document.body.style.removeProperty('--nc-toast-offset'))
    await page.waitForTimeout(300)
    ok('nút nhích lên khi có thông báo nổi')

    // 10. Kéo nút: lưu chỗ mới; chuột phải → Đưa nút về góc phải.
    await page.mouse.move(box.x + 24, box.y + 24)
    await page.mouse.down()
    await page.mouse.move(400, 300, { steps: 8 })
    await page.mouse.up()
    const moved = await launcher.boundingBox()
    assert.ok(moved.x < 600 && moved.y < 400, `nút đã sang trái: ${JSON.stringify(moved)}`)
    assert.equal(await panel.isVisible(), false, 'kéo không mở khung')
    assert.ok(await page.evaluate(() => localStorage.getItem('aka.assistant.launcher.v1')))
    await launcher.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Đưa nút về góc phải' }).click()
    await page.mouse.move(10, 400) // bỏ hiệu ứng phóng to khi rê chuột
    await page.waitForTimeout(250)
    const reset = await launcher.boundingBox()
    assert.equal(Math.round(reset.x + reset.width), 1280 - 20)
    ok('kéo nút lưu chỗ mới, chuột phải đưa về góc')

    // 11. Trang Trình duyệt: nút thu thành tab mép phải.
    await page.evaluate(() => window.akaSmoke.setPage('browsers'))
    await page.locator('.aka-assistant-edge').waitFor()
    assert.equal(await launcher.count(), 0)
    await shot('11-tab-mep-phai')
    await page.locator('.aka-assistant-edge').click()
    await panel.waitFor({ state: 'visible' })
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.akaSmoke.setPage('campaigns'))
    ok('trang Trình duyệt: tab mép phải')

    // 12. Mở từ thông báo nổi mà mục chưa có trong hộp: sau 4 giây mở chỗ cũ (trang Thông báo).
    await page.evaluate(() => window.akaSmoke.openNotice(555))
    await panel.waitFor({ state: 'visible' })
    await page.waitForFunction(() => window.akaSmoke.state.fallbacks === 1, null, { timeout: 7000 })
    await panel.waitFor({ state: 'hidden' })
    ok('thông báo không có trong hộp: mở trang Thông báo sau 4 giây')

    // 13. Việc đang làm: vòng quay trên nút, xong thì chấm xanh + bong bóng.
    await mount('ready', true)
    await page.locator('.aka-assistant-launcher-ring').waitFor()
    await page.evaluate(() => { window.akaSmoke.state.pendingWork = false })
    await page.locator('.aka-assistant-tip.is-done').waitFor({ timeout: 20000 })
    assert.equal(await page.locator('.aka-assistant-launcher-ring').count(), 0)
    await shot('13-xong-viec')
    ok('việc đang làm: vòng quay; xong thì báo trên nút')

    // 14. Máy chủ chưa có Trợ lý aka: nút nhỏ chỉ Góp ý / Báo lỗi, Ctrl+J không làm gì.
    await page.evaluate(() => localStorage.clear())
    await mount('unavailable')
    await page.waitForFunction(() => window.akaSmoke.store().available === false)
    await page.locator('.aka-assistant-launcher.is-feedback-only').click()
    await page.getByRole('menuitem', { name: /Đánh giá hỗ trợ/ }).waitFor()
    assert.equal(await page.getByRole('menuitem', { name: /Mở Trợ lý aka/ }).count(), 0)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+j')
    await page.waitForTimeout(300)
    assert.equal(await panel.count(), 0)
    await shot('14-chi-gop-y')
    ok('máy chủ chưa có Trợ lý: chỉ còn Góp ý / Báo lỗi')

    // 15. Chưa có iPhone nhận thông báo: thẻ "akaBiz đã có trên iPhone" ngay trên nút, chấm mới trên nút, một lượt đọc cài đặt.
    const promoCard = page.locator('.ios-app-promo-card')
    const settingsCalls = () => page.evaluate(() => window.akaSmoke.state.settingsCalls)
    await page.evaluate(() => { window.akaSmoke.state.devices = [{ id: 1, enabled: false, hasToken: true }]; window.akaSmoke.setUnread(0) })
    const callsBefore = await settingsCalls()
    await mount('ready', false, '9:8')
    await promoCard.waitFor()
    assert.equal(await settingsCalls(), callsBefore + 1, 'một lượt đọc cài đặt thông báo')
    assert.equal(await promoCard.locator('h3').innerText(), 'akaBiz đã có trên iPhone')
    assert.match(await promoCard.innerText(), /Xem chiến dịch, nhận báo ngay khi chiến dịch dừng hoặc khách hỏi giá, và hỏi Trợ lý aka ngay trên điện thoại\./)
    assert.match(await promoCard.innerText(), /Quét mã bằng camera iPhone để tải app akaBiz Agent\./)
    assert.equal(await promoCard.locator('img').getAttribute('alt'), 'Mã QR tải app akaBiz Agent trên App Store')
    await promoCard.locator('img').evaluate(img => img.complete ? null : new Promise(done => { img.onload = done; img.onerror = done }))
    assert.ok(await promoCard.locator('img').evaluate(img => img.naturalWidth > 0), 'ảnh mã QR không tải được')
    if (shots) await page.screenshot({ path: join(shots, '15-the-iphone-tren-nut.png') })
    const storeLink = promoCard.getByRole('link', { name: 'Mở App Store' })
    assert.equal(await storeLink.getAttribute('href'), 'https://apps.apple.com/vn/app/akabiz-agent/id6814697156')
    assert.equal(await storeLink.getAttribute('target'), '_blank')
    const cardBox = await promoCard.boundingBox()
    const launcherBox = await launcher.boundingBox()
    assert.ok(cardBox.y + cardBox.height <= launcherBox.y, 'thẻ nằm trên nút, không che nút')
    assert.equal(Math.round(cardBox.x + cardBox.width), 1280 - 20)
    await page.locator('.aka-assistant-new-dot').waitFor()
    await page.waitForTimeout(250) // hết hiệu ứng hiện thẻ
    await shot('15-the-iphone')
    ok('chưa có app iPhone: thẻ trên nút, chấm mới, một lượt đọc cài đặt')

    // 16. Mở khung thì thẻ ẩn; trang Trình duyệt và trang Thông báo không tự hiện thẻ.
    await launcher.click()
    await panel.waitFor({ state: 'visible' })
    assert.equal(await promoCard.count(), 0)
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await promoCard.waitFor()
    for (const name of ['browsers', 'notifications']) {
      await page.evaluate(next => window.akaSmoke.setPage(next), name)
      await page.waitForTimeout(100)
      assert.equal(await promoCard.count(), 0, `trang ${name} không tự hiện thẻ`)
    }
    await page.evaluate(() => window.akaSmoke.setPage('campaigns'))
    await promoCard.waitFor()
    ok('mở khung thì thẻ ẩn; trang Trình duyệt / Thông báo không tự hiện')

    // 17. Menu của nút: "Tải app iPhone" kèm "Mới" lần đầu; mở menu xong chấm trên nút tắt, lần sau không còn "Mới".
    await launcher.click({ button: 'right' })
    const promoItem = page.getByRole('menuitem', { name: /Tải app iPhone/ })
    await promoItem.waitFor()
    assert.match(await promoItem.innerText(), /Mới/)
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.aka-assistant-new-dot').count(), 0, 'đã mở menu: tắt chấm trên nút')
    await launcher.click({ button: 'right' })
    await promoItem.waitFor()
    assert.doesNotMatch(await promoItem.innerText(), /Mới/)
    await page.keyboard.press('Escape')
    ok('menu có "Tải app iPhone", nhãn Mới chỉ lần đầu')

    // 18. "Để sau": ẩn 30 ngày (không tự hiện lại khi mở lại app), mục menu vẫn mở lại được thẻ; Esc trong thẻ đóng thẻ.
    await promoCard.getByRole('button', { name: 'Để sau' }).click()
    assert.equal(await promoCard.count(), 0)
    const dismissed = await page.evaluate(() => JSON.parse(localStorage.getItem('aka.iosAppPromo.v1:9:8')))
    assert.ok(dismissed.dismissedAt > 0 && dismissed.storeOpenedAt === null)
    await mount('ready', false, '9:8')
    await launcher.waitFor()
    await page.waitForTimeout(300)
    assert.equal(await promoCard.count(), 0, 'đã bấm Để sau: không tự hiện')
    await launcher.click({ button: 'right' })
    await promoItem.click()
    await promoCard.waitFor()
    await page.waitForFunction(() => document.activeElement?.textContent?.includes('Mở App Store'))
    await page.keyboard.press('Escape')
    assert.equal(await promoCard.count(), 0)
    ok('Để sau ẩn thẻ; mục menu mở lại được, Esc đóng')

    // 19. "Mở App Store": thôi hẳn, mở lại app không đọc cài đặt nữa.
    await launcher.click({ button: 'right' })
    await promoItem.click()
    await storeLink.evaluate(link => link.addEventListener('click', event => event.preventDefault()))
    await storeLink.click()
    assert.equal(await promoCard.count(), 0)
    const opened = await page.evaluate(() => JSON.parse(localStorage.getItem('aka.iosAppPromo.v1:9:8')))
    assert.ok(opened.storeOpenedAt > 0)
    await page.evaluate(() => localStorage.setItem('aka.iosAppPromo.v1:9:8',
      JSON.stringify({ ...JSON.parse(localStorage.getItem('aka.iosAppPromo.v1:9:8')), dismissedAt: Date.now() - 40 * 86400000 })))
    const callsOpened = await settingsCalls()
    await mount('ready', false, '9:8')
    await launcher.waitFor()
    await page.waitForTimeout(300)
    assert.equal(await promoCard.count(), 0, 'đã mở App Store: thôi hẳn')
    assert.equal(await settingsCalls(), callsOpened, 'không đọc cài đặt nữa')
    ok('Mở App Store: thôi hẳn, không đọc cài đặt nữa')

    // 20. Đã có iPhone nhận thông báo: không thẻ, không chấm, không mục menu.
    await page.evaluate(() => { window.akaSmoke.state.devices = [{ id: 1, enabled: true, hasToken: true }] })
    await mount('ready', false, '9:9')
    await launcher.waitFor()
    await page.waitForFunction(() => window.akaSmoke.state.settingsCalls > 0)
    await page.waitForTimeout(300)
    assert.equal(await promoCard.count(), 0)
    assert.equal(await page.locator('.aka-assistant-new-dot').count(), 0)
    await launcher.click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Đánh giá hỗ trợ/ }).waitFor()
    assert.equal(await promoItem.count(), 0)
    await page.keyboard.press('Escape')
    ok('đã có app iPhone: không thẻ, không chấm, không mục menu')

    assert.deepEqual(pageErrors.filter(text => !/net::ERR_FAILED|Failed to load resource/.test(text)), [])
    ok('không có lỗi trong trang')
  } finally {
    await browser.close()
  }
  console.log(`\n${cases} PASS`)
}

main().catch(error => { console.error(error); process.exit(1) })
