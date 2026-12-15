// Kiểm V773 (12/12/2026), dựng từ bài kiểm V772. Không chạm DB thật, không vào Facebook: mọi yêu cầu mạng của trình duyệt đều do bài kiểm trả lời.
// Danh sách hội thoại giả theo Page thật 12/12: danh sách đầy đủ xếp theo tin mới nhất (khách vừa nhắn trên cùng), mỗi dòng có tên và
// data-maiba-contact-id = selected_item_id khi mở; bấm kết quả tìm kiếm thì danh sách lọc còn một dòng không mang mã người, có thể chậm.
// A. PostgreSQL 17 cục bộ: nguyên văn migration / bản gỡ.
// B. Chromium: nguyên code khối 2885 trên hộp thư giả ở đúng địa chỉ business.facebook.com. Trang giả dựng theo DOM thật lúc kẹt:
//    mỗi kết quả tìm kiếm là một khung _7znk, khung giữa kẹt thì cột phải vẫn hiện tên. Thử trên Page thật 12/12: bấm kết quả chỉ lọc ra dòng
//    hội thoại của người đó, bấm dòng ấy mới mở và đổi selected_item_id; ô tìm kiếm khớp từng chữ, không kể thứ tự và dấu, không nhận tên đệm.
// C. Cố tình làm hỏng từng chốt: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v773-smoke.cjs        (V773_ONLY=sql | chromium | mutate, V773_PART=i/n)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { ELEMENTS } = require('./v709-smoke.cjs')
const V730 = require('../../migrations/snapshots/fb-page-inbox-conversation-xpath-v730/apply-receipt.json')
const { LIVE } = require('../build-v591-sql.cjs')
const V = require('../build-v773-sql.cjs')

const elements = new Map(ELEMENTS).set('FbPageInboxConversationResult', V730.postflight_live.element.xpath)
const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V773_ONLY || ''

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  const { connect, stop } = startCluster({ port: Number(process.env.V773_TEST_PORT || 55773), label: 'aka-v773-', timeoutMs: 90000 })
  const db = await connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (name text);
      CREATE TABLE auto_blocks (id bigint PRIMARY KEY, name text, code text, updated_at timestamptz);
      CREATE TABLE auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint);
      CREATE TABLE auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, action_code text, commit_level int, reviewed_code_md5 text, updated_at timestamptz);
      INSERT INTO auto_engine_block_copies VALUES (2885, 2679);
      INSERT INTO auto_engine_block_steps VALUES (20,2885,'fb_message_page_inbox_customer',1,'${V.BLOCK.oldMd5}'),(21,1,'khac',3,'x')`)
    await db.query("INSERT INTO auto_blocks VALUES (2679,'fb_send_page_inbox_message',$1),(2885,$2,$3),(1,'khac','return 1')",
      [LIVE.block.code, V.BLOCK.name, V.OLD_CODE])
    const state = async () => (await db.query(`SELECT b.id::int, md5(b.code) code, (SELECT json_agg(s.reviewed_code_md5) FROM auto_engine_block_steps s
      WHERE s.block_id=b.id) steps FROM auto_blocks b ORDER BY b.id`)).rows
    const before = await state()
    const refused = async (script, pattern) => {
      await assert.rejects(db.query(script), pattern)
      await db.query('ROLLBACK')
    }
    await refused(V.rollback, /block hoặc bước/)
    for (const [update, pattern] of [
      ["INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v773_other')", /trong sổ/],
      ["UPDATE auto_blocks SET code=code||' ' WHERE id=2885", /block hoặc bước/],
      ["UPDATE auto_blocks SET code=code||' ' WHERE id=2679", /block hoặc bước/],
      ['UPDATE auto_engine_block_steps SET commit_level=2 WHERE id=20', /block hoặc bước/],
      ["UPDATE auto_engine_block_steps SET reviewed_code_md5='x' WHERE id=20", /block hoặc bước/],
      ["INSERT INTO auto_engine_block_steps VALUES (22,2885,'khac',1,'x')", /block hoặc bước/]
    ]) {
      await refused(V.migration.replace('BEGIN;', `BEGIN; ${update};`), pattern)
      assert.deepEqual(await state(), before)
    }
    await db.query(V.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual(await state(), before)
    await db.query(V.migration)
    assert.deepEqual(await state(), before.map(b => b.id === 2885 ? { ...b, code: V.NEW_MD5, steps: [V.NEW_MD5] } : b))
    assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2885')).rows[0].code, V.NEW_CODE)
    await refused(V.migration, /block hoặc bước/)
    await db.query('INSERT INTO supabase_migrations.schema_migrations VALUES ($1)', [V.NAME])
    await db.query(V.rollback)
    assert.deepEqual(await state(), before)
    assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2885')).rows[0].code, V.OLD_CODE)
    assert.equal((await db.query('SELECT * FROM supabase_migrations.schema_migrations')).rowCount, 0)
    await refused(V.rollback, /block hoặc bước/)
    await db.query(V.migration)
    assert.equal((await state()).find(b => b.id === 2885).code, V.NEW_MD5)
    console.log('PASS PostgreSQL: từ chối nguồn lệch và chạy lặp, chạy thử ROLLBACK, áp dụng, gỡ về đúng từng byte, áp dụng lại')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---------------------------------------------------------------- B. Hộp thư giả
const PAGE_UID = '11111111111234'
const BASE = 'https://business.facebook.com/latest/inbox/all'
const NAME = 'Khách Cần Nhắn'
const A = { id: '100000000000001', name: 'Khách Trước Đó' }
const B = { id: '100000000000002', name: NAME }
const C = { id: '100000000000003', name: 'Người Khác Hẳn' }
const D = { id: '100000000000004', name: NAME }
const PEOPLE = [A, B, C]
// middle: Facebook chỉ tìm ra người này theo chữ đầu và chữ cuối, không nhận cả tên đệm.
const M = { ...B, middle: true }
const M2 = { ...D, middle: true }
const S = { id: B.id, name: 'Khách Nhắn' }
// Bản ghi cuộc trò chuyện trong mã trang (theo Page thật 15/12): thẻ script JSON chứa chuỗi JSON của các lời gọi deleteThenInsertThread, mỗi lời gọi
// 90 tham số, tham số 7 là mã người, tham số 63 là số trong mã cuộc trò chuyện (t_...). shape đổi vị trí / kiểu để thử khi Facebook đổi dạng.
function threadScripts(records, shape) {
  if (!records || !records.length) return ''
  const call = ([uid, thread]) => {
    const args = Array.from({ length: 90 }, () => [9])
    args[0] = [19, '1765432100000']; args[3] = 'Tin gần nhất'; args[20] = true; args[30] = 0
    args[shape === 'moved' ? 5 : 7] = [19, uid]
    if (thread) args[shape === 'moved' ? 70 : 63] = shape === 'plain' ? thread : [19, thread]
    return [5, 'deleteThenInsertThread', ...args]
  }
  const payload = JSON.stringify({ name: null, step: [1, [1, [4, 0, 1, [5, 'truncateTablesForSyncGroup', [9]]], ...records.map(call)]] })
  const filler = 'x'.repeat(shape === 'short' ? 0 : 10)
  const box = { require: [['ScheduledServerJS', 'handle', null, [{ __bbox: { require: [['RelayPrefetchedStreamCache', 'next', [], ['adp', { __bbox: { result: { data: { viewer: { lightspeed_web_request: { payload, filler } } } } } }]]] } }]]] }
  return '<script type="application/json" data-sjs>' + JSON.stringify({ require: [] }) + '</script><script type="application/json" data-sjs>' + JSON.stringify(box).replace(/</g, '\\u003C') + '</script>'
}
// Mọi thứ phụ thuộc thời gian do bài kiểm gọi __tick(giờ giả) trước mỗi lần khối đọc trang.
function inboxHtml(world) {
  return `<!doctype html><html><head><meta charset="utf-8">${threadScripts(world.pageThreads, world.threadShape)}</head><body>
