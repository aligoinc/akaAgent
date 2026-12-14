#!/usr/bin/env node
// Sinh migration V785 + bản gỡ: sắp xếp danh sách chiến dịch Desktop và "Hoạt động gần nhất" của tài khoản.
// Phương án: docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md (anh chốt 7 câu 14/12/2026, bảo code 14/12/2026).
// Đổi đúng một hàm public.aka_agent_desktop_campaign_page (Desktop gọi mỗi lượt tải trang chiến dịch):
//   1. p_filters.sort = { by: default | created | last_run | updated | schedule | name, dir: desc | asc } chọn thứ tự trang (phân trang làm trên DB nên
//      phải sắp ở đây). "Mặc định" giữ nguyên thứ tự cũ (trạng thái rồi thời điểm). Các lựa chọn khác xếp thuần theo cột đó, cùng giá trị thì id lớn trước;
//      "Ngày chạy" để chiến dịch chưa chạy lần nào ở cuối cả khi chọn "Cũ nhất". Bản nháp (mốc nháp do app gửi): Ngày tạo / Ngày cập nhật theo giờ lưu
//      nháp (updatedAt), Lịch gửi theo lịch của nháp, Ngày chạy thì đứng cuối, Tên theo tên nháp nếu app gửi (không có thì đứng cuối).
//   2. Ô "Thời gian" (dateFrom / dateTo) lọc theo đúng cột đang sắp (câu 5): Mặc định, Lịch gửi, Tên lọc theo lịch gửi như cũ; giữ luật dateTo + 2 ngày.
//   3. Có gửi sort thì kết quả thêm `sort` (cách sắp đã áp, để app biết DB đã hỗ trợ) và `accountActivity` = max(last_run_at) của chiến dịch chưa xoá theo
//      tài khoản chính (câu 1), đọc qua chỉ mục idx_auto_campaigns_last_run_at (staff_id, last_run_at) WHERE is_delete = false.
// Không gửi sort (mọi bản app cũ) thì kết quả giống hệt bản cũ từng byte; giá trị lạ thì như "Mặc định". Quyền, chủ, thuộc tính, cấu hình giữ nguyên.
// Nguồn: thân production đọc 14/12/2026 (scripts/fixtures/campaign-list-sort/live-20261214.json, md5 pg_get_functiondef 3a16a880…).
// Chú thích trong thân hàm không ghi số migration: đổi số (nếu bị phiên khác giữ trước) không đổi md5 thân.
// Chạy: node scripts/build-v785-sql.cjs        Kiểm: LC_ALL=C node scripts/campaign-list-sort-v785-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')

const NUMBER = 785
const NAME = `migration_v${NUMBER}_desktop_campaign_page_sort`
const ROLLBACK_NAME = `rollback_v${NUMBER}_desktop_campaign_page_sort`
const READ = '14/12/2026'
const SIG = 'public.aka_agent_desktop_campaign_page(bigint,bigint,text,text,jsonb,jsonb,integer,jsonb,bigint,boolean,bigint,bigint[])'
const FIXTURE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/campaign-list-sort/live-20261214.json'), 'utf8'))
const LIVE = Object.values(FIXTURE.functions)[0]
const META = { owner: LIVE.owner, secdef: LIVE.secdef, volatility: LIVE.volatility, parallel: LIVE.parallel, config: LIVE.config, acl: LIVE.acl }
const OLD = LIVE.def
const OLD_MD5 = md5(OLD)
if (OLD_MD5 !== LIVE.md5 || OLD_MD5 !== '3a16a880e5906c7d4a55b19f8b4c13c7') throw new Error(`Thân mốc lệch md5 đã đọc (${OLD_MD5})`)

const SORT_BYS = ['default', 'created', 'last_run', 'updated', 'schedule', 'name']
const TIME_SORTS = ['created', 'last_run', 'updated', 'schedule']
const sqlList = a => a.map(v => `'${v}'`).join(',')
/** Tên không dấu, chữ thường: cùng biểu thức với ô tìm chiến dịch. */
const plain = expr => `lower(translate(regexp_replace(normalize(${expr}, NFD), U&'[\\0300-\\036f]', '', 'g'), 'Đđ', 'Dd'))`

const once = (text, from, to, label) => {
  const n = text.split(from).length - 1
  if (n !== 1) throw new Error(`${label}: chỗ thay phải xuất hiện đúng 1 lần (thấy ${n})`)
  return text.replace(from, () => to)
}

