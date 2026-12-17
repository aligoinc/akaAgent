// node scripts/tiktok-search/runner-smoke.cjs
// Bộ xử lý một data của "TikTok - Tìm kiếm & tương tác" với khối giả: không mở Electron, không gọi TikTok, không gọi DB.
'use strict'
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const bundle = buildSync({ stdin: { resolveDir: root, contents: [
  'src/main/engineAdapters/tiktok/tiktokSearchTarget', 'src/main/engineAdapters/tiktok/tiktokMessageTarget',
  'src/main/engineAdapters/tiktok/tiktokSeedingTarget', 'src/shared/tiktokSearch'
].map(mod => 'export * from "./' + mod + '"').join('\n') }, bundle: true, write: false, platform: 'node', format: 'cjs',
  external: ['electron'] })
const T = {}
new Function('module', 'require', bundle.outputFiles[0].text)(T, require)
const { runTiktokSearchTarget, normalizeTiktokSearchSettings, TIKTOK_BLOCKS: S, TIKTOK_MESSAGE_BLOCKS: M, TIKTOK_SEARCH_SUGGEST_BLOCK } = T.exports

const nowSec = Math.floor(Date.now() / 1000)
// Mã video TikTok mang giờ đăng ở 32 bit cao.
const videoId = (daysAgo, n) => ((BigInt(nowSec - daysAgo * 86_400) << 32n) + BigInt(n)).toString()
const uidOf = handle => '70404167992' + String([...handle].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1e8, 7)).padStart(8, '0')
let pass = 0
const ok = name => { pass++; console.log('PASS', name) }

function makeVideo(username, n, extra = {}) {
  const id = videoId(extra.daysAgo ?? 1, n)
  return { id, url: `https://www.tiktok.com/@${username}/video/${id}`, username, views: extra.views ?? 5000, caption: extra.caption ?? 'trà sữa ngon' }
}