<i class="img sp_eC3AlU9C1ar_1_5x sx_122ae6" id="searchBtn">?</i><input placeholder="Tìm kiếm" id="search"><div aria-label="Xóa" id="clear" style="display:none">x</div>
<div data-pagelet="GenericBizInboxThreadListViewBody"><div id="results"></div><div id="rows"></div><div role="progressbar">Danh sách còn tải</div></div>
<div role="button" aria-label="Đóng" id="close">x</div>
<div data-pagelet="BizInboxDetailViewHeaderSectionWrapper" id="head"></div>
<div data-pagelet="BizInboxDetailSectionWrapper">${world.detail == null ? '<div id="pane"></div><div role="textbox" contenteditable="true" id="box"></div><div role="button" id="send">Gửi</div>' : '<div id="pane" hidden></div>' + world.detail}${world.postDetail ? '<div data-pagelet="BizP13NInboxFBPostDetailView"><div class="uiScrollableAreaContent" id="postComments">' + Array.from({ length: world.postDetail }, (_, i) => '<div role="presentation" data-comment="' + i + '"><span>' + (i ? 'Người Bình Luận ' + i : NAME) + '</span><div>Hay quá</div></div>').join('') + '</div></div>' : ''}</div>
<div data-pagelet="BusinessCometInboxContextCardInnerContainer"><div role="heading" aria-level="3" id="card"></div><div role="heading" aria-level="3">Giới thiệu</div></div>
<script>(() => {
  const world = ${JSON.stringify(world)}, people = world.people, w = world.load
  const $ = id => document.getElementById(id)
  const fold = s => String(s).normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim()
  let picked = null, filtered = false, current = null, now = world.now, selectedAt = now, searches = 0, searchedAt = now
  let pickedAt = null, ignored = 0, rowsNow = []
  // Danh sách đầy đủ: khách vừa nhắn (đang mở) trên cùng. Lọc xong (sau filterDelay ms kể từ lúc bấm kết quả) còn một dòng không mang mã.
  const POST = { id: '900000000000001', name: 'Ưu đãi đặc biệt cho khách hàng thân thiết, đăng ký ngay hôm nay để nhận quà tặng và tư vấn miễn phí', comment: true }
  const OTHER = { id: '900000000000002', channel: 'WHATSAPP' }
  const recent = (world.recent || [world.before, ...people.map(p => p.id).filter(id => id !== world.before)])
    .map(id => people.find(p => p.id === id)).filter(Boolean)
  const listFiltered = () => !!picked && world.filterDelay !== 'never' && now - pickedAt >= (world.filterDelay || 0)
  const renderRows = () => {
    // emptyList: Page không còn cuộc trò chuyện với người tìm ra, danh sách đã lọc trống (ảnh chẩn đoán yêu cầu 117).
    // sections (ảnh chẩn đoán yêu cầu 120): danh sách đã lọc chia mục; messenger dòng Messenger cùng tên (dòng thứ hai trở đi là người khác trùng tên),
    // comments dòng bình luận dưới bài viết cùng tên khách. Bấm dòng bình luận mở bài viết của Page, không phải hội thoại Messenger.
    const sec = listFiltered() && !world.emptyList && world.sections
    const messengerRows = !sec ? [] : Array.from({ length: sec.messenger ?? 1 }, (_, i) => ({ id: '', name: world.rowName ?? picked.name, person: i ? { id: '10000000000009' + i, name: picked.name } : picked }))
    const commentRows = !sec ? [] : Array.from({ length: sec.comments || 0 }, () => ({ id: '', name: picked.name, person: POST }))
    // other: mục khác (ví dụ WhatsApp) có hội thoại cùng tên khách; bấm vào mở hội thoại kênh đó.
    const otherRows = !sec?.other ? [] : Array.from({ length: sec.other.count || 1 }, () => ({ id: '', name: picked.name, person: { ...OTHER, name: picked.name } }))
    const list = sec ? messengerRows.concat(otherRows, commentRows)
      : listFiltered() ? (world.emptyList ? [] : [{ id: '', name: world.rowName ?? picked.name, person: picked }]) : recent.map(p => ({ id: p.id, name: p.name, person: p }))
    const key = JSON.stringify(list.map(r => [r.id, r.name, r.person.id]))
    if (key === renderRows.key) return
    renderRows.key = key
    rowsNow = list
    const rowHtml = (r, i) => '<div role="presentation" data-i="' + i + '"' + (r.id ? ' data-maiba-contact-id="' + r.id + '"' : ' class="_at41"') + '><div>'
      + (world.nested ? '<div role="presentation"><span></span></div>' : '<span></span>') + '</div><div>Tin gần nhất</div></div>'
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    const section = (label, part, from) => part.length ? '<div><div>' + esc(label) + '</div>' + part.map((r, i) => rowHtml(r, from + i)).join('') + '</div>' : ''
    $('rows').innerHTML = !sec ? list.map(rowHtml).join('')
      : section(sec.messengerLabel || 'CUỘC TRÒ CHUYỆN TRÊN MESSENGER', messengerRows, 0)
        + section(sec.other?.label || '', otherRows, messengerRows.length)
        + section(sec.commentLabel || 'Bài viết & bình luận trên Facebook', commentRows, messengerRows.length + otherRows.length)
    Array.from($('rows').querySelectorAll('[data-i]')).forEach(el => { el.querySelector('span').textContent = list[Number(el.dataset.i)].name })
    // Trang thật gắn dữ liệu của dòng đã lọc vào phần tử: mã người nằm ở customerComm.target_id, hai tầng phía trên dòng.
    Array.from($('rows').querySelectorAll('[data-i]')).forEach(el => attach(el, 2, { customerComm: { target_id: uidShown(list[Number(el.dataset.i)].person.id, Number(el.dataset.i)) } }))
  }
  // uidMode: none không gắn dữ liệu, same mọi phần tử cùng một mã, bad mã không phải số, deep dữ liệu nằm quá sâu.
  const uidShown = (id, i) => world.uidMode === 'same' ? '${B.id}' : world.uidMode === 'bad' ? 'u' + id : world.uidMode === 'swap' ? (i === 0 ? '${D.id}' : i === 1 ? '${B.id}' : id) : id
  const attach = (el, level, props) => {
    if (world.uidMode === 'none') return
    let fiber = { memoizedProps: props, return: null }
    for (let i = 0; i < (world.uidMode === 'deep' ? 12 : level); i++) fiber = { memoizedProps: i % 2 ? null : {}, return: fiber }
    el['__reactFiber$bai-kiem'] = fiber
    el['__reactProps$bai-kiem'] = {}
  }
  const setUrl = person => {
    if (w.keepUrl || (world.n === 0 && world.keepUrlOnClick && current)) return
    const q = new URLSearchParams({ asset_id: w.assetId || '${PAGE_UID}', mailbox_id: '${PAGE_UID}', selected_item_id: person.id, thread_type: w.threadType || (person.comment ? 'FB_COMMENT' : person.channel || 'FB_MESSAGE') })
    history.replaceState(null, '', '/latest/inbox/all?' + q)
  }
  const select = person => { setUrl(person); current = person; selectedAt = now; paint() }
  $('rows').addEventListener('click', e => {
    const el = e.target.closest('[data-i]'); if (!el) return
    if (ignored < (world.ignoreRowClicks || 0)) { ignored++; window.__log('row-ignored'); return }
    window.__log('row'); select(world.rowOpens ? people.find(p => p.id === world.rowOpens) : rowsNow[Number(el.dataset.i)].person)
  })
  // ready: số ms từ lúc chọn tới khi khung giữa tải xong (null = kẹt mãi). while: tiêu đề trong lúc kẹt.
  const paint = () => {
    const first = current && world.n === 0 && current.id === world.before && !world.beforeStuck
    const ready = first || (w.ready !== null && now - selectedAt >= (w.ready || 0))
    const title = !current ? '' : ready ? (w.title || current.name) : (w.while ?? 'Messenger User')
    $('head').innerHTML = title ? '<div class="_4ik4 _4ik5"></div>' : '<div data-visualcompletion="ignore"></div>'
    if (title) $('head').firstChild.textContent = title
    if (w.twoTitles && title) $('head').append($('head').firstChild.cloneNode(true))
    $('pane').innerHTML = ready && !w.busy ? '<p>Tin cũ</p>' : '<div data-visualcompletion="loading-state"><span role="progressbar" aria-busy="true">Đang tải</span></div>'
    $('card').textContent = !current ? '' : 'card' in w && !first ? w.card : current.name
    renderRows()
  }
  const found = (p, q) => {
    const words = fold(p.name).split(' '), index = p.middle ? [words[0], words.at(-1)] : words
    return q.split(/ +/).every(part => index.some(word => word.startsWith(part)))
  }
  const search = $('search')
  const render = () => {
    if (filtered && search.value) return
    filtered = false
    $('clear').style.display = search.value ? 'block' : 'none'
    const q = fold(search.value), modes = w.search || world.search, mode = modes?.[Math.min(searches, modes.length) - 1] || 'ok'
    const late = mode === 'late' && now - searchedAt < 5500
    $('results').innerHTML = !q || mode === 'blank' || late ? '' : mode === 'none' ? '<span class="x1">Không tìm thấy kết quả</span>'
      : people.filter(p => mode === 'others' ? p.id !== '${B.id}' : found(p, q) || (world.crowd && p !== people[0]))
        .map(p => '<div class="_7znk" data-id="' + p.id + '"' + (p.hidden ? ' style="display:none"' : '') + '><div><span>' + p.name + '</span>' + (p.twice ? '<span>' + p.name + '</span>' : '') + '</div></div>').join('')
    // Trang thật gắn dữ liệu của từng người vào khung kết quả: mã người nằm ở entry.messengerThreadID, một tầng phía trên khung.
    Array.from($('results').querySelectorAll('._7znk')).forEach((el, i) => attach(el, 1, { entry: { messengerThreadID: uidShown(el.dataset.id, i) } }))
  }
  search.addEventListener('input', () => { if (search.value) { searches++; searchedAt = now; window.__log('search') } render() })
  $('clear').addEventListener('click', () => { search.value = ''; picked = null; pickedAt = null; render(); renderRows() })
  if (world.brokenSearch) new MutationObserver(() => { if (searches >= 1) { search.remove(); $('searchBtn').remove(); $('clear').remove() } }).observe($('clear'), { attributes: true })
  $('results').addEventListener('mouseup', e => {
    const root = e.target.closest('._7znk'); if (!root) return
    window.__log('pick:' + root.dataset.id)
    picked = people.find(p => p.id === root.dataset.id)
    search.value = picked.name; $('results').innerHTML = ''; filtered = true; pickedAt = now; renderRows()
  })
  $('close').addEventListener('click', () => window.__log('close'))
  $('postComments')?.addEventListener('click', () => window.__log('post-comment'))
  $('box')?.addEventListener('paste', e => window.__log('type:' + current.id + ':' + e.clipboardData.getData('text/plain')))
  $('send')?.addEventListener('click', () => window.__log('send:' + current.id))
  window.__tick = t => { now = t; paint(); render() }
  window.__switch = id => select(people.find(p => p.id === id))
  const asked = new URLSearchParams(location.search).get('selected_item_id')
  const start = people.find(p => p.id === (w.opens || asked || world.before))
  if (start) select(start)
})()</script></body></html>`
}

// times: giờ giả (ms) kể từ lúc khối xoá xong ô tìm kiếm. loads[0]: trang đang mở; loads[1]: trang sau khi mở lại.
// loads[i].search: cách ô tìm kiếm trả lời ở riêng lần tải đó (thay scenario.search; số lần tìm tính lại từ đầu mỗi lần tải trang).
async function run(tab, code, scenario) {
  const { id = 77, people = PEOPLE, before = A.id, loads = [{}], nav = {}, abortAt, abortOnNavigate, on, epoch = Date.UTC(2026, 11, 20) } = scenario
  const block = new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)
  let now = epoch, n = 0, pending = null
  const log = [], navigations = [], reads = [], actions = []
  const ctrl = new AbortController()
  tab.log = text => log.push(text)
  tab.html = () => inboxHtml({ people, before, now, n, load: loads[Math.min(n, loads.length - 1)], search: scenario.search, crowd: scenario.crowd,
    keepUrlOnClick: scenario.keepUrlOnClick, beforeStuck: scenario.beforeStuck, rowOpens: scenario.rowOpens, brokenSearch: scenario.brokenSearch,
    filterDelay: scenario.filterDelay, recent: scenario.recent, rowName: scenario.rowName, ignoreRowClicks: scenario.ignoreRowClicks, nested: scenario.nested,
    detail: scenario.detail, emptyList: scenario.emptyList, sections: scenario.sections, postDetail: scenario.postDetail,
    uidMode: scenario.uidMode, pageThreads: scenario.pageThreads, threadShape: scenario.threadShape })
  // threads: { mã người: số của mã cuộc trò chuyện | null (mã trang không có bản ghi của người đó) | 'http' | 'hang' }. Mã trang tải theo một người còn có
  // bản ghi của những người khác (đầu danh sách), như Page thật.
  const fetches = []
  tab.fetchHtml = !scenario.threads ? null : url => {
    const uid = new URL(url).searchParams.get('selected_item_id')
    fetches.push(uid)
    const spec = scenario.threads[uid]
    if (spec === 'http') return { status: 500, body: 'lỗi' }
    if (spec === 'hang' || spec === undefined) return null
    const others = Object.entries(scenario.threads).filter(([id, thread]) => id !== uid && /^[0-9]+$/.test(String(thread)))
    return { status: 200, body: '<!doctype html><html><head>' + threadScripts((spec ? [[uid, spec]] : []).concat(others), scenario.threadShape) + '</head><body></body></html>' }
  }
  await tab.goto(`${BASE}?asset_id=${PAGE_UID}&selected_item_id=${before}&thread_type=FB_MESSAGE`)
  const vars = { inputDataId: id, inputDataName: scenario.name || NAME, inputDataUid: '98765432101234567', pageInboxPageUid: PAGE_UID, facebookStepMs: scenario.stepMs }
  if (scenario.thread) vars.inputDataConversationId = scenario.thread
  if (scenario.sendSameName !== undefined) vars.pageInboxSendSameName = scenario.sendSameName
  let start
  const elapsed = () => start === undefined ? -1 : now - start
  const tick = () => tab.evaluate(t => window.__tick && window.__tick(t), now)
  const helpers = {
    element: async key => { assert.ok(elements.has(key), key); return elements.get(key) },
    sleep: async ms => {
      if (ctrl.signal.aborted) throw new Error('Block bị huỷ trong khi sleep')
      if (pending) await pending
      if (vars.pageInboxHeaderCheck && start === undefined) start = now
      now += ms
      assert.ok(now - epoch < 300000, 'Bài kiểm: lượt chạy quá 5 phút')
      if (elapsed() >= abortAt || (scenario.abortOnSearch && log.filter(l => l === 'search').length >= scenario.abortOnSearch)) {
        ctrl.abort()
        throw new Error('Block bị huỷ trong khi sleep')
      }
    },
    log: text => log.push('log:' + text),
    prepareCampaignContent: async () => {
      log.push('prepare')
      if (on?.prepare) await tab.evaluate(person => window.__switch(person), on.prepare)
      return { content: 'Xin chào', media: scenario.media || [], variantIndex: 1 }
    }
  }
  const page = {
    getURL: () => tab.url(),
    navigate: async url => {
      navigations.push(url); n++
      if (n > 3) throw new Error('Bài kiểm: mở lại quá nhiều lần')
      if (abortOnNavigate) ctrl.abort()
      if (nav.fail) throw new Error("ERR_INTERNET_DISCONNECTED (-106) loading '" + url + "'")
      pending = tab.goto(url)
      await pending
      if (nav.never) return new Promise(() => {})
    },
    evaluate: async (body, ...args) => {
      const action = args[0]?.action
      actions.push(action)
      if (action === 'pickConversationRow' && scenario.abortOnPick && actions.filter(a => a === action).length >= scenario.abortOnPick) ctrl.abort()
      if (scenario.abortOnAction && action === scenario.abortOnAction) ctrl.abort()
      await tick()
      if (action === 'readText') reads.push(elapsed())
      if (on?.[action]) await tab.evaluate(person => window.__switch(person), on[action])
      if (on?.reading && action === 'readText' && n > 0) throw new Error('Execution context was destroyed')
      if (scenario.breakRetry && action === 'setSearchText' && log.includes('search')) throw new Error('Script failed to execute')
      const script = on?.paste && action === 'setMessageText'
        ? body.replace('dispatchPaste(el, payload.text', `dispatchPaste(el, payload.text`).replace("doc.execCommand('delete', false, null);", `doc.execCommand('delete', false, null); window.__switch(${JSON.stringify(on.paste)});`)
        : body
      const value = await tab.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${script} })()`)
      if (action === 'setMessageText' && on?.typed) await tab.evaluate(person => window.__switch(person), on.typed)
      return value
    },
    dropFileDeep: async () => { log.push('drop'); if (on?.dropped) await tab.evaluate(person => window.__switch(person), on.dropped) }
  }
  // Desktop sau 11.8.0: chụp mọi lượt không tìm thấy, trước khi dọn ô tìm kiếm.
  const shots = []
  if (scenario.capture) helpers.captureInboxSearchMiss = async () => {
    shots.push(await tab.evaluate(() => document.getElementById('search').value))
    if (scenario.capture === 'abort') ctrl.abort()
    if (scenario.capture === 'fail') throw new Error('không chụp được')
  }
  let result = null, error = null
  const realNow = Date.now()
  try { result = await block(page, helpers, vars, {}, ctrl.signal, { now: () => now }) } catch (e) { error = e.message }
  assert.ok(Date.now() - realNow < 60000)
  await pending // Lượt bị huỷ thoát ngay, trang vẫn tải nốt.
  const check = vars.pageInboxHeaderCheck
  const out = { result, error, log, shots, navigations, reads, check, reopen: check?.reopen, retry: result?.searchRetry, pick: result?.rowPick, fetches,
    rowClicks: log.filter(l => l === 'row').length,
    sent: log.filter(l => l.startsWith('send:')), typed: log.filter(l => l.startsWith('type:')), picks: log.filter(l => l.startsWith('pick:')),
    searches: log.filter(l => l === 'search').length, searchText: await tab.evaluate(() => document.getElementById('search')?.value ?? null) }
  // Danh sách lệnh trong trang chỉ để bài kiểm mới hỏi; không đếm khi so nguyên kết quả giữa hai bản khối (mỗi bản gọi lệnh khác nhau).
  Object.defineProperty(out, 'actions', { value: actions, enumerable: false })
  return out
}

