// Nick trống / nick trùng trên Desktop: chạy màn thật (ui-smoke.tsx) trong jsdom, IPC giả. jsdom không tính bố cục nên chỉ kiểm
// nội dung, lọc, bấm nút và lời gọi IPC.
//   node scripts/account-campaign-load/run-ui-jsdom-smoke.cjs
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
  const out = mkdtempSync(join(tmpdir(), 'akaagent-load-ui-'))
  await build({ entryPoints: [join(__dirname, 'ui-smoke.tsx')], outdir: out, bundle: true, platform: 'browser', format: 'iife',
    jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/Load.tsx"' },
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
  const text = () => doc.body.textContent || ''
  const buttonByText = pattern => Array.from(doc.querySelectorAll('button')).find(button => pattern.test(button.textContent || ''))
  const setSelect = (select, value) => {
    const setter = Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value').set
    setter.call(select, value)
    select.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  await waitFor(() => w.loadSmoke, 'trang dựng xong')
  const smoke = w.loadSmoke
  let passed = 0
  let failed = 0
  const check = async (name, run) => {
    try { await run(); passed += 1; console.log(`PASS ${name}`) }
    catch (error) { failed += 1; console.log(`FAIL ${name}: ${String(error && error.stack || error).split('\n').slice(0, 3).join(' | ')}`) }
  }
  const loadCalls = () => smoke.state.calls.filter(call => call.method === 'getAccountCampaignLoad')

  await check('khung tài khoản: nhãn 4 tình trạng, nick chưa đăng nhập không ghi "Chưa có chiến dịch"', async () => {
    smoke.open('accountPanel')
    await waitFor(() => doc.querySelector('.account-card-load'), 'nhãn trên thẻ nick')
    const card = name => Array.from(doc.querySelectorAll('.account-card')).find(item => item.querySelector('.account-card-name-text')?.textContent === name)
    assert.match(card('Hoa Đào').textContent, /Chưa có chiến dịch/)
    assert.doesNotMatch(card('Minh Tuấn').textContent, /Chưa có chiến dịch/)
    assert.match(card('Quốc Bảo').textContent, /2 chiến dịch tạm dừng/)
    assert.match(card('Thu Trang').textContent, /Chờ kỳ sau/)
    assert.match(card('Đức Huy').textContent, /1 chiến dịch/)
    assert.match(card('Lan Anh').textContent, /Trùng 2 chiến dịch/)
    assert.equal(loadCalls().length, 1)
    assert.deepEqual(JSON.parse(JSON.stringify(loadCalls()[0].args[0])), { accountIds: [101, 102, 103, 104, 105, 106], excludeCampaignId: null })
  })

  await check('khung tài khoản: bấm "Trùng 2 chiến dịch" hiện danh sách, không mở thẻ nick', async () => {
    const overlap = Array.from(doc.querySelectorAll('.account-load-overlap')).find(button => /Trùng 2/.test(button.textContent))
    overlap.click()
    const popover = await waitFor(() => doc.querySelector('.account-load-popover'), 'danh sách chiến dịch')
    assert.match(popover.textContent, /Huỷ lời mời tháng 12/)
    assert.match(popover.textContent, /Huỷ lời mời cũ/)
    overlap.click()
    await waitFor(() => !doc.querySelector('.account-load-popover'), 'đóng danh sách')
  })

  await check('khung tài khoản: lọc "Chưa có chiến dịch" và "Đang trùng chiến dịch"', async () => {
    buttonByText(/^Lọc/).click()
    const select = await waitFor(() => Array.from(doc.querySelectorAll('label')).find(label => label.querySelector('span')?.textContent === 'Chiến dịch')?.querySelector('select'), 'ô lọc Chiến dịch')
    assert.match(select.textContent, /Chưa có chiến dịch \(1\)/)
    assert.match(select.textContent, /Đang trùng chiến dịch \(1\)/)
    setSelect(select, 'free')
    await waitFor(() => doc.querySelectorAll('.account-card').length === 1, 'còn 1 nick')
    assert.equal(doc.querySelector('.account-card-name-text').textContent, 'Hoa Đào')
    setSelect(select, 'overlap')
    await waitFor(() => doc.querySelectorAll('.account-card').length === 1 && doc.querySelector('.account-card-name-text').textContent === 'Lan Anh', 'chỉ còn nick trùng')
    buttonByText(/^Xoá lọc|^Bỏ lọc/).click()
    await waitFor(() => doc.querySelectorAll('.account-card').length === 6, 'đủ 6 nick sau khi xoá lọc')
  })

  await check('khung tài khoản: IPC lỗi thì không có nhãn, không có ô lọc Chiến dịch', async () => {
    smoke.open('accountPanel', 'fail')
    await waitFor(() => loadCalls().length === 1, 'đã gọi IPC')
    await sleep(150)
    assert.equal(doc.querySelectorAll('.account-card-load').length, 0)
    assert.doesNotMatch(text(), /Chưa có chiến dịch/)
  })

  for (const kind of ['form', 'agent']) {
    const label = kind === 'form' ? 'form thường' : 'form Agent'
    await check(`${label}: nút chọn nick trống, nhãn trong ô chọn, khung nhắc trùng`, async () => {
      smoke.open(kind)
      const freeButton = await waitFor(() => buttonByText(/^Chọn nick chưa có chiến dịch \(1\)$/), 'nút chọn nick trống')
      assert.equal(loadCalls().at(-1).args[0].excludeCampaignId, null)
      freeButton.click()
      const trigger = await waitFor(() => Array.from(doc.querySelectorAll('[role="button"][aria-haspopup="true"]')).find(el => /Hoa Đào|Đã chọn/.test(el.textContent)), 'nick trống đã được chọn')
      assert.match(trigger.textContent, /Hoa Đào/)
      assert.doesNotMatch(text(), /đang có 2 chiến dịch cùng loại/)
      trigger.click()
      await waitFor(() => doc.querySelector('.campaign-account-picker-load'), 'nhãn trong ô chọn nick')
      assert.match(doc.querySelector('.account-select-menu').textContent, /Trùng 2 chiến dịch/)
      const box = doc.querySelector('input[aria-label="Chọn tài khoản Lan Anh"]')
      box.click()
      const note = await waitFor(() => doc.querySelector('.account-overlap-note'), 'khung nhắc trùng')
      assert.match(note.textContent, /Nick Lan Anh đang có 2 chiến dịch cùng loại chưa xong: Huỷ lời mời tháng 12, Huỷ lời mời cũ\./)
      assert.match(note.textContent, /chạy lần lượt và dùng chung giới hạn mỗi ngày/)
      box.click()
      await waitFor(() => !doc.querySelector('.account-overlap-note'), 'bỏ chọn thì hết nhắc')
    })
    await check(`${label}: DB chưa có hàm thì không có nút, không có nhãn`, async () => {
      smoke.open(kind, 'not_ready')
      await waitFor(() => loadCalls().length >= 1, 'đã gọi IPC')
      await sleep(150)
      assert.equal(buttonByText(/^Chọn nick chưa có chiến dịch/), undefined)
      assert.equal(doc.querySelector('.account-overlap-note'), null)
    })
  }

  if (smoke.state.errors.length || pageErrors.length) {
    failed += 1
    console.log(`FAIL lỗi trong trang: ${[...smoke.state.errors, ...pageErrors].join(' | ')}`)
  }
  console.log(`${passed} đạt, ${failed} hỏng`)
  w.close()
  rmSync(out, { recursive: true, force: true })
  process.exit(failed ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
