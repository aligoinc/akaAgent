#!/usr/bin/env node
// Chạy thử V785 trên dữ liệu thật mà KHÔNG apply: in ra câu SQL dựng thân mới thành hàm tạm pg_temp.v785_page trong một giao dịch,
// gọi cả thân production (public.aka_agent_desktop_campaign_page) lẫn thân mới trên nhân viên thật, rồi ROLLBACK.
// Không ghi bảng nào, không đổi hàm production; hàm / bảng pg_temp không làm PostgREST nạp lại schema.
// Dùng: node scripts/campaign-list-sort-v785-prod-dryrun.cjs <same|sort|activity|time> [--staff 137,645] [--random 25]
//   same      không gửi sort: thân cũ và thân mới ra giống hệt từng byte (nhiều kiểu bộ lọc, trang, nháp, chọn nhiều).
//   sort      mọi cách sắp × chiều: đọc đủ trang, không trùng / sót, đúng thứ tự (kiểm cặp liền nhau trên bảng thật), "Mặc định" = thứ tự cũ,
//             ô Thời gian lọc theo cột đang sắp.
//   activity  accountActivity = lần chạy gần nhất theo tài khoản chính của nhân viên (tính độc lập).
//   time      thời gian thân cũ / thân mới (không sort, Ngày tạo, Tên) trên các nhân viên nhiều chiến dịch nhất.
// Đưa câu in ra vào `supabase db query --linked` hoặc MCP execute_sql (project cgjbsmqtfhqvttudyjzq).
'use strict'
const V785 = require('./build-v785-sql.cjs')

const mode = process.argv[2] || 'same'
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const staffList = (arg('--staff') || '').split(',').map(Number).filter(Boolean)
const randomCount = Number(arg('--random') ?? 25)
const topCount = Number(arg('--top') ?? 8)

const HEADER = 'CREATE OR REPLACE FUNCTION public.aka_agent_desktop_campaign_page('
if (!V785.NEW.startsWith(HEADER)) throw new Error('Đầu thân mới không như mong đợi')
const TEMP_FN = V785.NEW.replace(HEADER, 'CREATE FUNCTION pg_temp.v785_page(')

const ACCESS = `'{"facebookCore":true,"facebookFanpage":true,"zalo":true,"sms":true,"email":true,"qr":true,"web":true,"server":true}'::jsonb`
// Nhân viên kiểm: nhiều chiến dịch nhất + ngẫu nhiên cố định theo md5 (cùng kết quả mỗi lần chạy).
const STAFF_CTE = `staff_pick AS (
  SELECT staff_id, organization_id FROM (
    SELECT staff_id, organization_id, count(*) AS cnt FROM public.auto_campaigns WHERE is_delete = false GROUP BY 1, 2) s
  WHERE ${staffList.length ? `staff_id IN (${staffList.join(',')})` : `staff_id IN (
    (SELECT staff_id FROM (SELECT staff_id, count(*) AS cnt FROM public.auto_campaigns WHERE is_delete = false GROUP BY 1 ORDER BY cnt DESC LIMIT ${topCount}) t)
    UNION ALL
    (SELECT staff_id FROM (SELECT staff_id, count(*) AS cnt FROM public.auto_campaigns WHERE is_delete = false GROUP BY 1) t
      WHERE cnt BETWEEN 2 AND 400 ORDER BY md5(staff_id::text || 'v785') LIMIT ${randomCount}))`}
)`

const prelude = `BEGIN ISOLATION LEVEL REPEATABLE READ; -- một ảnh dữ liệu cho cả lượt: chiến dịch đang chạy đổi giữa hai lời gọi không làm lệch giả
SET LOCAL statement_timeout = '100s';
SET LOCAL lock_timeout = '2s';
${TEMP_FN};
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
`
const oldCall = (s, filters, page = 1, drafts = `'[]'::jsonb`, sel = 'NULL', selection = 'false') =>
  `public.aka_agent_desktop_campaign_page(${s}.staff_id, ${s}.organization_id, NULL, NULL, ${ACCESS}, ${filters}, ${page}, ${drafts}, ${sel}, ${selection}, 0, NULL)`
const newCall = (s, filters, page = 1, drafts = `'[]'::jsonb`, sel = 'NULL', selection = 'false') =>
  `pg_temp.v785_page(${s}.staff_id, ${s}.organization_id, NULL, NULL, ${ACCESS}, ${filters}, ${page}, ${drafts}, ${sel}, ${selection}, 0, NULL)`