const stuck = (more = {}) => ({ ready: null, ...more })
const sentTo = person => r => {
  assert.equal(r.error, null, r.error)
  assert.equal(r.result?.ok, true, JSON.stringify(r.result))
  assert.deepEqual([r.typed, r.sent], [[`type:${person.id}:Xin chào`], [`send:${person.id}`]], 'nhập đúng một lần, gửi đúng một lần, đúng người')
  assert.equal(r.check.state, 'match')
}
const notSent = (reason, opened) => r => {
  assert.deepEqual([r.typed, r.sent], [[], []], 'không được nhập hay gửi')
  if (reason instanceof RegExp) { assert.match(r.error || '', reason, JSON.stringify(r.result)); return }
  assert.equal(r.error, null)
  assert.equal(r.result?.reason, reason, JSON.stringify(r.result))
  assert.notEqual(r.result.ok, true)
  if (opened) assert.equal(r.result.openedName, opened)
}
const reopened = (result, { once = 1 } = {}) => r => {
  assert.equal(r.navigations.length, once, 'mở lại tối đa một lần')
  if (once) assert.equal(r.navigations[0], `${BASE}?asset_id=${PAGE_UID}&selected_item_id=${r.target || B.id}&thread_type=FB_MESSAGE`)
  assert.equal(r.reopen?.result, result, JSON.stringify(r.check))
}
const untouched = r => { assert.deepEqual(r.navigations, [], 'không được tải lại trang'); assert.ok(!r.reopen || r.reopen.result === 'skipped', JSON.stringify(r.reopen)) }
const FB24 = 'Messenger User'

