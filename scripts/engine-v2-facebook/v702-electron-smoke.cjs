// V702 chạy thật trong Electron, không chạm Facebook: đóng gói v702-electron-main.ts bằng esbuild (electron để ngoài; helpers.element lấy XPath từ ảnh chụp
// production 01/12 thay cho DB), mở Electron của repo. Code block: bản đang chạy và V702 (scripts/build-v702-sql.cjs), đồng hồ thật (~1 phút).
// Chạy: node scripts/engine-v2-facebook/v702-electron-smoke.cjs   (Linux không màn hình: xvfb-run -a …, ELECTRON_DISABLE_SANDBOX=1 nếu chạy bằng root)
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { build } = require('esbuild')
const V = require('../build-v702-sql.cjs')

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-v702-electron-build-'))
  const outfile = path.join(dir, 'main.cjs')
  const data = path.join(dir, 'data.json')
  fs.writeFileSync(data, JSON.stringify({ old: V.OLD_CODE, now: V.NEW_CODE, elements: V.LIVE.elements }))
  await build({
    entryPoints: [path.join(__dirname, 'v702-electron-main.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node20',
    external: ['electron'], logLevel: 'warning',
    plugins: [{
      name: 'stub-elements',
      setup(b) {
        b.onResolve({ filter: /elementV2Repository$/ }, args => ({ path: args.path, namespace: 'stub-elements' }))
        b.onLoad({ filter: /.*/, namespace: 'stub-elements' }, () => ({
          loader: 'js',
          contents: `const data = JSON.parse(require('node:fs').readFileSync(process.env.V702_DATA, 'utf8'))
exports.resolveXpathByName = async name => { const x = data.elements[name]; if (!x) throw new Error('Phần tử chưa có trong ảnh chụp: ' + name); return x }`
        }))
      }
    }]
  })
  const child = spawn(require('electron'), process.env.ELECTRON_DISABLE_SANDBOX ? [outfile, '--no-sandbox'] : [outfile],
    { env: { ...process.env, V702_DATA: data, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', chunk => { out += chunk; process.stdout.write(chunk) })
  child.stderr.on('data', chunk => { const text = String(chunk); if (/FAIL|Error|lỗi/i.test(text)) process.stderr.write(text) })
  const timer = setTimeout(() => { console.log('FAIL quá 4 phút, dừng Electron'); child.kill('SIGKILL') }, 4 * 60_000)
  const code = await new Promise(resolve => child.on('exit', resolve))
  clearTimeout(timer)
  fs.rmSync(dir, { recursive: true, force: true })
  if (code !== 0 || /^FAIL/m.test(out) || !/kiểm tra đạt/.test(out)) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })
