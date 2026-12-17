const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { join, resolve, dirname } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { _electron } = require('playwright')
const XLSX = require('xlsx')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-tiktok-search-found-'))
  let app
  let page
  try {
    const xlsxModule = join(dirname(require.resolve('xlsx')), 'xlsx.mjs')
    await build({ entryPoints: [join(__dirname, 'found-tab-ui-smoke.tsx')], outdir: directory,
      bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
      define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env.BASE_URL': '"/"' }, loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning',
      plugins: [{ name: 'capture-real-excel', setup(build) {
        build.onResolve({ filter: /^xlsx$/ }, () => ({ path: 'xlsx', namespace: 'smoke' }))
        build.onLoad({ filter: /.*/, namespace: 'smoke' }, () => ({ resolveDir: resolve(__dirname, '../..'), contents: `
          export * from ${JSON.stringify(xlsxModule)};
          import { write } from ${JSON.stringify(xlsxModule)};
          export const writeFile = (book, filename) => window.sortSmoke.state.exports.push({
            filename, bytes: write(book, { type: 'base64', bookType: 'xlsx' })
          });` }))
      } }] })
    writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-found-data-export-ui-smoke.css"><body><div id="root"></div><script src="found-tab-ui-smoke.js"></script></body></html>')
    writeFileSync(join(directory, 'main.cjs'), `const { app, BrowserWindow } = require('electron'); app.whenReady().then(() => {
      const win = new BrowserWindow({ show: false, width: 1600, height: 1100, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      win.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/.test(details.url) }));
      win.loadFile(${JSON.stringify(join(directory, 'index.html'))});
    });`)
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({ executablePath: require('electron'), args: [join(directory, 'main.cjs')], cwd: resolve(__dirname, '../..'), env })
    page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    const state = (fn, arg) => page.evaluate(fn, arg)
    const dataTab = page.locator('.detail-dock-tab').filter({ hasText: 'Data tìm được' })
    const head = () => state(() => [...document.querySelectorAll('[data-tiktok-search-found] thead th')].map(th => th.textContent.trim()))
    const body = () => state(() => [...document.querySelectorAll('[data-tiktok-search-found] tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim())))

    await page.getByText('Sort campaign 91', { exact: true }).first().click()
    // Kết quả đọc khi mở tab (như Tìm kiếm data Facebook): đếm hiện sau khi đọc xong.
    await dataTab.click()
    await page.locator('.detail-dock-tab').filter({ hasText: 'Data tìm được (3)' }).waitFor()
    await page.locator('[data-tiktok-search-found]').waitFor()
    assert.equal(await page.locator('[data-tiktok-search-found-count]').innerText(), '1 tài khoản, 2 video tìm được')
    assert.deepEqual(await head(), ['STT', 'Loại', 'Từ khoá', 'Tên hiển thị', 'Tài khoản', 'Giới thiệu', 'Link trong giới thiệu', 'Người theo dõi',
      'Link video', 'Caption', 'SĐT', 'Email'])
    const rows = await body()
    assert.deepEqual(rows.map(row => [row[1], row[2], row[4]]),
      [['Tài khoản', 'cafe đà lạt', '@cafe.dalat'], ['Video', 'cafe đà lạt', '@owner.one'], ['Video', 'cafe view đẹp', '@owner.two']])
    assert.equal(rows[0][7], '15000')
    assert.deepEqual(rows[0].slice(-2), ['0912000111', '-'])
    assert.deepEqual(rows[1].slice(-2), ['0901234567', 'shop@example.com'])
    console.log('PASS tab Data tìm được: đếm tài khoản / video, đủ cột, bỏ trùng giữa các lượt, SĐT / email từ giới thiệu')

    await page.getByRole('button', { name: 'Xuất Excel', exact: true }).click()
    await page.waitForFunction(() => window.sortSmoke.state.exports.length > 0)
    const result = await state(() => window.sortSmoke.state.exports.at(-1))
    assert.match(result.filename, /^found-data-91-/)
    const book = XLSX.read(result.bytes, { type: 'base64' })
    const sheet = XLSX.utils.sheet_to_json(book.Sheets.Sheet1, { header: 1, defval: '' })
    assert.deepEqual(sheet[0], ['Tên', 'Uid', 'Sđt', 'Email', 'Info1', 'Info2', 'Info3', 'Info4', 'Info5', 'Loại', 'Từ khoá', 'Tên hiển thị',
      '@username', 'Link tài khoản', 'Giới thiệu', 'Link trong giới thiệu', 'Người theo dõi', 'Số video', 'Link video', 'Caption', 'Thời gian tìm'])
    assert.equal(sheet.length, 4)
    assert.deepEqual(sheet[1].slice(0, 9), ['Cafe Đà Lạt', '@cafe.dalat', '0912000111', '', '@cafe.dalat', 'https://www.tiktok.com/@cafe.dalat', '15000', '', 'cafe đà lạt'])
    assert.equal(sheet[2][8 + 10], 'https://www.tiktok.com/@owner.one/video/7350192837465012345')
    console.log('PASS Xuất Excel: 9 cột mẫu nhập Nhóm data + mọi thông tin, một dòng mỗi kết quả')

    // Tab "Log tìm kiếm": cả tài khoản lẫn video, cột Link / Caption / giới thiệu, lý do AI.
    const logTab = page.locator('.detail-dock-tab').filter({ hasText: 'Log tìm kiếm' })
    await logTab.click()
    await page.locator('.detail-dock-tab').filter({ hasText: 'Log tìm kiếm (3)' }).waitFor()
    const logHead = await state(() => [...document.querySelectorAll('.find-data-log-grid thead th')].map(th => th.textContent.trim()))
    assert.deepEqual(logHead.slice(0, 6), ['Thời gian', 'Hành động', 'Trạng thái', 'STT', 'Link', 'Caption / giới thiệu'])
    const logText = await page.locator('.find-data-log-grid').innerText()
    for (const text of ['Tài khoản phù hợp', 'Không đúng mô tả (AI)', 'Tổng kết', 'Đặt bàn 0912000111', 'quán cà phê ở Đà Lạt']) assert.ok(logText.includes(text), text)
    assert.ok(!(await page.locator('.detail-dock-tab').filter({ hasText: 'Log tìm video' }).count()))
    console.log('PASS tab Log tìm kiếm: tài khoản + video, cột Link / Caption / giới thiệu, lý do AI')

    // "Thông tin": cài đặt của chiến dịch, cùng chữ với form; không hiện "AI viết lại nội dung" / nội dung tin nhắn khi tắt nhắn tin.
    await page.locator('.detail-dock-tab').filter({ hasText: 'Thông tin' }).first().click()
    await page.getByText('Tìm thêm theo gợi ý của TikTok', { exact: true }).waitFor()
    const info = await state(() => document.querySelector('.campaign-info-section-grid')?.parentElement?.innerText || document.body.innerText)
    for (const text of ['Nguồn', 'Tìm theo từ khoá', 'Tìm gì', 'Tài khoản, Video', 'Số tài khoản lấy trên mỗi từ khoá', '12', 'Người theo dõi tối thiểu',
      '1.000', 'Số video lấy trên mỗi từ khoá', 'Lượt xem tối thiểu', '7 ngày', 'cafe, cà phê', 'Mô tả khách hàng', 'quán cà phê ở Đà Lạt',
      'Bỏ kết quả không đúng mô tả (dùng AI)', 'Comment vào video tìm được', 'Quán đẹp quá', 'Thả tim video khi comment', 'Kiêm nhắn tin',
      'Đẩy kết quả tìm được vào Nhóm data']) assert.ok(info.includes(text), text)
    for (const text of ['AI viết lại nội dung', 'Nội dung tin nhắn', 'Nội dung chính', 'Comment theo']) assert.ok(!info.includes(text), text)
    console.log('PASS Thông tin: đủ cài đặt Tìm kiếm TikTok, không hiện dòng không dùng')

    await state(() => { window.sortSmoke.state.emptyFound = true })
    await page.getByText('Sort campaign 92', { exact: true }).first().click()
    await page.getByText('Sort campaign 91', { exact: true }).first().click()
    await page.locator('.detail-dock-tab').filter({ hasText: 'Data tìm được' }).first().click()
    await page.locator('.detail-dock-tab').filter({ hasText: 'Data tìm được (0)' }).waitFor()
    await page.getByText('Chưa có data nào.', { exact: true }).waitFor()
    console.log('PASS chưa tìm được gì: tab vẫn có, đếm 0')
  } catch (error) {
    try { console.error('body:', (await page.evaluate(() => document.body.innerText)).slice(0, 2000)) } catch {}
    throw error
  } finally {
    if (app) await app.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
