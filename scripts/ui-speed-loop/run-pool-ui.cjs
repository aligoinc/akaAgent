#!/usr/bin/env node
/* Vòng kiểm thử giao diện của phương án tốc độ: trang Chiến dịch (giao diện mới) + bảng lệnh + màn hẹp, với 100 chiến dịch thật
 * lấy ngẫu nhiên (cộng ca sai cố ý). Component thật, IPC giả, không mạng.
 *
 *   node scripts/ui-speed-loop/run-pool-ui.cjs --seed 1 --pool <thư mục data ngoài repo> [--out báo-cáo.json] [--shots <thư mục>]
 *   … --build-only <thư mục ra> [--app full]   chỉ dựng tệp cho cửa sổ thử (thao tác tay / Codex); full = cả app, đăng nhập test / 123
 * UI_SPEED_CHROMIUM=<Chrome> nếu chưa có Chromium của Playwright.
 */
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')
const { load, rng, issueBook, BAD_TEXT } = require('./lib.cjs')
// Dòng là thẻ như danh sách Web (16/12/2026): rộng tới ~4 tầng chữ ở cột Tài khoản, hẹp (khung chi tiết mở) là thẻ ba tầng.
const ROW_MAX_WIDE = 170
/** Thẻ ba tầng (cửa sổ 1024px): cao nhất khi tên 2 dòng, ghi chú 2 dòng và có nút việc cần làm ("Mở trình duyệt"), ~304px. */
const ROW_MAX_NARROW = 320
/** Danh sách 521–800px (laptop 1280 / 1366 khi khung Tiến trình mở): bảng bốn cột như Web, dòng thấp hơn thẻ ba tầng nhiều. */
const ROW_MAX_FOUR = 190

const args = Object.fromEntries(process.argv.slice(2).reduce((out, item, index, all) => item.startsWith('--') ? [...out, [item.slice(2), all[index + 1]]] : out, []))
const seed = Number(args.seed || 1)
const R = rng(seed * 7919 + 13)
const read = name => JSON.parse(fs.readFileSync(path.join(args.pool, `${name}.json`), 'utf8'))
const realCampaigns = read('campaigns')
const actions = read('campaign_actions')
// Data xuất trước 16/12/2026 chưa có loại TikTok - Gửi tin nhắn (V800): thêm cho bước kiểm form của loại này.
if (!actions.some(action => action[0] === 'tiktok_message')) actions.push(['tiktok_message', 'TikTok - Gửi tin nhắn đến tài khoản', 'tiktok'])
const book = issueBook()
const { campaignShortReason } = load('src/shared/campaignShortReason.ts')

// ---------------------------------------------------------------- dựng data
const now = Date.now()
const iso = ms => new Date(ms).toISOString()
const picked = R.shuffle(realCampaigns).slice(0, 100)
const accounts = new Map()
const campaigns = picked.map((real, index) => {
  const acc = real.acc || {}
  if (acc.id && !accounts.has(acc.id)) {
    accounts.set(acc.id, { id: acc.id, name: acc.name || `TK ${acc.id}`, flatformType: acc.type, loginStatus: acc.login, status: acc.status || 'chờ xử lý', isActive: acc.active !== false,
      isDelete: false, isZaloShowWeb: !!acc.web, isZaloServer: !!acc.server, webSite: acc.site || null, staffId: 41, organizationId: 1,
      mobileDeviceId: acc.type === 'sms' ? ('device' in acc && R.chance(0.5) ? acc.device : R.pick(['device-1', null])) : null })
  }
  const total = real.status === 'hoàn thành' ? R.int(1, 3000) : R.int(0, 3000)
  const row = {
    id: 1000 + index, name: real.name || '', actionId: real.action, status: real.status, note: real.note, schedule: real.schedule, originalSchedule: real.originalSchedule,
    dailyStopTime: real.dailyStopTime, scheduleType: real.scheduleType || 'daily', scheduleWeekDays: real.weekDays, scheduleDays: real.days, scheduleEndDate: real.endDate,
    completedAt: real.completedAt, lastRunAt: real.lastRunAt, dataTargetSourceMode: real.mode || 'direct', accountId: acc.id, accountName: acc.name,
    inputDataTotalCount: total, inputDataCompletedCount: real.status === 'hoàn thành' ? total : R.int(0, total), staffId: 41, organizationId: 1, isDelete: false,
    relationSettings: {}, content: 'x', images: [], updatedAt: iso(now - R.int(0, 3600_000)), createdAt: iso(now - 30 * 86_400_000),
    extraSettings: { actionLimits: real.limits || {}, nextDayStartTime: real.nextDay || undefined }, continueNextDay: real.cont === true
  }
  if (R.chance(0.1)) {
    const kind = R.pick(['status', 'note', 'name', 'schedule', 'count', 'account'])
    if (kind === 'status') row.status = R.pick(['', 'lỗi', 'đang xử lý', 'ĐANG CHẠY'])
    if (kind === 'note') row.note = R.pick([`${'Dừng sau 4 data lỗi liên tiếp: '.repeat(40)}`, '​', '⏳ chạy tiếp lúc 25:99 40/13 (LIM02)'])
    if (kind === 'name') row.name = R.pick([`${row.name} ${'🙂'.repeat(60)}`, 'x'.repeat(400), '', '<b>đậm</b> & "trích"'])
    if (kind === 'schedule') row.schedule = R.pick(['abc', null, '9999-12-31T23:59:59Z'])
    if (kind === 'count') { row.inputDataTotalCount = R.pick([-3, 0, 1e9, 64000, 99999]); row.inputDataCompletedCount = R.pick([5, -1, 2e9, 12345, 99998]) }
    if (kind === 'account') row.accountId = 999_999
    row.corrupt = kind
  }
  return row
})
const accountList = [...accounts.values()]
const makeLimit = campaign => {
  const dayLimit = Number(campaign.extraSettings.actionLimits?.dailyLimit) || R.int(10, 200)
  return { campaignId: campaign.id, accountId: campaign.accountId, resumeKnown: true, skippableCodes: [],
    actions: [{ code: R.pick(['zalo_message_stranger', 'fb_post_group', 'zalo_find_user', 'fb_comment']), name: 'x', limited: true, dayUsed: R.int(0, dayLimit + 5), dayLimit,
      windowLimit: 30, windowMinutes: 65, windowUsed: 3, windowTimes: [], windowAtLeast: false, locked: false, lockedUntil: null, lockReason: null, sharedCampaigns: 0 }] }
}
const limits = campaigns.filter(c => ['chờ xử lý', 'đang chạy'].includes(c.status) && c.accountId && R.chance(0.8)).map(makeLimit)

