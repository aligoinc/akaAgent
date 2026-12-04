// Kiểm cửa sổ ẩn tắt tiếng (FB_NEWSFEED_LAG_PLAN mục 2b): đóng gói background-page-mute-main.ts bằng esbuild (electron để ngoài),
// chạy bằng Electron của repo. Không chạm mạng ngoài.
// Chạy: node scripts/background-page-mute-smoke.cjs   (Linux không màn hình: xvfb-run -a …, ELECTRON_DISABLE_SANDBOX=1 nếu chạy bằng root)
// Đối chứng bản trước: node scripts/background-page-mute-smoke.cjs --ref <git ref>  (bản chưa tắt tiếng phải hỏng)
// Đo tiếng thật ra loa (Linux, PulseAudio đang chạy, có parec): BG_MUTE_RECORD=auto_null.monitor node …
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { build } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const MANAGER = 'src/main/v2/runtime/backgroundPageManager.ts'

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-bg-mute-'))
  const refIndex = process.argv.indexOf('--ref')
  const plugins = []
  if (refIndex > 0) {
    const ref = process.argv[refIndex + 1]
    const old = execFileSync('git', ['show', `${ref}:${MANAGER}`], { cwd: ROOT, encoding: 'utf8' })
    const oldPath = path.join(ROOT, path.dirname(MANAGER), '.bg-mute-ref.ts')
    plugins.push({
      name: 'ref-manager',
      setup(b) {
        b.onResolve({ filter: /backgroundPageManager$/ }, () => ({ path: oldPath, namespace: 'ref-manager' }))
        b.onLoad({ filter: /.*/, namespace: 'ref-manager' }, () => ({ contents: old, loader: 'ts', resolveDir: path.join(ROOT, path.dirname(MANAGER)) }))
      }
    })
  }
  const outfile = path.join(dir, 'main.cjs')
  await build({
    entryPoints: [path.join(__dirname, 'background-page-mute-main.ts')], outfile, bundle: true, platform: 'node', format: 'cjs',
    target: 'node20', external: ['electron'], logLevel: 'warning', plugins
  })
  const electron = require('electron')
  const args = process.env.ELECTRON_DISABLE_SANDBOX ? [outfile, '--no-sandbox'] : [outfile]
  const child = spawn(electron, args, { env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', chunk => { out += chunk; process.stdout.write(chunk) })
  const timer = setTimeout(() => { console.log('FAIL quá 2 phút, dừng Electron'); child.kill('SIGKILL') }, 120_000)
  const code = await new Promise(resolve => child.on('exit', resolve))
  clearTimeout(timer)
  fs.rmSync(dir, { recursive: true, force: true })
  if (code !== 0 || /^FAIL/m.test(out) || !/Tất cả nhóm kiểm tra đạt/.test(out)) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
