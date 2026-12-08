// Bước lấy danh sách bạn bè đầu lượt (lõi engine, packages/campaign-engine/src/zalo/materialize.ts) với ô
// "Không gửi tin đến Zalo đã bị tài khoản chặn" (V729): bạn bè Zalo đánh dấu isBlocked không vào chiến dịch khi ô còn tích
// (thiếu khoá = tích), vẫn được lưu danh bạ; bỏ tích thì như cũ; chế độ "theo tag" lọc cả tag lẫn cờ chặn.
//   node scripts/zalo-blocked-by-account/materialize-smoke.cjs
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { build } = require('esbuild')

const root = resolve(__dirname, '../..')
let passed = 0
const ok = label => { passed += 1; console.log(`ok ${passed} - ${label}`) }

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'blocked-materialize-'))
  try {
    const outfile = join(dir, 'bundle.cjs')
    await build({ entryPoints: [join(root, 'packages/campaign-engine/src/zalo/materialize.ts')], outfile, bundle: true,
      platform: 'node', format: 'cjs', target: 'node20', logLevel: 'warning' })
    const mod = require(outfile)

    const friends = [
      { userId: '1000000000000001', displayName: 'An', isBlocked: 0 },
      { userId: '1000000000000002', displayName: 'Bình', isBlocked: 1 },
      { userId: '1000000000000003', displayName: 'Chi', isBlocked: true },
      { userId: '1000000000000004', displayName: 'Dũng' },
      { userId: '1000000000000005', displayName: 'Em', isBlocked: '1' },
    ]
    const run = async extraSettings => {
      const calls = { inserted: null, contacts: null, holds: [], progress: [] }
      const port = {
        materializeState: async () => ({ vnDate: '2026-12-07', total: 0, pending: 0, running: 0, done: 0, markers: {}, note: null }),
        materializeClear: async () => ({ cleared: 0 }),
        materializeInsert: async (_c, rows) => { calls.inserted = rows; return { inserted: rows.length } },
        materializeHold: async (_c, hold) => { calls.holds.push(hold) },
        getAllFriendsPage: async (_c, _count, page) => page === 1 ? friends : [],
        friendTagConversations: async () => ['1000000000000001', '1000000000000002'],
        getFriendRecommendations: async () => ({}),
        getSentFriendRequests: async () => ({}),
        saveFriendContacts: async (_c, raws) => { calls.contacts = raws },
      }
      const prepare = mod.buildZaloPrepareTargets({ id: 1, actionId: 'zalo_message_friend', extraSettings }, port, { campaignName: 'Thử', random: () => 0 })
      assert.ok(prepare, 'chế độ toàn bộ / theo tag phải lấy danh sách đầu lượt')
      const controller = new AbortController()
      const result = await prepare({ leaseToken: 't', signal: controller.signal, hasTargets: false, sleep: async () => true,
        progress: text => calls.progress.push(text), trace: () => {}, markStarted: () => {} })
      return { ...calls, result }
    }

    const all = await run({ zaloFriendTargetMode: 'all_friends' })
    assert.deepEqual(all.inserted.map(r => r.uid), ['1000000000000001', '1000000000000004'])
    assert.equal(all.contacts.length, 5, 'vẫn lưu danh bạ cả người bị chặn')
    assert.ok(all.progress.includes('ℹ️ Bỏ qua 3 bạn bè tài khoản đã chặn'))
    assert.ok(all.progress.includes('✅ Đã thêm 2 bạn bè Zalo vào chiến dịch "Thử"'))
    assert.deepEqual(all.result, { kind: 'retry' })
    ok('toàn bộ bạn bè, chưa có khoá (= ô tích): bỏ 3 người bị chặn (1 / true / "1"), giữ người không có cờ')

    const off = await run({ zaloFriendTargetMode: 'all_friends', zaloSkipBlockedByAccount: false })
    assert.equal(off.inserted.length, 5)
    assert.ok(!off.progress.some(text => text.includes('đã chặn')))
    ok('bỏ tích: như cũ, không in câu bỏ qua')

    const tagged = await run({ zaloFriendTargetMode: 'tagged_friends', zaloFriendSourceTagIds: ['t1'], zaloSkipBlockedByAccount: true })
    assert.deepEqual(tagged.inserted.map(r => r.uid), ['1000000000000001'])
    assert.equal(tagged.contacts.length, 2, 'theo tag: lưu bạn bè trong tag, kể cả người bị chặn')
    assert.ok(tagged.progress.includes('ℹ️ Bỏ qua 1 bạn bè tài khoản đã chặn'))
    ok('theo tag: lọc theo tag rồi bỏ người bị chặn')

    assert.equal(mod.isZaloFriendBlocked({ isBlocked: 0 }), false)
    assert.equal(mod.isZaloFriendBlocked({ isBlocked: null }), false)
    assert.equal(mod.isZaloFriendBlocked({}), false)
    assert.equal(mod.zaloSkipBlockedByAccount({}), true)
    assert.equal(mod.zaloSkipBlockedByAccount({ zaloSkipBlockedByAccount: 'false' }), true, 'chỉ false mới là bỏ tích')
    ok('cờ chặn và giá trị ô')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(`\n${passed} PASS`)
}
main().catch(error => { console.error(error); process.exit(1) })
