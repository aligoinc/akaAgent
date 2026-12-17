// node scripts/tiktok-search/shared-smoke.cjs
// Phần dùng chung của "TikTok - Tìm kiếm & tương tác": cài đặt, đọc danh sách, gộp từ khoá, khung "aka gợi ý từ khoá" (đọc câu trả lời AI).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { buildSync } = require('esbuild')

const out = path.join(os.tmpdir(), `tiktok-search-shared-${process.pid}.cjs`)
buildSync({
  stdin: {
    resolveDir: path.resolve(__dirname, '../../src'),
    contents: `
      exports.s = require('./shared/tiktokSearch')
      exports.ai = require('./shared/tiktokSearchKeywordsAi')
      exports.cfg = require('./shared/campaignFormAiConfig')
    `
  },
  platform: 'node', format: 'cjs', bundle: true, outfile: out, logLevel: 'silent'
})
const { s, ai, cfg } = require(out)
fs.unlinkSync(out)

let passed = 0
const test = (name, fn) => { fn(); passed += 1; console.log(`PASS ${name}`) }

test('Cài đặt mặc định và chặn giá trị lạ', () => {
  const base = s.normalizeTiktokSearchSettings(null)
  assert.equal(base.source, 'links')
  assert.equal(base.suggestCount, 3)
  const weird = s.normalizeTiktokSearchSettings({ source: 'hashtag', suggestCount: 99, accountsPerKeyword: -5, description: 'x'.repeat(5000) })
  assert.equal(weird.source, 'links')
  assert.ok(weird.suggestCount <= s.TIKTOK_SEARCH_MAX_SUGGESTIONS)
  assert.ok(weird.accountsPerKeyword >= 1)
  assert.ok(weird.description.length <= s.TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS)
})

test('Kiểm khi lưu: chọn loại; không bắt chọn việc nào (chỉ tìm được phép)', () => {
  const base = s.normalizeTiktokSearchSettings({ source: 'keywords', findAccounts: false, findVideos: false })
  assert.equal(s.tiktokSearchSaveIssue(base), 'Chọn ít nhất một loại.')
  const none = s.normalizeTiktokSearchSettings({ source: 'links', comment: false, message: false })
  assert.equal(s.tiktokSearchSaveIssue(none), null)
  assert.equal(s.tiktokSearchOnly(none), true)
  assert.deepEqual(s.tiktokSearchClaimActions(none, false), { actions: [] })
  const onlyMessage = s.normalizeTiktokSearchSettings({ source: 'links', message: true })
  assert.equal(s.tiktokSearchOnly(onlyMessage), false)
  // Chỉ tìm tài khoản thì không có video để comment: bật comment vẫn là chỉ tìm.
  const accountsOnlyComment = s.normalizeTiktokSearchSettings({ source: 'keywords', findAccounts: true, findVideos: false, comment: true, message: false })
  assert.equal(s.tiktokSearchCommentActive(accountsOnlyComment), false)
  assert.equal(s.tiktokSearchOnly(accountsOnlyComment), true)
})

test('Kết quả tìm được: ghi gọn rồi đọc lại đúng', () => {
  const record = { kind: 'video', username: 'shop.abc', nickname: 'Shop ABC', bio: 'x'.repeat(900), bioLink: '', followers: 1200, videoCount: null,
    videoUrl: 'https://www.tiktok.com/@shop.abc/video/7350192837465012345', caption: 'cà phê', commentText: '', keyword: 'cafe đà lạt' }
  const compact = s.compactTiktokSearchFound(record)
  assert.equal(compact.bio.length, 500)
  assert.equal('bioLink' in compact, false)
  assert.equal('videoCount' in compact, false)
  const back = s.readTiktokSearchFound({ tiktok: { found: [compact, { kind: 'x', username: 'a' }, { kind: 'account', username: '@Bad Name' }, null] } })
  assert.equal(back.length, 1)
  assert.deepEqual({ ...back[0], bio: '' }, { ...record, bio: '', videoCount: null })
  assert.deepEqual(s.readTiktokSearchFound({ tiktok: {} }), [])
})

test('Đọc danh sách link và từ khoá', () => {
  const links = s.parseTiktokSearchRows('links', '@shopabc\nhttps://www.tiktok.com/@shopabc/video/7350192837465012345\n@shopabc\nvt.tiktok.com/ZZ/')
  assert.equal(links.accounts, 1)
  assert.equal(links.videos, 1)
  assert.equal(links.duplicates, 1)
  assert.equal(links.rejected.length, 1)
  const keywords = s.parseTiktokSearchRows('keywords', 'quán cà phê\nQuán  cà phê\n\nspa đà lạt')
  assert.equal(keywords.rows.length, 2)
})

test('Gộp từ khoá aka gợi ý vào danh sách: bỏ trùng, không phân biệt hoa thường', () => {
  const merged = s.mergeTiktokSearchKeywords('quán cà phê\nspa', ['Quán Cà Phê', 'nail đà lạt', 'nail đà lạt', ''])
  assert.equal(merged.added, 1)
  assert.equal(merged.text, 'quán cà phê\nspa\nnail đà lạt')
})

