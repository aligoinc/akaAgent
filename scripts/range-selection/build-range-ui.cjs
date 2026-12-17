// Dựng trang kiểm "chọn theo khoảng STT" (range-ui-smoke.tsx + range-ui-scenarios.ts) vào một thư mục tạm.
// Dùng chung cho run-range-ui-smoke.cjs (Chromium) và run-range-jsdom-smoke.cjs (jsdom).
const { mkdtempSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')

const VIEWS = ['panel', 'group', 'pages', 'friends', 'form']

async function buildRangeUi() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-range-ui-'))
  await build({ entryPoints: [join(__dirname, 'range-ui-smoke.tsx')], outdir: directory,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"./"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'error',
    plugins: [{ name: 'capture-excel', setup(build) {
      build.onResolve({ filter: /^xlsx$/ }, () => ({ path: 'xlsx', namespace: 'smoke' }))
      build.onLoad({ filter: /.*/, namespace: 'smoke' }, () => ({ contents: `
        export const read = () => ({});
        export const SSF = { format: () => '', parse_date_code: () => null };
        export const utils = { aoa_to_sheet: rows => rows, json_to_sheet: rows => rows,
          book_new: () => ({}), book_append_sheet: (book, rows) => { book.rows = rows } };
        export const writeFile = book => window.rangeSmoke.state.exports.push(book.rows);` }))
    } }] })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="range-ui-smoke.css"><body><div id="root"></div><script src="range-ui-smoke.js"></script></body></html>')
  return { directory, script: join(directory, 'range-ui-smoke.js'), html: join(directory, 'index.html') }
}

module.exports = { buildRangeUi, VIEWS }