// ---------------------------------------------------------------- chạy trang
async function launch() {
  const executablePath = process.env.UI_SPEED_CHROMIUM
  try { return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] }) }
  catch (error) { if (executablePath) throw error; return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }) }
}

async function main() {
  const directory = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'akaagent-pool-ui-'))
  // --app full (chỉ với --build-only): cả app (App.tsx, màn đăng nhập, máy chủ giả có tài khoản test/123), xem full-app.tsx.
  const entry = args.app === 'full' ? 'full-app' : 'pool-ui'
  // Monaco và web worker không chạy được trong trang thử: thay bằng hàm rỗng (như run-aka-assistant-desktop-app-ui-smoke.cjs).
  const stubMonaco = { name: 'stub-monaco', setup(b) {
    b.onResolve({ filter: /monacoSetup$|\?worker$/ }, item => ({ path: item.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default function W(){}; export function initMonaco(){}', loader: 'js' }))
  } }
  await build({ entryPoints: [path.join(__dirname, `${entry}.tsx`)], outdir: directory, bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120', plugins: [stubMonaco],
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': entry === 'full-app' ? JSON.stringify(`file://${directory}/components/x/smoke.js`) : '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.mp3': 'dataurl', '.wav': 'dataurl' }, logLevel: 'error' })
  if (entry === 'full-app') fs.cpSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'src', 'assets'), path.join(directory, 'assets'), { recursive: true })
  // `platform` đặt trước bundle như preload của app (nhãn phím tắt tính lúc nạp module): hạt giống lẻ như máy Mac, chẵn như Windows;
  // cửa sổ thử (--build-only) luôn như Mac vì chạy trên Mac mini.
  const platform = args['build-only'] || seed % 2 === 1 ? 'darwin' : 'win32'
  fs.writeFileSync(path.join(directory, 'pool.js'), `window.electronAPI = { platform: '${platform}' }; window.__POOL__ = ${JSON.stringify({ campaigns, accounts: accountList, limits, actions })};`)
  fs.writeFileSync(path.join(directory, 'index.html'), `<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="${entry}.css"><body><div id="root"></div><script src="pool.js"></script><script src="${entry}.js"></script></body></html>`)
  if (args['build-only']) {
    // Chỉ dựng tệp cho cửa sổ thử (Electron, thao tác tay / Codex): Ctrl N (form đầy đủ), Tạo nhanh mở form thật như app.
    // `platform` đặt trước bundle như preload của app (nhãn ⌘ K tính lúc nạp module).
    fs.writeFileSync(path.join(directory, 'pool.js'), `window.__DESK__ = true; window.electronAPI = { platform: 'darwin' }; window.__POOL__ = ${JSON.stringify({ campaigns, accounts: accountList, limits, actions })};`)
    fs.cpSync(directory, args['build-only'], { recursive: true })
    console.log(`Đã dựng ${campaigns.length} chiến dịch vào ${args['build-only']}`)
    return
  }
  const browser = await launch()
  const shots = args.shots
  if (shots) fs.mkdirSync(shots, { recursive: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(15000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) pageErrors.push(`console: ${message.text().slice(0, 300)}`) })
    await page.route(/^https?:/, route => route.abort())
    await page.goto(pathToFileURL(path.join(directory, 'index.html')).href)
    await page.waitForFunction(n => !!window.smoke && document.querySelectorAll('.campaign-row2').length >= n, campaigns.length, { timeout: 20000 })
    await page.waitForTimeout(600)
    if (shots) await page.screenshot({ path: path.join(shots, `pool-s${seed}-rong.png`) })

    // 1. dòng
    const rows = await page.$$eval('.campaign-row2', nodes => nodes.map(node => ({ id: Number(node.getAttribute('data-campaign-id')), text: node.innerText, h: node.getBoundingClientRect().height,
      over: node.scrollWidth - node.clientWidth, tone: [...node.classList].find(c => c.startsWith('tone-')) || '',
      clash: (() => {
        const box = sel => node.querySelector(sel)?.getBoundingClientRect()
        const meet = (a, b) => a && b && a.width && b.width && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
        const cells = ['.campaign-row2-name', '.campaign-row2-status', '.campaign-row2-limits', '.campaign-row2-act', '.campaign-row2-account', '.campaign-row2-date'].map(box)
        for (let i = 0; i < cells.length; i += 1) for (let j = i + 1; j < cells.length; j += 1) if (meet(cells[i], cells[j])) return `ô ${i} đè ô ${j}`
        return meet(box('.campaign-row2-pill'), box('.campaign-row2-toggle')) ? 'chữ trạng thái đè nút dừng' : ''
      })() })))
    book.check('ui.rowCount: số dòng khác số chiến dịch', rows.length === campaigns.length, { rows: rows.length, campaigns: campaigns.length })
    for (const row of rows) {
      const campaign = campaigns.find(c => c.id === row.id) || {}
      const ex = { id: row.id, corrupt: campaign.corrupt || null, status: campaign.status, text: row.text.slice(0, 220) }
      const visible = row.text.replace(campaign.name || '', '').replace(campaign.note || '', '')
      book.check(`ui.row.badText: chữ hỏng trên dòng${campaign.corrupt ? ' (sai lệch)' : ''}`, !BAD_TEXT.test(visible), ex)
      book.check(`ui.row.height: dòng cao bất thường${campaign.corrupt ? ' (sai lệch)' : ''}`, row.h <= ROW_MAX_WIDE, { ...ex, h: row.h })
      book.check(`ui.row.clash: các ô trong dòng đè nhau${campaign.corrupt ? ' (sai lệch)' : ''}`, !row.clash, { ...ex, clash: row.clash })
      // Màu như Web (anh chốt 16/12/2026): tạm dừng đỏ nhạt (tự dừng) hoặc đỏ đậm (bị dừng), không xám như bản nháp.
      if (campaign.status === 'tạm dừng') book.check('ui.row.pausedTone: chiến dịch tạm dừng không có màu đỏ', row.tone === 'tone-paused' || row.tone === 'tone-bad', { ...ex, tone: row.tone })
      book.check(`ui.row.overflow: dòng tràn ngang${campaign.corrupt ? ' (sai lệch)' : ''}`, row.over <= 1, { ...ex, over: row.over })
    }
    // Nhãn phím tắt theo máy (trang chạy như máy Mac): ô tìm ⌘ K, nút Tạo chiến dịch ⌘N.
    const keyLabels = await page.evaluate(() => ({ kbd: document.querySelector('.campaign-top-row kbd, kbd')?.textContent || '', create: document.querySelector('.campaign-create-main')?.getAttribute('title') || '' }))
    const mac = seed % 2 === 1
    book.check(`ui.shortcutLabel: nhãn phím tắt không theo máy ${mac ? 'Mac' : 'Windows'}`, mac ? keyLabels.kbd === '⌘ K' && keyLabels.create === 'Tạo chiến dịch (⌘N)'
      : keyLabels.kbd === 'Ctrl K' && keyLabels.create === 'Tạo chiến dịch (Ctrl N)', keyLabels)
    // Đăng tin BĐS nằm trong menu mũi tên của nút Tạo chiến dịch (anh yêu cầu 16/12), không còn nút riêng.
    book.check('ui.listingButton: giao diện mới còn nút Đăng tin BĐS riêng', await page.locator('.campaign-new-top .listing-entry-menu').count() === 0, {})
    await page.locator('.campaign-create-more').click()
    const createMenu = await page.$$eval('.campaign-action-menu [role="menuitem"], .campaign-action-menu-heading', nodes => nodes.map(node => node.textContent.trim()))
    book.check('ui.createMenu: menu Tạo chiến dịch sai mục / sai thứ tự (form đầy đủ đứng đầu, rồi Tạo nhanh, Agent, Đăng tin BĐS)', JSON.stringify(createMenu) === JSON.stringify(['Mở form đầy đủ', 'Tạo nhanh', 'Thêm bằng Agent', 'Đăng tin BĐS', 'Nhập tin', 'Copy từ nguồn']), { createMenu })
    const manualClicked = await page.locator('.campaign-action-menu [data-menu-key="listing-manual"]').click({ timeout: 3000 }).then(() => true, () => false)
    if (!manualClicked) await page.keyboard.press('Escape')
    const listingOpened = manualClicked && await page.locator('.listing-post-modal').waitFor({ timeout: 8000 }).then(() => true, () => false)
    book.check('ui.createMenu: bấm Nhập tin không mở form Đăng tin BĐS', listingOpened && await page.locator('.campaign-action-menu').count() === 0, { listingOpened })
    if (listingOpened) {
      await page.locator('.listing-post-modal [aria-label="Đóng"], .listing-post-modal .modal-close, .listing-post-modal button:has-text("Đóng")').first().click().catch(() => {})
      await page.locator('.listing-post-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
    }
    book.check('ui.createMenu: form Đăng tin BĐS không đóng được', await page.locator('.listing-post-modal').count() === 0, {})
    // Tạo chiến dịch mặc định là form đầy đủ (anh yêu cầu 16/12): nút chính và Ctrl N / ⌘N mở form đầy đủ; Tạo nhanh chỉ ở menu mũi tên.
    const formOverlay = page.locator('.campaign-form-modal-overlay')
    const openedView = async open => {
      await open()
      const view = await Promise.race([
        page.locator('.campaign-form-modal-overlay .stepper-layout').waitFor({ timeout: 12000 }).then(() => 'full'),
        page.locator('.campaign-form-modal-overlay .quick-view').waitFor({ timeout: 12000 }).then(() => 'quick')
      ]).catch(() => 'none')
      // Form đầy đủ: nút X "Đóng"; màn Tạo nhanh: nút "← Chiến dịch".
      await formOverlay.locator('.quick-back, .modal-header [aria-label="Đóng"]').first().click().catch(() => {})
      await formOverlay.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
      return view
    }
    const viaButton = await openedView(() => page.locator('.campaign-create-main').click())
    book.check('ui.createDefault: nút Tạo chiến dịch không mở form đầy đủ', viaButton === 'full', { viaButton })
    // Form đầy đủ, TikTok - Gửi tin nhắn (gộp từ dev_3 17/12): bấm Lưu khi chưa điền thì 4 luật của loại này lên thanh "Còn N chỗ cần sửa";
    // nút sửa của mỗi câu chỉ đi với câu của nó ("Đặt tên giúp" chỉ ở câu thiếu tên, không ở câu thiếu tài khoản).
    await page.locator('.campaign-create-main').click()
    await page.locator('.campaign-form-modal-overlay .stepper-layout').waitFor({ timeout: 12000 }).catch(() => {})
    await formOverlay.locator('button', { hasText: /^TikTok$/ }).first().click().catch(() => {})
    await formOverlay.locator('select').filter({ has: page.locator('option', { hasText: 'TikTok - Gửi tin nhắn đến tài khoản' }) }).first()
      .selectOption({ label: 'TikTok - Gửi tin nhắn đến tài khoản' }).catch(() => {})
    await page.waitForTimeout(500)
    await formOverlay.locator('.modal-footer button, button', { hasText: 'Lưu chiến dịch' }).first().click().catch(() => {})
    await page.locator('.campaign-form-issue-bar').waitFor({ timeout: 5000 }).catch(() => {})
    const tiktokIssues = await page.evaluate(() => [...document.querySelectorAll('.campaign-form-section-issues li')].map(li => ({
      message: li.querySelector('span')?.textContent || '', fix: li.querySelector('button')?.textContent || ''
    })))
    const tiktokMessages = tiktokIssues.map(issue => issue.message)
    book.check('ui.tiktokMessageForm: thiếu câu báo của TikTok - Gửi tin nhắn khi lưu form trống', ['Nhập tên chiến dịch.', 'Chọn ít nhất một tài khoản để chạy chiến dịch.',
      'Vui lòng thêm ít nhất một link tài khoản hoặc link video TikTok.', 'Vui lòng nhập nội dung tin nhắn hoặc chọn ít nhất một ảnh.'].every(message => tiktokMessages.includes(message)), { tiktokIssues })
    book.check('ui.formIssueFix: nút sửa gắn nhầm câu báo (chỉ câu thiếu tên có "Đặt tên giúp")',
      tiktokIssues.filter(issue => issue.fix === 'Đặt tên giúp').map(issue => issue.message).join('|') === 'Nhập tên chiến dịch.', { tiktokIssues })
    await formOverlay.locator('.modal-header [aria-label="Đóng"]').first().click().catch(() => {})
    const discard = page.locator('button', { hasText: /^(Đóng không lưu|Bỏ thay đổi|Không lưu|Thoát)$/ })
    if (await discard.count()) await discard.first().click().catch(() => {})
    await formOverlay.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
    book.check('ui.tiktokMessageForm: form TikTok - Gửi tin nhắn không đóng được', await formOverlay.count() === 0, {})
    // Trang thử gắn phím tắt vào bảng lệnh thật nhưng chỉ ghi lại kiểu form được yêu cầu (cửa sổ thử --build-only mới mở form).
    const createsBefore = await page.evaluate(() => window.smoke.state.creates.length)
    await page.keyboard.press(mac ? 'Meta+n' : 'Control+n')
    const viaKey = await page.waitForFunction(count => window.smoke.state.creates.length > count && window.smoke.state.creates.at(-1), createsBefore, { timeout: 5000 }).then(handle => handle.jsonValue(), () => 'none')
    book.check(`ui.createDefault: ${mac ? '⌘N' : 'Ctrl N'} không mở form đầy đủ`, viaKey === 'full', { viaKey })
    const viaQuick = await openedView(async () => { await page.locator('.campaign-create-more').click(); await page.locator('.campaign-action-menu [data-menu-key="quick"]').click() })
    book.check('ui.createDefault: mục Tạo nhanh của menu mũi tên không mở Tạo nhanh', viaQuick === 'quick', { viaQuick })
    book.check('ui.createDefault: form tạo chiến dịch không đóng được', await formOverlay.count() === 0, {})
    // 2. Cần xử lý
    const accountById = new Map(accountList.map(a => [a.id, a]))
    const expectAttention = campaigns.filter(c => campaignShortReason(c, accountById.get(c.accountId), Date.now())?.needsAction).length
    const badge = await page.$eval('.campaign-today-card-badge', node => Number(node.textContent)).catch(() => 0)
    book.check('ui.attention: số Cần xử lý khác số chiến dịch cần xử lý', badge === expectAttention, { badge, expectAttention })
    // Ghi chú do bộ chạy ghi (có thể có chữ kỹ thuật cũ) và tên chiến dịch / tài khoản khách tự đặt (có thể có link) không tính:
    // chỉ xét phần giao diện tự dựng, như bộ kiểm dòng ở trên.
    const notes = [...campaigns.map(c => typeof c.note === 'string' ? c.note.trim() : ''), ...campaigns.map(c => typeof c.name === 'string' ? c.name.trim() : ''),
      ...accountList.map(a => typeof a.name === 'string' ? a.name.trim() : '')].filter(Boolean).sort((a, b) => b.length - a.length)
    const todayText = notes.reduce((text, note) => text.split(note).join(''), await page.$eval('.campaign-today-card', node => node.innerText).catch(() => ''))
    const mixed = await page.$$eval('.campaign-today-card li span', nodes => nodes.map(node => node.textContent || '')).catch(() => [])
    for (const line of mixed) book.check('ui.todayMixed: lý do không lấy từ ghi chú mà vẫn ghép ghi chú', !/^(Mất đăng nhập|Tài khoản cần xác minh|Tài khoản đang tạm dừng|Chưa có máy gửi|Đã chạy hết data): /.test(line), { line: line.slice(0, 160) })
    book.check('ui.todayCard: chữ hỏng ở thẻ Hôm nay', !BAD_TEXT.test(todayText), { todayText: todayText.slice(0, 300), bad: (todayText.match(BAD_TEXT) || [])[0], around: todayText.slice(Math.max(0, todayText.search(BAD_TEXT) - 120), todayText.search(BAD_TEXT) + 80) })

    // 3. bảng lệnh: gõ đúng tên chiến dịch phải ra chiến dịch đó đầu tiên; gõ riêng động từ không được đặt việc lên đầu
    const optionLabels = async () => page.$$eval('.command-palette-item', nodes => nodes.map(node => ({ label: node.querySelector('.command-palette-label')?.textContent || '', group: '' })))
    const openPalette = async () => { if (!(await page.$('.command-palette'))) await page.keyboard.press('Control+k'); await page.waitForSelector('.command-palette input') }
    const named = R.shuffle(campaigns.filter(c => c.name && c.name.trim().length >= 3 && !c.corrupt)).slice(0, 15)
    const verbNamed = campaigns.filter(c => /^(dừng|dung|tạm dừng|sửa|sua|mở|mo|xem|nhân bản|chạy tiếp|tiếp tục)\s/i.test(c.name || ''))
    for (const campaign of [...named, ...verbNamed.slice(0, 5)]) {
      await openPalette()
      await page.fill('.command-palette input', campaign.name)
      await page.waitForTimeout(60)
      const items = await optionLabels()
      // Tên giống hệt khi đọc (một tên lưu dấu tách rời NFD, một tên dựng sẵn NFC) là cùng tên.
      const nfc = text => String(text || '').normalize('NFC')
      book.check('palette.exactName: gõ đúng tên mà mục đầu không phải chiến dịch đó', nfc(items[0]?.label) === nfc(campaign.name), { query: campaign.name, first: items.slice(0, 3).map(i => i.label) })
    }
    for (const word of ['dừng', 'Dũng', 'sửa', 'Sữa', 'mở', 'xem', 'tạm dừng', 'chạy tiếp', 'dung']) {
      await openPalette()
      await page.fill('.command-palette input', word)
      await page.waitForTimeout(60)
      const items = await optionLabels()
      const verbs = items.map(item => item.label).filter(label => /^(Tạm dừng|Chạy tiếp|Sửa|Nhân bản): /.test(label))
      book.check('palette.verbOnly: gõ một từ mà có mục làm việc trên chiến dịch không ai chọn', verbs.length === 0, { word, verbs: verbs.slice(0, 3), first: items[0]?.label })
    }
    await page.keyboard.press('Escape')

    // 3b. laptop 1280px (hiện cả khung Tài khoản): danh sách 521–800px là bảng bốn cột (Giới hạn lượt thành dòng thứ hai), không phải thẻ ba tầng.
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.waitForTimeout(400)
    // Dòng ngoài màn chưa được vẽ (content-visibility): cuộn qua cả danh sách, đo các dòng đang hiện ở mỗi lần cuộn.
    const measureRows = () => page.evaluate(async () => {
      const container = [...document.querySelectorAll('*')].find(el => getComputedStyle(el).containerName === 'campaign-list')
      const scroller = document.querySelector('.campaign-table-scroll') || container
      const seen = new Map()
      const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const header = document.querySelector('.campaign-table2-header')
      const box = (node, sel) => node.querySelector(sel)?.getBoundingClientRect()
      const meet = (a, b) => a && b && a.width && b.width && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
      const measure = node => {
        const cells = ['.campaign-row2-name', '.campaign-row2-status', '.campaign-row2-limits', '.campaign-row2-act', '.campaign-row2-account', '.campaign-row2-date'].map(sel => box(node, sel))
        let clash = ''
        for (let i = 0; i < cells.length && !clash; i += 1) for (let j = i + 1; j < cells.length && !clash; j += 1) if (meet(cells[i], cells[j])) clash = `ô ${i} đè ô ${j}`
        return { id: Number(node.getAttribute('data-campaign-id')), h: node.getBoundingClientRect().height, over: node.scrollWidth - node.clientWidth, clash }
      }
      for (let step = 0; step < 200; step += 1) {
        for (const node of document.querySelectorAll('.campaign-row2')) {
          const r = node.getBoundingClientRect()
          if (r.top >= 0 && r.bottom <= innerHeight) seen.set(node.getAttribute('data-campaign-id'), measure(node))
        }
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) break
        scroller.scrollTop += Math.max(60, scroller.clientHeight * 0.6)
        await frame()
      }
      scroller.scrollTop = 0
      await frame()
      return {
        width: Math.round(container?.getBoundingClientRect().width || 0), headerShown: !!header && getComputedStyle(header).display !== 'none',
        headerCells: header ? [...header.children].filter(cell => getComputedStyle(cell).display !== 'none').map(cell => cell.textContent.trim().slice(0, 20)) : [],
        rows: [...seen.values()]
      }
    })
    const four = await measureRows()
    book.check('ui.four.coverage: cuộn không đo được đủ dòng ở laptop 1280px', four.rows.length >= campaigns.length * 0.9, { measured: four.rows.length, campaigns: campaigns.length })
    book.check('ui.four.layout: laptop 1280px mà danh sách không phải bảng bốn cột', four.width > 520 && four.width <= 800 && four.headerShown && four.headerCells.length === 4, { width: four.width, headerCells: four.headerCells })
    for (const row of four.rows) {
      const campaign = campaigns.find(c => c.id === row.id) || {}
      book.check(`ui.four.height: dòng cao bất thường ở laptop 1280px${campaign.corrupt ? ' (sai lệch)' : ''}`, row.h <= ROW_MAX_FOUR, { id: row.id, h: row.h, corrupt: campaign.corrupt || null })
      book.check(`ui.four.clash: các ô trong dòng đè nhau ở laptop 1280px${campaign.corrupt ? ' (sai lệch)' : ''}`, !row.clash, { id: row.id, clash: row.clash })
      book.check(`ui.four.overflow: dòng tràn ngang ở laptop 1280px${campaign.corrupt ? ' (sai lệch)' : ''}`, row.over <= 1, { id: row.id, over: row.over })
    }
    if (shots) await page.screenshot({ path: path.join(shots, `pool-s${seed}-1280.png`) })

    // 3c. Bấm một dòng giữa danh sách (laptop 1280px, khung phải mở rộng ra Chi tiết): danh sách không nhảy về đầu, dòng vừa bấm nằm trọn
    // trong tầm nhìn, và không khung nào khác bị cuộn (trước 16/12/2026: chọn chiến dịch làm danh sách bị gỡ một khung hình, vùng cuộn về 0).
    // Cuộn danh sách rồi bấm chuột tại chỗ: lệnh bấm của Playwright tự cuộn cả khung cha để thấy phần tử, làm lệch phép đo.
    const pickRow = index => page.evaluate(i => {
      const scroller = document.querySelector('.campaign-table-scroll'), row = document.querySelectorAll('.campaign-row2')[i]
      if (!row) return null
      scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 60
      const name = row.querySelector('.campaign-row2-text > strong').getBoundingClientRect()
      return { x: name.left + 8, y: name.top + name.height / 2, top: scroller.scrollTop }
    }, index)
    const outerScrolled = () => page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('*')]
      .filter(el => el && el.scrollTop > 0 && !el.matches('.campaign-table-scroll') && !el.closest('.campaign-side-pane'))
      .map(el => `${String(el.className || el.tagName).slice(0, 40)}|${el.parentElement ? String(el.parentElement.className).slice(0, 40) : ''}|${(el.textContent || '').trim().slice(0, 30)}=${Math.round(el.scrollTop)}`))
    for (const index of [Math.floor(campaigns.length / 2), campaigns.length - 3]) {
      const at = await pickRow(index)
      if (!at) continue
      const outerBefore = await outerScrolled()
      await page.waitForTimeout(150)
      await page.mouse.click(at.x, at.y)
      await page.waitForTimeout(700)
      const after = await page.evaluate(() => {
        const scroller = document.querySelector('.campaign-table-scroll'), selected = document.querySelector('.campaign-row2.is-selected')
        const a = scroller.getBoundingClientRect(), b = selected?.getBoundingClientRect()
        return { top: scroller.scrollTop, visible: !!b && b.top >= a.top - 1 && b.bottom <= a.bottom + 1 }
      })
      const outer = await outerScrolled()
      book.check('ui.select.scroll: bấm dòng giữa danh sách mà danh sách nhảy về đầu', !(at.top > 200 && after.top < 50), { index, before: at.top, after: after.top })
      book.check('ui.select.visible: dòng vừa bấm không nằm trọn trong tầm nhìn', after.visible, { index, before: at.top, after: after.top })
      book.check('ui.select.outer: chọn chiến dịch làm cuộn khung khác ngoài danh sách', outer.every(item => outerBefore.includes(item)), { index, outer, outerBefore })
      // Bấm lại dòng đang chọn để bỏ chọn.
      const again = await page.evaluate(() => { const name = document.querySelector('.campaign-row2.is-selected .campaign-row2-text > strong')?.getBoundingClientRect(); return name && { x: name.left + 8, y: name.top + name.height / 2 } })
      if (again) { await page.mouse.click(again.x, again.y); await page.waitForTimeout(300) }
    }
    await page.evaluate(() => { document.querySelector('.campaign-table-scroll').scrollTop = 0 })

    // 3d. Những chỗ cắt chữ / tràn mà Codex thấy khi bấm thử (16/12/2026), laptop 1280px.
    // Dải trạng thái không đủ chỗ thì có hai nút mũi tên, bấm nút sau tới hết dải thì thấy trọn mục cuối.
    const strip = await page.evaluate(() => {
      const list = document.querySelector('.campaign-status-tabs > [role="tablist"]')
      return list && { overflow: list.scrollWidth > list.clientWidth + 1, arrows: document.querySelectorAll('.campaign-status-more').length }
    })
    if (strip) {
      book.check('ui.tabs.arrows: dải trạng thái bị khuất mục mà không có nút mũi tên (hoặc đủ chỗ mà vẫn có)', strip.overflow ? strip.arrows === 2 : strip.arrows === 0, strip)
      if (strip.overflow) {
        for (let i = 0; i < 6; i++) {
          const next = page.locator('.campaign-status-more[aria-label="Xem thêm mục trạng thái"]:not([disabled])')
          if (!(await next.count())) break
          await next.click(); await page.waitForTimeout(450)
        }
        const last = await page.evaluate(() => { const list = document.querySelector('.campaign-status-tabs > [role="tablist"]'), v = list.getBoundingClientRect(), b = list.lastElementChild.getBoundingClientRect(); return b.left >= v.left - 1 && b.right <= v.right + 1 })
        book.check('ui.tabs.reach: bấm nút mũi tên tới hết mà mục trạng thái cuối vẫn khuất', last, {})
        await page.evaluate(() => { document.querySelector('.campaign-status-tabs > [role="tablist"]').scrollLeft = 0 })
      }
    }
    // Ghi chú trên dòng bị cắt (hai dòng) thì rê chuột phải đọc được trọn ghi chú.
    const clippedNotes = await page.evaluate(() => [...document.querySelectorAll('.campaign-row2-note')].filter(n => n.scrollHeight > n.clientHeight + 2)
      .map(n => ({ id: n.closest('[data-campaign-id]')?.getAttribute('data-campaign-id'), ok: (n.getAttribute('title') || '').includes(n.textContent.trim()) })))
    for (const note of clippedNotes) book.check('ui.note.title: ghi chú bị cắt mà chữ rê chuột không có trọn ghi chú', note.ok, note)
    // Kết quả chạy rộng hơn khung: cuộn ngang tới cuối, thanh lọc và dòng chuyển trang vẫn nằm trong khung.
    const pickMid = await pickRow(Math.floor(campaigns.length / 3))
    if (pickMid) {
      await page.mouse.click(pickMid.x, pickMid.y); await page.waitForTimeout(900)
      const wide = await page.evaluate(() => {
        const content = document.querySelector('.campaign-side-pane .detail-dock-tab-content')
        if (!content || content.scrollWidth <= content.clientWidth + 1) return null
        content.scrollLeft = content.scrollWidth
        const v = content.getBoundingClientRect()
        return [...content.querySelectorAll(':scope > .detail-export-bar, :scope > .campaign-input-data-pager')].map(el => { const b = el.getBoundingClientRect(); return { cls: String(el.className).slice(0, 40), inside: b.left >= v.left - 1 && b.right <= v.right + 1 } })
      })
      for (const item of wide || []) book.check('ui.hscroll.bar: cuộn ngang bảng kéo luôn thanh lọc / dòng chuyển trang ra khỏi khung', item.inside, item)
      await page.evaluate(() => { const c = document.querySelector('.campaign-side-pane .detail-dock-tab-content'); if (c) c.scrollLeft = 0 })
      const again = await page.evaluate(() => { const name = document.querySelector('.campaign-row2.is-selected .campaign-row2-text > strong')?.getBoundingClientRect(); return name && { x: name.left + 8, y: name.top + name.height / 2 } })
      if (again) { await page.mouse.click(again.x, again.y); await page.waitForTimeout(300) }
    }
    await page.evaluate(() => { document.querySelector('.campaign-table-scroll').scrollTop = 0 })

    // 4. màn hẹp
    await page.setViewportSize({ width: 1024, height: 700 })
    await page.waitForTimeout(400)
    const narrow = (await measureRows()).rows
    book.check('ui.narrow.coverage: cuộn không đo được đủ dòng ở cửa sổ 1024px', narrow.length >= campaigns.length * 0.8, { measured: narrow.length, campaigns: campaigns.length })
    for (const row of narrow) {
      const campaign = campaigns.find(c => c.id === row.id) || {}
      book.check(`ui.narrow.overflow: dòng tràn ngang ở cửa sổ 1024px${campaign.corrupt ? ' (sai lệch)' : ''}`, row.over <= 1, { id: row.id, corrupt: campaign.corrupt || null, over: row.over, name: (campaign.name || '').slice(0, 60) })
      book.check(`ui.narrow.height: dòng cao bất thường ở cửa sổ 1024px${campaign.corrupt ? ' (sai lệch)' : ''}`, row.h <= ROW_MAX_NARROW, { id: row.id, h: row.h })
      book.check(`ui.narrow.clash: các ô trong dòng đè nhau ở cửa sổ 1024px${campaign.corrupt ? ' (sai lệch)' : ''}`, !row.clash, { id: row.id, clash: row.clash })
    }
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    book.check('ui.narrow.page: cả trang tràn ngang ở 1024px', pageOverflow <= 1, { pageOverflow })
    if (shots) await page.screenshot({ path: path.join(shots, `pool-s${seed}-hep.png`) })

    // 5. lỗi trang
    const state = await page.evaluate(() => window.smoke.state.errors)
    book.check('ui.errors: lỗi JS trên trang', pageErrors.length === 0 && state.length === 0, { pageErrors: pageErrors.slice(0, 5), state: state.slice(0, 5) })
  } finally {
    await browser.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
  const issues = book.list()
  if (args.out) fs.writeFileSync(args.out, JSON.stringify({ seed, checks: book.checks, issues }, null, 2))
  console.log(`Giao diện, hạt giống ${seed}: ${book.checks} phép kiểm, ${issues.length} loại lỗi`)
  for (const issue of issues) console.log(`  ${String(issue.count).padStart(6)}  ${issue.kind}`)
  process.exit(issues.length ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(2) })