// Thứ tự trang và thứ tự mảng `order` dùng chung một biểu thức. "Mặc định" ra đúng thứ tự cũ: rank, sort_time DESC NULLS LAST, kind, id DESC, key ASC.
const ORDER_OLD = 'rank, sort_time DESC NULLS LAST, kind, id DESC, key ASC'
const ORDER_NEW = [
  `CASE WHEN v_sort_by = 'default' THEN rank END`,
  `CASE WHEN v_sort_by = 'default' THEN sort_time END DESC NULLS LAST`,
  `CASE WHEN v_time_sort AND NOT v_sort_asc THEN s_time END DESC NULLS LAST`,
  `CASE WHEN v_time_sort AND v_sort_asc THEN s_time END ASC NULLS LAST`,
  `CASE WHEN v_sort_by = 'name' AND NOT v_sort_asc THEN s_name END COLLATE "C" DESC NULLS LAST`,
  `CASE WHEN v_sort_by = 'name' AND v_sort_asc THEN s_name END COLLATE "C" ASC NULLS LAST`,
  'kind, id DESC, key ASC'
].join(', ')

const EDITS = [
  ['declare',
    `  v_search text := lower(translate(regexp_replace(normalize(coalesce(p_filters->>'search', ''), NFD), U&'[\\0300-\\036f]', '', 'g'), 'Đđ', 'Dd'));\n`,
    `  v_search text := lower(translate(regexp_replace(normalize(coalesce(p_filters->>'search', ''), NFD), U&'[\\0300-\\036f]', '', 'g'), 'Đđ', 'Dd'));
  -- cách sắp do app gửi (p_filters.sort). Không gửi hoặc giá trị lạ = 'default' = thứ tự cũ.
  v_sort_by text := CASE WHEN p_filters->'sort'->>'by' IN (${sqlList(SORT_BYS.slice(1))}) THEN p_filters->'sort'->>'by' ELSE 'default' END;
  v_sort_asc boolean := coalesce(p_filters->'sort'->>'dir', '') = 'asc';
  v_time_sort boolean := v_sort_by IN (${sqlList(TIME_SORTS)});
`],
  // Ô Thời gian lọc theo cột đang sắp (câu 5); Mặc định / Lịch gửi / Tên vẫn lọc theo lịch gửi.
  ['filter_time', 'c.schedule AS filter_time,',
    `CASE v_sort_by WHEN 'created' THEN c.created_at WHEN 'last_run' THEN c.last_run_at WHEN 'updated' THEN c.updated_at ELSE c.schedule END AS filter_time,`],
  ['filtered', 'SELECT id, status, rank, sort_time FROM scoped s',
    `SELECT id, status, rank, sort_time, filter_time AS s_time, CASE WHEN v_sort_by = 'name' THEN ${plain('coalesce(s.name, \'\')')} END AS s_name FROM scoped s`],
  ['combined', `SELECT 'campaign'::text AS kind, id::text AS key, id, rank, sort_time FROM filtered WHERE NOT p_selection`,
    `SELECT 'campaign'::text AS kind, id::text AS key, id, rank, sort_time, s_time, s_name FROM filtered WHERE NOT p_selection`],
  ['drafts', `SELECT 'draft', value->>'id', NULL::bigint, 1, (value->>'schedule')::timestamptz\n`,
    `SELECT 'draft', value->>'id', NULL::bigint, 1, (value->>'schedule')::timestamptz,
      -- nháp không có ngày tạo / lần chạy riêng: Ngày tạo và Ngày cập nhật theo giờ lưu nháp, Ngày chạy thì đứng cuối.
      CASE v_sort_by WHEN 'created' THEN (value->>'updatedAt')::timestamptz WHEN 'updated' THEN (value->>'updatedAt')::timestamptz
        WHEN 'schedule' THEN (value->>'schedule')::timestamptz END,
      CASE WHEN v_sort_by = 'name' AND nullif(btrim(value->>'name'), '') IS NOT NULL THEN ${plain('value->>\'name\'')} END
`],
  ['page_order', `    ORDER BY ${ORDER_OLD}\n    LIMIT 100`, `    ORDER BY ${ORDER_NEW}\n    LIMIT 100`],
  ['json_order', `ORDER BY ${ORDER_OLD}) FROM page_keys`, `ORDER BY ${ORDER_NEW}) FROM page_keys`],
  ['result', '  IF v_apply_visibility THEN v_result:=v_result||jsonb_build_object(\'displaySettings\',v_visibility); END IF;\n',
    `  -- app mới luôn gửi sort. Trả lại cách sắp đã áp (app biết DB đã hỗ trợ) và lần chạy chiến dịch gần nhất của từng tài khoản chính
  -- (chiến dịch chưa xoá; không tính lần chạy bằng vai tài khoản phụ). Không gửi sort thì kết quả giữ nguyên như bản cũ.
  IF NOT p_selection AND p_filters ? 'sort' THEN
    v_result := v_result || jsonb_build_object(
      'sort', jsonb_build_object('by', v_sort_by, 'dir', CASE WHEN v_sort_by <> 'default' AND v_sort_asc THEN 'asc' ELSE 'desc' END),
      'accountActivity', coalesce((SELECT jsonb_agg(jsonb_build_object('accountId', x.account_id, 'lastRunAt', x.last_run_at) ORDER BY x.account_id)
        FROM (SELECT c.account_id, max(c.last_run_at) AS last_run_at
          FROM public.auto_campaigns c
          JOIN public.auto_accounts a ON a.id = c.account_id AND a.staff_id = p_staff_id AND a.organization_id = p_organization_id
          WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id AND c.is_delete = false AND c.last_run_at IS NOT NULL
          GROUP BY c.account_id) x), '[]'::jsonb));
  END IF;
  IF v_apply_visibility THEN v_result:=v_result||jsonb_build_object('displaySettings',v_visibility); END IF;
`]
]

