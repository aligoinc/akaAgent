// Mỗi --draw bốc thêm một lô không hoàn lại và kiểm lại toàn bộ lô trước.
// Dữ liệu thật chỉ có số đếm. Dựng kết quả ẩn danh và tình huống giả lập trong Chromium ngoại tuyến.
'use strict'
const assert = require('node:assert/strict')
const { randomBytes, createHash } = require('node:crypto')
const { chromium } = require('playwright')
const { buildSync } = require('esbuild')
const { OLD_CODE, NEW_CODE, NEW_MD5 } = require('../build-v768-sql.cjs')
const { pageHtml, ELEMENTS } = require('./v709-smoke.cjs')
const { postflight_live } = require('../../migrations/snapshots/fb-page-inbox-conversation-xpath-v730/apply-receipt.json')
const samples = require('../fixtures/page-inbox-fb23-v768.json')
const elements = new Map(ELEMENTS).set('FbPageInboxConversationResult', postflight_live.element.xpath)
const bundle = buildSync({ entryPoints: [require.resolve('../../src/shared/pageInboxResult.ts')], platform: 'node', format: 'cjs', write: false })
const mod = {}
new Function('module', bundle.outputFiles[0].text)(mod)
const { pageInboxFailure, PAGE_INBOX_ACTION_CODE, INBOX_SEARCH_MISS } = mod.exports

// 12/12 chỉ ghi not_found. 03–04/12 có số đếm sau 4 và 6 giây.
// Mỗi mốc gồm tổng số, đang hiện, khớp, chứa tên, khớp lỏng, vòng tải cả trang.
function pool() {
  const rows = []
  for (const [source, group] of Object.entries(samples)) {
    for (const [i, row] of group.entries()) {
      assert.ok(row.every(n => Number.isSafeInteger(n) && n >= 0))
      const [generic, length, duration, wait, n, visible, exact, contains, loose, outside, end, visibleEnd, hit, , , outsideEnd] = row
      assert.ok(duration > 0 && length > 0)
      if (wait) assert.deepEqual([wait, n, end, exact], [4000, visible, visibleEnd, 0])
      const kind = !wait ? 'unknown' : hit ? 'late' : contains ? 'contains' : loose ? 'accent' : n ? 'other' : generic ? 'generic' : 'blank'
      const name = generic ? 'Người dùng Facebook' : 'Ấ' + 'x'.repeat(length - 1)
      rows.push({ id: source + '-' + i, name, kind, n, outside, end, outsideEnd })
    }
  }
  assert.deepEqual([samples.dec12.length, rows.length], [55, 532])
  return rows
}

function draw(seeds) {
  const rest = pool()
  const chosen = []
  for (const [index, seed] of seeds.entries()) {
    let cursor = 0
    const pick = n => createHash('sha256').update(seed + '/' + cursor++).digest().readUInt32LE() % n
    const before = chosen.length
    for (const kind of new Set(rest.map(row => row.kind))) {
      const options = rest.filter(row => row.kind === kind)
      const quota = Math.ceil(options.length / (5 - index))
      for (let i = 0; i < quota; i++) {
        const row = options.splice(pick(options.length), 1)[0]
        rest.splice(rest.indexOf(row), 1)
        chosen.push({ ...row, arrival: 4000 + pick(5990) })
      }
    }
    console.log('round', index + 1, seed, 'new', chosen.length - before, 'total', chosen.length)
  }
  assert.equal(chosen.length, new Set(chosen.map(r => r.id)).size)
  if (seeds.length === 5) assert.equal(rest.length, 0)
  return chosen
}

