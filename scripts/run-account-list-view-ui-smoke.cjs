// Cột tài khoản: ô tìm, nút "Lọc", ô "Sắp xếp", dòng mốc thời gian, lưu lựa chọn theo tổ chức + nhân viên, DB cũ
// (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md mục 2). AccountPanel thật trên Chromium của Playwright, IPC giả, không kết nối production.
// node scripts/run-account-list-view-ui-smoke.cjs   (ACCOUNT_UI_CHROMIUM=<đường dẫn> để dùng Chrome khác; ACCOUNT_UI_SHOTS=<thư mục> để chụp)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

const STORAGE_KEY = 'aka.accountListView.v1:9:7'

async function launch() {
  const executablePath = process.env.ACCOUNT_UI_CHROMIUM
  try {
    return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] })
  } catch (error) {
    if (executablePath) throw error
    return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })
  }
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-account-list-ui-'))
  await build({ entryPoints: [join(__dirname, 'account-list-view-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl' }, logLevel: 'error' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="account-list-view-ui-smoke.css"><body><div id="root"></div><script src="account-list-view-ui-smoke.js"></script></body></html>')
  const browser = await launch()
  const shots = process.env.ACCOUNT_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let passed = 0
  const pass = text => { passed++; console.log('PASS', text) }
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } })
    page.setDefaultTimeout(8000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.route(/^https?:/, route => route.abort())
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => !!window.accountListSmoke)
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }

    const groups = () => page.locator('.account-type-group[data-group]').evaluateAll(nodes => nodes.map(node => [
      node.getAttribute('data-group'), [...node.querySelectorAll('.account-card-name-text')].map(item => item.textContent)
    ]))
    const cardNames = () => page.locator('.account-card-name-text').allTextContents()
    const timeOf = name => page.locator('.account-card', { hasText: name }).locator('.account-card-time')
    const sortSelect = page.getByRole('combobox', { name: 'Sắp xếp', exact: true })
    const filterButton = page.locator('.account-list-filter-button')
    const search = page.getByRole('searchbox', { name: 'Tìm tài khoản' })
    const filterDialog = page.getByRole('dialog', { name: 'Lọc tài khoản' })
    const openFilter = async () => { if (!await filterDialog.isVisible()) await filterButton.click(); await filterDialog.waitFor() }
    const setFilter = async (label, value) => { await openFilter(); await filterDialog.getByLabel(label).selectOption(value) }
    const stored = () => page.evaluate(key => JSON.parse(window.localStorage.getItem(key) || 'null'), STORAGE_KEY)
    const sortOptions = () => sortSelect.locator('option').allTextContents()

    // 1. Mặc định "Hoạt động gần nhất": Zalo đầu, rồi Facebook, SMS, Email; trong nhóm theo bậc trạng thái rồi lần chạy gần nhất.
    await page.locator('.account-type-group').first().waitFor()
    assert.equal(await sortSelect.inputValue(), 'activity_desc')
    assert.deepEqual(await groups(), [
      ['zalo_qr', ['Zalo Lan', 'Zalo Bình']],
      ['facebook', ['FB An', 'FB Chi', 'FB Én', 'FB Dũng']],
      ['sms', ['SMS Hà']],
      ['email', ['Mail Khoa']]
    ])
    assert.equal(await timeOf('FB An').innerText(), 'Chạy 30 phút trước')
    assert.match(await timeOf('FB Chi').innerText(), /^Chạy \d{2}\/\d{2}$/)
    assert.equal(await timeOf('FB Én').innerText(), 'Chưa chạy')
    assert.match(await filterButton.innerText(), /^Lọc$/)
    assert.equal(await page.locator('.account-list-filtering').count(), 0)
    assert.deepEqual(await sortOptions(), ['Hoạt động gần nhất', 'Hoạt động lâu nhất', 'Tạo gần nhất', 'Tạo cũ nhất', 'Tên A → Z'])
    assert.equal(await stored(), null, 'chưa đổi gì thì không ghi')
    await shot('01-mac-dinh')
    pass('mặc định: Zalo → Facebook → SMS → Email, bậc trạng thái rồi hoạt động gần nhất, dòng "Chạy …"')

    // 2. Hoạt động lâu nhất: trong cùng bậc, chạy lâu nhất trước.
    await sortSelect.selectOption('activity_asc')
    assert.deepEqual((await groups())[1][1], ['FB Chi', 'FB An', 'FB Én', 'FB Dũng'])
    pass('Hoạt động lâu nhất')

    // 3. Tạo gần nhất / Tạo cũ nhất: dòng "Tạo dd/mm/yyyy".
    await sortSelect.selectOption('created_desc')
    assert.deepEqual((await groups())[1][1], ['FB Chi', 'FB An', 'FB Én', 'FB Dũng'])
    assert.match(await timeOf('FB Chi').innerText(), /^Tạo \d{2}\/\d{2}\/\d{4}$/)
    await sortSelect.selectOption('created_asc')
    assert.deepEqual((await groups())[1][1], ['FB An', 'FB Chi', 'FB Én', 'FB Dũng'])
    pass('Tạo gần nhất / cũ nhất, dòng "Tạo …"')

    // 4. Tên A → Z: không có dòng mốc; lưu cách sắp.
    await sortSelect.selectOption('name')
    assert.deepEqual((await groups())[0][1], ['Zalo Lan', 'Zalo Bình'], 'bậc trạng thái vẫn đứng trước tên')
    assert.equal(await page.locator('.account-card-time').count(), 0)
    assert.equal((await stored()).sort, 'name')
    pass('Tên A → Z, không dòng mốc, đã lưu cách sắp')

    // 5. Tìm: không dấu, theo SĐT Zalo.
    await search.fill('dung')
    assert.deepEqual(await cardNames(), ['FB Dũng'])
    await search.fill('0909 123')
    assert.deepEqual(await cardNames(), ['Zalo Lan'])
    await search.fill('khong co ai')
    await page.getByText('Không có tài khoản phù hợp bộ lọc').waitFor()
    await search.fill('')
    assert.equal((await cardNames()).length, 8)
    pass('tìm không dấu, theo SĐT Zalo, không có kết quả thì báo')

    // 6. Lọc gộp trong nút "Lọc": nền tảng, đăng nhập, trạng thái chạy, nhóm; dòng "Đang lọc"; Bỏ lọc.
    await setFilter('Nền tảng', 'facebook')
    assert.deepEqual(await cardNames(), ['FB An', 'FB Chi', 'FB Én', 'FB Dũng'])
    assert.equal(await filterButton.innerText(), 'Lọc (1)')
    assert.equal(await page.locator('.account-list-filtering span').innerText(), 'Đang lọc · 4/8 tài khoản')
    const platformOptions = await filterDialog.getByLabel('Nền tảng').locator('option').allTextContents()
    assert.deepEqual(platformOptions, ['Tất cả (8)', 'Zalo (2)', 'Facebook (4)', 'SMS (1)', 'Email (1)'], 'chỉ hiện loại đang có, kèm số')
    await setFilter('Đăng nhập', 'checkpoint')
    assert.deepEqual(await cardNames(), ['FB Dũng'])
    assert.equal(await filterButton.innerText(), 'Lọc (2)')
    await shot('02-loc')
    await filterDialog.getByRole('button', { name: 'Xong', exact: true }).click()
    await filterDialog.waitFor({ state: 'detached' })
    await page.locator('.account-list-filtering').getByRole('button', { name: 'Bỏ lọc' }).click()
    assert.equal((await cardNames()).length, 8)
    assert.match(await filterButton.innerText(), /^Lọc$/)
    await setFilter('Trạng thái chạy', 'restricted')
    assert.deepEqual(await cardNames(), ['FB Én'])
    await setFilter('Trạng thái chạy', 'disabled')
    assert.deepEqual(await cardNames(), ['Mail Khoa'])
    await setFilter('Trạng thái chạy', 'all')
    await setFilter('Nhóm tài khoản', '1')
    assert.deepEqual(await cardNames(), ['FB An'])
    await setFilter('Nhóm tài khoản', 'all')
    await setFilter('Đăng nhập', 'not_logged')
    assert.deepEqual(await cardNames(), ['Zalo Bình', 'SMS Hà'], 'SMS chưa có máy gửi là chưa đăng nhập')
    await filterDialog.getByRole('button', { name: 'Bỏ lọc', exact: true }).click()
    assert.equal((await cardNames()).length, 8)
    pass('lọc theo nền tảng / đăng nhập / trạng thái chạy / nhóm, đếm trong nút, dòng Đang lọc, Bỏ lọc')

    // 7. Mở lại: giữ bộ lọc + cách sắp, ô tìm về trống.
    await setFilter('Nền tảng', 'facebook')
    await filterDialog.getByRole('button', { name: 'Xong', exact: true }).click()
    await search.fill('chi')
    assert.deepEqual((await stored()).filters, { platform: 'facebook', login: 'all', run: 'all', group: 'all' })
    await page.evaluate(() => window.accountListSmoke.remount())
    await page.locator('.account-type-group').first().waitFor()
    assert.equal(await search.inputValue(), '')
    assert.equal(await sortSelect.inputValue(), 'name')
    assert.equal(await filterButton.innerText(), 'Lọc (1)')
    assert.deepEqual(await cardNames(), ['FB An', 'FB Chi', 'FB Én', 'FB Dũng'])
    pass('mở lại giữ bộ lọc và cách sắp, ô tìm về trống')

    // 8. DB cũ (chưa trả accountActivity): ẩn "Hoạt động…", cách sắp đã lưu "Hoạt động gần nhất" chạy như "Tạo gần nhất",
    //    giá trị đã lưu không bị ghi đè.
    await page.evaluate(key => window.localStorage.setItem(key, JSON.stringify({ v: 1,
      filters: { platform: 'all', login: 'all', run: 'all', group: 'all' }, sort: 'activity_desc' })), STORAGE_KEY)
    await page.evaluate(() => window.accountListSmoke.reload(false))
    await page.locator('.account-type-group').first().waitFor()
    assert.deepEqual(await sortOptions(), ['Tạo gần nhất', 'Tạo cũ nhất', 'Tên A → Z'])
    assert.equal(await sortSelect.inputValue(), 'created_desc')
    assert.deepEqual((await groups())[1][1], ['FB Chi', 'FB An', 'FB Én', 'FB Dũng'])
    assert.match(await timeOf('FB Chi').innerText(), /^Tạo /)
    assert.equal((await stored()).sort, 'activity_desc')
    await shot('03-db-cu')
    pass('DB cũ: ẩn Hoạt động, xếp theo ngày tạo, giữ lựa chọn đã lưu')

    // 9. Trang chiến dịch chưa tải xong: vẫn giữ lựa chọn Hoạt động (không nhảy), xếp theo ngày tạo tới khi có số liệu.
    await page.evaluate(() => window.accountListSmoke.reload(null))
    await page.locator('.account-type-group').first().waitFor()
    assert.equal(await sortSelect.inputValue(), 'activity_desc')
    assert.deepEqual((await groups())[1][1], ['FB Chi', 'FB An', 'FB Én', 'FB Dũng'])
    await page.evaluate(() => window.accountListSmoke.reload(true))
    await page.waitForFunction(() => document.querySelector('[data-group="facebook"] .account-card-name-text')?.textContent === 'FB An')
    assert.deepEqual((await groups())[1][1], ['FB An', 'FB Chi', 'FB Én', 'FB Dũng'])
    pass('trang chiến dịch chưa tải: giữ lựa chọn Hoạt động, có số liệu thì xếp lại')

    // 10. Giá trị lưu hỏng hoặc nhóm đã xoá thì về mặc định / bỏ điều kiện nhóm.
    await page.evaluate(key => window.localStorage.setItem(key, JSON.stringify({ v: 1,
      filters: { platform: 'mars', login: 'all', run: 'all', group: 999 }, sort: 'drop' })), STORAGE_KEY)
    await page.evaluate(() => window.accountListSmoke.remount())
    await page.locator('.account-type-group').first().waitFor()
    assert.equal(await sortSelect.inputValue(), 'activity_desc')
    assert.match(await filterButton.innerText(), /^Lọc$/)
    assert.equal((await cardNames()).length, 8)
    pass('giá trị lưu hỏng / nhóm đã xoá thì về mặc định')

    assert.deepEqual(pageErrors, [])
    assert.deepEqual(await page.evaluate(() => window.accountListSmoke.state.errors), [])
    pass('không có lỗi trang')
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`account list view UI: ${passed} nhóm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
