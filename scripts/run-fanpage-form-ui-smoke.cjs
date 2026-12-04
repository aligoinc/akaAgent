// Đăng fanpage nhiều nick (docs/FANPAGE_PLAN.md bản 3): form Desktop thật trong Chromium của Playwright với IPC giả lập, chặn mọi request http.
// Chạy: node scripts/run-fanpage-form-ui-smoke.cjs   (FANPAGE_UI_CHROMIUM=<đường dẫn Chrome> nếu Playwright chưa có Chromium;
// FANPAGE_UI_SHOTS=<thư mục> để chụp màn hình)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync, truncateSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-fanpage-ui-'))
  await build({ entryPoints: [join(__dirname, 'fanpage-form-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="fanpage-form-ui-smoke.css"><body><div id="root"></div><script src="fanpage-form-ui-smoke.js"></script></body></html>')
  const browser = await chromium.launch({ ...(process.env.FANPAGE_UI_CHROMIUM ? { executablePath: process.env.FANPAGE_UI_CHROMIUM } : {}), args: ['--no-sandbox'] })
  const shots = process.env.FANPAGE_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1550, height: 1100 }, timezoneId: 'Asia/Ho_Chi_Minh' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage(); page.setDefaultTimeout(15000)
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => window.fanpageSmoke)
    const smoke = expression => page.evaluate(expression)
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: false }) }
    const open = async ids => {
      await page.evaluate(a => window.fanpageSmoke.open(a), ids)
      await page.getByPlaceholder('Nhập tên chiến dịch...').waitFor()
      await page.waitForTimeout(400)
    }
    const picker = page.getByRole('dialog', { name: 'Chọn page' })

    // 1. Hai nick: "Chọn page" mở hộp chọn nhóm theo nick, Page chung chỉ hiện ở nick đứng trước.
    await open([21, 22])
    await page.getByRole('button', { name: 'Chọn page' }).click()
    await picker.waitFor()
    await picker.getByText('Page của 2 nick đã chọn: Ngọc Anh, Minh Hà').waitFor()
    const groupA = picker.locator('[data-page-picker-account="21"]')
    const groupB = picker.locator('[data-page-picker-account="22"]')
    await groupA.getByText('Shop Hoa Mai').waitFor()
    await groupA.getByText('Tiệm Bánh Chung').waitFor()
    await groupA.getByText('Minh Hà cũng quản lý · đăng bằng Ngọc Anh').waitFor()
    await groupB.getByText('Quán Cà Phê Gió').waitFor()
    assert.equal(await groupB.getByText('Tiệm Bánh Chung').count(), 0, 'Page chung chỉ hiện ở nick đứng trước')
    await shot('01-hop-chon')
    cases++

    // 2. Chọn hết + 1 Page → footer đếm theo nick, thêm 3 Page; bảng có cột "Đăng bằng nick" và dòng tóm tắt.
    await groupA.getByRole('button', { name: 'Chọn hết' }).click()
    await groupB.getByText('Quán Cà Phê Gió').click()
    await picker.getByText('Đã chọn 3 Page · Ngọc Anh 2, Minh Hà 1').waitFor()
    await picker.getByRole('button', { name: 'Thêm 3 Page' }).click()
    await picker.waitFor({ state: 'detached' })
    await page.getByRole('columnheader', { name: 'Đăng bằng nick' }).waitFor()
    await page.getByText('Ngọc Anh: 2 Page · Minh Hà: 1 Page').waitFor()
    await page.getByText('Mỗi nick chỉ đăng Page nó quản lý.', { exact: false }).waitFor()
    await shot('02-bang-data')
    cases++

    // 3. Lưu: hai chiến dịch, mỗi nick đúng Page của mình.
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Fanpage 2 nick')
    await page.getByPlaceholder(/^Nhập nội dung/).first().fill('Bài đăng thử')
    await page.evaluate(() => { window.fanpageSmoke.state.alerts.length = 0 })
    await page.getByRole('button', { name: 'Lưu chiến dịch' }).click()
    await page.waitForFunction(() => window.fanpageSmoke.state.alerts.length > 0 || window.fanpageSmoke.state.confirms.length > 0, null, { timeout: 15000 })
    const after = await smoke(() => ({
      created: window.fanpageSmoke.state.created.map(c => ({ id: c.id, accountId: c.accountId })),
      inserted: window.fanpageSmoke.state.inserted.map(r => ({ campaignId: r.campaignId, uid: r.uid })),
      alerts: window.fanpageSmoke.state.alerts.map(a => String(a.message)),
      confirms: window.fanpageSmoke.state.confirms.map(c => String(c.message)),
      errors: window.fanpageSmoke.state.errors
    }))
    assert.deepEqual(after.alerts, ['Lưu chiến dịch thành công!'], `lưu được: ${after.alerts.join(' | ')}`)
    assert.deepEqual(after.confirms, [], 'không hỏi gì khi mọi Page có nick')
    assert.equal(after.created.length, 2, 'mỗi nick một chiến dịch')
    const byAccount = Object.fromEntries(after.created.map(c => [c.accountId, after.inserted.filter(r => r.campaignId === c.id).map(r => r.uid).sort()]))
    assert.deepEqual(byAccount, { 21: ['p101', 'p103'], 22: ['p102'] }, 'mỗi nick nhận đúng Page mình quản lý')
    cases++

    // 4. Page không thuộc nick nào (dán tay) → hỏi; "Bỏ Page và lưu" thì bỏ Page đó.
    await page.evaluate(() => { const s = window.fanpageSmoke.state; s.created.length = 0; s.inserted.length = 0; s.alerts.length = 0; s.confirms.length = 0 })
    await open([21, 22])
    await page.getByRole('button', { name: 'Chọn page' }).click()
    await picker.waitFor()
    await picker.locator('[data-page-picker-account="21"]').getByText('Shop Hoa Mai').click()
    await picker.getByRole('button', { name: 'Thêm 1 Page' }).click()
    await picker.waitFor({ state: 'detached' })
    await page.getByText('Ngọc Anh: 1 Page', { exact: false }).waitFor()
    await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Fanpage thiếu nick')
    await page.getByPlaceholder(/^Nhập nội dung/).first().fill('Bài đăng thử')
    await page.evaluate(() => { window.fanpageSmoke.state.alerts.length = 0 })
    await page.getByRole('button', { name: 'Lưu chiến dịch' }).click()
    await page.waitForFunction(() => window.fanpageSmoke.state.confirms.length > 0 || window.fanpageSmoke.state.created.length > 0
      || window.fanpageSmoke.state.alerts.length > 0, null, { timeout: 15000 })
    const asked = await smoke(() => ({ confirms: window.fanpageSmoke.state.confirms.map(c => ({ message: String(c.message), options: c.options })),
      created: window.fanpageSmoke.state.created.length, alerts: window.fanpageSmoke.state.alerts.map(a => String(a.message)) }))
    assert.equal(asked.created, 0, `chưa lưu khi còn hỏi (${asked.alerts.join(' | ')})`)
    assert.equal(asked.confirms.length, 1, 'hỏi một lần')
    assert.match(asked.confirms[0].message, /Minh Hà/, 'nêu nick không có Page')
    await page.evaluate(() => window.fanpageSmoke.answer('confirm'))
    await page.waitForFunction(() => window.fanpageSmoke.state.alerts.length > 0, null, { timeout: 15000 })
    const saved = await smoke(() => ({ created: window.fanpageSmoke.state.created.map(c => c.accountId),
      inserted: window.fanpageSmoke.state.inserted.map(r => r.uid), alerts: window.fanpageSmoke.state.alerts.map(a => String(a.message)) }))
    assert.deepEqual(saved.alerts, ['Lưu chiến dịch thành công!'])
    assert.deepEqual(saved.created, [21], 'nick không quản lý Page nào thì không tạo chiến dịch')
    assert.deepEqual(saved.inserted, ['p101'])
    cases++

    // 5. API: ô "Đăng dạng Reels (mỗi bài 1 video)" hiện.
    await open([21])
    await page.getByText('Đăng dạng Reels').first().waitFor()
    cases++

    // 6. Ảnh rồi thêm video → hỏi "Mỗi bài chỉ 1 video"; "Dùng video" thì bỏ ảnh. Video quá 100 MB bị chặn với câu đã duyệt.
    const files = mkdtempSync(join(tmpdir(), 'akaagent-fanpage-media-'))
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a00000000049454e44ae426082', 'hex')
    writeFileSync(join(files, 'anh-1.png'), png); writeFileSync(join(files, 'anh-2.png'), png)
    writeFileSync(join(files, 'clip.mp4'), Buffer.alloc(2048))
    writeFileSync(join(files, 'qua-lon.mp4'), Buffer.alloc(0)); truncateSync(join(files, 'qua-lon.mp4'), 100 * 1024 * 1024 + 1)
    const pickLocal = async names => {
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Chọn từ máy tính' }).first().click()
      await (await chooser).setFiles(names.map(name => join(files, name)))
      await page.waitForTimeout(300)
    }
    await open([21])
    await page.getByText('Gửi ảnh/video (png, jpg, mp4,...)').first().click()
    await pickLocal(['anh-1.png', 'anh-2.png'])
    await page.getByText('anh-2.png', { exact: false }).first().waitFor()
    await page.evaluate(() => { const s = window.fanpageSmoke.state; s.confirms.length = 0; s.alerts.length = 0 })
    await pickLocal(['clip.mp4'])
    const mixed = await smoke(() => window.fanpageSmoke.state.confirms.map(c => ({ message: String(c.message), title: c.options?.title, ok: c.options?.confirmText, no: c.options?.cancelText })))
    assert.deepEqual(mixed, [{ message: 'Facebook không cho đăng ảnh cùng video trong một bài fanpage. Dùng video sẽ bỏ 2 ảnh đã chọn.',
      title: 'Mỗi bài chỉ 1 video, không kèm ảnh', ok: 'Dùng video', no: 'Giữ ảnh' }])
    await page.evaluate(() => window.fanpageSmoke.answer('confirm'))
    await page.getByText('clip.mp4', { exact: false }).first().waitFor()
    assert.equal(await page.getByText('anh-1.png', { exact: false }).count(), 0, 'Dùng video: bỏ ảnh')
    await pickLocal(['qua-lon.mp4'])
    const tooLarge = await smoke(() => window.fanpageSmoke.state.alerts.map(a => String(a.message)))
    assert.equal(tooLarge.length, 1)
    assert.match(tooLarge[0], /qua-lon\.mp4/)
    assert.match(tooLarge[0], /100 MB/)
    assert.equal(await page.getByText('qua-lon.mp4', { exact: false }).count(), 0, 'video quá 100 MB không vào danh sách')
    await shot('03-media')
    rmSync(files, { recursive: true, force: true })
    cases++

    const errors = await smoke(() => window.fanpageSmoke.state.errors)
    assert.deepEqual(errors, [], `lỗi trang: ${errors.join(' | ')}`)
    console.log(`fanpage-form-ui-smoke: ${cases} ca đạt`)
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exit(1) })
