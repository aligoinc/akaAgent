// Chạy đúng source đưa vào DB và các đoạn page.evaluate của nó. DOM, đồng hồ và bàn phím giả, không mở mạng.
'use strict'
const assert = require('node:assert/strict')
const { join } = require('node:path')
const vm = require('node:vm')
const { BLOCKS, ELEMENTS, REUSED } = require('./blocks/index.cjs')
const existing = [...require('../build-v758-sql.cjs').ELEMENTS, ...require('../build-v782-sql.cjs').ELEMENTS]
const selectors = Object.fromEntries([...existing, ...ELEMENTS].map(el => [el.name, el.xpath]))
for (const name of REUSED) assert.ok(selectors[name], name)
const scripts = Object.fromEntries(BLOCKS.map(block => [block.file, new vm.Script('(async () => {\n' + block.code + '\n})()')]))
const uid = '7040416799246484481'
const self = { uid: '6913855099128759297', uniqueId: 'tester' }
const author = { id: uid, uniqueId: 'Shop', nickname: 'Shop ABC' }
const videoId = '7350000000000000001'
const text = 'Chào Shop ABC\nMình có câu hỏi'
const profile = { kind: 'account', username: 'shop' }
const video = { kind: 'video', videoUrl: 'https://www.tiktok.com/@old/photo/' + videoId }