const DRAFTS = `'[{"id":"draft-1","schedule":"2026-12-15T02:00:00Z","actionId":"zalo_message_phone"},{"id":"draft-2","schedule":null,"actionId":"email_send"},{"id":"draft-3","schedule":"2026-11-01T02:00:00Z"}]'::jsonb`
const RICH_DRAFTS = `'[{"id":"draft-1","schedule":"2026-12-15T02:00:00Z","updatedAt":"2026-12-10T02:00:00Z","name":"Nháp ưu đãi","actionId":"zalo_message_phone"},{"id":"draft-2","schedule":null,"updatedAt":"2026-12-13T02:00:00Z","actionId":"email_send"},{"id":"draft-3","schedule":"2026-11-01T02:00:00Z","name":"đăng nháp"}]'::jsonb`

function sameSql() {
  // [mô tả, bộ lọc (biểu thức SQL), trang, nháp, chọn chiến dịch, chọn nhiều]
  const variants = [
    ['trống', `'{}'::jsonb`, 1, `'[]'::jsonb`, false, false],
    ['trang 2', `'{}'::jsonb`, 2, `'[]'::jsonb`, false, false],
    ['trang quá số trang', `'{}'::jsonb`, 999, `'[]'::jsonb`, false, false],
    ['nháp', `'{}'::jsonb`, 1, DRAFTS, false, false],
    ['ẩn loại + nháp', `'{"applyDisplaySettings":true}'::jsonb`, 1, DRAFTS, false, false],
    ['7 ngày', `jsonb_build_object('dateFrom', to_char(timezone('Asia/Ho_Chi_Minh', now()) - interval '7 day', 'YYYY-MM-DD'), 'dateTo', to_char(timezone('Asia/Ho_Chi_Minh', now()), 'YYYY-MM-DD'))`, 1, `'[]'::jsonb`, false, false],
    ['từ 30 ngày', `jsonb_build_object('dateFrom', to_char(timezone('Asia/Ho_Chi_Minh', now()) - interval '30 day', 'YYYY-MM-DD'))`, 1, `'[]'::jsonb`, false, false],
    ['tìm "a"', `'{"search":"a"}'::jsonb`, 1, `'[]'::jsonb`, false, false],
    ['tìm có dấu', `'{"search":"Nhắn"}'::jsonb`, 1, `'[]'::jsonb`, false, false],
    ['trạng thái', `'{"statuses":["tạm dừng","hoàn thành"]}'::jsonb`, 1, `'[]'::jsonb`, false, false],
    ['nền tảng', `'{"platforms":["zalo","sms"]}'::jsonb`, 1, `'[]'::jsonb`, false, false],
    ['chọn chiến dịch', `'{}'::jsonb`, 1, `'[]'::jsonb`, true, false],
    ['chọn nhiều', `'{}'::jsonb`, 1, `'[]'::jsonb`, false, true],
    ['chọn nhiều + 7 ngày', `jsonb_build_object('dateFrom', to_char(timezone('Asia/Ho_Chi_Minh', now()) - interval '7 day', 'YYYY-MM-DD'))`, 1, `'[]'::jsonb`, false, true]
  ]
  return `${prelude}
CREATE TEMP TABLE var(label text, filters jsonb, page int, drafts jsonb, pick boolean, selection boolean) ON COMMIT DROP;
INSERT INTO var VALUES ${variants.map(([label, f, page, d, pick, sel]) => `(${V785_lit(label)}, ${f}, ${page}, ${d}, ${pick}, ${sel})`).join(',\n  ')};
CREATE TEMP TABLE res(staff_id bigint, variant text, same boolean, old_len int, new_len int, old_text text, new_text text) ON COMMIT DROP;
DO $run$
DECLARE sp record; x record; o jsonb; n jsonb; sel bigint;
BEGIN
  FOR sp IN WITH ${STAFF_CTE} SELECT * FROM staff_pick LOOP
    FOR x IN SELECT * FROM var LOOP
      sel := CASE WHEN x.pick THEN (SELECT max(c.id) FROM public.auto_campaigns c WHERE c.staff_id = sp.staff_id AND c.is_delete = false) END;
      o := ${oldCall('sp', 'x.filters', 'x.page', 'x.drafts', 'sel', 'x.selection')};
      n := ${newCall('sp', 'x.filters', 'x.page', 'x.drafts', 'sel', 'x.selection')};
      INSERT INTO res VALUES (sp.staff_id, x.label, o::text = n::text, length(o::text), length(n::text),
        CASE WHEN o::text <> n::text THEN left(o::text, 600) END, CASE WHEN o::text <> n::text THEN left(n::text, 600) END);
    END LOOP;
    -- App mới trên DB cũ: thân production bỏ qua sort / giờ lưu / tên nháp.
    o := ${oldCall('sp', `'{"sort":{"by":"name","dir":"asc"}}'::jsonb`, 1, RICH_DRAFTS)};
    n := ${oldCall('sp', `'{}'::jsonb`, 1, DRAFTS)};
    INSERT INTO res VALUES (sp.staff_id, 'app mới gọi thân cũ', o::text = n::text, length(o::text), length(n::text), NULL, NULL);
  END LOOP;
END $run$;
SELECT json_build_object(
  'staff', (SELECT count(DISTINCT staff_id) FROM res),
  'calls', (SELECT count(*) FROM res),
  'different', (SELECT count(*) FROM res WHERE NOT same),
  'bytes', (SELECT sum(old_len) FROM res),
  'first_diff', (SELECT json_agg(r) FROM (SELECT staff_id, variant, old_text, new_text FROM res WHERE NOT same LIMIT 2) r)
) AS result;
ROLLBACK;`
}
function V785_lit(s) { return `'${String(s).replace(/'/g, "''")}'` }

