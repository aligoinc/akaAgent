// Dữ liệu thật đã ẩn danh. Dựng lại trạng thái quan sát được và thử thêm các biến thể, không kết nối Facebook.
// node scripts/engine-v2-facebook/v767-replay.cjs [seed cũ ...] [--draw]
// Mỗi seed thêm một lô bốc không hoàn lại. Truyền lại dãy seed để kiểm lại cả các lô cũ.
'use strict'
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const { chromium } = require('playwright')
const { buildSync } = require('esbuild')
const { pageHtml, ELEMENTS } = require('./v709-smoke.cjs')
const { postflight_live } = require('../../migrations/snapshots/fb-page-inbox-conversation-xpath-v730/apply-receipt.json')
const sample = require('../fixtures/page-inbox-v767-anonymous.json')
const { OLD_CODE } = require('../build-v767-sql.cjs')
const search = process.argv.includes('--v768')
const rowPick = process.argv.includes('--v773')
const reopen = rowPick || process.argv.includes('--v772')
const { NEW_CODE, NEW_MD5 } = require(`../build-${search ? 'v768' : rowPick ? 'v773' : reopen ? 'v772' : 'v767'}-sql.cjs`)
const elements = new Map(ELEMENTS).set('FbPageInboxConversationResult', postflight_live.element.xpath)
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const [oldBlock, newBlock] = [OLD_CODE, NEW_CODE].map(code => new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code))
const bundle = buildSync({ entryPoints: [require.resolve('../../src/shared/pageInboxResult.ts')], platform: 'node', format: 'cjs', write: false })
const mod = {}
new Function('module', bundle.outputFiles[0].text)(mod)
const { pageInboxFailure, pageInboxVerificationMessage, PAGE_INBOX_ACTION_CODE } = mod.exports

const all = Object.entries(sample.groups).flatMap(([code, { data, samples }]) =>
  samples.map(([n, alias]) => ({ n, alias, code, data, outside: sample.outsideLoaders[n] })))
const fixed = all.filter(r => sample.fixed.includes(r.n))
assert.equal(all.length, 69)
assert.equal(new Set(all.map(r => r.n)).size, all.length)
assert.equal(fixed.length, 8)
assert.ok(all.every(r => /^[xấ -]+$/.test(r.alias)))

function batches(seeds) {
  const pool = all.filter(r => !sample.fixed.includes(r.n))
  return seeds.map((seed, i) => {
    let cursor = 0
    const pick = n => Math.floor(createHash('sha256').update(seed + '/' + cursor++).digest().readUInt32LE() / 2 ** 32 * n)
    const take = (code, count) => Array.from({ length: count }, () => {
      const available = pool.filter(row => row.code === code)
      assert.ok(available.length)
      return pool.splice(pool.indexOf(available[pick(available.length)]), 1)[0]
    })
    const rows = [...take('FB23', i < 3 ? 1 : 2), ...take('FB24', i < 3 ? 3 : 2), ...take('OK', i < 5 ? 6 : 7)]
    return { seed, rows, pick }
  })
}

// Đọc lại kết quả đã lưu không được suy đoán hội thoại đang tải khi lịch sử chỉ ghi tên chung.
function history({ data: d, code }) {
  assert.equal(d.delivery, code === 'OK' ? 'delivered' : code === 'SYS99' ? 'unknown' : 'not_delivered')
  const view = pageInboxFailure({ ...d, actionCode: PAGE_INBOX_ACTION_CODE, data: { reason: d.reason, openedName: d.opened, error: d.error } })
  if (code === 'OK') return assert.equal(view, null)
  assert.equal(view.label, { FB23: 'Không tìm thấy', FB24: 'Chưa xác minh', SYS99: 'Lỗi xác minh' }[code])
  assert.ok(view.log.endsWith('(' + code + ')'))
  assert.doesNotMatch(view.log, /không tồn tại|15 giây|đã gửi/i)
  if (code === 'FB24') assert.match(view.log, /chưa hiện tên khách/)
  if (code === 'SYS99') assert.match(view.log, /Chưa đọc được tên khách/)
}

