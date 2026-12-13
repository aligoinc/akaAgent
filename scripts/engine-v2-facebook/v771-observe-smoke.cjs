// Hai khối chạy trên cùng loại hộp thư giả, trong trình duyệt ngoại tuyến.
// Đồng hồ của khối bắt đầu ở epoch giả. Chỉ các lần sleep làm nó tiến lên.
'use strict'
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { OLD_CODE, codeAt } = require('../build-v771-sql.cjs')
const { pageHtml, ELEMENTS } = require('./v709-smoke.cjs')
const { postflight_live } = require('../../migrations/snapshots/fb-page-inbox-conversation-xpath-v730/apply-receipt.json')

const elements = new Map(ELEMENTS).set('FbPageInboxConversationResult', postflight_live.element.xpath)
const start = Date.UTC(2026, 11, 12, 6)
const end = start + 48 * 60 * 60 * 1000
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const [v767, v771] = [OLD_CODE, codeAt(start)].map(code =>
  new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code))

async function run(tab, block, { kind, epoch = start, helper, stepMs }) {
  const name = kind === 'generic' ? 'Messenger User' : 'Khách kiểm thử'
  const inbox = ['miss', 'empty', 'oversleep'].includes(kind) ? [] : [name]
  if (kind === 'duplicate') inbox.push(name)
  if (kind === 'different') inbox[0] += ' Shop'
  await tab.setContent(pageHtml({ inbox, hold: kind === 'late' }))
  await tab.evaluate(kind => {
    const list = document.querySelector('.uiScrollableAreaContent')
    list.className = ''
    list.dataset.pagelet = 'GenericBizInboxThreadListViewBody'
    const root = document.querySelector('#results')
    const field = document.querySelector('#search')
    window.picks = []
    window.selections = 0
    list.addEventListener('mouseup', () => window.selections++)
    root.addEventListener('mouseup', e => {
      window.picks.push(Array.from(root.querySelectorAll('span')).indexOf(e.target))
      if (kind === 'wrong') document.querySelector('#header').textContent = 'Khác tên'
    })
    if (kind === 'twoFields') field.after(field.cloneNode())
    if (kind === 'twoRoots') root.after(root.cloneNode())
    if (kind === 'aria') root.setAttribute('aria-hidden', 'true')
    if (kind === 'loading') root.setAttribute('aria-busy', 'true')
    if (kind === 'probeFailure') root.closest = () => { throw new Error('Lỗi khi đo DOM') }
    field.addEventListener('input', () => {
      if (!field.value) return
      if (kind === 'stale') field.value = 'Một khách khác'
      if (kind === 'empty') root.textContent = 'Không tìm thấy kết quả'
      if (kind === 'nested') {
        const span = root.querySelector('span')
        span.replaceChildren(span.cloneNode(true))
      }
    })
  }, kind)
  const vars = { inputDataName: name, inputDataUid: '987654321015678', pageInboxPageUid: '11111111111234', facebookStepMs: stepMs }
  const captures = []
  const sleeps = []
  let now = epoch, prepared = 0, result, error
  const helpers = {
    element: async key => { assert.ok(elements.has(key), key); return elements.get(key) },
    sleep: async ms => {
      sleeps.push(ms)
      now += ms
      if (kind === 'oversleep' && now - epoch === 6000) now += 3000
      if (kind === 'late' && now - epoch === 6000) await tab.evaluate(() => window.__late())
    },
    log: () => {},
    prepareCampaignContent: async () => { prepared++; return { content: 'Tin mô phỏng', media: [], variantIndex: 1 } }
  }
  if (helper !== 'absent') helpers.captureInboxSearchMiss = async () => {
    captures.push({ now, intact: await tab.inputValue('#search') === name })
    if (helper === 'broken') throw new Error('Không chụp được')
  }
  const page = { evaluate: (body, ...args) => tab.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`) }
  try { result = await block(page, helpers, vars, {}, new AbortController().signal, { now: () => now }) }
  catch (e) { error = e.message }
  const dom = await tab.evaluate(() => ({ picks: window.picks, selections: window.selections,
    sent: window.__sent, typed: window.__typed, search: document.querySelector('#search').value }))
  return { result, error, prepared, dom, captures, sleeps }
}

async function verify(tab, scenario) {
  const before = await run(tab, v767, scenario)
  const after = await run(tab, v771, scenario)
  const { kind, outcome = 'success', outside } = scenario
  const ok = outcome === 'success' ? 1 : 0
  const open = Number(ok === 1 || outcome === 'wrong_conversation')
  if (outcome === 'stale') assert.match(before.error || '', /tên tìm kiếm chưa khớp/)
  else {
    assert.equal(before.error, undefined)
    assert.equal(before.result.ok === true ? 'success' : before.result.reason, outcome)
  }
  assert.deepEqual(before.dom.picks, open ? [0] : [])
  assert.deepEqual([before.dom.selections, before.prepared, before.dom.typed.length, before.dom.sent.length, before.dom.search],
    [open, ok, ok, ok, ''])
  if (outside || outcome === 'stale') {
    assert.deepEqual(after, before)
    return
  }
  const { searchObservation, ...original } = after.result
  assert.equal(searchObservation.version, 771)
  assert.doesNotMatch(JSON.stringify(searchObservation), /khách|messenger user|mô phỏng|987654321015678|11111111111234|shop|<span|tìm thấy kết quả/i)
  const first = searchObservation.first
  if (kind === 'probeFailure') assert.equal(first, null)
  else {
    assert.equal(first.elapsedMs, (scenario.stepMs || 1000) + 3000)
    assert.equal(first.shadow, scenario.shadow || 'match')
    assert.equal(first.roots, kind === 'twoRoots' ? 2 : kind === 'aria' ? 0 : 1)
    assert.equal(first.fields, kind === 'twoFields' ? 2 : 1)
    if (['duplicate', 'nested'].includes(kind)) assert.deepEqual([first.count, first.visible, first.exact, first.nested],
      [2, 2, 2, kind === 'nested' ? 1 : 0])
  }
  if (outcome === 'not_found') {
    assert.ok(!('ok' in original))
    assert.equal(searchObservation.captureAvailable, scenario.helper !== 'absent')
    assert.equal(after.captures.length, scenario.helper === 'absent' || kind === 'oversleep' ? 0 : 1)
    for (const c of after.captures) assert.ok(c.intact && c.now < end)
    assert.deepEqual(searchObservation.late.map(row => row.elapsedMs), scenario.times || [6000, 8000, 10000])
    if (kind === 'late') assert.ok(searchObservation.late.every(row => row.shadow === 'match' && row.exact === 1))
  } else {
    assert.deepEqual(searchObservation.late, [])
    assert.deepEqual(after.sleeps, before.sleeps)
    assert.deepEqual(after.captures, [])
  }
  assert.deepEqual({ ...after, result: original, captures: [], sleeps: before.sleeps }, before)
}

async function main() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  try {
    const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block' })
    await ctx.route('**/*', route => route.abort())
    const tab = await ctx.newPage()
    const miss = { kind: 'miss', outcome: 'not_found', shadow: 'unreadable' }
    const cases = [
      { kind: 'ready' }, { kind: 'probeFailure' }, { kind: 'duplicate', shadow: 'ambiguous' }, { kind: 'nested', shadow: 'ambiguous' },
      ...['twoRoots', 'twoFields', 'aria'].map(kind => ({ kind, shadow: 'unreadable' })),
      { kind: 'loading', shadow: 'loading' }, { kind: 'generic', shadow: 'generic', outcome: 'wrong_conversation' },
      { kind: 'wrong', outcome: 'wrong_conversation' }, { kind: 'stale', outcome: 'stale' },
      miss, { ...miss, kind: 'empty', shadow: 'empty' }, { ...miss, kind: 'different', shadow: 'different' },
      { ...miss, helper: 'absent' }, { ...miss, helper: 'broken' }, { ...miss, kind: 'late' },
      { ...miss, epoch: end - 8000, times: [6000] }, { ...miss, kind: 'oversleep', epoch: end - 8000, times: [] },
      { ...miss, stepMs: 3000, times: [8000, 10000] }, { ...miss, stepMs: 7000, times: [] },
      ...[start - 60000, end - 4000, end].flatMap(epoch =>
        [miss, { kind: 'duplicate' }].map(sc => ({ ...sc, epoch, outside: true })))
    ]
    for (const scenario of cases) {
      try { await verify(tab, scenario) }
      catch (e) { console.error(scenario); throw e }
    }
    console.log('PASS V771 Chromium:', cases.length, 'ca đối chiếu V767, chỉ quan sát trong 48 giờ')
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
