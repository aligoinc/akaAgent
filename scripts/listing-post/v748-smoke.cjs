// Bài kiểm V748 (Copy từ nguồn, đăng tin BĐS đợt 4) trên PostgreSQL 17 cục bộ: apply V738 → V748, hàm aka_agent_listing_source_v1 dưới vai trò
// Desktop (nhân viên lấy từ phiên): lưu nguồn, nhận lượt (giữ chỗ), sổ tin đã lấy, hàng chờ duyệt, lịch lượt kế, dọn 180 ngày, quyền, gỡ rồi apply lại.
// Bảng nền dùng chung với v738-smoke.cjs (đọc từ tệp đó).
// Chạy: LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v748-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '../..')
const read = name => fs.readFileSync(path.join(ROOT, 'migrations', `${name}.sql`), 'utf8')
const P1 = read('migration_v738_listing_post_p1'), P2 = read('migration_v738_listing_post_p2')
const V748 = read('migration_v748_listing_post_sources'), R748 = read('rollback_v748_listing_post_sources')
const v738Smoke = fs.readFileSync(path.join(__dirname, 'v738-smoke.cjs'), 'utf8')
const BASE = v738Smoke.slice(v738Smoke.indexOf('const BASE = `') + 'const BASE = `'.length, v738Smoke.indexOf('`\n\nlet checks'))

let checks = 0
const ok = (value, label) => { assert.ok(value, label); checks++ }
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++ }

