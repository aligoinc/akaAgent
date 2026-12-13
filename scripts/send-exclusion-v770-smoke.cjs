#!/usr/bin/env node
// Kiểm phần so khớp loại trừ của V770 (Nhóm data quét bằng chính tài khoản gửi không đòi Zalo global ID) trên PostgreSQL cục bộ dựng như production:
// V657 + V666 + V668 p1/p2 + V676; thân hàm so khớp phải trùng md5 production đọc 12/12/2026. Cùng bộ ca chạy trước V770, sau V770, sau khi trả thân cũ.
// Phần phân loại / chính sách và nguyên tệp migration: scripts/engine-v2-profile-limit-v770-smoke.cjs.
//   PG_MODULE_DIR=<thư mục có node_modules/pg> LC_ALL=C node scripts/send-exclusion-v770-smoke.cjs
'use strict'
process.env.SX_WITH_V666 ??= '1'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { buildDb } = require('./send-exclusion-v657-fixture.cjs')
const applyV668 = require('./gid-trust-apply-migration.cjs')
const V676 = require('./build-v676-sql.cjs')
const V770 = require('./build-v770-sql.cjs')
const ROOT = path.resolve(__dirname, '..')

let passed = 0, failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name) } catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n')) }
}
const ORG = 7770, ORG2 = 7779, STAFF = 77701
let seq = 777000
const id = () => ++seq
const G = k => ('G' + k).padEnd(32, '0')

