#!/usr/bin/env node
// Kiểm phần nguồn data (V755) trong code block tìm data Facebook, không chạm DB thật:
//   CHROMIUM_PATH=<Chrome> node scripts/find-data-sources/blocks-smoke.cjs   (BLOCKS_ONLY=node|page chạy một phần)
// 1. Chạy nguyên code block (như BlockExecutor: page, helpers, vars, input, signal) với page / helpers giả:
//    - group (V752): bài và comment đã ra data thêm đúng một mục `sources` (nơi đăng là group, link bài, người đăng, nội dung, từ khóa tìm,
//      bộ lọc, điều kiện AI, AI khớp + lý do + mã ai_log, data ra từ đó); bài AI loại hoặc không ra data thì không có mục;
//      không bật AI thì không ghi điều kiện / mã ai_log; người tương tác mới ghi nguồn không kèm AI; bước tổng kết trả `sources` + `seenPostKeys`
//      (chỉ lượt tìm từ khóa);
//    - search (V756): như trên, nơi đăng lấy từ link bài (group) hoặc trang người đăng; bước tổng kết trả `sources`.
// 2. Trang giả trong Chromium: đoạn chạy trong trang của bước tải bài (lượt tìm từ khóa) bỏ bài đã lấy ở lượt trước (30 ngày), dừng cuộn sau
//    10 bài đã lấy liên tiếp khi bật "Mới đây nhất", không dừng khi tắt; lượt feed không dùng phần nhớ bài.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')
const GROUP_DIR = path.join(ROOT, 'scripts/find-data-group-keyword-search/blocks')
const SEARCH_DIR = path.join(__dirname, 'blocks')
const ONLY = process.env.BLOCKS_ONLY || ''
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

function loadBlock(file) {
  const code = fs.readFileSync(file, 'utf8')
  return new Function('page', 'helpers', 'vars', 'input', 'signal', `return (async function () {\n${code}\n})()`)
}
// AI giả: khớp khi nội dung có chữ "thuê"; mỗi lần gọi một mã ai_log mới.
function fakeHelpers(extra = {}) {
  let logId = 900
  const calls = []
  return {
    calls,
    helpers: {
      log() {},
      async sleep() {},
      async logRunEvent() {},
      async logRunEvents() {},
      async element(name) { return `//fake-${name}` },
      async callAIUsing(code, payload) {
        calls.push({ code, payload })
        const matched = /thuê/i.test(String(payload.contentText || ''))
        logId++
        return { ok: true, content: JSON.stringify({ matched, reason: matched ? 'Người đăng cần thuê' : 'Không liên quan' }), logId }
      },
      ...extra
    }
  }
}
// Bước tải comment duyệt theo thống kê từng bài (postCommentStats) rồi mới tới comment của bài đó.
const pageStub = rows => ({
  async evaluate() {
    const indexes = [...new Set(rows.map(row => row.postIndex))]
    return { rows, postCommentStats: indexes.map(postIndex => ({ postIndex, opened: true, sorted: false, commentsCount: rows.filter(row => row.postIndex === postIndex).length })) }
  }
})

const GROUP_URL = 'https://www.facebook.com/groups/abc'
const P1 = {
  index: 1, domIndex: 0, dedupKey: 'link:https://www.facebook.com/groups/abc/posts/1', content: 'Cần thuê nhà quận 7, gọi 0912 345 678',
  authorUrl: 'https://www.facebook.com/groups/abc/user/100/', authorName: 'Người A', authorUid: '100',
  postLink: 'https://www.facebook.com/groups/abc/posts/1/', rawPostLink: 'https://www.facebook.com/groups/abc/posts/1/', searchKeyword: 'thuê nhà'
}
const P2 = {
  index: 2, domIndex: 1, dedupKey: 'link:https://www.facebook.com/groups/abc/posts/2', content: 'Bán xe máy 0987 654 321',
  authorUrl: 'https://www.facebook.com/groups/abc/user/200/', authorName: 'Người B', authorUid: '200',
  postLink: 'https://www.facebook.com/groups/abc/posts/2/', rawPostLink: '', searchKeyword: 'thuê nhà'
}
const baseVars = () => ({
  isFindInPost: true, isFindInComment: true, isFindPhone: true, isFindUid: true, isFindPostLink: true, isFindLinkGroupZalo: true,
  isFindPostByContentAI: true, postContentAI: 'Người cần thuê nhà',
  isFindCommentByContentAI: true, commentContentAI: 'Người hỏi thuê',
  findDataGroupUrl: GROUP_URL, inputDataName: 'Nhóm ABC', loopItem: { mode: 'group_search', keyword: 'thuê nhà' },
  findDataCurrentSearchKeyword: 'thuê nhà'
})

