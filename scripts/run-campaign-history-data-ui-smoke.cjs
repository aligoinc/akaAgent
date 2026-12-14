// Form "Lấy data từ chiến dịch cũ" (CampaignHistoryDataModal) với IPC giả, trên Chromium của Playwright.
//   node scripts/run-campaign-history-data-ui-smoke.cjs
//   CHD_UI_SHOTS=<thư mục> node scripts/run-campaign-history-data-ui-smoke.cjs   # kiểm + chụp màn hình
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { chromium } = require('playwright')
const XLSX = require('xlsx')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-chd-ui-'))
  const shots = process.env.CHD_UI_SHOTS || ''
  if (shots) mkdirSync(shots, { recursive: true })
  await build({ entryPoints: [join(__dirname, 'campaign-history-data-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-history-data-ui-smoke.css"><body><div id="root"></div><script src="campaign-history-data-ui-smoke.js"></script></body></html>')
  const chromiumPath = process.env.CHD_UI_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
  const browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath, args: ['--no-sandbox'] } : {})
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(String(error.message)))
    page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text().slice(0, 400)) })
    await page.goto(`file://${join(directory, 'index.html')}`)
    await page.waitForFunction(() => window.chdSmoke)
    const mount = (target, options) => page.evaluate(args => window.chdSmoke.mount(...args), [target, options || {}])
    const requests = () => page.evaluate(() => window.chdSmoke.state.requests)
    const confirmed = () => page.evaluate(() => window.chdSmoke.state.confirmed)
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
    const dialog = page.getByRole('dialog', { name: 'Lấy data từ chiến dịch cũ' })
    const table = page.getByTestId('chd-table')
    const selected = page.getByTestId('chd-selected')
    const ok = name => { cases += 1; console.log(`PASS ${name}`) }
    const lastOf = async mode => (await requests()).filter(r => r.mode === mode).pop()
    const exportSheet = async () => {
      const before = (await requests()).filter(r => r.mode === 'ids').length
      const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByTestId('chd-export').click()])
      const path = join(directory, download.suggestedFilename())
      await download.saveAs(path)
      assert.match(download.suggestedFilename(), /^chien-dich-cu-\d{8}-\d{6}\.xlsx$/)
      assert.equal((await requests()).filter(r => r.mode === 'ids').length, before + 1, 'xuất bằng một lượt ids')
      const book = XLSX.readFile(path)
      return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, defval: '' })
    }

    // 1. Nhắn tin theo SĐT: mọi tài khoản, "Có SĐT" khoá, đọc đủ bốn chế độ.
    await mount('zalo_message_phone')
    await dialog.waitFor()
    await table.getByText('Khách 1', { exact: true }).waitFor()
    assert.match(await dialog.innerText(), /Thêm vào chiến dịch: Chiến dịch đích/)
    assert.equal(await page.getByTestId('chd-accounts').locator('button').isDisabled(), false)
    assert.equal(await page.getByTestId('chd-kinds').locator('button').isDisabled(), false)
    const hasPhone = dialog.locator('label.chd-check', { hasText: 'Có SĐT' }).locator('input')
    assert.equal(await hasPhone.isChecked(), true)
    assert.equal(await hasPhone.isDisabled(), true)
    const pageReq = await lastOf('page')
    assert.deepEqual(pageReq.accountIds, [])
    assert.equal(pageReq.requirePhone, true)
    assert.equal(pageReq.groupBy, 'data')
    assert.ok(await lastOf('catalog') && await lastOf('summary'))
    await page.getByTestId('chd-campaigns').getByText('Chiến dịch 900', { exact: true }).waitFor()
    await page.getByTestId('chd-results').getByText('Thành công').waitFor()
    ok('SĐT: mọi tài khoản, Có SĐT khoá, đọc danh sách / số đếm / bảng')

    // 2. Chọn từng dòng, tải thêm, chọn cả theo bộ lọc (mode ids).
    await table.locator('tbody tr').nth(0).click()
    await table.locator('tbody tr').nth(1).click()
    assert.equal(await selected.innerText(), 'Đã chọn 2')
    await dialog.getByRole('button', { name: 'Tải thêm' }).click()
    await table.getByText('Khách 5', { exact: true }).waitFor()
    assert.equal((await lastOf('page')).cursor, '900:3')
    await dialog.getByRole('button', { name: 'Chọn cả 5 data theo bộ lọc' }).click()
    await page.waitForFunction(() => document.querySelector('[data-testid="chd-selected"]').textContent === 'Đã chọn 5')
    assert.ok(await lastOf('ids'))
    await shot('1-sdt-chon')
    ok('chọn dòng, tải thêm, chọn cả theo bộ lọc')

    // 2b. Xuất Excel theo data: mọi dòng khớp bộ lọc, cột như bảng, kết quả kèm mã.
    const dataSheet = await exportSheet()
    assert.deepEqual(dataSheet[0], ['Tên', 'SĐT', 'UID', 'Tài khoản', 'Chiến dịch', 'Loại', 'Trạng thái data', 'Kết quả', 'Lần chạy cuối', 'Tương tác'])
    assert.equal(dataSheet.length, 6)
    assert.ok(dataSheet.some(line => line[7] === 'Không rõ kết quả (UNK01)'))
    assert.ok(dataSheet.some(line => line[3] === 'Zalo B (đã xoá)'))
    assert.equal(await selected.innerText(), 'Đã chọn 5', 'xuất không đổi lựa chọn')
    ok('xuất Excel theo data')

    // 3. Xác nhận: đếm trùng, đã có, cùng / khác tài khoản, cảnh báo không rõ kết quả + bỏ.
    await dialog.getByRole('button', { name: 'Tiếp tục' }).click()
    const confirm = page.getByTestId('chd-confirm')
    await confirm.waitFor()
    const text = await confirm.innerText()
    assert.match(text, /Đã chọn: 5/)
    assert.match(text, /Gộp 1 dòng trùng/)
    assert.match(text, /Bỏ 1 dòng đã có trong chiến dịch/)
    assert.match(text, /2 dòng thêm tên \+ SĐT \+ UID \(cùng tài khoản\)/)
    assert.match(text, /1 dòng thêm tên \+ SĐT \(tài khoản khác\)/)
    assert.match(text, /Sẽ thêm: 3/)
    assert.match(text, /1 data "Không rõ kết quả"/)
    await shot('2-sdt-xac-nhan')
    await confirm.getByLabel('Bỏ các data này').check()
    assert.match(await confirm.innerText(), /Sẽ thêm: 2/)
    await page.getByRole('button', { name: 'Thêm vào chiến dịch' }).click()
    const rows = await confirmed()
    assert.equal(rows.length, 2)
    const same = rows.find(r => r.phone === '0900000001')
    const other = rows.find(r => r.phone === '0900000002')
    assert.equal(same.uid, '700000000000000001')
    assert.equal(same.sourceAccountId, 11)
    assert.equal(other.uid, '', 'khác tài khoản thì bỏ UID')
    assert.equal(other.sourceUid, '700000000000000002', 'giữ UID gốc để tính lại lúc lưu')
    ok('xác nhận: trùng / đã có / UID cùng tài khoản / bỏ không rõ kết quả')

    // 4. Nhiều tài khoản: bước xác nhận không chia UID, giữ UID gốc + tài khoản gốc.
    await mount('zalo_message_phone', { accounts: [11, 22] })
    await table.getByText('Khách 1', { exact: true }).waitFor()
    await dialog.getByRole('button', { name: 'Chọn cả 5 data theo bộ lọc' }).click()
    await page.waitForFunction(() => document.querySelector('[data-testid="chd-selected"]').textContent === 'Đã chọn 5')
    await dialog.getByRole('button', { name: 'Tiếp tục' }).click()
    await page.getByTestId('chd-confirm').waitFor()
    assert.doesNotMatch(await page.getByTestId('chd-confirm').innerText(), /cùng tài khoản/)
    await page.getByRole('button', { name: 'Thêm vào chiến dịch' }).click()
    const multi = await confirmed()
    assert.equal(multi.find(r => r.phone === '0900000002').sourceAccountId, 22)
    assert.equal(multi.find(r => r.phone === '0900000002').sourceUid, '700000000000000002')
    ok('nhiều tài khoản: giữ UID gốc và tài khoản gốc')

    // 5. Nhắn tin bạn bè: khoá tài khoản + loại, Có UID khoá, "Không có Zalo" tắt.
    await mount('zalo_message_friend', { accounts: [11] })
    await table.getByText('Khách 1', { exact: true }).waitFor()
    assert.equal(await page.getByTestId('chd-accounts').locator('button').isDisabled(), true)
    assert.equal(await page.getByTestId('chd-kinds').locator('button').isDisabled(), true)
    const friendReq = await lastOf('page')
    assert.deepEqual(friendReq.accountIds, [11])
    assert.deepEqual(friendReq.kinds, ['zalo_message_friend'])
    assert.equal(friendReq.requireUid, true)
    assert.equal(await page.getByTestId('chd-results').locator('label', { hasText: 'Không có Zalo' }).locator('input').isDisabled(), true)
    await shot('3-ban-be')
    ok('bạn bè: tài khoản + loại khoá, Có UID khoá')

    // 6. Bạn bè chưa có đúng một tài khoản: báo chọn tài khoản, không đọc gì.
    await mount('zalo_message_friend', { accounts: [11, 22] })
    await page.getByText('Chọn một tài khoản cho chiến dịch trước.').waitFor()
    await page.waitForTimeout(500)
    assert.equal((await requests()).length, 0)
    ok('bạn bè nhiều tài khoản: báo chọn tài khoản')

    // 7. Khách hàng cũ: mặc định theo khách, đổi sang theo data, lọc thêm theo khách.
    await mount('zalo_message_remarketing_customer', { accounts: [11] })
    await table.getByText('Khách 2', { exact: true }).waitFor()
    await table.locator('.chd-tag', { hasText: 'Đang là bạn bè' }).waitFor()
    assert.equal((await lastOf('page')).groupBy, 'customer')
    assert.deepEqual((await lastOf('page')).results.sort(), ['failed', 'success', 'unknown'])
    await table.getByRole('columnheader', { name: 'Khách', exact: true }).waitFor()
    // Tổng số khách có ngay từ trang đầu (còn trang sau) nên nút chọn cả hiện luôn.
    assert.equal((await lastOf('page')).cursor, null)
    await dialog.getByRole('button', { name: 'Tải thêm' }).waitFor()
    await dialog.getByRole('button', { name: 'Chọn cả 37 khách theo bộ lọc' }).waitFor()
    const customerSheet = await exportSheet()
    assert.deepEqual(customerSheet[0], ['Khách', 'SĐT', 'UID', 'Bạn bè', 'Gửi lần cuối', 'Số lần gửi', 'Kết quả gần nhất', 'Chiến dịch gần nhất', 'Tương tác'])
    assert.ok(customerSheet.some(line => line[3] === 'Đang là bạn bè' && line[5] === '2'))
    assert.ok(customerSheet.some(line => /\+1 chiến dịch khác/.test(line[7])))
    const customerFilters = page.getByTestId('chd-customer-filters')
    await customerFilters.locator('input[type="number"]').first().fill('7')
    await page.waitForFunction(() => window.chdSmoke.state.requests.some(r => r.mode === 'page' && r.minDaysSinceLast === 7))
    await customerFilters.getByLabel('Đang là bạn bè').check()
    await page.waitForFunction(() => window.chdSmoke.state.requests.some(r => r.mode === 'page' && r.friend === 'yes'))
    await shot('4-khach-cu-theo-khach')
    await dialog.getByRole('button', { name: 'Theo data', exact: true }).click()
    await page.waitForFunction(() => { const r = window.chdSmoke.state.requests.filter(x => x.mode === 'page').pop(); return r && r.groupBy === 'data' && r.minDaysSinceLast === null })
    assert.equal(await customerFilters.count(), 0)
    await table.getByRole('columnheader', { name: 'Chiến dịch', exact: true }).waitFor()
    ok('khách hàng cũ: theo khách mặc định, lọc thêm, đổi sang theo data')

    // 8. Câu trả lời cũ về sau câu mới thì bỏ.
    await mount('zalo_message_phone', { slowEmptySearch: 1500 })
    await page.waitForFunction(() => window.chdSmoke.state.requests.some(r => r.mode === 'page'))
    await dialog.getByPlaceholder('Tìm tên, SĐT, UID').fill('Khách 2')
    await table.getByText('Khách 2', { exact: true }).waitFor()
    await page.waitForTimeout(1800)
    assert.equal(await table.getByText('Dòng cũ').count(), 0, 'không hiện câu trả lời cũ')
    assert.equal(await table.getByText('Khách 2', { exact: true }).count(), 1)
    ok('bỏ câu trả lời cũ')

    // 9. DB chưa có hàm: câu "đang được cập nhật".
    await mount('zalo_message_phone', { notReady: true })
    await page.getByText('Tính năng đang được cập nhật. Vui lòng thử lại sau.').waitFor()
    ok('chưa có hàm: báo đang cập nhật')

    assert.deepEqual(pageErrors, [])
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`${cases} nhóm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
