#!/usr/bin/env node
// Trang Bot từ khoá thật trên Chrome, nối thẳng RPC V692 trên PostgreSQL 17 cục bộ (không ra mạng, không production).
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/run-keyword-bot-ui-smoke.cjs
//   KEYWORD_BOT_UI_SHOTS=<thư mục> ...        # kiểm + chụp màn hình
//   KEYWORD_BOT_UI_CHROMIUM=<đường dẫn> ...   # trình duyệt khác Google Chrome
'use strict'
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { chromium } = require('playwright')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
requireFrom('pg').types.setTypeParser(20, Number)
const { FIXTURE, UP, CLIENT, TIKTOK_CLIENT, TIKTOK_FIXTURE, callRpc } = require('./db-fixture.cjs')
const V782 = require('../build-v782-sql.cjs')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-keyword-bot-ui-'))
  const shots = process.env.KEYWORD_BOT_UI_SHOTS || ''
  if (shots) mkdirSync(shots, { recursive: true })
  await build({
    entryPoints: [join(__dirname, 'keyword-bot-ui-smoke.tsx')], outdir: directory, bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/TopBar.tsx"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning'
  })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="keyword-bot-ui-smoke.css"><body><div id="root"></div><script src="keyword-bot-ui-smoke.js"></script></body></html>')
  const cluster = startCluster({ port: 55692, label: 'aka-v692-ui-' })
  const browser = await chromium.launch(process.env.KEYWORD_BOT_UI_CHROMIUM ? { executablePath: process.env.KEYWORD_BOT_UI_CHROMIUM } : { channel: 'chrome' })
  let cases = 0
  const failures = []
  try {
    const db = await cluster.connect()
    await db.query(FIXTURE)
    await db.query(UP)
    await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
    const rpcDb = await cluster.connect() // lời gọi của trang đổi vai trong giao dịch, bài đọc database bằng kết nối khác
    let client = CLIENT
    let queue = Promise.resolve()
    const rpc = (action, payload) => {
      const run = queue.then(async () => {
        try { return await callRpc(rpcDb, 4, action, payload, client) } catch (e) { return { ok: false, code: 'network', message: 'Không kết nối được máy chủ. Vui lòng thử lại.', detail: String(e.message) } }
      })
      queue = run.catch(() => {})
      return run
    }
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const open = async (initial, options = {}) => {
      const context = await browser.newContext({ viewport: { width: options.width ?? 1280, height: options.height ?? 860 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })
      await context.route(/^https?:/, route => (/\.(jpg|png)$/.test(route.request().url()) ? route.fulfill({ contentType: 'image/png', body: Buffer.from(png.split(',')[1], 'base64') }) : route.abort()))
      const page = await context.newPage()
      page.setDefaultTimeout(6000)
      page.consoleErrors = []
      page.on('console', message => { if (message.type() === 'error' && !/net::ERR/.test(message.text())) page.consoleErrors.push(message.text().slice(0, 400)) })
      await page.exposeFunction('__rpc', rpc)
      await page.exposeFunction('__media', async () => (await db.query('SELECT id, provider, original_name, cloud_url, mime_type, size_bytes, staff_id FROM public.auto_media_files WHERE staff_id = 4 AND NOT is_delete')).rows
        .map(r => ({ id: r.id, provider: r.provider, originalName: r.original_name, cloudUrl: r.cloud_url, mimeType: r.mime_type, sizeBytes: r.size_bytes, isDelete: false, staffId: 4 })))
      await page.addInitScript(value => { window.__initialStates = value }, initial ?? { ready: true, enabled: true, items: [] })
      await page.goto(`file://${join(directory, 'index.html')}`)
      await page.waitForFunction(() => window.kwSmoke)
      if (!options.dark) await page.evaluate(() => document.body.classList.add('theme-light'))
      return { context, page }
    }
    const { page } = await open()
    const smoke = (method, ...args) => page.evaluate(([name, params]) => window.kwSmoke[name](...params), [method, args])
    const shot = async (name, target = page) => { if (shots) await target.screenshot({ path: join(shots, `kw-${name}.png`), fullPage: false }) }
    const test = async (name, fn) => {
      try { await fn(); cases += 1; console.log('  ok  ' + name) } catch (e) {
        failures.push(name)
        console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n      '))
        if (shots) await page.screenshot({ path: join(shots, `kw-fail-${failures.length}.png`) }).catch(() => {})
        if (process.env.KW_BAIL) throw new Error('dừng ở ca hỏng đầu')
      }
    }
    const confirmModal = page.locator('.campaign-feedback-modal')
    const confirmText = async (button, text) => { await confirmModal.waitFor(); if (text) assert.match(await confirmModal.innerText(), text); await confirmModal.getByRole('button', { name: button, exact: true }).click(); await confirmModal.waitFor({ state: 'detached' }) }
    const toast = text => page.locator('.kw-toast').filter({ hasText: text }).waitFor()
    const saveButton = page.locator('.kw-savebar').getByRole('button', { name: 'Lưu thay đổi' })
    const menu = page.locator('.app-sidebar-nav-item').filter({ hasText: 'Bot từ khoá' })

    await test('menu ngay dưới "Bot sự kiện"; tắt tính năng thì mất menu, bật lại thì có', async () => {
      await menu.waitFor()
      const labels = () => page.locator('.app-sidebar-nav-item').evaluateAll(nodes => nodes.map(n => (n.textContent || '').trim()))
      const under = async name => { const list = await labels(); assert.ok(list.includes(name), list.join('|')); assert.equal(list.indexOf('Bot từ khoá'), list.indexOf(name) + 1, list.join('|')); assert.equal(list[list.indexOf('Tin nhắn Facebook') + 1], 'CRM', list.join('|')) }
      await under('Tự động hóa') // chỉ có gói Facebook: không có "Bot sự kiện"
      await smoke('zalo', true); await page.locator('.app-sidebar-nav-item').filter({ hasText: 'Bot sự kiện' }).waitFor(); await under('Bot sự kiện'); await smoke('zalo', false)
      await smoke('states', { ready: true, enabled: false, items: [] }); await menu.waitFor({ state: 'detached' })
      await smoke('states', { ready: true, enabled: true, items: [] }); await menu.waitFor()
    })
    await test('chưa mở trang thì không gọi máy chủ; mở trang thì đọc danh sách một lần', async () => {
      await smoke('calls')
      await page.waitForTimeout(300); assert.deepEqual(await smoke('calls'), [])
      await menu.click(); await page.getByRole('heading', { name: 'Bot từ khoá', level: 1 }).waitFor()
      await page.getByText('Chưa có bot từ khoá nào. Bấm “Tạo bot” để bắt đầu.').waitFor()
      assert.deepEqual(await smoke('calls'), ['list'])
      const text = await page.locator('.kw-page').innerText()
      assert.match(text, /tài khoản Facebook/); assert.match(text, /Bot chỉ trả lời khi app đang mở\./); assert.doesNotMatch(text, /Zalo|gom tin nhắn/i)
      const side = await page.getByLabel('Tài khoản chưa có bot').innerText()
      for (const name of ['fb LD', 'fb MH', 'fb ba']) assert.match(side, new RegExp(name)); assert.match(side, /Chưa đăng nhập Facebook/)
      assert.doesNotMatch(side, /zalo|fb xoá|fb của/)
      await shot('01-list-empty')
    })
    await test('lỗi tải danh sách: báo + Thử lại', async () => {
      await smoke('fail', 'list', { ok: false, code: 'network', message: 'Không kết nối được máy chủ. Vui lòng thử lại.' })
      await page.getByLabel('Tài khoản chưa có bot').getByRole('button', { name: 'Tạo bot' }).first().click()
      await page.getByRole('button', { name: 'Danh sách bot' }).click()
      await page.getByText('Không kết nối được máy chủ. Vui lòng thử lại.').waitFor()
      await page.getByRole('button', { name: 'Thử lại' }).click(); await page.getByText('Chưa có bot từ khoá nào.').waitFor()
    })
    await test('tạo bot: chặn khi thiếu tên / tài khoản; chọn sẵn tài khoản từ cột phải; mẫu gợi ý; tóm tắt', async () => {
      await page.getByRole('button', { name: 'Tạo bot', exact: true }).first().click()
      await page.getByRole('heading', { name: 'Tạo bot từ khoá' }).waitFor()
      await page.getByLabel('Tóm tắt').getByRole('button', { name: 'Tạo bot', exact: true }).click()
      await page.getByText('Đặt tên cho bot.').waitFor()
      await page.getByRole('textbox', { name: 'Tên bot' }).fill('Bán hàng')
      await page.getByText('Chọn ít nhất một tài khoản.').waitFor()
      await page.locator('.kw-pick').filter({ hasText: 'fb LD' }).click()
      await page.getByLabel('Tóm tắt').getByText('1 tài khoản', { exact: true }).waitFor()
      await page.getByLabel('Tìm tài khoản').fill('FB B'); assert.equal(await page.locator('.kw-pick').count(), 1); await page.getByLabel('Tìm tài khoản').fill('')
      await page.getByRole('radio', { name: /Mẫu gợi ý/ }).click()
      assert.equal(await page.getByRole('radio', { name: /Sao chép từ bot khác/ }).isDisabled(), true)
      await shot('02-create')
      await page.getByRole('button', { name: 'Tạo bot cho 1 tài khoản' }).click()
      await toast('Đã tạo bot “Bán hàng” cho 1 tài khoản.')
      await page.getByRole('heading', { name: 'Bán hàng', level: 1 }).waitFor()
      assert.deepEqual(await one('SELECT name, is_enabled, (SELECT count(*) FROM public.auto_keyword_bot_rules r WHERE r.bot_id = b.id AND r.deleted_at IS NULL) AS rules FROM public.auto_keyword_bots b'), { name: 'Bán hàng', is_enabled: false, rules: 3 })
    })
    await test('quy tắc: sửa từ khoá (Enter, dán nhiều, trùng, Backspace, gõ dở rồi rời ô), chặn lưu khi thiếu, xem trước bằng tin mẫu', async () => {
      await page.getByLabel('Danh sách quy tắc').getByRole('button', { name: /1\. Hỏi giá/ }).click()
      const keywords = page.locator('.kw-condition').first().locator('.kw-keywords')
      const input = keywords.locator('input')
      await input.fill('chi phí'); await input.press('Enter'); await input.fill('GIÁ'); await input.press('Enter')
      assert.deepEqual((await keywords.locator('.kw-keyword').allInnerTexts()).map(t => t.trim()), ['giá', 'bao nhiêu', 'báo giá', 'bảng giá', 'chi phí'])
      await input.press('Backspace'); assert.equal(await keywords.locator('.kw-keyword').count(), 4)
      await input.evaluate(node => { const data = new DataTransfer(); data.setData('text', 'cước, phí ship;\nbao nhiêu'); node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })) })
      assert.equal(await keywords.locator('.kw-keyword').count(), 6)
      await input.fill('gõ dở'); await page.getByLabel('Tin mẫu của khách').click(); assert.equal(await keywords.locator('.kw-keyword').count(), 7)
      await page.getByRole('switch', { name: 'Bật quy tắc Hỏi giá' }).click()
      await page.getByText('Có quy tắc đang bật chưa chạy được').waitFor(); assert.equal(await saveButton.isDisabled(), true)
      await page.locator('.kw-editor').getByText('Chưa có nội dung trả lời hay ảnh').waitFor()
      await page.locator('#kw-reply').fill('Dạ')
      await page.getByRole('button', { name: 'Họ tên', exact: true }).click(); await page.getByRole('button', { name: /Spin/ }).click()
      assert.equal(await page.locator('#kw-reply').inputValue(), 'Dạ #{FULL_NAME} {Dạ|Vâng}')
      // Tên / Họ / Tên đệm (docs/NAME_PERSONALIZATION_PLAN.md).
      await page.locator('#kw-reply').fill('Chào')
      for (const name of ['Tên', 'Họ', 'Tên đệm']) await page.getByRole('button', { name, exact: true }).click()
      assert.match(await page.locator('#kw-reply').inputValue(), /^Chào ?#\{FIRST_NAME\} ?#\{LAST_NAME\} ?#\{MIDDLE_NAME\}$/)
      await page.locator('#kw-reply').fill('Dạ {anh|chị} #{FULL_NAME}, giá 100k ạ')
      await page.getByLabel('Tin mẫu của khách').fill('shop ơi GIA sao')
      await page.getByText('Bot sẽ trả lời bằng quy tắc “Hỏi giá”').waitFor()
      await page.getByLabel('Tin mẫu của khách').fill('giá này cho mình hoàn tiền')
      await page.getByText('Không quy tắc đang bật nào khớp: bot không trả lời').waitFor()
      const text = await page.locator('.kw-editor').innerText(); assert.doesNotMatch(text, /Anh\/chị|SEX|Zalo/); assert.match(text, /Biến: #\{FULL_NAME\}, #\{FIRST_NAME\} \(Tên\), #\{LAST_NAME\} \(Họ\), #\{MIDDLE_NAME\} \(Tên đệm\), #\{TODAY\(dd\/MM\)\}\./)
      await shot('03-rules')
    })
    await test('ảnh: chọn từ thư viện lấy đúng mã tệp, đổi thứ tự, bỏ ảnh, không nhận video; lưu xuống DB', async () => {
      await page.getByRole('button', { name: /Thêm ảnh/ }).click()
      const library = page.locator('.media-library-modal'); await library.waitFor()
      await library.getByText('b.png').first().waitFor()
      await shot('04-media')
      assert.equal(await library.getByText('c.mp4').count(), 0)
      await library.getByText('a.jpg').first().click(); await library.getByText('b.png').first().click()
      await library.getByRole('button', { name: /^Chọn/ }).last().click(); await library.waitFor({ state: 'detached' })
      assert.deepEqual((await page.locator('.kw-image figcaption').allInnerTexts()).map(t => t.trim()), ['1. a.jpg', '2. b.png'])
      await page.getByRole('button', { name: 'Đưa b.png sang trái' }).click()
      assert.deepEqual((await page.locator('.kw-image figcaption').allInnerTexts()).map(t => t.trim()), ['1. b.png', '2. a.jpg'])
      await page.locator('.kw-gap').fill('30')
      await saveButton.click(); await toast('Đã lưu quy tắc của bot.')
      const rule = await one("SELECT r.reply_text, r.min_gap_minutes, r.is_enabled, (SELECT string_agg(m.auto_media_file_id::text, ',' ORDER BY m.sort_order) FROM public.auto_keyword_bot_rule_media m WHERE m.rule_id = r.id) AS media, jsonb_array_length(r.conditions->0->'keywords') AS n FROM public.auto_keyword_bot_rules r WHERE r.name = 'Hỏi giá' AND deleted_at IS NULL")
      assert.deepEqual(rule, { reply_text: 'Dạ {anh|chị} #{FULL_NAME}, giá 100k ạ', min_gap_minutes: 30, is_enabled: true, media: '2,1', n: 7 })
      await page.getByText('Chưa có thay đổi.').waitFor()
    })
    await test('thứ tự, nhân bản, thêm, xoá quy tắc; bỏ thay đổi', async () => {
      const list = page.getByLabel('Danh sách quy tắc')
      const names = async () => (await list.locator('.kw-rule-title strong').allInnerTexts()).map(t => t.trim())
      await list.getByRole('button', { name: 'Đưa Hỏi giá xuống' }).click()
      assert.deepEqual(await names(), ['1. Xin dùng thử', '2. Hỏi giá', '3. Thông tin chuyển khoản'])
      assert.equal(await page.getByLabel('Tên quy tắc').inputValue(), 'Hỏi giá', 'quy tắc đang sửa đi theo')
      await page.getByRole('button', { name: 'Nhân bản quy tắc' }).click()
      assert.deepEqual(await names(), ['1. Xin dùng thử', '2. Hỏi giá', '3. Hỏi giá (bản sao)', '4. Thông tin chuyển khoản'])
      await page.getByRole('button', { name: 'Xoá quy tắc' }).click(); assert.equal((await names()).length, 3)
      await list.getByRole('button', { name: 'Thêm quy tắc' }).click(); assert.equal((await names())[3], '4. Quy tắc mới')
      await page.locator('.kw-savebar').getByRole('button', { name: 'Bỏ thay đổi' }).click()
      await confirmText('Tiếp tục sửa', /Bỏ thay đổi chưa lưu\?/); assert.equal((await names()).length, 4)
      await page.locator('.kw-savebar').getByRole('button', { name: 'Bỏ thay đổi' }).click(); await confirmText('Bỏ thay đổi')
      assert.deepEqual(await names(), ['1. Hỏi giá', '2. Xin dùng thử', '3. Thông tin chuyển khoản'])
    })
    await test('rời tab / về danh sách khi chưa lưu: hỏi trước', async () => {
      await page.getByRole('textbox', { name: 'Tên bot' }).fill('Đổi dở')
      await page.locator('.kw-tab').filter({ hasText: 'Nhật ký chạy' }).click(); await confirmText('Ở lại', /Rời đi khi chưa lưu\?/)
      assert.equal(await page.getByRole('textbox', { name: 'Tên bot' }).inputValue(), 'Đổi dở')
      await page.getByRole('button', { name: 'Danh sách bot' }).click(); await confirmText('Ở lại', /bot đang sửa/)
      await page.getByRole('textbox', { name: 'Tên bot' }).fill('Bán hàng'); await page.getByText('Chưa có thay đổi.').waitFor()
    })
    await test('bật bot; hai nơi cùng sửa: báo xung đột, Tải lại lấy bản mới', async () => {
      await page.getByRole('switch', { name: 'Bật bot', exact: true }).click()
      const rev = (await one('SELECT id, revision FROM public.auto_keyword_bots WHERE deleted_at IS NULL'))
      await rpc('set_enabled', { botId: rev.id, isEnabled: true })
      await page.locator('#kw-reply').fill('câu khác')
      await saveButton.click(); await page.getByText('Bot vừa được sửa ở nơi khác.').waitFor()
      await page.locator('.kw-notice').getByRole('button', { name: 'Tải lại' }).click()
      await page.locator('.kw-header').getByText('Đang chạy', { exact: true }).waitFor()
      assert.equal(await page.locator('#kw-reply').inputValue(), 'Dạ {anh|chị} #{FULL_NAME}, giá 100k ạ')
    })
    await test('lưu lỗi mạng / IPC hỏng: giữ bản đang sửa, báo lỗi, lưu lại được', async () => {
      await page.locator('#kw-reply').fill('câu mới nhất')
      await smoke('fail', 'save', 'throw'); await saveButton.click()
      await page.locator('.kw-savebar').getByText('Không kết nối được máy chủ. Vui lòng thử lại.').waitFor()
      assert.equal(await page.locator('#kw-reply').inputValue(), 'câu mới nhất')
      await saveButton.click(); await toast('Đã lưu quy tắc của bot.')
      assert.equal((await one("SELECT reply_text FROM public.auto_keyword_bot_rules WHERE name='Hỏi giá' AND deleted_at IS NULL")).reply_text, 'câu mới nhất')
    })
    await test('tài khoản áp dụng: trạng thái bộ chạy, thêm (chuyển từ bot khác), sửa giây, chặn giây sai, tạm dừng, bỏ, lưu', async () => {
      const second = (await rpc('create', { name: 'Bot hai', isEnabled: false, accounts: [{ accountId: 152, channel: 'facebook_messenger', endpointKey: '', isEnabled: true }] })).data.bot.id
      await page.locator('.kw-tab').filter({ hasText: 'Tài khoản áp dụng' }).click()
      const row = name => page.locator('.kw-table tbody tr').filter({ hasText: name })
      await row('fb LD').getByText('Đang mở Messenger').waitFor()
      await smoke('states', { ready: true, enabled: true, items: [{ accountId: 135, channel: 'facebook_messenger', endpointKey: '', state: 'running', until: null }] })
      await row('fb LD').getByText('Đang chạy', { exact: true }).waitFor()
      for (const [state, text] of [['not_logged_in', 'Chưa đăng nhập Facebook'], ['checkpoint', 'Facebook yêu cầu xác minh tài khoản'], ['page_identity', 'Đang dùng Facebook dưới tên Page, bot không trả lời'], ['not_hearing', 'Không nghe được tin nhắn mới'], ['open_failed', 'Không mở được Messenger']]) {
        await smoke('states', { ready: true, enabled: true, items: [{ accountId: 135, channel: 'facebook_messenger', endpointKey: '', state, until: null }] }); await row('fb LD').getByText(text).waitFor()
      }
      await page.locator('.kw-tab').filter({ hasText: '1 · 1 cần xử lý' }).waitFor()
      await smoke('states', { ready: true, enabled: true, items: [{ accountId: 135, channel: 'facebook_messenger', endpointKey: '', state: 'running', until: null }] })
      await page.getByRole('button', { name: 'Thêm tài khoản' }).click()
      const dialog = page.getByRole('dialog', { name: 'Thêm tài khoản vào bot' }); await dialog.waitFor()
      assert.equal(await dialog.locator('.kw-pick').filter({ hasText: 'fb LD' }).count(), 0)
      await dialog.locator('.kw-pick').filter({ hasText: 'fb ba' }).click(); await dialog.getByText('fb ba chuyển từ bot “Bot hai”').waitFor()
      await shot('05-picker')
      await dialog.getByRole('button', { name: 'Thêm 1 tài khoản' }).click()
      await row('fb ba').getByText('Mới thêm, chưa lưu · chuyển từ “Bot hai”').waitFor()
      const wait = page.getByLabel('Thời gian khách ngừng nhắn của fb LD')
      await wait.fill('4'); await page.getByText('Thời gian khách ngừng nhắn của fb LD phải từ 5 tới 3.600 giây.').waitFor(); assert.equal(await saveButton.isDisabled(), true)
      await wait.fill('45'); await row('fb LD').getByText('~45 giây').waitFor()
      await row('fb ba').getByRole('switch').click()
      await shot('06-accounts')
      await saveButton.click(); await confirmText('Lưu', /fb ba chuyển từ bot “Bot hai”/); await toast('Đã lưu: thêm 1, chuyển 1 từ bot khác tài khoản.')
      assert.deepEqual((await db.query('SELECT account_id, is_enabled, wait_seconds FROM public.auto_keyword_bot_targets WHERE bot_id <> $1 ORDER BY account_id', [second])).rows,
        [{ account_id: 135, is_enabled: true, wait_seconds: 45 }, { account_id: 152, is_enabled: false, wait_seconds: 20 }])
      await row('fb ba').getByText('Tạm dừng').first().waitFor()
      await page.getByRole('button', { name: 'Bỏ fb ba khỏi bot' }).click(); await page.getByText('Khi lưu sẽ bỏ fb ba khỏi bot.').waitFor()
      await page.getByRole('button', { name: 'Bỏ fb LD khỏi bot' }).click(); await page.getByText('Bot cần ít nhất một tài khoản.').waitFor(); assert.equal(await saveButton.isDisabled(), true)
      await page.locator('.kw-savebar').getByRole('button', { name: 'Bỏ thay đổi' }).click(); await confirmText('Bỏ thay đổi'); assert.equal(await page.locator('.kw-table tbody tr').count(), 2)
      await page.getByLabel('Chọn fb ba').check(); await page.getByRole('toolbar').getByRole('button', { name: 'Bỏ khỏi bot' }).click()
      await saveButton.click(); await confirmText('Lưu', /Bỏ fb ba khỏi bot/); await toast('Đã lưu: bỏ 1 tài khoản.')
    })
    await test('danh sách tài khoản đổi ở nơi khác: báo, tải lại', async () => {
      const bot = (await one('SELECT bot_id FROM public.auto_keyword_bot_targets WHERE account_id = 135')).bot_id
      await rpc('save_accounts', { botId: bot, expected: ['135:facebook_messenger:'], accounts: [{ accountId: 135, channel: 'facebook_messenger', endpointKey: '', isEnabled: true, waitSeconds: 45 }, { accountId: 149, channel: 'facebook_messenger', endpointKey: '', isEnabled: true, waitSeconds: 20 }] })
      await page.getByLabel('Thời gian khách ngừng nhắn của fb LD').fill('50'); await saveButton.click()
      await page.getByText('Danh sách tài khoản của bot vừa thay đổi ở nơi khác.').waitFor()
      await page.locator('.kw-notice').getByRole('button', { name: 'Tải lại' }).click()
      await page.locator('.kw-table tbody tr').filter({ hasText: 'fb MH' }).waitFor()
      assert.equal(await page.getByLabel('Thời gian khách ngừng nhắn của fb LD').inputValue(), '45'); assert.equal(await page.locator('.kw-notice').count(), 0)
    })
    await test('Facebook hạn chế: hiện giờ chạy lại, "Chạy lại ngay" gỡ', async () => {
      await db.query("UPDATE public.auto_keyword_bot_targets SET paused_until = now() + interval '5 hours', pause_code = 'request_limit' WHERE account_id = 135")
      await page.getByRole('button', { name: 'Danh sách bot' }).click()
      await page.getByRole('button', { name: 'Bán hàng', exact: true }).click(); await page.locator('.kw-tab').filter({ hasText: 'Tài khoản áp dụng' }).click()
      const chip = page.locator('.kw-table .kw-chip').filter({ hasText: /Facebook hạn chế nhắn tin, chạy lại lúc \d\d:\d\d \d\d\/\d\d/ }); await chip.waitFor()
      await shot('07-restricted')
      await page.getByRole('button', { name: 'Chạy lại ngay' }).click(); await chip.waitFor({ state: 'detached' })
      assert.equal((await one('SELECT paused_until FROM public.auto_keyword_bot_targets WHERE account_id = 135')).paused_until, null)
    })
    const bot = (await one('SELECT bot_id FROM public.auto_keyword_bot_targets WHERE account_id = 135')).bot_id
    await test('nhật ký: tổng theo kết quả, lọc, tải thêm, khoảng ngày, chi tiết, lý do', async () => {
      const rule = (await one("SELECT id FROM public.auto_keyword_bot_rules WHERE name='Hỏi giá' AND deleted_at IS NULL")).id
      const insert = (n, status, reason, name, extra = {}) => db.query(`INSERT INTO public.auto_keyword_bot_runs (account_id, channel, endpoint_key, organization_id, staff_id, bot_id, bot_revision, rule_id, rule_name, question_key, conversation_key, customer_key, customer_name, question_text, matched_keywords, status, reason_code, steps, question_last_at, sent_at, created_at)
        SELECT 135, 'facebook_messenger', '', 1, 4, $1, 1, $2, $3, 'q' || $4 || '-' || g, 'c' || g, '9000' || g, $5, 'giá bao nhiêu ' || g, ARRAY['giá'], $6, $7, $8::jsonb, now() - make_interval(mins => g), $9, now() - make_interval(mins => g) FROM generate_series(1, $10) g`,
      [bot, extra.noRule ? null : rule, extra.noRule ? null : 'Hỏi giá', status + (reason ?? ''), name, status, reason, JSON.stringify(extra.steps ?? []), extra.sent ? new Date() : null, n])
      await insert(60, 'sent', null, 'Nguyễn Văn A', { sent: true, steps: [{ kind: 'text', status: 'sent', text: 'Dạ giá 100k' }, { kind: 'image', status: 'sent', fileName: 'b.png' }] })
      await insert(2, 'no_match', 'no_match', 'Khách B', { noRule: true }); await insert(3, 'skipped', 'staff_answered', 'Khách C'); await insert(1, 'expired', 'question_too_old', null)
      await insert(1, 'send_unknown', 'send_unknown', 'Khách D', { steps: [{ kind: 'text', status: 'unknown', text: 'x' }] }); await insert(1, 'send_failed', 'request_limit', 'Khách E'); await insert(1, 'partial', 'media_failed', 'Khách F', { sent: true })
      await page.locator('.kw-tab').filter({ hasText: 'Nhật ký chạy' }).click()
      const total = name => page.locator('.kw-total').filter({ hasText: name }).locator('strong')
      await page.locator('.kw-table tbody tr').first().waitFor()
      assert.deepEqual(await Promise.all(['Tất cả', 'Đã gửi', 'Không khớp', 'Không gửi', 'Lỗi', 'Đang xử lý'].map(n => total(n).innerText())), ['69', '61', '2', '4', '2', '0'])
      assert.equal(await page.locator('.kw-table tbody tr').count(), 50)
      await page.getByRole('button', { name: 'Tải thêm' }).click(); await page.waitForFunction(() => document.querySelectorAll('.kw-table tbody tr').length === 69)
      await shot('08-log')
      await page.locator('.kw-total').filter({ hasText: 'Lỗi' }).click(); await page.waitForFunction(() => document.querySelectorAll('.kw-table tbody tr').length === 2)
      const text = await page.locator('.kw-table').innerText(); assert.match(text, /Không rõ đã gửi hay chưa/); assert.match(text, /Bạn đã đạt giới hạn về số tin nhắn đang chờ/)
      await page.locator('.kw-total').filter({ hasText: 'Không gửi' }).click(); await page.waitForFunction(() => document.querySelectorAll('.kw-table tbody tr').length === 4)
      const skipped = await page.locator('.kw-table').innerText(); assert.match(skipped, /Nhân viên đã trả lời trước/); assert.match(skipped, /Câu hỏi đã quá cũ/)
      await page.locator('.kw-total').filter({ hasText: 'Tất cả' }).click(); await page.getByRole('button', { name: 'Tuỳ chọn' }).click()
      await page.locator('input[type=date]').first().fill('2020-01-01'); await page.getByText('Khoảng thời gian tối đa 90 ngày.').waitFor(); assert.equal(await page.getByRole('button', { name: 'Xem', exact: true }).isDisabled(), true)
      await page.getByRole('button', { name: 'Hôm nay' }).click(); await page.locator('.kw-table tbody tr').first().waitFor()
      await page.getByLabel('Lọc theo tài khoản').selectOption({ label: 'fb MH' }); await page.getByText('Chưa có lần chạy nào trong khoảng này với bộ lọc đang chọn.').waitFor()
      await page.getByLabel('Lọc theo tài khoản').selectOption('')
      await page.locator('.kw-total').filter({ hasText: 'Đã gửi' }).click(); await page.locator('.kw-table tbody tr').filter({ hasText: 'Nguyễn Văn A' }).first().click()
      const dialog = page.getByRole('dialog'); await dialog.getByText('Dạ giá 100k').waitFor(); await dialog.getByText('Ảnh b.png').waitFor()
      await shot('09-log-detail')
    })
    await test('loại trừ khách từ nhật ký; khối "Khách không trả lời" và "Trả lời lại"', async () => {
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('button', { name: 'Không trả lời khách này nữa' }).click(); await toast(/Bot sẽ không trả lời (Nguyễn Văn A|Khách F) nữa\./)
      await dialog.getByRole('button', { name: 'Không trả lời khách này nữa' }).waitFor({ state: 'detached' })
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' })
      await page.locator('.kw-tab').filter({ hasText: 'Tài khoản áp dụng' }).click()
      const block = page.getByLabel('Khách không trả lời'); await block.getByText('Khách không trả lời (1)').waitFor()
      await block.getByLabel('Tài khoản').selectOption({ label: 'fb MH' }); await block.getByText('Khách không trả lời (0)').waitFor()
      await block.getByLabel('Tài khoản').selectOption({ label: 'fb LD' }); await block.getByText('Khách không trả lời (1)').waitFor()
      await shot('10-exclusions')
      await block.getByRole('button', { name: 'Trả lời lại' }).click(); await toast(/Bot sẽ trả lời lại/); await block.getByText('Khách không trả lời (0)').waitFor()
      assert.equal((await one('SELECT count(*) n FROM public.auto_keyword_bot_exclusions')).n, 0)
    })
    await test('dừng ngay; danh sách: tìm theo tên tài khoản không dấu, bật / tắt, nhân bản, xoá', async () => {
      await page.getByRole('button', { name: 'Dừng bot ngay' }).click(); await confirmText('Dừng bot', /Dừng bot “Bán hàng” ngay\?/); await toast('Đã dừng bot.')
      await page.locator('.kw-header').getByText('Đã tắt', { exact: true }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Dừng bot ngay' }).isDisabled(), true)
      await page.getByRole('button', { name: 'Danh sách bot' }).click()
      const search = page.getByLabel('Tìm bot hoặc tài khoản')
      await search.fill('BAN HANG'); assert.equal(await page.locator('.kw-bot').count(), 1); await search.fill('fb ld'); await page.getByText('Có tài khoản khớp: fb LD').waitFor()
      await search.fill('không có'); await page.getByText('Không có bot hay tài khoản nào khớp “không có”.').waitFor(); await search.fill('')
      await page.getByRole('switch', { name: 'Bật bot Bán hàng' }).click(); await toast('Đã bật bot “Bán hàng”.'); assert.equal((await one('SELECT is_enabled e FROM public.auto_keyword_bots WHERE id = $1', [bot])).e, true)
      await shot('11-list')
      await page.getByRole('button', { name: 'Nhân bản bot Bán hàng' }).click(); await page.getByRole('radio', { name: /Sao chép từ bot khác/, checked: true }).waitFor()
      await page.getByRole('textbox', { name: 'Tên bot' }).fill('Bán hàng'); await page.locator('.kw-pick').filter({ hasText: 'fb ba' }).click(); await page.getByRole('button', { name: 'Tạo bot cho 1 tài khoản' }).click()
      await page.getByText('Đã có bot dùng tên này.').waitFor()
      await page.getByRole('textbox', { name: 'Tên bot' }).fill('Bản chép'); await page.getByRole('button', { name: 'Tạo bot cho 1 tài khoản' }).click(); await page.getByRole('heading', { name: 'Bản chép', level: 1 }).waitFor()
      assert.equal(await page.locator('.kw-rule-item').count(), 3); assert.equal(await page.locator('.kw-image').count(), 2)
      await page.getByRole('button', { name: 'Danh sách bot' }).click(); await page.getByRole('button', { name: 'Xoá bot Bản chép' }).click(); await confirmText('Giữ lại', /Nhật ký chạy vẫn được giữ/)
      await page.getByRole('button', { name: 'Xoá bot Bản chép' }).click(); await confirmText('Xoá bot'); await toast('Đã xoá bot “Bản chép”.')
      await page.getByRole('button', { name: 'Bản chép', exact: true }).waitFor({ state: 'detached' })
    })
    await test('bot có quy tắc bản cao hơn: báo cập nhật app, không cho sửa quy tắc / nhân bản / bật', async () => {
      await db.query("UPDATE public.auto_keyword_bot_rules SET format_version = 2 WHERE bot_id = $1 AND name = 'Xin dùng thử' AND deleted_at IS NULL", [bot])
      await rpc('set_enabled', { botId: bot, isEnabled: false })
      await page.evaluate(() => window.__go('campaigns')); await page.evaluate(() => window.__go('keyword-bot'))
      await page.getByRole('button', { name: 'Bán hàng', exact: true }).click(); await page.getByText('Cập nhật app để dùng bot này.').waitFor(); assert.equal(await page.locator('.kw-editor').count(), 0)
      await page.getByRole('button', { name: 'Danh sách bot' }).click(); await page.locator('.kw-bot').filter({ hasText: 'Bán hàng' }).getByText('Cập nhật app để dùng bot này.').waitFor()
      assert.equal(await page.getByRole('switch', { name: 'Bật bot Bán hàng' }).isDisabled(), true); assert.equal(await page.getByRole('button', { name: 'Nhân bản bot Bán hàng' }).isDisabled(), true)
      await db.query('UPDATE public.auto_keyword_bot_rules SET format_version = 1')
    })
    await test('chữ khách / tên có ký tự HTML không thành mã; tên rất dài không vỡ khung', async () => {
      await rpc('create', { name: '<img src=x onerror=alert(1)> ' + 'dài '.repeat(40), isEnabled: false, accounts: [{ accountId: 152, channel: 'facebook_messenger', endpointKey: '', isEnabled: true }] })
      await page.getByRole('button', { name: 'Bán hàng', exact: true }).click(); await page.getByRole('button', { name: 'Danh sách bot' }).click()
      await page.getByText('<img src=x').first().waitFor(); assert.equal(await page.locator('.kw-page img[src="x"]').count(), 0)
      assert.equal(await page.evaluate(() => { const n = document.querySelector('.kw-root'); return n.scrollWidth <= n.clientWidth }), true)
    })
    await test('đóng hộp / đổi trang khi đang tải: không lỗi; bấm lưu hai lần chỉ lưu một', async () => {
      await page.getByRole('button', { name: 'Bán hàng', exact: true }).click(); await page.locator('#kw-reply').waitFor()
      await smoke('delay', 500); await smoke('calls')
      await page.locator('#kw-reply').fill('hai lần'); await saveButton.dblclick({ force: true }).catch(() => {}); await toast('Đã lưu quy tắc của bot.')
      assert.equal((await smoke('calls')).filter(c => c === 'save').length, 1)
      await page.locator('.kw-tab').filter({ hasText: 'Nhật ký chạy' }).click(); await page.getByRole('button', { name: 'Danh sách bot' }).click(); await page.waitForTimeout(900)
      await smoke('delay', 0)
    })
    await test('giao diện tối + cửa sổ hẹp: không tràn ngang', async () => {
      for (const [dark, width] of [[true, 1280], [false, 900], [true, 760]]) {
        const next = await open(undefined, { dark, width }); const p = next.page
        await p.locator('.app-sidebar-nav-item').filter({ hasText: 'Bot từ khoá' }).click(); await p.getByRole('button', { name: 'Bán hàng', exact: true }).click(); await p.locator('.kw-editor').waitFor()
        assert.equal(await p.evaluate(() => { const n = document.querySelector('.kw-root'); return n.scrollWidth <= n.clientWidth + 1 }), true, `tràn ở ${width}`)
        if (shots) await p.screenshot({ path: join(shots, `kw-12-${dark ? 'dark' : 'light'}-${width}.png`) })
        assert.deepEqual(p.consoleErrors, []); await next.context.close()
      }
    })
    await test('TikTok (V782): nhãn nền tảng, câu mô tả, tạo bot cho tài khoản TikTok, câu trạng thái / lý do / lỗi theo kênh', async () => {
      await db.query(TIKTOK_FIXTURE)
      await db.query("INSERT INTO public.auto_elements (name, xpath, category, is_builtin) VALUES ('tiktok_captcha', '//x', 'tiktok', true)")
      await db.query(V782.up)
      await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"},\"tiktok_dm\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
      client = TIKTOK_CLIENT
      const next = await open(); const p = next.page
      const call = (method, ...args) => p.evaluate(([name, params]) => window.kwSmoke[name](...params), [method, args])
      await call('tiktok', true)
      await p.locator('.app-sidebar-nav-item').filter({ hasText: 'Bot từ khoá' }).click(); await p.getByRole('heading', { name: 'Bot từ khoá', level: 1 }).waitFor()
      assert.match(await p.locator('.kw-page').innerText(), /một hoặc nhiều tài khoản Facebook, TikTok;/)
      const side = p.getByLabel('Tài khoản chưa có bot')
      const tiktokRow = side.locator('.kw-row').filter({ hasText: 'TikTok thử 1' })
      assert.match(await tiktokRow.innerText(), /TikTok thử 1\s*TikTok/)
      // Tài khoản Facebook chưa có bot (các ca trên đã gán vài tài khoản) cũng có nhãn nền tảng.
      const freeFb = (await db.query("SELECT a.name FROM public.auto_accounts a WHERE a.staff_id = 4 AND lower(a.flatform_type) = 'facebook' AND NOT COALESCE(a.is_delete, false) AND NOT EXISTS (SELECT 1 FROM public.auto_keyword_bot_targets t WHERE t.account_id = a.id)")).rows.map(row => row.name)
      for (const name of freeFb) assert.match(await side.locator('.kw-row').filter({ hasText: name }).innerText(), new RegExp(name + '\\s*Facebook'))
      assert.doesNotMatch(await side.innerText(), /TikTok xoá|TikTok của 5/)
      await tiktokRow.getByRole('button', { name: 'Tạo bot' }).click()
      await p.getByRole('heading', { name: 'Tạo bot từ khoá' }).waitFor()
      assert.match(await p.locator('.kw-pick.selected').innerText(), /TikTok thử 1\s*TikTok/)
      await p.getByRole('textbox', { name: 'Tên bot' }).fill('Bot TikTok'); await p.getByRole('radio', { name: /Mẫu gợi ý/ }).click()
      await p.getByRole('button', { name: 'Tạo bot cho 1 tài khoản' }).click()
      await p.getByRole('heading', { name: 'Bot TikTok', level: 1 }).waitFor()
      assert.equal((await one("SELECT t.channel FROM public.auto_keyword_bot_targets t JOIN public.auto_keyword_bots b ON b.id = t.bot_id WHERE b.name = 'Bot TikTok'")).channel, 'tiktok_dm')
      const bot = await one("SELECT id FROM public.auto_keyword_bots WHERE name = 'Bot TikTok'")
      await db.query('UPDATE public.auto_keyword_bots SET is_enabled = true WHERE id = $1', [bot.id])
      await db.query("UPDATE public.auto_keyword_bot_rules SET is_enabled = true, reply_text = 'Dạ giá đây ạ' WHERE bot_id = $1", [bot.id])
      // Một lượt TikTok bị chặn trong nhật ký.
      const view = (await callRpc(db, 4, 'get', { botId: bot.id }, TIKTOK_CLIENT)).data
      const now = Date.now()
      const r = (await callRpc(db, 4, 'runner_reserve', { accountId: 14842, channel: 'tiktok_dm', endpointKey: '', botId: bot.id, botRevision: view.revision, ruleId: view.rules[0].id,
        questionKey: '7719047784254735873', conversationKey: '7040416799246484481', customerKey: '7040416799246484481', questionText: 'giá bao nhiêu', questionFirstAt: now - 30000,
        questionLastAt: now - 25000, matchedKeywords: ['giá'], runner: 'ui' }, TIKTOK_CLIENT)).data
      await callRpc(db, 4, 'runner_report', { runId: r.runId, claimToken: r.claimToken, status: 'send_failed', reasonCode: 'blocked_by_tiktok', customerName: 'KE77299', steps: [] }, TIKTOK_CLIENT)
      await p.getByRole('button', { name: 'Danh sách bot' }).click(); await p.getByRole('button', { name: 'Bot TikTok', exact: true }).click()
      await call('states', { ready: true, enabled: true, items: [{ accountId: 14842, channel: 'tiktok_dm', endpointKey: '', state: 'checkpoint', until: null }] })
      await p.locator('.kw-tab').filter({ hasText: 'Tài khoản áp dụng' }).click()
      await p.getByText('TikTok yêu cầu xác minh tài khoản').first().waitFor()
      assert.doesNotMatch(await p.locator('.kw-page').innerText(), /Facebook yêu cầu xác minh/)
      await p.locator('.kw-tab').filter({ hasText: 'Nhật ký chạy' }).click()
      await p.getByText('TikTok chặn tin này vì vi phạm Nguyên tắc Cộng đồng').first().waitFor()
      assert.equal(await p.locator('.kw-total').filter({ hasText: 'Lỗi' }).getAttribute('title'), 'TikTok báo lỗi hoặc chưa rõ đã gửi')
      if (shots) await p.screenshot({ path: join(shots, 'kw-13-tiktok-log.png') })
      assert.deepEqual(p.consoleErrors, []); assert.deepEqual(await call('errors'), [])
      await next.context.close()
    })
    await test('không có lỗi trong console', async () => {
      assert.deepEqual(await smoke('errors'), []); assert.deepEqual(page.consoleErrors, [])
    })
  } finally {
    await browser.close()
    await cluster.stop?.()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`\n${cases} đạt, ${failures.length} hỏng`)
  process.exit(failures.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