async function nodeChecks() {
  const groupPosts = loadBlock(path.join(GROUP_DIR, 'fb_extract_data_from_group_posts.js'))
  const groupComments = loadBlock(path.join(GROUP_DIR, 'fb_collect_group_comments.js'))
  const groupSummary = loadBlock(path.join(GROUP_DIR, 'fb_find_group_data_summary.js'))
  const searchPosts = loadBlock(path.join(SEARCH_DIR, 'fb_extract_data_from_search_posts.js'))
  const searchComments = loadBlock(path.join(SEARCH_DIR, 'fb_collect_search_post_comments.js'))
  const searchSummary = loadBlock(path.join(SEARCH_DIR, 'fb_find_search_data_summary.js'))

  await check('group / bài: bài AI khớp ra đúng một nguồn (nơi đăng, link, người đăng, nội dung, từ khóa, điều kiện AI, lý do, mã ai_log, data)', async () => {
    const vars = baseVars()
    const { helpers } = fakeHelpers()
    await groupPosts({}, helpers, vars, { posts: [P1, P2] })
    const sources = vars.findDataResults.sources
    assert.equal(sources.length, 1, JSON.stringify(sources))
    const s = sources[0]
    assert.equal(s.kind, 'post')
    assert.equal(s.postKey, P1.dedupKey)
    assert.equal(s.containerKind, 'group')
    assert.equal(s.containerUrl, GROUP_URL)
    assert.equal(s.containerName, 'Nhóm ABC')
    assert.equal(s.postUrl, P1.postLink)
    assert.equal(s.authorUid, '100')
    assert.equal(s.postContent, P1.content)
    assert.equal(s.searchKeyword, 'thuê nhà')
    assert.equal(s.aiPrompt, 'Người cần thuê nhà')
    assert.equal(s.aiMatched, true)
    assert.equal(s.aiReason, 'Người đăng cần thuê')
    assert.equal(typeof s.aiLogId, 'number')
    assert.equal(s.keywordFilter, undefined)
    assert.deepEqual(Object.keys(s.values).sort(), ['phone', 'post_link', 'uid'])
    assert.equal(s.values.uid[0], '100')
    assert.equal(s.values.post_link[0], P1.postLink)
    assert.equal(s.values.phone.length, 1)
    assert.ok(vars.findDataResults.phones.includes(s.values.phone[0]), 'số trong nguồn phải là số đã lấy')
  })

  await check('group / bài: không bật AI thì nguồn không có điều kiện / kết quả / mã ai_log; có bộ lọc từ khóa thì ghi', async () => {
    const vars = { ...baseVars(), isFindPostByContentAI: false, isFindPostByKeywords: true, postKeywords: 'xe, nhà' }
    const { helpers, calls } = fakeHelpers()
    await groupPosts({}, helpers, vars, { posts: [P1, P2] })
    assert.equal(calls.length, 0)
    const sources = vars.findDataResults.sources
    assert.equal(sources.length, 2)
    for (const s of sources) {
      assert.equal(s.aiPrompt, undefined)
      assert.equal(s.aiMatched, undefined)
      assert.equal(s.aiLogId, undefined)
      assert.equal(s.keywordFilter, 'xe, nhà')
    }
  })

  await check('group / bài: chỉ tìm link bài thì data của nguồn chỉ có link bài; bài không có data nào thì không có nguồn', async () => {
    const vars = { ...baseVars(), isFindInPost: false, isFindPostByContentAI: false }
    const { helpers } = fakeHelpers()
    await groupPosts({}, helpers, vars, { posts: [{ ...P1, postLink: '' }, P2] })
    const sources = vars.findDataResults.sources
    assert.equal(sources.length, 1)
    assert.deepEqual(sources[0].values, { post_link: [P2.postLink] })
  })

  await check('group / comment: comment AI khớp ra nguồn kiểu comment (kèm nội dung bài + comment), comment bị loại thì không', async () => {
    const vars = { ...baseVars(), findDataPosts: [P1, P2] }
    const { helpers } = fakeHelpers()
    const rows = [
      { postIndex: 1, commentIndex: 1, content: 'Em cần thuê, liên hệ 0901 111 222', authorUrl: 'https://www.facebook.com/groups/abc/user/300/', authorName: 'Người C' },
      { postIndex: 2, commentIndex: 1, content: 'Giá bao nhiêu 0902 333 444', authorUrl: 'https://www.facebook.com/groups/abc/user/400/', authorName: 'Người D' }
    ]
    await groupComments(pageStub(rows), helpers, vars, {})
    const sources = vars.findDataResults.sources
    assert.equal(sources.length, 1, JSON.stringify(sources))
    const s = sources[0]
    assert.equal(s.kind, 'comment')
    assert.equal(s.postKey, P1.dedupKey)
    assert.equal(s.postUrl, P1.postLink)
    assert.equal(s.postContent, P1.content)
    assert.equal(s.commentContent, rows[0].content)
    assert.equal(s.authorUid, '300')
    assert.equal(s.aiPrompt, 'Người hỏi thuê')
    assert.equal(s.aiMatched, true)
    assert.equal(typeof s.aiLogId, 'number')
    assert.equal(s.searchKeyword, 'thuê nhà')
    assert.deepEqual(Object.keys(s.values).sort(), ['phone', 'uid'])
  })

  await check('group / comment: người tương tác mới ghi nguồn chỉ có UID, không kèm AI / bộ lọc', async () => {
    const vars = { ...baseVars(), isFindInComment: false, isFindNewInteractors: true, findDataPosts: [P1] }
    const { helpers } = fakeHelpers()
    await groupComments(pageStub([{ postIndex: 1, commentIndex: 1, content: 'hay quá', authorUrl: 'https://www.facebook.com/groups/abc/user/500/', authorName: 'Người E' }]), helpers, vars, {})
    const sources = vars.findDataResults.sources
    assert.equal(sources.length, 1)
    assert.deepEqual(sources[0].values, { uid: ['500'] })
    assert.equal(sources[0].aiPrompt, undefined)
    assert.equal(sources[0].keywordFilter, undefined)
  })

  await check('group / tổng kết: lượt tìm từ khóa trả sources + seenPostKeys; lượt feed không trả seenPostKeys', async () => {
    const vars = baseVars()
    const { helpers } = fakeHelpers()
    await groupPosts({}, helpers, vars, { posts: [P1, P2] })
    vars.findDataGroupPasses = [{ mode: 'group_search', keyword: 'thuê nhà' }]
    vars.findDataGroupSearchState = { seenPostKeys: { [P1.dedupKey]: true, [P2.dedupKey]: true } }
    const out = await groupSummary({}, helpers, vars, {})
    assert.equal(out.sources.length, 1)
    assert.deepEqual(out.seenPostKeys.sort(), [P1.dedupKey, P2.dedupKey].sort())
    const feedVars = { ...baseVars(), findDataGroupPasses: [{ mode: 'feed' }], findDataGroupSearchState: { seenPostKeys: { a: true } } }
    await groupPosts({}, helpers, feedVars, { posts: [P1] })
    const feedOut = await groupSummary({}, helpers, feedVars, {})
    assert.equal(feedOut.seenPostKeys, undefined)
    assert.equal(feedOut.sources.length, 1)
    const emptyOut = await groupSummary({}, helpers, { findDataResults: { phones: [] } }, {})
    assert.equal(emptyOut.sources, undefined)
  })

  const SP1 = { ...P1, dedupKey: undefined, postLink: 'https://www.facebook.com/groups/xyz/posts/9/', authorUrl: 'https://www.facebook.com/nguoi.a', searchKeyword: undefined }
  const SP2 = { ...P2, dedupKey: undefined, content: 'Cần thuê văn phòng 0933 222 111', postLink: 'https://www.facebook.com/nguoi.b/posts/pfbid0abc', authorUrl: 'https://www.facebook.com/nguoi.b', authorName: 'Người B', searchKeyword: undefined }
  const searchVars = () => ({ ...baseVars(), loopItem: undefined, findDataGroupUrl: undefined, findDataSearchHasPost: true, findDataSearchKeyword: 'thuê nhà q7' })

  await check('search / bài: nơi đăng lấy từ link bài (group) hoặc trang người đăng; khoá bài theo link; từ khóa tìm của chiến dịch', async () => {
    const vars = searchVars()
    const { helpers } = fakeHelpers()
    await searchPosts({}, helpers, vars, { posts: [SP1, SP2] })
    const sources = vars.findDataResults.sources
    assert.equal(sources.length, 2, JSON.stringify(sources))
    assert.equal(sources[0].containerKind, 'group')
    assert.equal(sources[0].containerUrl, 'https://www.facebook.com/groups/xyz')
    assert.equal(sources[0].postKey, 'link:https://www.facebook.com/groups/xyz/posts/9')
    assert.equal(sources[1].containerKind, 'unknown')
    assert.equal(sources[1].containerUrl, 'https://www.facebook.com/nguoi.b')
    assert.equal(sources[1].containerName, 'Người B')
    for (const s of sources) {
      assert.equal(s.searchKeyword, 'thuê nhà q7')
      assert.equal(s.aiMatched, true)
      assert.equal(typeof s.aiLogId, 'number')
    }
  })

  await check('search / comment + tổng kết: comment AI khớp ra nguồn kiểu comment; bước tổng kết trả sources', async () => {
    const vars = { ...searchVars(), findDataSearchPosts: [SP1] }
    const { helpers } = fakeHelpers()
    await searchComments(pageStub([
      { postIndex: 1, commentIndex: 1, content: 'Cho em thuê lại 0907 777 888', authorUrl: 'https://www.facebook.com/nguoi.c', authorName: 'Người C' },
      { postIndex: 1, commentIndex: 2, content: 'Xin giá', authorUrl: 'https://www.facebook.com/nguoi.d', authorName: 'Người D' }
    ]), helpers, vars, {})
    const sources = vars.findDataResults.sources
    assert.equal(sources.length, 1, JSON.stringify(sources))
    assert.equal(sources[0].kind, 'comment')
    assert.equal(sources[0].containerUrl, 'https://www.facebook.com/groups/xyz')
    assert.equal(sources[0].postContent, SP1.content)
    assert.equal(sources[0].commentContent, 'Cho em thuê lại 0907 777 888')
    const out = await searchSummary({}, helpers, vars, {})
    assert.equal(out.sources.length, 1)
  })
}

