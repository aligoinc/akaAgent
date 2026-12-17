// Chọn data theo khoảng STT (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 4): các màn Desktop thật trong Chromium của Playwright
// với IPC giả lập, chặn mọi request http. Các ca kiểm ở range-ui-scenarios.ts (chạy ngay trong trang).
// Chạy: node scripts/range-selection/run-range-ui-smoke.cjs [màn ...]   (màn: panel group pages friends form; mặc định cả 5)
//   RANGE_UI_CHROMIUM=<đường dẫn Chrome> nếu Playwright chưa có Chromium (mặc định thử Google Chrome trên macOS);
//   RANGE_UI_SHOTS=<thư mục> để chụp màn hình sau mỗi màn.
// Máy không mở được Chromium (sandbox chặn): dùng run-range-jsdom-smoke.cjs, cùng các ca kiểm.
const { existsSync, mkdirSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')
const { buildRangeUi, VIEWS } = require('./build-range-ui.cjs')

const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const executablePath = process.env.RANGE_UI_CHROMIUM || (existsSync(MAC_CHROME) ? MAC_CHROME : undefined)
const shots = process.env.RANGE_UI_SHOTS

async function main() {
  const views = process.argv.slice(2).length ? process.argv.slice(2) : VIEWS
  const { directory, html } = await buildRangeUi()
  if (shots) mkdirSync(shots, { recursive: true })
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] })
  let passed = 0
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, timezoneId: 'Asia/Ho_Chi_Minh' })
    await context.route(/^https?:/, route => route.abort())
    for (const view of views) {
      const page = await context.newPage()
      page.setDefaultTimeout(60000)
      try {
        await page.goto(`${pathToFileURL(html).href}#${view}`)
        await page.waitForFunction(() => !!window.rangeSmoke?.run)
        const lines = await page.evaluate(() => window.rangeSmoke.run())
        for (const line of lines) console.log(`PASS ${line}`)
        passed += lines.length
        if (shots) await page.screenshot({ path: join(shots, `${view}.png`) })
      } catch (error) {
        if (shots) await page.screenshot({ path: join(shots, `${view}-loi.png`) }).catch(() => {})
        throw new Error(`[${view}] ${error.message}`)
      } finally {
        await page.close()
      }
    }
    console.log(`\n${passed} nhóm kiểm đạt`)
  } finally {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error.message || error); process.exitCode = 1 })
