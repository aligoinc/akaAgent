// Form "Copy từ nguồn" thật (src/renderer/src/components/ListingPost/ListingSourceFormModal.tsx) trong Chromium của Playwright với IPC giả lập.
// Chạy: node scripts/listing-post/run-source-form-ui-smoke.cjs   (LISTING_UI_CHROMIUM=<Chrome> nếu Playwright chưa có Chromium; LISTING_UI_SHOTS=<thư mục>)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

const PROFILE = 'https://batdongsan.com.vn/nha-moi-gioi/nguyen-van-a-pb123456'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

async function launch() {
  const executablePath = process.env.LISTING_UI_CHROMIUM
  try {
    return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] })
  } catch (error) {
    if (executablePath) throw error
    return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })
  }
}

function viewData() {
  const target = (site, accountId, campaignId) => ({ site, accountId, campaignId })
  return {
    source: {
      id: 7, groupId: '11111111-1111-4111-8111-111111111111', active: true, nextRunAt: '2026-12-09T07:00:00.000Z', lastRunAt: '2026-12-09T01:00:00.000Z',
      lastResult: { error: null, listed: 12, fresh: 4, taken: 3, review: 2, queued: 0, skipped: 1, at: '2026-12-09T01:00:00.000Z' }, todayTaken: 3, rotation: {}, createdAt: '',
      settings: { url: PROFILE, site: 'batdongsan', targets: [{ site: 'batdongsan', accountId: 21 }, { site: 'batdongsan', accountId: 25 }, { site: 'alonhadat', accountId: 26 }],
        mode: 'review', perRun: 3, perDay: 6, times: ['08:00', '14:00'],
        siteSettings: { batdongsan: { packageCode: 'normal', days: null, maxFeeVnd: 0, posterType: null }, alonhadat: { packageCode: 'normal', days: null, maxFeeVnd: null, posterType: null } } }
    },
    campaigns: [{ campaignId: 900, accountId: 21, site: 'batdongsan', status: 'tạm dừng' }],
    review: [
      { id: 41, sourceId: 7, key: 'batdongsan:45678901', url: 'https://batdongsan.com.vn/ban-nha-q7-pr45678901', status: 'review', reason: null, title: 'Bán nhà Quận 7 hẻm xe hơi',
        listingPostId: 1001, targets: [target('batdongsan', 21, 900), target('alonhadat', 26, 902)], siteIssues: {}, createdAt: '2026-12-09T01:00:00.000Z' },
      { id: 42, sourceId: 7, key: 'batdongsan:45678902', url: 'https://batdongsan.com.vn/ban-dat-pr45678902', status: 'review', reason: null, title: 'Bán đất Long An 120m2',
        listingPostId: 1002, targets: [target('alonhadat', 26, 902)], siteIssues: { batdongsan: 'Batdongsan cần ít nhất 3 ảnh, tin đang có 1.' }, createdAt: '2026-12-09T01:00:00.000Z' }
    ],
    recent: [
      { id: 40, sourceId: 7, key: 'batdongsan:45678900', url: 'https://batdongsan.com.vn/cho-thue-pr45678900', status: 'skipped', reason: 'Tin thiếu thông tin cho mọi trang đã chọn.',
        title: 'Cho thuê nhà', listingPostId: null, targets: [],
        siteIssues: { batdongsan: 'Batdongsan cần ít nhất 3 ảnh, tin đang có 1.', alonhadat: 'Alonhadat không cho ghi số điện thoại ở nội dung.' }, createdAt: '2026-12-09T01:00:00.000Z' }
    ]
  }
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-listing-source-ui-'))
  await build({ entryPoints: [join(__dirname, 'source-form-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="source-form-ui-smoke.css"><body><div id="root"></div><script src="source-form-ui-smoke.js"></script></body></html>')
  const browser = await launch()
  const shots = process.env.LISTING_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, timezoneId: 'Asia/Ho_Chi_Minh' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage(); page.setDefaultTimeout(15000)
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => window.sourceSmoke)
    const smoke = (fn, arg) => page.evaluate(fn, arg)
    const calls = action => smoke(a => window.sourceSmoke.state.calls.filter(c => c.method === 'listingPostCall' && c.args[0] === a).map(c => c.args[1] ?? null), action)
    const alerts = () => smoke(() => window.sourceSmoke.state.alerts.map(a => `${a.type}: ${a.message}`))
    const open = async (campaignId = null, cloneFrom = null) => {
      const key = await smoke(([c, k]) => window.sourceSmoke.open(c, k), [campaignId, cloneFrom])
      await page.locator(`.listing-source-modal[data-smoke-key="${key}"] .listing-source-body`).waitFor()
    }
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }) }
    const blocker = () => page.locator('.listing-post-blockers .listing-field-error').textContent().catch(() => null)
    const saveButton = () => page.getByRole('button', { name: /^Lưu \d+ chiến dịch$/ })
    const account = name => page.locator('.listing-site-pick label.listing-account-row', { hasText: name }).locator('input')
    const siteSettings = site => page.locator('.listing-source-site-settings', { hasText: site })

    // 1. Nút "Đăng tin BĐS": hai cách
    await page.getByRole('button', { name: 'Đăng tin BĐS' }).click()
    await page.getByRole('menuitem', { name: /Copy từ nguồn/ }).click()
    assert.deepEqual(await smoke(() => window.sourceSmoke.state.menu), ['source'])
    cases++

    // 2. Tạo nguồn: luật biết sẵn chặn lưu, kiểm nguồn chỉ báo, lưu đủ cài đặt
    await open()
    assert.ok(await saveButton().isDisabled())
    assert.equal(await blocker(), 'Dán link trang danh sách tin của bạn. (và 1 lý do khác)')
    await page.getByLabel('Link nguồn').fill('https://batdongsan.com.vn/ban-nha-q7-pr45678901')
    await page.getByText('Đây là link một tin. Dán link trang cá nhân hoặc trang danh sách tin.').first().waitFor()
    await page.getByLabel('Link nguồn').fill(PROFILE)
    assert.ok(await page.getByRole('button', { name: 'Kiểm nguồn' }).isDisabled(), 'chưa chọn tài khoản thì chưa kiểm')
    await account('BDS Lan').check(); await account('BDS Hùng').check(); await account('Alonhadat Lan').check()
    assert.equal(await page.locator('.listing-site-pick', { hasText: 'Zalo 11' }).count(), 0, 'tài khoản không phải Website không hiện')
    await page.getByText('Nhiều tài khoản cùng một trang: mỗi tin giao lần lượt cho một tài khoản.').waitFor()
    assert.match(await blocker(), /^Batdongsan: .*phí tối đa/i, 'Batdongsan tính phí: phải đặt phí tối đa')
    assert.equal(await page.getByText('Tôi có quyền đăng lại các tin từ nguồn này.').count(), 0, 'không có ô xác nhận (anh bỏ 09/12/2026)')
    await siteSettings('Batdongsan').getByPlaceholder('Ví dụ: 50 nghìn').fill('0')
    await siteSettings('Batdongsan').getByPlaceholder('Ví dụ: 50 nghìn').blur()
    assert.equal(await page.locator('.listing-post-blockers .listing-field-error').count(), 0)
    // Kiểm nguồn: lỗi rồi kết quả; không chặn lưu.
    await page.getByRole('button', { name: 'Kiểm nguồn' }).click()
    await page.getByText('Không đọc được trang nguồn trong 45 giây.').waitFor()
    await smoke(() => window.sourceSmoke.state.checkQueue.push({ url: 'x', site: 'batdongsan', listed: 12,
      sample: { url: 'https://batdongsan.com.vn/ban-nha-q7-pr45678901', title: 'Bán nhà Quận 7 hẻm xe hơi', photos: 1,
        sites: [{ site: 'batdongsan', ok: false, issues: ['Batdongsan cần ít nhất 3 ảnh, tin đang có 1.'] }, { site: 'alonhadat', ok: true, issues: [] }] } }))
    await page.getByRole('button', { name: 'Kiểm nguồn' }).click()
    await page.getByTestId('source-check').waitFor()
    const checkText = await page.getByTestId('source-check').innerText()
    assert.match(checkText, /Đọc được 12 tin trên trang\.\s+Tin đọc thử: Bán nhà Quận 7 hẻm xe hơi · 1 ảnh/)
    assert.match(checkText, /Batdongsan: Batdongsan cần ít nhất 3 ảnh/)
    assert.match(checkText, /Alonhadat: đủ thông tin để đăng/)
    const checkPayload = (await calls('source_check')).at(-1)
    assert.equal(checkPayload.url, PROFILE)
    assert.equal(checkPayload.targets.length, 3)
    assert.equal(checkPayload.siteSettings.batdongsan.maxFeeVnd, 0)
    await shot('source-create')
    // Giờ lấy tin, giới hạn, cách lấy.
    await page.getByRole('button', { name: 'Thêm giờ' }).click()
    await page.getByLabel('Giờ lấy tin 2').fill('17:30')
    await page.getByLabel('Số tin mỗi lượt').fill('12')
    await page.getByLabel('Số tin mỗi ngày').fill('8')
    assert.equal(await blocker(), 'Số tin mỗi lượt không được lớn hơn số tin mỗi ngày.')
    await page.getByLabel('Số tin mỗi lượt').fill('4')
    await page.getByText('Tự đăng, không cần duyệt').click()
    await page.getByText('Tin lấy về được đăng ngay, không chờ duyệt.').waitFor()
    assert.equal(await saveButton().isDisabled(), false)
    // Lưu lỗi rồi lưu lại: dùng lại mã lần lưu.
    await smoke(() => { window.sourceSmoke.state.saveFailures = 1 })
    await saveButton().click()
    await page.waitForFunction(() => window.sourceSmoke.state.alerts.length >= 1)
    assert.deepEqual(await alerts(), ['error: Lưu chưa xong. Vui lòng bấm Lưu lại.'])
    await saveButton().click()
    await page.waitForFunction(() => window.sourceSmoke.state.closed === 1)
    const saves = await calls('source_save')
    assert.equal(saves.length, 2)
    assert.equal(saves[0].requestId, saves[1].requestId)
    assert.match(saves[1].requestId, UUID); assert.match(saves[1].groupId, UUID)
    const st = saves[1].settings
    assert.equal(st.url, PROFILE)
    assert.deepEqual(st.targets, [{ site: 'batdongsan', accountId: 21 }, { site: 'batdongsan', accountId: 25 }, { site: 'alonhadat', accountId: 26 }])
    assert.deepEqual([st.mode, st.perRun, st.perDay, st.times], ['auto', 4, 8, ['08:00', '17:30']])
    assert.equal('committed' in st, false)
    assert.equal(st.siteSettings.batdongsan.maxFeeVnd, 0)
    assert.ok(st.siteSettings.alonhadat && st.siteSettings.alonhadat.packageCode, 'cài đặt mặc định của Alonhadat')
    assert.deepEqual(await alerts(), ['error: Lưu chưa xong. Vui lòng bấm Lưu lại.', 'success: Đã lưu. aka sẽ lấy tin theo giờ đã chọn khi app đang mở.'])
    assert.equal(await smoke(() => window.sourceSmoke.state.saved), 1)
    cases++

    // 3. Mở nguồn đã lưu: lượt gần nhất, tin chờ duyệt, xem, duyệt / bỏ, tạm dừng, đổi giới hạn
    await smoke(v => { window.sourceSmoke.state.view = v; window.sourceSmoke.state.alerts = []; window.sourceSmoke.state.makeStored('Bán nhà Quận 7 hẻm xe hơi', 'Bán nhà Quận 7 (riêng Batdongsan)') }, viewData())
    await open(900)
    const banner = await page.locator('.listing-banner').innerText()
    assert.match(banner, /Đang lấy tin · Lượt .*: lấy 3 tin \(2 tin chờ duyệt, bỏ qua 1 tin\)\. Lượt kế: .*\. Hôm nay đã lấy 3\/6 tin\./)
    assert.ok(await page.getByLabel('Link nguồn').isDisabled(), 'không đổi link nguồn')
    assert.equal(await page.getByTestId('source-review-item').count(), 2)
    await page.getByTestId('source-review-item').getByText('Không đăng lên Batdongsan: Batdongsan cần ít nhất 3 ảnh, tin đang có 1.').waitFor()
    // Ảnh bìa + dòng giá · diện tích của tin chờ duyệt: đọc tin đã lưu, mỗi tin một lần.
    await page.getByTestId('source-review-item').first().locator('.listing-source-item-facts', { hasText: '8,5 tỷ · 62 m²' }).waitFor()
    await page.waitForFunction(() => window.sourceSmoke.state.calls.filter(c => c.args[0] === 'get').length === 2)
    assert.deepEqual((await calls('get')).map(c => c.id).sort(), [1001, 1002])
    // 4 tab, nút duyệt cả loạt.
    assert.deepEqual(await page.getByRole('tab').allInnerTexts(), ['Chờ duyệt · 2', 'Bỏ qua vì thiếu thông tin · 1', 'Đã đăng · 0', 'Đã bỏ · 0'])
    await page.getByRole('button', { name: 'Duyệt và đăng 2 tin đủ thông tin' }).waitFor()
    // Panel trái như form thêm chiến dịch.
    assert.deepEqual(await page.locator('.listing-stepper .stepper-step-title').allInnerTexts(), ['Tin lấy về', 'Trang đích và tài khoản', 'Nguồn tin', 'Cách lấy và đăng', 'Lịch chạy'])
    await page.locator('.listing-stepper .stepper-step', { hasText: 'Lịch chạy' }).click()
    await page.waitForFunction(() => document.querySelector('.listing-stepper .stepper-step.active')?.textContent?.includes('Lịch chạy'))
    await page.waitForFunction(() => document.querySelector('.listing-source-body').scrollTop > 0)
    await page.waitForTimeout(1000)
    assert.match(await page.locator('.listing-stepper .stepper-step.active').innerText(), /Lịch chạy/, 'cuộn xong vẫn sáng đúng mục đã bấm')
    await shot('source-view')
    // Tin bị bỏ qua nằm ở tab riêng.
    await page.getByRole('tab', { name: /^Bỏ qua vì thiếu thông tin/ }).click()
    await page.getByText('Tin thiếu thông tin cho mọi trang đã chọn.', { exact: false }).waitFor()
    await shot('source-view-skipped')
    await page.getByRole('tab', { name: /^Chờ duyệt/ }).click()
    // Xem: bản dựng tin theo trang, tiêu đề riêng của Batdongsan.
    await page.getByTestId('source-review-item').first().getByRole('button', { name: 'Xem trước' }).click()
    await page.waitForFunction(() => window.sourceSmoke.state.calls.filter(c => c.args[0] === 'get').length === 3)
    assert.deepEqual((await calls('get'))[2], { id: 1001 })
    await page.getByText('Bán nhà Quận 7 (riêng Batdongsan)').first().waitFor()
    await page.keyboard.press('Escape').catch(() => {})
    const close = page.locator('[role="dialog"]').last().getByRole('button', { name: 'Đóng' })
    if (await close.count()) await close.click()
    // Duyệt một tin, rồi bỏ tin còn lại.
    await page.getByTestId('source-review-item').first().getByRole('button', { name: 'Duyệt', exact: true }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="source-review-item"]').length === 1)
    assert.deepEqual((await calls('source_decide'))[0], { sourceId: 7, itemIds: [41], decision: 'approve' })
    await page.getByTestId('source-review-item').first().getByRole('button', { name: 'Bỏ' }).click()
    await page.getByText('Chưa có tin chờ duyệt.').waitFor()
    assert.deepEqual((await calls('source_decide'))[1], { sourceId: 7, itemIds: [42], decision: 'reject' })
    assert.deepEqual(await page.getByRole('tab').allInnerTexts(), ['Chờ duyệt · 0', 'Bỏ qua vì thiếu thông tin · 1', 'Đã đăng · 1', 'Đã bỏ · 1'])
    await page.getByRole('tab', { name: /^Đã đăng/ }).click()
    const posted = await page.locator('.listing-source-item[data-status="approved"]').innerText()
    assert.match(posted, /Đã duyệt/)
    assert.match(posted, /Batdongsan · BDS Lan/)
    assert.match(posted, /Alonhadat · Alonhadat Lan/)
    // Tin bị bỏ qua: hiện lý do không đăng lên từng trang; tin khách bỏ thì không.
    await page.getByRole('tab', { name: /^Bỏ qua vì thiếu thông tin/ }).click()
    const skipped = await page.locator('.listing-source-item[data-status="skipped"]').innerText()
    assert.match(skipped, /Không đăng lên Batdongsan: Batdongsan cần ít nhất 3 ảnh/)
    assert.match(skipped, /Không đăng lên Alonhadat: Alonhadat không cho ghi số điện thoại/)
    await page.getByRole('tab', { name: /^Đã bỏ/ }).click()
    await page.locator('.listing-source-item[data-status="rejected"]').waitFor()
    assert.equal(await page.locator('.listing-source-item[data-status="rejected"] [data-testid="source-item-site-issue"]').count(), 0)
    // Tạm dừng, chạy tiếp.
    await page.getByRole('button', { name: 'Tạm dừng' }).click()
    await page.getByText(/^Đã tạm dừng/).waitFor()
    assert.ok(await page.getByRole('button', { name: 'Lấy tin ngay' }).isDisabled())
    await page.getByRole('button', { name: 'Chạy tiếp' }).click()
    await page.getByRole('button', { name: 'Lấy tin ngay' }).click()
    await page.waitForFunction(() => window.sourceSmoke.state.alerts.some(a => /Lấy tin|ít phút/.test(a.message)))
    assert.deepEqual(await calls('source_run_now'), [{ id: 7 }])
    // Đổi số tin mỗi ngày: Lưu thay đổi gửi cài đặt mới, không đổi link / tài khoản.
    const saveChanges = page.getByRole('button', { name: 'Lưu thay đổi' })
    assert.ok(await saveChanges.isDisabled())
    await page.getByLabel('Số tin mỗi ngày').fill('10')
    await saveChanges.click()
    await page.waitForFunction(() => window.sourceSmoke.state.calls.filter(c => c.args[0] === 'source_update' && c.args[1].settings).length === 1)
    const update = (await calls('source_update')).find(u => u.settings)
    assert.equal(update.id, 7)
    assert.equal(update.settings.perDay, 10)
    assert.equal(update.settings.url, PROFILE)
    assert.equal(update.settings.targets.length, 3)
    await page.waitForFunction(() => document.querySelector('button.btn-primary')?.disabled === true)
    cases++

    // 4. Nhân bản: chép cài đặt, chưa tích xác nhận
    await page.locator('.listing-source-modal').getByRole('button', { name: 'Đóng' }).first().click()
    await open(null, 900)
    assert.equal(await page.getByLabel('Link nguồn').inputValue(), PROFILE)
    assert.equal(await page.getByLabel('Link nguồn').isDisabled(), false)
    assert.equal(await saveButton().isDisabled(), false, 'nhân bản đủ cài đặt thì lưu được ngay')
    assert.ok(await account('BDS Hùng').isChecked())
    cases++

    const errors = await smoke(() => window.sourceSmoke.state.errors)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
  console.log(`listing-post source form ui: ${cases} ca đạt`)
}
main().catch(error => { console.error(error); process.exit(1) })
