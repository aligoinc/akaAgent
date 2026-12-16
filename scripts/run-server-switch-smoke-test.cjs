// Kiểm công tắc máy chủ Desktop: node scripts/run-server-switch-smoke-test.cjs
// Chạy trong thư mục tạm để dotenv không đọc .env của máy (SUPABASE_URL ở đó sẽ tắt công tắc).
const { mkdtempSync, rmSync } = require('fs')
const { tmpdir } = require('os')
const { join, resolve } = require('path')
const { spawnSync } = require('child_process')
const { buildSync } = require('esbuild')

const root = resolve(__dirname, '..')
const temporary = mkdtempSync(join(tmpdir(), 'aka-server-switch-smoke-'))
try {
  const output = join(temporary, 'smoke.cjs')
  buildSync({ entryPoints: [join(__dirname, 'server-switch-smoke-test.ts')], outfile: output,
    bundle: true, platform: 'node', format: 'cjs', target: 'node20', logLevel: 'warning' })
  const env = { ...process.env, SERVER_SWITCH_REPO: root }
  delete env.SUPABASE_URL
  const result = spawnSync(process.execPath, [output], { cwd: temporary, stdio: 'inherit', env })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally { rmSync(temporary, { recursive: true, force: true }) }