const CASES = [
  // --- Không kẹt: như V767
  ['tải ngay', {}, sentTo(B), untouched, r => assert.deepEqual(r.reads, [5000]), r => assert.deepEqual(Object.keys(r.result).sort(), ['customerName', 'customerPsid', 'headerCheck', 'imageCount', 'ok', 'rowPick']),
    r => assert.deepEqual(r.pick, { rows: 1, matches: 1, clicks: 1, waitMs: 3000, single: false, opened: 'changed' })],
  ['36 khung kết quả, một người khớp', { crowd: true, people: [A, ...Array.from({ length: 35 }, (_, i) => ({ id: String(200000000000000 + i), name: 'Khách số ' + i })), B] }, sentTo(B), untouched, r => assert.equal(r.searches, 1)],
  ['tự tải xong ở lần đọc thứ hai', { loads: [{ ready: 11500 }] }, sentTo(B), untouched, r => assert.deepEqual(r.reads, [5000, 7000])],
  ['tên khác, đã tải xong', { loads: [{ title: 'Tên Khác' }] }, notSent('wrong_conversation', 'Tên Khác'), untouched],
  ['tên chung nhưng đã tải xong: không phải kẹt', { loads: [{ title: FB24 }] }, notSent('wrong_conversation', FB24), untouched],
  ['tên đúng mà khung giữa còn tải: không mở lại', { loads: [{ busy: true }] }, notSent(/Hội thoại chưa tải xong sau 15 giây/), untouched],
  // --- Kẹt rồi mở lại được
  ['kẹt tên chung, mở lại được', { loads: [stuck(), {}] }, sentTo(B), reopened('saved'), r => {
    assert.deepEqual([r.reopen.atMs, r.reopen.card, r.reopen.selected, r.reads.length], [7000, 'match', 'changed', 3])
    assert.ok(r.reopen.loadMs <= 500 && r.check.elapsedMs <= 16000, 'trang tải xong thì đi tiếp ngay, không chờ đủ hạn')
    assert.equal(r.check.recovered, true)
    assert.equal(r.searches, 1)
    assert.deepEqual(r.picks, [`pick:${B.id}`])
  }],
  ['kẹt tiêu đề trống, mở lại được', { loads: [stuck({ while: '' }), {}] }, sentTo(B), reopened('saved')],
  ['kẹt mà tiêu đề hiện tên người khác (như Page thật khi đường truyền đứng), mở lại được', { loads: [stuck({ while: 'Người Khác Hẳn' }), {}] }, sentTo(B), reopened('saved')],
  ['kẹt mãi ở tên người khác', { loads: [stuck({ while: 'Người Khác Hẳn' })] }, notSent('wrong_conversation', 'Người Khác Hẳn'), reopened('failed')],
  ['mở nhầm dòng của người khác mà khung còn tải: không mở lại', { rowOpens: C.id, loads: [stuck({ while: C.name })] }, notSent('wrong_conversation', C.name), untouched],
  ['kẹt, mở lại thì tải chậm rồi được', { loads: [stuck(), { ready: 15000 }] }, sentTo(B), reopened('saved')],
  ['kẹt, cột phải chưa hiện tên nhưng hội thoại vừa đổi', { loads: [stuck({ card: '' }), {}] }, sentTo(B), reopened('saved'), r => assert.equal(r.reopen.card, 'unknown')],
  ['kẹt ở hội thoại đã chọn sẵn từ trước, cột phải đúng tên', { before: B.id, beforeStuck: true, people: [B, A, C], loads: [stuck(), {}] }, sentTo(B), reopened('saved'),
    r => assert.deepEqual([r.reopen.selected, r.reopen.card], ['same', 'match'])],
  ['kẹt, trình duyệt không báo tải xong', { loads: [stuck(), {}], nav: { never: true } }, sentTo(B), reopened('saved'), r => assert.ok(r.reopen.loadMs >= 15000)],
  ['trùng tên: mở lại đúng người đã bấm', { people: [A, B, D], loads: [stuck(), {}] }, sentTo(B), reopened('saved'), r => assert.deepEqual(r.picks, [`pick:${B.id}`])],
  ['kẹt, có ảnh đính kèm', { loads: [stuck(), {}], media: ['/a.jpg'] }, sentTo(B), reopened('saved'), r => assert.equal(r.log.filter(l => l === 'drop').length, 1)],
  ['thời gian chờ cấu hình dài', { stepMs: 12000, loads: [stuck({ while: '' }), {}] }, notSent(/Không xác minh được người nhận|chưa tải xong/), r => assert.ok(r.navigations.length <= 1)],
  // --- Kẹt mà mở lại không được: kết quả như V767
  ['kẹt mãi tên chung', { loads: [stuck()] }, notSent('wrong_conversation', FB24), reopened('failed'), r => {
    assert.deepEqual([r.check.state, r.check.loading, r.result.ok], ['generic', true, undefined])
    assert.deepEqual([r.reopen.state, r.reopen.loading], ['generic', true])
  }],
  ['kẹt mãi tiêu đề trống', { loads: [stuck({ while: '' })] }, notSent(/Hội thoại chưa tải xong sau 15 giây/), reopened('failed')],
  ['kẹt tên chung, mở lại ra trang trống', { loads: [stuck(), stuck({ while: '' })] }, notSent('wrong_conversation', FB24), reopened('failed'), r => assert.deepEqual([r.reopen.state, r.check.state], ['empty', 'generic'])],
  ['mở lại đúng tên mà khung giữa vẫn tải', { loads: [stuck(), { busy: true }] }, notSent('wrong_conversation', FB24), reopened('failed'), r => assert.equal(r.reopen.state, 'match')],
  ['mở lại ra người khác', { loads: [stuck(), { opens: C.id }] }, notSent('wrong_conversation', C.name), reopened('failed'), r => assert.equal(r.reopen.state, 'different')],
  ['mở lại ra người trùng tên khác', { people: [A, B, D], loads: [stuck(), { opens: D.id }] }, notSent('wrong_conversation'), reopened('failed'), r => assert.equal(r.reopen.state, 'different')],
  ['mở lại ra trang không còn địa chỉ hội thoại', { loads: [stuck(), { threadType: 'IG_MESSAGE' }] }, notSent('wrong_conversation'), reopened('failed')],
  ['mở lại ra hai tiêu đề', { loads: [stuck(), { twoTitles: true }] }, notSent(/nhiều tên/), reopened('failed')],
  ['mở lại gặp lỗi mạng', { loads: [stuck()], nav: { fail: true } }, notSent('wrong_conversation', FB24), reopened('navigate_failed'), r => assert.ok(r.check.elapsedMs < 9000)],
  ['mở lại xong không đọc được trang', { loads: [stuck(), {}], on: { reading: true } }, notSent('wrong_conversation', FB24), reopened('failed')],
  // --- Không chắc là hội thoại vừa bấm thì không mở lại
  ['cột phải là người khác', { loads: [stuck({ card: 'Người Khác Hẳn' })] }, notSent('wrong_conversation', FB24), untouched, r => assert.deepEqual([r.reopen.card, r.reopen.selected], ['different', 'changed'])],
  ['địa chỉ chưa đổi và cột phải trống', { keepUrlOnClick: true, loads: [stuck({ card: '' })] }, notSent('wrong_conversation', FB24), untouched, r => assert.equal(r.reopen.selected, 'same')],
  ['địa chỉ của Page khác', { loads: [stuck({ assetId: '222222222' })] }, notSent('wrong_conversation', FB24), untouched, r => assert.equal(r.reopen.selected, 'none')],
  ['địa chỉ không phải hội thoại Messenger', { loads: [stuck({ threadType: 'IG_MESSAGE' })] }, notSent('wrong_conversation', FB24), untouched],
  ['cú bấm dòng hội thoại mở ra người khác', { rowOpens: C.id, loads: [stuck()] }, notSent('wrong_conversation', FB24), untouched],
  // --- Đổi hội thoại sau khi đã xác minh ở trang mở lại
  ['đổi sang người trùng tên lúc chuẩn bị nội dung', { people: [A, B, D], loads: [stuck(), {}], on: { prepare: D.id } }, notSent('wrong_conversation'), reopened('saved')],
  ['đổi sang người trùng tên lúc dán', { people: [A, B, D], loads: [stuck(), {}], on: { paste: D.id } }, notSent('wrong_conversation'), reopened('saved')],
  ['đổi sang người trùng tên sau khi dán', { people: [A, B, D], loads: [stuck(), {}], on: { typed: D.id } }, r => assert.deepEqual([r.typed.length, r.sent], [1, []]), r => assert.equal(r.result?.reason, 'wrong_conversation')],
  ['đổi sang người trùng tên sau khi thả ảnh', { people: [A, B, D], loads: [stuck(), {}], media: ['/a.jpg'], on: { dropped: D.id } }, r => assert.deepEqual([r.typed.length, r.sent], [1, []]), r => assert.equal(r.result?.reason, 'wrong_conversation')],
  ['đổi sang người khác tên lúc bấm gửi', { loads: [stuck(), {}], on: { clickSend: C.id } }, r => assert.deepEqual(r.sent, []), r => assert.equal(r.result?.reason, 'wrong_conversation')],
  // --- Huỷ
  ['huỷ trước khi mở lại', { loads: [stuck(), {}], abortAt: 6500 }, notSent(/huỷ|Aborted/), r => assert.equal(r.navigations.length, 0)],
  ['huỷ lúc đang mở lại', { loads: [stuck(), {}], abortOnNavigate: true, nav: { never: true } }, notSent(/huỷ|Aborted/), r => assert.equal(r.navigations.length, 1)],
  ['huỷ lúc chờ trang mở lại', { loads: [stuck(), {}], abortAt: 12000 }, notSent(/huỷ|Aborted/), r => { assert.equal(r.navigations.length, 1); assert.deepEqual(r.reads, [5000, 7000]) }],
  ['huỷ khi lỗi mạng', { loads: [stuck()], abortOnNavigate: true, nav: { fail: true } }, notSent(/huỷ|Aborted/)],
  // --- Ô tìm kiếm trống trơn
  ['tên có tên đệm Facebook không nhận: tìm bằng chữ đầu và chữ cuối', { people: [A, M, C] }, sentTo(B), untouched, r => {
    assert.deepEqual([r.searches, r.retry.kind, r.retry.found, r.retry.reads], [2, 'short', true, 1])
    assert.deepEqual(r.picks, [`pick:${B.id}`])
  }],
  ['tên 4 chữ có tên đệm', { name: 'Trần Khách Cần Nhắn', people: [A, { id: B.id, name: 'Trần Khách Cần Nhắn', middle: true }, C] }, sentTo(B), r => assert.equal(r.retry.found, true)],
  ['tên đệm, Facebook có báo không có kết quả', { search: ['none', 'ok'], people: [A, M, C] }, sentTo(B), r => assert.deepEqual([r.searches, r.retry.found], [2, true])],
  ['tên đệm, kết quả hiện chậm', { search: ['blank', 'late'] }, sentTo(B), r => assert.deepEqual([r.searches, r.retry.found, r.retry.reads], [2, true, 2])],
  ['tên đệm, một người hiện tên hai chỗ trong cùng khung', { people: [A, { ...M, twice: true }, C] }, sentTo(B), r => assert.equal(r.retry.found, true)],
  ['tên đệm, hai người trùng nguyên cả tên: không chọn ai', { people: [A, M, M2] }, notSent('not_found'), r => assert.deepEqual([r.picks, r.retry.ambiguous, r.retry.count], [[], true, 2])],
  ['tên đệm, người trùng tên đứng trước đang bị ẩn: không bấm', { people: [A, { ...M2, hidden: true }, M] }, notSent('not_found'), r => assert.deepEqual([r.picks, r.retry.ambiguous], [[], true])],
  ['tên rút gọn chỉ ra người tên gần giống', { people: [A, { id: C.id, name: 'Khách Cũ Nhắn' }, { id: D.id, name: 'Khách Cần Nhắn Gọi' }] , search: ['blank', 'ok'] }, notSent('not_found'), r => assert.deepEqual([r.picks, r.retry.count, r.retry.found], [[], 2, false])],
  ['tên 3 chữ, tìm lại vẫn trống', { search: ['blank'] }, notSent('not_found'), r => {
    assert.deepEqual([r.searches, r.retry.found, r.retry.reads, r.retry.count, r.result.ok, r.searchText, r.picks], [2, false, 2, 0, undefined, '', []])
  }],
  ['tên 2 chữ, danh sách trống trơn: gõ lại một lần thì ra', { name: S.name, people: [A, S, C], search: ['blank', 'ok'] }, sentTo(B), r => assert.deepEqual([r.searches, r.retry.kind, r.retry.found], [2, 'same', true])],
  ['tên 2 chữ, gõ lại vẫn trống', { name: S.name, people: [A, S, C], search: ['blank'] }, notSent('not_found'), r => assert.deepEqual([r.searches, r.retry.reads], [2, 2])],
  ['tên 2 chữ, Facebook báo không có kết quả', { name: S.name, people: [A, S, C], search: ['none'] }, notSent('not_found'), r => assert.deepEqual([r.searches, r.retry], [1, undefined])],
  ['chỉ ra người khác', { search: ['others'] }, notSent('not_found'), r => assert.deepEqual([r.searches, r.retry], [1, undefined])],
  ['tìm lại ra rồi khung chat kẹt rồi mở lại được', { people: [A, M, C], loads: [stuck(), {}] }, sentTo(B), reopened('saved'), r => assert.equal(r.retry.found, true)],
  ['tìm lại bị lỗi trang', { search: ['blank'], breakRetry: true }, notSent('not_found'), r => assert.equal(r.retry.failed, true)],
  ['huỷ lúc tìm lại: thoát ngay, không chụp', { search: ['blank'], abortOnSearch: 2, capture: true }, notSent(/huỷ|Aborted/), r => assert.deepEqual(r.shots, [])],
  // --- Lấy mẫu ảnh + DOM, có hạn
  ['mẫu FB23: giữ ô tìm kiếm', { id: 70, search: ['blank'], epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('not_found'), r => assert.deepEqual([r.result.ok, r.result.evidenceSample, r.searchText], [false, true, 'Khách Nhắn'])],
  ['mẫu FB23: tên 2 chữ lấy 1/3, kể cả khi Facebook báo không có kết quả', { id: 72, name: S.name, people: [A, S, C], search: ['none'], epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('not_found'), r => assert.deepEqual([r.result.ok, r.searchText], [false, S.name])],
  ['mẫu FB23: tên 2 chữ ngoài mẫu', { id: 70, name: S.name, people: [A, S, C], search: ['none'], epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('not_found'), r => assert.deepEqual([r.result.ok, r.searchText], [undefined, ''])],
  ['Desktop mới: chụp mọi lượt không tìm thấy trước khi dọn, không cần ok:false', { id: 70, search: ['blank'], capture: true, epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('not_found'), r => assert.deepEqual([r.shots, r.result.ok, r.searchText], [['Khách Nhắn'], undefined, ''])],
  ['Desktop mới: hết hạn lấy mẫu vẫn chụp', { id: 71, name: S.name, people: [A, S, C], search: ['none'], capture: true, epoch: V.EVIDENCE_UNTIL + 1 }, notSent('not_found'), r => assert.deepEqual([r.shots, r.searchText], [[S.name], ''])],
  ['Desktop mới: chụp hỏng vẫn báo không tìm thấy', { search: ['blank'], capture: 'fail' }, notSent('not_found'), r => assert.equal(r.searchText, '')],
  ['Desktop mới: huỷ trong lúc chụp', { search: ['blank'], capture: 'abort' }, notSent(/huỷ|Aborted/)],
  ['Desktop mới: tìm thấy thì không chụp', { people: [A, M, C], capture: true }, sentTo(B), r => assert.deepEqual(r.shots, [])],
  ['Desktop mới: FB24 không trả ok:false vì app tự chụp', { id: 75, loads: [stuck()], capture: true, epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('wrong_conversation', FB24), r => assert.equal(r.result.ok, undefined)],
  ['mẫu FB23: mã data ngoài mẫu', { id: 71, search: ['blank'], epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('not_found'), r => assert.deepEqual([r.result.ok, r.searchText], [undefined, ''])],
  ['mẫu FB23: hết hạn', { id: 70, search: ['blank'], epoch: V.EVIDENCE_UNTIL }, notSent('not_found'), r => assert.deepEqual([r.result.ok, r.searchText], [undefined, ''])],
  ['mẫu FB24: mở lại vẫn kẹt', { id: 75, loads: [stuck()], epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('wrong_conversation', FB24), reopened('failed'), r => assert.deepEqual([r.result.ok, r.result.evidenceSample], [false, true])],
  ['mẫu FB24: ngoài mẫu', { id: 76, loads: [stuck()], epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('wrong_conversation', FB24), r => assert.equal(r.result.ok, undefined)],
  ['mẫu FB24: hết hạn', { id: 75, loads: [stuck()], epoch: V.EVIDENCE_UNTIL + 1 }, notSent('wrong_conversation', FB24), r => assert.equal(r.result.ok, undefined)],
  ['mẫu: lượt gửi được không bị đổi', { id: 30, loads: [stuck(), {}], epoch: V.EVIDENCE_UNTIL - 3600_000 }, sentTo(B), r => assert.equal(r.result.evidenceSample, undefined)],
  // --- V773: bấm đúng dòng hội thoại
  ['danh sách lọc chậm 4 giây, khách không có trong danh sách đầy đủ: chờ rồi bấm đúng dòng', { filterDelay: 4000, recent: [A.id, C.id] }, sentTo(B), untouched,
    r => assert.deepEqual([r.pick.clicks, r.pick.opened, r.pick.matches, r.rowClicks], [1, 'changed', 1, 1]), r => assert.ok(r.pick.waitMs >= 4000 && r.pick.waitMs <= 5000, String(r.pick.waitMs))],
  ['danh sách chưa lọc mà khách có sẵn trong danh sách đầy đủ: bấm đúng dòng của khách', { filterDelay: 'never' }, sentTo(B), untouched,
    r => assert.deepEqual([r.pick.rows, r.pick.matches, r.pick.opened, r.pick.waitMs], [3, 1, 'row', 3000])],
  ['danh sách không bao giờ lọc, khách không có trong danh sách: không bấm', { filterDelay: 'never', recent: [A.id, C.id] }, notSent('wrong_conversation', A.name), untouched,
    r => assert.deepEqual([r.rowClicks, r.pick.clicks, r.pick.matches, r.pick.rows, r.pick.opened], [0, 0, 0, 2, 'none'])],
  ['danh sách chỉ có khách trước, không lọc: không bấm hội thoại đang mở', { filterDelay: 'never', recent: [A.id] }, notSent('wrong_conversation', A.name),
    r => assert.deepEqual([r.rowClicks, r.pick.clicks, r.pick.rows], [0, 0, 1])],
  ['bấm dòng lần đầu không ăn: bấm lại một lần', { ignoreRowClicks: 1 }, sentTo(B), untouched,
    r => assert.deepEqual([r.pick.clicks, r.pick.opened, r.rowClicks, r.log.filter(l => l === 'row-ignored').length], [2, 'changed', 1, 1])],
  ['bấm dòng hai lần đều không ăn: không bấm thêm', { ignoreRowClicks: 5 }, notSent('wrong_conversation', A.name),
    r => assert.deepEqual([r.pick.clicks, r.pick.opened, r.log.filter(l => l === 'row-ignored').length], [2, 'same', 2])],
  ['dòng của danh sách đầy đủ mở ra người khác: bấm lại đúng dòng một lần', { filterDelay: 'never', rowOpens: C.id }, notSent('wrong_conversation', C.name),
    r => assert.deepEqual([r.pick.clicks, r.pick.opened, r.rowClicks], [2, 'other', 2])],
  ['tên trên dòng chỉ khác hoa thường', { rowName: NAME.toLocaleLowerCase(), recent: [A.id, C.id] }, sentTo(B), r => assert.deepEqual([r.pick.matches, r.pick.single], [1, false])],
  ['tên trên khung chat chỉ khác hoa thường', { loads: [{ title: NAME.toLocaleUpperCase() }] }, sentTo(B), untouched],
  ['dòng đã lọc ghi tên khác hẳn: chờ đủ 8 giây rồi mới bấm dòng duy nhất', { rowName: 'Tên Hiển Thị Khác', recent: [A.id, C.id] }, sentTo(B),
    r => assert.deepEqual([r.pick.matches, r.pick.single, r.pick.clicks], [0, true, 1]), r => assert.ok(r.pick.waitMs >= 8000 && r.pick.waitMs <= 8600, String(r.pick.waitMs))],
  ['hai người trùng tên trong danh sách đầy đủ, chưa lọc: không bấm', { people: [A, B, D], filterDelay: 'never' }, notSent('wrong_conversation', A.name),
    r => assert.deepEqual([r.rowClicks, r.pick.matches], [0, 2])],
  ['hai người trùng tên trong danh sách đầy đủ, lọc chậm: chờ lọc rồi bấm đúng người đã chọn', { people: [A, B, D], filterDelay: 4000 }, sentTo(B), r => assert.deepEqual([r.pick.clicks, r.pick.matches], [1, 1])],
  ['dòng có khung lồng bên trong vẫn là một dòng', { nested: true }, sentTo(B), r => assert.deepEqual([r.pick.rows, r.pick.matches], [1, 1])],
  ['huỷ lúc đang chờ danh sách lọc', { filterDelay: 'never', recent: [A.id, C.id], abortOnPick: 2 }, notSent(/huỷ|Aborted/), r => assert.equal(r.rowClicks, 0)],
  // Lệnh huỷ đến trong lúc trang đang chạy lệnh bấm thì cú bấm đó vẫn xảy ra; sau đó không được bấm lại hay nhập gì.
  ['huỷ ngay khi tìm dòng lần đầu', { abortOnPick: 1 }, notSent(/huỷ|Aborted/), r => assert.ok(r.rowClicks <= 1 && r.pick === undefined)],
  ['mẫu FB24: tên khác đã tải xong cũng lấy mẫu', { id: 75, loads: [{ title: 'Tên Khác' }], epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('wrong_conversation', 'Tên Khác'), untouched,
    r => assert.deepEqual([r.result.ok, r.result.evidenceSample], [false, true])],
  ['mẫu FB24: Desktop mới tự chụp nên không trả ok:false', { id: 75, loads: [{ title: 'Tên Khác' }], capture: true, epoch: V.EVIDENCE_UNTIL - 3600_000 }, notSent('wrong_conversation', 'Tên Khác'),
    r => assert.equal(r.result.ok, undefined)]
]

const PRIVATE = [NAME, S.name, A.name, C.name, B.id, D.id, PAGE_UID, '98765432101234567', 'Xin chào', 'Messenger User']
async function runCase(tab, code, [label, scenario, ...checks]) {
  const r = await run(tab, code, scenario)
  try {
    for (const check of checks) check(r)
    for (const part of [r.check, r.retry, r.pick]) for (const secret of PRIVATE) assert.ok(!JSON.stringify(part ?? null).includes(secret), 'số đo không được có tên, mã hay nội dung')
    assert.ok(r.sent.length <= 1 && r.typed.length <= 1, 'không bao giờ nhập hay gửi hai lần')
    assert.ok(!r.log.some(l => l.startsWith('log:') && !/^log:Đang tìm khách trong inbox page/.test(l)), 'không thêm dòng tiến trình mới')
  } catch (error) { if (only !== 'mutate' && code === V.NEW_CODE) console.error('HỎNG:', label); error.message = `[${label}] ${error.message}\n${JSON.stringify({ result: r.result, error: r.error, check: r.check, reads: r.reads, log: r.log })}`; throw error }
  return r
}

async function openTab(browser) {
  const tab = await browser.newPage()
  await tab.exposeFunction('__log', text => tab.log(text))
  await tab.route('**/*', route => {
    const request = route.request()
    if (!request.url().startsWith(BASE)) return route.abort()
    if (request.resourceType() === 'document') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: tab.html() })
    const answer = request.resourceType() === 'fetch' && tab.fetchHtml ? tab.fetchHtml(request.url()) : null
    return answer ? route.fulfill({ status: answer.status, contentType: 'text/html; charset=utf-8', body: answer.body }) : route.abort()
  })
  return tab
}

// ---------------------------------------------------------------- C. Làm hỏng từng chốt
const MUTATIONS = [
  ['bỏ kiểm mã hội thoại lúc xác minh lại', "&& (!reopenedItem || header.itemId === reopenedItem) ? 'match'", "? 'match'"],
  ['bỏ kiểm mã hội thoại trước khi nhập / gửi', "\n        (!payload.itemId || current.itemId === payload.itemId) ? null", '\n        true ? null'],
  ['không truyền mã hội thoại cho các chốt sau', 'itemId: reopenedItem })', "itemId: '' })"],
  ['bỏ kiểm tên cột phải', "|| card === 'different' ||", '||'],
  ['bỏ kiểm địa chỉ có đổi không', "|| (reopen.selected === 'same' && card !== 'match')) return", ') return'],
  ['bỏ kiểm Page trong địa chỉ', "url.searchParams.get('asset_id') === payload.pageUid &&", ''],
  ['bỏ kiểm loại hội thoại', "url.searchParams.get('thread_type') === 'FB_MESSAGE' &&", ''],
  ['mở lại không giới hạn số lần', 'if (!stuck && headerCheck.loading', 'if (headerCheck.loading'],
  ['mở lại cả khi đã tải xong', 'if (!stuck && headerCheck.loading && headerCheck.reads >= 2', 'if (!stuck && headerCheck.reads >= 2'],
  ['mở lại ngay lần đọc đầu', 'headerCheck.reads >= 2 && now - started >= 7000 &&', ''],
  ['không chờ trang tải có hạn', 'while (!loaded && Date.now() - reopenStarted < 15000)', 'while (!loaded && Date.now() - reopenStarted < 600000)'],
  ['lỗi mạng vẫn chờ như đã mở', "    if (failed) return\n", ''],
  ['lỗi đọc trang sau khi mở lại làm hỏng lượt', 'reopenedItem ? await reading.catch(() => null) : await reading', 'await reading'],
  ['không trả kết quả lúc kẹt', "    if (!verified && (headerCheck.state === 'empty' || headerCheck.state === 'match')) {", '    if (false) {'],
  ['bỏ chốt tên của V767 lúc xác minh', ": isSameInboxName(openedName, customerName) && (!reopenedItem", ': (!reopenedItem'],
  ['bỏ chốt khung đang tải của V767', "    if (!headerCheck.loading) {\n      if (headerCheck.state === 'match')", "    if (true) {\n      if (headerCheck.state === 'match')"],
  ['bỏ kiểm trước khi bấm gửi', "if (action === 'setMessageText' || action === 'firstAvailableInputSelector' || action === 'clickSend') {", "if (action === 'setMessageText' || action === 'firstAvailableInputSelector') {"],
  ['tên 2 chữ: gõ lại cả khi Facebook báo không có kết quả', ' && (shortName || searchResult.noResultText !== true)) {', ') {'],
  ['tìm lại cả khi có kết quả khác', " && searchResult.count === 0 && (shortName", " && (shortName"],
  ['tên rút gọn: chọn bừa khi trùng nguyên cả tên', 'unique: true', 'unique: false'],
  ['tên rút gọn: đếm chữ thay vì đếm người', "const person = el => el.closest('._7znk') || el;", 'const person = el => el;'],
  ['tên rút gọn: bấm cả kết quả đang ẩn', 'people.some(el => el !== person(match))', 'people.some(el => el !== people[0])'],
  ['tên rút gọn: gõ lại y nguyên tên', "shortName ? nameWords[0] + ' ' + nameWords[nameWords.length - 1] : customerName", 'customerName'],
  ['không mở lại khi tiêu đề là tên người khác', " || headerCheck.state === 'different')) {", ')) {'],
  ['nuốt lệnh huỷ lúc gõ lại', "    } catch (error) {\n      throwIfCancelled()\n      retry.failed = true", "    } catch (error) {\n      retry.failed = true"],
  ['chọn kết quả đầu tiên bất kể tên khi gõ lại', "items.find(el => normalizeText(el.innerText || el.textContent || '') === wanted) || null", 'items[0] || null'],
  ['Desktop mới vẫn trả ok:false', '!canCapture && Date.now()', 'Date.now()'],
  ['chụp hỏng làm hỏng lượt', 'await helpers.captureInboxSearchMiss().catch(() => null)', 'await helpers.captureInboxSearchMiss()'],
  ['Desktop mới không chụp', '    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)\n', ''],
  ['lấy mẫu không hạn', `Date.now() < ${V.EVIDENCE_UNTIL} && `, ''],
  ['lấy mẫu mọi lượt', 'Number(vars.inputDataId) % every === 0', 'true'],
  ['mẫu FB23 xoá ô tìm kiếm trước khi chụp', '    if (sample.evidenceSample) searchNeedsCleanup = false\n', ''],
  ['không chờ trang dựng sau khi mở lại và đọc tên cũ', '    settledReads = headerCheck.reads + 2\n    next = Date.now()\n    deadline = next + 15000\n', '    settledReads = headerCheck.reads + 2\n'],
  // --- V773
  ['bấm mù dòng đầu', 'const target = named.length === 1 ? named[0] : single ? rows[0] : null;', 'const target = rows[0] || null;'],
  ['không chờ danh sách lọc', '    if (picked || late) break\n', '    break\n'],
  ['dòng duy nhất bấm cả khi chưa tới hạn', 'payload.allowSingle && (!onlyId', 'true && (!onlyId'],
  ['bấm cả dòng duy nhất là hội thoại đang mở', ' && (!onlyId || onlyId !== itemBefore)', ''],
  ['không bấm lại khi cú bấm không ăn', "    if (rowPick.opened === 'same' || rowPick.opened === 'other') {", '    if (false) {'],
  ['không kiểm mã người của dòng', "picked.rowId ? (id === picked.rowId ? 'row' : 'other') : ", ''],
  ['so tên dòng phân biệt hoa thường', "normalizeText(el.innerText || el.textContent || '') === wanted));", "String(el.innerText || el.textContent || '').trim() === payload.name));"],
  ['đếm khung lồng thành hai dòng', 'const rows = found.filter(row => !found.some(other => other !== row && other.contains(row)));', 'const rows = found;'],
  ['so tên khung chat phân biệt hoa thường', 'normalizeInboxName(left).toLocaleLowerCase() === normalizeInboxName(right).toLocaleLowerCase()', 'normalizeInboxName(left) === normalizeInboxName(right)'],
  ['chốt trước khi nhập so phân biệt hoa thường', "current.text.toLocaleLowerCase() === String(payload.expectedName || '').toLocaleLowerCase()", 'current.text === payload.expectedName'],
  ['không lấy mẫu FB24 khác tên', '      ...(!changed ? evidenceSample(3) : {})', '      ...(headerCheck.reopen && !changed ? evidenceSample(3) : {})'],
]

async function chromiumPart() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  try {
    const tab = await openTab(browser)
    if (only !== 'mutate') {
      for (const item of CASES) await runCase(tab, V.NEW_CODE, item)
      console.log('PASS Chromium:', CASES.length, 'ca trên V773')
      // Danh sách lọc ngay và tên đúng từng chữ: V773 gọi trang và chờ y hệt V772, chỉ khác khối số đo rowPick.
      const strip = r => { const c = { ...r }; delete c.pick; if (c.result) { c.result = { ...c.result }; delete c.result.rowPick } return c }
      const same = [{}, { loads: [{ ready: 11500 }] }, { loads: [{ title: 'Tên Khác' }] }, { search: ['others'] }, { name: S.name, people: [A, S, C], search: ['none'] },
        { people: [A, B, D] }, { media: ['/a.jpg'] }, { loads: [stuck(), {}] }, { people: [A, M, C] }, { loads: [stuck()] }]
      for (const scenario of same) {
        const [a, b] = [await run(tab, V.OLD_CODE, scenario), await run(tab, V.NEW_CODE, scenario)]
        assert.deepEqual(strip(b), strip(a), 'V773 = V772 khi danh sách lọc ngay và tên khớp đúng chữ')
      }
      // Hai lỗi đang sửa phải tái hiện được trên V772.
      const oldSlow = await run(tab, V.OLD_CODE, { filterDelay: 4000, recent: [A.id, C.id] })
      notSent('wrong_conversation', A.name)(oldSlow)
      const oldCase = await run(tab, V.OLD_CODE, { loads: [{ title: NAME.toLocaleUpperCase() }] })
      notSent('wrong_conversation', NAME.toLocaleUpperCase())(oldCase)
      console.log('PASS Chromium:', same.length, 'ca giống hệt V772; V772 mở nhầm khách trước khi danh sách lọc chậm và bỏ sót tên khác hoa thường, V773 gửi được')
    }
    if (only !== 'chromium') {
      let caught = 0
      // V772_PART=<i>/<n>: chia các bản hỏng cho nhiều tiến trình chạy song song.
      const [part, parts] = (process.env.V773_PART || '0/1').split('/').map(Number)
      const mutations = MUTATIONS.filter((_, i) => i % parts === part)
      for (const [label, from, to] of mutations) {
        assert.equal(V.NEW_CODE.split(from).length, 2, 'đoạn làm hỏng phải có đúng một chỗ: ' + label)
        const code = V.NEW_CODE.replace(from, () => to)
        let failed = null
        for (const item of CASES) {
          try { await runCase(tab, code, item) } catch (error) { failed = item[0]; break }
        }
        assert.ok(failed, `KHÔNG ca nào bắt được bản hỏng: ${label}`)
        caught++
        console.log(`  bắt được: ${label}  ←  ${failed}`)
      }
      console.log('PASS làm hỏng:', caught, '/', mutations.length, 'bản hỏng đều bị bắt')
    }
  } finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 5000))]) }
}

module.exports = { inboxHtml, CASES, run, runCase, openTab, elements, sentTo, notSent, untouched, A, B, C, D, M, M2, PEOPLE, NAME, BASE, PAGE_UID }
if (require.main === module) (async () => {
  if (!only || only === 'sql') await sqlPart()
  if (only !== 'sql') await chromiumPart()
  console.log(`V773 đạt (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