// ------------------------------------------------------------------ 2. Trang giả
function pageScriptOf(code) {
  const ts = require('typescript')
  const source = ts.createSourceFile('block.js', `(async function () {\n${code}\n})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const scripts = []
  const visit = node => { if (ts.isNoSubstitutionTemplateLiteral(node) && node.text.length > 200) scripts.push(node.text); ts.forEachChild(node, visit) }
  visit(source)
  assert.equal(scripts.length, 1)
  return scripts[0]
}
const SELECTORS = {
  posts: '//div[@class="post"]', seeMore: './/span[@class="see-more"]', uidInPost: './/a[@class="author"]', content: './/div[@class="content"]',
  rawPostLink: './/a[@class="link"]', postLink: './/a[@class="link"]'
}
const postHtml = pid => `<div class="post" data-pid="${pid}"><span data-focus="feed_story"></span><a class="author" href="https://www.facebook.com/groups/g/user/1${pid}/">Tác giả ${pid}</a>
  <div class="content">Nội dung bài ${pid}</div><a class="link" href="https://www.facebook.com/groups/g/posts/${pid}/">link</a></div>`
const PIDS = Array.from({ length: 15 }, (_, i) => String(11 + i))
const FAKE_PAGE = `<html><body><div role="feed" id="feed">${PIDS.map(postHtml).join('')}</div></body></html>`
const keyOf = pid => `link:https://www.facebook.com/groups/g/posts/${pid}`

async function pageChecks() {
  const { chromium } = require('playwright')
  const executablePath = process.env.CHROMIUM_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({ headless: true, executablePath })
  try {
    const postsScript = pageScriptOf(fs.readFileSync(path.join(GROUP_DIR, 'fb_collect_group_posts.js'), 'utf8'))
    const run = async args => {
      const pw = await browser.newPage()
      await pw.setContent(FAKE_PAGE)
      const out = await pw.evaluate(`(async function () { var __args = ${JSON.stringify(args)}; ${postsScript}\n})()`)
      await pw.close()
      return out
    }

    await check('trang giả: bỏ bài đã lấy ở lượt trước, lấy tiếp bài mới, không dừng khi chưa đủ 10 bài cũ liên tiếp', async () => {
      const out = await run([SELECTORS, 3, true, true, [], [keyOf('11'), keyOf('12')], 10])
      assert.deepEqual(out.rows.map(row => row.postLink), ['13', '14', '15'].map(pid => `https://www.facebook.com/groups/g/posts/${pid}/`))
      assert.equal(out.skippedSeen, 2)
      assert.equal(out.stoppedBySeen, false)
      assert.deepEqual(out.rows.map(row => row.index), [1, 2, 3])
    })

    await check('trang giả: "Mới đây nhất" gặp 10 bài đã lấy liên tiếp thì dừng, không lấy bài cũ hơn', async () => {
      const seen = PIDS.slice(0, 12).map(keyOf)
      const out = await run([SELECTORS, 5, true, true, [], seen, 10])
      assert.equal(out.rows.length, 0, JSON.stringify(out.rows))
      assert.equal(out.skippedSeen, 10)
      assert.equal(out.stoppedBySeen, true)
    })

    await check('trang giả: tắt "Mới đây nhất" thì không dừng, vượt qua bài cũ để lấy bài mới phía sau', async () => {
      const seen = PIDS.slice(0, 12).map(keyOf)
      const out = await run([SELECTORS, 3, true, true, [], seen, 0])
      assert.deepEqual(out.rows.map(row => row.postLink), ['23', '24', '25'].map(pid => `https://www.facebook.com/groups/g/posts/${pid}/`))
      assert.equal(out.skippedSeen, 12)
      assert.equal(out.stoppedBySeen, false)
    })

    await check('trang giả: bài trùng từ khóa trước (trong lượt) và bài cũ đếm riêng; bài trùng trong lượt không cắt chuỗi bài cũ', async () => {
      const out = await run([SELECTORS, 2, true, true, [keyOf('13')], [keyOf('11'), keyOf('12')], 10])
      assert.deepEqual(out.rows.map(row => row.postLink), ['14', '15'].map(pid => `https://www.facebook.com/groups/g/posts/${pid}/`))
      assert.equal(out.skippedDuplicates, 1)
      assert.equal(out.skippedSeen, 2)
    })

    await check('trang giả: lượt feed không dùng phần nhớ bài (bài cũ vẫn lấy, thứ tự như trước)', async () => {
      const out = await run([SELECTORS, 3, true, false, [], [keyOf('11'), keyOf('12')], 10])
      assert.deepEqual(out.rows.map(row => [row.index, row.domIndex]), [[1, 0], [2, 1], [3, 2]])
      assert.equal(out.skippedSeen, 0)
    })
  } finally {
    await browser.close()
  }
}

async function main() {
  if (!ONLY || ONLY === 'node') await nodeChecks()
  if (!ONLY || ONLY === 'page') await pageChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi`)
  process.exit(failed > 0 ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
