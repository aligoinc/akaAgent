// "Mức ưu tiên" (V807) trên Desktop: chạy màn thật (ui-smoke.tsx) trong jsdom, IPC giả. jsdom không tính bố cục nên chỉ kiểm
// nội dung, bấm chọn và lời gọi.
//   node scripts/run-priority/run-ui-jsdom-smoke.cjs
//   JSDOM_MODULE=<thư mục gói jsdom> nếu repo này chưa cài jsdom (mặc định tìm ../akaAgentWebApp/node_modules/jsdom).
const assert = require('node:assert/strict')
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')

function loadJsdom() {
  if (process.env.JSDOM_MODULE) return require(process.env.JSDOM_MODULE)
  try { return require('jsdom') } catch { /* tìm ở repo bên cạnh */ }
  for (let dir = __dirname; dir !== dirname(dir); dir = dirname(dir)) {
    const candidate = join(dir, 'akaAgentWebApp', 'node_modules', 'jsdom')
    if (existsSync(join(candidate, 'package.json'))) return require(candidate)
  }
  throw new Error('Không tìm thấy jsdom. Đặt JSDOM_MODULE=<đường dẫn tới node_modules/jsdom>.')
}

async function main() {
  const out = mkdtempSync(join(tmpdir(), 'akaagent-priority-ui-'))
  await build({ entryPoints: [join(__dirname, 'ui-smoke.tsx')], outdir: out, bundle: true, platform: 'browser', format: 'iife',
    jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/Priority.tsx"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.css': 'empty' },
    logLevel: 'error' })
  const { JSDOM, VirtualConsole } = loadJsdom()
  const pageErrors = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on('jsdomError', error => { if (!/Not implemented/.test(String(error?.message))) pageErrors.push(String(error?.message)) })
  const dom = new JSDOM('<!doctype html><html lang="vi"><body><div id="root"></div></body></html>',
    { runScripts: 'outside-only', pretendToBeVisual: true, url: 'file:///akaagent/smoke/index.html', virtualConsole })
  const w = dom.window
  class Observer { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  w.ResizeObserver = Observer
  w.IntersectionObserver = Observer
  w.matchMedia = query => ({ matches: false, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
  w.Element.prototype.scrollIntoView = () => {}
  w.Element.prototype.scrollTo = () => {}
  w.scrollTo = () => {}
  w.structuredClone = globalThis.structuredClone
  if (!w.crypto?.randomUUID) Object.defineProperty(w, 'crypto', { value: globalThis.crypto, configurable: true })
  w.eval(readFileSync(join(out, 'ui-smoke.js'), 'utf8'))
  const doc = w.document
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const waitFor = async (fn, label, timeout = 8000) => {
    const deadline = Date.now() + timeout
    for (;;) {
      const value = fn()
      if (value) return value
      if (Date.now() > deadline) throw new Error(`Hết giờ chờ: ${label}`)
      await sleep(25)
    }
  }
  await waitFor(() => w.prioritySmoke, 'trang dựng xong')
  const smoke = w.prioritySmoke
  let passed = 0
  let failed = 0
  const check = async (name, run) => {
    try { await run(); passed += 1; console.log(`PASS ${name}`) }
    catch (error) { failed += 1; console.log(`FAIL ${name}: ${String(error && error.stack || error).split('\n').slice(0, 3).join(' | ')}`) }
  }
  const meta = () => doc.getElementById('meta')?.textContent
  const group = () => Array.from(doc.querySelectorAll('[role="radiogroup"]')).find(item => {
    const label = doc.getElementById(item.getAttribute('aria-labelledby') || '')
    return label?.textContent === 'Mức ưu tiên'
  })
  const option = (root, text) => Array.from(root.querySelectorAll('label')).find(label => label.textContent.trim() === text)?.querySelector('input')
  const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }))

  await check('khung tài khoản đọc xong thì giữ được trạng thái bật và mức từng chiến dịch', async () => {
    smoke.state.priorityEnabled = true
    smoke.open('none')
    await waitFor(() => meta() === 'on|901:1,902:-1', `meta, đang là ${meta()}`)
    // Chờ khung tài khoản đọc xong mọi lượt (máy chủ giả luôn trả mức cũ, lượt đến sau sẽ ghi đè bản giữ như máy thật).
    let count = -1
    await waitFor(() => { const now = smoke.state.calls.filter(call => call.method === 'getAccountCampaignLoad').length; const stable = now === count; count = now; return stable }, 'lượt đọc lắng xuống')
    await sleep(300)
    smoke.setStored(901, 0)
    await waitFor(() => meta() === 'on|902:-1', `bỏ mức 901, đang là ${meta()}`)
    smoke.setStored(903, -1)
    await waitFor(() => meta() === 'on|902:-1,903:-1', `thêm mức 903, đang là ${meta()}`)
  })

  for (const kind of ['form', 'agent']) {
    await check(`${kind === 'form' ? 'form thường' : 'form Agent'}: có ô Mức ưu tiên, mặc định Bình thường, chọn Cao được`, async () => {
      smoke.state.priorityEnabled = true
      smoke.open(kind)
      const radios = await waitFor(group, 'ô Mức ưu tiên')
      assert.equal(option(radios, 'Bình thường').checked, true)
      click(option(radios, 'Cao'))
      await waitFor(() => option(group(), 'Cao')?.checked, 'chọn Cao')
      assert.equal(option(group(), 'Bình thường').checked, false)
      assert.match(doc.body.textContent, /chiến dịch ưu tiên cao chạy trước/)
      assert.match(doc.body.textContent, /dùng chung giới hạn mỗi ngày của nick/)
    })
  }

  await check('sửa chiến dịch đang ưu tiên thấp thì ô chọn sẵn Thấp', async () => {
    smoke.state.priorityEnabled = true
    smoke.open('formEdit', -1)
    const radios = await waitFor(group, 'ô Mức ưu tiên')
    assert.equal(option(radios, 'Thấp').checked, true)
  })

  await check('máy chủ chưa bật mức ưu tiên thì không có ô', async () => {
    smoke.state.priorityEnabled = false
    smoke.open('form')
    await waitFor(() => meta()?.startsWith('off'), `meta tắt, đang là ${meta()}`)
    await sleep(200)
    assert.equal(group(), undefined)
  })

  await check('chiến dịch SMS không có ô dù máy chủ bật', async () => {
    smoke.state.priorityEnabled = true
    smoke.open('formSms')
    await waitFor(() => meta()?.startsWith('on'), 'meta bật')
    await sleep(300)
    assert.equal(group(), undefined)
  })

  await check('dòng chiến dịch: nhãn Ưu tiên cao / thấp, Bình thường không có nhãn', async () => {
    smoke.open('row', 1)
    await waitFor(() => doc.querySelector('.run-priority-tag.is-high'), 'nhãn cao')
    assert.equal(doc.querySelector('.run-priority-tag').textContent, 'Ưu tiên cao')
    smoke.open('row', -1)
    await waitFor(() => doc.querySelector('.run-priority-tag.is-low')?.textContent === 'Ưu tiên thấp', 'nhãn thấp')
    smoke.open('row', 0)
    await waitFor(() => doc.querySelector('.campaign-row2'), 'dòng')
    assert.equal(doc.querySelector('.run-priority-tag'), null)
  })

  await check('hộp Đặt mức ưu tiên: không đổi thì Lưu chỉ đóng, đổi thì gọi lưu đúng mức', async () => {
    smoke.state.saves.length = 0
    smoke.state.closed = 0
    smoke.open('dialog', 1)
    const dialog = await waitFor(() => doc.querySelector('[role="dialog"].run-priority-dialog'), 'hộp')
    assert.equal(doc.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Đặt mức ưu tiên')
    const save = () => Array.from(dialog.querySelectorAll('button')).find(button => /^(Lưu|Đang lưu…)$/.test(button.textContent.trim()))
    click(save())
    assert.equal(smoke.state.closed, 1)
    assert.equal(smoke.state.saves.length, 0)
    click(option(dialog, 'Thấp'))
    await waitFor(() => option(dialog, 'Thấp').checked, 'chọn Thấp')
    click(save())
    await waitFor(() => smoke.state.saves.length === 1, 'gọi lưu')
    assert.equal(JSON.stringify([...smoke.state.saves]), '[-1]')
  })

  await check('không có lỗi trang', async () => {
    assert.deepEqual([...smoke.state.errors, ...pageErrors].filter(message => !/ResizeObserver|Not implemented/.test(message)), [])
  })

  rmSync(out, { recursive: true, force: true })
  console.log(`\n${passed} PASS, ${failed} FAIL`)
  dom.window.close()
  process.exit(failed ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
