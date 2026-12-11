// Form Đăng tin BĐS thật (src/renderer/src/components/ListingPost) trong Chromium của Playwright với IPC giả lập, chặn mọi request http.
// Chạy: node scripts/listing-post/run-form-ui-smoke.cjs   (LISTING_UI_CHROMIUM=<đường dẫn Chrome> nếu Playwright chưa có Chromium;
// LISTING_UI_SHOTS=<thư mục> để chụp màn hình)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const PNG_URL = `data:image/png;base64,${PNG.toString('base64')}`
const photo = (id, name) => ({ id, name, cloudUrl: PNG_URL, localPath: null, source: { kind: 'user' } })
const DESCRIPTION = 'Nhà hẻm xe hơi rộng 6 m, kết cấu 1 trệt 2 lầu, 4 phòng ngủ, gần chợ và trường học, sổ hồng riêng chính chủ.'
const TITLE = 'Bán nhà hẻm xe hơi 62 m² quận 7, sổ hồng riêng'
const READY = { read: null, coordinator: { updates: [], title: '', description: '', items: [], status: 'ready' } }
const COMPOSER = 'Nhắn cho aka, dán nội dung hoặc link tin, ví dụ: đổi giá thành 8,9 tỷ'

async function launch() {
  const executablePath = process.env.LISTING_UI_CHROMIUM
  try {
    return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] })
  } catch (error) {
    if (executablePath) throw error
    return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })
  }
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-listing-form-ui-'))
  await build({ entryPoints: [join(__dirname, 'form-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="form-ui-smoke.css"><body><div id="root"></div><script src="form-ui-smoke.js"></script></body></html>')
  const browser = await launch()
  const shots = process.env.LISTING_UI_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  let cases = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, timezoneId: 'Asia/Ho_Chi_Minh' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage(); page.setDefaultTimeout(15000)
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => window.listingSmoke)
    const smoke = (fn, arg) => page.evaluate(fn, arg)
    const setState = patch => smoke(p => Object.assign(window.listingSmoke.state, p), patch)
    const queueAi = (...responses) => smoke(r => { window.listingSmoke.state.aiQueue.push(...r) }, responses)
    const calls = action => smoke(a => window.listingSmoke.state.calls.filter(c => c.method === 'listingPostCall' && c.args[0] === a).map(c => c.args[1] ?? null), action)
    const alerts = () => smoke(() => window.listingSmoke.state.alerts.map(a => `${a.type}: ${a.message}`))
    // Chờ đúng form vừa mở (form cũ còn trên trang tới khi React vẽ lại) và đã đọc xong quyền / nháp.
    const open = async (campaign = null, clone = false, edit = false) => {
      const key = await smoke(([c, k, e]) => window.listingSmoke.open(c, k, e), [campaign, clone, edit])
      await page.locator(`.listing-post-modal[data-smoke-key="${key}"] .listing-post-main`).waitFor()
    }
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
    const field = key => page.locator(`.listing-field[data-field="${key}"]`)
    const fill = async (key, value) => {
      const input = field(key).locator('input, textarea').first()
      await input.fill(value)
      await input.press('Tab')
    }
    const choose = (key, label) => field(key).locator('select').selectOption({ label })
    const inputValue = key => field(key).locator('input, textarea, select').first().inputValue()
    // Mục 1 bật trang (ô chọn), mục 2 chọn tài khoản của trang (một tài khoản mỗi trang).
    const pickAccount = async (site, id) => {
      const chip = page.locator(`.listing-site-chip[data-site="${site}"]`)
      if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click()
      await page.locator(`.listing-site-pick[data-site="${site}"] input[type=radio][value="${id}"]`).check()
    }
    const saveButton = page.getByRole('button', { name: /^Lưu \d+ chiến dịch$/ })
    const fillValidBds = async () => {
      await pickAccount('batdongsan', 21)
      await choose('deal', 'Bán')
      await choose('propertyType', 'Nhà riêng, nhà trong hẻm')
      await fill('province', 'Hồ Chí Minh')
      await fill('district', 'Quận 7')
      await fill('oldWard', 'Phường Tân Phong')
      await fill('area', '62')
      await fill('price', '8,5 tỷ')
      await choose('priceUnit', 'Tổng giá')
      await fill('title', TITLE)
      await fill('description', DESCRIPTION)
      const fee = page.getByPlaceholder('Ví dụ: 50 nghìn')
      await fee.fill('50 nghìn')
      await fee.press('Tab')
    }
    const draftWithPhotos = n => ({ id: 'draft-x', updatedAt: '2026-12-08T02:30:00.000Z', data: { kind: 'listing_post_form', version: 1,
      state: { draft: { version: 1, fields: {}, photos: Array.from({ length: n }, (_, i) => photo(`p${i}`, `nha-${i + 1}.png`)) } } } })
    const waitSaved = n => page.waitForFunction(count => window.listingSmoke.state.saved >= count, n)

    // 1. Nhập tay đủ cho Batdongsan (ảnh từ nháp): nút Lưu khoá kèm lý do tới khi đủ; bấm Lưu thì aka kiểm một lượt rồi lưu.
    await setState({ latestDraft: draftWithPhotos(3) })
    await open()
    await page.getByText('Bạn có nháp tin đăng').waitFor()
    await page.getByRole('button', { name: 'Mở nháp' }).click()
    assert.equal(await page.locator('.listing-photo img').count(), 3, 'mở nháp: 3 ảnh')
    assert.ok(await saveButton.isDisabled(), 'chưa chọn tài khoản: khoá nút Lưu')
    await page.getByText('Chưa chọn tài khoản nào.').waitFor()
    await fillValidBds()
    assert.equal(await inputValue('price'), '8,5 tỷ')
    assert.equal(await field('price').locator('.listing-field-source').innerText(), 'Bạn nhập')
    await page.getByText('Đủ thông tin').waitFor()
    // Panel trái như form thêm chiến dịch: 5 mục, mục nào đủ thì dấu tích; bấm mục thì cuộn tới phần đó.
    assert.deepEqual(await page.locator('.listing-stepper .stepper-step-title').allInnerTexts(),
      ['Loại tài khoản', 'Chọn tài khoản', 'Lịch chạy', 'Thông tin tin đăng', 'Thông tin riêng theo trang'])
    const stepCount = title => page.locator('.listing-stepper .stepper-step', { hasText: title }).locator('.stepper-step-count').innerText()
    assert.equal(await stepCount('Chọn tài khoản'), '1 / 1')
    const infoCount = (await stepCount('Thông tin tin đăng')).split(' / ')
    assert.equal(infoCount[0], infoCount[1], 'đủ ô bắt buộc của Batdongsan: mục 4 đủ')
    assert.equal(await page.locator('.listing-stepper .stepper-step', { hasText: 'Thông tin riêng theo trang' }).locator('.stepper-number svg').count(), 1)
    await page.locator('.listing-stepper .stepper-step', { hasText: 'Thông tin riêng theo trang' }).click()
    await page.waitForFunction(() => document.querySelector('.listing-stepper .stepper-step.active')?.textContent?.includes('Thông tin riêng theo trang'))
    await page.waitForFunction(() => document.querySelector('.listing-post-main').scrollTop > 0)
    await page.waitForTimeout(1000)
    assert.match(await page.locator('.listing-stepper .stepper-step.active').innerText(), /Thông tin riêng theo trang/, 'cuộn xong vẫn sáng đúng mục đã bấm')
    // Cột mục nằm gọn trong cột 240px kể cả khi luật chung .stepper-sidebar (rộng 260px) nạp sau (app dev nạp CSS theo thứ tự khác bản dựng),
    // mọi ô của mục hiện đủ (không cắt) và cột tự cuộn được khi cao hơn khung.
    await page.addStyleTag({ content: '.stepper-sidebar { width: 260px; }' })
    const stepper = await page.evaluate(() => { const el = document.querySelector('.listing-stepper')
      return { width: Math.round(el.getBoundingClientRect().width), clipped: [...el.querySelectorAll('.stepper-step-fields')].some(f => f.scrollHeight > f.clientHeight + 1) } })
    assert.deepEqual(stepper, { width: 240, clipped: false })
    await page.setViewportSize({ width: 1500, height: 520 })
    await page.locator('.listing-stepper').hover()
    await page.mouse.wheel(0, 400)
    await page.waitForFunction(() => document.querySelector('.listing-stepper').scrollTop > 0)
    await page.setViewportSize({ width: 1500, height: 1000 })
    // Chọn Hẹn giờ: ô chọn ngày giờ nằm trong thẻ, thẻ không đổi cỡ.
    const scheduleCards = () => page.locator('.listing-option').evaluateAll(nodes => nodes.map(node => { const box = node.getBoundingClientRect(); return `${Math.round(box.width)}x${Math.round(box.height)}` }))
    const beforeCards = await scheduleCards()
    await page.locator('.listing-option', { hasText: 'Hẹn giờ' }).click()
    await page.locator('.listing-option input[type=datetime-local]').waitFor()
    assert.deepEqual(await scheduleCards(), beforeCards, 'chọn Hẹn giờ không làm thẻ to ra')
    await page.locator('.listing-option', { hasText: 'Đăng ngay khi lưu' }).click()
    await shot('01-nhap-tay')
    await page.getByRole('button', { name: 'Xem trước tin đăng' }).click()
    const preview = page.getByRole('dialog', { name: 'Xem trước tin đăng' })
    await preview.getByText(TITLE).waitFor()
    await preview.getByText('8,5 tỷ').first().waitFor()
    await shot('02-xem-truoc')
    await preview.getByRole('button', { name: 'Đóng' }).click()
    // Đủ thông tin thì mở nút Lưu ngay: lúc soạn tin không mở trang kiểm gì (anh chốt 09/12/2026).
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /^Lưu \d+ chiến dịch$/.test(b.textContent.trim()) && !b.disabled))
    assert.equal((await calls('precheck')).length, 0, 'không gọi kiểm trên trang')
    await queueAi(READY)
    await saveButton.click()
    await waitSaved(1)
    const turns1 = await calls('ai_turn')
    assert.equal(turns1.length, 1, 'bấm Lưu khi có ô tự nhập: aka kiểm một lượt')
    assert.equal(turns1[0].message, '')
    assert.deepEqual(turns1[0].sites, ['batdongsan'])
    const [request1] = await calls('save')
    assert.deepEqual(request1.targets, [{ site: 'batdongsan', accountId: 21 }])
    assert.equal(request1.settings.batdongsan.maxFeeVnd, 50000)
    assert.equal(request1.draft.fields.price.value, 8.5e9)
    assert.equal(request1.draft.fields.price.source.kind, 'user')
    assert.equal(request1.draft.photos.length, 3)
    assert.deepEqual(request1.schedule, { mode: 'now', at: null })
    assert.deepEqual(await calls('draft_delete'), [{ id: 'draft-x' }], 'lưu xong: xoá nháp đã mở')
    assert.ok((await alerts()).some(text => text.startsWith('success: Đã lưu 1 chiến dịch')), 'báo lưu xong')
    cases++

    // 2. aka nhập liệu: chữ + 3 ảnh → điền ô, thêm 2 ảnh để đăng, hỏi pháp lý; bấm trả lời → aka kiểm lại; Hoàn tác lượt đầu giữ câu trả lời.
    await setState({ latestDraft: null, calls: [], uploads: [] })
    await open()
    await pickAccount('nhatot', 22)
    await queueAi({
      read: { facts: [{ field: 'area', value: '62', source: 'Tin nhắn', quote: 'nhà 62m2' }],
        images: [{ index: 1, kind: 'photo', note: '' }, { index: 2, kind: 'photo', note: '' }, { index: 3, kind: 'info', note: 'ảnh sổ' }], notListing: false },
      coordinator: {
        updates: [{ field: 'deal', value: 'Bán', source: 'Tin nhắn' }, { field: 'propertyType', value: 'Nhà riêng / nhà trong hẻm', source: 'Tin nhắn' },
          { field: 'area', value: '62', source: 'Tin nhắn' }, { field: 'price', value: '8,5 tỷ', source: 'Tin nhắn' }],
        title: TITLE, description: DESCRIPTION,
        items: [{ kind: 'missing', field: 'legal', question: 'Pháp lý: nhà có giấy tờ gì?', options: ['Sổ đỏ / sổ hồng riêng', 'Đang chờ sổ'], blocking: true }],
        status: 'need_info'
      }
    }, READY)
    await page.getByPlaceholder(COMPOSER).fill('Bán nhà hẻm 62m2 giá 8,5 tỷ')
    await page.locator('.listing-ai input[type=file]').setInputFiles([1, 2, 3].map(i => ({ name: `anh-${i}.png`, mimeType: 'image/png', buffer: PNG })))
    await page.getByRole('button', { name: 'Gửi' }).click()
    await page.getByText(/^Đã điền 6 ô/).waitFor()
    assert.equal(await inputValue('area'), '62')
    assert.equal(await field('area').locator('.listing-field-source').innerText(), 'aka điền · Tin nhắn')
    assert.equal(await field('title').locator('.listing-field-source').innerText(), 'aka viết')
    await page.waitForFunction(() => document.querySelectorAll('.listing-photo img').length === 2)
    const [turn2] = await calls('ai_turn')
    assert.equal(turn2.message, 'Bán nhà hẻm 62m2 giá 8,5 tỷ')
    assert.equal(turn2.images.length, 3)
    assert.ok(turn2.images.every(image => image.dataUrl.startsWith('data:image/jpeg;base64,')), 'ảnh gửi AI: JPEG thu nhỏ')
    assert.deepEqual(turn2.sites, ['nhatot'])
    assert.deepEqual(await smoke(() => window.listingSmoke.state.uploads), [['anh-1.png', 'anh-2.png']], 'chỉ tải 2 ảnh để đăng')
    assert.ok(await field('legal').evaluate(node => node.classList.contains('is-review')), 'ô có mục cần xem: viền cam')
    await shot('03-aka-nhap-lieu')
    await page.getByRole('button', { name: 'Sổ đỏ / sổ hồng riêng' }).click()
    await page.waitForFunction(() => window.listingSmoke.state.calls.filter(c => c.args[0] === 'ai_turn').length === 2)
    await page.waitForFunction(() => !document.querySelector('.listing-ai-item'))
    assert.equal(await inputValue('legal'), 'red_book')
    assert.equal(await field('legal').locator('.listing-field-source').innerText(), 'Bạn trả lời aka')
    const turn3 = (await calls('ai_turn'))[1]
    assert.equal(turn3.message, '')
    assert.deepEqual(turn3.answered, [{ question: 'Pháp lý: nhà có giấy tờ gì?', answer: 'Sổ đỏ / sổ hồng riêng' }])
    await page.getByRole('button', { name: 'Hoàn tác lượt này' }).first().click()
    assert.equal(await inputValue('area'), '', 'hoàn tác: bỏ ô aka điền')
    assert.equal(await inputValue('legal'), 'red_book', 'hoàn tác: giữ câu trả lời của khách')
    assert.equal(await page.locator('.listing-photo img').count(), 0, 'hoàn tác: bỏ ảnh lượt đó thêm')
    // Đóng khi chưa lưu: hỏi lưu nháp.
    await page.getByRole('button', { name: 'Đóng' }).click()
    const confirms = await smoke(() => window.listingSmoke.state.confirms.map(c => c.message))
    assert.deepEqual(confirms, ['Tin chưa lưu. Lưu nháp trước khi đóng?'])
    cases++

    // 3. Ô khách tự nhập không bị aka đè: dữ liệu gửi sau khác thì thành mục "Khác với ô bạn nhập".
    await setState({ confirms: [], calls: [] })
    await open()
    await fill('price', '8,5 tỷ')
    await queueAi({ read: { facts: [{ field: 'price', value: '8,9 tỷ', source: 'Tin nhắn', quote: 'giá 8,9 tỷ' }], images: [], notListing: false },
      coordinator: { updates: [], title: '', description: '', items: [], status: 'ready' } }, READY)
    await page.getByPlaceholder(COMPOSER).fill('giá 8,9 tỷ')
    await page.getByRole('button', { name: 'Gửi' }).click()
    await page.getByText('Giá: bạn nhập 8,5 tỷ, dữ liệu gửi sau ghi 8,9 tỷ.').waitFor()
    assert.equal(await inputValue('price'), '8,5 tỷ', 'aka không đè ô khách nhập')
    await page.locator('.listing-ai-item').getByRole('button', { name: '8,9 tỷ' }).click()
    await page.waitForFunction(() => !document.querySelector('.listing-ai-item'))
    assert.equal(await inputValue('price'), '8,9 tỷ')
    assert.equal(await field('price').locator('.listing-field-source').innerText(), 'Bạn trả lời aka')
    // Chờ lượt aka kiểm lại sau câu trả lời xong.
    await page.waitForFunction(() => window.listingSmoke.state.calls.filter(c => c.args[0] === 'ai_turn').length === 2 && !document.querySelector('.listing-ai-msg.is-busy'))
    // "Giữ như hiện tại" ở mục của ô chữ: chỉ đóng mục, không ghi câu đó vào ô.
    await fill('street', 'Nguyễn Thị Thập')
    await queueAi({ read: null, coordinator: { updates: [], title: '', description: '',
      items: [{ kind: 'suspect', field: 'street', question: 'Đường Nguyễn Thị Thập có đúng không?', options: [], blocking: true }], status: 'need_info' } }, READY)
    await page.getByPlaceholder(COMPOSER).fill('kiểm lại giúp')
    await page.getByRole('button', { name: 'Gửi' }).click()
    await page.getByText('Đường Nguyễn Thị Thập có đúng không?').waitFor()
    await page.locator('.listing-ai-item').getByRole('button', { name: 'Giữ như hiện tại' }).click()
    await page.waitForFunction(() => !document.querySelector('.listing-ai-item'))
    assert.equal(await inputValue('street'), 'Nguyễn Thị Thập', 'Giữ như hiện tại không ghi vào ô')
    await page.waitForFunction(() => window.listingSmoke.state.calls.filter(c => c.args[0] === 'ai_turn').length === 4 && !document.querySelector('.listing-ai-msg.is-busy'))
    // Tin kể 2 căn: aka hỏi chọn căn (mục không gắn ô); khách bấm thì aka đọc lại chữ lượt trước theo căn đã chọn.
    const twoHomes = 'Em có 2 căn: căn 1 nhà hẻm Bùi Đình Túy 3 tỷ 8, căn 2 căn hộ Saigon Pearl 9 tỷ 2'
    await queueAi({ read: { facts: [], images: [], notListing: false }, coordinator: { updates: [], title: '', description: '',
      items: [{ kind: 'need_more', field: '', question: 'Tin có 2 căn, bạn đăng căn nào?', options: ['Căn 1: Nhà hẻm Bùi Đình Túy', 'Căn 2: Căn hộ Saigon Pearl'], blocking: true }],
      status: 'need_info' } }, READY)
    await page.getByPlaceholder(COMPOSER).fill(twoHomes)
    await page.getByRole('button', { name: 'Gửi' }).click()
    await page.locator('.listing-ai-item').getByRole('button', { name: 'Căn 2: Căn hộ Saigon Pearl' }).click()
    await page.waitForFunction(() => window.listingSmoke.state.calls.filter(c => c.args[0] === 'ai_turn').length === 6 && !document.querySelector('.listing-ai-msg.is-busy'))
    const reread = (await calls('ai_turn')).at(-1)
    assert.equal(reread.message, 'Căn 2: Căn hộ Saigon Pearl', 'gửi lựa chọn làm lời nhắn')
    assert.deepEqual(reread.sources, [{ name: 'Tin nhắn trước', text: twoHomes }], 'đọc lại chữ lượt trước')
    cases++

    // 3b. Link trong tin nhắn: mở link (tài khoản Website của trang đó), chữ + ảnh của link vào lượt AI; link Facebook / quá 2 link / link lỗi báo trong khung chat.
    await smoke(() => { const s = window.listingSmoke.state; s.calls = []; s.uploads = [] })
    await open()
    await pickAccount('batdongsan', 21)
    const linkPhoto = { name: 'Ảnh 1.png', dataUrl: PNG_URL }
    await setState({ linkQueue: [
      { site: 'batdongsan', title: 'Bán nhà hẻm xe hơi Q7', text: 'Danh mục: Bán / Nhà riêng\nMức giá: 8,5 tỷ\nDiện tích: 62 m²', images: [linkPhoto, { ...linkPhoto, name: 'Ảnh 2.png' }], skippedImages: 1 },
      { fail: 'Trang báo lỗi 404 khi mở link.' }
    ] })
    await queueAi({ read: { facts: [{ field: 'price', value: '8,5 tỷ', source: 'Link Batdongsan', quote: 'Mức giá: 8,5 tỷ' }],
      images: [{ index: 1, kind: 'photo', note: '' }, { index: 2, kind: 'info', note: '' }], notListing: false },
      coordinator: { updates: [{ field: 'price', value: '8,5 tỷ', source: 'Link Batdongsan' }], title: '', description: '', items: [], status: 'ready' } }, READY)
    const bdsLink = 'https://batdongsan.com.vn/ban-nha-rieng-q7-pr45678901'
    await page.getByPlaceholder(COMPOSER).fill(`Đăng giúp tin này ${bdsLink}, ảnh ở https://www.facebook.com/abc và https://het.example.vn/tin-1 , https://khac.example.vn/3`)
    await page.getByRole('button', { name: 'Gửi' }).click()
    await page.getByText(/^Đã điền \d+ ô/).waitFor()
    assert.deepEqual(await calls('read_link'), [{ url: bdsLink, accountId: 21 }, { url: 'https://het.example.vn/tin-1', accountId: null }],
      'mở 2 link đầu được phép (bỏ link Facebook), link Batdongsan mở bằng tài khoản 21')
    const chatText = await page.locator('.listing-ai-log').innerText()
    for (const line of ['Mỗi lần aka mở tối đa 2 link, các link sau bạn gửi lượt sau.', 'aka chưa đọc được link Facebook / Zalo / TikTok. Bạn chép nội dung tin rồi dán vào đây.',
      'Link Batdongsan: có 1 ảnh aka chưa lấy được', 'Trang báo lỗi 404 khi mở link.']) assert.ok(chatText.includes(line), `khung chat thiếu: ${line}\n${chatText}`)
    const [linkTurn] = await calls('ai_turn')
    assert.deepEqual(linkTurn.sources.map(source => source.name), ['Link Batdongsan'])
    assert.equal(linkTurn.sources[0].text, 'Tiêu đề: Bán nhà hẻm xe hơi Q7\nDanh mục: Bán / Nhà riêng\nMức giá: 8,5 tỷ\nDiện tích: 62 m²')
    assert.equal(linkTurn.message, 'Đăng giúp tin này [Link Batdongsan], ảnh ở https://www.facebook.com/abc và https://het.example.vn/tin-1 , https://khac.example.vn/3',
      'link đã đọc thay bằng tên nguồn (AI không đọc chữ trong đường dẫn)')
    assert.equal(linkTurn.images.length, 2, 'ảnh của link gửi AI như ảnh khách gửi')
    assert.deepEqual(linkTurn.images.map(image => image.name), ['Ảnh link 1.png', 'Ảnh link 2.png'])
    assert.equal(await inputValue('price'), '8,5 tỷ')
    assert.equal(await field('price').locator('.listing-field-source').innerText(), 'aka điền · Link Batdongsan')
    await page.waitForFunction(() => document.querySelectorAll('.listing-photo img').length === 1)
    assert.deepEqual(await smoke(() => window.listingSmoke.state.uploads), [['Ảnh link 1.png']], 'ảnh link AI xếp để đăng: tải lên thư viện')
    await shot('03b-doc-link')
    // Tin nhắn chỉ có link mà không đọc được: không gọi AI.
    await page.waitForFunction(() => !document.querySelector('.listing-ai-msg.is-busy'))
    const turnsBefore = (await calls('ai_turn')).length
    await setState({ linkQueue: [{ fail: 'Trang đang đòi xác minh (Cloudflare). Bạn mở link trong tab Trình duyệt của tài khoản trang đó, qua bước xác minh rồi gửi lại link.' }] })
    await page.getByPlaceholder(COMPOSER).fill('https://batdongsan.com.vn/ban-dat-pr1')
    await page.getByRole('button', { name: 'Gửi' }).click()
    await page.getByText('Trang đang đòi xác minh (Cloudflare).', { exact: false }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.listing-ai-msg.is-busy'))
    assert.equal((await calls('ai_turn')).length, turnsBefore, 'chỉ có link lỗi: không gọi lượt AI')
    cases++

    // 4. Lưu hỏng: bấm Lưu lại khi tin chưa đổi dùng lại mã lần lưu; đổi tin rồi lưu thì mã mới.
    await smoke(() => { const s = window.listingSmoke.state; s.calls = []; s.alerts = [] })
    await setState({ latestDraft: draftWithPhotos(3), saveFailures: 2 })
    await open()
    await page.getByRole('button', { name: 'Mở nháp' }).click()
    await fillValidBds()
    await queueAi(READY)
    await saveButton.click()
    await page.waitForFunction(() => window.listingSmoke.state.alerts.some(a => a.type === 'error'))
    await saveButton.click()
    await page.waitForFunction(() => window.listingSmoke.state.alerts.filter(a => a.type === 'error').length === 2)
    await fill('title', `${TITLE} chính chủ`)
    await queueAi(READY)
    await saveButton.click()
    await waitSaved(2)
    const attempts = await calls('save')
    assert.equal(attempts.length, 3)
    assert.equal(attempts[0].requestId, attempts[1].requestId, 'tin chưa đổi: cùng mã lần lưu')
    assert.notEqual(attempts[2].requestId, attempts[1].requestId, 'tin đã đổi: mã mới')
    assert.equal((await calls('ai_turn')).length, 2, 'aka kiểm lại sau khi khách sửa ô')
    cases++

    // 5. aka lỗi lúc kiểm trước khi lưu: vẫn lưu khi bộ kiểm của code đạt.
    await smoke(() => { const s = window.listingSmoke.state; s.calls = [] })
    await setState({ latestDraft: draftWithPhotos(3) })
    await open()
    await page.getByRole('button', { name: 'Mở nháp' }).click()
    await fillValidBds()
    await queueAi({ fail: true })
    await saveButton.click()
    await waitSaved(3)
    assert.equal((await calls('save')).length, 1)
    cases++

    // 6. Mở chiến dịch đã lưu: chỉ xem; Nhân bản tin thì sửa được và có nút Lưu.
    await setState({ stored: { id: 5, groupId: 'g', title: TITLE, createdAt: '', draft: { version: 1, photos: [photo('p1', 'a.png')],
      fields: { title: { value: TITLE, source: { kind: 'user' } }, area: { value: 62, source: { kind: 'ai', ref: 'Ảnh 2', turn: 1 } } } } } })
    const campaign = { actionId: 'web_post_batdongsan', accountId: 21, extraSettings: { listingPost: { site: 'batdongsan', groupId: 'g', listingPostId: 5,
      specVersion: 1, overrides: {}, settings: { packageCode: 'normal', days: null, maxFeeVnd: 50000, posterType: null } } } }
    await open(campaign)
    await page.getByText('Tin đã lưu.', { exact: false }).waitFor()
    assert.equal(await inputValue('title'), TITLE)
    assert.ok(await field('title').locator('input').isDisabled(), 'chỉ xem: ô khoá')
    assert.equal(await saveButton.count(), 0, 'chỉ xem: không có nút Lưu')
    await shot('04-chi-xem')
    await page.getByRole('button', { name: 'Nhân bản tin' }).click()
    assert.ok(!(await field('title').locator('input').isDisabled()), 'nhân bản: sửa được')
    await saveButton.waitFor()
    cases++

    // 7. Sửa tin đã lưu (nút Sửa): hỏi một chiến dịch / cả nhóm; cả nhóm bỏ chiến dịch đã chạy tin; Lưu thay đổi gửi update.
    const member = (campaignId, site, accountId, state) => ({ campaignId, site, accountId, status: state === 'locked' ? 'hoàn thành' : 'chờ xử lý', state,
      reason: state === 'locked' ? 'Tin đã chạy (đã đăng hoặc trang đã trả kết quả), không đổi theo. Muốn sửa tin đã đăng phải sửa trên trang đó.' : null,
      listingPostId: 5, overrides: {}, settings: { packageCode: 'normal', days: null, maxFeeVnd: 50000, posterType: site === 'nhatot' ? 'personal' : null }, schedule: null })
    const editCampaign = { ...campaign, id: 900 }
    await smoke(() => { const s = window.listingSmoke.state; s.calls = []; s.alerts = []; s.confirms = [] })
    await setState({
      stored: { id: 5, groupId: 'g', title: TITLE, createdAt: '', draft: { version: 1, photos: [1, 2, 3].map(i => photo(`p${i}`, `a${i}.png`)), fields: {
        deal: { value: 'sell', source: { kind: 'user' } }, propertyType: { value: 'house', source: { kind: 'user' } }, province: { value: 'Hồ Chí Minh', source: { kind: 'user' } },
        district: { value: 'Quận 7', source: { kind: 'user' } }, oldWard: { value: 'Phường Tân Phong', source: { kind: 'user' } }, area: { value: 62, source: { kind: 'user' } },
        price: { value: 8.5e9, source: { kind: 'user' } }, priceUnit: { value: 'total', source: { kind: 'user' } },
        title: { value: TITLE, source: { kind: 'user' } }, description: { value: DESCRIPTION, source: { kind: 'user' } } } } },
      group: { groupId: 'g', campaignId: 900, members: [member(900, 'batdongsan', 21, 'editable'), { ...member(901, 'nhatot', 22, 'locked'),
        review: { listingId: '180641391', status: 'pending', label: 'Chờ duyệt', link: null, reason: null, checkedAt: '2026-12-09T03:00:00Z' } }] },
      updateResult: { listingPostId: 6, groupId: 'g', campaigns: [
        { campaignId: 900, accountId: 21, site: 'batdongsan', result: 'updated', reason: null },
        { campaignId: 901, accountId: 22, site: 'nhatot', result: 'locked', reason: 'Tin đã chạy (đã đăng hoặc trang đã trả kết quả), không đổi theo. Muốn sửa tin đã đăng phải sửa trên trang đó.' }] }
    })
    await open(editCampaign, false, true)
    // Hộp chọn phạm vi sửa: câu hỏi anh duyệt + bảng chiến dịch của nhóm (chiến dịch đã chạy tin: Không đổi).
    const scopeDialog = page.getByRole('dialog', { name: 'Sửa tin đăng' })
    await scopeDialog.getByText('Tin này đăng lên 2 trang (mỗi trang một chiến dịch). Sửa riêng chiến dịch này hay cả 2 chiến dịch?').waitFor()
    assert.match(await scopeDialog.locator('.listing-scope-table').innerText(), /Nhà Tốt[\s\S]*Không đổi/)
    await shot('05a-chon-pham-vi-sua')
    await scopeDialog.getByText('Cả 2 chiến dịch', { exact: true }).click()
    await scopeDialog.getByRole('button', { name: 'Sửa cả 2 chiến dịch' }).click()
    await page.getByText('Sửa tin đăng BĐS', { exact: true }).waitFor()
    await page.getByText('Đang sửa cả nhóm: 1 chiến dịch đổi theo, 1 chiến dịch không đổi (xem phần Chọn tài khoản).').waitFor()
    assert.match(await page.locator('.listing-site-pick[data-site="nhatot"] .listing-muted').innerText(), /^Nhà Tốt Lan: không đổi\. Tin đã chạy/)
    assert.equal(await page.locator('.listing-site-pick[data-site="nhatot"] .listing-review').innerText(), 'Trên Nhà Tốt: Chờ duyệt', 'trạng thái duyệt của tin đã đăng')
    assert.ok(await page.locator('.listing-site-pick[data-site="batdongsan"] input[type=radio]').isDisabled(), 'chiến dịch đã có: giữ tài khoản')
    assert.equal(await page.locator('.listing-site-pick[data-site="nhatot"] input[type=radio]').count(), 0, 'chiến dịch đã chạy tin: không chọn lại')
    const editSave = page.getByRole('button', { name: /^Lưu thay đổi \(1 chiến dịch\)$/ })
    assert.ok(await editSave.isDisabled(), 'chưa đổi gì: khoá Lưu thay đổi')
    assert.equal(await page.getByRole('button', { name: /Lưu nháp/ }).count(), 0, 'sửa: không có Lưu nháp')
    await fill('title', `${TITLE} giá mới`)
    await page.locator('.listing-post-main').evaluate(node => { node.scrollTop = 0 })
    await shot('05-sua-ca-nhom')
    await queueAi(READY)
    await editSave.click()
    await page.waitForFunction(count => window.listingSmoke.state.saved >= count, 4)
    const [update] = await calls('update')
    assert.equal(update.campaignId, 900)
    assert.equal(update.scope, 'group')
    assert.deepEqual(update.targets, [{ site: 'batdongsan', accountId: 21 }])
    assert.equal(update.draft.fields.title.value, `${TITLE} giá mới`)
    assert.equal(update.settings.batdongsan.maxFeeVnd, 50000)
    assert.equal((await calls('save')).length, 0, 'sửa không gọi save')
    assert.ok((await alerts()).some(text => text.startsWith('success: Đã lưu thay đổi cho 1 chiến dịch. Nhà Tốt không đổi:')), 'báo kết quả sửa')
    // Sửa riêng chiến dịch này: chỉ hiện trang của chiến dịch.
    await smoke(() => { const s = window.listingSmoke.state; s.confirms = [] })
    await open(editCampaign, false, true)
    await page.getByRole('dialog', { name: 'Sửa tin đăng' }).getByRole('button', { name: 'Sửa chiến dịch này' }).click()
    await page.getByText('Đang sửa riêng chiến dịch này. Các chiến dịch khác trong nhóm không đổi.').waitFor()
    assert.equal(await page.locator('.listing-site-pick[data-site="nhatot"]').count(), 0, 'sửa một: không hiện trang khác')
    // Đóng khi đã đổi: hỏi bỏ thay đổi (không mời lưu nháp).
    await fill('title', `${TITLE} chính chủ`)
    await page.getByRole('button', { name: 'Đóng' }).click()
    assert.deepEqual(await smoke(() => window.listingSmoke.state.confirms.map(c => c.message)), ['Các thay đổi chưa lưu sẽ mất. Đóng form?'])
    // Chiến dịch duy nhất đã chạy tin: báo không sửa được, giữ chế độ xem.
    await smoke(() => { const s = window.listingSmoke.state; s.confirms = []; s.alerts = [] })
    await setState({ group: { groupId: 'g', campaignId: 900, members: [member(900, 'batdongsan', 21, 'locked')] } })
    await open(editCampaign, false, true)
    await page.waitForFunction(() => window.listingSmoke.state.alerts.length === 1)
    assert.deepEqual(await alerts(), ['info: Tin đã chạy (đã đăng hoặc trang đã trả kết quả), không đổi theo. Muốn sửa tin đã đăng phải sửa trên trang đó.'])
    assert.ok(await field('title').locator('input').isDisabled(), 'vẫn chỉ xem')
    cases++

    // 8. Hộp nhập mã an toàn (Alonhadat): hai chiến dịch hỏi cùng lúc thì hiện lần lượt; Gửi tin trả mã, Để sau trả null, hết giờ thì đóng.
    await page.keyboard.press('Escape').catch(() => undefined)
    const prompt = (id, attempt = 0) => smoke(([i, a]) => window.listingSmoke.state.captchaListener({ requestId: i, site: 'alonhadat',
      image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', attempt: a,
      campaignId: 77, campaignName: 'Bán nhà Quận 7 · Alonhadat', accountName: 'Alo Lan', expiresAt: Date.now() + 180000 }), [id, attempt])
    await page.waitForFunction(() => typeof window.listingSmoke.state.captchaListener === 'function')
    await prompt('c1')
    await prompt('c2', 1)
    const dialog = page.locator('.listing-captcha-dialog')
    await dialog.getByText('Nhập mã an toàn Alonhadat').waitFor()
    assert.match(await dialog.innerText(), /Chiến dịch "Bán nhà Quận 7 · Alonhadat" \(tài khoản Alo Lan\) cần mã an toàn/)
    assert.ok(await dialog.getByRole('button', { name: 'Gửi tin' }).isDisabled(), 'chưa gõ thì chưa gửi được')
    await shot('captcha')
    await dialog.locator('input').fill('K7Q2')
    await dialog.getByRole('button', { name: 'Gửi tin' }).click()
    await dialog.getByText('Mã vừa nhập chưa đúng, trang đã đổi mã mới.').waitFor()
    await dialog.getByRole('button', { name: 'Để sau' }).click()
    await page.waitForFunction(() => window.listingSmoke.state.captchaAnswers.length === 2)
    assert.deepEqual(await smoke(() => window.listingSmoke.state.captchaAnswers), [{ requestId: 'c1', code: 'K7Q2' }, { requestId: 'c2', code: null }])
    assert.equal(await page.locator('.listing-captcha-dialog').count(), 0)
    await prompt('c3')
    await page.locator('.listing-captcha-dialog').waitFor()
    await smoke(() => window.listingSmoke.state.captchaCloseListener('c3'))
    await page.locator('.listing-captcha-dialog').waitFor({ state: 'detached' })
    cases++

    // 9. Tin cùng tiêu đề tài khoản đã đăng lên trang: chỉ báo, không khoá Lưu.
    await setState({ latestDraft: draftWithPhotos(3), history: [{ site: 'batdongsan', accountId: 21, campaignId: 9, posted: true, postedAt: '2026-12-01T03:00:00Z', link: null }] })
    await open()
    await page.getByRole('button', { name: 'Mở nháp' }).click()
    await fillValidBds()
    const historyCard = page.locator('.listing-site-card').filter({ hasText: 'Tài khoản: BDS Lan' })
    await historyCard.getByText('Tài khoản này đã đăng tin cùng tiêu đề lên Batdongsan ngày 01/12/2026.').waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /^Lưu \d+ chiến dịch$/.test(b.textContent.trim()) && !b.disabled))
    assert.ok(!(await saveButton.isDisabled()), 'tin cùng tiêu đề: không chặn lưu')
    const historyCalls = await calls('history')
    assert.ok(historyCalls.length >= 1 && historyCalls[historyCalls.length - 1].targets.some(t => t.site === 'batdongsan' && t.accountId === 21), JSON.stringify(historyCalls.slice(-1)))
    await shot('09-tin-cung-tieu-de')
    await setState({ history: [] })
    cases++

    // 10. Ảnh trang không nhận (WebP với Batdongsan) chặn lưu; ô riêng của Mua Bán nhập ngay ở phần của trang (không cần bấm "Sửa riêng").
    await setState({ latestDraft: { id: 'draft-y', updatedAt: '2026-12-08T02:30:00.000Z', data: { kind: 'listing_post_form', version: 1, state: { draft: {
      version: 1, fields: {}, photos: [photo('p0', 'nha-1.png'), photo('p1', 'nha-2.png'), { ...photo('p2', 'so-do.webp'), mimeType: 'image/webp', sizeBytes: 120000 }]
    } } } } })
    await open()
    await page.getByRole('button', { name: 'Mở nháp' }).click()
    await fillValidBds()
    await page.getByText('Batdongsan chỉ nhận ảnh JPG, PNG, GIF; ảnh "so-do.webp" là WEBP.').first().waitFor()
    assert.ok(await saveButton.isDisabled(), 'ảnh WebP: khoá nút Lưu')
    await page.locator('.listing-photo[title="so-do.webp"]').hover()
    await page.locator('.listing-photo[title="so-do.webp"]').getByTitle('Bỏ ảnh').click()
    await page.locator('.listing-photo[title="so-do.webp"]').waitFor({ state: 'detached' })
    await pickAccount('muaban', 24)
    await choose('legal', 'Sổ đỏ / sổ hồng riêng')
    const mbCard = page.locator('.listing-site-card').filter({ hasText: 'Tài khoản: Mua Bán Lan' })
    await mbCard.getByText('Mua Bán cần Diện tích đất (m²). Nhập ở phần Mua Bán.').waitFor()
    const landInput = mbCard.getByLabel('Diện tích đất (m²)')
    await landInput.fill('80')
    await landInput.press('Enter')
    await mbCard.getByText('Mua Bán cần Diện tích đất (m²). Nhập ở phần Mua Bán.').waitFor({ state: 'detached' })
    await mbCard.locator('.listing-chip', { hasText: 'Sửa riêng' }).waitFor()
    await shot('11-o-rieng-mua-ban')
    cases++

    // 11. Tự bỏ SĐT (10/12/2026): tiêu đề chung có số thì thẻ Batdongsan hiện bản đã bỏ số + nhãn "Đã bỏ SĐT", vẫn lưu được.
    const bdsTabChip = page.locator('.listing-site-tab', { hasText: 'Batdongsan' }).locator('.listing-chip')
    const chipBefore = (await bdsTabChip.textContent()).trim()
    await fill('title', TITLE + ' LH 0909 123 456')
    await page.locator('.listing-site-tab', { hasText: 'Batdongsan' }).click()
    const bdsCard = page.locator('.listing-site-card').filter({ hasText: 'Tài khoản: BDS Lan' })
    const removed = bdsCard.locator('[data-testid="listing-phone-removed"]')
    await removed.waitFor()
    assert.equal((await removed.textContent()).trim(), 'Đã bỏ SĐT')
    assert.equal(await removed.getAttribute('title'),
      'Batdongsan không cho ghi số điện thoại ở tiêu đề nên app bỏ số khi đăng lên Batdongsan. Các trang khác vẫn giữ số.')
    assert.ok(!(await bdsCard.textContent()).includes('0909 123 456'), 'thẻ Batdongsan không còn số')
    assert.ok(!(await bdsCard.textContent()).includes('không cho ghi số điện thoại'), 'không báo lỗi có số')
    assert.equal(await inputValue('title'), TITLE + ' LH 0909 123 456', 'ô tiêu đề chung giữ nguyên chữ khách gõ')
    // Số có trong tiêu đề không thêm mục thiếu nào cho Batdongsan (nút Lưu còn tuỳ mục khác của ca 10; bộ chặn lưu kiểm ở logic-smoke).
    assert.equal((await bdsTabChip.textContent()).trim(), chipBefore, 'số trong tiêu đề không thêm mục thiếu')
    assert.ok(!(await page.locator('.listing-post-modal').textContent()).includes('không cho ghi số điện thoại'), 'cả form không báo lỗi có số')
    await shot('12-tu-bo-sdt')
    await fill('title', TITLE)
    await removed.waitFor({ state: 'detached' })
    cases++

    const errors = await smoke(() => window.listingSmoke.state.errors)
    assert.deepEqual(errors, [], 'không có lỗi trên trang')
    console.log(`listing-post form UI: ${cases} nhóm đạt`)
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exit(1) })
