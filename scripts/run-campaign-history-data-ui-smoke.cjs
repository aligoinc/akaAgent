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
    await customerFilters.getByTestId('chd-min-days').fill('7')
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
    await page.getByText('Tính năng đang được cập nhật. Vui lòng thử lại sau.').first().waitFor()
    ok('chưa có hàm: báo đang cập nhật')

    // 10. Bảng đọc lỗi: không quay mãi, báo lỗi kèm "Thử lại", bấm thì đọc lại.
    await mount('zalo_message_phone', { fail: { page: 1 } })
    const tableAlert = page.locator('.chd-table-wrap [role="alert"]')
    await tableAlert.waitFor()
    assert.match(await tableAlert.innerText(), /Đọc data quá lâu/)
    assert.equal(await page.locator('.chd-table-wrap').getByText('Đang đọc…').count(), 0)
    assert.equal(await dialog.getByRole('button', { name: 'Tải thêm' }).count(), 0)
    await tableAlert.getByRole('button', { name: 'Thử lại' }).click()
    await table.getByText('Khách 1', { exact: true }).waitFor()
    assert.equal(await tableAlert.count(), 0)
    ok('bảng đọc lỗi: báo lỗi, Thử lại đọc lại')

    // 11. Số đếm đọc lỗi: bỏ số cũ, báo lỗi, Thử lại thì có số lại.
    await mount('zalo_message_phone')
    const results = page.getByTestId('chd-results')
    await results.locator('label', { hasText: 'Thành công' }).locator('.chd-count', { hasText: '4' }).waitFor()
    await page.evaluate(() => { window.chdSmoke.state.failNext.summary = 1 })
    await page.getByTestId('chd-codes').locator('label', { hasText: 'UNK01' }).locator('input').check()
    await results.locator('[role="alert"]').waitFor()
    const counts = await results.locator('.chd-count').allInnerTexts()
    assert.ok(counts.every(text => !/\d/.test(text)), `không còn số đếm cũ: ${counts.join('|')}`)
    assert.equal(await dialog.getByRole('button', { name: /^Chọn cả/ }).count(), 0, 'không có số thì không có nút chọn cả')
    await results.getByRole('button', { name: 'Thử lại' }).click()
    await results.locator('label', { hasText: 'Thành công' }).locator('.chd-count', { hasText: '4' }).waitFor()
    assert.equal(await results.locator('[role="alert"]').count(), 0)
    ok('số đếm đọc lỗi: bỏ số cũ, Thử lại')

    // 12. Nút chọn cả theo đúng ô Kết quả / Lý do đang tick.
    await mount('zalo_message_phone')
    await dialog.getByRole('button', { name: 'Chọn cả 5 data theo bộ lọc' }).waitFor()
    await results.locator('label', { hasText: 'Không rõ kết quả' }).locator('input').uncheck()
    await dialog.getByRole('button', { name: 'Chọn cả 4 data theo bộ lọc' }).waitFor()
    await results.locator('label', { hasText: 'Không rõ kết quả' }).locator('input').check()
    await page.getByTestId('chd-codes').locator('label', { hasText: 'UNK01' }).locator('input').check()
    await dialog.getByRole('button', { name: 'Chọn cả 1 data theo bộ lọc' }).waitFor()
    ok('nút chọn cả theo Kết quả / Lý do')

    // 13. Chọn cả: bỏ dòng không chọn được (SĐT sai) và báo số dòng bỏ.
    await mount('zalo_message_phone', { invalidPhone: true })
    await dialog.getByRole('button', { name: 'Chọn cả 6 data theo bộ lọc' }).click()
    await page.waitForFunction(() => document.querySelector('[data-testid="chd-selected"]').textContent === 'Đã chọn 5')
    assert.equal(await page.getByTestId('chd-skipped').innerText(), '1 dòng không chọn được.')
    assert.equal((await requests()).filter(r => r.mode === 'ids').length, 1)
    await table.locator('tbody tr').nth(0).click()
    assert.equal(await selected.innerText(), 'Đã chọn 4')
    assert.equal(await page.getByTestId('chd-skipped').count(), 0)
    ok('chọn cả: bỏ dòng SĐT sai và báo')

    // 14. Esc: đóng danh sách chọn trước, rồi đóng form.
    await mount('zalo_message_phone')
    await table.getByText('Khách 1', { exact: true }).waitFor()
    const closedBefore = await page.evaluate(() => window.chdSmoke.state.closed)
    await page.getByTestId('chd-accounts').locator('button.chd-select').click()
    await page.locator('.chd-menu').waitFor()
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.chd-menu').count(), 0, 'Esc đóng danh sách chọn')
    assert.equal(await page.evaluate(() => window.chdSmoke.state.closed), closedBefore)
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(() => window.chdSmoke.state.closed), closedBefore + 1, 'Esc lần hai đóng form')
    ok('Esc: đóng danh sách chọn rồi đóng form')

    // 15. Tên dài 260 ký tự: các cột khác giữ độ rộng, dòng không cao lên.
    await mount('zalo_message_phone', { longName: true })
    await table.locator('tbody tr').first().waitFor()
    const layout = await page.evaluate(() => {
      const heads = [...document.querySelectorAll('[data-testid="chd-table"] thead th')].map(th => Math.round(th.getBoundingClientRect().width))
      const heights = [...document.querySelectorAll('[data-testid="chd-table"] tbody tr')].map(tr => Math.round(tr.getBoundingClientRect().height))
      return { heads, heights }
    })
    assert.ok(layout.heads[0] >= 24 && layout.heads.slice(1).every(w => w >= 60), `cột bị bóp: ${layout.heads.join(',')}`)
    assert.ok(layout.heights.every(h => h <= 64), `dòng cao: ${layout.heights.join(',')}`)
    await shot('5-ten-dai')
    ok('tên dài không bóp cột khác')

    // 16. Ô Kết quả cuối cùng không bỏ tick được, không gửi results rỗng.
    await mount('zalo_message_friend', { accounts: [11] })
    await table.getByText('Khách 1', { exact: true }).waitFor()
    for (;;) {
      const boxes = results.locator('input[type="checkbox"]:checked:not(:disabled)')
      if (!(await boxes.count())) break
      await boxes.first().uncheck()
    }
    const ticked = results.locator('input[type="checkbox"]:checked')
    assert.equal(await ticked.count(), 1)
    assert.equal(await ticked.first().isDisabled(), true)
    await page.waitForTimeout(500)
    assert.ok((await requests()).every(r => r.results.length > 0), 'không gửi results rỗng')
    ok('ô Kết quả cuối không bỏ tick được')

    // 17. Phản hồi sai khuôn: báo lỗi chung, không vỡ form.
    await mount('zalo_message_phone', { malformed: ['page'] })
    await page.locator('.chd-table-wrap [role="alert"]').getByText('Không đọc được data từ chiến dịch cũ. Vui lòng thử lại.').waitFor()
    ok('phản hồi sai khuôn: báo lỗi')

    // 18. Hai ô số (theo khách): chỉ chữ số, kẹp trong khoảng; ô hiện đúng số gửi đi, không yêu cầu nào bị từ chối.
    await mount('zalo_message_remarketing_customer', { accounts: [11] })
    await table.getByText('Khách 2', { exact: true }).waitFor()
    const filters = page.getByTestId('chd-customer-filters')
    const rejected = () => page.evaluate(() => window.chdSmoke.state.rejected)
    const NUMBER_CASES = [
      // gõ / dán, ô "ít nhất N ngày" (tối đa 3650), ô "tối đa N lần" (tối đa 10000)
      ['0', 0, 0], ['1', 1, 1], ['7', 7, 7], ['3650', 3650, 3650], ['3651', 3650, 3651], ['10000', 3650, 10000], ['10001', 3650, 10000],
      ['99999', 3650, 10000], ['-5', 5, 5], ['2.5', 25, 25], ['1e3', 13, 13], ['007', 7, 7], ['abc', null, null], ['1.000', 1000, 1000],
      [' 30 ngày', 30, 30],
    ]
    for (const [testId, field, column] of [['chd-min-days', 'minDaysSinceLast', 1], ['chd-max-sends', 'maxSends', 2]]) {
      const input = filters.getByTestId(testId)
      assert.equal(await input.getAttribute('inputmode'), 'numeric')
      assert.equal(await input.getAttribute('type'), 'text')
      for (const how of ['fill', 'type']) {
        for (const line of NUMBER_CASES) {
          const [typed, expected] = [line[0], line[column]]
          // Về trống trước (gửi null) để mỗi giá trị là một thay đổi thật.
          await input.fill('')
          await page.waitForFunction(f => { const r = window.chdSmoke.state.requests.filter(x => x.mode === 'page').pop(); return r && r[f] === null }, field)
          if (how === 'fill') await input.fill(typed)
          else await input.pressSequentially(typed)
          assert.equal(await input.inputValue(), expected === null ? '' : String(expected), `${testId} ${how} ${JSON.stringify(typed)}: ô hiện`)
          if (expected === null) await page.waitForTimeout(600)
          else await page.waitForFunction(([f, v]) => { const r = window.chdSmoke.state.requests.filter(x => x.mode === 'page').pop(); return r && r[f] === v }, [field, expected])
          assert.equal((await lastOf('page'))[field], expected, `${testId} ${how} ${JSON.stringify(typed)}: gửi`)
        }
      }
      await input.fill('')
    }
    assert.deepEqual(await rejected(), [], 'không yêu cầu nào bị từ chối')
    assert.equal(await dialog.getByRole('alert').count(), 0, 'không báo lỗi')
    ok('ô số theo khách: chỉ chữ số, kẹp khoảng, ô = số gửi')

    // 19. Ô tìm kiếm tối đa 100 ký tự; ô ngày có max = hôm nay, năm 5 chữ số không được gửi.
    await mount('zalo_message_phone')
    await table.getByText('Khách 1', { exact: true }).waitFor()
    assert.equal(await dialog.getByPlaceholder('Tìm tên, SĐT, UID').getAttribute('maxlength'), '100')
    assert.equal(await page.getByTestId('chd-campaigns').locator('input[type="search"]').getAttribute('maxlength'), '100')
    const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()))
    const dates = page.locator('.chd-filters input[type="date"]')
    assert.equal(await dates.nth(0).getAttribute('max'), today)
    assert.equal(await dates.nth(1).getAttribute('max'), today)
    const before = (await requests()).length
    await dates.nth(1).evaluate(el => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(el, '29999-03-11'); el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.waitForTimeout(600)
    assert.ok((await requests()).slice(before).every(r => r.to !== '29999-03-11'), 'năm 5 chữ số không được gửi')
    assert.deepEqual(await rejected(), [], 'không yêu cầu nào bị từ chối')
    ok('ô tìm kiếm 100 ký tự, ô ngày max = hôm nay, năm 5 chữ số không gửi')

    assert.deepEqual(pageErrors, [])
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`${cases} nhóm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
