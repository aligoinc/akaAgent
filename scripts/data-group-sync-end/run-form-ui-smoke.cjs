// Ô đồng bộ Nhóm data (V723) trên form Desktop thật, chạy trong Chromium với IPC giả lập, chặn mọi request http.
// Chạy: node scripts/data-group-sync-end/run-form-ui-smoke.cjs   (DG_SYNC_UI_CHROMIUM=<Chrome> nếu Playwright chưa có Chromium;
// DG_SYNC_UI_SHOTS=<thư mục> để chụp phần chọn nhóm)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

const CHECKBOX = 'Liên tục đồng bộ data mới từ nhóm vào chiến dịch'
const DATE_LABEL = 'Ngày kết thúc đồng bộ'
const ONCE_HINT = 'Chỉ lấy data đang có trong nhóm lúc tạo chiến dịch. Data thêm vào nhóm sau đó không vào chiến dịch.'
const PAST_ERROR = 'Ngày kết thúc đồng bộ phải từ hôm nay trở đi.'
const TOO_FAR_ERROR = 'Ngày kết thúc đồng bộ tối đa sau 365 ngày kể từ hôm nay.'

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-dgsync-ui-'))
  await build({ entryPoints: [join(__dirname, 'form-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="form-ui-smoke.css"><body><div id="root"></div><script src="form-ui-smoke.js"></script></body></html>')
  const browser = await chromium.launch({ ...(process.env.DG_SYNC_UI_CHROMIUM ? { executablePath: process.env.DG_SYNC_UI_CHROMIUM } : {}), args: ['--no-sandbox'] })
  const shots = process.env.DG_SYNC_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1550, height: 1100 }, timezoneId: 'Asia/Ho_Chi_Minh' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage(); page.setDefaultTimeout(15000)
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => window.dgSyncSmoke)
    const open = (...args) => page.evaluate(a => window.dgSyncSmoke.open(...a), args)
    const checkbox = page.getByLabel(CHECKBOX)
    const dateInput = page.getByLabel(DATE_LABEL, { exact: true })
    const alerts = () => page.evaluate(() => window.dgSyncSmoke.state.alerts.map(a => a.message))
    const syncCalls = () => page.evaluate(() => window.dgSyncSmoke.state.calls.filter(c => c.method === 'setCampaignDataGroupSync').map(c => c.args[0]))
    const methods = () => page.evaluate(() => window.dgSyncSmoke.state.calls.map(c => c.method))
    const dateKey = offsetDays => new Date(Date.now() + 7 * 3600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10)
    const shot = async name => {
      if (!shots) return
      const section = page.locator('.campaign-data-group-section')
      await section.first().scrollIntoViewIfNeeded()
      await section.first().screenshot({ path: join(shots, `${name}.png`) })
    }
    const save = async (name, { editing = false } = {}) => {
      if (!editing) await page.getByPlaceholder('Nhập tên chiến dịch...').fill(name)
      const callsBefore = (await syncCalls()).length
      const createdBefore = await page.evaluate(() => window.dgSyncSmoke.state.created.length + window.dgSyncSmoke.state.updated.length)
      const alertsBefore = (await alerts()).length
      await page.getByRole('button', { name: 'Lưu chiến dịch' }).click()
      await page.waitForFunction(([c, a]) => {
        const s = window.dgSyncSmoke.state
        return s.created.length + s.updated.length > c || s.alerts.length > a
      }, [createdBefore, alertsBefore], { timeout: 15000 })
      await page.waitForTimeout(800)
      return {
        saved: (await page.evaluate(() => window.dgSyncSmoke.state.created.length + window.dgSyncSmoke.state.updated.length)) > createdBefore,
        alert: (await alerts()).slice(alertsBefore).join(' | '),
        sync: (await syncCalls()).slice(callsBefore)
      }
    }

    for (const form of ['normal', 'agent']) {
      // 1. Tạo mới: ô tích sẵn, ngày đặt sẵn hôm nay + 30 (lịch Hàng ngày), ô ngày giới hạn hôm nay .. hôm nay + 365.
      await open('new', form)
      await checkbox.waitFor()
      assert.equal(await checkbox.isChecked(), true, `${form}: mặc định tích`)
      assert.equal(await dateInput.inputValue(), dateKey(30), `${form}: Hàng ngày đặt sẵn hôm nay + 30`)
      assert.equal(await dateInput.getAttribute('min'), dateKey(0))
      assert.equal(await dateInput.getAttribute('max'), dateKey(365))
      await shot(`${form}-01-moi`)
      const created = await save(`Đồng bộ mặc định ${form}`)
      assert.ok(created.saved, `${form}: lưu được (${created.alert})`)
      assert.equal(created.sync.length, 1, `${form}: gọi đặt đồng bộ một lần`)
      assert.equal(created.sync[0].enabled, true)
      assert.equal(created.sync[0].endDate, dateKey(30))
      assert.equal(created.sync[0].initial, true)
      const order = await methods()
      assert.ok(order.lastIndexOf('setCampaignDataGroupSync') > order.lastIndexOf('bindCampaignDataGroupSource'), 'đặt đồng bộ sau khi gắn nguồn')
      cases++

      // 2. Ngày quá 365 / ngày đã qua: không lưu, báo đúng câu.
      await open('new', form)
      await checkbox.waitFor()
      await dateInput.fill(dateKey(366))
      const tooFar = await save(`Quá 365 ${form}`)
      assert.equal(tooFar.saved, false)
      assert.equal(tooFar.alert, TOO_FAR_ERROR)
      await dateInput.fill(dateKey(-1))
      const past = await save(`Ngày đã qua ${form}`)
      assert.equal(past.saved, false)
      assert.equal(past.alert, PAST_ERROR)
      await dateInput.fill(dateKey(365))
      const edge = await save(`Đúng 365 ${form}`)
      assert.ok(edge.saved, `${form}: ngày thứ 365 lưu được (${edge.alert})`)
      assert.equal(edge.sync[0].endDate, dateKey(365))
      cases++

      // 3. Bỏ tích lúc tạo: hiện câu "chỉ lấy data lúc tạo", ẩn ô ngày, gọi enabled=false.
      await open('new', form)
      await checkbox.waitFor()
      await checkbox.uncheck()
      await page.getByText(ONCE_HINT).waitFor()
      assert.equal(await dateInput.count(), 0)
      await shot(`${form}-02-bo-tich`)
      const once = await save(`Chỉ lấy lúc tạo ${form}`)
      assert.ok(once.saved, `${form}: bỏ tích vẫn lưu được (${once.alert})`)
      assert.deepEqual(once.sync.map(c => [c.enabled, c.endDate, c.initial]), [[false, null, true]])
      cases++
    }

    // 4. Sửa chiến dịch cũ đang nhận data, chưa có ngày: ô tích, ngày đặt sẵn; lưu là ghi ngày (initial=false).
    await open('edit', 'normal', { id: 1, campaignId: 7, groupId: 55, baselineRevision: 1, status: 'active', syncEndDate: null, syncOnce: false })
    await checkbox.waitFor()
    await page.waitForTimeout(500)
    assert.equal(await checkbox.isChecked(), true)
    assert.equal(await dateInput.inputValue(), dateKey(30))
    const oldEdit = await save('', { editing: true })
    assert.ok(oldEdit.saved, `sửa chiến dịch cũ lưu được (${oldEdit.alert})`)
    assert.deepEqual(oldEdit.sync.map(c => [c.campaignId, c.enabled, c.endDate, c.initial]), [[7, true, dateKey(30), false]])
    cases++

    // 5. Sửa chiến dịch đã hết ngày đồng bộ: ô không tích, không có câu lúc tạo; lưu không gọi đặt đồng bộ.
    await open('edit', 'normal', { id: 1, campaignId: 7, groupId: 55, baselineRevision: 1, status: 'stopped', stopReason: 'sync_ended', syncEndDate: dateKey(-2), syncOnce: false })
    await checkbox.waitFor()
    await page.waitForFunction(label => {
      const input = Array.from(document.querySelectorAll('label')).find(l => l.textContent?.includes(label))?.querySelector('input')
      return input && !input.checked
    }, CHECKBOX)
    assert.equal(await page.getByText(ONCE_HINT).count(), 0, 'form Sửa không hiện câu lúc tạo')
    await shot('normal-03-sua-da-het-han')
    const stoppedEdit = await save('', { editing: true })
    assert.ok(stoppedEdit.saved, `sửa chiến dịch đã dừng lưu được (${stoppedEdit.alert})`)
    assert.equal(stoppedEdit.sync.length, 0, 'không đổi gì thì không gọi')
    cases++

    // 6. Sửa chiến dịch đã dừng, tích lại + chọn ngày: gọi enabled=true initial=false (bật lại).
    await open('edit', 'normal', { id: 1, campaignId: 7, groupId: 55, baselineRevision: 1, status: 'stopped', stopReason: 'sync_ended', syncEndDate: dateKey(-2), syncOnce: false })
    await checkbox.waitFor()
    await page.waitForTimeout(500)
    await checkbox.check()
    await dateInput.fill(dateKey(20))
    const reopenEdit = await save('', { editing: true })
    assert.ok(reopenEdit.saved, `tích lại lưu được (${reopenEdit.alert})`)
    assert.deepEqual(reopenEdit.sync.map(c => [c.enabled, c.endDate, c.initial]), [[true, dateKey(20), false]])
    cases++

    const errors = await page.evaluate(() => window.dgSyncSmoke.state.errors)
    assert.deepEqual(errors, [], 'không có lỗi trên trang')
    console.log(`PASS Ô đồng bộ Nhóm data trên form Desktop: ${cases} ca`)
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exit(1) })
