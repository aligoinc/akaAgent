// Danh sách chiến dịch gom chiến dịch đăng tin theo nhóm tin (bản thiết kế "Danh sách chiến dịch + kết quả chạy", 10/12/2026).
// node scripts/listing-post/run-campaign-list-ui-smoke.cjs (Chromium của Playwright, không có thì Chrome; LISTING_UI_CHROMIUM=<đường dẫn>; LISTING_UI_SHOTS=<thư mục>).
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, mkdirSync } = require('node:fs')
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
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-listing-list-ui-'))
  await build({ entryPoints: [join(__dirname, 'campaign-list-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl' }, logLevel: 'error' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-list-ui-smoke.css"><body><div id="root"></div><script src="campaign-list-ui-smoke.js"></script></body></html>')
  const browser = await launch()
  const shots = process.env.LISTING_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let passed = 0
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
    page.setDefaultTimeout(10000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.route(/^https?:/, route => route.abort())
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => !!window.listSmoke)
    const state = () => page.evaluate(() => JSON.parse(JSON.stringify(window.listSmoke.state)))
    const listingCalls = async action => (await state()).calls.filter(call => call.method === 'listingPostCall' && call.args[0] === action).map(call => call.args[1])

    // 1. Gom theo nhóm tin: chiến dịch cùng tin đứng liền nhau dưới dòng tiêu đề; chiến dịch khác giữ chỗ.
    await page.getByTestId('listing-group-header').first().waitFor()
    const order = await page.locator('.campaign-table [data-testid="listing-group-header"], .campaign-table .campaign-table-row').evaluateAll(nodes => nodes.map(node => {
      if (node.matches('[data-testid="listing-group-header"]')) return `# ${node.querySelector('.listing-group-count')?.textContent} | ${node.querySelector('.listing-group-title')?.textContent}`
      const inBlock = !!node.closest('[data-testid="listing-group-block"]')
      return `${inBlock ? '  ' : ''}${node.querySelector('.campaign-name-line')?.textContent}`
    }))
    assert.deepEqual(order, [
      '# Nhóm tin · 2 | Bán nhà Q7 hẻm xe hơi',
      '  Bán nhà Q7 hẻm xe hơi · Batdongsan · BDS Lan',
      '  Bán nhà Q7 hẻm xe hơi · Nhà Tốt · Nhà Tốt Lan',
      'Nhắn tin khách cũ',
      '# Nhóm tin · 1 | Bán đất Long An',
      '  Bán đất Long An · Alonhadat · Alonhadat Lan'
    ], 'chiến dịch cùng tin nằm trong khung nhóm, chiến dịch khác nằm ngoài')
    const gap = await page.evaluate(() => {
      const block = document.querySelector('[data-testid="listing-group-block"]').getBoundingClientRect()
      const other = [...document.querySelectorAll('.campaign-table-row')].find(row => row.textContent.includes('Nhắn tin khách cũ')).getBoundingClientRect()
      return Math.round(other.top - block.bottom)
    })
    assert.ok(gap >= 8, `có khoảng cách giữa khung nhóm và chiến dịch khác (${gap}px)`)
    assert.match(await page.getByTestId('listing-group-header').first().innerText(), /Tạo 09\/12 08:12/)
    const indexCalls = await listingCalls('campaign_index')
    assert.equal(indexCalls.length, 1, 'đọc nhóm tin một lần cho cả trang')
    assert.deepEqual(indexCalls[0].campaignIds, [301, 302, 303], 'chỉ hỏi chiến dịch đăng tin')
    await (shots ? page.screenshot({ path: join(shots, 'campaign-list.png') }) : null)
    passed++

    // 2. Tin đã đăng: dòng trạng thái trên trang + Xem tin mở trong tab trình duyệt của tài khoản.
    const row = name => page.locator('.campaign-table-row', { hasText: name })
    await row('· Batdongsan · BDS Lan').getByText('Trên Batdongsan: Chờ duyệt').waitFor()
    await row('· Batdongsan · BDS Lan').getByRole('button', { name: 'Xem tin' }).click()
    assert.deepEqual((await state()).opens, [{ accountId: 21, openUrl: 'https://batdongsan.com.vn/ban-nha-pr1' }])
    passed++

    // 3. Chưa đăng nhập trang (WP01): Mở trình duyệt ở trang của tài khoản.
    await row('· Nhà Tốt · Nhà Tốt Lan').getByRole('button', { name: 'Mở trình duyệt' }).click()
    const opens = (await state()).opens
    assert.equal(opens.length, 2)
    assert.equal(opens[1].accountId, 22)
    assert.match(opens[1].openUrl, /^https:\/\/(www\.)?(nhatot|chotot)\.com/)
    assert.equal(await row('Nhắn tin khách cũ').locator('.listing-row-extras').count(), 0, 'chiến dịch khác không có nút đăng tin')
    passed++

    // 4. Phí cao hơn mức tối đa (WP03): Sửa phí tối đa mở form sửa tin của chiến dịch; nút Sửa của nhóm cũng vậy.
    await row('· Alonhadat · Alonhadat Lan').getByRole('button', { name: 'Sửa phí tối đa' }).click()
    await page.waitForFunction(() => window.listSmoke.state.calls.some(call => call.method === 'getCampaignConfig' && call.args[0] === 303)
      || window.listSmoke.state.calls.some(call => call.method === 'getDesktopCampaignConfig' && call.args[0] === 303))
    await page.locator('.listing-post-modal').waitFor()
    passed++

    // 5. Tab "Tin đăng" của bảng chi tiết: ảnh bìa + giá · diện tích của tin, trạng thái trên trang, nút xem / sửa tin.
    await page.keyboard.press('Escape').catch(() => {})
    const closeForm = page.locator('.listing-post-modal').getByRole('button', { name: 'Đóng' })
    if (await closeForm.count()) await closeForm.click()
    await page.locator('.listing-post-modal').waitFor({ state: 'detached' })
    await row('· Batdongsan · BDS Lan').locator('.campaign-name-line').click()
    await page.locator('.detail-dock-tab', { hasText: 'Tin đăng' }).click()
    const tab = page.getByTestId('listing-campaign-tab')
    await tab.locator('.listing-source-item-facts', { hasText: '8,5 tỷ · 62 m²' }).waitFor()
    assert.match(await tab.innerText(), /Bán nhà Q7 hẻm xe hơi[\s\S]*Batdongsan · BDS Lan[\s\S]*Trên Batdongsan: Chờ duyệt/)
    assert.deepEqual((await listingCalls('get')).slice(-1), [{ id: 1301 }], 'đọc tin của chiến dịch đang xem')
    await tab.getByRole('button', { name: 'Xem tin đăng' }).click()
    await page.locator('.listing-post-modal').waitFor()
    await (shots ? page.screenshot({ path: join(shots, 'campaign-listing-tab.png') }) : null)
    passed++

    assert.deepEqual(pageErrors, [])
    assert.deepEqual((await state()).errors, [])
  } finally {
    await browser.close()
  }
  console.log(`listing campaign list UI: ${passed} nhóm đạt`)
}
main().catch(error => { console.error(error); process.exit(1) })