async function scenario(opts = {}) {
  const settings = normalizeTiktokSearchSettings({
    source: 'keywords', findAccounts: true, findVideos: true, suggestCount: 2, accountsPerKeyword: 2, videosPerKeyword: 2,
    maxVideoAgeDays: 30, comment: true, message: true, collect: { enabled: true, groups: { account: { groupId: 5 } } },
    ...opts.settings
  })
  const controller = new AbortController()
  const calls = [], reports = [], progress = [], begins = [], marks = [], messagedBook = new Set(opts.messaged || [])
  const commentedBook = new Set(opts.commented || [])
  let pushed = null, summary = null
  const gate = { decision: 'allow', required: true, remainingWindow: 9, remainingDaily: 30 }
  const api = {
    signal: controller.signal, target: { id: 15, uid: opts.uid ?? 'trà sữa', name: opts.name ?? opts.uid ?? 'trà sữa' },
    actions: { tiktok_comment: { ...gate, ...opts.commentGate }, tiktok_message: { ...gate, ...opts.messageGate }, tiktok_like: { ...gate } },
    shouldStop: () => false,
    async beginMilestone(step) {
      begins.push(step.key)
      return (opts.refuse && opts.refuse(step)) || 'ok'
    },
    async reportMilestone(step, raw) {
      reports.push({ step, raw })
      return { ok: true, dryRun: false, next: { action: 'continue' }, pace: null, outcomes: [], target: { done: false, status: null, note: null, schedule: null } }
    },
    progress(line) { progress.push(line) }
  }
  const accounts = opts.accounts ?? { 'trà sữa': [{ username: 'shopa', followers: 5000 }, { username: 'shopb', followers: 10 }, { username: 'shopc', followers: 9000 }] }
  const videos = opts.videos ?? {
    'trà sữa': [makeVideo('shopa', 1), makeVideo('owner1', 2), makeVideo('owner2', 3, { daysAgo: 60 }), makeVideo('owner3', 4, { views: 5 })],
    'trà sữa ngon': [makeVideo('owner1', 2), makeVideo('owner4', 5)]
  }
  const sleeps = []
  const end = await runTiktokSearchTarget({
    api, settings, commentMaxChars: 2200, sleepSeconds: 0, enablePostLike: false,
    async runBlock(name, input) {
      const key = name === TIKTOK_SEARCH_SUGGEST_BLOCK ? 'suggest' : (Object.keys(S).find(k => S[k] === name) && 's.' + Object.keys(S).find(k => S[k] === name))
        || 'm.' + Object.keys(M).find(k => M[k] === name)
      calls.push([key, input.keyword || input.username || input.url || input.text || ''])
      if (opts.fail && opts.fail(key, input)) return opts.fail(key, input)
      const out = {
        suggest: () => ({ state: 'ok', keyword: input.keyword, suggestions: opts.suggestions ?? ['trà sữa ngon', 'TRÀ SỮA', 'trà sữa hà nội'] }),
        's.searchAccounts': () => ({ state: 'ok', self: 'sender', accounts: accounts[input.keyword] || [] }),
        's.search': () => ({ state: 'ok', self: 'sender', videos: videos[input.keyword] || [] }),
        's.profile': () => ({ state: 'ok', self: 'sender', owner: { nickname: 'Tên ' + input.username, signature: 'bán trà sữa', followerCount: 3000 } }),
        's.video': () => {
          const v = Object.values(videos).flat().find(x => x.id === input.videoId) || {}
          return { state: opts.videoState ?? 'ok', self: 'sender', video: { author: { uniqueId: v.username || 'linkowner', nickname: 'Chủ ' + (v.username || '') },
            desc: v.caption || 'trà sữa', createTime: nowSec - 3600, isAd: false, digged: false } }
        },
        's.type': () => ({ ready: true }),
        's.submit': () => opts.submit ?? { posted: true, commentStatus: 1, cid: '9' },
        'm.resolve': () => {
          const handle = String(input.username || String(input.videoUrl || '').replace(/.*@/, '').replace(/[/?].*/, '')).toLowerCase()
          return { state: 'ok', recipient: { uid: uidOf(handle), username: handle, nickname: 'Tên ' + handle }, self: { uid: '1', username: 'sender' } }
        },
        'm.open': () => ({ state: 'ready' }),
        'm.type': () => ({ ok: true, typed: input.text }),
        'm.submit': () => ({ status: opts.messageSubmit ?? 'sent' }),
        'm.images': () => ({ status: 'sent', sent: 0 })
      }[key]
      assert.ok(out, 'Khối lạ ' + name)
      return { ok: true, output: out() }
    },
    resetMessageVars() { calls.push(['reset', '']) },
    async loadCommented(ids) { return new Set(ids.filter(id => commentedBook.has(id))) },
    async markCommented(id) { commentedBook.add(id); marks.push('comment:' + id) },
    async wasMessaged(uid) { return messagedBook.has(uid) },
    async markMessaged(uid, username) { const existed = messagedBook.has(uid); messagedBook.add(uid); marks.push('message:' + username); return { existed } },
    async prepareMessage(name) { return { content: 'Chào ' + name, media: [] } },
    async prepareComment({ authorName }) { return 'Hay quá ' + authorName },
    async checkText(kind, text) { return opts.ai ? opts.ai(kind, text) : { ok: true, matched: true, raw: 'có', reason: '' } },
    async pushOwners(records) { pushed = records },
    async logSearch(entries, line) { summary = { entries, line } },
    async sleep(ms) { sleeps.push(ms); return opts.sleepOk ? opts.sleepOk(sleeps.length) : true },
    now: () => Date.now(),
    ...(opts.random ? { random: opts.random } : {})
  })
  return { end, calls, reports, progress, begins, marks, pushed, summary, sleeps }
}

// Dòng "found" (mọi kết quả tìm được, tab Data tìm được) kiểm riêng; keys chỉ lấy các bước comment / nhắn tin.
const keys = r => r.reports.map(x => x.step.key).filter(k => k !== 'found')
const foundRow = r => r.reports.find(x => x.step.key === 'found')
const codes = r => r.reports.map(x => x.raw.ok ? 'ok' : x.raw.signal.errorCode)