let NEW = OLD
for (const [label, from, to] of EDITS) NEW = once(NEW, from, to, label)
const NEW_MD5 = md5(NEW)
let back = NEW
for (const [label, from, to] of [...EDITS].reverse()) back = once(back, to, from, `gỡ ${label}`)
if (back !== OLD) throw new Error('bản gỡ không ra đúng thân cũ')

const sqlText = s => `'${String(s).replace(/'/g, "''")}'`
const guard = (label, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${SIG}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proparallel, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${META.owner}' OR p.prosecdef IS DISTINCT FROM ${META.secdef} OR p.provolatile IS DISTINCT FROM '${META.volatility}'
     OR p.proparallel IS DISTINCT FROM '${META.parallel}' OR p.proconfig IS DISTINCT FROM ARRAY[${META.config.map(sqlText).join(', ')}]::text[]
     OR p.acl IS DISTINCT FROM '${META.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của aka_agent_desktop_campaign_page khác bản đã đọc ${READ}: %', row_to_json(p);
  END IF;
END $${label}$;`
const ledgerGuard = `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`

const migration = `-- V${NUMBER} (${READ}): sắp xếp danh sách chiến dịch Desktop + "Hoạt động gần nhất" của tài khoản (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md).
--   * p_filters.sort = { by: default | created | last_run | updated | schedule | name, dir: desc | asc } chọn thứ tự trang; ô Thời gian lọc theo cột đang sắp.
--   * Có gửi sort thì kết quả thêm \`sort\` và \`accountActivity\` [{ accountId, lastRunAt }].
--   * Không gửi sort (mọi bản app cũ) thì kết quả giống hệt bản cũ từng byte. Quyền, chủ, thuộc tính, cấu hình giữ nguyên.
-- Chỉ thay thân public.aka_agent_desktop_campaign_page (md5 pg_get_functiondef ${OLD_MD5} → ${NEW_MD5}).
-- Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: LC_ALL=C node scripts/campaign-list-sort-v${NUMBER}-smoke.cjs
-- Gỡ: migrations/${ROLLBACK_NAME}.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc (anh chốt 03/12/2026).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

${guard('pre', OLD_MD5, `Thân ${SIG} khác bản đã đọc ${READ}, dừng`)}

${NEW};

${guard('post', NEW_MD5, 'Thân trang chiến dịch mới không như bản sinh')}

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: trả public.aka_agent_desktop_campaign_page về thân đọc ${READ} (không còn sắp xếp / accountActivity; app mới tự khoá ô Sắp xếp).
-- Sinh bằng scripts/build-v${NUMBER}-sql.cjs. Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
${guard('pre', NEW_MD5, `Thân ${SIG} không phải bản V${NUMBER}, dừng`)}

${OLD};

${guard('post', OLD_MD5, 'Thân trang chiến dịch sau khi gỡ không như bản đã đọc')}
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $ledger$;
COMMIT;
`

if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      const current = fs.existsSync(path.join(ROOT, file)) ? fs.readFileSync(path.join(ROOT, file), 'utf8') : null
      if (current !== text) { console.error(`${file} khác bản sinh`); process.exit(1) }
    }
    console.log('Tệp migration khớp bản sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    console.log(`${NAME}.sql md5 ${md5(migration)}: thân ${OLD_MD5} -> ${NEW_MD5}`)
    console.log(`${ROLLBACK_NAME}.sql md5 ${md5(rollback)}`)
  }
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, SIG, META, OLD, NEW, OLD_MD5, NEW_MD5, SORT_BYS, TIME_SORTS, migration, rollback }
