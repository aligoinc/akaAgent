// node scripts/ui-speed-fe/run-ui-speed-smoke.cjs   (UI_SPEED_CHROMIUM=<Chrome>; UI_SPEED_SHOTS=<thư mục> để chụp)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

async function launch() {
  const executablePath = process.env.UI_SPEED_CHROMIUM
  try { return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] }) }
  catch (error) { if (executablePath) throw error; return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }) }
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-ui-speed-'))
  await build({ entryPoints: [join(__dirname, 'ui-speed-smoke.tsx')], outdir: directory, bundle: true, platform: 'browser', format: 'iife',
    jsx: 'automatic', target: 'chrome120', define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl' }, logLevel: 'error' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="ui-speed-smoke.css"><body><div id="root"></div><script src="ui-speed-smoke.js"></script></body></html>')
  const browser = await launch()
  const shots = process.env.UI_SPEED_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let passed = 0
  const pass = text => { passed++; console.log('PASS', text) }
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(10000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.route(/^https?:/, route => route.abort())
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => !!window.uiSpeedSmoke && document.querySelectorAll('.campaign-table-row').length === 5)
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
    const st = () => page.evaluate(() => window.uiSpeedSmoke.state)
    const row = name => page.locator('.campaign-table-row', { hasText: name })

    // 1. Lý do ngắn trên dòng
    await row('Bị hệ thống dừng').locator('.campaign-note-line', { hasText: 'Dừng sau 4 data lỗi' }).waitFor()
    assert.equal(await row('Bị hệ thống dừng').locator('.campaign-short-reason').count(), 0, 'thẻ lý do lặp lại ghi chú dừng')
    const chipBox = await row('Tài khoản rớt đăng nhập').locator('.campaign-short-reason').boundingBox()
    const cellBox = await row('Tài khoản rớt đăng nhập').locator('.campaign-meta-line').boundingBox()
    assert.ok(chipBox.width < cellBox.width * 0.8, `thẻ lý do bị kéo dài ${chipBox.width}/${cellBox.width}`)
    await row('Tài khoản rớt đăng nhập').locator('.campaign-short-reason', { hasText: 'Mất đăng nhập' }).waitFor()
    assert.match(await row('Hẹn chiều').locator('.campaign-short-reason').innerText(), /^Chạy lúc \d{2}:\d{2}/)
    assert.equal(await row('Chạy bình thường').locator('.campaign-short-reason').count(), 0)
    pass('lý do ngắn: mất đăng nhập, hẹn giờ; không lặp ghi chú dừng; dòng đang chạy không có; thẻ không kéo dài')

    // 2. Hôm nay + Cần xử lý
    await page.locator('.campaign-today-stat', { hasText: '1.234' }).waitFor()
    await page.locator('.campaign-today-stat', { hasText: '17' }).waitFor()
    await page.locator('.campaign-today-stat', { hasText: 'đang chạy' }).waitFor()
    const attention = page.locator('.campaign-today-attention')
    await page.waitForFunction(() => /Cần xử lý\s*2/.test(document.querySelector('.campaign-today-attention')?.textContent || ''))
    pass('Hôm nay: thành công, khách trả lời, đang chạy; Cần xử lý = 1 tin chủ động + 1 dòng (không lặp chiến dịch đã có tin)')
    await attention.click()
    await page.locator('.campaign-today-list li', { hasText: 'Không tìm thấy ô đăng bài' }).waitFor()
    await shot('01-can-xu-ly')
    await page.locator('.campaign-today-list li', { hasText: 'Tài khoản rớt đăng nhập' }).getByRole('button', { name: 'Mở chiến dịch' }).click()
    assert.deepEqual((await st()).opened, [3])
    await page.locator('.campaign-today-list li', { hasText: 'Không tìm thấy ô đăng bài' }).getByRole('button', { name: 'Mở chiến dịch' }).click()
    await page.waitForFunction(() => window.uiSpeedSmoke.state.paths.length === 1)
    assert.deepEqual((await st()).paths, ['/campaigns?campaign=2'])
    pass('Cần xử lý: mở chiến dịch từ dòng và từ tin chủ động')

    // 3. Dòng tiến trình không làm vẽ lại bảng chiến dịch
    await page.waitForTimeout(800)
    const before = (await st()).panelCommits
    for (let i = 0; i < 12; i++) { await page.evaluate(() => window.uiSpeedSmoke.pushLogs(60)); await page.waitForTimeout(40) }
    await page.waitForFunction(() => document.querySelectorAll('.log-entry').length === 500 &&
      document.querySelector('.log-entry .log-message')?.textContent === `Dòng tiến trình ${window.uiSpeedSmoke.lastSeq()}`)
    const after = (await st()).panelCommits
    assert.equal(after - before, 0, `bảng chiến dịch vẽ lại ${after - before} lần khi có dòng tiến trình`)
    const first = await page.locator('.log-entry .log-message').first().innerText()
    assert.equal(first, `Dòng tiến trình ${await page.evaluate(() => window.uiSpeedSmoke.lastSeq())}`)
    pass('720 dòng tiến trình: khung Tiến trình giữ 500 dòng mới nhất, bảng chiến dịch không vẽ lại lần nào')

    // 4. Tạm dừng: đổi ngay, rồi Hoàn tác
    await row('Chờ để tạm dừng').locator('button[title="Tạm dừng chiến dịch"]').click()
    await row('Chờ để tạm dừng').locator('.status-badge', { hasText: 'Đang dừng…' }).waitFor({ timeout: 150 })
    pass('bấm tạm dừng: dòng hiện "Đang dừng…" ngay, trước khi máy trả lời')
    await page.locator('.app-toast', { hasText: 'Đã tạm dừng "Chờ để tạm dừng"' }).waitFor()
    await row('Chờ để tạm dừng').locator('.status-badge', { hasText: 'tạm dừng' }).waitFor()
    await shot('02-hoan-tac')
    await page.locator('.app-toast').getByRole('button', { name: 'Hoàn tác' }).click()
    await page.waitForFunction(() => window.uiSpeedSmoke.state.updates.some(update => update.id === 5 && update.status === 'chờ xử lý'))
    await row('Chờ để tạm dừng').locator('.status-badge', { hasText: 'chờ xử lý' }).waitFor()
    pass('xong thì báo "Đã tạm dừng", Hoàn tác cho chạy tiếp')

    // 5. Lỗi thì trả về như cũ và báo lý do
    await page.evaluate(() => { window.uiSpeedSmoke.state.failNextUpdate = true })
    await row('Chờ để tạm dừng').locator('button[title="Tạm dừng chiến dịch"]').click()
    await row('Chờ để tạm dừng').locator('.status-badge', { hasText: 'Đang dừng…' }).waitFor({ timeout: 150 })
    await page.getByText('máy chủ bận').first().waitFor()
    await row('Chờ để tạm dừng').locator('.status-badge', { hasText: 'chờ xử lý' }).waitFor()
    assert.equal(await page.locator('.app-toast', { hasText: 'Đã tạm dừng "Chờ để tạm dừng"' }).count(), 0)
    pass('lỗi: dòng trở về "chờ xử lý", báo lý do, không có báo tin thành công')
    const close = page.getByRole('button', { name: /Đóng|OK/ }).first()
    if (await close.count()) await close.click().catch(() => {})

    // 6. Form chiến dịch tải khi mở
    await page.locator('button[title="Thêm chiến dịch"]').first().click()
    await page.locator('.campaign-form-modal-overlay, .modal-overlay').first().waitFor()
    pass('form "Thêm chiến dịch" (tải riêng) vẫn mở được')

    // 7. Danh sách lần trước lúc mở app
    await page.evaluate(() => window.uiSpeedSmoke.setView('startup'))
    await page.locator('.startup-snapshot-banner', { hasText: 'Danh sách lần trước, cập nhật lúc' }).waitFor()
    assert.match(await page.locator('.startup-snapshot-time').innerText(), /cập nhật lúc \d{2}:\d{2} \d{2}\/\d{2}\./)
    assert.equal(await page.locator('.startup-snapshot-row').count(), 5)
    assert.equal(await page.locator('.startup-snapshot button').count(), 0)
    await shot('03-danh-sach-lan-truoc')
    pass('lúc mở app: hiện danh sách lần trước, giờ cập nhật, không có nút bấm')

    assert.deepEqual(pageErrors, [])
    assert.deepEqual((await st()).errors, [])
    pass('không có lỗi trang')
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`Đạt ${passed} nhóm`)
}
main().catch(error => { console.error('FAIL', error.message || error); process.exit(1) })
