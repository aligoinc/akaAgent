// Nút của tin chủ động Trợ lý aka ở trang Thông báo Desktop (đợt 3): trang thật trên Chromium của Playwright, IPC giả lập.
// Dùng: CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/assistant-sales-today/run-notification-actions-ui-smoke.cjs
const path = require('path'), assert = require('assert/strict'), esbuild = require('esbuild'), { chromium } = require('playwright')
const ROOT = path.resolve(__dirname, '../..')

async function main() {
  const out = await esbuild.build({
    entryPoints: [path.join(__dirname, 'notification-actions-ui-smoke.tsx')], bundle: true, write: false, format: 'iife', jsx: 'automatic',
    loader: { '.svg': 'dataurl', '.css': 'empty' },
    define: { 'import.meta.url': '"http://localhost/src/renderer/src/pages/x.tsx"', 'process.env.NODE_ENV': '"production"' },
    nodePaths: [path.join(ROOT, 'node_modules')], logLevel: 'silent'
  })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }))
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: out.outputFiles[0].text })
  const ok = msg => console.log('PASS ' + msg)
  const detail = () => page.locator('section[aria-label="Chi tiết thông báo"]')
  const mount = async (actions, chat) => {
    await page.evaluate(([a, c]) => window.actionsSmoke.mount(a, c), [actions, chat])
    await detail().getByText('Khách đang chờ').first().waitFor({ timeout: 5000 })
  }
  const UUID = await page.evaluate(() => window.actionsSmoke.UUID)

  await mount([{ kind: 'open_chat', label: 'Trả lời người đầu tiên', conversationId: UUID, chatConversationId: 51006 }], true)
  await detail().getByRole('button', { name: 'Trả lời người đầu tiên' }).click()
  assert.deepEqual(await page.evaluate(() => window.actionsSmoke.state.opened), [{ kind: 'chat', conversationId: UUID }])
  ok('tin khách đang chờ: nút "Trả lời người đầu tiên" mở hội thoại ở trang Chat')

  await mount([{ kind: 'open_chat', label: 'Trả lời khách', conversationId: UUID }], false)
  assert.equal(await detail().getByRole('button', { name: 'Trả lời khách' }).count(), 0)
  ok('nhân viên không có trang Chat: không hiện nút Trả lời khách')

  await mount([{ kind: 'resume_campaign', label: 'Tiếp tục chạy', campaignId: 9 }, { kind: 'open_campaign', label: 'Xem lý do', campaignId: 9 },
    { kind: 'relogin_account', label: 'Đăng nhập lại', accountId: 4 }], true)
  const labels = await detail().locator('button.nc-open-target').allTextContents()
  assert.deepEqual(labels.map(s => s.trim()), ['Mở chiến dịch', 'Mở tài khoản'])
  await detail().getByRole('button', { name: 'Mở tài khoản' }).click()
  assert.deepEqual(await page.evaluate(() => window.actionsSmoke.state.opened), [{ kind: 'account', id: 4 }])
  ok('việc kẹt: lệnh ghi thành "Mở chiến dịch", đăng nhập lại thành "Mở tài khoản", không trùng nút')

  assert.deepEqual(errors, [])
  await browser.close()
  console.log('OK 3 nhóm')
}
main().catch(error => { console.error(error); process.exit(1) })
