#!/usr/bin/env node
// Bộ kiểm V753 ("Nhắn tin theo SĐT" không gửi cho người tài khoản đã chặn, tầng 1) trên PostgreSQL cục bộ.
// DB thử: fixture của V729 (cột, hàm thật của production) + V729 (chỉ mục, hàm) + phần V753 cần thêm (cột phone_number, normalize_phone,
// bảng đối chiếu SĐT → Global ID của V657, hàm loại trừ send_exclusion_ids thật, send_exclusion_match giả), rồi hai hàm bước lọc đầu tiên
// đúng thân production 10/12/2026 và V753.
// Chạy: PG_MODULE_DIR=<thư mục có node_modules/pg> LC_ALL=C node scripts/zalo-blocked-phone/v753-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { performance } = require('node:perf_hooks')
const { startCluster, ROOT } = require('../zalo-uid-account-guard/pgcluster.cjs')
const V753 = require('../build-v753-sql.cjs')

const V729_FIXTURE = path.join(ROOT, 'scripts/zalo-blocked-by-account/fixture.sql')
const V729_INDEX = path.join(ROOT, 'migrations/migration_v729_zalo_blocked_by_account_index.sql')
const V729 = path.join(ROOT, 'migrations/migration_v729_zalo_blocked_by_account.sql')

let passed = 0
const failures = []
function check(name, ok, detail) {
  if (ok) { passed++; return }
  failures.push(name)
  console.error(`FAIL ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
}
async function errorOf(db, sql, params = []) {
  try { await db.query(sql, params); return null } catch (e) { await db.query('ROLLBACK').catch(() => {}); return e.message }
}

// Phần DB thử V753 cần thêm ngoài fixture V729 (cột / hàm như production 10/12/2026).
const EXTRA = `
ALTER TABLE public.zalo_users ADD COLUMN phone_number text;
ALTER TABLE public.chat_zalo_account_user ADD COLUMN phone_number text;
ALTER TABLE public.auto_campaign_input_data ADD COLUMN phone text;
${fs.readFileSync(path.join(ROOT, 'scripts/fixtures/zalo-blocked-phone-v753/normalize-phone-live-20261210.sql'), 'utf8')};
CREATE TABLE private.auto_zalo_phone_identity (phone text PRIMARY KEY, global_id text NOT NULL, seen_at timestamptz DEFAULT now(), detail_id bigint, changes integer DEFAULT 0);
CREATE INDEX auto_zalo_phone_identity_global ON private.auto_zalo_phone_identity (global_id);
CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_ids(p_value jsonb)
 RETURNS bigint[] LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog'
AS $function$
 SELECT CASE WHEN jsonb_typeof(p_value)='array' THEN ARRAY(SELECT DISTINCT (v#>>'{}')::bigint FROM jsonb_array_elements(p_value) v
   WHERE jsonb_typeof(v)='number' AND (v#>>'{}') ~ '^[0-9]{1,18}$' ORDER BY 1) ELSE ARRAY[]::bigint[] END;
$function$;
-- Giả: loại trừ theo danh sách khớp SĐT 0900000999 hoặc Zalo ID LIST1 (thân thật dài, không thuộc phạm vi V753).
CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_match(p_campaign public.auto_campaigns, p_account bigint, p_sel jsonb, p_phone text, p_gid text, p_uid text, p_final boolean)
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT CASE WHEN public.normalize_phone(p_phone) = '0900000999' OR btrim(coalesce(p_uid, '')) = 'LIST1'
   THEN jsonb_build_object('match', jsonb_build_object('note', 'Loại trừ: danh sách không gửi')) ELSE jsonb_build_object('match', NULL) END
$function$;
`

const SEED = `
INSERT INTO org_staff (id, organization_id, name) VALUES (10, 1, 'nv10'), (11, 1, 'nv11'), (20, 2, 'nv20');
INSERT INTO zalo_accounts (id, zalo_uid) VALUES (1, 'N1'), (3, 'N3'), (7, 'N7');
INSERT INTO auto_accounts (id, name, flatform_type, staff_id, organization_id, zalo_account_id) VALUES
  (1, 'zl QN', 'zalo', 10, 1, 1), (2, 'zl QN sv', 'zalo', 10, 1, NULL), (3, 'zl Ba', 'zalo', 10, 1, 3),
  (5, 'zl khác', 'zalo', 11, 1, NULL), (7, 'zl tổ chức 2', 'zalo', 20, 2, 7), (8, 'zl tổ chức 2 chat', 'zalo', 20, 2, NULL);
INSERT INTO chat_zalo_account (id, zalo_id, global_id) VALUES (1, 'N1', 'GN1'), (7, 'N7', 'GN7');
INSERT INTO chat_zalo_account_organization (chat_zalo_account_id, organization_id, auto_account_id) VALUES (1, 1, 2), (7, 2, 8);
INSERT INTO zalo_users (account_id, zalo_uid, display_name, is_blocked, global_id, is_fr, phone_number, raw_payload) VALUES
  (1, 'u100', 'Chặn có SĐT', 1, 'G100', 1, '0911000100', '{"userId":"u100","globalId":"G100"}'),
  (1, 'u101', 'Không chặn', 0, 'G101', 1, '0911000101', '{"userId":"u101"}'),
  (1, 'u102_0', 'Chặn SĐT trong raw', 1, NULL, 1, NULL, '{"phoneNumber":"84911000102"}'),
  (1, 'u103', 'Gid người xem', 1, 'GVIEW', NULL, NULL, '{"zaloGroupId":"g1"}'),
  (1, 'u104', 'Chặn chưa rõ', NULL, 'G104', 1, '0911000104', '{"userId":"u104"}'),
  (3, 'v1', 'Tài khoản Ba chặn', 1, 'G300', 1, '0911000300', '{"userId":"v1"}'),
  (5, 'u100', 'Nhân viên khác chặn', 1, 'G500', 1, '0911000501', '{"userId":"u100"}'),
  (7, 'w1', 'Tổ chức 2', 1, 'G700', 1, '0911000700', '{"userId":"w1"}');
INSERT INTO chat_zalo_account_user (chat_zalo_account_id, zalo_id, global_id, display_name, is_blocked, phone_number) VALUES
  (1, 'u105', 'G105', 'Chat chặn', true, '0911000105'),
  (1, 'u106', 'G106', 'Chat không chặn', false, '0911000106'),
  (1, 'u107', 'G107', 'Chat chặn không SĐT', true, NULL);
INSERT INTO private.auto_zalo_phone_identity (phone, global_id) VALUES
  ('0911000200', 'G100'), ('0911000201', 'GVIEW'), ('0911000202', 'G107'), ('0911000203', 'G999'), ('0911000204', 'G104');
INSERT INTO auto_campaigns (id, name, action_id, account_id, staff_id, organization_id, status, extra_settings, data_target_source_mode) VALUES
  (1, 'sđt', 'zalo_message_phone', 1, 10, 1, 'chờ xử lý', '{"enableMessage":true}', 'direct'),
  (2, 'sđt bỏ tích', 'zalo_message_phone', 1, 10, 1, 'chờ xử lý', '{"enableMessage":true,"zaloSkipBlockedByAccount":false}', 'direct'),
  (3, 'sđt chỉ kết bạn', 'zalo_message_phone', 1, 10, 1, 'chờ xử lý', '{"enableMessage":false,"enableAddFriend":true}', 'direct'),
  (4, 'bạn bè', 'zalo_message_friend', 1, 10, 1, 'chờ xử lý', '{"enableMessage":true}', 'direct'),
  (5, 'sđt tài khoản Ba', 'zalo_message_phone', 3, 10, 1, 'chờ xử lý', '{"enableMessage":true}', 'direct'),
  (6, 'sđt bản Server cùng nick', 'zalo_message_phone', 2, 10, 1, 'chờ xử lý', '{"enableMessage":true}', 'direct'),
  (7, 'sđt + loại trừ', 'zalo_message_phone', 1, 10, 1, 'chờ xử lý', '{"enableMessage":true,"zaloSendExclusionsByAccountId":{"1":{"groupId":null,"blocklistIds":[5]}}}', 'direct'),
  (8, 'sđt Nhóm data', 'zalo_message_phone', 1, 10, 1, 'chờ xử lý', '{"enableMessage":true}', 'data_group'),
  (9, 'sđt khoá kiểu chữ', 'zalo_message_phone', 1, 10, 1, 'chờ xử lý', '{"enableMessage":true,"zaloSkipBlockedByAccount":"false"}', 'direct'),
  (10, 'thành viên nhóm + loại trừ', 'zalo_message_group_member', 1, 10, 1, 'chờ xử lý', '{"enableMessage":true,"zaloSendExclusionsByAccountId":{"1":{"groupId":null,"blocklistIds":[5]}}}', 'direct'),
  (11, 'sđt tổ chức 2 chat', 'zalo_message_phone', 8, 20, 2, 'chờ xử lý', '{"enableMessage":true}', 'direct');
`

const camp = id => `(SELECT c FROM public.auto_campaigns c WHERE c.id = ${id})`
async function pre(db, id, account, phone, uid = null) {
  return (await db.query(`SELECT private.aka_agent_send_exclusion_precheck(${camp(id)}, $1, $2, $3) n`, [account, phone, uid])).rows[0].n
}
async function on(db, id, account) {
  return (await db.query(`SELECT private.aka_agent_send_exclusion_precheck_on(${camp(id)}, $1) n`, [account])).rows[0].n
}
const fnMd5 = async (db, sig) => (await db.query(`SELECT md5(pg_get_functiondef(to_regprocedure($1))) m`, [sig])).rows[0].m
const ON_SIG = 'private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint)'
const PRE_SIG = 'private.aka_agent_send_exclusion_precheck(public.auto_campaigns,bigint,text,text)'

async function main() {
  const cluster = await startCluster()
  const db = await cluster.connect()
  try {
    await db.query(fs.readFileSync(V729_FIXTURE, 'utf8'))
    await db.query(fs.readFileSync(V729_INDEX, 'utf8'))
    await db.query(fs.readFileSync(V729, 'utf8'))
    await db.query(EXTRA)
    await db.query(SEED)
    // Hai hàm đúng thân production 10/12/2026, chủ / quyền như production; bản sao "old_" để so phần loại trừ cũ.
    await db.query(V753.OLD_ON + ';\n' + V753.OLD_PRE + ';')
    await db.query(`REVOKE ALL ON FUNCTION ${ON_SIG} FROM PUBLIC; REVOKE ALL ON FUNCTION ${PRE_SIG} FROM PUBLIC;`)
    check('thân production nạp đúng md5', await fnMd5(db, ON_SIG) === V753.OLD_ON_MD5 && await fnMd5(db, PRE_SIG) === V753.OLD_PRE_MD5)
    await db.query(V753.OLD_ON.replace('private.aka_agent_send_exclusion_precheck_on(', 'private.old_precheck_on(') + ';\n'
      + V753.OLD_PRE.replace('private.aka_agent_send_exclusion_precheck(', 'private.old_precheck(').replace('private.aka_agent_send_exclusion_precheck_on(', 'private.old_precheck_on(') + ';')

    // Kiểm trước: thân khác bản đã đọc thì dừng, không đổi gì.
    await db.query(`COMMENT ON FUNCTION ${ON_SIG} IS 'thử'`)
    await db.query(`CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_precheck_on(p_campaign auto_campaigns, p_account bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $$ SELECT false $$`)
    const preErr = await errorOf(db, V753.migration)
    check('kiểm trước: thân khác thì dừng', /precheck_on khác bản đã đọc/.test(preErr || ''), preErr)
    check('kiểm trước: không tạo hàm mới', (await db.query(`SELECT count(*)::int n FROM pg_proc WHERE proname IN ('aka_agent_blocked_phone_on','aka_agent_blocked_phone_match','aka_agent_send_exclusion_list_on')`)).rows[0].n === 0)
    await db.query(V753.OLD_ON + ';')
    await db.query(`REVOKE ALL ON FUNCTION ${ON_SIG} FROM PUBLIC`)

    // Kiểm trước: thiếu chỉ mục danh sách chặn thì dừng.
    await db.query('ALTER INDEX idx_zalo_users_account_blocked RENAME TO idx_tam')
    const idxErr = await errorOf(db, V753.migration)
    check('kiểm trước: thiếu chỉ mục thì dừng', /thiếu chỉ mục/.test(idxErr || ''), idxErr)
    await db.query('ALTER INDEX idx_tam RENAME TO idx_zalo_users_account_blocked')

    // Kết quả trước V753 (lưới so sánh phần loại trừ cũ).
    const GRID_PHONES = [null, '', '0900000999', '0911000100', '+84 911 000 100', '0911000102', '0911000200', '0911000105', '0911000300', 'abc']
    const GRID_UIDS = [null, 'LIST1', 'u100', ' u102 ', 'zzz']
    const CAMPAIGNS = [[1, 1], [2, 1], [3, 1], [4, 1], [5, 3], [6, 2], [7, 1], [8, 1], [9, 1], [10, 1], [11, 8]]
    const before = []
    for (const [id, acc] of CAMPAIGNS) {
      before.push(await on(db, id, acc))
      for (const p of GRID_PHONES) for (const u of GRID_UIDS) before.push(await pre(db, id, acc, p, u))
    }

    // Apply.
    await db.query(V753.migration)
    check('apply: md5 mới', await fnMd5(db, ON_SIG) === V753.NEW_ON_MD5 && await fnMd5(db, PRE_SIG) === V753.NEW_PRE_MD5)
    const acl = (await db.query(`SELECT proname, proacl::text acl, pg_get_userbyid(proowner) o FROM pg_proc WHERE proname IN ('aka_agent_send_exclusion_precheck_on','aka_agent_send_exclusion_precheck','aka_agent_send_exclusion_list_on','aka_agent_blocked_phone_on','aka_agent_blocked_phone_match') ORDER BY 1`)).rows
    check('quyền: chỉ postgres gọi được năm hàm', acl.length === 5 && acl.every(r => r.o === 'postgres' && r.acl === '{postgres=X/postgres}'), acl)

    const NOTE = V753.NOTE
    // Khớp
    check('SĐT hồ sơ người bị chặn', await pre(db, 1, 1, '0911000100') === NOTE)
    check('SĐT viết kiểu +84 có khoảng trắng', await pre(db, 1, 1, '+84 911 000 100') === NOTE)
    check('SĐT trong raw phoneNumber (84…)', await pre(db, 1, 1, '0911000102') === NOTE)
    check('SĐT → Global ID (bảng đối chiếu) của người bị chặn', await pre(db, 1, 1, '0911000200') === NOTE)
    check('SĐT bảng Chat', await pre(db, 1, 1, '0911000105') === NOTE)
    check('SĐT → Global ID của người bị chặn trong bảng Chat', await pre(db, 1, 1, '0911000202') === NOTE)
    check('Zalo ID đã có từ lần trước (đuôi _0, khoảng trắng)', await pre(db, 1, 1, null, ' u102 ') === NOTE)
    check('Zalo ID bảng Chat', await pre(db, 1, 1, '', 'u107') === NOTE)
    check('cùng nick (bản Server qua Chat)', await pre(db, 6, 2, '0911000100') === NOTE && await pre(db, 6, 2, '0911000105') === NOTE)
    check('chạy bằng Nhóm data vẫn lọc', await pre(db, 8, 1, '0911000100') === NOTE)
    check('tổ chức 2: bản Chat cùng nick với tài khoản đã chặn', await pre(db, 11, 8, '0911000700') === NOTE && await on(db, 11, 8) === true)
    check('tổ chức 2: không thấy người tổ chức 1 chặn', await pre(db, 11, 8, '0911000100') === null && await pre(db, 11, 8, '0911000105') === null)
    // Không khớp
    check('người không bị chặn', await pre(db, 1, 1, '0911000101', 'u101') === null && await pre(db, 1, 1, '0911000106') === null)
    check('cờ chặn trống không tính', await pre(db, 1, 1, '0911000104') === null && await pre(db, 1, 1, '0911000204') === null)
    check('Global ID của người xem (không tin được) không khớp', await pre(db, 1, 1, '0911000201') === null)
    check('SĐT có Global ID không bị chặn', await pre(db, 1, 1, '0911000203') === null)
    check('người tài khoản khác chặn', await pre(db, 1, 1, '0911000300') === null && await pre(db, 1, 1, '0911000501') === null)
    check('người tài khoản Ba chặn: chiến dịch tài khoản Ba', await pre(db, 5, 3, '0911000300') === NOTE)
    check('tổ chức khác', await pre(db, 1, 1, '0911000700') === null)
    check('SĐT rác, không có gì', await pre(db, 1, 1, 'abc') === null && await pre(db, 1, 1, null, null) === null)
    // Điều kiện bật
    check('bỏ tích (false)', await pre(db, 2, 1, '0911000100') === null && await on(db, 2, 1) === false)
    check('khoá kiểu chữ "false" vẫn là tích (như V729)', await pre(db, 9, 1, '0911000100') === NOTE)
    check('chỉ kết bạn (không nhắn tin)', await pre(db, 3, 1, '0911000100') === null && await on(db, 3, 1) === false)
    check('loại khác SĐT không đổi', await pre(db, 4, 1, '0911000100', 'u100') === null && await on(db, 4, 1) === false)
    check('tài khoản có người bị chặn: bật', await on(db, 5, 3) === true && await on(db, 1, 1) === true)
    // Thứ tự: loại trừ trước
    check('loại trừ khớp thì ghi chú loại trừ', await pre(db, 7, 1, '0900000999') === 'Loại trừ: danh sách không gửi')
    check('loại trừ không khớp thì xét người bị chặn', await pre(db, 7, 1, '0911000100') === NOTE)
    check('thành viên nhóm + loại trừ: như cũ', await pre(db, 10, 1, null, 'LIST1') === 'Loại trừ: danh sách không gửi' && await pre(db, 10, 1, null, 'u100') === null)

    // Công tắc
    for (const value of ['off', '"off"', '{"mode":"off"}', '{"enabled":false}', ' OFF ']) {
      await db.query(`INSERT INTO auto_system_settings (key, value) VALUES ('campaign.skip_blocked_by_account', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [value])
      check(`công tắc ${value}: tắt`, await pre(db, 1, 1, '0911000100') === null && await on(db, 1, 1) === false)
      check(`công tắc ${value}: loại trừ vẫn chạy`, await pre(db, 7, 1, '0900000999') === 'Loại trừ: danh sách không gửi' && await on(db, 7, 1) === true)
    }
    await db.query(`UPDATE auto_system_settings SET is_active = false WHERE key = 'campaign.skip_blocked_by_account'`)
    check('công tắc tắt dòng = bật', await pre(db, 1, 1, '0911000100') === NOTE)
    await db.query(`DELETE FROM auto_system_settings WHERE key = 'campaign.skip_blocked_by_account'`)

    // Phần V753 lỗi không làm hỏng phần loại trừ và không ném lỗi ra bên gọi.
    await db.query('BEGIN')
    await db.query(`ALTER TABLE private.auto_zalo_phone_identity RENAME TO auto_zalo_phone_identity_tam`)
    check('lỗi phần khớp: trả NULL', await pre(db, 1, 1, '0911000100') === null)
    check('lỗi phần khớp: loại trừ vẫn chạy', await pre(db, 7, 1, '0900000999') === 'Loại trừ: danh sách không gửi')
    await db.query('ROLLBACK')
    await db.query('BEGIN')
    await db.query(`CREATE OR REPLACE FUNCTION private.aka_agent_campaign_blocked_mode() RETURNS text LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'hỏng'; END $$`)
    check('lỗi phần bật: precheck_on không ném, tắt phần V753', await on(db, 1, 1) === false)
    check('lỗi phần bật: loại trừ vẫn bật', await on(db, 7, 1) === true && await pre(db, 7, 1, '0900000999') === 'Loại trừ: danh sách không gửi')
    await db.query('ROLLBACK')

    // Phần loại trừ cũ: khi phần V753 tắt (công tắc off) kết quả giống hệt trước V753 trên cả lưới.
    await db.query(`INSERT INTO auto_system_settings (key, value) VALUES ('campaign.skip_blocked_by_account', 'off')`)
    const afterOff = []
    for (const [id, acc] of CAMPAIGNS) {
      afterOff.push(await on(db, id, acc))
      for (const p of GRID_PHONES) for (const u of GRID_UIDS) afterOff.push(await pre(db, id, acc, p, u))
    }
    check(`lưới ${before.length} ô: phần loại trừ như trước V753`, JSON.stringify(before) === JSON.stringify(afterOff),
      before.map((v, i) => [i, v, afterOff[i]]).filter(([, a, b]) => a !== b).slice(0, 5))
    // So với bản sao hàm cũ ngay trên DB đã apply (chiến dịch có loại trừ).
    let diff = 0
    for (const [id, acc] of CAMPAIGNS) for (const p of GRID_PHONES) for (const u of GRID_UIDS) {
      const o = (await db.query(`SELECT private.old_precheck(${camp(id)}, $1, $2, $3) n`, [acc, p, u])).rows[0].n
      if (o !== await pre(db, id, acc, p, u)) diff++
    }
    check('bản sao hàm cũ: giống hệt khi phần V753 tắt', diff === 0, diff)
    await db.query(`DELETE FROM auto_system_settings WHERE key = 'campaign.skip_blocked_by_account'`)

    // Như hàm nhận lượt / thao tác precheck của bộ cũ: tạm dừng data kèm ghi chú.
    await db.query(`INSERT INTO auto_campaign_input_data (campaign_id, name, phone, status) VALUES (1, 'A', '0911000100', 'chờ xử lý'), (1, 'B', '0911000101', 'chờ xử lý'), (1, 'C', '84911000200', 'chờ xử lý')`)
    const rows = (await db.query(`SELECT id, phone, uid FROM auto_campaign_input_data WHERE campaign_id = 1 ORDER BY id`)).rows
    for (const r of rows) {
      const note = await pre(db, 1, 1, r.phone, r.uid)
      if (note) await db.query(`UPDATE auto_campaign_input_data SET status = 'tạm dừng', note = $2 WHERE id = $1 AND status = 'chờ xử lý'`, [r.id, note])
    }
    const st = (await db.query(`SELECT name, status, note FROM auto_campaign_input_data WHERE campaign_id = 1 ORDER BY id`)).rows
    check('data: A, C tạm dừng kèm ghi chú, B giữ', st[0].status === 'tạm dừng' && st[0].note === NOTE && st[1].status === 'chờ xử lý' && st[2].status === 'tạm dừng', st)

    // Tốc độ + kế hoạch với bảng lớn.
    await db.query(`INSERT INTO auto_accounts (id, name, flatform_type, staff_id, organization_id) SELECT 1000 + g, 'bulk', 'zalo', 10, 1 FROM generate_series(1, 2000) g`)
    await db.query(`INSERT INTO zalo_users (account_id, zalo_uid, is_blocked, global_id, phone_number, raw_payload)
      SELECT 1000 + (g % 2000), 'b' || g, CASE WHEN g % 50000 = 0 THEN 1 WHEN g % 3 = 0 THEN 0 END, 'GB' || g, '09' || lpad((g % 100000000)::text, 8, '0'), '{}'
        FROM generate_series(1, 300000) g`)
    await db.query(`INSERT INTO zalo_users (account_id, zalo_uid, is_blocked, global_id, raw_payload) SELECT 1, 'pad' || g, 0, 'GP' || g, '{}' FROM generate_series(1, 20000) g`)
    await db.query(`INSERT INTO private.auto_zalo_phone_identity (phone, global_id) SELECT '08' || lpad(g::text, 8, '0'), 'GI' || g FROM generate_series(1, 200000) g ON CONFLICT DO NOTHING`)
    await db.query('ANALYZE')
    const plan = (await db.query(`EXPLAIN SELECT 1 FROM zalo_users z WHERE z.account_id = ANY ('{1,2}'::bigint[]) AND z.is_blocked = 1`)).rows.map(x => x['QUERY PLAN']).join('\n')
    check('kế hoạch: tài khoản có ai bị chặn đi idx_zalo_users_account_blocked', plan.includes('idx_zalo_users_account_blocked'), plan)
    await db.query(`INSERT INTO auto_campaigns (id, name, action_id, account_id, staff_id, organization_id, extra_settings) VALUES (50, 'bulk không chặn', 'zalo_message_phone', 1500, 10, 1, '{"enableMessage":true}')`)
    const time = async (label, fn, n = 2000) => { const t = performance.now(); for (let i = 0; i < n; i++) await fn(i); return (performance.now() - t) / n }
    check('tài khoản không chặn ai: không bật', await on(db, 50, 1500) === false)
    const msNo = await time('không chặn', i => pre(db, 50, 1500, '09' + String(i).padStart(8, '0')))
    const msYes = await time('có chặn', i => pre(db, 1, 1, '08' + String(i).padStart(8, '0')))
    const msOn = await time('precheck_on', () => on(db, 1, 1))
    console.log(`tốc độ (gồm đi về DB cục bộ): precheck tài khoản không chặn ai ${msNo.toFixed(3)} ms, có chặn ${msYes.toFixed(3)} ms, precheck_on ${msOn.toFixed(3)} ms`)
    check('tốc độ: mỗi lần precheck dưới 2 ms', msNo < 2 && msYes < 2 && msOn < 2, { msNo, msYes, msOn })

    // Sổ: chạy lại bị chặn; gỡ trả md5 cũ, bỏ ba hàm; apply lại được.
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261210999999', '${V753.NAME}')`)
    const again = await errorOf(db, V753.migration)
    check('apply lại bị chặn', /đã có trong sổ migration/.test(again || ''), again)
    await db.query(V753.rollback)
    check('gỡ: md5 cũ', await fnMd5(db, ON_SIG) === V753.OLD_ON_MD5 && await fnMd5(db, PRE_SIG) === V753.OLD_PRE_MD5)
    check('gỡ: bỏ ba hàm', (await db.query(`SELECT count(*)::int n FROM pg_proc WHERE proname IN ('aka_agent_blocked_phone_on','aka_agent_blocked_phone_match','aka_agent_send_exclusion_list_on')`)).rows[0].n === 0)
    check('gỡ: không lọc người bị chặn nữa', await pre(db, 1, 1, '0911000100') === null && await pre(db, 7, 1, '0900000999') === 'Loại trừ: danh sách không gửi')
    check('gỡ lần hai bị chặn', /không phải bản V753/.test(await errorOf(db, V753.rollback) || ''))
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE name = '${V753.NAME}'`)
    await db.query(V753.migration)
    check('apply lại sau khi gỡ', await pre(db, 1, 1, '0911000100') === NOTE)
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
  console.log(`${passed} PASS, ${failures.length} FAIL`)
  if (failures.length) process.exit(1)
}

main().catch(e => { console.error(e); process.exit(1) })
