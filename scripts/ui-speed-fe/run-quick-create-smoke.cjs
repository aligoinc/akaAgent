#!/usr/bin/env node
// Tạo nhanh trên form chiến dịch thật (Chromium, IPC giả). Chạy: node scripts/ui-speed-fe/run-quick-create-smoke.cjs
// UI_SPEED_SHOTS=<thư mục> để chụp màn hình; UI_SPEED_CHROMIUM=<Chrome> nếu Playwright chưa có Chromium.
const assert = require('node:assert/strict')
const { withSmokePage } = require('./smoke-page.cjs')

withSmokePage('quick-create-smoke.tsx', { width: 1440, height: 960 }, async ({ page, pass, shot, pageErrors }) => {
  await page.waitForFunction(() => window.smoke)
  const smokeState = () => page.evaluate(() => {
    const s = window.smoke.state
    return { created: s.created, rows: s.rows, alerts: s.alerts.map(a => a.message), confirms: s.confirms.map(c => ({ message: c.message, title: c.options?.title })), closed: s.closed, errors: s.errors }
  })
  const view = page.locator('.quick-view')

  // 1. Mở là màn Tạo nhanh, có 5 loại + Loại khác.
  await view.waitFor()
  for (const label of ['Zalo: nhắn theo SĐT', 'Zalo: nhắn thành viên nhóm', 'Facebook: đăng nhóm', 'Zalo: nhắn bạn bè', 'Facebook: comment vào bài', 'Loại khác…']) {
    await page.getByRole('radio', { name: label }).or(page.getByRole('button', { name: label })).first().waitFor()
  }
  assert.equal(await page.locator('.stepper-layout').count(), 0, 'chưa có bố cục các bước của form đầy đủ')
  await shot('quick-01-mo')
  pass('mở là màn Tạo nhanh với 5 loại và Loại khác')

  // 2. Loại khác: báo dùng form đầy đủ.
  await page.getByRole('button', { name: 'Loại khác…' }).click()
  await page.getByText('Loại này dùng form đầy đủ').waitFor()
  pass('Loại khác báo dùng form đầy đủ')

  // 3. Chọn nhắn theo SĐT: đặt tên sẵn, có "Làm lại như lần trước", tốc độ theo lần trước.
  await page.getByRole('radio', { name: 'Zalo: nhắn theo SĐT' }).click()
  await page.getByText('Làm lại như lần trước:', { exact: false }).waitFor()
  await page.getByText('Chào khách cũ 12/12').first().waitFor()
  const name = await page.locator('#quick-campaign-name').inputValue()
  assert.match(name, /\d{2}\/\d{2}/, `tên đặt sẵn theo ngày (${name})`)
  await page.waitForFunction(() => document.querySelector('.quick-speed input')?.value === '40')
  const gap = await page.locator('.quick-speed input').nth(2).inputValue()
  assert.equal(gap, '45', 'nghỉ giữa 2 tin theo lần trước')
  assert.ok(await page.getByRole('checkbox', { name: /Đổi tên gợi nhớ/ }).isChecked(), 'bật sẵn đổi tên gợi nhớ')
  pass('chọn loại: đặt tên, tốc độ như lần trước, bật sẵn ô hay dùng')

  // 4. Bấm chạy khi chưa đủ: báo lỗi, không tạo gì.
  await page.getByRole('button', { name: 'Chạy chiến dịch' }).click()
  await page.locator('.quick-issues').waitFor()
  const issues = await page.locator('.quick-issues').innerText()
  assert.match(issues, /Chọn ít nhất một tài khoản/)
  assert.match(issues, /chưa có khách nào dùng được/)
  assert.match(issues, /chưa có nội dung/)
  assert.equal((await smokeState()).created.length, 0)
  await shot('quick-02-loi')
  pass('thiếu thì báo đúng chỗ, không tạo chiến dịch')

  // 5. Chọn tài khoản mất đăng nhập: chỉ cảnh báo. Chọn tài khoản đúng, dán danh sách.
  await page.getByRole('button', { name: /Zalo Hà/ }).click()
  await page.getByText('Zalo Hà mất đăng nhập', { exact: false }).waitFor()
  await page.getByRole('button', { name: /Zalo Hà/ }).click()
  await page.getByRole('button', { name: /Zalo Lan/ }).click()
  await page.getByLabel('Dán danh sách').fill('Chị Lan 0909 123 456\nAnh Minh, 0912345678\nchị Lan 0909123456\nkhông có số')
  await page.getByText('2 khách dùng được').waitFor()
  await page.getByText('1 bị trùng, đã bỏ').waitFor()
  await page.getByText('1 dòng không có số điện thoại').waitFor()
  pass('dán danh sách: đếm dùng được / trùng / sai')

  // 6. Nội dung 2 cách viết, xem trước thay tên.
  const content = page.getByLabel(/Nội dung tin nhắn, cách 1/)
  await content.fill('Chào ')
  await page.getByRole('button', { name: 'Chèn tên khách' }).click()
  assert.equal(await content.inputValue(), 'Chào #{FULL_NAME}')
  await page.getByRole('button', { name: /Thêm cách viết/ }).click()
  await page.getByLabel(/Nội dung tin nhắn, cách 2/).fill('Em chào ạ')
  await page.locator('.quick-bubble').filter({ hasText: 'Em chào ạ' }).waitFor()
  await page.getByRole('tab', { name: 'Cách 1' }).click()
  await page.locator('.quick-bubble').filter({ hasText: 'Chào Chị Lan' }).waitFor()
  await page.getByText('2 cách viết, mỗi người nhận một cách', { exact: false }).waitFor()
  await shot('quick-03-du')
  pass('nội dung nhiều cách viết, xem trước thay tên khách')

  // 7. Sang form đầy đủ rồi về: giữ dữ liệu.
  await page.getByRole('button', { name: 'Mở form đầy đủ' }).click()
  await page.locator('.stepper-layout').waitFor()
  await page.getByRole('button', { name: 'Về Tạo nhanh' }).click()
  await view.waitFor()
  assert.equal(await page.getByLabel('Dán danh sách').inputValue(), 'Chị Lan 0909 123 456\nAnh Minh, 0912345678\nchị Lan 0909123456\nkhông có số')
  assert.equal(await page.getByLabel(/Nội dung tin nhắn, cách 2/).count() + await page.getByRole('tab', { name: 'Cách 2' }).count() > 0, true)
  pass('qua form đầy đủ rồi về vẫn giữ dữ liệu')

  // 8. Nháp trên máy: đóng thì hỏi, chọn giữ nháp; mở lại thấy lại.
  await page.waitForTimeout(1800)
  const stored = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('aka.quickCreate.draft.v1:')))
  assert.deepEqual(stored, ['aka.quickCreate.draft.v1:9:7'], 'nháp lưu theo tổ chức:nhân viên')
  await page.getByRole('button', { name: /Chiến dịch/ }).first().click()
  let s = await smokeState()
  assert.equal(s.confirms.at(-1)?.title, 'Đóng form tạo chiến dịch?')
  await page.evaluate(index => window.smoke.answer(index, 'confirm'), s.confirms.length - 1)
  await page.waitForFunction(() => window.smoke.state.closed === 1)
  await page.evaluate(() => window.smoke.open('quick'))
  await view.waitFor()
  await page.waitForFunction(() => document.querySelector('[aria-label="Dán danh sách"]')?.value?.includes('Anh Minh'))
  assert.equal(await page.getByLabel(/Nội dung tin nhắn, cách 1/).inputValue(), 'Chào #{FULL_NAME}')
  await page.getByText('2 khách dùng được').waitFor()
  pass('nháp trên máy: đóng giữ nháp, mở lại đúng chỗ cũ')

  // 8b. Giờ dừng mỗi ngày không sau giờ bắt đầu (tạo nhanh buổi tối với giờ dừng bật sẵn): báo ngay trên màn này, ở mục Lịch chạy,
  // không đẩy sang form đầy đủ, không tạo gì. Đặt giờ dừng 00:00 để luôn trước giờ bắt đầu, bất kể giờ chạy bài kiểm.
  const stopBox = page.getByRole('checkbox', { name: 'Dừng mỗi ngày lúc' })
  if (!(await stopBox.isChecked())) await stopBox.check()
  await page.getByLabel('Giờ dừng mỗi ngày').fill('00:00')
  await page.getByRole('button', { name: 'Chạy chiến dịch' }).click()
  const issueBox = page.locator('.quick-issues')
  await issueBox.getByText(/giờ dừng mỗi ngày \(00:00\) phải sau giờ bắt đầu/).waitFor()
  assert.equal(await issueBox.getByText('Các chỗ này nằm ở form đầy đủ', { exact: false }).count(), 0, 'giờ dừng có ô ngay trên Tạo nhanh, không được bảo sang form đầy đủ')
  assert.equal((await smokeState()).created.length, 0, 'giờ dừng sai thì chưa tạo chiến dịch')
  // Bỏ giờ dừng: bài kiểm chạy được ở mọi giờ trong ngày.
  await stopBox.uncheck()
  pass('giờ dừng không sau giờ bắt đầu: báo ngay ở mục Lịch chạy của Tạo nhanh')

  // 9. Chạy: tạo chiến dịch đúng loại / tài khoản / nội dung, 2 khách.
  await page.getByRole('button', { name: 'Chạy chiến dịch' }).click()
  await page.waitForFunction(() => window.smoke.state.created.length > 0 || window.smoke.state.alerts.length > 0, null, { timeout: 15000 })
  s = await smokeState()
  assert.equal(s.created.length, 1, `tạo được chiến dịch (${s.alerts.join(' | ')})`)
  const created = s.created[0]
  assert.equal(created.actionId, 'zalo_message_phone')
  assert.equal(created.accountId, 11)
  assert.equal(created.content, 'Chào #{FULL_NAME}|Em chào ạ')
  assert.match(created.name, /\d{2}\/\d{2}/)
  await page.waitForFunction(() => window.smoke.state.closed === 2, null, { timeout: 15000 })
  const inserted = (await smokeState()).rows.flat()
  assert.equal(inserted.length, 2, `2 khách được thêm (${JSON.stringify(inserted).slice(0, 300)})`)
  const left = await page.evaluate(() => localStorage.getItem('aka.quickCreate.draft.v1:9:7'))
  assert.equal(left, null, 'tạo xong thì xoá nháp trên máy')
  pass('chạy: tạo đúng chiến dịch, thêm 2 khách, xoá nháp')

  // 10. Đăng nhóm Facebook: dán link nhóm, ô bật sẵn đúng.
  await page.evaluate(() => window.smoke.open('quick'))
  await view.waitFor()
  await page.getByRole('radio', { name: 'Facebook: đăng nhóm' }).click()
  await page.getByLabel('Dán danh sách').fill('https://www.facebook.com/groups/123456789012345\nhttps://www.facebook.com/groups/123456789012345?ref=share\nabc')
  await page.getByText('1 nhóm dùng được').waitFor()
  await page.getByText('1 dòng không có link nhóm').waitFor()
  assert.ok(await page.getByRole('checkbox', { name: /Xáo trộn thứ tự nhóm/ }).isChecked())
  assert.ok(await page.getByRole('checkbox', { name: /Lướt Facebook lúc nghỉ/ }).isChecked())
  // FB Minh là tài khoản Facebook duy nhất: chọn sẵn.
  assert.equal(await page.getByRole('button', { name: /FB Minh/ }).getAttribute('aria-pressed'), 'true')
  await shot('quick-04-dang-nhom')
  pass('đăng nhóm: dán link nhóm, chọn sẵn tài khoản duy nhất, bật sẵn ô hay dùng')

  // 11. Bỏ nháp khi đóng.
  await page.waitForTimeout(1700)
  await page.getByRole('button', { name: /Chiến dịch/ }).first().click()
  s = await smokeState()
  await page.evaluate(index => window.smoke.answer(index, 'cancel'), s.confirms.length - 1)
  await page.waitForFunction(() => window.smoke.state.closed === 3)
  assert.equal(await page.evaluate(() => localStorage.getItem('aka.quickCreate.draft.v1:9:7')), null)
  pass('Bỏ nháp xoá nháp trên máy')

  // 12. Mở form đầy đủ thẳng (mục Form đầy đủ): không có màn Tạo nhanh, có nút Về Tạo nhanh.
  await page.evaluate(() => window.smoke.open('full'))
  await page.locator('.stepper-layout').waitFor()
  assert.equal(await view.count(), 0)
  pass('mở form đầy đủ thẳng')

  assert.deepEqual(pageErrors, [])
  assert.deepEqual((await smokeState()).errors, [])
}).catch(error => { console.error(error); process.exit(1) })
