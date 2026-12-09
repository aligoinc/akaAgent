// Chạy: node scripts/listing-post/page-open-unload-smoke.cjs (Electron của repo). Xem page-open-unload-smoke.main.ts.
const { build } = require('esbuild')
const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

;(async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'page-open-unload-')), 'main.js')
  await build({ entryPoints: [path.join(__dirname, 'page-open-unload-smoke.main.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out,
    external: ['electron'], logLevel: 'error' })
  const electron = require('electron')
  const text = execFileSync(electron, [out], { encoding: 'utf8', timeout: 120000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '' } })
  const line = text.split('\n').find(l => l.startsWith('RESULT '))
  const results = line ? JSON.parse(line.slice(7)) : []
  const ok = results.length === 6 && results.every(r => r === 'ok')
  console.log(`page-open-unload: ${results.filter(r => r === 'ok').length}/6 mở được trang mới${ok ? '' : ' ' + JSON.stringify(results)}`)
  process.exit(ok ? 0 : 1)
})().catch(e => { console.error(e.message); process.exit(1) })
