// Ô "Không gửi tin đến Zalo đã bị tài khoản chặn" (V729) bản Desktop trên Chromium của Playwright với IPC giả: báo trước theo danh sách,
// chia danh sách cho nhiều tài khoản, bỏ tích thì cảnh báo, xem tên, Cập nhật đọc lại bạn bè, form sửa báo dòng đang chờ, bạn bè lấy
// lúc chạy, không kiểm được / công tắc tắt thì vẫn dùng được ô.
//   node scripts/zalo-blocked-by-account/run-option-ui-smoke.cjs     (BLOCKED_UI_SHOTS=<thư mục> để chụp màn hình)
const assert = require('node:assert/strict')
const {existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync} = require('node:fs')
const {join} = require('node:path')
const {tmpdir} = require('node:os')
const {build} = require('esbuild')
const {chromium} = require('playwright')

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'akaagent-blocked-option-ui-'))
  const shots = process.env.BLOCKED_UI_SHOTS || ''
  if (shots) mkdirSync(shots, {recursive: true})
  await build({entryPoints: [join(__dirname, 'option-ui-smoke.tsx')], outdir: dir, bundle: true, platform: 'browser', format: 'iife',
    jsx: 'automatic', target: 'chrome120', define: {'process.env.NODE_ENV': '"development"'},
    loader: {'.png': 'dataurl', '.svg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'}, logLevel: 'warning'})
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="option-ui-smoke.css"><body class="theme-light"><div id="root"></div><script src="option-ui-smoke.js"></script></body></html>')
  const executablePath = process.env.BLOCKED_UI_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
  const browser = await chromium.launch(executablePath ? {executablePath, args: ['--no-sandbox']} : {})
  let passed = 0
  const ok = name => { passed++; console.log('PASS', name) }
  try {
    const context = await browser.newContext({viewport: {width: 900, height: 700}, locale: 'vi-VN'})
    await context.route(/^https?:/, route => route.abort())
    const open = async query => {
      const page = await context.newPage(); page.setDefaultTimeout(8000)
      const errors = []; page.on('pageerror', e => errors.push(e.message))
      await page.goto('file://' + join(dir, 'index.html') + (query ? `?${query}` : ''))
      return {page, errors, smoke: () => page.evaluate(() => window.optionSmoke)}
    }
    const label = 'Không gửi tin đến Zalo đã bị tài khoản chặn'

    {
      const {page, errors, smoke} = await open('uids=1000000000000001,1000000000000002,1000000000000003')
      await page.getByText('Tài khoản Zalo Minh Thư đang chặn 2 người. 2 người trong danh sách sẽ không được đưa vào chiến dịch.').waitFor()
      assert.equal(await page.getByRole('checkbox', {name: label}).isChecked(), true)
      const calls = (await smoke()).calls
      assert.equal(calls.length, 1, 'gõ / đổi danh sách gom thành một lượt')
      assert.deepEqual(calls[0], {actionId: 'zalo_message_group_member', accountIds: [100], uids: ['1000000000000001', '1000000000000002', '1000000000000003']})
      if (shots) await page.screenshot({path: join(shots, '1-preview.png')})
      await page.getByRole('button', {name: 'Xem 2 người'}).click()
      await page.getByRole('dialog').getByText('Khách 2').waitFor()
      if (shots) await page.screenshot({path: join(shots, '2-dialog.png')})
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({state: 'detached'})
      await page.getByRole('checkbox', {name: label}).click()
      await page.getByText('2 người tài khoản đã chặn vẫn sẽ được đưa vào chiến dịch.').waitFor()
      assert.equal((await smoke()).checked, false)
      await page.getByRole('button', {name: /Cập nhật danh sách chặn/}).click()
      await page.waitForFunction(() => window.optionSmoke.calls.length === 2)
      assert.deepEqual((await smoke()).refreshed, [100])
      assert.deepEqual(errors, [])
      ok('báo trước, xem tên, bỏ tích thì cảnh báo, Cập nhật đọc lại rồi kiểm lại')
      await page.close()
    }
    {
      const {page, smoke} = await open('accounts=100,101&split=1&uids=1000000000000002,1000000000000001,1000000000000003,1000000000000004')
      await page.getByText('Tài khoản Zalo Minh Thư đang chặn 2 người. 2 người trong danh sách sẽ không được đưa vào chiến dịch.').waitFor()
      await page.getByText('Tài khoản Zalo Shop chưa chặn ai.').waitFor()
      assert.deepEqual((await smoke()).calls[0].accountIds, [100, 101])
      ok('nhiều tài khoản + chia danh sách: mỗi tài khoản một dòng báo')
      await page.close()
    }
    {
      const {page, smoke} = await open('accounts=100,101&split=1&uids=1000000000000001,1000000000000002,1000000000000004,1000000000000003')
      // Chia đều: dòng 0, 2 về Zalo 100; dòng 1, 3 về Zalo 101 → Zalo 100 chỉ nhận 1000000000000001, 1000000000000004 (không ai bị chặn).
      await page.getByText('Tài khoản Zalo Minh Thư đang chặn 2 người. Không ai trong danh sách nhận tin bị chặn.').waitFor()
      assert.equal((await smoke()).calls.length, 1)
      ok('chia danh sách: chỉ đếm dòng thật sự về tài khoản đó')
      await page.close()
    }
    {
      const {page, smoke} = await open('campaign=77')
      await page.getByText('2 người đang chờ gửi đã bị tài khoản chặn. Khi lưu, các dòng này chuyển sang Tạm dừng.').waitFor()
      const calls = (await smoke()).calls
      assert.ok(calls.some(c => c.campaignId === 77))
      if (shots) await page.screenshot({path: join(shots, '3-edit.png')})
      await page.getByRole('checkbox', {name: label}).click()
      await page.getByText('2 người đang chờ gửi đã bị tài khoản chặn và vẫn sẽ nhận tin.').waitFor()
      ok('form sửa: báo dòng đang chờ sẽ chuyển Tạm dừng; bỏ tích thì nói vẫn nhận tin')
      await page.close()
    }
    {
      const {page, smoke} = await open('action=zalo_message_friend&atRun=1&campaign=77&uids=1000000000000002')
      await page.getByText(/Danh sách bạn bè được lấy lúc bắt đầu chạy/).waitFor()
      await page.getByText('Tài khoản Zalo Minh Thư đang chặn 2 người. Không ai trong danh sách nhận tin bị chặn.').waitFor()
      const calls = (await smoke()).calls
      assert.deepEqual(calls, [{actionId: 'zalo_message_friend', accountIds: [100], uids: []}], 'lấy lúc chạy: không gửi danh sách, không hỏi chiến dịch')
      ok('bạn bè "toàn bộ / theo tag": chỉ hỏi tài khoản, không gửi danh sách')
      await page.close()
    }
    {
      for (const mode of ['error', 'off']) {
        const {page, smoke} = await open(`variant=classic&mode=${mode}&uids=1000000000000002`)
        await page.waitForFunction(() => window.optionSmoke.calls.length === 1)
        await page.waitForTimeout(100)
        assert.equal(await page.getByText(/đang chặn/).count(), 0, `${mode}: không báo số người bị chặn`)
        await page.getByRole('checkbox', {name: label}).click()
        assert.equal((await smoke()).checked, false, `${mode}: ô vẫn bấm được`)
        await page.close()
      }
      ok('không kiểm được / công tắc tắt: không báo số, ô vẫn bấm được')
    }
    {
      const {page, smoke} = await open('mode=error')
      await page.getByText('Chưa kiểm được người bị chặn.', {exact: false}).waitFor()
      await page.evaluate(() => { window.optionSmoke.mode = 'ok' })
      await page.getByRole('button', {name: 'Thử lại'}).click()
      await page.getByText('Tài khoản Zalo Minh Thư đang chặn 2 người. Không ai trong danh sách nhận tin bị chặn.').waitFor()
      assert.equal((await smoke()).calls.length, 2)
      ok('lỗi kiểm: báo nhẹ, Thử lại kiểm lại')
      await page.close()
    }
    {
      const page = await context.newPage()
      await page.setViewportSize({width: 360, height: 700})
      await page.goto('file://' + join(dir, 'index.html') + '?accounts=100,101&uids=1000000000000002')
      await page.getByText(/Tài khoản Zalo Minh Thư đang chặn/).waitFor()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      assert.ok(overflow <= 0, `tràn ngang ${overflow}px`)
      if (shots) await page.screenshot({path: join(shots, '4-narrow.png')})
      ok('màn hẹp không tràn ngang')
      await page.close()
    }
  } finally {
    await browser.close()
    rmSync(dir, {recursive: true, force: true})
  }
  console.log(`${passed} nhóm đạt`)
}
main().catch(error => { console.error(error); process.exit(1) })
