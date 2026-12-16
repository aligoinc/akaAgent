// Trợ lý aka trên Desktop, kiểm trong TOÀN BỘ giao diện app (App.tsx thật: thanh bên, trang Chiến dịch, cột Tiến trình, chuông,
// form chiến dịch, Nhóm data) với IPC giả lập; không kết nối mạng. Bổ sung cho run-aka-assistant-desktop-ui-smoke.cjs (chỉ dựng Host).
//   node scripts/run-aka-assistant-desktop-app-ui-smoke.cjs
//   AKA_ASSISTANT_UI_SHOTS=<thư mục> node scripts/run-aka-assistant-desktop-app-ui-smoke.cjs   # kiểm + chụp màn hình
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, mkdirSync, existsSync, cpSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { chromium } = require('playwright')

// Monaco và web worker không chạy được trong trang thử: thay bằng hàm rỗng.
const stubMonaco = { name: 'stub-monaco', setup(b) {
  b.onResolve({ filter: /monacoSetup$|\?worker$/ }, args => ({ path: args.path, namespace: 'stub' }))
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default function W(){}; export function initMonaco(){}', loader: 'js' }))
} }

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-assistant-app-ui-'))
  const shots = process.env.AKA_ASSISTANT_UI_SHOTS || ''
  if (shots) mkdirSync(shots, { recursive: true })
  await build({ entryPoints: [join(__dirname, 'aka-assistant-desktop-app-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120', plugins: [stubMonaco],
    // Ảnh nạp bằng new URL(..., import.meta.url) (mã QR iPhone): trỏ vào bản chép thư mục assets cạnh trang thử.
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': JSON.stringify(`file://${directory}/components/IosAppPromo/smoke.js`) },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.mp3': 'dataurl', '.wav': 'dataurl' },
    logLevel: 'error' })
  cpSync(join(__dirname, '..', 'src', 'renderer', 'src', 'assets'), join(directory, 'assets'), { recursive: true })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="aka-assistant-desktop-app-ui-smoke.css"><body><div id="root"></div><script src="aka-assistant-desktop-app-ui-smoke.js"></script></body></html>')
  const chromiumPath = process.env.AKA_ASSISTANT_UI_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
  const browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath, args: ['--no-sandbox'] } : {})
  let cases = 0
  const consoleErrors = []
  const pageErrors = []
  const ok = name => { cases += 1; console.log(`PASS ${name}`) }
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shots ? 2 : 1,
      timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => pageErrors.push(String(error.stack || error.message).slice(0, 1500)))
    page.on('console', message => { if (message.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(message.text())) consoleErrors.push(message.text().slice(0, 500)) })
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
    const state = () => page.evaluate(() => window.akaSmoke.state)
    const launcher = page.locator('.aka-assistant-launcher')
    const panel = page.locator('.aka-assistant-panel')
    const composer = page.locator('#assistant-composer-input')
    // Nút / ô nhập / link đang hiện mà nút nổi đè lên (trừ chính nút và phần của Trợ lý aka).
    const coveredControls = () => page.evaluate(() => {
      const button = document.querySelector('.aka-assistant-launcher')
      if (!button) return ['không thấy nút']
      const rect = button.getBoundingClientRect()
      return [...document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')]
        .filter(element => !element.closest('.aka-assistant-root, .aka-assistant-launcher'))
        .filter(element => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element)
          return box.width > 0 && box.height > 0 && style.visibility !== 'hidden'
            && box.left < rect.right && box.right > rect.left && box.top < rect.bottom && box.bottom > rect.top })
        .map(element => (element.getAttribute('aria-label') || element.textContent || element.tagName).trim().slice(0, 40))
    })

    await page.goto(`file://${join(directory, 'index.html')}`)
    await page.getByText('Mời khách cũ tháng 12').first().waitFor({ timeout: 15000 })
    await launcher.waitFor()

    // 1. Trang Chiến dịch: nút ở góc dưới phải, không đè nút nào của app; số chưa đọc trên nút = chuông.
    const box = await launcher.boundingBox()
    assert.equal(Math.round(box.x + box.width), 1280 - 20)
    assert.equal(Math.round(box.y + box.height), 800 - 20)
    assert.deepEqual(await coveredControls(), [], 'nút nổi không được đè nút / ô nhập của app')
    await page.locator('.aka-assistant-badge').waitFor()
    assert.equal(await page.locator('.aka-assistant-badge').innerText(), '2')
    // Khối "Cần xử lý" của trang Chiến dịch (phương án tốc độ, mục B) đọc tin chủ động một lần khi mở trang.
    const callsClosed = (await state()).calls
    assert.deepEqual(callsClosed.filter(call => call !== 'GET /ai-assistant/proactive'), ['GET /ai-assistant/stream'], 'khung đóng: chỉ một lượt đọc hộp')
    assert.ok(callsClosed.filter(call => call === 'GET /ai-assistant/proactive').length <= 1, 'Cần xử lý đọc tin chủ động tối đa một lần')
    await shot('01-trang-chien-dich')
    ok('trang Chiến dịch: nút góc phải không đè nút nào, số chưa đọc 2')

    // 2. Cột Hành động: nút "Hỏi đáp" thay "Trợ lý aka".
    const askButtons = page.locator('.campaign-cell-button, button').filter({ hasText: /^Hỏi đáp$/ })
    await askButtons.first().waitFor()
    assert.equal(await askButtons.count(), 4, 'mỗi chiến dịch một nút Hỏi đáp')
    assert.equal(await page.locator('table button, [role="row"] button').filter({ hasText: /^Trợ lý aka$/ }).count(), 0)
    await askButtons.first().scrollIntoViewIfNeeded()
    await shot('02-nut-hoi-dap')
    ok('cột Hành động có nút "Hỏi đáp"')

    // 3. Bấm nút: khung mở trên trang Chiến dịch, đọc đủ thông báo, câu trả lời, việc có nút.
    await launcher.click()
    await panel.waitFor({ state: 'visible' })
    await page.waitForFunction(() => document.activeElement?.id === 'assistant-composer-input')
    await panel.getByText('Chiến dịch "Mời khách cũ tháng 12" đã tạm dừng').waitFor()
    await panel.getByText(/đã đăng xuất lúc 9:12/).waitFor()
    await panel.getByRole('button', { name: 'Mở chiến dịch kết bạn' }).waitFor()
    await page.waitForTimeout(300)
    // Đáy thanh trên cùng của app (nút Cập nhật / Đăng xuất): khung Trợ lý không được đè lên.
    const topbarBottom = () => page.evaluate(() => {
      const bar = document.querySelector('.app-utility-topbar')
      return bar ? bar.getBoundingClientRect().bottom : 0
    })
    const panelBox = await panel.boundingBox()
    assert.ok(panelBox.y >= await topbarBottom() && panelBox.y + panelBox.height <= 800, `khung nằm trong cửa sổ: ${JSON.stringify(panelBox)}`)
    await shot('03-khung-mo')
    ok('khung mở: thông báo, câu trả lời, việc kèm nút')

    // 4. Không còn lệnh "/".
    assert.doesNotMatch(await composer.getAttribute('placeholder'), /\//)
    await composer.fill('/tao')
    await page.waitForTimeout(300)
    assert.equal(await page.locator('.assistant-command-menu, [role="listbox"]').count(), 0)
    assert.ok(!(await state()).calls.includes('GET /ai-assistant/commands'))
    await composer.fill('')
    ok('gõ "/" không mở danh sách tạo chiến dịch')

    // 5. Gửi câu hỏi.
    await composer.fill('Chiến dịch Mời khách cũ thế nào?')
    await composer.press('Enter')
    await panel.getByText(/gửi được 128\/300 tin/).waitFor()
    ok('gửi câu hỏi, hiện câu trả lời')

    // 6. Nút "Mở chiến dịch kết bạn" → chọn đúng chiến dịch ở trang Chiến dịch.
    await panel.getByRole('button', { name: 'Mở chiến dịch kết bạn' }).click()
    await page.locator('.campaign-detail, [class*="detail"]').getByText('Kết bạn khách hội chợ').first().waitFor()
    await shot('06-mo-chien-dich')
    ok('nút trong câu trả lời mở đúng chiến dịch')

    // 7. Nút "Mở Hội chợ Đà Nẵng" → cửa sổ Nhóm data.
    if (!(await panel.isVisible())) await launcher.click()
    await panel.getByRole('button', { name: 'Mở Hội chợ Đà Nẵng' }).click()
    await page.locator('.data-group-manager-backdrop').waitFor()
    await shot('07-nhom-data')
    await page.locator('.data-group-manager-header').getByTitle('Đóng').click()
    await page.locator('.data-group-manager-backdrop').waitFor({ state: 'detached' })
    ok('nút trong câu trả lời mở Nhóm data')

    // 8. Nút "Tạo chiến dịch nhắn lại" → form tạo chiến dịch của Desktop.
    if (!(await panel.isVisible())) await launcher.click()
    await panel.getByRole('button', { name: 'Tạo chiến dịch nhắn lại' }).click()
    await page.locator('.campaign-form-modal-overlay').waitFor()
    await shot('08-form-tao-chien-dich')
    assert.equal(await panel.isVisible(), false, 'mở form thì khung Trợ lý aka thu lại')
    await page.keyboard.press('Escape')
    if (await page.locator('.campaign-form-modal-overlay').count()) {
      await page.locator('.campaign-form-modal-overlay').getByRole('button', { name: /Đóng|Hủy|Huỷ/ }).first().click()
    }
    await page.locator('.campaign-form-modal-overlay').waitFor({ state: 'detached' })
    ok('"Tạo chiến dịch" mở form chiến dịch Desktop')

    // 9. Ctrl+J bật / tắt; Esc thu nhỏ.
    await page.mouse.click(640, 60)
    await page.keyboard.press('Control+j')
    await panel.waitFor({ state: 'visible' })
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    ok('Ctrl+J mở, Esc thu nhỏ')

    // 10. Mở rộng thành cột phải trong bố cục thật.
    await page.keyboard.press('Control+j')
    await panel.waitFor({ state: 'visible' })
    await panel.getByRole('button', { name: 'Mở rộng thành cột bên phải' }).click()
    const docked = await panel.boundingBox()
    assert.ok(docked.y >= await topbarBottom() && docked.height > 680 && docked.x + docked.width >= 1264 && docked.width >= 440, `cột phải ${JSON.stringify(docked)}`)
    await shot('10-cot-phai')
    await panel.getByRole('button', { name: 'Thu về khung nổi' }).click()
    ok('mở rộng thành cột phải')

    // 11. Tab Hẹn lịch aka, Cài đặt.
    await panel.getByRole('button', { name: /Hẹn lịch aka/ }).click()
    await panel.getByText('Báo cáo kết quả gửi tin mỗi sáng').waitFor()
    await shot('11-hen-lich')
    await panel.getByRole('button', { name: /Cài đặt/ }).click()
    await panel.getByText('Nút Trợ lý aka').waitFor()
    await shot('11-cai-dat')
    await panel.getByRole('button', { name: /Trò chuyện/ }).click()
    await page.keyboard.press('Escape')
    ok('tab Hẹn lịch aka, Cài đặt')

    // 12. Trang Trình duyệt: nút thu thành tab mép phải.
    await page.getByRole('button', { name: 'Trình duyệt' }).first().click()
    await page.locator('.aka-assistant-edge').waitFor()
    assert.equal(await launcher.count(), 0)
    await shot('12-trinh-duyet')
    await page.getByRole('button', { name: 'Chiến dịch' }).first().click()
    await launcher.waitFor()
    ok('trang Trình duyệt: tab mép phải')

    // 13. Giao diện tối.
    await page.evaluate(() => document.body.classList.remove('theme-light'))
    await launcher.click()
    await panel.waitFor({ state: 'visible' })
    await page.waitForTimeout(300)
    await shot('13-giao-dien-toi')
    await page.keyboard.press('Escape')
    await page.evaluate(() => document.body.classList.add('theme-light'))
    ok('giao diện tối')

    // 14. Cửa sổ nhỏ 1024×640: nút không đè nút nào, khung vừa cửa sổ.
    await page.setViewportSize({ width: 1024, height: 640 })
    await page.waitForTimeout(300)
    const small = await launcher.boundingBox()
    assert.equal(Math.round(small.x + small.width), 1024 - 20)
    assert.deepEqual(await coveredControls(), [], 'cửa sổ nhỏ: nút nổi không đè nút nào')
    await launcher.click()
    await panel.waitFor({ state: 'visible' })
    await page.waitForTimeout(300)
    const smallPanel = await panel.boundingBox()
    assert.ok(smallPanel.y >= await topbarBottom() && smallPanel.y + smallPanel.height <= 640 && smallPanel.x >= 0, `khung ${JSON.stringify(smallPanel)}`)
    await shot('14-cua-so-nho')
    await page.keyboard.press('Escape')
    ok('cửa sổ 1024×640')

    // 15. Chưa có iPhone nhận thông báo: thẻ "akaBiz đã có trên iPhone" trên nút ở trang Chiến dịch; không có trên trang Thông báo
    //     (trang đó có thẻ riêng cùng lời); "Để sau" ẩn cả hai.
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.evaluate(() => localStorage.setItem('smoke.noIphone', '1'))
    await page.reload()
    await page.getByText('Mời khách cũ tháng 12').first().waitFor({ timeout: 15000 })
    const promoCard = page.locator('.ios-app-promo-card')
    await promoCard.waitFor()
    // Hai lượt: thông báo nổi đọc mốc báo cáo (có từ trước) + thẻ iPhone đọc một lần cho cả lần mở app.
    const settingsReads = (await state()).ipc['notificationCenter.getSettings']
    assert.ok(settingsReads <= 2, `lượt đọc cài đặt thông báo khi mở app: ${settingsReads}`)
    await page.waitForTimeout(250)
    const cardBox = await promoCard.boundingBox()
    const launcherBox = await launcher.boundingBox()
    assert.ok(cardBox.y + cardBox.height <= launcherBox.y && cardBox.y >= await topbarBottom(), `thẻ nằm trên nút: ${JSON.stringify(cardBox)}`)
    await promoCard.locator('img').evaluate(img => img.complete ? null : new Promise(done => { img.onload = done; img.onerror = done }))
    assert.ok(await promoCard.locator('img').evaluate(img => img.naturalWidth > 0), 'ảnh mã QR không tải được')
    await shot('15-the-iphone')
    await page.getByRole('button', { name: /^Thông báo/ }).first().click()
    await page.locator('.nc-bell-popover').getByRole('button', { name: 'Xem tất cả' }).click()
    await page.locator('section.nc-ios-invite').waitFor()
    assert.equal(await promoCard.count(), 0, 'trang Thông báo: không có thẻ nổi trùng')
    assert.equal((await state()).ipc['notificationCenter.getSettings'], settingsReads, 'trang Thông báo dùng lại kết quả đã đọc')
    await page.locator('section.nc-ios-invite').locator('img').evaluate(img => img.complete ? null : new Promise(done => { img.onload = done; img.onerror = done }))
    assert.ok(await page.locator('section.nc-ios-invite').locator('img').evaluate(img => img.naturalWidth > 0), 'ảnh mã QR không tải được')
    await shot('15b-trang-thong-bao')
    await page.locator('section.nc-ios-invite').getByRole('button', { name: 'Để sau' }).click()
    assert.equal(await page.locator('section.nc-ios-invite').count(), 0)
    // Cùng một trạng thái: về trang Chiến dịch, thẻ trên nút cũng không hiện.
    await page.getByRole('button', { name: /^Chiến dịch/ }).first().click()
    await page.getByText('Mời khách cũ tháng 12').first().waitFor({ timeout: 15000 })
    await page.waitForTimeout(300)
    assert.equal(await promoCard.count(), 0, 'Để sau ở trang Thông báo cũng ẩn thẻ trên nút')
    await page.evaluate(() => localStorage.removeItem('smoke.noIphone'))
    ok('chưa có app iPhone: thẻ trên nút, trang Thông báo có thẻ riêng, Để sau ẩn')

    assert.deepEqual(pageErrors, [], 'không có lỗi trang')
    ok('không có lỗi trang')
  } catch (error) {
    const page = browser.contexts()[0]?.pages()[0]
    if (page && shots) await page.screenshot({ path: join(shots, 'loi.png') }).catch(() => {})
    console.error('Lỗi trang:', pageErrors.join('\n'))
    console.error('Lỗi console:', consoleErrors.slice(-30).join('\n'))
    throw error
  } finally {
    await browser.close()
  }
  console.log(`\n${cases} PASS`)
}

main().catch(error => { console.error(error); process.exit(1) })
