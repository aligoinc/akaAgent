// Build the fuzz bundles (core + Desktop fixture + Web fixture + Electron real-form fixture) into a temp directory.
const { writeFileSync, existsSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { build } = require('esbuild')

const loader = { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.gif': 'dataurl' }
const common = { bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120', loader, logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"development"' } }

function html(dir, name, css) {
  writeFileSync(join(dir, `${name}.html`), `<!doctype html><html lang="vi"><meta charset="utf-8">${css ? `<link rel="stylesheet" href="${name}.css">` : ''}` +
    `<body><div id="root"></div><script src="core.js"></script><script src="${name}.js"></script></body></html>`)
}

async function buildAll(dir, { webRepo, electron = false } = {}) {
  await build({ ...common, entryPoints: { core: join(__dirname, 'fixture-core.js') }, outdir: dir })
  await build({ ...common, entryPoints: { desktop: join(__dirname, 'desktop-fixture.tsx') }, outdir: dir })
  html(dir, 'desktop', true)
  if (electron) {
    await build({ ...common, entryPoints: { electron: join(__dirname, 'electron-fixture.tsx') }, outdir: dir })
    html(dir, 'electron', true)
  }
  if (webRepo) {
    const web = resolve(webRepo)
    const fixture = join(web, 'scripts/campaign-history-ui-fuzz/web-fixture.tsx')
    if (!existsSync(fixture)) throw new Error(`Web fixture not found: ${fixture}`)
    const alias = {
      name: 'webapp-alias',
      setup(b) {
        b.onResolve({ filter: /^@aka-agent\/control-api$/ }, () => ({ path: join(web, 'packages/control-api/src/index.ts') }))
        b.onResolve({ filter: /^@aka-agent\/campaign-core(\/.*)?$/ }, args => {
          const sub = args.path.replace(/^@aka-agent\/campaign-core\/?/, '')
          return { path: join(web, 'packages/campaign-core/src', sub ? `${sub}.ts` : 'index.ts') }
        })
        b.onResolve({ filter: /\/api\/controlApi$/ }, () => ({ path: join(web, 'scripts/campaign-history-ui-fuzz/controlApi-stub.ts') }))
      },
    }
    await build({ ...common, entryPoints: { web: fixture }, outdir: dir, plugins: [alias], define: { ...common.define, 'import.meta.env': '{}' } })
    html(dir, 'web', existsSync(join(dir, 'web.css')))
  }
}

module.exports = { buildAll }
