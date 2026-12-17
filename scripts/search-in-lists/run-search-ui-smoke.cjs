// Ô tìm trong danh sách tài khoản và proxy (Desktop): bộ chọn tài khoản của form chiến dịch thường + form Agent, "Quản lý proxy",
// ô chọn proxy ở form sửa tài khoản. Dựng component thật bằng esbuild rồi mở bằng Chromium của Playwright, IPC giả, chặn mọi request http.
//   node scripts/search-in-lists/run-search-ui-smoke.cjs
//   SEARCH_UI_CHROMIUM=<đường dẫn Chrome> ...   # khi chưa cài Chromium của Playwright
//   SEARCH_UI_SHOTS=<thư mục> ...               # kiểm + chụp màn hình
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-search-ui-'))
  const shots = process.env.SEARCH_UI_SHOTS || ''
  if (shots) mkdirSync(shots, { recursive: true })
  await build({ entryPoints: [join(__dirname, 'search-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/Search.tsx"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="search-ui-smoke.css"><body><div id="root"></div><script src="search-ui-smoke.js"></script></body></html>')
  const chromiumPath = process.env.SEARCH_UI_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
  const browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath, args: ['--no-sandbox'] } : {})
  let passed = 0
  let failed = 0
  const check = async (name, run) => {
    try { await run(); passed += 1; console.log(`PASS ${name}`) }
    catch (error) { failed += 1; console.log(`FAIL ${name}: ${String(error && error.stack || error).split('\n').slice(0, 3).join(' | ')}`) }
  }
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })
    await context.route(/^https?:/, route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await page.waitForFunction(() => window.searchSmoke)
    await page.evaluate(() => document.body.classList.add('theme-light'))
    const open = (kind, options = {}) => page.evaluate(([k, o]) => window.searchSmoke.open(k, o), [kind, options])
    const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
    // Chỉ lấy các phần bài kiểm cần (danh sách lời gọi IPC có thể rất dài).
    const smokeState = () => page.evaluate(() => {
      const { created, alerts, updatedAccounts, updatedProxies, errors } = window.searchSmoke.state
      return JSON.parse(JSON.stringify({ created, alerts, updatedAccounts, updatedProxies, errors }))
    })

    // ---------- Bộ chọn tài khoản trong form chiến dịch (form thường và form Agent) ----------
    const trigger = page.locator('[role="button"][aria-haspopup="true"]').filter({ hasText: /Chọn tài khoản|Đã chọn|Hoa Đào/ }).first()
    const menu = page.locator('.account-select-menu').filter({ has: page.locator('.campaign-account-picker-wrap, .campaign-account-picker-scroll, .campaign-account-picker-empty') })
    const search = page.getByRole('searchbox', { name: 'Tìm tài khoản' })
    const rowNames = () => page.locator('.account-select-menu .campaign-account-picker-row .account-select-account-name').allInnerTexts()
    const checkbox = name => page.getByRole('checkbox', { name: `Chọn tài khoản ${name}`, exact: true })
    const selectAll = page.locator('[data-account-select-all]')
    const hiddenNote = page.locator('.campaign-account-picker-hidden-note')
    const typeSearch = async value => { await search.fill(value); await page.waitForTimeout(50) }
    const openMenu = async () => {
      if (await menu.count() === 0) await trigger.click()
      await menu.first().waitFor()
    }

    for (const kind of ['form', 'agent']) {
      const label = kind === 'form' ? 'form thường' : 'form Agent'
      await open(kind)
      await trigger.waitFor({ timeout: 15000 })

      await check(`${label}: từ 9 nick có ô "Tìm tài khoản", mở danh sách là con trỏ ở ô tìm`, async () => {
        await openMenu()
        await search.waitFor()
        assert.equal(await search.evaluate(node => node === document.activeElement), true, 'ô tìm chưa được chọn sẵn')
        assert.equal((await rowNames()).length, 12)
        // Menu thả xuống giữ chiều cao cũ, bảng cuộn bên dưới ô tìm, ô tìm nằm trọn trong menu.
        const menuBox = await menu.first().boundingBox()
        const searchBox = await search.boundingBox()
        assert.ok(searchBox.x >= menuBox.x - 0.5 && searchBox.x + searchBox.width <= menuBox.x + menuBox.width + 0.5, 'ô tìm tràn khỏi menu')
        assert.ok(menuBox.height <= 281, `menu cao hơn trước: ${menuBox.height}`)
        await shot(`${kind}-01-mo-danh-sach`)
      })

      await check(`${label}: tìm có dấu / không dấu, nhiều từ, khoảng trắng thừa, SĐT, email, nhóm, proxy`, async () => {
        await openMenu()
        await typeSearch('hoa dao')
        assert.deepEqual(await rowNames(), ['Hoa Đào'])
        await typeSearch('Hoa Đào')
        assert.deepEqual(await rowNames(), ['Hoa Đào'])
        await typeSearch('HOA   ĐÀO  ')
        assert.deepEqual(await rowNames(), ['Hoa Đào'])
        await typeSearch('   sài   gòn ')
        assert.deepEqual((await rowNames()).sort(), ['Bích Ngọc', 'Hoa Đào', 'Lan Anh', 'Văn Long'].sort())
        await typeSearch('nhom ha noi minh')
        assert.deepEqual(await rowNames(), ['Minh Tuấn'])
        await typeSearch('0912000333')
        assert.deepEqual(await rowNames(), ['Minh Tuấn'])
        await typeSearch('lan.anh@gmail')
        assert.deepEqual(await rowNames(), ['Lan Anh'])
        await typeSearch('singapore')
        assert.deepEqual(await rowNames(), ['Minh Tuấn'])
        await typeSearch('proxy viet nam')
        assert.deepEqual((await rowNames()).sort(), ['Hoa Đào', 'Phương Thảo'].sort())
        await typeSearch('ngọc  bích')
        assert.deepEqual(await rowNames(), ['Bích Ngọc'])
      })

      await check(`${label}: không tìm theo mật khẩu; không có kết quả thì có "Xoá tìm kiếm"`, async () => {
        await openMenu()
        await typeSearch('matkhau-bimat')
        await page.getByText('Không tìm thấy tài khoản nào khớp.').waitFor()
        assert.equal((await rowNames()).length, 0)
        assert.equal(await selectAll.count(), 0, 'không có nick đang hiện thì không có nút chọn')
        await shot(`${kind}-02-khong-ket-qua`)
        await page.getByRole('button', { name: 'Xoá tìm kiếm' }).click()
        assert.equal(await search.inputValue(), '')
        assert.equal(await search.evaluate(node => node === document.activeElement), true, 'Xoá tìm kiếm: con trỏ về ô tìm')
        assert.equal((await rowNames()).length, 12)
      })

      await check(`${label}: tích 3 nick, tìm cho khuất 2 thì vẫn giữ tích và hiện "Đã chọn 3, đang hiện 1"`, async () => {
        await openMenu()
        for (const name of ['Hoa Đào', 'Lan Anh', 'Minh Tuấn']) await checkbox(name).check()
        await typeSearch('hoa dao')
        await hiddenNote.waitFor()
        assert.equal(await hiddenNote.innerText(), 'Đã chọn 3, đang hiện 1')
        assert.equal(await checkbox('Hoa Đào').isChecked(), true)
        await shot(`${kind}-03-da-chon-dang-hien`)
        await typeSearch('')
        assert.equal(await hiddenNote.count(), 0)
        for (const name of ['Hoa Đào', 'Lan Anh', 'Minh Tuấn']) assert.equal(await checkbox(name).isChecked(), true, `${name} mất tích`)
      })

      await check(`${label}: "Chọn {M} nick đang hiện" / bỏ chọn chỉ áp cho nick đang hiện`, async () => {
        await openMenu()
        await typeSearch('ngoc')
        assert.deepEqual((await rowNames()).sort(), ['Bích Ngọc', 'Ngọc Ánh'].sort())
        assert.equal(await selectAll.innerText(), 'Chọn 2 nick đang hiện')
        await selectAll.click()
        assert.equal(await hiddenNote.innerText(), 'Đã chọn 5, đang hiện 2')
        assert.equal(await selectAll.innerText(), 'Bỏ chọn 2 nick đang hiện')
        await selectAll.click()
        assert.equal(await hiddenNote.innerText(), 'Đã chọn 3, đang hiện 2')
        await typeSearch('')
        const checked = []
        for (const name of ['Hoa Đào', 'Lan Anh', 'Minh Tuấn', 'Bích Ngọc', 'Ngọc Ánh']) checked.push(await checkbox(name).isChecked())
        assert.deepEqual(checked, [true, true, true, false, false], 'nick bị khuất phải giữ nguyên')
        assert.equal(await selectAll.innerText(), 'Chọn tất cả', 'không tìm thì nút về "Chọn tất cả"')
      })

      await check(`${label}: ô tích nhóm khi đang tìm chỉ áp cho nick đang hiện của nhóm`, async () => {
        await openMenu()
        await typeSearch('sài gòn')
        const group = page.getByRole('checkbox', { name: /nick đang hiện của nhóm Nhóm Sài Gòn/ })
        await group.check()
        assert.equal(await hiddenNote.count(), 1)
        await typeSearch('')
        for (const name of ['Văn Long', 'Bích Ngọc']) assert.equal(await checkbox(name).isChecked(), true, `${name} chưa được tích`)
        assert.equal(await checkbox('Minh Tuấn').isChecked(), true, 'nick nhóm khác bị đụng')
        await typeSearch('sài gòn')
        await group.uncheck()
        await typeSearch('')
        for (const name of ['Hoa Đào', 'Lan Anh', 'Văn Long', 'Bích Ngọc']) assert.equal(await checkbox(name).isChecked(), false, `${name} vẫn tích`)
        assert.equal(await checkbox('Minh Tuấn').isChecked(), true, 'nick nhóm khác bị bỏ tích')
        // Trả về 3 nick cho các ca sau.
        for (const name of ['Hoa Đào', 'Lan Anh']) await checkbox(name).check()
      })

      await check(`${label}: dùng bàn phím (Esc xoá chữ rồi đóng, Enter mở lại, Tab tới ô tích, Space tích)`, async () => {
        await openMenu()
        await typeSearch('quoc')
        await search.press('Escape')
        assert.equal(await search.inputValue(), '', 'Esc lần 1 xoá chữ tìm')
        await search.press('Escape')
        await menu.first().waitFor({ state: 'detached' })
        assert.equal(await trigger.evaluate(node => node === document.activeElement), true, 'Esc lần 2 đóng danh sách, con trỏ về ô chọn')
        await page.keyboard.press('Enter')
        await search.waitFor()
        await page.keyboard.type('quoc bao')
        assert.deepEqual(await rowNames(), ['Quốc Bảo'])
        await page.keyboard.press('Tab')
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Chọn 1 nick đang hiện của nhóm Nhóm Hà Nội')
        await page.keyboard.press('Tab')
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Chọn tài khoản Quốc Bảo')
        await page.keyboard.press('Space')
        assert.equal(await checkbox('Quốc Bảo').isChecked(), true)
        await page.keyboard.press('Space')
        assert.equal(await checkbox('Quốc Bảo').isChecked(), false)
      })

      await check(`${label}: đóng danh sách là xoá chữ tìm, nút về "Chọn tất cả" (áp cho mọi nick)`, async () => {
        await openMenu()
        await typeSearch('hoa')
        await trigger.click()
        await menu.first().waitFor({ state: 'detached' })
        assert.equal(await selectAll.innerText(), 'Chọn tất cả')
        assert.match(await trigger.innerText(), /Đã chọn 3 tài khoản/)
        await openMenu()
        assert.equal(await search.inputValue(), '')
        assert.equal((await rowNames()).length, 12)
      })

      if (kind === 'form') {
        await check(`${label}: lưu khi đang tìm che 2 nick vẫn tạo chiến dịch cho đủ 3 nick`, async () => {
          await openMenu()
          await typeSearch('hoa dao')
          assert.equal(await hiddenNote.innerText(), 'Đã chọn 3, đang hiện 1')
          const before = (await smokeState()).created.length
          const alertsBefore = (await smokeState()).alerts.length
          await page.getByPlaceholder('Nhập tên chiến dịch...').fill('Tìm kiếm 3 nick')
          await page.getByRole('button', { name: 'Lưu chiến dịch' }).click()
          await page.waitForFunction(([n, a]) => window.searchSmoke.state.created.length >= n + 3 || window.searchSmoke.state.alerts.length > a,
            [before, alertsBefore], { timeout: 15000 })
          await page.waitForTimeout(500)
          const after = await smokeState()
          const created = after.created.slice(before)
          assert.deepEqual(created.map(item => item.accountId).sort(), [101, 102, 103],
            `tạo ${created.length} chiến dịch, báo: ${after.alerts.slice(alertsBefore).map(a => a.message).join(' | ')}`)
        })
      }
    }

    await check('form thường: dưới 9 nick thì không có ô tìm, "Chọn tất cả" như cũ', async () => {
      await open('form', { accounts: 8 })
      await trigger.waitFor({ timeout: 15000 })
      await openMenu()
      assert.equal(await search.count(), 0)
      assert.equal((await rowNames()).length, 8)
      assert.equal(await selectAll.innerText(), 'Chọn tất cả')
      await selectAll.click()
      assert.match(await trigger.innerText(), /Đã chọn 8 tài khoản/)
      assert.equal(await selectAll.innerText(), 'Bỏ chọn tất cả')
    })

    await check('form thường: cửa sổ nhỏ nhất 1000x700, ô tìm và dòng "Đã chọn" không tràn', async () => {
      await page.setViewportSize({ width: 1000, height: 700 })
      await open('form')
      await trigger.waitFor({ timeout: 15000 })
      await openMenu()
      for (const name of ['Hoa Đào', 'Lan Anh', 'Minh Tuấn']) await checkbox(name).check()
      await typeSearch('hoa dao')
      await hiddenNote.waitFor()
      const menuBox = await menu.first().boundingBox()
      for (const locator of [search, hiddenNote]) {
        const box = await locator.boundingBox()
        assert.ok(box.x >= menuBox.x - 0.5 && box.x + box.width <= menuBox.x + menuBox.width + 0.5, 'tràn khỏi menu')
      }
      await shot('form-04-man-nho')
      await page.setViewportSize({ width: 1400, height: 1000 })
    })

    // ---------- Quản lý proxy ----------
    const proxySearch = page.getByRole('searchbox', { name: 'Tìm proxy theo tên, địa chỉ, ghi chú' })
    const proxyNames = () => page.locator('.proxy-list .proxy-list-item strong').allInnerTexts()
    const typeProxy = async value => { await proxySearch.fill(value); await page.waitForTimeout(50) }

    await check('Quản lý proxy: từ 9 proxy có ô tìm; tìm theo tên có / không dấu, địa chỉ, cổng, người thêm, ghi chú', async () => {
      await open('proxyManager')
      await page.locator('.proxy-manager-modal').waitFor()
      await proxySearch.waitFor()
      assert.equal((await proxyNames()).length, 13)
      await typeProxy('da nang')
      assert.deepEqual(await proxyNames(), ['Proxy Đà Nẵng'])
      await typeProxy('  HÀ   nội viettel ')
      assert.deepEqual(await proxyNames(), ['Proxy Hà Nội Viettel'])
      await typeProxy('10.0.2.12')
      assert.deepEqual(await proxyNames(), ['Proxy số 3'])
      await typeProxy('10.0.2.12:8002')
      assert.deepEqual(await proxyNames(), ['Proxy số 3'])
      await typeProxy('8005')
      assert.deepEqual(await proxyNames(), ['Proxy số 6'])
      await typeProxy('dong nghiep')
      assert.deepEqual((await proxyNames()).sort(), ['Proxy số 4', 'Proxy số 8'])
      await typeProxy('socks5')
      assert.deepEqual(await proxyNames(), ['Proxy số 3'])
      await typeProxy('thue thang 12')
      assert.deepEqual(await proxyNames(), ['Proxy số 5'])
      await shot('proxy-01-tim')
    })

    await check('Quản lý proxy: không tìm theo tên đăng nhập / mật khẩu proxy', async () => {
      for (const value of ['khachhang-dangnhap', 'matkhau-proxy-bimat', 'user1']) {
        await typeProxy(value)
        await page.getByText('Không tìm thấy proxy nào khớp.').waitFor()
        assert.equal((await proxyNames()).length, 0, value)
      }
      await page.getByRole('button', { name: 'Xoá tìm kiếm' }).click()
      assert.equal(await proxySearch.inputValue(), '')
      assert.equal(await proxySearch.evaluate(node => node === document.activeElement), true)
      assert.equal((await proxyNames()).length, 13)
    })

    await check('Quản lý proxy: đang sửa dở một proxy thì gõ tìm không mất nội dung đang sửa', async () => {
      await page.locator('.proxy-list-item').filter({ hasText: 'Proxy Hà Nội Viettel' }).click()
      const nameInput = page.locator('.proxy-form-grid .stepper-form-group').filter({ hasText: 'Tên proxy' }).locator('input')
      const hostInput = page.locator('.proxy-form-grid .stepper-form-group').filter({ hasText: 'Host' }).locator('input')
      await nameInput.waitFor()
      assert.equal(await nameInput.inputValue(), 'Proxy Hà Nội Viettel')
      await nameInput.fill('Đang sửa dở')
      await hostInput.fill('10.9.9.9')
      await typeProxy('socks5')
      assert.deepEqual(await proxyNames(), ['Proxy số 3'], 'proxy đang sửa bị lọc khuất')
      assert.equal(await nameInput.inputValue(), 'Đang sửa dở')
      assert.equal(await hostInput.inputValue(), '10.9.9.9')
      await page.getByText('Đang sửa proxy: Proxy Hà Nội Viettel').waitFor()
      await typeProxy('')
      assert.equal(await nameInput.inputValue(), 'Đang sửa dở')
      await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
      await page.waitForFunction(() => window.searchSmoke.state.updatedProxies.length > 0)
      const saved = (await smokeState()).updatedProxies.at(-1)
      assert.equal(saved.id, 1)
      assert.equal(saved.data.name, 'Đang sửa dở')
      assert.equal(saved.data.host, '10.9.9.9')
    })

    await check('Quản lý proxy: dưới 9 proxy thì không có ô tìm', async () => {
      await open('proxyManager', { proxies: 7 })
      await page.locator('.proxy-manager-modal').waitFor()
      assert.equal(await proxySearch.count(), 0)
      assert.equal((await proxyNames()).length, 8)
    })

    // ---------- Ô chọn proxy ở form sửa tài khoản ----------
    const proxyTrigger = page.locator('#account-form-proxy')
    const popover = page.locator('.proxy-search-select-popover')
    const selectSearch = popover.getByRole('combobox', { name: 'Tìm proxy theo tên, địa chỉ, ghi chú' })
    const option = name => popover.getByRole('option', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })
    const groupOptions = groupName => popover.getByRole('group', { name: groupName }).getByRole('option').allInnerTexts()
    const openEdit = async accountId => {
      await open('accountPanel', { editAccountId: accountId })
      await page.locator('.account-form-modal').waitFor()
      await proxyTrigger.waitFor()
    }
    const saveAccount = async () => {
      const before = (await smokeState()).updatedAccounts.length
      await page.getByRole('button', { name: 'Cập nhật', exact: true }).click()
      await page.waitForFunction(n => window.searchSmoke.state.updatedAccounts.length > n, before)
      return (await smokeState()).updatedAccounts.at(-1)
    }

    await check('Ô chọn proxy: proxy đang gắn đã tắt nằm ở "Cần lưu ý"; hai nhóm và "Không dùng proxy"', async () => {
      await openEdit(21)
      assert.match(await proxyTrigger.innerText(), /^Proxy cũ đã tắt \(http:\/\/172\.16\.0\.9:3128\) · đang tắt/)
      await proxyTrigger.click()
      await selectSearch.waitFor()
      assert.equal(await selectSearch.evaluate(node => node === document.activeElement), true, 'mở ô chọn là con trỏ ở ô tìm')
      assert.equal((await popover.getByRole('option').allInnerTexts())[0], 'Không dùng proxy')
      assert.equal((await groupOptions('Sẵn sàng dùng')).length, 12)
      const caution = await groupOptions('Cần lưu ý')
      assert.equal(caution.length, 1)
      assert.match(caution[0], /Proxy cũ đã tắt/)
      const box = await popover.boundingBox()
      assert.ok(box.y >= 0 && box.y + box.height <= 1000 && box.x >= 0 && box.x + box.width <= 1400, 'ô nổi tràn khỏi cửa sổ')
      await shot('proxy-select-01-mo')
    })

    await check('Ô chọn proxy: tìm theo tên / địa chỉ / người thêm / ghi chú, không theo tên đăng nhập / mật khẩu', async () => {
      await selectSearch.fill('viettel')
      assert.deepEqual((await groupOptions('Sẵn sàng dùng')).map(text => text.split('\n')[0]), ['Proxy Hà Nội Viettel'])
      await selectSearch.fill('172.16.0.9')
      assert.equal(await popover.getByRole('group', { name: 'Sẵn sàng dùng' }).count(), 0)
      assert.match((await groupOptions('Cần lưu ý'))[0], /Proxy cũ đã tắt/)
      await selectSearch.fill('đồng nghiệp')
      assert.deepEqual((await groupOptions('Sẵn sàng dùng')).map(text => text.split('\n')[0]).sort(), ['Proxy số 4', 'Proxy số 8'])
      await selectSearch.fill('thang 12')
      assert.deepEqual((await groupOptions('Sẵn sàng dùng')).map(text => text.split('\n')[0]), ['Proxy số 5'])
      for (const value of ['khachhang-dangnhap', 'matkhau-proxy-bimat']) {
        await selectSearch.fill(value)
        await popover.getByText('Không tìm thấy proxy nào khớp.').waitFor()
        assert.deepEqual(await popover.getByRole('option').allInnerTexts(), ['Không dùng proxy'], value)
      }
      await popover.getByRole('button', { name: 'Xoá tìm kiếm' }).click()
      assert.equal(await selectSearch.inputValue(), '')
    })

    await check('Ô chọn proxy: gõ tìm rồi Enter chọn proxy khớp; lưu gửi đúng mã proxy', async () => {
      await selectSearch.fill('da nang')
      await selectSearch.press('Enter')
      await popover.waitFor({ state: 'detached' })
      assert.match(await proxyTrigger.innerText(), /^Proxy Đà Nẵng \(http:\/\/10\.0\.1\.11:8001\)/)
      assert.equal(await proxyTrigger.evaluate(node => node === document.activeElement), true, 'chọn xong con trỏ về ô chọn')
      const saved = await saveAccount()
      assert.equal(saved.id, 21)
      assert.equal(saved.data.proxyId, 2)
    })

    await check('Ô chọn proxy: chọn "Không dùng proxy" lưu null', async () => {
      await openEdit(21)
      await proxyTrigger.click()
      await option('Không dùng proxy').click()
      await popover.waitFor({ state: 'detached' })
      assert.equal(await proxyTrigger.innerText(), 'Không dùng proxy')
      const saved = await saveAccount()
      assert.equal(saved.data.proxyId, null)
    })

    await check('Ô chọn proxy: chọn proxy nhóm "Cần lưu ý" (đã tắt) trả đúng mã', async () => {
      await openEdit(21)
      await proxyTrigger.click()
      await option('Proxy số 5').click()
      assert.match(await proxyTrigger.innerText(), /^Proxy số 5/)
      await proxyTrigger.click()
      await option('Proxy cũ đã tắt').click()
      assert.match(await proxyTrigger.innerText(), /^Proxy cũ đã tắt/)
      const saved = await saveAccount()
      assert.equal(saved.data.proxyId, 99)
    })

    await check('Ô chọn proxy: proxy không còn trong danh sách lấy tên từ tài khoản, giá trị giữ nguyên khi lưu', async () => {
      await openEdit(22)
      assert.match(await proxyTrigger.innerText(), /^Proxy không còn \(socks5:\/\/192\.168\.7\.7:1080\) · không còn trong danh sách/)
      await proxyTrigger.click()
      assert.match((await groupOptions('Cần lưu ý'))[0], /Proxy không còn/)
      await page.keyboard.press('Escape')
      await popover.waitFor({ state: 'detached' })
      assert.equal(await page.locator('.account-form-modal').count(), 1, 'Esc trong ô chọn không đóng form tài khoản')
      const saved = await saveAccount()
      assert.equal(saved.data.proxyId, 777)
    })

    await check('Ô chọn proxy: dùng bàn phím (mũi tên mở, mũi tên chọn, Enter); bấm ra ngoài đóng ô nổi', async () => {
      await openEdit(23)
      assert.equal(await proxyTrigger.innerText(), 'Không dùng proxy')
      await proxyTrigger.focus()
      await page.keyboard.press('ArrowDown')
      await selectSearch.waitFor()
      assert.equal(await popover.getByRole('group', { name: 'Cần lưu ý' }).count(), 0, 'không có proxy cần lưu ý')
      assert.equal(await popover.locator('.proxy-search-select-option.is-active').innerText(), 'Không dùng proxy')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      const active = (await popover.locator('.proxy-search-select-option.is-active').innerText()).split('\n')[0]
      assert.equal(active, 'Proxy Đà Nẵng')
      await page.keyboard.press('Enter')
      await popover.waitFor({ state: 'detached' })
      assert.match(await proxyTrigger.innerText(), /^Proxy Đà Nẵng/)
      await proxyTrigger.click()
      await selectSearch.waitFor()
      await page.locator('.account-form-modal .modal-title').click()
      await popover.waitFor({ state: 'detached' })
      assert.equal(await page.locator('.account-form-modal').count(), 1, 'bấm ra ngoài ô nổi không đóng form')
      const saved = await saveAccount()
      assert.equal(saved.data.proxyId, 2)
    })

    await check('Ô chọn proxy: màn nhỏ 1000x700, ô nổi nằm trong cửa sổ', async () => {
      await page.setViewportSize({ width: 1000, height: 700 })
      await openEdit(21)
      await proxyTrigger.scrollIntoViewIfNeeded()
      await proxyTrigger.click()
      await selectSearch.waitFor()
      const box = await popover.boundingBox()
      assert.ok(box.y >= 0 && box.y + box.height <= 700 && box.x >= 0 && box.x + box.width <= 1000, `ô nổi tràn: ${JSON.stringify(box)}`)
      await shot('proxy-select-02-man-nho')
      await page.keyboard.press('Escape')
      await page.setViewportSize({ width: 1400, height: 1000 })
    })

    const errors = (await smokeState()).errors
    await check('không có lỗi trên trang', async () => assert.deepEqual(errors, []))
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  if (failed > 0) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })
