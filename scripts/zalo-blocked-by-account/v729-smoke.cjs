#!/usr/bin/env node
// Bộ kiểm V729 (không gửi tin đến Zalo đã bị tài khoản chặn) trên PostgreSQL cục bộ.
// Chạy: PG_MODULE_DIR=<thư mục có node_modules/pg> LC_ALL=C node scripts/zalo-blocked-by-account/v729-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { startCluster, ROOT } = require('../zalo-uid-account-guard/pgcluster.cjs')

const MIGRATION = path.join(ROOT, 'migrations/migration_v729_zalo_blocked_by_account.sql')
const INDEX = path.join(ROOT, 'migrations/migration_v729_zalo_blocked_by_account_index.sql')
const ROLLBACK = path.join(ROOT, 'migrations/rollback_v729_zalo_blocked_by_account.sql')
const FIXTURE = path.join(__dirname, 'fixture.sql')

let passed = 0
const failures = []
function check(name, ok, detail) {
  if (ok) { passed++; return }
  failures.push(name)
  console.error(`FAIL ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
}
const sorted = a => [...a].sort()
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))

async function expectError(db, sql, params, code) {
  try { await db.query(sql, params); return `không lỗi (cần ${code})` } catch (e) { return e.message === code || e.code === code ? null : e.message }
}

const SEED = `
INSERT INTO org_staff (id, organization_id, name) VALUES (10, 1, 'nv10'), (11, 1, 'nv11'), (20, 2, 'nv20'), (12, 1, 'nghỉ');
UPDATE org_staff SET is_active = false WHERE id = 12;
INSERT INTO zalo_accounts (id, zalo_uid) VALUES (1, 'N1'), (3, 'N3'), (4, 'N4');
INSERT INTO auto_accounts (id, name, flatform_type, staff_id, organization_id, zalo_account_id) VALUES
  (1, 'zl QN', 'zalo', 10, 1, 1), (2, 'zl QN sv', 'zalo', 10, 1, NULL), (3, 'zl Ba', 'zalo', 10, 1, 3),
  (4, 'zl Bon', 'zalo', 10, 1, 4), (5, 'zl khác', 'zalo', 11, 1, NULL), (6, 'fb', 'facebook', 10, 1, NULL);
INSERT INTO chat_zalo_account (id, zalo_id, global_id) VALUES (1, 'N1', 'GN1');
INSERT INTO chat_zalo_account_organization (chat_zalo_account_id, organization_id, auto_account_id) VALUES (1, 1, 2);
INSERT INTO zalo_users (account_id, zalo_uid, display_name, zalo_name, is_blocked, global_id, is_fr, raw_payload) VALUES
  (1, 'u100', 'Minh Anh', NULL, 1, 'G100', 1, '{"userId":"u100","globalId":"G100"}'),
  (1, 'u101', 'Bạn thường', NULL, 0, 'G101', 1, '{"userId":"u101"}'),
  (1, 'u102_0', '', 'Hà', 1, NULL, 1, '{}'),
  (1, 'u103', 'Người xem', NULL, 1, 'GVIEW', NULL, '{"zaloGroupId":"g1"}'),
  (1, 'x200', 'Cùng người', NULL, NULL, 'G100', NULL, '{"userId":"x200"}'),
  (1, 'x201', 'Gid người xem', NULL, NULL, 'GVIEW', NULL, '{"userId":"x201"}'),
  (2, 'u104', 'Bản Server', NULL, 1, NULL, 1, '{}'),
  (3, 'v1', 'Bạn', NULL, 0, NULL, 1, '{}'),
  (4, 'w1', 'Chưa đọc', NULL, NULL, NULL, NULL, '{"zaloGroupId":"g"}'),
  (5, 'u100', 'Khác nhân viên', NULL, 1, NULL, 1, '{}');
INSERT INTO chat_zalo_account_user (chat_zalo_account_id, zalo_id, global_id, display_name, alias_name, is_blocked) VALUES
  (1, 'u105', 'G105', 'Chat bị chặn', 'Tên gợi nhớ', true),
  (1, 'u106', 'G106', 'Chat thường', NULL, false);
INSERT INTO private.aka_agent_desktop_users VALUES ('00000000-0000-0000-0000-000000000010', 10);
INSERT INTO auto_campaigns (id, name, action_id, account_id, staff_id, organization_id, status, extra_settings, data_target_source_mode) VALUES
  (1, 'bạn bè', 'zalo_message_friend', 1, 10, 1, 'chờ xử lý', '{}', 'direct'),
  (2, 'sđt', 'zalo_message_phone', 1, 10, 1, 'chờ xử lý', '{}', 'direct'),
  (3, 'nhóm data', 'zalo_message_group_member', 1, 10, 1, 'chờ xử lý', '{}', 'data_group'),
  (4, 'đang chạy', 'zalo_message_group_member', 1, 10, 1, 'đang chạy', '{}', 'direct'),
  (5, 'bỏ tích', 'zalo_message_remarketing_customer', 1, 10, 1, 'tạm dừng', '{"zaloSkipBlockedByAccount":false}', 'direct'),
  (6, 'của người khác', 'zalo_message_friend', 5, 11, 1, 'chờ xử lý', '{}', 'direct');
INSERT INTO auto_campaign_input_data (campaign_id, name, uid, status) VALUES
  (1, 'a', 'u100', 'chờ xử lý'), (1, 'a2', ' u100 ', 'chờ xử lý'), (1, 'b', 'u101', 'chờ xử lý'),
  (1, 'c', 'u102', 'hoàn thành'), (1, 'd', 'x200', 'chờ xử lý'), (1, 'e', 'u103', 'tạm dừng'), (1, 'f', NULL, 'chờ xử lý'),
  (4, 'g', 'u100', 'chờ xử lý'), (5, 'h', 'u100', 'chờ xử lý');
`

async function main() {
  const cluster = await startCluster()
  const db = await cluster.connect()
  try {
    await db.query(fs.readFileSync(FIXTURE, 'utf8'))
    await db.query(SEED)
    await db.query(fs.readFileSync(INDEX, 'utf8'))
    await db.query(fs.readFileSync(MIGRATION, 'utf8'))

    const ctl = async payload => (await db.query('SELECT public.aka_agent_control_campaign_blocked_check($1, $2, $3) r', [10, 1, payload])).rows[0].r

    // uids
    const r = await ctl({ mode: 'uids', accountIds: [1], uids: [' u100 ', 'u101', 'u102', 'u103', 'u104', 'u105', 'u106', 'x200', 'x201', 'zzz', 12345] })
    const a1 = r.accounts[0]
    check('uids: ok + enabled', r.ok === true && r.enabled === true, r)
    check('uids: đúng người bị chặn (Zalo ID, _0, cùng nick, Chat, Global ID)', same(a1.blockedUids, ['u100', 'u102', 'u103', 'u104', 'u105', 'x200']), a1.blockedUids)
    check('uids: Global ID của người xem (không tin được) không làm khớp x201', !a1.blockedUids.includes('x201'), a1.blockedUids)
    check('uids: tổng người đang chặn', a1.blockedTotal === 5, a1.blockedTotal)
    check('uids: đã biết', a1.known === true, a1)
    check('uids: tên hiện', a1.blocked.find(x => x.uid === 'u105')?.name === 'Tên gợi nhớ' && a1.blocked.find(x => x.uid === 'u102')?.name === 'Hà'
      && a1.blocked.find(x => x.uid === 'x200')?.name === 'Minh Anh', a1.blocked)
    check('uids: checked = số Zalo ID khác nhau', r.checked === 11, r.checked)

    const r34 = await ctl({ mode: 'uids', accountIds: [4, 3], uids: ['v1', 'w1'] })
    check('uids: thứ tự tài khoản + known', r34.accounts[0].accountId === 3 && r34.accounts[0].known === true && r34.accounts[1].known === false, r34.accounts)
    check('uids: tài khoản không chặn ai', r34.accounts[0].blockedTotal === 0 && r34.accounts[0].blockedUids.length === 0, r34.accounts[0])

    check('uids: tài khoản người khác bị từ chối', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'uids', accountIds: [5], uids: ['u100'] }], 'blocked_account_not_found') === null)
    check('uids: tài khoản Facebook bị từ chối', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'uids', accountIds: [6], uids: [] }], 'blocked_account_not_found') === null)
    check('uids: sai tổ chức', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 2, $1)', [{ mode: 'uids', accountIds: [1], uids: [] }], 'blocked_no_session') === null)
    check('uids: nhân viên nghỉ', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(12, 1, $1)', [{ mode: 'uids', accountIds: [1], uids: [] }], 'blocked_no_session') === null)
    check('uids: quá 50 tài khoản', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'uids', accountIds: Array.from({ length: 51 }, (_, i) => i + 1), uids: [] }], 'blocked_invalid_accounts') === null)
    check('uids: quá 2.000 Zalo ID', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'uids', accountIds: [1], uids: Array.from({ length: 2001 }, (_, i) => `z${i}`) }], 'blocked_too_many') === null)
    check('payload sai', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'uids', accountIds: ['1'], uids: [] }], 'blocked_invalid_payload') === null)
    check('mode lạ', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'hold', campaignId: 1 }], 'blocked_invalid_payload') === null)

    // campaign
    const c1 = await ctl({ mode: 'campaign', campaignId: 1 })
    check('campaign: áp dụng, 4 dòng đang chờ có Zalo ID', c1.applies === true && c1.checkedRows === 4, c1)
    check('campaign: 3 dòng trùng (2 dòng cùng người + Global ID)', c1.blockedRows === 3, c1)
    check('campaign: ô đang tích (chưa có khoá)', c1.skipEnabled === true, c1)
    check('campaign: SĐT không áp dụng', (await ctl({ mode: 'campaign', campaignId: 2 })).applies === false)
    check('campaign: Nhóm data không áp dụng', (await ctl({ mode: 'campaign', campaignId: 3 })).applies === false)
    check('campaign: bỏ tích thì skipEnabled false', (await ctl({ mode: 'campaign', campaignId: 5 })).skipEnabled === false)
    check('campaign: chiến dịch người khác', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'campaign', campaignId: 6 }], 'blocked_campaign_not_found') === null)

    // apply
    check('apply: đang chạy không đổi', (await ctl({ mode: 'apply', campaignId: 4 })).reason === 'running')
    check('apply: bỏ tích không đổi', (await ctl({ mode: 'apply', campaignId: 5 })).reason === 'unchecked')
    await db.query(`INSERT INTO auto_system_settings (key, value) VALUES ('campaign.skip_blocked_by_account', 'off')`)
    const off = await ctl({ mode: 'apply', campaignId: 1 })
    check('apply: công tắc off', off.reason === 'off' && off.enabled === false && off.held === 0, off)
    const offUids = await ctl({ mode: 'uids', accountIds: [1], uids: ['u100'] })
    check('uids: công tắc off vẫn trả kết quả, enabled false', offUids.enabled === false && offUids.accounts[0].blockedUids.length === 1, offUids)
    await db.query(`UPDATE auto_system_settings SET value = 'on' WHERE key = 'campaign.skip_blocked_by_account'`)
    const ap = await ctl({ mode: 'apply', campaignId: 1 })
    check('apply: giữ 3 dòng', ap.held === 3, ap)
    const rows = (await db.query(`SELECT uid, status, note FROM auto_campaign_input_data WHERE campaign_id = 1 ORDER BY id`)).rows
    check('apply: đúng dòng tạm dừng + ghi chú', rows.filter(x => x.status === 'tạm dừng' && x.note === 'Không gửi vì tài khoản đã chặn người này.').length === 3
      && rows.find(x => x.uid === 'u101').status === 'chờ xử lý' && rows.find(x => x.uid === 'u102').status === 'hoàn thành', rows)
    check('apply: lần hai không đổi gì', (await ctl({ mode: 'apply', campaignId: 1 })).held === 0)
    const untouched = (await db.query(`SELECT count(*)::int n FROM auto_campaign_input_data WHERE campaign_id IN (4, 5) AND status = 'chờ xử lý'`)).rows[0].n
    check('apply: chiến dịch đang chạy / bỏ tích không bị đụng', untouched === 2, untouched)

    // Desktop theo phiên
    await db.query(`SET ROLE aka_agent_desktop`)
    await db.query(`SELECT set_config('request.jwt.claims', '{"role":"aka_agent_desktop","sub":"00000000-0000-0000-0000-000000000010"}', false)`)
    const d = (await db.query('SELECT public.aka_agent_campaign_blocked_check_v1($1) r', [{ mode: 'uids', accountIds: [1], uids: ['u105', 'u101'] }])).rows[0].r
    check('desktop: theo phiên', d.accounts[0].blockedUids.length === 1 && d.accounts[0].blockedUids[0] === 'u105', d)
    check('desktop: không gọi được bản service_role', await expectError(db, 'SELECT public.aka_agent_control_campaign_blocked_check(10, 1, $1)', [{ mode: 'uids', accountIds: [1], uids: [] }], '42501') === null)
    await db.query(`SELECT set_config('request.jwt.claims', '{"role":"aka_agent_desktop","sub":"00000000-0000-0000-0000-000000000099"}', false)`)
    check('desktop: không có phiên', await expectError(db, 'SELECT public.aka_agent_campaign_blocked_check_v1($1)', [{ mode: 'uids', accountIds: [1], uids: [] }], 'blocked_no_session') === null)
    await db.query(`RESET ROLE`)
    await db.query(`SET ROLE anon`)
    check('anon: không gọi được', await expectError(db, 'SELECT public.aka_agent_campaign_blocked_check_v1($1)', [{ mode: 'uids', accountIds: [1], uids: [] }], '42501') === null)
    await db.query(`RESET ROLE`)

    // Kế hoạch: danh sách chặn đi theo chỉ mục mới
    await db.query(`INSERT INTO zalo_users (account_id, zalo_uid, is_blocked) SELECT 1 + (g % 4), 'bulk' || g, CASE WHEN g % 997 = 0 THEN 1 END FROM generate_series(1, 60000) g`)
    await db.query('ANALYZE zalo_users')
    const plan = (await db.query(`EXPLAIN SELECT zalo_uid FROM zalo_users WHERE account_id = ANY ('{1,2}'::bigint[]) AND is_blocked = 1`)).rows.map(x => x['QUERY PLAN']).join('\n')
    check('chỉ mục: danh sách chặn dùng idx_zalo_users_account_blocked', plan.includes('idx_zalo_users_account_blocked'), plan)

    // Chạy lại bị chặn khi đã có trong sổ; gỡ rồi apply lại được
    await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('1', 'migration_v729_zalo_blocked_by_account', NULL, NULL)`)
    check('apply lại bị chặn', await expectError(db, fs.readFileSync(MIGRATION, 'utf8'), [], 'v729: đã có trong sổ migration, không chạy lại') === null)
    await db.query('ROLLBACK').catch(() => {})
    await db.query(fs.readFileSync(ROLLBACK, 'utf8'))
    const left = (await db.query(`SELECT count(*)::int n FROM pg_proc WHERE proname LIKE 'aka_agent_%blocked%'`)).rows[0].n
    check('gỡ: không còn hàm', left === 0, left)
    await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    await db.query(fs.readFileSync(MIGRATION, 'utf8'))
    check('apply lại sau khi gỡ', (await ctl({ mode: 'uids', accountIds: [1], uids: ['u100'] })).accounts[0].blockedUids.length === 1)
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
  console.log(`${passed} PASS, ${failures.length} FAIL`)
  if (failures.length) process.exit(1)
}

main().catch(e => { console.error(e); process.exit(1) })
