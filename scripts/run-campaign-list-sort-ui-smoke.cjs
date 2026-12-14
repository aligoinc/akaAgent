// Danh sách chiến dịch: ô Sắp xếp, nút đổi chiều, ô Thời gian lọc theo cột đang sắp, cột ngày, lưu cách sắp, DB cũ
// (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md mục 3). CampaignPanel thật trên Chromium của Playwright, IPC giả, không kết nối production.
// node scripts/run-campaign-list-sort-ui-smoke.cjs   (SORT_UI_CHROMIUM=<đường dẫn> để dùng Chrome khác; SORT_UI_SHOTS=<thư mục> để chụp)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

const STORAGE_KEY = 'aka.campaignListView.v1:1:41'

async function launch() {
  const executablePath = process.env.SORT_UI_CHROMIUM
  try {
    return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] })
  } catch (error) {
    if (executablePath) throw error
    return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })
  }
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-campaign-sort-ui-'))
  await build({ entryPoints: [join(__dirname, 'campaign-list-sort-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl' }, logLevel: 'error' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-list-sort-ui-smoke.css"><body><div id="root"></div><script src="campaign-list-sort-ui-smoke.js"></script></body></html>')
  const browser = await launch()
  const shots = process.env.SORT_UI_SHOTS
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
    await page.waitForFunction(() => !!window.sortSmoke)
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }

    const sortButton = page.locator('[data-campaign-filter="sort"]')
    const dirButton = page.locator('.campaign-sort-dir-button')
    const timeButton = page.locator('[data-campaign-filter="time"]')
    const header = page.locator('.campaign-table-header .col-send-date, .campaign-col.col-send-date').first()
    const lastQuery = () => page.evaluate(() => window.sortSmoke.lastQuery())
    const rowNames = () => page.locator('.campaign-table-row').evaluateAll(nodes => nodes.map(node => {
      const draftName = node.querySelector('.campaign-draft-name')
      if (draftName) return `draft:${draftName.textContent.trim()}`
      const line = node.querySelector('.campaign-name-line')
      return `campaign:${line ? line.childNodes[0].textContent.trim() : '?'}`
    }))
    const expectedNames = (by, dir, withDraft) => page.evaluate(({ by, dir, withDraft }) => {
      const smoke = window.sortSmoke
      return smoke.expected(by, dir, withDraft).map(key => key.startsWith('draft:')
        ? `draft:${smoke.draft.name}`
        : `campaign:${smoke.campaigns.find(row => `campaign:${row.id}` === key).name}`)
    }, { by, dir, withDraft })
    const waitOrder = async (by, dir, withDraft) => {
      const expected = await expectedNames(by, dir, withDraft)
      await page.waitForFunction(names => {
        const nodes = [...document.querySelectorAll('.campaign-table-row')]
        const got = nodes.map(node => {
          const draftName = node.querySelector('.campaign-draft-name')
          if (draftName) return `draft:${draftName.textContent.trim()}`
          const line = node.querySelector('.campaign-name-line')
          return `campaign:${line ? line.childNodes[0].textContent.trim() : '?'}`
        })
        return JSON.stringify(got) === JSON.stringify(names)
      }, expected).catch(() => {})
      assert.deepEqual(await rowNames(), expected)
    }
    const waitQuerySort = async (by, dir) => {
      await page.waitForFunction(sort => {
        const query = window.sortSmoke.lastQuery()
        return query && JSON.stringify(query.filters.sort) === JSON.stringify(sort)
      }, { by, dir })
      return lastQuery()
    }
    const chooseSort = async label => {
      await sortButton.click()
      const popover = page.getByRole('dialog', { name: 'Sắp xếp chiến dịch' })
      await popover.waitFor()
      await popover.getByRole('button', { name: label, exact: true }).click()
      await popover.waitFor({ state: 'detached' })
    }
    const chooseTime = async label => {
      await timeButton.click()
      const popover = page.locator('.campaign-time-filter-popover')
      await popover.waitFor()
      const column = await popover.locator('.campaign-time-filter-column').innerText()
      await popover.getByRole('button', { name: label, exact: true }).click()
      return column
    }
    const storedSort = () => page.evaluate(key => window.localStorage.getItem(key), STORAGE_KEY)

    // 1. Mặc định: gửi sort mặc định, không có nút chiều, cột "Ngày gửi", thứ tự của DB; Sắp xếp đứng trước ô tìm kiếm.
    await page.locator('.campaign-table-row').first().waitFor()
    let query = await waitQuerySort('default', 'desc')
    assert.equal(query.page, 1)
    assert.match(await sortButton.innerText(), /Sắp xếp\s*Mặc định/)
    assert.equal(await dirButton.count(), 0)
    assert.equal((await header.textContent()).trim(), 'Ngày gửi')
    await waitOrder('default', 'desc', false)
    const toolbarOrder = await page.evaluate(() => {
      const sort = document.querySelector('[data-campaign-filter="sort"]')
      const search = document.querySelector('input[aria-label="Tìm chiến dịch"]')
      return !!(sort.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING)
    })
    assert.equal(toolbarOrder, true, 'Sắp xếp phải đứng trước ô tìm kiếm')
    assert.match(await timeButton.innerText(), /Lịch gửi · /)
    assert.equal(await storedSort(), null, 'chưa đổi gì thì không ghi')
    await shot('01-mac-dinh')
    pass('mặc định: sort mặc định, không nút chiều, cột Ngày gửi, Sắp xếp trước ô tìm kiếm, ô Thời gian ghi Lịch gửi')

    // 2. Sang trang 2 rồi chọn Ngày tạo: về trang 1, chiều Gần nhất, cột Ngày tạo, thứ tự theo ngày tạo; ô Thời gian theo Ngày tạo.
    await page.getByRole('button', { name: 'Trang chiến dịch sau' }).click()
    await page.waitForFunction(() => window.sortSmoke.lastQuery()?.page === 2)
    await chooseSort('Ngày tạo')
    query = await waitQuerySort('created', 'desc')
    assert.equal(query.page, 1, 'đổi cách sắp thì về trang 1')
    await page.waitForFunction(() => document.querySelector('.campaign-sort-dir-button')?.textContent.includes('Gần nhất'))
    assert.equal((await header.textContent()).trim(), 'Ngày tạo')
    await waitOrder('created', 'desc', true)
    assert.match(await timeButton.innerText(), /Ngày tạo · /)
    assert.deepEqual(JSON.parse(await storedSort()), { v: 1, sort: { by: 'created', dir: 'desc' } })
    await shot('02-ngay-tao')
    pass('Ngày tạo: về trang 1, Gần nhất, cột và ô Thời gian theo Ngày tạo, lưu cách sắp')

    // 3. Đổi chiều: Cũ nhất, thứ tự ngược, lưu lại.
    await dirButton.click()
    await waitQuerySort('created', 'asc')
    await page.waitForFunction(() => document.querySelector('.campaign-sort-dir-button')?.textContent.includes('Cũ nhất'))
    await waitOrder('created', 'asc', true)
    assert.deepEqual(JSON.parse(await storedSort()), { v: 1, sort: { by: 'created', dir: 'asc' } })
    pass('nút đổi chiều: Cũ nhất, thứ tự ngược, lưu chiều mới')

    // 4. Ngày chạy: về chiều Gần nhất, cột Chạy gần nhất, chiến dịch chưa chạy ghi "Chưa chạy" và đứng cuối;
    //    ô Thời gian ghi "Lọc theo Ngày chạy"; chọn Tất cả thì nháp hiện, nháp không có ngày chạy nên đứng cuối, cũng ghi "Chưa chạy".
    await chooseSort('Ngày chạy')
    await waitQuerySort('last_run', 'desc')
    assert.equal((await header.textContent()).trim(), 'Chạy gần nhất')
    await waitOrder('last_run', 'desc', false)
    const neverRanCell = page.locator('.campaign-table-row').last().locator('.campaign-send-time-line')
    assert.equal(await neverRanCell.innerText(), 'Chưa chạy')
    assert.match(await neverRanCell.getAttribute('class'), /is-empty/)
    assert.equal(await chooseTime('Tất cả'), 'Lọc theo Ngày chạy')
    await page.waitForFunction(() => !('dateFrom' in window.sortSmoke.lastQuery().filters))
    await waitOrder('last_run', 'desc', true)
    const draftRow = page.locator('.campaign-table-row.is-draft')
    assert.equal(await draftRow.locator('.campaign-send-time-line').innerText(), 'Chưa chạy')
    assert.match(await draftRow.locator('.campaign-send-time-line').getAttribute('class'), /is-empty/)
    query = await lastQuery()
    assert.deepEqual(Object.keys(query.drafts[0]).sort(), ['actionId', 'id', 'schedule'], 'Ngày chạy không gửi giờ lưu / tên nháp')
    await shot('03-ngay-chay')
    pass('Ngày chạy: Chạy gần nhất, "Chưa chạy" đứng cuối (cả nháp), ô Thời gian lọc theo Ngày chạy')

    // 5. Ngày cập nhật: nháp gửi kèm giờ lưu để DB sắp chung với chiến dịch.
    await chooseSort('Ngày cập nhật')
    query = await waitQuerySort('updated', 'desc')
    await page.waitForFunction(() => window.sortSmoke.lastQuery().drafts?.[0]?.updatedAt)
    query = await lastQuery()
    assert.equal(query.drafts[0].updatedAt, await page.evaluate(() => window.sortSmoke.draft.updatedAt))
    assert.equal(query.drafts[0].name, undefined)
    assert.equal((await header.textContent()).trim(), 'Cập nhật')
    await waitOrder('updated', 'desc', true)
    pass('Ngày cập nhật: nháp gửi giờ lưu, cột Cập nhật, nháp xếp chung theo giờ lưu')

    // 6. Tên: A → Z, bỏ dấu khi so (An khang, Bánh mì, Cá kho, Đậu hũ), nháp gửi tên; ô Thời gian lọc theo Lịch gửi.
    await chooseSort('Tên')
    await waitQuerySort('name', 'asc')
    await page.waitForFunction(() => window.sortSmoke.lastQuery().drafts?.[0]?.name === 'Nháp Bún chả')
    await page.waitForFunction(() => document.querySelector('.campaign-sort-dir-button')?.textContent.includes('A → Z'))
    await waitOrder('name', 'asc', true)
    assert.equal((await header.textContent()).trim(), 'Ngày gửi')
    assert.equal(await chooseTime('7 ngày'), 'Lọc theo Lịch gửi')
    await page.waitForFunction(() => 'dateFrom' in window.sortSmoke.lastQuery().filters)
    assert.match(await timeButton.innerText(), /Lịch gửi · /)
    await dirButton.click()
    await waitQuerySort('name', 'desc')
    await page.waitForFunction(() => document.querySelector('.campaign-sort-dir-button')?.textContent.includes('Z → A'))
    await dirButton.click()
    await waitQuerySort('name', 'asc')
    await shot('04-ten')
    pass('Tên: A → Z / Z → A, nháp gửi tên, ô Thời gian lọc theo Lịch gửi')

    // 7. Lịch gửi: chiều mặc định Sớm nhất.
    await chooseSort('Lịch gửi')
    await waitQuerySort('schedule', 'asc')
    await page.waitForFunction(() => document.querySelector('.campaign-sort-dir-button')?.textContent.includes('Sớm nhất'))
    await chooseTime('Tất cả')
    await page.waitForFunction(() => !('dateFrom' in window.sortSmoke.lastQuery().filters))
    await waitOrder('schedule', 'asc', true)
    pass('Lịch gửi: Sớm nhất, nháp xếp theo lịch gửi')

    // 8. Mở lại danh sách: giữ cách sắp, bộ lọc (ô Thời gian, ô tìm) về mặc định.
    await page.getByLabel('Tìm chiến dịch').fill('Cá')
    await page.waitForFunction(() => window.sortSmoke.lastQuery().filters.search === 'Cá')
    await page.evaluate(() => window.sortSmoke.remount())
    await page.waitForFunction(() => {
      const query = window.sortSmoke.lastQuery()
      return query.filters.sort.by === 'schedule' && !query.filters.search && 'dateFrom' in query.filters
    })
    assert.match(await sortButton.innerText(), /Lịch gửi/)
    assert.equal(await page.getByLabel('Tìm chiến dịch').inputValue(), '')
    assert.match(await timeButton.innerText(), /Lịch gửi · /)
    pass('mở lại: giữ cách sắp, ô Thời gian và ô tìm về mặc định')

    // 9. Nhân viên khác trên cùng máy: cách sắp riêng (mặc định); quay lại nhân viên cũ thì lấy lại cách sắp đã lưu.
    await page.evaluate(() => window.sortSmoke.switchStaff(42))
    await waitQuerySort('default', 'desc')
    assert.match(await sortButton.innerText(), /Mặc định/)
    assert.equal(await page.evaluate(() => window.localStorage.getItem('aka.campaignListView.v1:1:42')), null)
    await page.evaluate(() => window.sortSmoke.switchStaff(41))
    await waitQuerySort('schedule', 'asc')
    assert.match(await sortButton.innerText(), /Lịch gửi/)
    pass('lưu theo tổ chức + nhân viên: nhân viên khác thấy Mặc định, quay lại giữ cách sắp cũ')

    // 10. Giá trị lưu hỏng thì về Mặc định.
    await page.evaluate(key => window.localStorage.setItem(key, '{"v":1,"sort":{"by":"drop table","dir":"asc"}}'), STORAGE_KEY)
    await page.evaluate(() => window.sortSmoke.remount())
    await waitQuerySort('default', 'desc')
    assert.match(await sortButton.innerText(), /Mặc định/)
    assert.equal(await dirButton.count(), 0)
    pass('giá trị lưu hỏng thì về Mặc định')

    // 11. DB cũ (chưa có V785, không trả sort): ô Sắp xếp khóa, câu báo cần cập nhật máy chủ, cột Ngày gửi, không nút chiều,
    //     cách sắp đã lưu vẫn giữ để dùng khi DB có bản mới.
    await page.evaluate(key => window.localStorage.setItem(key, '{"v":1,"sort":{"by":"created","dir":"asc"}}'), STORAGE_KEY)
    await page.evaluate(() => { window.sortSmoke.state.serverSort = false; window.sortSmoke.remount() })
    await waitQuerySort('created', 'asc')
    await page.locator('.campaign-sort-outdated').waitFor()
    assert.equal(await page.locator('.campaign-sort-outdated').innerText(), 'Cần cập nhật máy chủ để sắp xếp chiến dịch')
    assert.equal(await sortButton.isDisabled(), true)
    assert.match(await sortButton.innerText(), /Mặc định/)
    assert.equal(await dirButton.count(), 0)
    assert.equal((await header.textContent()).trim(), 'Ngày gửi')
    assert.match(await timeButton.innerText(), /Lịch gửi · /)
    await waitOrder('default', 'desc', false)
    assert.deepEqual(JSON.parse(await storedSort()), { v: 1, sort: { by: 'created', dir: 'asc' } })
    await shot('05-db-cu')
    pass('DB cũ: ô Sắp xếp khóa kèm câu báo, danh sách như cũ, cách sắp đã lưu được giữ')

    assert.deepEqual(pageErrors, [])
    assert.deepEqual(await page.evaluate(() => window.sortSmoke.state.errors), [])
    pass('không có lỗi trang')
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`campaign list sort UI: ${passed} nhóm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
