#!/usr/bin/env node
// Kiểm phần nguồn data (V755) ở bộ lập lịch Desktop, không chạm DB thật: node scripts/find-data-sources/desktop-record-smoke.cjs
// 1. Module thuần src/main/services/findDataSourceRecord.ts: dọn nguồn block trả về, dựng nguồn group / quản trị viên group,
//    phạm vi nhớ bài (chỉ khi tìm từ khóa; đổi điều kiện thì đổi mã; thứ tự / hoa thường từ khóa không đổi mã).
// 2. Hàm thật của CampaignScheduler (nạp bằng scripts/find-data-push/load-scheduler.cjs) với Supabase giả: ghi nguồn đúng payload,
//    chia lô 500, DB chưa có V755 thì dừng, lỗi không làm hỏng lượt; ghi bài đã đọc đúng phạm vi; đọc bài đã đọc lỗi thì trả rỗng.
// 3. workflowEngine: auto_runs.variables chỉ lưu số khoá bài đã đọc.
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const { loadScheduler, createLoader, root } = require('../find-data-push/load-scheduler.cjs')

let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

const recordFile = path.join(root, 'src/main/services/findDataSourceRecord.ts')
const R = createLoader()(recordFile)

const KEYWORD_EXTRA = {
  isFindInGroupByKeywords: true, groupSearchKeywords: 'thuê nhà; cho thuê, phòng trọ', isFindInPost: true, isFindPhone: true,
  isFindPostByContentAI: true, postContentAI: 'Người cần thuê', groupSearchRecentOnly: true, groupSearchPostYear: 'all'
}

async function pureChecks() {
  await check('nguồn block: bỏ mục sai loại / không có data / data sai kiểu, giữ mã ai_log số, cắt nội dung 20.000 ký tự', async () => {
    const out = R.normalizeFindDataBlockSources([
      { kind: 'post', postKey: 'link:a', values: { phone: ['0912345678', '0912345678', 3], uid: 'x' }, aiLogId: 55, aiMatched: true, postContent: 'x'.repeat(25000) },
      { kind: 'bogus', values: { phone: ['1'] } },
      { kind: 'comment', values: {} },
      null,
      { kind: 'comment', postKey: 'link:a', values: { uid: ['100'] }, aiLogId: 'abc', containerKind: 'weird' }
    ])
    assert.equal(out.length, 2)
    assert.deepEqual(out[0].values, { phone: ['0912345678', '3'] })
    assert.equal(out[0].aiLogId, 55)
    assert.equal(out[0].postContent.length, 20000)
    assert.equal(out[1].aiLogId, undefined)
    assert.equal(out[1].containerKind, undefined)
    assert.equal(R.normalizeFindDataBlockSources(Array.from({ length: 700 }, () => ({ kind: 'post', values: { uid: ['1'] } }))).length, 500)
    assert.deepEqual(R.normalizeFindDataBlockSources('x'), [])
  })

  await check('nguồn group: mỗi group một nguồn link group; group có quản trị viên thêm nguồn UID / SĐT (bỏ tài khoản chạy)', async () => {
    const out = R.buildFindDataGroupSources([
      { url: 'https://www.facebook.com/groups/a', name: 'Nhóm A', keyword: 'bđs', admins: [
        { name: 'Q1', url: 'https://www.facebook.com/profile.php?id=111111', phones: ['0911111111'], emails: [] },
        { name: 'Q2', url: 'https://www.facebook.com/q2', uid: '222222', phones: ['0911111111', '0922222222'], emails: [] },
        { name: 'Tôi', url: 'https://www.facebook.com/me', uid: '999999', phones: ['0999999999'], emails: [] }
      ] },
      { url: 'https://www.facebook.com/groups/b', name: 'Nhóm B' },
      { url: '' }
    ], '999999')
    assert.equal(out.length, 3)
    assert.deepEqual(out[0], { kind: 'group', containerKind: 'group', containerName: 'Nhóm A', containerUrl: 'https://www.facebook.com/groups/a', searchKeyword: 'bđs', values: { facebook_group: ['https://www.facebook.com/groups/a'] } })
    assert.equal(out[1].kind, 'group_admin')
    assert.deepEqual(out[1].values, { uid: ['111111', '222222'], phone: ['0911111111', '0922222222'] })
    assert.equal(out[2].containerName, 'Nhóm B')
  })

  await check('phạm vi nhớ bài: chỉ khi tìm từ khóa trong group; đổi câu AI / Mới đây nhất / loại data thì đổi mã; thứ tự, hoa thường từ khóa thì không', async () => {
    const input = { uid: 'https://www.facebook.com/groups/abc', name: 'Nhóm ABC' }
    const base = R.findDataSeenScope('facebook_find_data_group', KEYWORD_EXTRA, input)
    assert.equal(base.groupKey, input.uid)
    assert.match(base.conditionHash, /^[0-9a-f]{64}$/)
    assert.equal(R.findDataSeenScope('facebook_find_data_search', KEYWORD_EXTRA, input), null)
    assert.equal(R.findDataSeenScope('facebook_find_data_group', { ...KEYWORD_EXTRA, isFindInGroupByKeywords: false }, input), null)
    assert.equal(R.findDataSeenScope('facebook_find_data_group', { ...KEYWORD_EXTRA, groupSearchKeywords: ' ; ' }, input), null)
    assert.equal(R.findDataSeenScope('facebook_find_data_group', KEYWORD_EXTRA, { uid: '', name: '' }), null)
    const same = R.findDataSeenScope('facebook_find_data_group', { ...KEYWORD_EXTRA, groupSearchKeywords: 'Phòng Trọ\ncho thuê;thuê nhà' }, input)
    assert.equal(same.conditionHash, base.conditionHash)
    for (const change of [{ postContentAI: 'khác' }, { groupSearchRecentOnly: false }, { isFindUid: true }, { groupSearchKeywords: 'thuê nhà' },
      { isFindPostByKeywords: true, postKeywords: 'gấp' }, { groupSearchPostYear: '2026' }]) {
      assert.notEqual(R.findDataSeenScope('facebook_find_data_group', { ...KEYWORD_EXTRA, ...change }, input).conditionHash, base.conditionHash, JSON.stringify(change))
    }
    // Câu AI đang tắt thì nội dung câu không tính.
    const off = { ...KEYWORD_EXTRA, isFindPostByContentAI: false }
    assert.equal(R.findDataSeenScope('facebook_find_data_group', off, input).conditionHash,
      R.findDataSeenScope('facebook_find_data_group', { ...off, postContentAI: 'khác' }, input).conditionHash)
    assert.deepEqual(R.getGroupSearchKeywordList('facebook_find_data_group', { ...KEYWORD_EXTRA, groupSearchKeywords: Array.from({ length: 25 }, (_, i) => `k${i}`).join(';') }).length, 20)
  })

  await check('khoá bài đã đọc: bỏ trống / trùng, tối đa 3.000', async () => {
    assert.deepEqual(R.normalizeFindDataSeenPostKeys(['a', '', 'a', 'b', null]), ['a', 'b'])
    assert.equal(R.normalizeFindDataSeenPostKeys(Array.from({ length: 3500 }, (_, i) => `k${i}`)).length, 3000)
  })
}