const SORTS = []
for (const by of ['default', 'created', 'last_run', 'updated', 'schedule', 'name']) for (const dir of ['desc', 'asc']) SORTS.push([by, dir])

function sortSql() {
  return `${prelude}
CREATE TEMP TABLE ord(staff_id bigint, by text, dir text, pos int, kind text, id bigint, total int, sort_echo jsonb) ON COMMIT DROP;
CREATE TEMP TABLE base(staff_id bigint, pos int, id bigint, total int) ON COMMIT DROP;
CREATE TEMP TABLE tf(staff_id bigint, by text, got int, want int, bad int) ON COMMIT DROP;
DO $run$
DECLARE sp record; v jsonb; s record; p int; pages int; tot int; f jsonb; d0 timestamptz;
BEGIN
  FOR sp IN WITH ${STAFF_CTE} SELECT * FROM staff_pick LOOP
    -- thứ tự cũ (thân production, không sort), đủ trang
    v := ${oldCall('sp', `'{}'::jsonb`)}; tot := (v->>'total')::int; pages := greatest(1, ceil(tot / 100.0)::int);
    FOR p IN 1..pages LOOP
      IF p > 1 THEN v := ${oldCall('sp', `'{}'::jsonb`, 'p')}; END IF;
      INSERT INTO base SELECT sp.staff_id, (p - 1) * 100 + e.i::int, (e.x->>'id')::bigint, tot FROM jsonb_array_elements(v->'order') WITH ORDINALITY e(x, i);
    END LOOP;
    FOR s IN SELECT * FROM (VALUES ${SORTS.map(([by, dir]) => `('${by}','${dir}')`).join(',')}) t(sby, sdir) LOOP
      f := jsonb_build_object('sort', jsonb_build_object('by', s.sby, 'dir', s.sdir));
      v := ${newCall('sp', 'f')}; tot := (v->>'total')::int; pages := greatest(1, ceil(tot / 100.0)::int);
      FOR p IN 1..pages LOOP
        IF p > 1 THEN v := ${newCall('sp', 'f', 'p')}; END IF;
        INSERT INTO ord SELECT sp.staff_id, s.sby, s.sdir, (p - 1) * 100 + e.i::int, e.x->>'kind', (e.x->>'id')::bigint, tot, v->'sort'
          FROM jsonb_array_elements(v->'order') WITH ORDINALITY e(x, i);
      END LOOP;
      -- ô Thời gian theo cột đang sắp: 30 ngày gần nhất (dateTo + 2 ngày như app cũ)
      d0 := (to_char(timezone('Asia/Ho_Chi_Minh', now()) - interval '30 day', 'YYYY-MM-DD')::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');
      IF s.sdir = 'desc' THEN
        v := ${newCall('sp', `f || jsonb_build_object('dateFrom', to_char(timezone('Asia/Ho_Chi_Minh', now()) - interval '30 day', 'YYYY-MM-DD'))`)};
        INSERT INTO tf SELECT sp.staff_id, s.sby, (v->>'total')::int, (
          SELECT count(*) FROM public.auto_campaigns c JOIN public.auto_accounts a ON a.id = c.account_id AND a.staff_id = sp.staff_id AND a.organization_id = sp.organization_id
          WHERE c.staff_id = sp.staff_id AND c.organization_id = sp.organization_id AND c.is_delete = false
            AND (CASE s.sby WHEN 'created' THEN c.created_at WHEN 'last_run' THEN c.last_run_at WHEN 'updated' THEN c.updated_at ELSE c.schedule END) >= d0),
          (SELECT count(*) FROM jsonb_array_elements(v->'order') e JOIN public.auto_campaigns c ON c.id = (e->>'id')::bigint
            WHERE NOT coalesce((CASE s.sby WHEN 'created' THEN c.created_at WHEN 'last_run' THEN c.last_run_at WHEN 'updated' THEN c.updated_at ELSE c.schedule END) >= d0, false));
      END IF;
    END LOOP;
  END LOOP;
END $run$;
WITH k AS (
  SELECT o.*, CASE o.by WHEN 'created' THEN c.created_at WHEN 'last_run' THEN c.last_run_at WHEN 'updated' THEN c.updated_at WHEN 'schedule' THEN c.schedule END AS t,
    lower(translate(regexp_replace(normalize(coalesce(c.name, ''), NFD), U&'[\\0300-\\036f]', '', 'g'), 'Đđ', 'Dd')) COLLATE "C" AS nm
  FROM ord o JOIN public.auto_campaigns c ON c.id = o.id
), pairs AS (
  SELECT k.*, lag(t) OVER w AS pt, lag(nm) OVER w AS pnm, lag(id) OVER w AS pid, lag(pos) OVER w AS ppos FROM k
  WINDOW w AS (PARTITION BY staff_id, by, dir ORDER BY pos)
), bad AS (
  SELECT * FROM pairs WHERE pid IS NOT NULL AND by <> 'default' AND (
    CASE WHEN by = 'name' THEN
      CASE WHEN dir = 'asc' THEN pnm > nm OR (pnm = nm AND pid < id) ELSE pnm < nm OR (pnm = nm AND pid < id) END
    ELSE
      CASE WHEN pt IS NULL AND t IS NOT NULL THEN true
           WHEN pt IS NULL AND t IS NULL THEN pid < id
           WHEN t IS NULL THEN false
           WHEN dir = 'asc' THEN pt > t OR (pt = t AND pid < id)
           ELSE pt < t OR (pt = t AND pid < id) END
    END)
)
SELECT json_build_object(
  'staff', (SELECT count(DISTINCT staff_id) FROM ord),
  'rows_read', (SELECT count(*) FROM ord),
  'kinds_not_campaign', (SELECT count(*) FROM ord WHERE kind <> 'campaign'),
  'out_of_order', (SELECT count(*) FROM bad),
  'out_of_order_sample', (SELECT json_agg(b) FROM (SELECT staff_id, by, dir, ppos, pid, id, pt, t FROM bad LIMIT 5) b),
  'dup_or_missing', (SELECT count(*) FROM (SELECT staff_id, by, dir FROM ord GROUP BY 1, 2, 3 HAVING count(*) <> count(DISTINCT id) OR count(*) <> max(total)) x),
  'total_differs_from_old', (SELECT count(*) FROM (SELECT o.staff_id, o.by, o.dir FROM ord o GROUP BY 1, 2, 3 HAVING max(o.total) <> (SELECT max(b.total) FROM base b WHERE b.staff_id = o.staff_id)) x),
  'set_differs_from_old', (SELECT count(*) FROM (SELECT DISTINCT staff_id, by, dir FROM ord) g WHERE EXISTS (
     (SELECT id FROM ord o WHERE o.staff_id = g.staff_id AND o.by = g.by AND o.dir = g.dir EXCEPT SELECT id FROM base b WHERE b.staff_id = g.staff_id)
     UNION ALL (SELECT id FROM base b WHERE b.staff_id = g.staff_id EXCEPT SELECT id FROM ord o WHERE o.staff_id = g.staff_id AND o.by = g.by AND o.dir = g.dir))),
  'default_differs_from_old', (SELECT count(*) FROM ord o JOIN base b ON b.staff_id = o.staff_id AND b.pos = o.pos WHERE o.by = 'default' AND b.id <> o.id),
  'sort_echo_wrong', (SELECT count(*) FROM (SELECT DISTINCT staff_id, by, dir, sort_echo FROM ord) e WHERE e.sort_echo IS DISTINCT FROM jsonb_build_object('by', e.by, 'dir', CASE WHEN e.by = 'default' THEN 'desc' ELSE e.dir END)),
  'never_run_not_last', (SELECT count(*) FROM pairs WHERE by = 'last_run' AND pid IS NOT NULL AND pt IS NULL AND t IS NOT NULL),
  'time_filter', (SELECT json_agg(t) FROM (SELECT by, sum(got) got, sum(want) want, sum(bad) outside FROM tf GROUP BY by ORDER BY by) t)
) AS result;
ROLLBACK;`
}

