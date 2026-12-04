// Bài kiểm giao diện: nút Tên / Họ / Tên đệm ở trang Mẫu nội dung Desktop chỉ có ở kênh gửi tới từng người
// (Tin nhắn Zalo, SMS, Tin nhắn Facebook); đăng bài / comment Facebook chỉ có Tên khách.
// Chạy: CONTENT_TEMPLATE_UI_CHROMIUM=/opt/pw-browsers/chromium node scripts/name-personalization/run-content-template-tokens-ui-smoke.cjs
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { chromium } = require('playwright')

const NAME_PARTS = ['#{FIRST_NAME}', '#{LAST_NAME}', '#{MIDDLE_NAME}']
const CASES = [
  { label: 'Tin nhắn Zalo', nameParts: true },
  { label: 'SMS', nameParts: true },
  { label: 'Tin nhắn Facebook', nameParts: true },
  { label: 'Đăng bài Facebook', nameParts: false },
  { label: 'Comment Facebook', nameParts: false },
]

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-template-tokens-'))
  let browser
  let passed = 0
  try {
    await build({ entryPoints: [join(__dirname, 'content-template-tokens-ui-smoke.tsx')], outdir: directory,
      bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
      define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/x.tsx"' },
      loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning' })
    writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="content-template-tokens-ui-smoke.css"><body><div id="root"></div><script src="content-template-tokens-ui-smoke.js"></script></body></html>')
    browser = await chromium.launch(process.env.CONTENT_TEMPLATE_UI_CHROMIUM ? { executablePath: process.env.CONTENT_TEMPLATE_UI_CHROMIUM } : { channel: 'chrome' })
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
    page.setDefaultTimeout(8000)
    await page.route(/^https?:/, route => route.abort())
    await page.goto(`file://${join(directory, 'index.html')}`)
    await page.getByRole('button', { name: 'Sửa mẫu' }).first().click()
    const rail = page.locator('.ctw-channel-rail')
    for (const testCase of CASES) {
      await rail.locator('.ctw-channel-rail-item').filter({ has: page.getByText(testCase.label, { exact: true }) }).click()
      await page.locator('.ctw-channel-editor-heading h2', { hasText: testCase.label }).waitFor()
      const panel = page.locator('.ctw-personalization-panel')
      await panel.getByTitle('Chèn #{FULL_NAME}', { exact: true }).waitFor()
      const counts = []
      for (const token of NAME_PARTS) counts.push(await panel.getByTitle(`Chèn ${token}`, { exact: true }).count())
      assert.deepEqual(counts, testCase.nameParts ? [1, 1, 1] : [0, 0, 0], `${testCase.label}: nút Tên / Họ / Tên đệm`)
      if (testCase.nameParts) {
        for (const token of NAME_PARTS) await panel.getByTitle(`Chèn ${token}`, { exact: true }).click()
        const box = page.locator('.ctw-composer-main textarea').first()
        const value = await box.inputValue()
        assert.ok(NAME_PARTS.every(token => value.includes(token)), `${testCase.label}: chèn vào biến thể, được "${value}"`)
      }
      passed += 1
      console.log(`PASS ${testCase.label}: ${testCase.nameParts ? 'có Tên / Họ / Tên đệm, chèn vào biến thể' : 'chỉ Tên khách'}`)
    }
    assert.deepEqual(await page.evaluate(() => window.tokenUi.state.errors), [])
    console.log(`Content template tokens UI smoke: ${passed}/${CASES.length} đạt`)
  } finally {
    if (browser) await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exit(1) })