function mock() {
  const state = {
    author: { ...author }, self, conv: '0:1:' + self.uid + ':' + uid,
    box: { innerText: '' }, rows: [], notices: new Set(), calls: [], outcome: 'sent',
    vars: {}, abort: new AbortController(), at: 0
  }
  const node = props => ({
    isConnected: true,
    getAttribute: () => null,
    closest: () => null,
    getBoundingClientRect: () => ({ width: 10, height: 10 }),
    ...props
  })
  const row = value => ({
    value,
    querySelector(selector) {
      if (selector.startsWith('a[')) return { getAttribute: () => value.other ? '/@other' : '/@tester' }
      if (selector.startsWith('[id')) return value.id ? { id: 'more-action-icon-msg-' + value.id } : null
      if (selector.includes('dm-warning')) return { innerText: value.warn }
      if (selector.includes('dm-new-message-text')) return value.text ? { innerText: value.text } : null
      if (selector.includes('video')) return value.video ? {} : null
      throw new Error(selector)
    },
    querySelectorAll(selector) {
      assert.equal(selector, 'img')
      return [node({ closest: () => ({ avatar: true }) }),
        ...(value.image ? [node({ closest: () => value.sticker ? {} : null })] : [])]
    }
  })
  let items = []
  const document = {
    readyState: 'complete', body: { childElementCount: 2 },
    getElementById() {
      const context = {
        'webapp.app-context': { user: state.self },
        'webapp.user-detail': { userInfo: { user: state.author } },
        'webapp.video-detail': { itemInfo: { itemStruct: { id: state.videoId || videoId, author: state.author } } }
      }
      return { textContent: JSON.stringify({ __DEFAULT_SCOPE__: context }) }
    },
    querySelector(selector) {
      if (selector.includes('dm-new-conversation-item')) {
        return state.conv ? node({ getAttribute: key => key === 'aria-selected' ? 'true' : state.conv }) : null
      }
      if (selector.includes('dm-new-chat-nickname')) return { innerText: 'Shop ABC' }
      throw new Error(selector)
    },
    querySelectorAll(selector) {
      if (selector === 'video, audio') return []
      if (selector.includes('dm-new-chat-item')) return items
      throw new Error(selector)
    },
    evaluate(xpath) {
      const name = Object.keys(selectors).find(key => selectors[key] === xpath)
      const alerts = items.filter(item => item.value.notice === name)
        .map(item => node({ closest: selector => selector.includes('dm-new-chat-item') ? item : null }))
      let el
      if (name === 'TiktokDmTextbox' && state.box) el = state.box
      if (name === 'TiktokDmMediaSendButton' && state.modal) {
        if (state.abortOnDialog) state.abort.abort()
        el = state.button ??= node({
          disabled: state.disabled,
          scrollIntoView() { state.calls.push('scroll') },
          dispatchEvent(event) {
            state.calls.push(event.type)
            if (state.switchOnMouseDown && event.type === 'mousedown') state.conv = null
          },
          click() {
            state.calls.push('click')
            for (let i = 0; i < state.modal; i++) deliver(null)
            state.modal = 0
          }
        })
        el.innerText = state.noCount ? 'Gửi' : 'Gửi (' + state.modal + ')'
      }
      if (state.notices.has(name)) el = node()
      if (el) alerts.push(el)
      return { snapshotLength: alerts.length, snapshotItem: i => alerts[i] }
    }
  }
  state.box = node(state.box)
  let nextId = 1000
  function deliver(content) {
    const outcome = content === null ? state.imageOutcome || state.outcome : state.outcome
    state.clickedAt = state.at
    if (outcome === 'timeout') return
    const outgoing = { text: content, image: content === null, at: state.at, outcome }
    if (outcome === 'direct') outgoing.id = String(nextId++)
    state.rows.push(outgoing)
  }
  class Event {
    constructor(type, options) { this.type = type; Object.assign(this, options) }
  }
  const page = {
    async open(url) { state.location = new URL(url); state.calls.push(url) },
    async evaluate(source, ...args) {
      if (args[1]?.sendFiles) {
        if (state.switchBeforeClick) state.conv = '0:1:' + self.uid + ':00000001'
        if (state.changeCount) state.modal = 2
      }
      // Như khi TikTok dựng lại toàn bộ danh sách lúc nhận mã máy chủ.
      items = state.rows.map(row)
      return vm.runInNewContext('(async () => {\n' + source + '\n})()', {
        MouseEvent: Event, PointerEvent: Event,
        __args: args, document, location: state.location, URLSearchParams, XPathResult: {}, window: { getComputedStyle: () => ({}) }
      })
    },
    async focus(selector) {
      assert.equal(selector, selectors.TiktokDmTextbox)
      state.calls.push('focus')
      document.activeElement = state.box
    },
    async insertText(value) {
      assert.equal(document.activeElement, state.box)
      state.calls.push('insertText')
      state.box.innerText = value
    },
    async sendKey(key) {
      state.calls.push(key)
      assert.equal(key, 'Enter')
      assert.ok(!state.modal, 'Không được Enter khi hộp ảnh đang mở')
      deliver(state.box.innerText)
      state.box.innerText = ''
    },
    async chooseFiles(selector, files) {
      assert.equal(selector, selectors.TiktokDmMediaButton)
      state.calls.push('chooseFiles')
      if (state.failChooser) throw new Error('Không chọn được tệp')
      document.activeElement = null
      state.modal = state.selected ?? files.length
      if (state.switchOnUpload) state.conv = null
      return { fileCount: state.fileCount ?? files.length }
    }
  }
  const helpers = {
    element: async name => { assert.ok(selectors[name], name); return selectors[name] },
    sleep: async ms => {
      state.at += ms
      if (state.lateNotice && state.at - state.clickedAt >= 240) state.notices.add(state.lateNotice)
      for (const item of state.rows) {
        if (item.id || item.warn || !(state.at - item.at >= 300)) continue
        if (item.outcome === 'sent') item.id = String(nextId++)
        if (item.outcome === 'warn') item.warn = 'Gửi lỗi'
        if (item.outcome === 'blocked') item.notice = 'TiktokDmBlockedNotice'
        if (item.outcome === 'rate_limited') item.notice = 'TiktokDmRateLimitedNotice'
      }
      state.tick?.(state)
    }
  }
  state.run = async (file, input = {}) => {
    const output = await scripts[file].runInNewContext({
      input: { waitMs: 1000, ...input }, vars: state.vars, page, signal: state.abort.signal, helpers, Date: { now: () => state.at }
    })
    return structuredClone(output)
  }
  return state
}

async function ready() {
  const fake = mock()
  assert.equal((await fake.run('resolve', profile)).state, 'ok')
  assert.equal((await fake.run('open', { uid })).state, 'ready')
  assert.equal(fake.calls.at(-1), 'https://www.tiktok.com/messages?lang=vi-VN&u=' + uid)
  return fake
}