function activitySql() {
  return `${prelude}
CREATE TEMP TABLE act(staff_id bigint, got jsonb, want jsonb) ON COMMIT DROP;
DO $run$
DECLARE sp record; v jsonb;
BEGIN
  FOR sp IN WITH ${STAFF_CTE} SELECT * FROM staff_pick LOOP
    v := ${newCall('sp', `'{"sort":{"by":"default","dir":"desc"}}'::jsonb`)};
    INSERT INTO act SELECT sp.staff_id, v->'accountActivity', coalesce((
      SELECT jsonb_agg(jsonb_build_object('accountId', x.account_id, 'lastRunAt', x.m) ORDER BY x.account_id) FROM (
        SELECT c.account_id, max(c.last_run_at) m FROM public.auto_campaigns c
        WHERE c.staff_id = sp.staff_id AND c.organization_id = sp.organization_id AND c.is_delete = false AND c.last_run_at IS NOT NULL
          AND EXISTS (SELECT 1 FROM public.auto_accounts a WHERE a.id = c.account_id AND a.staff_id = sp.staff_id AND a.organization_id = sp.organization_id)
        GROUP BY 1) x), '[]'::jsonb);
  END LOOP;
END $run$;
SELECT json_build_object('staff', (SELECT count(*) FROM act), 'different', (SELECT count(*) FROM act WHERE got IS DISTINCT FROM want),
  'accounts', (SELECT sum(jsonb_array_length(got)) FROM act),
  'foreign_account', (SELECT count(*) FROM act, jsonb_array_elements(got) e WHERE NOT EXISTS (SELECT 1 FROM public.auto_accounts a WHERE a.id = (e->>'accountId')::bigint AND a.staff_id = act.staff_id)),
  'sample_diff', (SELECT json_agg(a) FROM (SELECT * FROM act WHERE got IS DISTINCT FROM want LIMIT 2) a)) AS result;
ROLLBACK;`
}