async function schedulerChecks() {
  const { CampaignScheduler } = loadScheduler({ [recordFile]: R })
  const make = supabase => Object.assign(Object.create(CampaignScheduler.prototype), { running: true, supabase })
  const campaign = { id: 42, actionId: 'facebook_find_data_group', extraSettings: KEYWORD_EXTRA }
  const detail = { id: 9, uid: 'https://www.facebook.com/groups/abc', name: 'Nhóm ABC' }
  const blockSources = Array.from({ length: 620 }, (_, i) => ({ kind: 'post', postKey: `link:p${i}`, values: { phone: [`09${String(i).padStart(8, '0')}`] } }))

  await check('bộ lập lịch: ghi nguồn chia lô 500 với campaignId / accountId / inputDataId / runId, rồi ghi bài đã đọc đúng phạm vi', async () => {
    const calls = []
    const s = make({
      async recordFindDataSources(req) { calls.push(['record', req]); return { sources: req.sources.length, links: req.sources.length } },
      async recordFindDataSeenPostKeys(req) { calls.push(['seen', req]); return req.postKeys.length }
    })
    await s.recordFindDataSourcesAfterRun(campaign, 7, detail, { runId: 77 }, { sources: blockSources, seenPostKeys: ['link:p1', 'link:p2'] }, [])
    // Nguồn của block tối đa 500 (block tự giới hạn 300).
    assert.deepEqual(calls.map(([kind, req]) => kind === 'record' ? req.sources.length : `seen:${req.postKeys.length}`), [500, 'seen:2'])
    const first = calls[0][1]
    assert.equal(first.campaignId, 42); assert.equal(first.accountId, 7); assert.equal(first.inputDataId, 9); assert.equal(first.runId, 77)
    const seen = calls[1][1]
    const scope = R.findDataSeenScope(campaign.actionId, campaign.extraSettings, detail)
    assert.equal(seen.groupKey, scope.groupKey); assert.equal(seen.conditionHash, scope.conditionHash)
  })

  await check('bộ lập lịch: tìm bằng search thêm nguồn group / quản trị viên; không tìm từ khóa thì không ghi bài đã đọc', async () => {
    const calls = []
    const s = make({
      async recordFindDataSources(req) { calls.push(['record', req]); return { sources: 1, links: 1 } },
      async recordFindDataSeenPostKeys(req) { calls.push(['seen', req]); return 0 }
    })
    await s.recordFindDataSourcesAfterRun({ id: 43, actionId: 'facebook_find_data_search', extraSettings: {} }, 7, detail, { runId: 5 },
      { sources: [{ kind: 'post', postKey: 'link:x', values: { uid: ['1'] } }], seenPostKeys: ['link:x'] },
      [{ url: 'https://www.facebook.com/groups/g1', name: 'G1', admins: [{ name: 'A', url: 'https://www.facebook.com/a', uid: '123456', phones: [], emails: [] }] }])
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0][1].sources.map(item => item.kind), ['post', 'group', 'group_admin'])
    // 300 nguồn bài + 400 group: chia hai lô 500 / 200.
    calls.length = 0
    const groups = Array.from({ length: 400 }, (_, i) => ({ url: `https://www.facebook.com/groups/g${i}`, name: `G${i}` }))
    await s.recordFindDataSourcesAfterRun({ id: 43, actionId: 'facebook_find_data_search', extraSettings: {} }, 7, detail, { runId: 5 },
      { sources: blockSources.slice(0, 300) }, groups)
    assert.deepEqual(calls.map(([, req]) => req.sources.length), [500, 200])
  })

  await check('bộ lập lịch: DB chưa có V755 thì dừng sau lô đầu, lỗi ghi không ném ra (không hỏng lượt chạy)', async () => {
    let n = 0
    const s1 = make({ async recordFindDataSources() { n++; return null }, async recordFindDataSeenPostKeys() { n += 100; return null } })
    await s1.recordFindDataSourcesAfterRun(campaign, 7, detail, { runId: 1 }, { sources: blockSources, seenPostKeys: [] }, [])
    assert.equal(n, 1)
    const s2 = make({
      async recordFindDataSources() { throw new Error('find_data_sources:campaign_not_found') },
      async recordFindDataSeenPostKeys() { throw new Error('boom') }
    })
    await s2.recordFindDataSourcesAfterRun(campaign, 7, detail, { runId: 1 }, { sources: blockSources, seenPostKeys: ['k'] }, [])
  })

  await check('bộ lập lịch: đọc bài đã đọc trả rỗng khi không có phạm vi / DB chưa có hàm / lỗi; trả đúng danh sách khi có', async () => {
    const scope = R.findDataSeenScope(campaign.actionId, campaign.extraSettings, detail)
    let asked = null
    assert.deepEqual(await make({ async listFindDataSeenPostKeys(req) { asked = req; return ['a', 'b'] } }).loadFindDataSeenPostKeys(42, scope), ['a', 'b'])
    assert.equal(asked.campaignId, 42); assert.equal(asked.conditionHash, scope.conditionHash)
    assert.deepEqual(await make({ async listFindDataSeenPostKeys() { throw new Error('x') } }).loadFindDataSeenPostKeys(42, null), [])
    assert.deepEqual(await make({ async listFindDataSeenPostKeys() { return null } }).loadFindDataSeenPostKeys(42, scope), [])
    assert.deepEqual(await make({ async listFindDataSeenPostKeys() { throw new Error('find_data_sources:campaign_not_found') } }).loadFindDataSeenPostKeys(42, scope), [])
  })
}

async function engineChecks() {
  await check('workflowEngine: auto_runs.variables lưu số khoá bài đã đọc, không lưu cả danh sách; biến khác giữ nguyên', async () => {
    const engine = createLoader()(path.join(root, 'src/main/v2/runtime/workflowEngine.ts'))
    const vars = { a: 1, findDataSeenPostKeys: ['x', 'y', 'z'] }
    const stored = engine.compactRunVariablesForStorage(vars)
    assert.deepEqual(stored, { a: 1, findDataSeenPostKeys: { count: 3 } })
    assert.deepEqual(vars.findDataSeenPostKeys, ['x', 'y', 'z'])
    const plain = { a: 1 }
    assert.equal(engine.compactRunVariablesForStorage(plain), plain)
  })
}

async function main() {
  await pureChecks()
  await schedulerChecks()
  await engineChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi`)
  process.exit(failed > 0 ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
