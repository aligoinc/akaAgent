// Form "Quản lý proxy": nút Tạo / Lưu ở chân form luôn bấm được dù cửa sổ app thấp (màn 1366x768, Windows phóng to 125-150%).
// Dựng form thật bằng esbuild rồi mở bằng Chromium của Playwright.
//   node scripts/run-proxy-manager-ui-smoke.cjs
//   PROXY_UI_SHOTS=<thư mục> ...                  # kiểm + chụp màn hình
//   PROXY_UI_CHROMIUM=<đường dẫn Chrome> ...      # khi chưa cài Chromium của Playwright
//   PROXY_UI_CSS=<global.css bản khác> ...        # kiểm bằng CSS của bản khác (đối chứng bản cũ phải hỏng)
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { chromium } = require('playwright')

// [rộng, cao, nhãn]. Cửa sổ app nhỏ nhất 1000x700 (src/main/index.ts); màn thấp hơn thì hệ điều hành ép nhỏ hơn nữa.
const SIZES = [
  [1400, 900, 'cửa sổ mặc định'],
  [1920, 1040, 'màn Full HD'],
  [1366, 720, 'màn 1366x768 / 150%'],
  [1000, 700, 'cửa sổ nhỏ nhất'],
  [1280, 600, 'màn thấp'],
  [1280, 480, 'màn rất thấp'],
  [700, 700, 'bố cục một cột']
]

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-proxy-ui-'))
  const shots = process.env.PROXY_UI_SHOTS || ''
  if (shots) mkdirSync(shots, { recursive: true })
  const cssOverride = process.env.PROXY_UI_CSS ? resolve(process.env.PROXY_UI_CSS) : ''
  await build({ entryPoints: [join(__dirname, 'proxy-manager-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/Proxy.tsx"' },
    plugins: cssOverride ? [{ name: 'css-override', setup(b) {
      b.onResolve({ filter: /styles\/global\.css$/ }, () => ({ path: cssOverride }))
    } }] : [],
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="proxy-manager-ui-smoke.css"><body><div id="root"></div><script src="proxy-manager-ui-smoke.js"></script></body></html>')
  const chromiumPath = process.env.PROXY_UI_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
  const browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath, args: ['--no-sandbox'] } : {})
  let passed = 0
  let failed = 0
  const check = async (name, run) => {
    try { await run(); passed += 1; console.log(`PASS ${name}`) }
    catch (error) { failed += 1; console.log(`FAIL ${name}: ${String(error.message).split('\n')[0]}`) }
  }
  try {
    for (const [width, height, label] of SIZES) {
      const context = await browser.newContext({ viewport: { width, height }, locale: 'vi-VN' })
      await context.route(/^https?:/, route => route.abort())
      const page = await context.newPage()
      page.setDefaultTimeout(4000)
      await page.goto(`file://${join(directory, 'index.html')}`)
      await page.waitForFunction(() => window.proxySmoke)
      await page.evaluate(() => document.body.classList.add('theme-light'))
      const size = `${width}x${height} (${label})`
      const modal = page.locator('.proxy-manager-modal')
      const footer = page.locator('.proxy-manager-modal > .modal-footer')
      await modal.waitFor()

      // Chân form nằm trọn trong form và trong cửa sổ.
      const assertFooterInside = async () => {
        const modalBox = await modal.boundingBox()
        const footerBox = await footer.boundingBox()
        assert.ok(modalBox.y >= 0 && modalBox.y + modalBox.height <= height, `form tràn khỏi cửa sổ: ${JSON.stringify(modalBox)}`)
        assert.ok(footerBox.y + footerBox.height <= modalBox.y + modalBox.height + 0.5,
          `chân form bị cắt ${Math.round(footerBox.y + footerBox.height - modalBox.y - modalBox.height)}px`)
      }
      // Bấm đúng tâm nút thì trúng nút đó, không bị phần khác che / cắt.
      const assertHit = async locator => {
        const hit = await locator.evaluate(node => {
          const box = node.getBoundingClientRect()
          const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          return Boolean(target && node.contains(target))
        })
        assert.equal(hit, true, 'nút bị che / cắt')
      }

      await check(`${size}: mở form tạo mới, nút "Tạo proxy" hiện đủ`, async () => {
        if (shots) await page.screenshot({ path: join(shots, `proxy-${width}x${height}-create.png`) })
        await assertFooterInside()
        await assertHit(page.getByRole('button', { name: 'Tạo proxy' }))
        await assertHit(page.getByRole('button', { name: 'Đóng' }).last())
      })

      // Phần tử nằm trọn trong vùng nhìn thấy của thân form (không bị cuộn khuất).
      const assertInView = async locator => {
        const ratio = await locator.evaluate(node => new Promise(done => {
          new IntersectionObserver(entries => done(entries[0].intersectionRatio)).observe(node)
        }))
        assert.ok(ratio > 0.95, `chỉ thấy ${Math.round(ratio * 100)}%`)
      }

      await check(`${size}: lưu lỗi thì câu lỗi tự vào tầm nhìn`, async () => {
        const box = await page.getByRole('button', { name: 'Tạo proxy' }).boundingBox()
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        const message = page.locator('.proxy-editor .account-info-error')
        await message.waitFor()
        await assertInView(message)
        if (shots) await page.screenshot({ path: join(shots, `proxy-${width}x${height}-error.png`) })
        await assertFooterInside()
      })

      await check(`${size}: cuộn tới "Test proxy" rồi tạo được proxy`, async () => {
        await page.locator('.proxy-import-row input').fill('1.2.3.4:8080:user:pass')
        await page.getByRole('button', { name: 'Nhập', exact: true }).click()
        const test = page.getByRole('button', { name: 'Test proxy' })
        await test.scrollIntoViewIfNeeded()
        await assertHit(test)
        await test.click()
        await page.locator('.proxy-test-result').waitFor()
        await assertInView(page.locator('.proxy-test-result'))
        await assertFooterInside()
        if (shots) await page.screenshot({ path: join(shots, `proxy-${width}x${height}-tested.png`) })
        // Bấm bằng toạ độ như người dùng: page.click tự cuộn khung nên không thấy được lỗi chân form bị cắt.
        const save = page.getByRole('button', { name: 'Tạo proxy' })
        await assertHit(save)
        const box = await save.boundingBox()
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await page.waitForFunction(() => window.proxySmoke.created.length === 1)
        assert.deepEqual(await page.evaluate(() => window.proxySmoke.created[0]),
          { name: '1.2.3.4:8080', protocol: 'http', host: '1.2.3.4', port: 8080, username: 'user', password: 'pass' })
      })

      await check(`${size}: 60 proxy + đang sửa: danh sách cuộn riêng, nút "Lưu thay đổi" hiện đủ`, async () => {
        await page.evaluate(() => window.proxySmoke.setProxyCount(60))
        const items = page.locator('.proxy-list-item')
        await page.waitForFunction(() => document.querySelectorAll('.proxy-list-item').length === 60)
        await items.nth(59).scrollIntoViewIfNeeded()
        await assertHit(items.nth(59))
        await assertFooterInside()
        await items.nth(0).scrollIntoViewIfNeeded()
        await items.nth(0).click()
        await page.getByText('Đang sửa proxy: Proxy 1').waitFor()
        await assertFooterInside()
        await assertHit(page.getByRole('button', { name: 'Lưu thay đổi' }))
        const last = page.getByRole('button', { name: 'Test proxy' })
        await last.scrollIntoViewIfNeeded()
        await assertHit(last)
        if (shots) await page.screenshot({ path: join(shots, `proxy-${width}x${height}-edit.png`) })
      })

      await check(`${size}: proxy của đồng nghiệp: câu giải thích không đẩy nút khỏi form`, async () => {
        await page.locator('.proxy-list-item').nth(1).scrollIntoViewIfNeeded()
        await page.locator('.proxy-list-item').nth(1).click()
        await page.getByText('Proxy do đồng nghiệp thêm: Proxy 2').waitFor()
        await assertFooterInside()
      })

      assert.deepEqual(await page.evaluate(() => window.proxySmoke.errors), [])
      await context.close()
    }
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`${passed} đạt, ${failed} hỏng`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