// Chỉ dựng lại phần DOM liên quan. Hai DOM cũ có vùng tiêu đề rỗng tách khỏi vùng tải,
// một span đồng thời mang role=progressbar và aria-busy=true, bên ngoài còn có 1 hoặc 3 chỉ báo.
async function simulate(pw, block, row, variant = {}) {
  const { alias, code, outside } = row
  const { fault, ready, latency = 0, media = false } = variant
  const baseline = !fault && ready === undefined
  const miss = code === 'FB23' && baseline
  // Tạo tài liệu mới để đồng hồ thử, DOM và bộ xử lý sự kiện của ca trước không đi theo ca sau.
  await pw.goto('about:blank')
  await pw.setContent(pageHtml({ inbox: miss ? [] : [alias] }))
  await pw.evaluate(({ alias, outside, fault }) => {
    const list = document.querySelector('.uiScrollableAreaContent')
    list.className = ''
    list.dataset.pagelet = 'GenericBizInboxThreadListViewBody'
    const head = document.getElementById('header').parentElement
    const center = document.createElement('div')
    center.dataset.pagelet = 'BizInboxDetailSectionWrapper'
    center.innerHTML = '<span role="progressbar" aria-busy="true" id="spinner" hidden>...</span>'
    document.body.append(center)
    document.body.insertAdjacentHTML('beforeend', '<aside></aside>' + '<div role="progressbar">...</div>'.repeat(outside))
    document.querySelector('aside').textContent = alias
    const title = document.getElementById('header')
    window.showThread = (name, loading) => {
      head.replaceChildren()
      if (name) {
        title.textContent = name
        head.append(title)
        if (fault === 'hiddenName') title.innerHTML = '<span hidden>' + name + '</span>'
        if (fault === 'twoNames') {
          const second = title.cloneNode()
          second.removeAttribute('id')
          second.textContent = 'Người khác'
          head.append(second)
        }
      }
      document.getElementById('spinner').hidden = !loading
    }
    window.opens = 0
    list.addEventListener('mouseup', () => { window.opens++ })
    // Tăng tốc đúng khoảng nghỉ 500 ms trong deleteContent. Thay đổi DOM ở giữa hai sự kiện là ca thử riêng.
    const nativeTimer = window.setTimeout
    window.setTimeout = (fn, ms, ...args) => {
      if (ms === 500 && fault === 'duringPaste') window.showThread('Người khác', false)
      return nativeTimer(fn, ms === 500 ? 0 : ms, ...args)
    }
  }, { alias, outside: outside ?? variant.outside ?? 1, fault })
  const vars = { inputDataName: alias, inputDataUid: '123', pageInboxPageUid: '1', facebookStepMs: variant.step || 1000 }
  const ctrl = new AbortController()
  let now = 0, start, prepared = 0, mediaDrops = 0, output, error
  const switchToOther = () => pw.evaluate(() => window.showThread('Người khác', false))
  const page = {
    evaluate: async (body, arg) => {
      if (arg.action === 'readText' && !prepared) {
        const elapsed = now - start
        const recovered = ready !== undefined && elapsed >= ready
        const loading = !recovered && (code === 'SYS99' || variant.busy === true)
        const name = recovered || fault ? alias : code === 'FB24' ? row.data.opened : code === 'SYS99' ? '' : alias
        await pw.evaluate(({ name, loading }) => window.showThread(name, loading), { name, loading })
        now += latency
        if (variant.abortAt && elapsed >= variant.abortAt) ctrl.abort()
      }
      return pw.evaluate(`(async function() { var __args = ${JSON.stringify([arg])}; ${body} })()`)
    },
    dropFileDeep: async () => { mediaDrops++ }
  }
  const helpers = {
    element: async key => { assert.ok(elements.has(key), key); return elements.get(key) },
    sleep: async ms => {
      if (start === undefined && ms === vars.facebookStepMs + 4000) start = now
      now += ms
      if (prepared && ms === vars.facebookStepMs + 1000) {
        if (fault === 'beforeSend' || fault === 'beforeMedia') await switchToOther()
        if (fault === 'busyAgain') await pw.evaluate(() => { document.getElementById('spinner').hidden = false })
      }
      if (mediaDrops && fault === 'afterMedia') await switchToOther()
    },
    prepareCampaignContent: async () => {
      prepared++
      if (fault === 'duringPrepare') await switchToOther()
      if (fault === 'cancelPrepare') ctrl.abort()
      return { content: 'Nội dung thử', media: media ? ['mock.png'] : [], variantIndex: 1 }
    },
    log: () => {}
  }
  try { output = await block(page, helpers, vars, {}, ctrl.signal, { now: () => now }) } catch (e) { error = e.message }
  const dom = await pw.evaluate(() => ({ sent: window.__sent.length, typed: window.__typed.length,
    opens: window.opens, search: document.getElementById('search').value }))
  assert.equal(dom.opens, miss ? 0 : 1)
  assert.equal(dom.search, '')
  const check = vars.pageInboxHeaderCheck
  if (check) assert.ok(!JSON.stringify(check).includes(alias))
  const stopped = fault || variant.abortAt || variant.expired
  if (stopped) {
    assert.equal(dom.sent, 0, 'vẫn bấm gửi')
    assert.ok(!output?.ok && (error || output?.reason), 'dừng thiếu kết quả')
    if (['twoNames', 'hiddenName', 'duringPaste', 'duringPrepare', 'cancelPrepare'].includes(fault) || variant.abortAt || variant.expired) {
      assert.equal(dom.typed, 0, 'vẫn nhập tin')
    }
    if (fault !== 'afterMedia') assert.equal(mediaDrops, 0, 'vẫn đính kèm ảnh')
    if (variant.abortAt || fault === 'cancelPrepare') assert.match(error || '', /Aborted|huỷ/)
    else {
      const data = { ...output, error: error || output?.error, headerCheck: check }
      const text = pageInboxVerificationMessage(data)
      assert.equal(text, fault === 'busyAgain' ? 'Hội thoại đang tải lại trước khi gửi'
        : fault === 'twoNames' ? 'Hội thoại đang hiển thị nhiều tên'
        : fault === 'hiddenName' ? 'Chưa đọc được tên khách sau 15 giây'
        : variant.expired ? 'Tiêu đề hội thoại chưa hiện tên khách' : 'Tên hội thoại không khớp với tên khách')
      const errorCode = output?.reason === 'wrong_conversation' ? 'err_fb_page_inbox_wrong_conversation' : 'err_undefined'
      const view = pageInboxFailure({ actionCode: PAGE_INBOX_ACTION_CODE, errorCode, data })
      assert.equal(view?.log, text + (output?.reason ? ' (FB24)' : ' (SYS99)'))
      assert.deepEqual(pageInboxFailure({ actionCode: PAGE_INBOX_ACTION_CODE, errorCode, errorMessage: text }), view)
    }
    return
  }
  if (baseline && code !== 'OK') {
    assert.deepEqual([prepared, dom.typed, mediaDrops, dom.sent], [0, 0, 0, 0])
    if (code === 'SYS99') {
      if (block === oldBlock) assert.equal(error, row.data.error)
      else assert.equal(error, 'Hội thoại chưa tải xong sau 15 giây')
    } else {
      assert.equal(output?.reason, row.data.reason)
      if (code === 'FB24') assert.equal(output.openedName, row.data.opened)
    }
    if (block === newBlock && !miss) assert.equal(check.elapsedMs, 15000)
    if (miss) assert.equal(check, undefined)
    return
  }
  assert.deepEqual([prepared, dom.typed, mediaDrops, dom.sent, output?.ok], [1, 1, Number(media), 1, true], error)
  if (block === newBlock) {
    assert.ok(check.elapsedMs <= 15000 && !check.loading && check.state === 'match')
    assert.equal(check.recovered, check.reads > 2)
    if (ready) assert.ok(check.elapsedMs >= ready)
  }
}

