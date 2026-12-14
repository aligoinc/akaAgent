// Trang Tài khoản: nhóm tài khoản Website theo trang + form thêm tài khoản chọn trang bằng lưới nút (10/12/2026).
// node scripts/listing-post/run-account-sites-ui-smoke.cjs (Chromium của Playwright, không có thì Chrome; LISTING_UI_CHROMIUM=<đường dẫn>).
// LISTING_UI_SHOTS=<thư mục> để chụp màn hình.
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

async function launch() {
  const executablePath = process.env.LISTING_UI_CHROMIUM
  try {
    return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] })
  } catch (error) {
    if (executablePath) throw error
    return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })
  }
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-account-sites-ui-'))
  await build({ entryPoints: [join(__dirname, 'account-sites-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl' }, logLevel: 'error' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="account-sites-ui-smoke.css"><body><div id="root"></div><script src="account-sites-ui-smoke.js"></script></body></html>')
  const browser = await launch()
  const shots = process.env.LISTING_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let passed = 0
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 960 } })
    page.setDefaultTimeout(8000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.route(/^https?:/, route => route.abort())
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => !!window.accountSites)
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
    const smoke = () => page.evaluate(() => JSON.parse(JSON.stringify({ ...window.accountSites.state, alert: window.accountSites.alert() })))
    const reset = () => page.evaluate(() => { window.accountSites.reset(); window.accountSites.closeAlert() })
    const site = name => page.getByRole('radio', { name, exact: true })
    const openCreate = async () => {
      await page.locator('button[title="Thêm tài khoản"]').click()
      await page.getByPlaceholder('Tên tài khoản').waitFor()
    }
    const typeSelect = () => page.locator('.account-form-modal select').first()
    const submit = async () => {
      await page.getByRole('button', { name: /^(Tạo|Cập nhật)$/ }).click()
      await page.locator('.account-form-modal').waitFor({ state: 'detached' })
    }

    // 1. Danh sách xếp theo loại tài khoản (như form thêm tài khoản), rồi Website theo trang, Website chung cuối; nút Mở trình duyệt.
    await page.locator('.account-type-group').first().waitFor()
    const groups = await page.locator('.account-type-group').evaluateAll(nodes => nodes.map(node => ({
      title: node.querySelector('.account-type-group-title')?.textContent,
      names: [...node.querySelectorAll('.account-card-name-text')].map(item => item.textContent)
    })))
    // Zalo đứng đầu, rồi Facebook (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md mục 2.1, 14/12/2026).
    assert.deepEqual(groups, [
      { title: 'Zalo (mã QR)', names: ['Zalo Lan'] },
      { title: 'Zalo (web) - Chạy trên server', names: ['Zalo Server Lan'] },
      { title: 'Facebook', names: ['Facebook Lan', 'Facebook Hùng'] },
      { title: 'Email', names: ['Email Lan'] },
      { title: 'Batdongsan', names: ['BDS Lan', 'BDS Hùng'] },
      { title: 'Nhà Tốt', names: ['Nhà Tốt Lan'] },
      { title: 'Website chung', names: ['Website quét'] },
      { title: 'Alonhadat · Cafeland · Guland · Mua Bán', names: [] }
    ])
    // Trang chưa có tài khoản: một dòng nhắc; việc làm được của từng tài khoản; Website chung không cần đăng nhập.
    assert.match(await page.getByTestId('account-website-empty').innerText(), /Chưa có tài khoản\. Bấm nút \+ \(Thêm tài khoản\) rồi chọn trang\./)
    const cardOf = name => page.locator('.account-card', { hasText: name })
    assert.equal(await cardOf('BDS Lan').locator('.account-card-capability').innerText(), 'Đăng tin · Tìm data')
    assert.equal(await cardOf('Nhà Tốt Lan').locator('.account-card-capability').innerText(), 'Đăng tin · Tìm data')
    assert.equal(await cardOf('Website quét').locator('.account-card-capability').innerText(), 'Tìm data')
    assert.equal(await cardOf('Website quét').locator('.account-card-login-status').innerText(), 'Không cần đăng nhập')
    assert.equal(await cardOf('Zalo Lan').locator('.account-card-capability').count(), 0)
    // Chưa đăng nhập trang thì nút Mở trình duyệt nổi bật.
    assert.match(await cardOf('BDS Hùng').locator('.account-card-browser').getAttribute('class'), /btn-primary/)
    assert.match(await cardOf('BDS Lan').locator('.account-card-browser').getAttribute('class'), /btn-secondary/)
    assert.equal(await page.getByRole('button', { name: 'Mở trình duyệt', exact: true }).count(), 4, 'mỗi tài khoản Website một nút')
    await page.locator('.account-type-group', { hasText: 'Nhà Tốt' }).getByRole('button', { name: 'Mở trình duyệt', exact: true }).click()
    assert.deepEqual((await smoke()).navs, [{ accountId: 22, reloadAfterOpen: false }])
    await shot('01-danh-sach')
    passed++
    await reset()

    // 2. Tạo tài khoản Batdongsan: chọn Website, mặc định "Website chung", bấm Batdongsan, lưu ra đúng trang + nút đăng nhập.
    await openCreate()
    await page.getByPlaceholder('Tên tài khoản').fill('BDS Mới')
    await typeSelect().selectOption('web')
    assert.equal(await site('Website chung (chỉ để tìm data)').getAttribute('aria-checked'), 'true', 'mặc định Website chung khi được dùng cả hai')
    assert.deepEqual(await page.locator('.account-website-site').allTextContents(),
      ['Batdongsan', 'Nhà Tốt', 'Alonhadat', 'Cafeland', 'Guland', 'Mua Bán', 'Website chung (chỉ để tìm data)'])
    await page.getByText('Tài khoản Website là một trình duyệt riêng', { exact: false }).waitFor()
    await site('Batdongsan').click()
    assert.equal(await site('Batdongsan').getAttribute('aria-checked'), 'true')
    assert.equal(await site('Website chung (chỉ để tìm data)').getAttribute('aria-checked'), 'false')
    assert.equal(await page.getByText('Tài khoản Website là một trình duyệt riêng', { exact: false }).count(), 0, 'ghi chú Website chung ẩn khi chọn trang BĐS')
    await shot('02-form-batdongsan')
    await submit()
    let data = await smoke()
    assert.deepEqual(data.creates, [{ name: 'BDS Mới', flatformType: 'web', isZaloShowWeb: false, isZaloServer: false, accountGroupId: null, proxyId: null, webSite: 'batdongsan' }])
    assert.deepEqual(data.alert, { isOpen: true, message: 'Đã thêm tài khoản Batdongsan "BDS Mới" thành công.', action: 'Đăng nhập Batdongsan' })
    await page.evaluate(() => window.accountSites.runAlertAction())
    assert.deepEqual((await smoke()).navs, [{ accountId: 100, reloadAfterOpen: true }])
    passed++
    await reset()

    // 3. Đổi trang giữa chừng (Batdongsan → Website chung → Nhà Tốt): lưu theo trang chọn cuối.
    await openCreate()
    await page.getByPlaceholder('Tên tài khoản').fill('Nhà Tốt Mới')
    await typeSelect().selectOption('web')
    await site('Batdongsan').click()
    await site('Website chung (chỉ để tìm data)').click()
    await site('Nhà Tốt').click()
    await submit()
    assert.equal((await smoke()).creates[0].webSite, 'nhatot')
    passed++
    await reset()

    // 4. Website chung: không gửi webSite, không có nút đăng nhập trang.
    await openCreate()
    await page.getByPlaceholder('Tên tài khoản').fill('Quét mới')
    await typeSelect().selectOption('web')
    await site('Mua Bán').click()
    await site('Website chung (chỉ để tìm data)').click()
    await submit()
    data = await smoke()
    assert.deepEqual(data.creates, [{ name: 'Quét mới', flatformType: 'web', isZaloShowWeb: false, isZaloServer: false, accountGroupId: null, proxyId: null }])
    assert.equal(data.alert.action, null)
    passed++
    await reset()

    // 5. Chọn trang rồi đổi sang Facebook: không mang theo trang.
    await openCreate()
    await page.getByPlaceholder('Tên tài khoản').fill('FB Mới')
    await typeSelect().selectOption('web')
    await site('Guland').click()
    await typeSelect().selectOption('facebook')
    assert.equal(await page.locator('.account-website-sites').count(), 0)
    await submit()
    data = await smoke()
    assert.equal(data.creates[0].flatformType, 'facebook')
    assert.equal('webSite' in data.creates[0], false)
    passed++
    await reset()

    // 6. Chỉ được đăng tin (không quét data): không có Website chung, chọn Website thì mặc định trang đầu.
    await page.evaluate(() => window.accountSites.setUser(false, true))
    await openCreate()
    await page.getByPlaceholder('Tên tài khoản').fill('Chỉ đăng tin')
    await typeSelect().selectOption('web')
    assert.equal(await site('Website chung (chỉ để tìm data)').count(), 0)
    assert.equal(await site('Batdongsan').getAttribute('aria-checked'), 'true')
    await submit()
    assert.equal((await smoke()).creates[0].webSite, 'batdongsan')
    passed++
    await reset()

    // 7. Chỉ được quét data: không có nút trang BĐS, lưu Website chung.
    await page.evaluate(() => window.accountSites.setUser(true, false))
    await openCreate()
    await page.getByPlaceholder('Tên tài khoản').fill('Chỉ quét')
    await typeSelect().selectOption('web')
    assert.deepEqual(await page.locator('.account-website-site').allTextContents(), ['Website chung (chỉ để tìm data)'])
    await submit()
    data = await smoke()
    assert.equal(data.creates[0].flatformType, 'web')
    assert.equal('webSite' in data.creates[0], false)
    passed++
    await reset()

    // 8. Sửa tài khoản Batdongsan: chỉ hiện đúng trang đó, khoá; lưu không gửi webSite.
    await page.evaluate(() => window.accountSites.setUser(true, true))
    await page.evaluate(() => window.accountSites.edit(21))
    await page.getByPlaceholder('Tên tài khoản').waitFor()
    assert.deepEqual(await page.locator('.account-website-site').allTextContents(), ['Batdongsan'])
    assert.equal(await site('Batdongsan').getAttribute('aria-checked'), 'true')
    assert.ok(await site('Batdongsan').isDisabled())
    assert.ok(await typeSelect().isDisabled())
    await page.getByPlaceholder('Tên tài khoản').fill('BDS Lan 2')
    await shot('03-sua-batdongsan')
    await submit()
    data = await smoke()
    assert.equal(data.updates.length, 1)
    assert.equal(data.updates[0].id, 21)
    assert.equal(data.updates[0].payload.name, 'BDS Lan 2')
    assert.equal('webSite' in data.updates[0].payload, false)
    passed++
    await reset()

    // 9. Sửa tài khoản Website chung: chỉ hiện nút Website chung, khoá.
    await page.evaluate(() => window.accountSites.edit(23))
    await page.getByPlaceholder('Tên tài khoản').waitFor()
    assert.deepEqual(await page.locator('.account-website-site').allTextContents(), ['Website chung (chỉ để tìm data)'])
    assert.ok(await site('Website chung (chỉ để tìm data)').isDisabled())
    await page.getByRole('button', { name: 'Huỷ', exact: true }).click()
    passed++

    assert.deepEqual(pageErrors, [])
    assert.deepEqual((await smoke()).errors, [])
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`account sites UI: ${passed} nhóm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
