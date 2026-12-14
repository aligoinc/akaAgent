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

// Mutants for selfcheck.cjs (CHD_FUZZ_MUTANT=<name>): in-memory replacement at bundle time, no source file is touched.
// A mutant whose pattern is not found throws, so a refactor cannot silently turn the selfcheck into a no-op.
const MUTANTS = {
  desktop_stuck_page: { file: /components\/CampaignHistoryData\/CampaignHistoryDataModal\.tsx$/, from: "        setSlot('page', IDLE)\n        if (res.data.mode !== 'page') return\n        setRows(res.data.rows)", to: "        if (res.data.mode !== 'page') return\n        setRows(res.data.rows)" },
  desktop_stuck_summary: { file: /components\/CampaignHistoryData\/CampaignHistoryDataModal\.tsx$/, from: "        setSlot('summary', IDLE)\n", to: "" },
  web_stuck_read: { file: /features\/campaignHistory\/CampaignHistoryDataModal\.tsx$/, from: "if (!controller.signal.aborted) setState({ key, data, loading: false })", to: "if (!controller.signal.aborted) setState({ key, data, loading: true })" },
  no_clamp: { file: /campaignHistoryData\.ts$/, from: "  return Math.min(max, Number(digits))\n", to: "  return Number(digits)\n" },
}
const mutantHits = new Map()
const mutantPlugin = name => ({ name: 'mutant', setup(b) {
  const m = MUTANTS[name]
  if (!m) throw new Error('unknown mutant ' + name)
  b.onLoad({ filter: m.file }, args => {
    const src = require('node:fs').readFileSync(args.path, 'utf8')
    if (!src.includes(m.from)) throw new Error('mutant ' + name + ': pattern not found in ' + args.path)
    mutantHits.set(name, (mutantHits.get(name) || 0) + 1)
    return { contents: src.replace(m.from, m.to), loader: args.path.endsWith('.tsx') ? 'tsx' : 'ts' }
  })
} })
async function buildAll(dir, { webRepo, electron = false } = {}) {
  const mutant = process.env.CHD_FUZZ_MUTANT ? [mutantPlugin(process.env.CHD_FUZZ_MUTANT)] : []
  await build({ ...common, entryPoints: { core: join(__dirname, 'fixture-core.js') }, outdir: dir })
  await build({ ...common, entryPoints: { desktop: join(__dirname, 'desktop-fixture.tsx') }, outdir: dir, plugins: mutant })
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
    await build({ ...common, entryPoints: { web: fixture }, outdir: dir, plugins: [alias, ...mutant], define: { ...common.define, 'import.meta.env': '{}' } })
    html(dir, 'web', existsSync(join(dir, 'web.css')))
  }
  if (process.env.CHD_FUZZ_MUTANT && !mutantHits.get(process.env.CHD_FUZZ_MUTANT)) throw new Error(`mutant ${process.env.CHD_FUZZ_MUTANT}: no file matched`)
}

module.exports = { buildAll, MUTANTS }
