// V703 chạy thật trong Electron, không chạm Facebook: đóng gói v703-electron-main.ts bằng esbuild (electron để ngoài; helpers.element đổi tên phần tử
// ra XPath bằng ảnh chụp production 01/12 + hai element V703 thay cho DB), mở Electron của repo, in kết quả. Giờ thật, mất hơn 5 phút.
// Chạy: node scripts/engine-v2-facebook/v703-electron-smoke.cjs   (Linux không màn hình: xvfb-run -a …, ELECTRON_DISABLE_SANDBOX=1 nếu chạy bằng root)
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { build } = require('esbuild')
const V = require('../build-v703-sql.cjs')

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-v703-electron-build-'))
  const outfile = path.join(dir, 'main.cjs')
  const codesFile = path.join(dir, 'codes.json')
  const elementsFile = path.join(dir, 'elements.json')
  fs.writeFileSync(codesFile, JSON.stringify({ old: V.LIVE.block.code, new: V.NEW_CODE }))
  fs.writeFileSync(elementsFile, JSON.stringify(Object.fromEntries([...V.LIVE.elements, ...V.ELEMENTS].map(e => [e.name, e.xpath]))))
  await build({
    entryPoints: [path.join(__dirname, 'v703-electron-main.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node20',
    external: ['electron'], logLevel: 'warning',
    plugins: [{
      name: 'stub-elements',
      setup(b) {
        b.onResolve({ filter: /elementV2Repository$/ }, args => ({ path: args.path, namespace: 'stub-elements' }))
        b.onLoad({ filter: /.*/, namespace: 'stub-elements' }, () => ({
          loader: 'js',
          contents: `const elements = JSON.parse(require('node:fs').readFileSync(process.env.V703_ELECTRON_ELEMENTS, 'utf8'))
exports.resolveXpathByName = async name => { const x = elements[name]; if (!x) throw new Error('Phần tử chưa có trong ảnh chụp: ' + name); return x }`
        }))
      }
    }]
  })
  const electron = require('electron')
  const env = { ...process.env, V703_ELECTRON_CODES: codesFile, V703_ELECTRON_ELEMENTS: elementsFile, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' }
  const args = process.env.ELECTRON_DISABLE_SANDBOX ? [outfile, '--no-sandbox'] : [outfile]
  const child = spawn(electron, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', chunk => { out += chunk; process.stdout.write(chunk) })
  child.stderr.on('data', chunk => { const text = String(chunk); if (/FAIL|Error|lỗi/i.test(text)) process.stderr.write(text) })
  const timer = setTimeout(() => { console.log('FAIL quá 8 phút, dừng Electron'); child.kill('SIGKILL') }, 8 * 60_000)
  const code = await new Promise(resolve => child.on('exit', resolve))
  clearTimeout(timer)
  fs.rmSync(dir, { recursive: true, force: true })
  if (code !== 0 || /^FAIL/m.test(out) || !/kiểm tra đạt/.test(out)) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
