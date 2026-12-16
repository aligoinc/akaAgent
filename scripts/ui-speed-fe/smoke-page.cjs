// Dựng một trang thử (esbuild + Chromium) cho các bài kiểm giao diện của phương án tốc độ.
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { join, basename } = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')

async function launch() {
  const executablePath = process.env.UI_SPEED_CHROMIUM
  try { return await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] }) }
  catch (error) { if (executablePath) throw error; return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }) }
}

/** Gọi `run({ page, pass, shot, pageErrors })` trên trang dựng từ `entry` (tên tệp trong thư mục này). */
async function withSmokePage(entry, viewport, run) {
  const name = basename(entry, '.tsx')
  const directory = mkdtempSync(join(tmpdir(), `akaagent-${name}-`))
  await build({ entryPoints: [join(__dirname, entry)], outdir: directory, bundle: true, platform: 'browser', format: 'iife',
    jsx: 'automatic', target: 'chrome120', define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl' }, logLevel: 'error' })
  writeFileSync(join(directory, 'index.html'), `<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="${name}.css"><style>body{padding-top:0!important}</style><body><div id="root"></div><script src="${name}.js"></script></body></html>`)
  const shots = process.env.UI_SPEED_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  const browser = await launch()
  let passed = 0
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: shots ? 2 : 1 })
    page.setDefaultTimeout(10000)
    const pageErrors = []
    page.on('pageerror', error => { pageErrors.push(error.message); console.error('pageerror', (error.stack || error.message).slice(0, 700)) })
    await page.route(/^https?:/, route => route.abort())
    await page.goto(pathToFileURL(join(directory, 'index.html')).href)
    await run({ page, pageErrors,
      pass: text => { passed++; console.log('PASS', text) },
      shot: async label => { if (shots) await page.screenshot({ path: join(shots, `${label}.png`) }) } })
  } catch (error) {
    const page = browser.contexts()[0]?.pages()[0]
    if (page) {
      console.error('Lỗi trang:', JSON.stringify(await page.evaluate(() => window.smoke?.state?.errors ?? window.smokeBootErrors ?? null).catch(() => null)))
      console.error('Chữ trên trang:', (await page.evaluate(() => document.body.innerText.slice(0, 1200)).catch(() => '')))
      if (shots) await page.screenshot({ path: join(shots, 'loi.png') }).catch(() => {})
    }
    throw error
  } finally {
    // Có lượt Playwright treo mãi ở bước đóng dù Chromium đã thoát và mọi ca đã xong (gặp 2 lần ngày 16/12/2026): chờ tối đa 10 giây.
    const closed = await Promise.race([browser.close().then(() => true), new Promise(resolve => setTimeout(resolve, 10_000, false))])
    if (!closed) setTimeout(() => process.exit(process.exitCode ?? 0), 500)
    rmSync(directory, { recursive: true, force: true })
  }
  console.log(`Đạt ${passed} nhóm`)
}
module.exports = { withSmokePage }