test('Mã khu vực AI của khung gợi ý từ khoá', () => {
  assert.equal(cfg.FORM_AI_SECTIONS.tiktokSearchKeywords, 'campaign.tiktok.search_keywords')
})

const request = {
  requestId: '6f1c8f4e-0d6a-4b52-9d61-7a2f2c9a1b3e', description: 'chủ quán cà phê ở Đà Lạt', existing: ['quán cà phê đà lạt'],
  answer: '', skipQuestion: false, more: false
}

test('Kiểm yêu cầu gửi lên tiến trình chính', () => {
  assert.deepEqual(ai.validateTiktokKeywordsAiRequest({ ...request, description: '  chủ   quán  ' }).description, 'chủ quán')
  for (const bad of [
    { ...request, requestId: 'abc' }, { ...request, description: '   ' }, { ...request, extra: 1 },
    { ...request, existing: Array(201).fill('x') }, { ...request, more: 'yes' }
  ]) assert.throws(() => ai.validateTiktokKeywordsAiRequest(bad))
  assert.equal(ai.tiktokKeywordsDescriptionIsShort('cà phê'), true)
  assert.equal(ai.tiktokKeywordsDescriptionIsShort('chủ quán cà phê'), false)
  const context = JSON.parse(ai.tiktokKeywordsAiContext({ ...request, skipQuestion: true, answer: 'x' }))
  assert.equal(context.actionId, 'tiktok_search')
  assert.notEqual(context.answer, 'x')
})

const answer = body => JSON.stringify({ status: 'ok', reason: '', question: null, groups: { close: [], broad: [], unaccented: [] }, ...body })

test('Đọc nhóm từ khoá: chuẩn hoá, bỏ trùng giữa các nhóm, bỏ link / @ / số dài, tối đa 8 từ mỗi nhóm', () => {
  const result = ai.parseTiktokKeywordsAiResponse(answer({
    groups: {
      close: ['Quán Cà Phê Đà Lạt', '#cafe đà lạt', 'https://tiktok.com/x', '@shop', 'sđt 0909123456'],
      broad: ['quán cà phê đà lạt', 'cafe view đẹp', ...Array.from({ length: 12 }, (_, i) => `từ ${i}`)],
      unaccented: ['quan ca phe da lat', 42]
    }
  }), request)
  assert.equal(result.ok, true)
  assert.equal(result.patch.kind, 'groups')
  assert.deepEqual(result.patch.groups.close, ['quán cà phê đà lạt', 'cafe đà lạt'])
  assert.equal(result.patch.groups.broad[0], 'cafe view đẹp')
  assert.equal(result.patch.groups.broad.length, 8)
  assert.deepEqual(result.patch.groups.unaccented, ['quan ca phe da lat'])
})

test('Câu hỏi làm rõ: đúng 2 lựa chọn khác nhau; đã trả lời mà AI hỏi lại thì báo mô tả chưa rõ', () => {
  const ask = JSON.stringify({ status: 'unclear', reason: '', question: { text: 'Bạn tìm chủ quán hay khách?', options: ['Chủ quán', 'Khách đi uống'] }, groups: { close: [], broad: [], unaccented: [] } })
  const first = ai.parseTiktokKeywordsAiResponse(ask, request)
  assert.equal(first.ok, true)
  assert.equal(first.patch.kind, 'question')
  assert.deepEqual(first.patch.options, ['Chủ quán', 'Khách đi uống'])
  for (const again of [{ ...request, answer: 'Chủ quán' }, { ...request, skipQuestion: true }]) {
    const result = ai.parseTiktokKeywordsAiResponse(ask, again)
    assert.equal(result.ok, false)
    assert.equal(result.message, ai.TIKTOK_KEYWORDS_AI_MESSAGES.short)
  }
  const broken = JSON.stringify({ status: 'unclear', reason: '', question: { text: 'Hỏi?', options: ['A', 'A'] }, groups: {} })
  assert.equal(ai.parseTiktokKeywordsAiResponse(broken, request).ok, false)
})

test('Câu trả lời hỏng / không hỗ trợ / rỗng', () => {
  const invalid = ai.parseTiktokKeywordsAiResponse('không phải json', request)
  assert.equal(invalid.code, 'invalid')
  assert.equal(invalid.message, 'AI tạm thời chưa phản hồi. Vui lòng thử lại sau.')
  assert.equal(ai.parseTiktokKeywordsAiResponse(JSON.stringify({ status: 'ok' }), request).code, 'invalid')
  const unsupported = ai.parseTiktokKeywordsAiResponse(answer({ status: 'unsupported' }), request)
  assert.equal(unsupported.code, 'unsupported')
  assert.equal(unsupported.message, ai.TIKTOK_KEYWORDS_AI_MESSAGES.short)
  assert.equal(ai.parseTiktokKeywordsAiResponse(answer({ groups: { close: ['@a'], broad: [], unaccented: [] } }), request).code, 'invalid')
})

console.log(`\n${passed} đạt, 0 hỏng`)