async function main() {
  {
    const r = await scenario()
    assert.deepEqual(r.end, { done: true })
    // Gợi ý: bỏ trùng không phân biệt hoa thường, tối đa 2 từ.
    const searched = r.calls.filter(c => c[0] === 's.searchAccounts').map(c => c[1])
    assert.deepEqual(searched, ['trà sữa', 'trà sữa ngon', 'trà sữa hà nội'])
    // Tài khoản: shopb ít người theo dõi? minFollowers mặc định 0 nên lấy 2 tài khoản đầu (shopa, shopb).
    assert.ok(keys(r).includes('message:@shopa') && keys(r).includes('message:@shopb') && !keys(r).includes('message:@shopc'))
    // Video quá 30 ngày bị bỏ, video owner1 trùng giữa hai từ khoá chỉ xét một lần, comment rồi nhắn chủ video.
    const comments = keys(r).filter(k => k.startsWith('comment:'))
    // Mỗi từ khoá tối đa 2 video: trà sữa → shopa, owner1; trà sữa ngon → owner4 (owner1 đã xét).
    assert.deepEqual(comments, ['comment:' + videoId(1, 1), 'comment:' + videoId(1, 2), 'comment:' + videoId(1, 5)])
    assert.ok(!comments.includes('comment:' + videoId(60, 3)))
    assert.ok(keys(r).includes('message:@owner1') && keys(r).includes('message:@owner4'))
    // shopa vừa là tài khoản tìm được vừa là chủ video: chỉ nhắn một lần.
    assert.equal(keys(r).filter(k => k === 'message:@shopa').length, 1)
    // Mỗi người nhắn có một bộ vars mới, ghi sổ trước khi gửi.
    assert.equal(r.calls.filter(c => c[0] === 'reset').length, r.marks.filter(m => m.startsWith('message:')).length)
    assert.ok(r.pushed && r.pushed.length >= 4)
    assert.match(r.summary.line, /^trà sữa: tìm được \d+ tài khoản, \d+ video, comment 3, nhắn tin \d+$/)
    // Kết quả tìm được ghi một dòng không tính lượt, sau cùng, kèm từ khoá tìm ra từng kết quả.
    const row = foundRow(r)
    assert.equal(r.reports[r.reports.length - 1], row)
    assert.deepEqual([row.step.actionCode, row.step.actionName, row.raw.ok], ['', 'Tìm kiếm TikTok', true])
    const found = row.raw.data.tiktok.found
    assert.deepEqual(found.filter(x => x.kind === 'account').map(x => x.username), ['shopa', 'shopb', 'shopc'].filter(u => keys(r).includes('message:@' + u) || u === 'shopb'))
    assert.ok(found.some(x => x.kind === 'video' && x.username === 'owner4' && x.keyword === 'trà sữa ngon' && x.videoUrl.includes(videoId(1, 5))))
    assert.equal(found.length, row.raw.data.tiktok.accounts + row.raw.data.tiktok.videos)
    ok('Tìm theo từ khoá: gợi ý, tài khoản + video, lọc ngày đăng, bỏ trùng, comment rồi nhắn chủ video, gom Nhóm data')
  }
  {
    const r = await scenario({ settings: { minFollowers: 1000, findVideos: false, suggestCount: 0 } })
    assert.deepEqual(keys(r), ['message:@shopa', 'message:@shopc'])
    assert.ok(r.summary.entries.some(e => e.author === 'shopb' && /Ít hơn 1000/.test(e.reason)))
    ok('Lọc người theo dõi chỉ với tài khoản tìm được; tắt gợi ý thì chỉ tìm từ khoá gốc')
  }
  {
    const r = await scenario({ messageSubmit: 'rate_limited', settings: { findAccounts: false, suggestCount: 0 } })
    const messages = r.reports.filter(x => x.step.actionCode === 'tiktok_message')
    assert.equal(messages.length, 1)
    assert.equal(messages[0].raw.signal.errorCode, 'err_tiktok_message_rate_limited')
    assert.equal(r.reports.filter(x => x.step.actionCode === 'tiktok_comment').length, 2)
    ok('TikTok giới hạn nhắn tin: không nhắn người kế, comment vẫn chạy tiếp')
  }
  {
    const r = await scenario({ refuse: step => step.key.startsWith('comment:') ? { refused: 'limit' } : null, settings: { findAccounts: false, suggestCount: 0 } })
    assert.equal(r.reports.filter(x => x.step.actionCode === 'tiktok_comment').length, 0)
    assert.equal(r.begins.filter(k => k.startsWith('comment:')).length, 1)
    assert.ok(r.reports.filter(x => x.step.actionCode === 'tiktok_message' && x.raw.ok).length >= 2)
    ok('Hết lượt comment giữa chừng: bỏ comment, nhắn tin vẫn chạy')
  }
  {
    const r = await scenario({ commentGate: { decision: 'deny' }, messageGate: { decision: 'deny' }, settings: { suggestCount: 0 } })
    assert.equal(r.calls.filter(c => c[0] === 's.searchAccounts').length, 1)
    assert.ok(r.pushed && r.pushed.length > 0)
    ok('Cả hai hết lượt: vẫn tìm và gom Nhóm data')
  }
  {
    const r = await scenario({ settings: { comment: false, message: false, suggestCount: 0 } })
    assert.equal(r.reports.length, 1)
    assert.ok(r.reports[0].raw.data.tiktok.found.length > 0)
    assert.deepEqual([r.reports[0].step.actionCode, r.reports[0].step.actionName, r.reports[0].raw.ok], ['', 'Tìm kiếm TikTok', true])
    assert.match(r.reports[0].raw.customerLog, /^🔎 Tìm được \d+ kết quả$/)
    ok('Chỉ đưa vào Nhóm data: một kết quả không gắn thao tác để chốt data')
  }
  {
    // Chỉ tìm (anh chốt 17/12/2026, như Tìm kiếm data Facebook): không comment / nhắn / Nhóm data; vẫn mở trang tài khoản lấy thông tin.
    const r = await scenario({ settings: { comment: false, message: false, collect: { enabled: false, groups: {} }, suggestCount: 0 } })
    assert.deepEqual(r.end, { done: true })
    assert.equal(r.reports.length, 1)
    assert.equal(r.begins.length, 0)
    assert.equal(r.pushed, null)
    const found = r.reports[0].raw.data.tiktok.found
    assert.deepEqual(found.filter(x => x.kind === 'account').map(x => [x.username, x.nickname, x.bio, x.followers]),
      [['shopa', 'Tên shopa', 'bán trà sữa', 3000], ['shopb', 'Tên shopb', 'bán trà sữa', 3000]])
    assert.deepEqual(found.filter(x => x.kind === 'video').map(x => x.username), ['shopa', 'owner1'])
    assert.ok(found.every(x => x.keyword === 'trà sữa'))
    ok('Chỉ tìm: ghi kết quả (tài khoản có tên, giới thiệu, người theo dõi) vào một dòng không tính lượt')
  }
  {
    // Nghỉ 3–8 giây giữa hai lần mở trang (anh chốt 17/12/2026): lần mở đầu không nghỉ; random 0 → 3 giây, 1 → 8 giây.
    const pageKeys = new Set(['suggest', 's.searchAccounts', 's.search', 's.profile', 's.video'])
    const onlySearch = { comment: false, message: false, collect: { enabled: false, groups: {} } }
    for (const [random, gap] of [[0, 3000], [1, 8000]]) {
      const r = await scenario({ settings: onlySearch, random: () => random })
      const opens = r.calls.filter(c => pageKeys.has(c[0])).length
      assert.ok(opens >= 5, 'số lần mở trang ' + opens)
      assert.equal(r.sleeps.length, opens - 1)
      assert.ok(r.sleeps.every(ms => ms <= gap && ms > gap - 500), JSON.stringify(r.sleeps))
    }
    // Bị dừng trong lúc nghỉ: không mở thêm trang nào, không ghi kết quả.
    const r = await scenario({ settings: onlySearch, sleepOk: n => n < 2 })
    assert.equal(r.calls.filter(c => pageKeys.has(c[0])).length, 2)
    assert.equal(r.reports.length, 0)
    assert.deepEqual(r.end, { done: true }, 'dừng như các lần dừng khác của bộ chạy (lõi lo data)')
    ok('Nghỉ 3–8 giây giữa hai lần mở trang; bị dừng lúc nghỉ thì dừng ngay')
  }
  {
    const r = await scenario({ settings: { comment: false, message: false, collect: { enabled: false, groups: {} }, suggestCount: 0 }, accounts: {}, videos: {} })
    assert.deepEqual(codes(r), ['err_tiktok_no_video'])
    ok('Chỉ tìm mà không tìm được gì: báo không tìm thấy kết quả')
  }
  {
    const r = await scenario({ uid: 'https://www.tiktok.com/@LinkShop', settings: { source: 'links' } })
    assert.deepEqual(keys(r), ['message:@linkshop'])
    assert.equal(r.calls.filter(c => c[0] === 'suggest').length, 0)
    ok('Link tài khoản: chỉ nhắn chủ tài khoản, không lọc, không gợi ý')
  }
  {
    const id = videoId(400, 1)
    const r = await scenario({ uid: `https://www.tiktok.com/@linkowner/video/${id}`, settings: { source: 'links' } })
    assert.deepEqual(keys(r), ['comment:' + id, 'message:@linkowner'])
    ok('Link video: không lọc ngày đăng, comment rồi nhắn chủ video')
  }
  {
    const id = videoId(1, 1)
    const r = await scenario({ uid: `https://www.tiktok.com/@linkowner/video/${id}`, videoState: 'not_found', settings: { source: 'links' } })
    assert.deepEqual(codes(r), ['err_tiktok_target_not_found'])
    ok('Link video không còn: báo không tìm thấy')
  }
  {
    const r = await scenario({ fail: key => key === 's.searchAccounts' ? { ok: true, output: { state: 'challenge' } } : null, settings: { suggestCount: 0 } })
    assert.deepEqual(codes(r), ['err_tiktok_challenge'])
    assert.equal(r.calls.filter(c => c[0] === 's.search').length, 0)
    ok('Captcha khi tìm: dừng data, không tự xử lý captcha')
  }
  {
    const r = await scenario({ fail: key => key === 'suggest' ? { ok: false, error: 'Mất mạng ERR_CONNECTION_RESET' } : null })
    assert.deepEqual(r.calls.filter(c => c[0] === 's.searchAccounts').map(c => c[1]), ['trà sữa'])
    assert.ok(r.summary.entries.some(e => e.reason === 'Không lấy được từ TikTok gợi ý'))
    ok('Không lấy được gợi ý: chỉ tìm từ khoá gốc')
  }
  {
    const r = await scenario({ settings: { description: 'quán trà sữa ở Hà Nội', aiFilter: true, suggestCount: 0, findAccounts: false },
      ai: (kind, text) => ({ ok: true, matched: false, raw: 'không', reason: 'khác' }) })
    assert.deepEqual(codes(r), ['err_tiktok_no_video'])
    assert.ok(r.summary.entries.some(e => e.reason === 'Không đúng mô tả (AI)'))
    ok('AI lọc theo mô tả bỏ video không đúng')
  }
  {
    const r = await scenario({ messaged: [uidOf('shopa')], commented: [videoId(1, 1)], settings: { suggestCount: 0 } })
    assert.ok(!keys(r).includes('message:@shopa'))
    assert.ok(!keys(r).includes('comment:' + videoId(1, 1)))
    ok('Đã nhắn / đã comment trong chiến dịch: không làm lại, không ghi lịch sử')
  }
  {
    const r = await scenario({ submit: { rejected: true, statusCode: 7, statusMsg: 'Bạn đang bình luận quá nhanh' }, settings: { suggestCount: 0, findAccounts: false } })
    const comments = r.reports.filter(x => x.step.actionCode === 'tiktok_comment')
    assert.equal(comments.length, 1)
    assert.equal(comments[0].raw.signal.errorCode, 'err_tiktok_comment_rate_limited')
    assert.ok(r.reports.filter(x => x.step.actionCode === 'tiktok_message' && x.raw.ok).length >= 1)
    ok('TikTok giới hạn comment: không comment video kế, nhắn tin vẫn chạy')
  }
  console.log(`\n${pass} đạt, 0 hỏng`)
}

main().catch(err => { console.error(err); process.exit(1) })