// Chạy nguyên văn cả hai khối. Đồng hồ giả chỉ điều khiển giờ đọc, không ngủ 10 giây cho từng mẫu.
function install({ codes, html, elements }) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  const blocks = codes.map(code => new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code))
  const template = new DOMParser().parseFromString(html, 'text/html')
  const init = new Function(template.querySelector('script').textContent)
  template.querySelector('script').remove()
  const nativeTimer = window.setTimeout
  window.setTimeout = (fn, ms, ...args) => nativeTimer(fn, ms === 500 ? 0 : ms, ...args)
  window.simulate = async ({ sample, variant, old }) => {
    const { name, kind, n, end, outside, outsideEnd, arrival } = sample
    document.body.innerHTML = template.body.innerHTML
    init()
    const input = document.querySelector('#search')
    const root = document.querySelector('#results')
    const list = document.querySelector('.uiScrollableAreaContent')
    list.className = ''
    list.dataset.pagelet = 'GenericBizInboxThreadListViewBody'
    const head = document.getElementById('header')
    const extra = document.createElement('aside')
    document.body.append(extra)
    let now = 0, clicked = 0, prepared = 0, capture = 0, queryIntact = false, result, error
    const times = []
    const ctrl = new AbortController()
    root.addEventListener('mouseup', () => { clicked++ })
    function render() {
      root.replaceChildren()
      const late = now >= 6000
      const count = late ? end : n
      const progress = late ? outsideEnd : outside
      extra.innerHTML = '<div role="progressbar">...</div>'.repeat(progress || 0)
      const item = (text, style = '') => {
        const span = document.createElement('span')
        span.textContent = text
        span.style.cssText = style
        root.append(span)
      }
      switch (variant) {
        case 'history':
          for (let i = 0; i < count; i++) {
            if (!i && kind === 'late' && late) item(name)
            else if (!i && kind === 'accent') item(name.replace('Ấ', 'A'))
            else if (!i && kind === 'contains') item(name + ' Shop')
            else item('Khác ' + i)
          }
          break
        case 'delay': if (now >= arrival) item(name); break
        case 'empty': root.textContent = 'Không tìm thấy kết quả'; break
        case 'mismatch': item(name + ' Khác'); break
        case 'duplicate': item(name); item(name); break
        case 'spinner': root.innerHTML = '<div role="progressbar">...</div>'; item(name); break
        case 'outside': extra.innerHTML = '<div role="progressbar">...</div>'; item(name); break
        case 'hidden': item(name, 'display:none'); break
        case 'opacity': item(name, 'opacity:0'); break
        case 'opacityParent': root.style.opacity = '0'; item(name); break
        case 'ariaHidden': root.setAttribute('aria-hidden', 'true'); item(name); break
        case 'hiddenDuplicate': item(name, 'opacity:0'); item(name); break
        case 'busyParent': root.setAttribute('aria-busy', 'true'); item(name); break
        case 'expiredResult': if (now >= 9950) { now += 100; item(name) } else item('Khác'); break
        case 'sameAfterBusy':
          if (now < 6000) root.innerHTML = '<div role="progressbar">...</div>'
          item(name)
          break
        case 'vanished': if (now < 6000) item(name + ' Khác'); else root.remove(); break
        case 'lostField': input.hidden = now < 6000; item(name); break
        case 'loadingElsewhere': extra.textContent = 'Không tìm thấy kết quả'; break
        case 'stale': input.value = 'Khách khác'; item(name); break
        case 'missing': root.remove(); break
        case 'abort': ctrl.abort(); item(name); break
        case 'lateRead': now = 10020; item(name); break
        case 'changedHeader': case 'changedPick': case 'generic': case 'ready': item(name); break
        case 'emptySpan': item('Không tìm thấy kết quả'); break
        case 'brokenCapture': case 'noHelper': break
        default: throw Error('Unknown variant ' + variant)
      }
    }
    const page = { evaluate: async (body, arg) => {
      if (arg.action === 'inspectSearch' || (old && arg.action === 'clickExactSearchResult')) {
        times.push(now)
        render()
      }
      if (arg.action === 'clickExactSearchResult' && variant === 'changedPick') root.replaceChildren()
      if (arg.action === 'readText' && variant === 'changedHeader') head.textContent = 'Người khác'
      return new AsyncFunction('__args', body)([arg])
    } }
    const helpers = {
      element: async key => elements[key],
      sleep: async ms => { now += ms },
      log: () => {},
      prepareCampaignContent: async () => { prepared++; return { content: 'Xin chào', media: [], variantIndex: 1 } }
    }
    if (variant !== 'noHelper') helpers.captureInboxSearchMiss = async () => {
      capture++
      queryIntact = input.value === name
      if (variant === 'brokenCapture') throw Error('Không thể chụp')
    }
    const vars = { inputDataName: name, inputDataUid: '123', pageInboxPageUid: '1' }
    try { result = await blocks[old ? 0 : 1](page, helpers, vars, {}, ctrl.signal, { now: () => now }) }
    catch (e) { error = e.message }
    return { result, error, clicked, prepared, sent: window.__sent.length, typed: window.__typed.length, times,
      capture, queryIntact, query: input.value }
  }
}