async function main() {
  const expected = { state: 'ok', recipient: { uid, username: 'shop', nickname: 'Shop ABC' }, self: { uid: self.uid, username: self.uniqueId } }
  const fake = mock()
  assert.deepEqual(await fake.run('resolve', profile), expected)
  assert.deepEqual(await fake.run('resolve', video), expected)
  assert.equal(fake.calls.at(-1), video.videoUrl.replace('/photo/', '/video/'))
  fake.videoId = '7350000000000000002'
  assert.equal((await fake.run('resolve', video)).state, 'error_page')
  fake.author.privateAccount = true
  assert.equal((await fake.run('resolve', profile)).state, 'private')
  fake.author = null
  assert.equal((await fake.run('resolve', profile)).state, 'not_found')
  fake.self = null
  assert.equal((await fake.run('resolve', profile)).state, 'logged_out')
  fake.notices.add('tiktok_captcha')
  assert.equal((await fake.run('resolve', profile)).state, 'challenge')
  console.log('PASS resolve đọc UID dạng chuỗi, kiểm mã video và mở bài ảnh qua /video/')

  for (const [name, state] of Object.entries({
    TiktokDmCannotMessageNotice: 'not_allowed', TiktokDmSuspendedNotice: 'suspended', TiktokDmChallengeTitle: 'challenge', TiktokDmErrorPage: 'error_page'
  })) {
    const f = mock()
    f.notices.add(name)
    assert.equal((await f.run('open', { uid })).state, state)
  }
  const wrong = mock()
  wrong.conv = '0:1:5555:' + uid
  assert.equal((await wrong.run('open', { uid })).state, 'no_textbox')
  for (const existing of ['draft', 'modal']) {
    const f = mock()
    if (existing === 'draft') f.box.innerText = 'nháp từ trước'
    else { f.modal = 1; f.disabled = true }
    assert.equal((await f.run('open', { uid })).state, 'no_textbox')
    assert.equal(f.vars.tiktokDmUid, null)
    assert.equal(f.calls.length, 1)
  }
  const draft = await ready()
  draft.box.innerText = 'nháp'
  assert.equal((await draft.run('type', { text })).ok, false)
  assert.equal(draft.box.innerText, 'nháp')
  draft.notices.add('tiktok_captcha')
  await assert.rejects(draft.run('type', { text }), /tiktok_dm_challenge/)
  console.log('PASS chặn nhầm đoạn chat, bảo toàn nháp và nhận diện thông báo trước khi gõ')

  for (const outcome of ['sent', 'blocked', 'rate_limited', 'warn', 'timeout']) {
    const f = await ready()
    f.rows.push({ id: '100', text }, { id: '101', text, other: true })
    assert.deepEqual(await f.run('type', { text }), { ok: true, typed: text })
    assert.deepEqual(f.calls.slice(2), ['focus', 'insertText'])
    f.outcome = outcome
    if (outcome === 'timeout') f.notices.add('TiktokDmRateLimitedNotice')
    const status = outcome === 'timeout' || outcome === 'warn' ? 'unknown' : outcome
    assert.deepEqual(await f.run('submit', { text }), { status })
    assert.deepEqual(f.calls.slice(4), ['focus', 'Enter'])
  }
  const stale = await ready()
  await stale.run('type', { text })
  assert.equal((await stale.run('submit', { text: text.replace('\n', ' ') })).status, 'unknown')
  stale.conv = null
  assert.equal((await stale.run('submit', { text })).status, 'unknown')
  assert.ok(!stale.calls.includes('Enter'))
  console.log('PASS Draft.js, một lần Enter, đúng người và tin mới, bỏ qua cảnh báo cũ')

  const remount = await ready()
  remount.rows.push({ id: '123', other: true, text: 'Tin trước đó' })
  remount.tick = s => {
    if (s.box.innerText) s.box.innerText = text.replace('\n', '\r\n\t ')
    if (s.rows[1]?.id) {
      s.rows = s.rows.map(r => ({ ...r, text: r.text.replace(/\s+/g, ' ') }))
      s.tick = undefined
    }
  }
  assert.deepEqual(await remount.run('type', { text }), { ok: true, typed: text })
  assert.deepEqual(await remount.run('submit', { text }), { status: 'sent' })
  assert.equal(remount.tick, undefined)
  assert.equal(remount.vars.tiktokDmAnchor, remount.rows[1].id)
  assert.equal(remount.rows[1].text, text.replace('\n', ' '))
  const wrongDraft = await ready()
  wrongDraft.tick = s => { if (s.box.innerText) s.box.innerText = text.replace('Shop ABC', 'ShopABC') }
  assert.equal((await wrongDraft.run('type', { text })).ok, false)
  assert.ok(!wrongDraft.calls.includes('Enter'))
  console.log('PASS dựng lại cả danh sách khi có mã, gộp khoảng trắng của Draft.js và bong bóng, giữ đúng từng chữ')

  for (const lateNotice of ['TiktokDmRateLimitedNotice', 'TiktokDmBlockedNotice']) {
    for (const outcome of ['sent', 'timeout']) {
      const f = Object.assign(await ready(), { lateNotice, outcome })
      const old = { id: '123', text }
      f.rows.push(old)
      f.tick = s => { if (s.at - s.clickedAt >= 240) old.notice = lateNotice }
      assert.equal((await f.run('type', { text })).ok, true)
      assert.equal((await f.run('submit', { text })).status, outcome === 'sent' ? 'sent' : 'unknown')
      assert.equal(old.notice, lateNotice)
      assert.equal((await f.run('submit', { text })).status, 'unknown')
      assert.equal(f.calls.filter(x => x === 'Enter').length, 1)
    }
  }
  for (const changed of [
    { text: text.replace('\n', '') }, { text: text + '!' }, { other: true }, { text: null, image: true }
  ]) {
    const f = await ready()
    f.tick = s => { if (s.clickedAt) Object.assign(s.rows[0], changed) }
    assert.equal((await f.run('type', { text })).ok, true)
    assert.equal((await f.run('submit', { text })).status, 'unknown')
  }
  const conflict = await ready()
  conflict.outcome = 'rate_limited'
  conflict.tick = s => { if (s.at - s.clickedAt >= 2000) s.rows[0].id = '5555' }
  assert.equal((await conflict.run('type', { text })).ok, true)
  assert.equal((await conflict.run('submit', { text })).status, 'unknown')
  // Dựng lại danh sách kèm thay đổi nội dung, mất mốc hoặc đổi mã giữa hai lần đọc.
  for (const change of ['differentText', 'lostAnchor', 'changedId', 'extraRow']) {
    const f = await ready()
    f.rows.push({ id: '123', other: true, text: 'Tin trước đó' })
    f.tick = s => {
      if (!(s.at - s.clickedAt >= (change === 'changedId' ? 500 : 240))) return
      if (change === 'differentText') s.rows[1] = { text: text + '!', notice: 'TiktokDmRateLimitedNotice' }
      if (change === 'lostAnchor') s.rows = [{ text, notice: 'TiktokDmBlockedNotice' }]
      if (change === 'changedId') s.rows[1] = { text, id: '1042' }
      if (change === 'extraRow') s.rows.push({ text, id: '1099' })
      s.tick = undefined
    }
    assert.equal((await f.run('type', { text })).ok, true)
    assert.equal((await f.run('submit', { text })).status, 'unknown')
    assert.equal(f.tick, undefined)
  }
  console.log('PASS cảnh báo cũ tải muộn không gây gửi lại, chữ phải khớp, biên nhận mâu thuẫn trả không rõ')

  const files = Array.from({ length: 9 }, (_, i) => i + '.png')
  const prepare = (f, selected = files, sentText = '') => f.run('images', { phase: 'prepare', prepareFiles: selected, text: sentText })
  const send = (f, selected = files) => f.run('images', { phase: 'send', files: selected })
  const single = files.slice(0, 1)
  const media = await ready()
  assert.equal((await prepare(media, [...files, '10.png'])).status, 'failed')
  assert.equal((await media.run('images', { files })).status, 'failed')
  assert.equal((await send(media)).status, 'failed')
  assert.deepEqual(await prepare(media), { status: 'ready', sent: 0 })
  assert.deepEqual(media.calls.slice(2), ['chooseFiles'])
  assert.deepEqual(await send(media), { status: 'sent', sent: 9 })
  assert.equal((await send(media)).status, 'failed')
  assert.equal((await prepare(media)).status, 'failed')
  assert.deepEqual(media.calls.slice(2), ['chooseFiles', 'scroll', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
  for (const outcome of ['rate_limited', 'blocked']) {
    const refused = Object.assign(await ready(), { outcome })
    assert.equal((await prepare(refused)).status, 'ready')
    await assert.rejects(send(refused), new RegExp('tiktok_dm_' + outcome))
  }
  for (const change of [{ switchOnUpload: true }, { selected: 1 }, { noCount: true }, { disabled: true },
    { failChooser: true }, { fileCount: 1 }, { abortOnDialog: true }]) {
    const fail = Object.assign(await ready(), change)
    assert.deepEqual(await prepare(fail), { status: 'failed', sent: 0 })
    assert.equal((await send(fail)).status, 'failed')
    assert.ok(!fail.calls.includes('click'))
  }
  for (const change of [{ switchBeforeClick: true }, { switchOnMouseDown: true }, { changeCount: true }, { button: null }]) {
    const fail = await ready()
    assert.equal((await prepare(fail)).status, 'ready')
    Object.assign(fail, change)
    assert.deepEqual(await send(fail), { status: 'unknown', sent: 0 })
    assert.ok(!fail.calls.includes('click'))
  }
  const wrongFiles = await ready()
  assert.equal((await prepare(wrongFiles)).status, 'ready')
  assert.equal((await send(wrongFiles, [...files].reverse())).status, 'failed')
  assert.ok(!wrongFiles.calls.includes('click'))
  console.log('PASS chuẩn bị ảnh không gửi, từ chối chọn sai tệp, sai số lượng, sai nút và sai đoạn chat')

  for (const kind of ['text', 'image']) {
    const old = { id: '99', ...(kind === 'text' ? { text } : { image: true }) }
    const direct = Object.assign(await ready(), { outcome: 'direct' })
    direct.rows.push({ id: '100', other: true, text: 'Chào' })
    if (kind === 'text') {
      assert.equal((await direct.run('type', { text })).ok, true)
      assert.equal((await direct.run('submit', { text })).status, 'sent')
    } else {
      assert.equal((await prepare(direct, single)).status, 'ready')
      assert.deepEqual(await send(direct, single), { status: 'sent', sent: 1 })
    }
    for (const when of ['settling', 'beforeAnchor', 'afterAnchor', 'empty', 'missingAnchor']) {
      const f = Object.assign(await ready(), { outcome: 'timeout' })
      const anchored = ['beforeAnchor', 'afterAnchor', 'missingAnchor'].includes(when)
      if (anchored) f.rows.push({ id: '100', other: true, text: 'Chào' })
      f.tick = s => {
        if (when === 'settling' ? s.at >= 5500 : s.at - s.clickedAt >= 500) {
          if (when === 'missingAnchor') s.rows.length = 0
          if (when === 'afterAnchor') s.rows.push(old)
          else s.rows.unshift(old)
          s.tick = undefined
        }
      }
      if (kind === 'text') {
        assert.equal((await f.run('type', { text })).ok, true)
        assert.equal((await f.run('submit', { text })).status, 'unknown')
      } else {
        assert.equal((await prepare(f, single)).status, 'ready')
        assert.deepEqual(await send(f, single), { status: 'unknown', sent: 0 })
      }
      assert.equal(f.tick, undefined)
      if (when === 'settling') assert.ok(f.clickedAt >= 7000)
    }
  }
  for (const changed of [{ image: false }, { other: true }, { sticker: true }, { video: true }]) {
    const f = await ready()
    f.tick = s => { if (s.clickedAt) Object.assign(s.rows[0], changed) }
    assert.equal((await prepare(f, single)).status, 'ready')
    assert.deepEqual(await send(f, single), { status: 'unknown', sent: 0 })
  }
  const lostReceipt = await ready()
  lostReceipt.tick = s => {
    if (!s.clickedAt) return
    const age = s.at - s.clickedAt
    if (age <= 80) s.rows = [{ id: '100', image: true }]
    else if (age <= 160) s.rows = [{ image: true }, { image: true }]
    else for (const row of s.rows) row.notice = 'TiktokDmRateLimitedNotice'
  }
  assert.equal((await prepare(lostReceipt, files.slice(0, 2))).status, 'ready')
  assert.equal((await send(lostReceipt, files.slice(0, 2))).status, 'unknown')
  for (const mode of ['tooFew', 'tooMany', 'duplicateId']) {
    const f = await ready()
    f.tick = s => {
      if (!s.clickedAt) return
      if (mode === 'tooFew') s.rows.length = 1
      if (mode === 'tooMany') s.rows.push({ id: '321', image: true })
      if (mode === 'duplicateId') s.rows[1].id = s.rows[0].id
    }
    assert.equal((await prepare(f)).status, 'ready')
    assert.equal((await send(f)).status, 'unknown')
  }
  console.log('PASS lịch sử chữ và ảnh tải muộn, thiếu mốc, ảnh đại diện, sticker, lô thiếu/thừa hoặc trùng mã đều không được tính đã gửi')

  const unexpectedDialog = await ready()
  assert.ok((await unexpectedDialog.run('type', { text })).ok)
  unexpectedDialog.modal = 1
  assert.equal((await unexpectedDialog.run('submit', { text })).status, 'unknown')
  assert.ok(!unexpectedDialog.calls.includes('Enter'))
  for (const outcome of ['blocked', 'rate_limited', 'timeout']) {
    const f = Object.assign(await ready(), { outcome })
    assert.ok((await f.run('type', { text })).ok)
    assert.equal((await prepare(f, single, text)).status, 'failed')
    assert.equal((await f.run('submit', { text })).status, outcome === 'timeout' ? 'unknown' : outcome)
    assert.equal((await prepare(f, single, text)).status, 'failed')
    assert.ok(!f.calls.includes('chooseFiles'))
  }
  for (const change of ['missingText', 'newDraft', 'failedChooser']) {
    const f = await ready()
    assert.ok((await f.run('type', { text })).ok)
    assert.equal((await f.run('submit', { text })).status, 'sent')
    if (change === 'missingText') f.rows = []
    if (change === 'newDraft') f.box.innerText = 'Nháp mới'
    if (change === 'failedChooser') f.failChooser = true
    assert.equal((await prepare(f, single, text)).status, 'failed')
    assert.equal(f.calls.includes('chooseFiles'), change === 'failedChooser')
    assert.ok(!f.calls.includes('click'))
    assert.equal((await f.run('submit', { text })).status, 'unknown')
    assert.equal(f.calls.filter(call => call === 'Enter').length, 1)
  }
  for (const imageOutcome of ['sent', 'rate_limited']) {
    const f = Object.assign(await ready(), { imageOutcome })
    assert.ok((await f.run('type', { text })).ok)
    assert.equal((await f.run('submit', { text })).status, 'sent')
    assert.equal((await prepare(f, single, text)).status, 'ready')
    assert.ok(!f.calls.includes('click'))
    if (imageOutcome === 'sent') assert.deepEqual(await send(f, single), { status: 'sent', sent: 1 })
    else await assert.rejects(send(f, single), /tiktok_dm_rate_limited/)
    assert.deepEqual(f.calls.filter(call => ['chooseFiles', 'Enter', 'click'].includes(call)), ['Enter', 'chooseFiles', 'click'])
  }
  console.log('PASS chỉ mở hộp ảnh sau biên nhận chữ, giữ tín hiệu giới hạn ảnh, không Enter lại khi chuẩn bị ảnh lỗi')

  const result = require('esbuild').buildSync({
    entryPoints: [join(__dirname, '../../src/main/engineAdapters/facebook/pageTrace.ts')], platform: 'node', format: 'cjs',
    bundle: true, write: false
  })
  const traceModule = { exports: {} }
  vm.runInNewContext(result.outputFiles[0].text, { module: traceModule, require, performance })
  const { tracePage, PageTrace } = traceModule.exports
  const trace = new PageTrace()
  const page = tracePage({ chooseFiles: () => new Promise(() => {}) }, trace)
  const pending = page.chooseFiles(selectors.TiktokDmMediaButton, ['/tmp/anh.jpg'])
  assert.equal(trace.abandonPending('Trang đã đóng'), 1)
  await assert.rejects(pending, /Trang đã đóng/)
  assert.equal(trace.snapshot().ops[0].op, 'chooseFiles')
  assert.ok(!JSON.stringify(trace.snapshot()).includes('/tmp/anh.jpg'))
  console.log('PASS khép thao tác chọn tệp đang chờ khi trang ngầm đóng, không ghi đường dẫn tệp')
}

module.exports = { mock }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
