// Kết quả tra số cho akaChat trên Desktop (tài khoản Zalo chạy trên máy): chiều lời mời kết bạn.
// Cờ của Zalo mô tả người được tra: is_requested = tài khoản đã mời họ, is_requesting = họ đang mời tài khoản.
// Chạy: node scripts/zalo-lookup-friendship-smoke.cjs
const assert = require('node:assert/strict')
const { readFileSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { buildSync } = require('esbuild')

const dir = mkdtempSync(join(tmpdir(), 'zalo-lookup-friendship-'))
try {
  buildSync({ entryPoints: [resolve(__dirname, '../src/shared/zaloLookupFriendship.ts')], outfile: join(dir, 'core.cjs'), bundle: true, platform: 'node', format: 'cjs' })
  const { zaloLookupFriendship } = require(join(dir, 'core.cjs'))
  const status = (isFriend, isRequested, isRequesting) => ({ isFriend, isRequested, isRequesting })

  // 1. Tài khoản đã gửi lời mời (Zalo: is_requested = 1) → "Đã gửi lời mời", không mời lại được.
  assert.deepEqual(zaloLookupFriendship(status(false, true, false)), {
    friendship: { isFriend: false, isRequested: false, isRequesting: true, canSendFriendRequest: false },
    friendshipStatusCode: 'request_sent'
  })
  // 2. Khách đang mời tài khoản (Zalo: is_requesting = 1) → "Đã nhận lời mời".
  assert.deepEqual(zaloLookupFriendship(status(false, false, true)), {
    friendship: { isFriend: false, isRequested: true, isRequesting: false, canSendFriendRequest: false },
    friendshipStatusCode: 'request_received'
  })
  // 3. Bạn bè thì không còn lời mời nào, dù Zalo còn trả cờ cũ.
  assert.deepEqual(zaloLookupFriendship(status(true, true, true)), {
    friendship: { isFriend: true, isRequested: false, isRequesting: false, canSendFriendRequest: false },
    friendshipStatusCode: 'friend'
  })
  // 4. Người lạ: mời được.
  assert.deepEqual(zaloLookupFriendship(status(false, false, false)), {
    friendship: { isFriend: false, isRequested: false, isRequesting: false, canSendFriendRequest: true },
    friendshipStatusCode: 'stranger'
  })
  // 5. Mọi tổ hợp: mời được khi và chỉ khi không có gì trong ba điều trên; hai chiều cùng có thì ưu tiên "đã gửi".
  for (const isFriend of [true, false]) for (const isRequested of [true, false]) for (const isRequesting of [true, false]) {
    const { friendship, friendshipStatusCode } = zaloLookupFriendship(status(isFriend, isRequested, isRequesting))
    assert.equal(friendship.canSendFriendRequest, !isFriend && !isRequested && !isRequesting)
    assert.equal(friendshipStatusCode, isFriend ? 'friend' : isRequested ? 'request_sent' : isRequesting ? 'request_received' : 'stranger')
  }
  // 6. Đồng bộ chat trên máy dùng đúng hàm này, không tự đọc hai cờ.
  const service = readFileSync(resolve(__dirname, '../src/main/services/zaloLocalChatSyncService.ts'), 'utf8')
  assert.match(service, /zaloLookupFriendship\(status\)/)
  assert.doesNotMatch(service, /status\.isRequest(ed|ing)/)
  // 7. zaloRuntimeService giữ nguyên tên cờ của Zalo (isRequested ← is_requested).
  const runtime = readFileSync(resolve(__dirname, '../src/main/services/zaloRuntimeService.ts'), 'utf8')
  assert.match(runtime, /isRequested: Number\(status\?\.is_requested \|\| 0\) === 1/)
  assert.match(runtime, /isRequesting: Number\(status\?\.is_requesting \|\| 0\) === 1/)
  console.log('zalo-lookup-friendship-smoke: 7 nhóm đạt')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