function timeSql() {
  const run = (label, call) => `    t0 := clock_timestamp(); FOR i IN 1..5 LOOP v := ${call}; END LOOP;
    INSERT INTO tm VALUES (sp.staff_id, ${V785_lit(label)}, extract(epoch FROM clock_timestamp() - t0) * 1000 / 5);`
  return `${prelude}
CREATE TEMP TABLE tm(staff_id bigint, label text, ms numeric) ON COMMIT DROP;
DO $run$
DECLARE sp record; v jsonb; t0 timestamptz;
BEGIN
  FOR sp IN WITH ${STAFF_CTE} SELECT * FROM staff_pick LOOP
    v := ${oldCall('sp', `'{}'::jsonb`)}; v := ${newCall('sp', `'{}'::jsonb`)}; -- làm nóng
${run('cũ', oldCall('sp', `'{}'::jsonb`, 1, DRAFTS))}
${run('mới không sort', newCall('sp', `'{}'::jsonb`, 1, DRAFTS))}
${run('mới Mặc định', newCall('sp', `'{"sort":{"by":"default","dir":"desc"}}'::jsonb`, 1, RICH_DRAFTS))}
${run('mới Ngày tạo', newCall('sp', `'{"sort":{"by":"created","dir":"desc"}}'::jsonb`, 1, RICH_DRAFTS))}
${run('mới Ngày chạy', newCall('sp', `'{"sort":{"by":"last_run","dir":"desc"}}'::jsonb`, 1, RICH_DRAFTS))}
${run('mới Tên', newCall('sp', `'{"sort":{"by":"name","dir":"asc"}}'::jsonb`, 1, RICH_DRAFTS))}
${run('cũ trang 5', oldCall('sp', `'{}'::jsonb`, 5))}
${run('mới Tên trang 5', newCall('sp', `'{"sort":{"by":"name","dir":"asc"}}'::jsonb`, 5))}
  END LOOP;
END $run$;
SELECT json_agg(t ORDER BY t.staff_id, t.label) AS result FROM (SELECT staff_id, label, round(ms, 1) ms FROM tm) t;
ROLLBACK;`
}

const out = { same: sameSql, sort: sortSql, activity: activitySql, time: timeSql }[mode]
if (!out) throw new Error(`Không có chế độ ${mode}`)
process.stdout.write(out())