async function main() {
  const cluster = startCluster({ port: 55748, label: 'aka-v748-', timeoutMs: 120000 })
  const db = await cluster.connect()
  const rejects = async (promise, pattern, label) => {
    await assert.rejects(promise, error => { assert.match(String(error.message), pattern, label); return true })
    checks++
  }
  const call = async (staff, action, payload = {}, fn = 'aka_agent_listing_source_v1') => {
    await db.query('BEGIN')
    try {
      await db.query('SET LOCAL ROLE aka_agent_desktop')
      if (staff !== null) await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'aka_agent_desktop', sub: `00000000-0000-0000-0000-0000000000${String(staff).padStart(2, '0')}` })])
      const { rows } = await db.query(`SELECT public.${fn}($1, $2::jsonb) AS r`, [action, JSON.stringify(payload)])
      await db.query('COMMIT')
      return rows[0].r
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    }
  }
  const settings = (patch = {}) => ({
    url: 'https://muaban.net/trang-ca-nhan/1704297', site: 'muaban', targets: [{ site: 'nhatot', accountId: 5 }, { site: 'batdongsan', accountId: 6 }, { site: 'batdongsan', accountId: 7 }],
    mode: 'review', perRun: 5, perDay: 10, times: ['08:00', '14:30'], siteSettings: {}, ...patch
  })
  try {
    await db.query(BASE)
    await db.query(P1)
    await db.query(P2)
    await db.query(V748)
    await assert.rejects(db.query(V748), /đã có bảng \/ hàm nguồn/); checks++
    await db.query('ROLLBACK')

    // Quyền
    eq((await db.query(`SELECT has_function_privilege('anon', 'public.aka_agent_listing_source_v1(text,jsonb)', 'EXECUTE') a,
      has_function_privilege('aka_agent_desktop', 'public.aka_agent_listing_source_v1(text,jsonb)', 'EXECUTE') d,
      has_table_privilege('aka_agent_desktop', 'private.auto_listing_sources', 'SELECT') t`)).rows[0], { a: false, d: true, t: false }, 'quyền')
    await rejects(call(null, 'due'), /listing_post_no_session/, 'không có phiên')
    await rejects(call(21, 'due'), /listing_post_not_enabled/, 'tổ chức chưa bật')
    await rejects(call(11, 'xyz'), /listing_post_invalid_action/)

    // Lưu nguồn
    const request = 'aaaaaaaa-0000-4000-8000-000000000101', group = 'bbbbbbbb-0000-4000-8000-000000000101'
    for (const bad of [
      settings({ mode: 'manual' }), settings({ times: [] }), settings({ times: ['25:00'] }), settings({ perRun: 0 }), settings({ perRun: 11, perDay: 10 }),
      settings({ perDay: 51 }), settings({ mode: 'x' }), settings({ targets: [] }), settings({ targets: [{ site: 'x', accountId: 1 }] }), settings({ url: 'ftp://a.b/cdef' })
    ]) await rejects(call(11, 'save', { requestId: request, groupId: group, settings: bad }), /listing_post_invalid_payload/, `cài đặt sai: ${JSON.stringify(bad).slice(0, 60)}`)
    const saved = await call(11, 'save', { requestId: request, groupId: group, settings: settings() })
    eq([saved.ok, saved.existing, saved.source.groupId, saved.source.active, saved.source.todayTaken], [true, false, group, true, 0])
    ok(Math.abs(Date.parse(saved.source.nextRunAt) - Date.now()) < 60_000, 'lượt đầu chạy ngay sau khi lưu')
    const again = await call(11, 'save', { requestId: request, groupId: group, settings: settings({ perRun: 1 }) })
    eq([again.existing, again.source.id, again.source.settings.perRun], [true, saved.source.id, 5], 'lưu lại cùng mã: trả nguồn đã tạo')
    const id = saved.source.id
    eq(await call(12, 'get', { id }), { ok: false, reason: 'not_found' }, 'nhân viên khác không đọc được')
    eq((await call(11, 'get', { groupId: group })).source.id, id, 'đọc theo nhóm')

    // Nhận lượt: giữ chỗ, lượt thứ hai không nhận lại
    const due = await call(11, 'due')
    eq(due.items.length, 1)
    const token = due.items[0].runToken
    ok(token, 'có mã giữ chỗ')
    eq((await call(11, 'due')).items, [], 'đang giữ chỗ: không nhận lại')
    eq((await call(12, 'due')).items, [], 'nhân viên khác không nhận')

    // Sổ tin đã lấy + tin gốc
    const listing = { version: 1, fields: { title: { value: 'Bán nhà', source: { kind: 'user' } } }, photos: [], siteOverrides: { batdongsan: { title: 'Bán' } } }
    await rejects(call(11, 'item_save', { sourceId: id, runToken: token, key: 'MUABAN:1', url: 'https://muaban.net/a-id71415790', status: 'review', listing }), /invalid_payload/, 'khoá sai')
    eq((await call(11, 'item_save', { sourceId: id, runToken: 'cccccccc-0000-4000-8000-000000000001', key: 'muaban:71415790', url: 'https://muaban.net/a-id71415790', status: 'skipped' })).reason, 'lease_lost', 'sai mã giữ chỗ')
    const item1 = await call(11, 'item_save', { sourceId: id, runToken: token, key: 'muaban:71415790', url: 'https://muaban.net/a-id71415790', status: 'review', title: 'Bán nhà',
      listing, media: [{ id: 'p' }], targets: [{ site: 'nhatot', accountId: 5, campaignId: 100 }], siteIssues: { batdongsan: 'Batdongsan cần Pháp lý.' }, rotation: { nhatot: 1 } })
    eq([item1.ok, item1.existing, item1.item.status, item1.item.siteIssues], [true, false, 'review', { batdongsan: 'Batdongsan cần Pháp lý.' }])
    ok(item1.item.listingPostId > 0, 'tạo tin gốc')
    const post = (await db.query(`SELECT source, source_key, group_id::text, title FROM private.auto_listing_posts WHERE id = $1`, [item1.item.listingPostId])).rows[0]
    eq(post, { source: 'copy', source_key: `source:${id}:muaban:71415790`, group_id: group, title: 'Bán nhà' }, 'tin gốc copy từ nguồn')
    eq((await call(11, 'get', { id: item1.item.listingPostId }, 'aka_agent_listing_post_v1')).listing, listing, 'bộ chạy đọc được tin gốc (kèm giá trị riêng từng trang)')
    const dup = await call(11, 'item_save', { sourceId: id, runToken: token, key: 'muaban:71415790', url: 'https://muaban.net/a-id71415790', status: 'review', listing })
    eq([dup.existing, dup.item.id], [true, item1.item.id], 'không lấy trùng')
    eq((await db.query(`SELECT count(*)::int n FROM private.auto_listing_posts WHERE source = 'copy'`)).rows[0].n, 1, 'không tạo tin gốc thứ hai')
    await call(11, 'item_save', { sourceId: id, runToken: token, key: 'muaban:71393119', url: 'https://muaban.net/b-id71393119', status: 'skipped', reason: 'Trang này không phải một tin bất động sản.' })
    await call(11, 'item_save', { sourceId: id, runToken: token, key: 'muaban:71000001', url: 'https://muaban.net/c-id71000001', status: 'queued', title: 'Tự đăng', listing, targets: [] })
    eq((await call(11, 'seen', { sourceId: id, keys: ['muaban:71415790', 'muaban:71393119', 'muaban:99999999'] })).keys.sort(), ['muaban:71393119', 'muaban:71415790'])
    eq((await call(11, 'get', { id })).source.todayTaken, 2, 'tin lấy hôm nay: chờ duyệt + đã đưa vào hàng đăng')
    eq((await call(11, 'get', { id })).source.rotation, { nhatot: 1 }, 'lưu vòng chia tài khoản')

    // Hàng chờ duyệt
    eq((await call(11, 'items', { sourceId: id, statuses: ['review'] })).items.map(i => i.key), ['muaban:71415790'])
    eq((await call(11, 'items', { sourceId: id })).items.length, 3)
    eq((await call(12, 'item_mark', { itemId: item1.item.id, status: 'approved' })).reason, 'not_found', 'nhân viên khác không duyệt được')
    eq((await call(11, 'item_mark', { itemId: item1.item.id, status: 'approved' })).item.status, 'approved')
    eq((await call(11, 'item_mark', { itemId: item1.item.id, status: 'rejected' })).reason, 'not_review', 'đã duyệt thì không đổi')
    await rejects(call(11, 'item_mark', { itemId: item1.item.id, status: 'queued' }), /invalid_payload/)

    // Kết thúc lượt: lượt kế theo giờ, bỏ giữ chỗ, dọn tin quá 180 ngày
    await db.query(`UPDATE private.auto_listing_source_items SET created_at = now() - interval '181 days' WHERE item_key = 'muaban:71393119'`)
    eq((await call(11, 'run_done', { sourceId: id, runToken: 'cccccccc-0000-4000-8000-000000000002', result: {} })).reason, 'lease_lost')
    const done = await call(11, 'run_done', { sourceId: id, runToken: token, result: { listed: 3, taken: 2 } })
    eq(done.source.lastResult, { listed: 3, taken: 2 })
    const next = Date.parse(done.source.nextRunAt)
    const expectNext = (await db.query(`SELECT private.aka_agent_listing_source_next('["08:00","14:30"]', clock_timestamp()) t`)).rows[0].t
    ok(Math.abs(next - expectNext.getTime()) < 5_000 && next > Date.now(), 'lượt kế = giờ chọn kế tiếp')
    eq((await call(11, 'seen', { sourceId: id, keys: ['muaban:71393119'] })).keys, [], 'tin quá 180 ngày đã dọn')
    eq((await db.query(`SELECT run_token FROM private.auto_listing_sources WHERE id = $1`, [id])).rows[0].run_token, null)
    ok((await call(11, 'due')).nextAt, 'có giờ lượt kế cho bộ hẹn giờ')
    eq((await call(11, 'item_save', { sourceId: id, runToken: token, key: 'muaban:1234567', url: 'https://muaban.net/d-id1234567', status: 'skipped' })).reason, 'lease_lost', 'hết giữ chỗ')

    // Giờ VN: 08:00 và 14:30 → lượt kế sau 08:00 VN là 14:30 VN cùng ngày, sau 14:30 là 08:00 hôm sau
    const at = async (from) => (await db.query(`SELECT to_char(private.aka_agent_listing_source_next('["14:30","08:00"]', $1::timestamptz) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI') t`, [from])).rows[0].t
    eq(await at('2026-12-09 08:00:00+07'), '2026-12-09 14:30')
    eq(await at('2026-12-09 14:30:00+07'), '2026-12-10 08:00')
    eq(await at('2026-12-09 23:59:00+07'), '2026-12-10 08:00')

    // Sửa cài đặt, tạm dừng, chạy ngay
    await rejects(call(11, 'update', { id, settings: settings({ url: 'https://muaban.net/trang-ca-nhan/2' }) }), /invalid_payload/, 'không đổi link')
    await rejects(call(11, 'update', { id, settings: settings({ targets: [{ site: 'nhatot', accountId: 5 }] }) }), /invalid_payload/, 'không đổi tài khoản')
    const upd = await call(11, 'update', { id, settings: settings({ times: ['21:00'], perRun: 2, mode: 'auto' }) })
    eq([upd.source.settings.perRun, upd.source.settings.mode], [2, 'auto'])
    const paused = await call(11, 'update', { id, active: false })
    eq(paused.source.active, false)
    eq((await call(11, 'run_now', { id })).reason, 'paused')
    eq((await call(11, 'due')).items, [], 'nguồn tạm dừng không chạy')
    const resumed = await call(11, 'update', { id, active: true })
    ok(resumed.source.active && Date.parse(resumed.source.nextRunAt) > Date.now(), 'bật lại: lượt kế theo giờ')
    eq((await call(11, 'run_now', { id })).ok, true)
    eq((await call(11, 'due')).items.length, 1, 'chạy ngay')

    // Gỡ rồi apply lại
    await db.query(R748)
    eq((await db.query(`SELECT to_regclass('private.auto_listing_sources') t`)).rows[0].t, null)
    await db.query(V748)
    eq((await db.query(`SELECT count(*)::int n FROM private.auto_listing_sources`)).rows[0].n, 0)
    console.log(`v748-smoke: ${checks} phép kiểm đạt`)
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