async function main() {
  const seeds = process.argv.slice(2).filter(s => s !== '--v768' && s !== '--v772' && s !== '--v773')
  if (seeds.length === 0 || seeds.at(-1) === '--draw') {
    if (seeds.at(-1) === '--draw') seeds.pop()
    seeds.push(randomBytes(8).toString('hex'))
  }
  assert.ok(seeds.length <= 6 && seeds.every(s => /^[0-9a-f]{16}$/.test(s)))
  const sets = batches(seeds)
  const ids = [...fixed, ...sets.flatMap(set => set.rows)].map(row => row.n)
  assert.equal(new Set(ids).size, ids.length)
  if (seeds.length === 6) assert.equal(ids.length, all.length)
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  let tested = 0, failures = 0
  try {
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
    await context.route('**/*', route => route.abort())
    const pw = await context.newPage()
    const test = async (row, name, fn) => {
      tested++
      try { await fn() } catch (err) {
        failures++
        console.error('FAIL', row.n, row.code, name, err.message.split('\n').slice(0, 3).join(' '))
      }
    }
    console.log(search ? 'V768' : rowPick ? 'V773' : reopen ? 'V772' : 'V767', NEW_MD5, 'seeds', seeds.join(' '))
    const original = async row => {
      await test(row, 'history', () => history(row))
      await test(row, 'old', () => simulate(pw, oldBlock, row))
      await test(row, 'current', () => simulate(pw, newBlock, row))
    }
    for (const row of fixed) await original(row)
    for (const { seed, rows, pick } of sets) {
      const start = tested, before = failures
      console.log('DRAW', seed, rows.map(t => t.n).join(','))
      for (const row of rows) await original(row)
      const trials = [...fixed.filter(r => r.code === 'SYS99'), ...rows]
      const run = async (row, variant) => test(row, JSON.stringify(variant), () => simulate(pw, newBlock, row, variant))
      for (const row of trials) {
        const step = 500 + pick(1001)
        await run(row, { step, ready: 8500 + pick(5200), busy: true, latency: pick(65), media: !!pick(2), outside: pick(5) })
      }
      const failed = rows.filter(r => r.code === 'FB24')
      const choose = () => failed[pick(failed.length)]
      await run(choose(), { ready: 14950, latency: 101 + pick(130), expired: true })
      await run(choose(), { ready: 13500, abortAt: 5000 + pick(4500) })
      for (const fault of ['duringPrepare', 'duringPaste', 'beforeSend', 'busyAgain', 'beforeMedia', 'afterMedia', 'cancelPrepare', 'twoNames', 'hiddenName']) {
        await run(choose(), { fault, media: fault.endsWith('Media'), ready: 8000 + pick(4000), busy: true, outside: pick(4) })
      }
      console.log('BATCH', seed, 'tested', tested - start, 'failed', failures - before)
    }
  } finally { await browser.close() }
  console.log('TOTAL', tested, 'failed', failures, 'distinct rows', ids.length)
  if (failures) process.exitCode = 1
}
main().catch(e => { console.error(e); process.exitCode = 1 })
