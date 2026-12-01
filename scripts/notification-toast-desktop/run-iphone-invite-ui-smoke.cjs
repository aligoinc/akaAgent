// Thẻ mời cài app iPhone ở trang Thông báo (Trợ lý aka chủ động): component thật trên Chromium của Playwright, IPC giả lập.
// Dùng: node scripts/notification-toast-desktop/run-iphone-invite-ui-smoke.cjs
const path = require('path')
const assert = require('assert/strict')
const esbuild = require('esbuild')
const { chromium } = require('playwright')
const ROOT = path.resolve(__dirname, '../..')

async function main() {
  const out = await esbuild.build({
    entryPoints: [path.join(__dirname, 'iphone-invite-ui-smoke.tsx')], bundle: true, write: false, format: 'iife', jsx: 'automatic',
    loader: { '.svg': 'dataurl' }, define: { 'import.meta.url': '"http://localhost/src/renderer/src/components/Notifications/x.tsx"', 'process.env.NODE_ENV': '"production"' },
    nodePaths: [path.join(ROOT, 'node_modules')], logLevel: 'silent'
  })
  const js = out.outputFiles[0].text
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const page = await browser.newPage()
  await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }))
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: js })
  const card = () => page.locator('section.nc-ios-invite')
  const ok = msg => console.log('PASS ' + msg)
  const mount = async scope => { await page.evaluate(s => window.inviteSmoke.mount(s), scope); await page.waitForTimeout(150) }

  await mount('1:10')
  assert.equal(await card().count(), 1)
  assert.equal(await card().locator('img').getAttribute('alt'), 'Mã QR tải app akaBiz Agent trên App Store')
  assert.equal(await card().getByRole('link', { name: 'Mở App Store' }).getAttribute('href'), 'https://apps.apple.com/vn/app/akabiz-agent/id6814697156')
  assert.equal(await card().getByRole('link', { name: 'Mở App Store' }).getAttribute('target'), '_blank')
  assert.equal(await page.evaluate(() => window.inviteSmoke.state.calls), 1)
  ok('chưa có iPhone nhận thông báo: hiện thẻ, mã QR, link App Store mở ngoài; một lượt đọc cài đặt')

  await page.evaluate(() => { window.inviteSmoke.state.devices = [{ id: 1, enabled: true, hasToken: true }] })
  await mount('1:11')
  assert.equal(await card().count(), 0)
  await page.evaluate(() => { window.inviteSmoke.state.devices = [{ id: 1, enabled: false, hasToken: true }, { id: 2, enabled: true, hasToken: false }] })
  await mount('1:12')
  assert.equal(await card().count(), 1)
  ok('đã có iPhone bật nhận: ẩn; máy tắt / chưa có mã đẩy: vẫn hiện')

  await card().getByRole('button', { name: 'Ẩn lời mời cài app' }).click()
  assert.equal(await card().count(), 0)
  const before = await page.evaluate(() => window.inviteSmoke.state.calls)
  await mount('1:12')
  assert.equal(await card().count(), 0)
  assert.equal(await page.evaluate(() => window.inviteSmoke.state.calls), before, 'đã ẩn: không đọc cài đặt')
  await mount('1:13')
  assert.equal(await card().count(), 1, 'nhân viên khác trên cùng máy vẫn thấy')
  ok('bấm Ẩn: không hiện lại, không đọc cài đặt (theo nhân viên)')

  await page.evaluate(() => { const k = 'aka.iphoneAppInvite.hiddenAt:1:12'; localStorage.setItem(k, String(Date.now() - 31 * 86400000)) })
  await mount('1:12')
  assert.equal(await card().count(), 1)
  ok('sau 30 ngày: hiện lại')

  await page.evaluate(() => { window.inviteSmoke.state.fail = true })
  await mount('1:14')
  assert.equal(await card().count(), 0)
  ok('DB chưa có trung tâm thông báo / lỗi: không hiện, không lỗi')
  await browser.close()
  console.log('OK 5 nhóm')
}
main().catch(e => { console.error(e); process.exit(1) })