async function main() {
  assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V770.NAME}.sql`), 'utf8'), V770.migration, 'file migration = bản sinh')
  assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V770.ROLLBACK_NAME}.sql`), 'utf8'), V770.rollback, 'file gỡ = bản sinh')
  const T = await buildDb({ label: 'aka-v770-match-' })
  const { db, one, q } = T
  const cols = {}
  const ins = async (table, rows) => {
    rows = Array.isArray(rows) ? rows : [rows]
    cols[table] ??= (await q(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`, [table])).map(r => r.column_name)
    const keys = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => cols[table].includes(k))
    const list = keys.map(k => `"${k}"`).join(', ')
    await db.query(`INSERT INTO public."${table}" (${list}) OVERRIDING SYSTEM VALUE SELECT ${list} FROM jsonb_populate_recordset(NULL::public."${table}", $1::jsonb)`, [JSON.stringify(rows)])
  }
  const md5Now = async () => (await one(`SELECT md5(pg_get_functiondef(to_regprocedure($1))) m`, [V770.MATCH_SIG])).m
  try {
    await T.applyV657()
    await applyV668(db)
    assert.equal(await md5Now(), V676.OLD_MD5)
    await db.query(V676.NEW)
    assert.equal(await md5Now(), V770.MATCH_OLD_MD5, 'DB thử có đúng thân hàm production 12/12 (V657 + V666 + V668 + V676)')

    // Cột / giá trị mặc định production có mà DB thử chưa có.
    await db.query('ALTER TABLE public.zalo_accounts ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(); ALTER TABLE public.chat_zalo_account ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(); ALTER TABLE public.auto_account_contacts ADD COLUMN IF NOT EXISTS created_at timestamptz; ALTER TABLE public.auto_account_contacts ALTER COLUMN created_at SET DEFAULT now()')

    await db.query(`INSERT INTO public.org_organization (id, name) VALUES ($1, 'Org V770') ON CONFLICT DO NOTHING`, [ORG])
    await ins('org_staff', { id: STAFF, organization_id: ORG, username: 'v770', password: 'pw', is_active: true })
    const cat = async code => (await one(`SELECT id FROM public.category_item WHERE code=$1 LIMIT 1`, [code]))?.id
    let catPerson = await cat('zalo_person')
    if (!catPerson) { catPerson = 990777; await ins('category_item', { id: catPerson, code: 'zalo_person', name: 'Zalo User' }) }
    // Tài khoản Zalo; nick = zalo_accounts dùng chung (hai tài khoản cùng nick dùng cùng một dòng zalo_accounts).
    const nick = async () => { const za = id(); await ins('zalo_accounts', { id: za, zalo_uid: 'nick' + za, metadata: {} }); return za }
    const acc = async za => {
      const a = id()
      await ins('auto_accounts', { id: a, name: 'Zalo ' + a, flatform_type: 'zalo', login_status: 'đã đăng nhập', status: 'chờ xử lý', is_active: true, is_delete: false,
        staff_id: STAFF, organization_id: ORG, is_zalo_server: false, is_zalo_show_web: false, zalo_account_id: za })
      return a
    }
    const contact = async (account, uid, more = {}) => { const c = id(); await ins('auto_account_contacts', { id: c, account_id: account, contact_type: 'person', uid, is_delete: false,
      staff_id: STAFF, organization_id: ORG, flatform_type: 'zalo', ...more }); return c }
    const group = async extra => { const g = id(); await ins('auto_account_contact_groups', { id: g, is_delete: false, staff_id: STAFF, organization_id: ORG, name: 'G' + g, ...extra }); return g }
    const member = (g, c) => ins('auto_account_contact_group_members', { id: id(), group_id: g, contact_id: c, is_delete: false })
    const list = async (account, uids) => { const g = await group({ purpose: 'zalo_friend_blocklist', account_id: account, contact_type: 'person', name: 'Không gửi ' + account })
      for (const u of uids) await member(g, await contact(account, u)); return g }
    const dataGroup = async (members, type = catPerson) => { const g = await group({ purpose: 'data_group', data_type_category_item_id: type })
      for (const [a, u, more] of members) await member(g, await contact(a, u, more)); return g }
    const campaign = async account => { const c = id(); await ins('auto_campaigns', { id: c, name: 'C' + c, action_id: 'zalo_message_group_member', account_id: account,
      status: 'đang chạy', is_delete: false, staff_id: STAFF, organization_id: ORG, schedule: new Date().toISOString(), schedule_type: 'daily',
      extra_settings: { enableMessage: true } }); return c }
    const match = async (account, selection, { uid, gid = null, final = true }) => {
      const c = await campaign(account)
      return (await one(`SELECT private.aka_agent_send_exclusion_match(c, $2::bigint, $3::jsonb, NULL, $4::text, $5::text, $6::boolean) m
        FROM public.auto_campaigns c WHERE c.id=$1`, [c, account, JSON.stringify(selection), gid, uid ?? null, final])).m
    }
    const sel = (blocklistIds, extra = {}) => ({ groupId: null, blocklistIds, ...extra })
    const UNKNOWN = 'Chưa xác định được khách để kiểm tra loại trừ.'

    // Tài khoản gửi A (nick NA), A2 cùng nick NA, B nick khác, C chưa có nick (chưa đăng nhập lần nào).
    const NA = await nick(), NB = await nick()
    const A = await acc(NA), A2 = await acc(NA), B = await acc(NB)
    const N = k => `71000000000000${String(k).padStart(4, '0')}`
    const own = await dataGroup([[A, N(1)], [A, N(2)]])
    const ownAndSameNick = await dataGroup([[A, N(1)], [A2, N(3)]])
    const mixed = await dataGroup([[A, N(1)], [B, N(4)]])
    const otherOnly = await dataGroup([[B, N(4)]])
    const noAccount = await dataGroup([[A, N(1)], [null, N(5)]])
    const badUid = await dataGroup([[A, N(1)], [A, 'u-la']])
    const emptyUid = await dataGroup([[A, N(1)], [A, null]])
    const otherOrg = await dataGroup([[A, N(1)], [A, N(6), { organization_id: ORG2 }]])
    const empty = await dataGroup([])
    const removed = await dataGroup([[A, N(1)], [B, N(7)]])
    await db.query(`UPDATE public.auto_account_contact_group_members m SET is_delete = true FROM public.auto_account_contacts c WHERE c.id = m.contact_id AND m.group_id = $1 AND c.uid = $2`, [removed, N(7)])
    const deletedContact = await dataGroup([[A, N(1)], [B, N(8)]])
    await db.query(`UPDATE public.auto_account_contacts SET is_delete = true WHERE uid = $1`, [N(8)])
    // Tài khoản đã đổi Zalo: người lưu trước khi Zalo đang gửi xuất hiện thì Zalo ID là của Zalo cũ; tài khoản chưa ghi Zalo nào thì không chứng minh được.
    const oldNick = await dataGroup([[A, N(1)], [A, N(11), { created_at: new Date(Date.now() - 40 * 86400000).toISOString() }]])
    const ownList = await list(A, [N(9)]), otherList = await list(B, [N(10)])
    const sent = await campaign(B)

    const dg = (ids, extra = {}) => ({ groupId: null, blocklistIds: [], dataGroupIds: ids, ...extra })
    const outcome = m => m.match ? 'excluded' : (m.unknown ? 'unknown' : 'allowed')
    const out = { uid: N(99) } // người không thuộc nhóm nào
    // [tên, lựa chọn, tham số, trước V770, sau V770]
    const cases = [
      ['nhóm quét bằng chính tài khoản gửi, người ngoài nhóm, không có Global ID (ca 75214)', dg([own]), out, 'unknown', 'allowed'],
      ['nhóm quét bằng chính tài khoản gửi, người trong nhóm, không có Global ID', dg([own]), { uid: N(2) }, 'excluded', 'excluded'],
      ['nhóm của chính tài khoản + tài khoản cùng nick, người ngoài nhóm', dg([ownAndSameNick]), out, 'unknown', 'allowed'],
      ['nhóm của tài khoản cùng nick, người trong nhóm', dg([ownAndSameNick]), { uid: N(3) }, 'excluded', 'excluded'],
      ['nhóm lẫn người của Zalo khác nick: vẫn cần Global ID', dg([mixed]), out, 'unknown', 'unknown'],
      ['nhóm lẫn người của Zalo khác nick, người trong nhóm của chính tài khoản', dg([mixed]), { uid: N(1) }, 'excluded', 'excluded'],
      ['nhóm chỉ có người của Zalo khác nick: vẫn cần Global ID', dg([otherOnly]), out, 'unknown', 'unknown'],
      ['nhóm có người không ghi tài khoản: vẫn cần Global ID', dg([noAccount]), out, 'unknown', 'unknown'],
      ['nhóm có Zalo ID không phải dãy số: vẫn cần Global ID', dg([badUid]), out, 'unknown', 'unknown'],
      ['nhóm có người thiếu Zalo ID: vẫn cần Global ID', dg([emptyUid]), out, 'unknown', 'unknown'],
      ['nhóm có người của tổ chức khác: vẫn cần Global ID', dg([otherOrg]), out, 'unknown', 'unknown'],
      ['nhóm có người lưu từ trước khi tài khoản đổi sang Zalo đang gửi: vẫn cần Global ID', dg([oldNick]), out, 'unknown', 'unknown'],
      ['nhóm có người lưu bằng Zalo cũ, người trong nhóm', dg([oldNick]), { uid: N(11) }, 'excluded', 'excluded'],
      ['hai nhóm, một nhóm còn người của Zalo khác: vẫn cần Global ID', dg([own, mixed]), out, 'unknown', 'unknown'],
      ['hai nhóm đều của chính tài khoản', dg([own, ownAndSameNick]), out, 'unknown', 'allowed'],
      ['nhóm trống', dg([empty]), out, 'unknown', 'allowed'],
      ['người của Zalo khác đã bị gỡ khỏi nhóm: không tính', dg([removed]), out, 'unknown', 'allowed'],
      ['liên hệ của Zalo khác đã bị xoá: không tính', dg([deletedContact]), out, 'unknown', 'allowed'],
      ['nhóm của chính tài khoản, không có Zalo ID lẫn Global ID', dg([own]), { uid: null }, 'unknown', 'unknown'],
      ['nhóm của chính tài khoản, Zalo ID không phải dãy số', dg([own]), { uid: 'u-la-2' }, 'unknown', 'unknown'],
      ['nhóm của chính tài khoản + danh sách Zalo ID của chính tài khoản', dg([own], { blocklistIds: [ownList] }), out, 'unknown', 'allowed'],
      ['nhóm của chính tài khoản + danh sách Zalo ID của Zalo khác: danh sách vẫn cần Global ID', dg([own], { blocklistIds: [otherList] }), out, 'unknown', 'unknown'],
      ['nhóm của chính tài khoản + chiến dịch đã gửi của Zalo khác: chiến dịch vẫn cần Global ID', dg([own], { sentCampaignIds: [sent] }), out, 'unknown', 'unknown'],
      ['có Global ID, ngoài nhóm', dg([own]), { ...out, gid: G('moi') }, 'allowed', 'allowed'],
      ['nhóm lẫn Zalo khác, có Global ID, ngoài nhóm', dg([mixed]), { ...out, gid: G('moi') }, 'allowed', 'allowed'],
      ['bước nhận data (chưa kết luận)', dg([own]), { ...out, final: false }, 'allowed', 'allowed']
    ]
    const run = async () => { const got = []; for (const [, selection, args] of cases) got.push(await match(A, selection, args)); return got }
    const runCases = async (phase, index) => {
      const got = await run()
      for (const [k, [name, , , ...expected]] of cases.entries()) {
        await check(`${phase}: ${name}`, async () => {
          assert.equal(outcome(got[k]), expected[index], JSON.stringify(got[k]))
          if (outcome(got[k]) === 'unknown') assert.equal(got[k].unknown, UNKNOWN)
        })
      }
      return got
    }
    const before = await runCases('trước V770', 0)

    // Chỉ thay thân hàm so khớp (phần phân loại, chính sách cần bảng engine đầy đủ: engine-v2-profile-limit-v770-smoke.cjs chạy nguyên tệp).
    await check('thay thân V770: md5 đúng bản sinh, quyền, chủ, cấu hình giữ nguyên', async () => {
      const meta = () => one(`SELECT p.proacl::text a, pg_get_userbyid(p.proowner) o, p.prosecdef d, p.provolatile v, p.proconfig::text c FROM pg_proc p WHERE p.oid=to_regprocedure($1)`, [V770.MATCH_SIG])
      const was = await meta()
      await db.query(V770.MATCH_NEW)
      assert.equal(await md5Now(), V770.MATCH_NEW_MD5)
      assert.deepEqual(await meta(), was)
    })
    const after = await runCases('sau V770', 1)
    await check('bước nhận data và mọi ca không đổi kết luận: kết quả trả về giống hệt từng trường', async () => {
      for (const [k, c] of cases.entries()) if (c[3] === c[4]) assert.deepEqual(after[k], before[k], c[0])
    })

    // Tài khoản Zalo Server quét QR thẳng trên Fly: không có zalo_accounts, nick nằm ở chat_zalo_account; tài khoản chưa ghi nick nào.
    await check('tài khoản trên Fly (nick ở bảng Chat): so thẳng Zalo ID; tài khoản chưa ghi nick nào: vẫn cần Global ID', async () => {
      const C = await acc(null), D = await acc(null)
      const ca = id(), ao = id()
      await ins('chat_zalo_account', { id: ca, zalo_id: 'nick-fly-' + ca, created_at: new Date(Date.now() - 86400000).toISOString() })
      await ins('chat_zalo_account_organization', { id: ao, auto_account_id: C, chat_zalo_account_id: ca, organization_id: ORG, created_at: new Date().toISOString() })
      const gC = await dataGroup([[C, N(21)]]), gD = await dataGroup([[D, N(22)]])
      assert.equal(outcome(await match(C, dg([gC]), out)), 'allowed')
      assert.equal(outcome(await match(C, dg([gC]), { uid: N(21) })), 'excluded')
      assert.equal(outcome(await match(D, dg([gD]), out)), 'unknown')
      assert.equal(outcome(await match(D, dg([gD]), { uid: N(22) })), 'excluded')
    })

    // Ngẫu nhiên: nhóm trộn nhiều loại người, người nhận bất kỳ; so với cách tính độc lập viết lại ở đây.
    await check('ngẫu nhiên 400 ca (tối đa 3 nhóm, trộn tài khoản / cùng nick / Zalo khác / thiếu tài khoản / Zalo ID lạ / lưu bằng Zalo cũ / đã gỡ): khớp cách tính độc lập', async () => {
      let seedv = Number(process.env.V770_SEED || 20261212)
      const rnd = n => { seedv = (seedv * 1103515245 + 12345) % 2147483648; return Math.floor(seedv / 65536) % n }
      const stats = { excluded: 0, unknown: 0, allowed: 0 }
      const pool = []
      for (let g = 0; g < 40; g++) {
        const size = rnd(5), people = []
        for (let k = 0; k < size; k++) {
          const uid = N(100 + rnd(12)), kind = rnd(g % 3 === 0 ? 11 : 4)
          people.push(kind < 3 ? { a: A, uid } : kind === 3 ? { a: A2, uid } : kind === 4 ? { a: B, uid } : kind === 5 ? { a: null, uid } : kind === 6 ? { a: A, uid: 'la-' + k } : kind === 7 ? { a: B, uid, gone: true } : kind === 8 ? { a: A, uid, gone: true } : kind === 9 ? { a: A, uid, old: true } : { a: A, uid, org: ORG2 })
        }
        const gid = await dataGroup([])
        for (const p of people) {
          const c = await contact(p.a, p.uid, { ...(p.org ? { organization_id: p.org } : {}), ...(p.old ? { created_at: new Date(Date.now() - 40 * 86400000).toISOString() } : {}) })
          await ins('auto_account_contact_group_members', { id: id(), group_id: gid, contact_id: c, is_delete: Boolean(p.gone) })
        }
        pool.push({ gid, people: people.filter(p => !p.gone) })
      }
      for (let t = 0; t < 400; t++) {
        const groups = Array.from({ length: 1 + rnd(3) }, () => pool[rnd(pool.length)])
        const uid = rnd(12) === 0 ? 'la-9' : N(100 + rnd(14))
        const people = groups.flatMap(g => g.people)
        const nickOf = p => (p.a === A || p.a === A2) && !p.org
        const want = people.some(p => nickOf(p) && p.uid === uid) ? 'excluded'
          : people.every(p => nickOf(p) && !p.old && /^[0-9]+$/.test(p.uid)) && /^[0-9]+$/.test(uid) ? 'allowed' : 'unknown'
        const m = await match(A, dg([...new Set(groups.map(g => g.gid))]), { uid })
        assert.equal(outcome(m), want, JSON.stringify({ t, uid, people, m }))
        stats[want]++
      }
      assert.ok(Object.values(stats).every(v => v > 20), JSON.stringify(stats))
      console.log('     ' + JSON.stringify(stats))
    })

    await check('trả thân cũ: md5 production, kết quả như trước', async () => {
      await db.query(V770.MATCH_OLD)
      assert.equal(await md5Now(), V770.MATCH_OLD_MD5)
      assert.deepEqual((await run()).map(outcome), before.map(outcome))
    })
  } finally {
    await db.end().catch(() => {})
    T.stop()
  }
  console.log(`V770 (so khớp loại trừ): ${passed} đạt, ${failed} hỏng`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
