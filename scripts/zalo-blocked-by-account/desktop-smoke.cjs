// Smoke test phần Desktop của "Không gửi tin đến Zalo đã bị tài khoản chặn" (V729; docs/ZALO_BLOCKED_BY_ACCOUNT_EXCLUSION_PLAN.md):
// - src/shared/campaignBlockedTargets.ts trùng từng byte bản gốc WebApp (đặt WEBAPP_REPO để so),
// - dịch vụ tiến trình chính (campaignBlockedTargetsService): chia lượt Zalo ID, gộp kết quả, kênh IPC, bỏ người bị chặn ở Thêm data,
//   chuyển dòng đang chờ sau khi lưu bản sửa, ô bỏ tích / bạn bè lấy lúc chạy / Nhóm data thì không lọc, không kiểm được thì lưu như cũ.
// Chạy: node scripts/zalo-blocked-by-account/desktop-smoke.cjs   (WEBAPP_REPO=../akaAgentWebApp để so md5)
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { build } = require('esbuild')

const root = resolve(__dirname, '../..')
let passed = 0
const ok = label => { passed += 1; console.log(`ok ${passed} - ${label}`) }

async function main() {
  const shared = readFileSync(join(root, 'src/shared/campaignBlockedTargets.ts'))
  const webapp = process.env.WEBAPP_REPO ? join(resolve(process.env.WEBAPP_REPO), 'packages/control-api/src/campaignBlockedTargets.ts') : null
  if (webapp && existsSync(webapp)) {
    const md5 = buf => createHash('md5').update(buf).digest('hex')
    assert.equal(md5(shared), md5(readFileSync(webapp)), 'src/shared/campaignBlockedTargets.ts phải chép nguyên văn từ WebApp')
    ok('hợp đồng dùng chung trùng bản WebApp')
  }

  const dir = mkdtempSync(join(tmpdir(), 'blocked-targets-desktop-'))
  const outfile = join(dir, 'bundle.cjs')
  try {
    await build({
      stdin: { contents: `export * from './src/main/services/campaignBlockedTargetsService'; export * from './src/shared/campaignBlockedTargets';`, resolveDir: root },
      outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node20', logLevel: 'warning',
      plugins: [{ name: 'fakes', setup(plugin) {
        plugin.onResolve({ filter: /data\/supabaseClient$/ }, () => ({ path: 'supabase', namespace: 'fake' }))
        plugin.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: 'export const getSupabaseClient = () => { throw new Error("không dùng DB thật") }', loader: 'js' }))
      } }],
    })
    const mod = require(outfile)

    // DB giả: luật V729 rút gọn (tài khoản 11 chặn hai người; dòng đang chờ của chiến dịch 77 trùng một người).
    const blockedBy = new Map([[11, new Set(['1000000000000002', '1000000000000003'])], [12, new Set()]])
    const calls = []
    let mode = 'ok'
    mod.setBlockedTargetsRpcForTest(async payload => {
      calls.push(payload)
      if (mode === 'missing') throw Object.assign(new Error('Could not find the function'), { code: 'PGRST202' })
      if (mode === 'error') throw new Error('timeout')
      if (mode === 'off') return { ok: true, enabled: false, accounts: [] }
      if (payload.mode === 'uids') {
        return { ok: true, enabled: true, accounts: payload.accountIds.map(id => {
          const set = blockedBy.get(id) ?? new Set()
          const hits = payload.uids.filter(uid => set.has(uid))
          return { accountId: id, accountName: `Zalo ${id}`, known: true, blockedTotal: set.size, blockedUids: hits, blocked: hits.map(uid => ({ uid, name: `Khách ${uid.slice(-1)}` })) }
        }) }
      }
      if (payload.mode === 'campaign') return { ok: true, enabled: true, applies: true, campaignId: payload.campaignId, skipEnabled: true, checkedRows: 3, truncated: false, blockedRows: 1, blockedInputIds: [501],
        account: { accountId: 11, accountName: 'Zalo 11', known: true, blockedTotal: 2, blocked: [{ uid: '1000000000000002', name: 'Khách 2' }] } }
      if (payload.mode === 'apply') return { ok: true, enabled: true, held: 1 }
      throw new Error('mode lạ')
    })

    // 1. IPC theo danh sách: chia lượt 2.000 Zalo ID, gộp kết quả theo tài khoản; danh sách rỗng vẫn hỏi một lượt.
    const many = Array.from({ length: 4500 }, (_, i) => String(1000000000000000 + i))
    calls.length = 0
    const big = await mod.handleBlockedTargetsIpc({ actionId: 'zalo_message_group_member', accountIds: [11, 12, 11], uids: many })
    assert.equal(big.ok, true)
    assert.equal(calls.length, 3, 'chia 3 lượt')
    assert.deepEqual(calls.map(c => c.uids.length), [2000, 2000, 500])
    assert.deepEqual(calls[0].accountIds, [11, 12], 'tài khoản không trùng')
    assert.deepEqual(big.data.accounts.map(a => [a.accountId, a.blockedUids.sort()]), [[11, ['1000000000000002', '1000000000000003']], [12, []]])
    calls.length = 0
    const empty = await mod.handleBlockedTargetsIpc({ actionId: 'zalo_message_friend', accountIds: [11], uids: [] })
    assert.equal(calls.length, 1)
    assert.equal(empty.data.accounts[0].blockedTotal, 2)
    ok('IPC: chia lượt, gộp kết quả, danh sách rỗng vẫn hỏi tài khoản đang chặn bao nhiêu người')

    // 2. Loại không áp dụng / thiếu tài khoản / theo chiến dịch.
    calls.length = 0
    assert.deepEqual((await mod.handleBlockedTargetsIpc({ actionId: 'zalo_message_group', accountIds: [11], uids: ['1'] })).data.available, false)
    assert.equal(calls.length, 0, 'loại không có ô: không gọi DB')
    // Nhắn tin theo SĐT (V753 / V754): chỉ lọc lúc chạy, IPC chỉ hỏi tài khoản đang chặn bao nhiêu người, không gửi danh sách SĐT.
    const phone = await mod.handleBlockedTargetsIpc({ actionId: 'zalo_message_phone', accountIds: [11], uids: ['0911000001'] })
    assert.equal(phone.data.available, true)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].uids, [])
    calls.length = 0
    assert.equal((await mod.handleBlockedTargetsIpc({ actionId: 'zalo_message_friend', accountIds: [] })).ok, false)
    const byCampaign = await mod.handleBlockedTargetsIpc({ campaignId: 77 })
    assert.equal(byCampaign.data.campaign.blockedRows, 1)
    assert.equal(byCampaign.data.accounts[0].accountId, 11)
    ok('IPC: loại không áp dụng không gọi DB, thiếu tài khoản báo lỗi, theo chiến dịch trả dòng đang chờ')

    // 3. Thêm data: bỏ đúng người bị chặn (so Zalo ID đã chuẩn hoá), giữ thứ tự.
    const campaign = { id: 77, actionId: 'zalo_message_group_member', accountId: 11, dataTargetSourceMode: 'direct', extraSettings: {} }
    const rows = [{ uid: '1000000000000001' }, { uid: ' 1000000000000002 ' }, { uid: '1000000000000003' }, { uid: '1000000000000004' }]
    const appended = await mod.removeBlockedOnAppend(campaign, rows)
    assert.equal(appended.removed, 2)
    assert.deepEqual(appended.kept.map(r => r.uid), ['1000000000000001', '1000000000000004'])
    ok('Thêm data: bỏ người bị chặn, giữ thứ tự, chưa có khoá = ô đang tích')

    // 4. Ô bỏ tích, bạn bè lấy lúc chạy, Nhóm data: không gọi DB, giữ nguyên.
    calls.length = 0
    for (const variant of [
      { ...campaign, extraSettings: { zaloSkipBlockedByAccount: false } },
      { ...campaign, actionId: 'zalo_message_friend', extraSettings: { zaloFriendTargetMode: 'all_friends' } },
      { ...campaign, actionId: 'zalo_message_friend', extraSettings: { zaloFriendTargetMode: 'tagged_friends' } },
      { ...campaign, dataTargetSourceMode: 'data_group' },
    ]) {
      const result = await mod.removeBlockedOnAppend(variant, rows)
      assert.equal(result.removed, 0)
      assert.equal(result.kept.length, rows.length)
      assert.equal(await mod.applyBlockedAfterUpdate(variant), 0)
    }
    assert.equal(calls.length, 0)
    ok('Ô bỏ tích / bạn bè "toàn bộ", "theo tag" / Nhóm data: không lọc, không gọi DB')

    // 5. Sau khi lưu bản sửa: gọi apply một lần.
    calls.length = 0
    assert.equal(await mod.applyBlockedAfterUpdate({ ...campaign, extraSettings: { zaloSkipBlockedByAccount: true } }), 1)
    assert.deepEqual(calls, [{ mode: 'apply', campaignId: 77 }])
    ok('Lưu bản sửa: chuyển dòng đang chờ trùng người bị chặn (một lượt apply)')

    // 6. Không kiểm được: DB chưa có hàm, lỗi, công tắc tắt → lưu như cũ.
    for (const m of ['missing', 'error', 'off']) {
      mode = m
      const result = await mod.removeBlockedOnAppend(campaign, rows)
      assert.equal(result.removed, 0, m)
      assert.equal((await mod.handleBlockedTargetsIpc({ actionId: 'zalo_message_group_member', accountIds: [11], uids: ['1000000000000002'] })).data.available, false, m)
      assert.equal(await mod.applyBlockedAfterUpdate(campaign), 0, m)
    }
    mode = 'ok'
    ok('Không kiểm được (chưa có hàm, lỗi, công tắc tắt): giữ nguyên danh sách, form không báo')

    // 7. Câu cho khách.
    const account = { accountId: 11, accountName: 'Zalo A', known: true, blockedTotal: 5, blockedUids: [], blocked: [] }
    assert.equal(mod.describeBlockedPreview(account, 2), 'Tài khoản Zalo A đang chặn 5 người. 2 người trong danh sách sẽ không được đưa vào chiến dịch.')
    assert.equal(mod.describeBlockedPreview({ ...account, blockedTotal: 0, known: false }, 0), 'Chưa đọc danh sách bạn bè của tài khoản Zalo A nên chưa biết ai đang bị chặn.')
    assert.equal(mod.describeBlockedRemoved(1200), 'Đã bỏ 1.200 người tài khoản đã chặn.')
    ok('Câu cho khách')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(`\n${passed} PASS`)
}

main().catch(error => { console.error(error); process.exit(1) })
