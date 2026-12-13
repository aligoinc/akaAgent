#!/usr/bin/env node
// Kiểm V768 (chiến dịch TikTok lấy danh sách từ Nhóm data) trên PostgreSQL 17 cục bộ, không chạm DB thật:
//   LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/tiktok/v768-smoke.cjs
// Nền DB: scripts/tiktok/data-group-db.cjs (bảng + thân hàm Nhóm data production), chạy thật đường tạo nhóm → nạp data → gắn vào chiến dịch →
// đẩy thành viên → nạp thêm → xem trước → chép nhóm vào chiến dịch nhập trực tiếp.
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildSchema } = require('./data-group-db.cjs')
const V = require('../build-v768-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const PORT = Number(process.env.TIKTOK_V768_PORT || 55768)
const ORG = 1
const STAFF = 4
const OTHER_ORG = 2
const OTHER_STAFF = 9
const ACCOUNT = 14842
const OTHER_ACCOUNT = 14900
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

function sharedTiktok() {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }))
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src/shared/tiktok.ts')], bundle: true, platform: 'node', format: 'cjs', write: false })
  const module_ = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(module_, module_.exports, require)
  return module_.exports
}

async function main() {
  const cluster = startCluster({ port: PORT, label: 'aka-tiktok-v768-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]
  const all = async (sql, params = []) => (await db.query(sql, params)).rows
  const rejects = async (promise, pattern) => {
    let error = null
    try { await promise } catch (e) { error = e }
    await db.query('ROLLBACK').catch(() => undefined)
    assert.ok(error, 'câu lệnh phải bị từ chối')
    assert.match(String(error.message), pattern)
  }
  const md5Of = async sig => (await one(`SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [sig])).m
  const aclOf = async sig => (await one(`SELECT coalesce(proacl::text, '') || '|' || pg_get_userbyid(proowner) AS a FROM pg_proc WHERE oid = $1::regprocedure`, [sig])).a

  let seq = 0
  const req = () => `req-${++seq}`
  const typeId = async code => Number((await one(`SELECT id FROM public.category_item WHERE code = $1`, [code])).id)
  const group = async (name, code, staff = STAFF, org = ORG) => Number((await one(
    `SELECT public.aka_agent_create_data_group($1, $2, $3, '#2563EB', $4, $5) AS r`, [staff, org, name, req(), code ? await typeId(code) : null])).r.id)
  const ingest = async (groupId, rows, code, kind = 'scan', staff = STAFF, org = ORG) => (await one(
    `SELECT public.aka_agent_ingest_data_group($1, $2, $3, $4, $5, $6::jsonb, NULL, $7, $8, NULL, NULL, NULL, $9) AS r`,
    [staff, org, req(), groupId, kind, JSON.stringify(rows), kind === 'upload' ? 'File thử' : null, kind === 'upload' ? 'textbox' : null, code ? await typeId(code) : null])).r
  const account = (uid, name = 'Quán A', extra = {}) => ({ contact_type: 'person', flatform_type: 'tiktok', uid, name, ...extra })
  const keyword = text => ({ contact_type: 'campaign_input', flatform_type: 'tiktok', uid: text, name: text })
  const video = id => ({ contact_type: 'campaign_input', flatform_type: 'tiktok', uid: `https://www.tiktok.com/@shop/video/${id}`, url: `https://www.tiktok.com/@shop/video/${id}`, name: 'Video hay' })
  let campaignSeq = 75000
  const campaign = async (source, { mode = 'direct', staff = STAFF, org = ORG, accountId = ACCOUNT, action = V.ACTION_ID } = {}) => {
    const id = ++campaignSeq
    await db.query(`INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id, data_target_source_mode, status, is_delete,
        schedule, provisioning_state, extra_settings, schedule_type)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'tạm dừng', false, now(), 'ready', $8::jsonb, 'daily')`,
    [id, staff, org, `CD ${id}`, action, accountId, mode, JSON.stringify(source ? { tiktokSeeding: { source } } : {})])
    return id
  }
  const bind = async (campaignId, groupId) => (await one(`SELECT public.aka_agent_bind_campaign_data_group_source($1, $2, $3, $4, $5, NULL) AS r`,
    [STAFF, ORG, req(), campaignId, groupId])).r
  const inputs = campaignId => all(`SELECT name, uid, status, canonical_target_key AS key FROM public.auto_campaign_input_data
    WHERE campaign_id = $1 AND COALESCE(is_delete, false) = false ORDER BY id`, [campaignId])
  const snapshot = async (campaignId, groupId, staff = STAFF, org = ORG) => (await one(
    `SELECT public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal($1, $2, $3, $4, $5, now(), 'chờ xử lý', NULL, NULL) AS r`,
    [staff, org, req(), campaignId, groupId])).r
  const preview = async groupId => one(`SELECT * FROM public.aka_agent_preview_data_group_campaign_targets($1, $2, $3, $4, $5)`,
    [STAFF, ORG, groupId, V.ACTION_ID, [ACCOUNT]])

  try {
    const errors = await buildSchema(db)
    assert.ok(errors.functions.length <= 2 && !errors.constraints.length && !errors.triggers.length, JSON.stringify(errors))
    // Nền: loại data production (gồm hai loại TikTok của V758), loại chiến dịch, công tắc tổ chức.
    await db.query(`SET session_replication_role = replica`)
    await db.query(`INSERT INTO public.category_type (id, namespace, code, name, managed_by, is_active) VALUES (5, 'common', 'data_type', 'Loại dữ liệu', 'system', true);
      INSERT INTO public.category_item (id, category_type_id, code, name, managed_by, is_active, sort_order, external_id) VALUES
        (34, 5, 'phone', 'Số điện thoại', 'system', true, 10, 'phone'), (36, 5, 'facebook_search_keyword', 'Facebook · Từ khóa tìm kiếm', 'system', true, 30, 'facebook_search_keyword'),
        (38, 5, 'facebook_person', 'Facebook · User', 'system', true, 50, 'facebook_person'),
        (273, 5, 'tiktok_person', 'TikTok · Tài khoản', 'system', true, 110, 'tiktok_person'), (274, 5, 'tiktok_video_url', 'TikTok · Link video', 'system', true, 120, 'tiktok_video_url');
      SELECT setval(pg_get_serial_sequence('public.category_item', 'id'), 300) WHERE pg_get_serial_sequence('public.category_item', 'id') IS NOT NULL;
      INSERT INTO public.auto_automation_data_types (code, name, flatform_type, contact_type, source_column, is_active, is_delete) VALUES
        ('phone', 'Số điện thoại', 'all', 'phone', 'phone', true, false), ('facebook_uid', 'UID Facebook', 'facebook', 'person', 'uid', true, false);
      INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active, is_delete, limit_check_action_codes) VALUES
        ('${V.ACTION_ID}', 'TikTok - Comment seeding', 'tiktok', false, false, '{}'), ('facebook_find_data_search', 'Tìm kiếm data bằng search', 'facebook', true, false, '{}'),
        ('zalo_message_phone', 'Nhắn tin theo SĐT', 'zalo', true, false, '{}');
      INSERT INTO public.auto_campaign_action_data_types (campaign_action_id, data_type_category_item_id, data_type_code, target_contact_type, can_source, can_target, is_active, is_delete) VALUES
        ('facebook_find_data_search', 36, 'facebook_uid', 'campaign_input', true, true, true, false), ('zalo_message_phone', 34, 'phone', 'phone', true, true, true, false);
      INSERT INTO public.org_organization (id, name) VALUES (${ORG}, 'Tổ chức thử'), (${OTHER_ORG}, 'Chưa bật TikTok');
      INSERT INTO public.org_staff (id, organization_id, name, username, is_active) VALUES (${STAFF}, ${ORG}, 'NV', 'nv4', true), (${OTHER_STAFF}, ${OTHER_ORG}, 'NV khác', 'nv9', true);
      INSERT INTO public.auto_accounts (id, staff_id, organization_id, name, flatform_type, is_delete, is_active, login_status) VALUES
        (${ACCOUNT}, ${STAFF}, ${ORG}, 'tt A', 'tiktok', false, true, 'đã đăng nhập'), (${OTHER_ACCOUNT}, ${OTHER_STAFF}, ${OTHER_ORG}, 'tt B', 'tiktok', false, true, 'đã đăng nhập');
      INSERT INTO public.auto_system_settings (key, value, is_active, is_secret) VALUES ('tiktok.campaigns', '{"organizationIds":[${ORG}]}', true, false)`)
    await db.query(`SET session_replication_role = origin`)
    // Như API Web / App Server gọi: hàm chép nhóm xác thực theo vai trò trong JWT.
    await db.query(`SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false)`)
    const liveAcl = {}
    for (const [key, item] of Object.entries(V.LIVE)) liveAcl[key] = await aclOf(item.sig)

    await check('DB thử nạp đúng thân hàm production đã đọc (md5 = bộ sinh)', async () => {
      for (const [key, item] of Object.entries(V.LIVE)) assert.equal(await md5Of(item.sig), V.LIVE_MD5[key], key)
    })
    const gAccounts = await group('TK TikTok', 'tiktok_person')
    await ingest(gAccounts, [account('@quan.a'), account('@quan_b', 'Quán B')], 'tiktok_person')
    await check('trước V768: gắn nhóm / xem trước / chép nhóm cho chiến dịch TikTok đều bị từ chối', async () => {
      const id = await campaign('accounts')
      await rejects(bind(id, gAccounts), /data_group_campaign_action_incompatible/)
      await rejects(preview(gAccounts), /data_group_campaign_action_incompatible/)
      await rejects(snapshot(id, gAccounts), /data_group_campaign_action_incompatible/)
    })
    await check('apply V768; chạy lại bị từ chối; thân vá = md5 bộ sinh; quyền / chủ sở hữu giữ nguyên; hàm mới không ai gọi thẳng được', async () => {
      await db.query(V.sql.up)
      await rejects(db.query(V.sql.up), /V768 đã chạy/)
      for (const [key, item] of Object.entries(V.LIVE)) {
        assert.equal(await md5Of(item.sig), V.NEXT_MD5[key], key)
        assert.equal(await aclOf(item.sig), liveAcl[key], key)
      }
      assert.doesNotMatch(await aclOf(V.TARGET_FN), /anon|authenticated|service_role|aka_agent|[{,]=X/)
      const rows = await all(`SELECT ci.code, m.target_contact_type AS contact, m.can_source, m.can_target FROM public.auto_campaign_action_data_types m
        JOIN public.category_item ci ON ci.id = m.data_type_category_item_id WHERE m.campaign_action_id = $1 ORDER BY m.sort_order`, [V.ACTION_ID])
      assert.deepEqual(rows, [{ code: 'tiktok_person', contact: 'person', can_source: false, can_target: true },
        { code: 'tiktok_search_keyword', contact: 'campaign_input', can_source: false, can_target: true }])
    })
    await check('apply bị từ chối khi sổ đã có tên migration', async () => {
      await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('1', '${V.NAMES.up}', NULL)`)
      await rejects(db.query(V.sql.up), /đã có trong sổ migration/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    })

    await check('luật tài khoản / từ khoá trong DB trùng src/shared/tiktok.ts', async () => {
      const T = sharedTiktok()
      const target = async (source, type, uid, url = null, platform = 'tiktok') =>
        one(`SELECT kind, value FROM private.aka_agent_tiktok_group_target($1, $2, $3, $4, $5)`, [source, platform, type, uid, url])
      const names = ['@Quan.A', 'quan_b', '@@abc', 'a', '@a', 'ab.', '@x.y.', 'có dấu', 'a b', '@1234567890123456789012345', '@123456789012345678901234', '',
        'https://www.tiktok.com/@Shop_1', 'http://m.tiktok.com/@shop.2?lang=vi', 'tiktok.com/@shop3/video/7301234567890123456', 'https://vm.tiktok.com/ZMabc/',
        'https://www.tiktok.com/tag/abc', 'https://facebook.com/@abc', 'www.tiktok.com/@a..b', 'TIKTOK.COM/@Up', '  @cach  ']
      for (const name of names) {
        const js = T.normalizeTiktokUsername(name)
        const row = await target('accounts', 'person', name)
        assert.equal(row?.value ?? null, js.ok ? js.username : null, JSON.stringify(name))
        if (row) assert.equal(row.kind, 'tiktok_account')
      }
      const keywords = ['sổ tay', '  quán   cà phê ', 'a\tb\nc', 'x y', '', '   ', 'k'.repeat(130), '#trend', 'mua hàng 1.5', 'review/đồ ăn']
      for (const word of keywords) {
        const row = await target('keyword_videos', 'campaign_input', word)
        assert.equal(row?.value ?? null, T.normalizeTiktokKeyword(word), JSON.stringify(word))
        if (row) assert.equal(row.kind, 'tiktok_keyword')
      }
      for (const link of ['https://www.tiktok.com/@a/video/1', 'tiktok.com/@abc', 'http://x.vn/a']) assert.equal(await target('keyword_videos', 'campaign_input', link), undefined, link)
      // Không có uid thì lấy link trang tài khoản.
      assert.equal((await target('accounts', 'person', null, 'https://www.tiktok.com/@tu_link')).value, '@tu_link')
      // Đúng nguồn, đúng nền tảng.
      assert.equal(await target('keyword_accounts', 'person', '@abc'), undefined)
      assert.equal(await target('accounts', 'campaign_input', 'từ khoá'), undefined)
      assert.equal(await target('la', 'campaign_input', 'từ khoá'), undefined)
      assert.equal(await target('accounts', 'person', '@abc', null, 'facebook'), undefined)
      assert.equal(await target('accounts', 'phone', '0909000111'), undefined)
      assert.equal((await target(null, 'person', '@abc')).value, '@abc')
      assert.equal((await target(null, 'campaign_input', 'abc')).kind, 'tiktok_keyword')
    })

    const gKeywords = await group('Từ khoá', 'tiktok_search_keyword')
    await ingest(gKeywords, [keyword('Quan An'), keyword('cafe')], 'tiktok_search_keyword', 'upload')

    await check('nguồn "danh sách tài khoản": gắn nhóm đẩy mỗi tài khoản một dòng, nạp thêm thì chảy vào, trùng không thêm', async () => {
      const id = await campaign('accounts')
      const source = await bind(id, gAccounts)
      assert.equal(source.status, 'active')
      assert.deepEqual(await inputs(id), [
        { name: 'Quán A', uid: '@quan.a', status: 'chờ xử lý', key: 'portable:tiktok_account:@quan.a' },
        { name: 'Quán B', uid: '@quan_b', status: 'chờ xử lý', key: 'portable:tiktok_account:@quan_b' }])
      const row = await one(`SELECT data_target_source_mode AS mode, provisioning_state AS state FROM public.auto_campaigns WHERE id = $1`, [id])
      assert.deepEqual(row, { mode: 'data_group', state: 'ready' })
      const r = await ingest(gAccounts, [account('@quan_c', 'Quán C'), account('@quan.a', 'Quán A đổi tên')], 'tiktok_person')
      assert.equal(Number(r.inserted_input_count), 1, JSON.stringify(r))
      assert.deepEqual((await inputs(id)).map(x => x.uid), ['@quan.a', '@quan_b', '@quan_c'])
      // Cùng tài khoản nhưng nhập bằng link / chữ HOA: vẫn một dòng data.
      await ingest(gAccounts, [account('https://www.tiktok.com/@Quan_C', 'Link'), account('@QUAN_D', 'D')], 'tiktok_person')
      assert.deepEqual((await inputs(id)).map(x => x.uid), ['@quan.a', '@quan_b', '@quan_c', '@quan_d'])
    })
    await check('nguồn tìm theo từ khoá (video / tài khoản): nhận nhóm từ khoá; tên và uid đều là từ khoá; không phân biệt HOA / thường', async () => {
      for (const source of ['keyword_videos', 'keyword_accounts']) {
        const id = await campaign(source)
        await bind(id, gKeywords)
        const first = await inputs(id)
        assert.deepEqual(first.slice(0, 2), [
          { name: 'Quan An', uid: 'Quan An', status: 'chờ xử lý', key: 'portable:tiktok_keyword:quan an' },
          { name: 'cafe', uid: 'cafe', status: 'chờ xử lý', key: 'portable:tiktok_keyword:cafe' }])
        await ingest(gKeywords, [keyword('CAFE'), keyword(`moi ${source}`)], 'tiktok_search_keyword')
        assert.deepEqual((await inputs(id)).map(x => x.uid).filter(x => /cafe|moi/i.test(x)).sort(), ['cafe', ...(source === 'keyword_accounts' ? ['moi keyword_videos'] : []), `moi ${source}`].sort())
      }
    })
    await check('dòng do cửa sổ "Thêm từ file data" gửi xuống (tên trống, không link) vẫn vào chiến dịch đủ tên + uid', async () => {
      const blank = { phone: null, email: null, info1: null, info2: null, info3: null, info4: null, info5: null }
      for (const [source, code, contactType, uid, key] of [
        ['accounts', 'tiktok_person', 'person', '@quan_file', 'portable:tiktok_account:@quan_file'],
        ['keyword_accounts', 'tiktok_search_keyword', 'campaign_input', 'Trà sữa quận 7', 'portable:tiktok_keyword:trà sữa quận 7']]) {
        const g = await group(`Nhập file ${source}`, code)
        await ingest(g, [{ name: null, uid, contact_type: contactType, flatform_type: 'tiktok', ...blank }], code, 'upload')
        const bound = await campaign(source)
        await bind(bound, g)
        const direct = await campaign(source)
        await snapshot(direct, g)
        for (const id of [bound, direct]) {
          const rows = await inputs(id)
          assert.deepEqual(rows.map(r => [r.uid, r.key]), [[uid, key]])
          assert.ok(String(rows[0].name || '').trim(), JSON.stringify(rows))
        }
      }
    })
    await check('sai nguồn: nhóm từ khoá vào chiến dịch theo tài khoản (và ngược lại) không sinh dòng nào, ghi "Chờ data phù hợp"', async () => {
      for (const [source, groupId] of [['accounts', gKeywords], ['keyword_videos', gAccounts]]) {
        const id = await campaign(source)
        await bind(id, groupId)
        assert.deepEqual(await inputs(id), [])
        assert.equal((await one(`SELECT note FROM public.auto_campaigns WHERE id = $1`, [id])).note, 'Chờ data phù hợp')
      }
    })
    await check('nhóm loại khác (SĐT, link video) bị từ chối; nhóm "mọi loại" chỉ lấy đúng thứ cần', async () => {
      const gPhone = await group('SĐT', 'phone')
      const gVideo = await group('Video', 'tiktok_video_url')
      await ingest(gVideo, [video('7301234567890123456')], 'tiktok_video_url')
      const id = await campaign('accounts')
      await rejects(bind(id, gPhone), /semantic_type_incompatible/)
      await rejects(bind(id, gVideo), /semantic_type_incompatible/)
      await rejects(preview(gPhone), /semantic_type_incompatible/)
      const gMixed = await group('Mọi loại', null)
      await ingest(gMixed, [account('@mix_1', 'Một'), keyword('tu khoa'), video('7301234567890123457'), { contact_type: 'phone', phone: '0909000111', name: 'SĐT' },
        { contact_type: 'person', flatform_type: 'facebook', uid: '100001', name: 'FB' }], null)
      await bind(id, gMixed)
      assert.deepEqual((await inputs(id)).map(x => x.uid), ['@mix_1'])
      const byKeyword = await campaign('keyword_videos')
      await bind(byKeyword, gMixed)
      assert.deepEqual((await inputs(byKeyword)).map(x => x.uid), ['tu khoa'])
    })
    await check('xem trước đếm đúng số đích (chưa có chiến dịch nên tính cả tài khoản lẫn từ khoá)', async () => {
      const a = await preview(gAccounts)
      assert.deepEqual([a.valid_target_count, a.incompatible_membership_count].map(Number), [4, 0])
      const k = await preview(gKeywords)
      assert.equal(Number(k.valid_target_count), 4) // quan an, cafe, hai từ khoá mới (CAFE nạp hai lần, trùng cafe)
      assert.equal(Number(k.duplicate_target_count), 2)
    })
    await check('chiến dịch thiếu cài đặt nguồn: coi như danh sách tài khoản (như app)', async () => {
      const id = await campaign(null)
      await bind(id, gAccounts)
      assert.equal((await inputs(id)).length, 4)
    })
    await check('chép nhóm vào chiến dịch nhập trực tiếp: bỏ dòng đã có (kể cả khác HOA / thường), loại chiến dịch is_active = false vẫn nhận', async () => {
      const id = await campaign('accounts')
      await db.query(`INSERT INTO public.auto_campaign_input_data (campaign_id, name, uid, status, is_delete) VALUES ($1, '@quan_b', '@quan_b', 'chờ xử lý', false)`, [id])
      const r = await snapshot(id, gAccounts)
      assert.deepEqual((await inputs(id)).map(x => x.uid).sort(), ['@quan.a', '@quan_b', '@quan_c', '@quan_d'], JSON.stringify(r))
      const again = await snapshot(id, gAccounts)
      assert.equal((await inputs(id)).length, 4, JSON.stringify(again))
      const byKeyword = await campaign('keyword_accounts')
      await db.query(`INSERT INTO public.auto_campaign_input_data (campaign_id, name, uid, status, is_delete) VALUES ($1, 'QUAN AN', 'QUAN AN', 'chờ xử lý', false)`, [byKeyword])
      await snapshot(byKeyword, gKeywords)
      assert.deepEqual((await inputs(byKeyword)).map(x => x.uid), ['QUAN AN', 'cafe', 'moi keyword_videos', 'moi keyword_accounts'])
    })
    await check('tổ chức chưa bật TikTok: chép nhóm bị từ chối như loại chiến dịch đang tắt', async () => {
      const g = await group('TK', 'tiktok_person', OTHER_STAFF, OTHER_ORG)
      await ingest(g, [account('@khac')], 'tiktok_person', 'scan', OTHER_STAFF, OTHER_ORG)
      const id = await campaign('accounts', { staff: OTHER_STAFF, org: OTHER_ORG, accountId: OTHER_ACCOUNT })
      await rejects(snapshot(id, g, OTHER_STAFF, OTHER_ORG), /campaign_action_inactive/)
    })
    await check('loại chiến dịch khác chạy như trước: từ khoá Facebook, nhắn tin theo SĐT', async () => {
      const fb = await group('FB từ khoá', 'facebook_search_keyword')
      await ingest(fb, [{ contact_type: 'campaign_input', flatform_type: 'facebook', uid: 'Thue Nha', name: 'Thue Nha' }], 'facebook_search_keyword')
      const c1 = await campaign(null, { action: 'facebook_find_data_search' })
      await bind(c1, fb)
      assert.deepEqual((await inputs(c1)).map(x => x.key), ['portable:facebook_search:thue nha'])
      const gPhone = await group('SĐT 2', 'phone')
      await ingest(gPhone, [{ contact_type: 'phone', phone: '0909000222', name: 'Khách' }], 'phone')
      const c2 = await campaign(null, { action: 'zalo_message_phone' })
      await bind(c2, gPhone)
      assert.equal((await inputs(c2)).length, 1)
    })
    await check('kiểm trước khi đổi nhóm: cho đổi khi chưa có data, chặn khi đã có', async () => {
      const id = await campaign('accounts')
      const call = g => one(`SELECT * FROM public.aka_agent_preflight_campaign_data_group_change($1, $2, $3, $4)`, [STAFF, ORG, id, g])
      assert.equal((await call(gAccounts)).allowed, true)
      await bind(id, gAccounts)
      const after = await call(gKeywords)
      assert.equal(after.allowed, false)
      assert.equal(after.reason, 'campaign_data_group_source_immutable_after_intake')
    })

    await check('gỡ: từ chối khi còn chiến dịch TikTok chạy bằng Nhóm data; gỡ xong trả đúng md5 + quyền; loại "Từ khoá" đang dùng thì chỉ tắt; apply lại được và bật lại loại đó', async () => {
      await rejects(db.query(V.sql.down), /còn chiến dịch TikTok chạy bằng Nhóm data/)
      await db.query(`SET session_replication_role = replica`)
      await db.query(`UPDATE public.auto_campaigns SET is_delete = true WHERE action_id = $1`, [V.ACTION_ID])
      await db.query(`SET session_replication_role = origin`)
      await db.query(V.sql.down)
      for (const [key, item] of Object.entries(V.LIVE)) {
        assert.equal(await md5Of(item.sig), V.LIVE_MD5[key], key)
        assert.equal(await aclOf(item.sig), liveAcl[key], key)
      }
      assert.equal((await one(`SELECT is_active FROM public.category_item WHERE code = 'tiktok_search_keyword'`)).is_active, false)
      assert.equal(Number((await one(`SELECT count(*) AS n FROM public.auto_campaign_action_data_types WHERE campaign_action_id = $1`, [V.ACTION_ID])).n), 0)
      await db.query(V.sql.up)
      assert.equal((await one(`SELECT is_active FROM public.category_item WHERE code = 'tiktok_search_keyword'`)).is_active, true)
      const id = await campaign('keyword_videos')
      await bind(id, gKeywords)
      assert.equal((await inputs(id)).length, 4)
    })
  } finally {
    await db.end().catch(() => undefined)
    await cluster.stop?.()
  }
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  if (failed) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })
