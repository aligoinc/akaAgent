// "Ngày mới chạy tiếp lúc X" (anh chốt 04/12/2026): ô giờ dưới ô tích "hôm sau tiếp tục" trên form Desktop thật, chạy trong Chromium
// của Playwright với IPC giả lập, chặn mọi request http.
// Chạy: node scripts/run-campaign-next-day-start-ui-smoke.cjs   (NEXT_DAY_START_UI_CHROMIUM=<đường dẫn Chrome> nếu Playwright chưa có
// Chromium; NEXT_DAY_START_UI_SHOTS=<thư mục> để chụp màn hình phần Lịch chạy)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')
const ts = require('typescript')

function loadTexts() {
  const source = readFileSync(join(__dirname, '..', 'src/shared/campaignNextDayStart.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const module_ = { exports: {} }
  new Function('module', 'exports', 'require', outputText)(module_, module_.exports, require)
  return module_.exports
}
const TEXT = loadTexts()
const CHECKBOX = 'Nếu chưa chạy hết data, hôm sau chiến dịch sẽ tiếp tục chạy theo thời gian hẹn giờ.'

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-next-day-start-ui-'))
  await build({ entryPoints: [join(__dirname, 'campaign-next-day-start-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-next-day-start-ui-smoke.css"><body><div id="root"></div><script src="campaign-next-day-start-ui-smoke.js"></script></body></html>')
  const browser = await chromium.launch({ ...(process.env.NEXT_DAY_START_UI_CHROMIUM ? { executablePath: process.env.NEXT_DAY_START_UI_CHROMIUM } : {}), args: ['--no-sandbox'] })
  const shots = process.env.NEXT_DAY_START_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1550, height: 1100 }, timezoneId: 'Asia/Ho_Chi_Minh' })
    // Form mới lấy giờ chạy mặc định là giờ hiện tại: chạy sau 18:00 thì ca 3 (giờ dừng 18:00) báo "Giờ dừng chạy trong ngày phải sau giờ
    // chạy" thay vì lỗi của giờ X. Cố định đồng hồ trang thử lúc 10:00 VN để bài kiểm không phụ thuộc giờ chạy.
    await context.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'))
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage(); page.setDefaultTimeout(15000)
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => window.nextDayStartSmoke)
    const open = (...args) => page.evaluate(a => window.nextDayStartSmoke.open(...a), args)
    const settle = async () => { await page.getByText('Lịch chạy', { exact: false }).first().waitFor(); await page.waitForTimeout(400) }
    const checkbox = page.getByRole('checkbox', { name: CHECKBOX })
    const timeInput = page.getByLabel(TEXT.NEXT_DAY_START_LABEL, { exact: true })
    const stopCheckbox = page.getByRole('checkbox', { name: /Giờ dừng chạy trong ngày/ })
    const stopInput = page.getByTitle('Không bật thì chiến dịch vẫn dừng nhận lượt mới lúc 23:59 để cập nhật lịch ngày mới')
    const alerts = () => page.evaluate(() => window.nextDayStartSmoke.state.alerts.map(a => a.message))
    const shot = async name => {
      if (!shots) return
      const group = page.locator('.schedule-next-day-start')
      if (await group.count()) { await group.first().scrollIntoViewIfNeeded(); await group.first().locator('..').screenshot({ path: join(shots, `${name}.png`) }) }
      else await page.screenshot({ path: join(shots, `${name}.png`) })
    }
    const save = async (name, list = 'created') => {
      const nameInput = page.getByPlaceholder('Nhập tên chiến dịch...')
      if (await nameInput.count()) await nameInput.fill(name)
      const before = await page.evaluate(l => window.nextDayStartSmoke.state[l].length, list)
      const alertsBefore = (await alerts()).length
      await page.getByRole('button', { name: /Lưu chiến dịch|Lưu thay đổi/ }).first().click()
      await page.waitForFunction(([l, n, a]) => window.nextDayStartSmoke.state[l].length > n || window.nextDayStartSmoke.state.alerts.length > a,
        [list, before, alertsBefore], { timeout: 15000 })
      const saved = await page.evaluate(([l, n]) => window.nextDayStartSmoke.state[l][n] ?? null, [list, before])
      return { saved: saved && (saved.data ?? saved), alert: saved ? null : (await alerts()).slice(alertsBefore).join(' | ') }
    }

    // 1. Chiến dịch mới: có tích sẵn, không có ô giờ. Bỏ tích: hiện ô giờ đặt sẵn 08:00; lưu ghi continueNextDay=false + nextDayStartTime 08:00.
    await open('new')
    await settle()
    assert.equal(await checkbox.isChecked(), true, 'mặc định có tích')
    assert.equal(await timeInput.count(), 0, 'có tích: không có ô giờ')
    await checkbox.uncheck()
    await timeInput.waitFor()
    assert.equal(await timeInput.inputValue(), TEXT.NEXT_DAY_START_DEFAULT_TIME)
    await page.getByText(TEXT.NEXT_DAY_START_LABEL, { exact: true }).waitFor()
    await shot('01-bo-tich-mac-dinh')
    const preset = await save('Bỏ tích mặc định')
    assert.ok(preset.saved, `lưu được (${preset.alert})`)
    assert.equal(preset.saved.continueNextDay, false)
    assert.equal(preset.saved.extraSettings.nextDayStartTime, '08:00')
    cases++

    // 2. Đổi giờ 06:30 → lưu 06:30; đổi giờ rồi tích lại → vẫn lưu giờ đã chọn (để bỏ tích lại không mất).
    await open('new')
    await settle()
    await checkbox.uncheck()
    await timeInput.fill('06:30')
    const custom = await save('Giờ 06:30')
    assert.equal(custom.saved?.extraSettings?.nextDayStartTime, '06:30', custom.alert)
    await open('new')
    await settle()
    await checkbox.uncheck()
    await timeInput.fill('06:30')
    await checkbox.check()
    assert.equal(await timeInput.count(), 0, 'tích lại: ẩn ô giờ')
    const rechecked = await save('Tích lại')
    assert.equal(rechecked.saved?.continueNextDay, true, rechecked.alert)
    assert.equal(rechecked.saved.extraSettings.nextDayStartTime, '06:30')
    cases++

    // 3. Kiểm lúc lưu: giờ dừng 18:00 mà X 19:00 / 18:00 → báo lỗi; X 23:59 không giờ dừng → báo lỗi; X 17:59 → lưu được.
    await open('new')
    await settle()
    await checkbox.uncheck()
    await stopCheckbox.check()
    await stopInput.fill('18:00')
    await timeInput.fill('19:00')
    const after = await save('Sau giờ dừng')
    assert.equal(after.saved, null)
    assert.equal(after.alert, TEXT.NEXT_DAY_START_BEFORE_STOP_ERROR)
    await timeInput.fill('18:00')
    const same = await save('Bằng giờ dừng')
    assert.equal(same.alert, TEXT.NEXT_DAY_START_BEFORE_STOP_ERROR)
    await stopCheckbox.uncheck()
    await timeInput.fill('23:59')
    const drain = await save('23:59')
    assert.equal(drain.alert, TEXT.NEXT_DAY_START_DRAIN_ERROR)
    await stopCheckbox.check()
    await stopInput.fill('18:00')
    await timeInput.fill('17:59')
    const ok = await save('Trước giờ dừng')
    assert.equal(ok.saved?.extraSettings?.nextDayStartTime, '17:59', ok.alert)
    cases++

    // 4. Sửa chiến dịch đã lưu X 07:15 → ô hiện 07:15, lưu không làm mất 07:15. Chiến dịch cũ chưa có X → ô hiện 08:00.
    await open('edit', false, { nextDayStartTime: '07:15' })
    await settle()
    await timeInput.waitFor()
    assert.equal(await timeInput.inputValue(), '07:15')
    const edited = await save('Sửa giữ giờ', 'updated')
    // Từ #950 form sửa chỉ ghi ô khách đổi: đổi tên thì không ghi lại extraSettings, giờ chạy tiếp đã lưu giữ nguyên.
    assert.equal(edited.saved?.name, 'Sửa giữ giờ', edited.alert)
    if (edited.saved.extraSettings) assert.equal(edited.saved.extraSettings.nextDayStartTime, '07:15')
    await open('edit', false, {})
    await settle()
    await timeInput.waitFor()
    assert.equal(await timeInput.inputValue(), '08:00', 'chiến dịch cũ chưa có X: 08:00')
    cases++

    // 5. Lịch đang là 08:00 do bước cập nhật lịch đặt (giờ hẹn gốc 14:00): sửa mà không đổi giờ chạy → giữ giờ hẹn gốc; đổi giờ chạy →
    //    giờ hẹn gốc theo giờ mới.
    const rolled = '2035-01-02T01:00:00.000Z', original = '2035-01-01T07:00:00.000Z'
    await open('edit', false, {}, null, rolled, original)
    await settle()
    const kept = await save('Giữ giờ hẹn gốc', 'updated')
    // Không đổi giờ chạy: form không ghi lịch (hoặc ghi đúng lịch cũ), giờ hẹn gốc giữ nguyên.
    assert.equal(kept.saved?.name, 'Giữ giờ hẹn gốc', kept.alert)
    assert.equal(kept.saved.originalSchedule ?? original, original)
    assert.equal(kept.saved.schedule ?? rolled, rolled)
    await open('edit', false, {}, null, rolled, original)
    await settle()
    await page.locator('.schedule-time-field input[type="time"]').fill('09:30')
    const moved = await save('Đổi giờ chạy', 'updated')
    assert.equal(moved.saved?.originalSchedule, '2035-01-02T02:30:00.000Z', moved.alert)
    assert.equal(moved.saved.schedule, '2035-01-02T02:30:00.000Z')
    cases++

    const errors = await page.evaluate(() => window.nextDayStartSmoke.state.errors)
    assert.deepEqual(errors, [], 'không có lỗi trên trang')
    console.log(`PASS Giờ chạy tiếp ở ngày mới trên form Desktop: ${cases} ca`)
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exit(1) })