const labels = { unreadable: 'Chưa đọc được', loading: 'Tải chậm', different: 'Không khớp tên', empty: 'Không tìm thấy', ambiguous: 'Trùng tên', generic: 'Chưa xác minh' }
async function verify(pw, sample, variant, expected, old = false) {
  const v = await pw.evaluate(args => window.simulate(args), { sample, variant, old })
  const ok = expected === 'match' ? 1 : 0
  const open = expected === 'wrong' ? 1 : ok
  assert.deepEqual([v.clicked, v.prepared, v.typed, v.sent], [open, ok, ok, ok], 'mở, chuẩn bị, nhập, gửi ' + [v.clicked, v.prepared, v.typed, v.sent])
  if (expected === 'abort') return assert.match(v.error || '', /Aborted/)
  assert.equal(v.error, undefined)
  assert.equal(v.query, '')
  if (old) return assert.equal(v.result.reason, 'not_found')
  const check = v.result.searchCheck
  assert.ok(check && v.times[0] === 4000 && v.times.every(ms => ms < 10000))
  assert.ok(v.times.length <= 7 && v.times.every((ms, i) => !i || ms - v.times[i - 1] >= 950))
  assert.ok(Object.values(check).every(value => value == null || typeof value === 'number' || value === check.state))
  assert.equal(check.state, open ? 'match' : expected)
  if (open) {
    assert.equal(v.capture, 0)
    assert.equal(check.foundAtMs, v.times.at(-1))
    if (['history', 'lostField', 'sameAfterBusy'].includes(variant)) assert.equal(check.foundAtMs, 6000)
    if (ok) assert.equal(v.result.ok, true)
    else assert.equal(v.result.reason, 'wrong_conversation')
    return
  }
  assert.equal(v.result.ok, undefined)
  assert.equal(v.result.reason, 'not_found')
  assert.equal(check.foundAtMs, null)
  assert.equal(v.capture, variant === 'noHelper' ? 0 : 1)
  if (v.capture && variant !== 'stale') assert.ok(v.queryIntact)
  const display = pageInboxFailure({ data: v.result, actionCode: PAGE_INBOX_ACTION_CODE, errorCode: INBOX_SEARCH_MISS })
  assert.equal(display.label, labels[expected])
  assert.ok(display.log.endsWith('(FB23)'))
}

async function main() {
  const seeds = process.argv.slice(2)
  if (!seeds.length || seeds.at(-1) === '--draw') {
    if (seeds.length) seeds.pop()
    seeds.push(randomBytes(8).toString('hex'))
  }
  assert.ok(seeds.length <= 5 && seeds.every(s => /^[0-9a-f]{16}$/.test(s)))
  const rows = draw(seeds)
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  let tests = 0, failures = 0
  const failed = {}
  try {
    const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block' })
    await ctx.route('**/*', route => route.abort())
    const pw = await ctx.newPage()
    await pw.evaluate(install, { codes: [OLD_CODE, NEW_CODE], html: pageHtml({ inbox: [] }), elements: Object.fromEntries(elements) })
    const test = async (...args) => {
      tests++
      try { await verify(pw, ...args) } catch (e) {
        failures++
        const variant = args[1]
        failed[variant] = (failed[variant] ?? 0) + 1
        if (failed[variant] === 1) console.error('FAIL', args[0].id, variant, e.message.slice(0, 240))
      }
    }
    for (const row of rows) {
      await test(row, 'history', 'miss', true)
      const expected = row.kind === 'late' ? 'match' : row.n ? 'different' : 'unreadable'
      await test(row, 'history', expected)
      const safeName = !['Facebook User', 'Người dùng Facebook', 'Messenger User'].includes(row.name)
      await test(row, 'delay', row.arrival > 9950 ? 'unreadable' : safeName ? 'match' : 'generic')
    }
    const sample = { id: 'edge', name: 'Khách thử', outside: 1, outsideEnd: 1 }
    for (const [variant, state] of Object.entries({
      ready: 'match', empty: 'empty', emptySpan: 'empty', mismatch: 'different', duplicate: 'ambiguous',
      spinner: 'loading', outside: 'match', busyParent: 'loading', hidden: 'unreadable', opacity: 'unreadable',
      opacityParent: 'unreadable', ariaHidden: 'unreadable', hiddenDuplicate: 'match',
      expiredResult: 'unreadable', sameAfterBusy: 'match', vanished: 'unreadable', lostField: 'match', loadingElsewhere: 'unreadable',
      stale: 'unreadable', missing: 'unreadable', abort: 'abort', lateRead: 'unreadable', changedHeader: 'wrong',
      changedPick: 'unreadable', brokenCapture: 'unreadable', noHelper: 'unreadable'
    })) await test(sample, variant, state)
    await test({ ...sample, name: 'Messenger User' }, 'generic', 'generic')
    console.log(NEW_MD5, 'samples', rows.length, 'late', rows.filter(r => r.kind === 'late').length, 'tests', tests, 'failures', failures)
    if (failures) { console.error(failed); process.exitCode = 1 }
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
