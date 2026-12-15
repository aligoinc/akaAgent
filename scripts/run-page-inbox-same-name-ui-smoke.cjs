// Ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" của chiến dịch Nhắn tin khách inbox page (anh chốt 15/12/2026) trên form Desktop thật
// (form thường và form Agent), chạy trong Chromium của Playwright với IPC giả lập, chặn mọi request http.
// Chạy: node scripts/run-page-inbox-same-name-ui-smoke.cjs   (PAGE_INBOX_UI_CHROMIUM=<đường dẫn Chrome> nếu Playwright chưa có Chromium;
// PAGE_INBOX_UI_SHOTS=<thư mục> để chụp ô chọn)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')
const ts = require('typescript')

function loadTexts() {
  const source = readFileSync(join(__dirname, '..', 'src/shared/pageInboxCustomerName.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const module_ = { exports: {} }
  new Function('module', 'exports', 'require', outputText)(module_, module_.exports, require)
  return module_.exports
}
const TEXT = loadTexts()

async function main() {
  // Câu anh duyệt 15/12/2026.
  assert.equal(TEXT.PAGE_INBOX_SEND_SAME_NAME_LABEL, 'Vẫn gửi khi Page có nhiều người trùng tên với khách')
  assert.equal(TEXT.PAGE_INBOX_SEND_SAME_NAME_HINT, 'Tin có thể đến nhầm người cùng tên.')
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-page-inbox-same-name-ui-'))
  await build({ entryPoints: [join(__dirname, 'page-inbox-same-name-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="page-inbox-same-name-ui-smoke.css"><body><div id="root"></div><script src="page-inbox-same-name-ui-smoke.js"></script></body></html>')
  const browser = await chromium.launch({ ...(process.env.PAGE_INBOX_UI_CHROMIUM ? { executablePath: process.env.PAGE_INBOX_UI_CHROMIUM } : {}), args: ['--no-sandbox'] })
  const shots = process.env.PAGE_INBOX_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1550, height: 1100 }, timezoneId: 'Asia/Ho_Chi_Minh' })
    await context.clock.setFixedTime(new Date('2026-12-15T03:00:00Z'))
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage(); page.setDefaultTimeout(15000)
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => window.pageInboxSameNameSmoke)
    const open = (...args) => page.evaluate(a => window.pageInboxSameNameSmoke.open(...a), args)
    const checkbox = page.getByRole('checkbox', { name: TEXT.PAGE_INBOX_SEND_SAME_NAME_LABEL, exact: true })
    const settle = async () => { await checkbox.waitFor(); await page.waitForTimeout(500) }
    const alerts = () => page.evaluate(() => window.pageInboxSameNameSmoke.state.alerts.map(a => a.message))
    const save = async name => {
      if (name) await page.getByPlaceholder('Nhập tên chiến dịch...').fill(name)
      const before = await page.evaluate(() => window.pageInboxSameNameSmoke.state.updated.length)
      const alertsBefore = (await alerts()).length
      await page.getByRole('button', { name: /Lưu chiến dịch|Lưu thay đổi/ }).first().click()
      await page.waitForFunction(([n, a]) => window.pageInboxSameNameSmoke.state.updated.length > n || window.pageInboxSameNameSmoke.state.alerts.length > a,
        [before, alertsBefore], { timeout: 15000 })
      const saved = await page.evaluate(n => window.pageInboxSameNameSmoke.state.updated[n] ?? null, before)
      return { saved: saved && saved.data, alert: saved ? null : (await alerts()).slice(alertsBefore).join(' | ') }
    }

    for (const form of ['normal', 'agent']) {
      // 1. Chiến dịch mới: có ô chọn, mặc định không tích, có dòng nhắc bên dưới.
      await open(form, 'new')
      await settle()
      assert.equal(await checkbox.isChecked(), false, form + ': mặc định không tích')
      await page.getByText(TEXT.PAGE_INBOX_SEND_SAME_NAME_HINT, { exact: true }).waitFor()
      if (shots) await checkbox.locator('xpath=ancestor::div[contains(@class,"stepper-form-group")][1]').screenshot({ path: join(shots, `${form}-01-mac-dinh.png`) })
      await checkbox.check()
      assert.equal(await checkbox.isChecked(), true)
      if (shots) await checkbox.locator('xpath=ancestor::div[contains(@class,"stepper-form-group")][1]').screenshot({ path: join(shots, `${form}-02-da-tich.png`) })
      cases++

      // 2. Sửa chiến dịch cũ chưa có cài đặt: không tích. Tích rồi lưu → ghi true.
      await open(form, 'edit')
      await settle()
      assert.equal(await checkbox.isChecked(), false, form + ': chiến dịch cũ chưa có cài đặt là không tích')
      await checkbox.check()
      const ticked = await save()
      assert.equal(ticked.saved?.extraSettings?.pageInboxSendSameName, true, form + ': ' + ticked.alert)
      assert.equal(ticked.saved.extraSettings.pageInboxPageUid, '900')
      cases++

      // 3. Sửa chiến dịch đã tích: ô đang tích. Bỏ tích rồi lưu → ghi false.
      await open(form, 'edit', { pageInboxSendSameName: true })
      await settle()
      assert.equal(await checkbox.isChecked(), true, form + ': chiến dịch đã tích')
      await checkbox.uncheck()
      const unticked = await save()
      assert.equal(unticked.saved?.extraSettings?.pageInboxSendSameName, false, form + ': ' + unticked.alert)
      cases++

      // 4. Chiến dịch đã tích, chỉ đổi tên: không được làm mất lựa chọn.
      await open(form, 'edit', { pageInboxSendSameName: true })
      await settle()
      const renamed = await save('Đổi tên ' + form)
      assert.equal(renamed.saved?.name, 'Đổi tên ' + form, renamed.alert)
      if (renamed.saved.extraSettings) assert.equal(renamed.saved.extraSettings.pageInboxSendSameName, true)
      cases++

      // 5. Chiến dịch chưa có cài đặt, chỉ đổi tên: không tự bật.
      await open(form, 'edit')
      await settle()
      const plain = await save('Đổi tên cũ ' + form)
      assert.equal(plain.saved?.name, 'Đổi tên cũ ' + form, plain.alert)
      if (plain.saved.extraSettings) assert.notEqual(plain.saved.extraSettings.pageInboxSendSameName, true)
      cases++

      // 6. Mở rồi lưu khi chưa đổi gì: form thường không ghi; form Agent chưa có bước so thay đổi (ghi lại cả cấu hình) thì phải giữ lựa chọn.
      await open(form, 'edit', { pageInboxSendSameName: true })
      await settle()
      const untouched = await save()
      if (form === 'normal') {
        assert.equal(untouched.saved, null, 'không đổi gì thì không ghi')
        assert.match(untouched.alert, /Chưa có thay đổi nào để lưu/)
      } else assert.equal(untouched.saved?.extraSettings?.pageInboxSendSameName, true, untouched.alert)
      cases++
    }

    const errors = await page.evaluate(() => window.pageInboxSameNameSmoke.state.errors)
    assert.deepEqual(errors, [], 'không có lỗi trên trang')
    console.log(`PASS Ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" trên form Desktop (form thường + form Agent): ${cases} ca`)
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exit(1) })
