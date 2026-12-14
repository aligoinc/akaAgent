#!/usr/bin/env node
// Sinh migration_v784_engine_facebook_group_post_frequency_rest + bản gỡ (anh chốt 14/12/2026, tiếp câu 42392 của hộp thư lỗi):
// đăng nhóm gặp FB02 (Facebook tạm chặn tài khoản đăng bài vào nhóm vì đăng quá nhanh) thì tài khoản nghỉ đăng nhóm 6 giờ rồi tự thử lại,
// không dừng chiến dịch, không bao giờ dừng (dù chặn nhiều ngày); ghi chú chiến dịch dùng câu chờ sẵn có
// ("⏳ Facebook báo tài khoản đăng bài vào nhóm quá nhanh, chạy tiếp lúc HH:MM dd/mm (FB02)").
// Chỉ dữ liệu: đổi 3 trường của dòng chính sách FB02 × fb_post_group (id 596, nguồn v736) để dùng nhánh nghỉ có sẵn của aka_agent_engine_report_v1
// (V762: chính sách khai campaign_effect = 'hold' + streak_threshold + campaign_hold_minutes thì đủ ngưỡng khoá thao tác của tài khoản và kết thúc
// lượt, không dừng chiến dịch). Ngưỡng 1: lần FB02 đầu tiên là nghỉ. Không thay hàm nào nên không nạp lại schema PostgREST.
//   node scripts/build-v784-sql.cjs           ghi migrations/migration_v784_….sql + rollback_v784_….sql
//   node scripts/build-v784-sql.cjs --check   so tệp đã có với bản sinh
// Nguồn kiểm: scripts/fixtures/engine-v2-facebook/v784-live-20261214.json (đọc bằng scripts/engine-v2-facebook/v784-read-live.sql).
'use strict'
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const NAME = 'migration_v784_engine_facebook_group_post_frequency_rest'
const ROLLBACK_NAME = 'rollback_v784_engine_facebook_group_post_frequency_rest'
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v784-live-20261214.json'), 'utf8'))
const FB02 = { code: 'err_group_post_frequency_limit', publicCode: 'FB02', title: 'Facebook báo tài khoản đăng bài vào nhóm quá nhanh' }
const ACTION = 'fb_post_group'
const CAMPAIGN_ACTION = 'facebook_group_post'
const POLICY_ID = 596
const SOURCE = 'v736'
const REST_MINUTES = 360
const PHASES = ['before_send', 'in_flight', 'after_send']
const STATUSES = [null, 21, 22]
const CHANGE = { campaign_effect: 'hold', streak_threshold: 1, campaign_hold_minutes: REST_MINUTES }
const DESCRIPTION = '[anh chốt 08/12 + 14/12, câu 42392] FB02 đăng nhóm: block 2871 thấy Facebook từ chối cả lần đăng (hộp còn mở, nút Đăng bấm được, không còn "Đang đăng") thì báo chưa gửi; data về hàng đợi (nhóm chia sẻ kèm cũng về hàng đợi), không tính lượt. V784: không dừng chiến dịch nữa mà tài khoản nghỉ đăng nhóm 360 phút rồi tự thử lại (ngưỡng 1, nhánh nghỉ của V762), không bao giờ dừng. Lượt "không rõ đã gửi" vẫn đóng data (no_requeue_after_delivery).'
// Câu chờ do aka_agent_engine_wait_note dựng từ auto_error.customer_title (không đổi hàm): kiểm lại đúng câu đó, cùng md5 thân hàm đã đọc.
const WAIT_SAMPLE_AT = '2026-12-14 14:20:00+00'
const WAIT_SAMPLE = `⏳ ${FB02.title}, chạy tiếp lúc 21:20 14/12 (${FB02.publicCode})`
const REST_BRANCH = "IF v_run_open AND v_thr_effect = 'hold' AND coalesce(v_thr_hold, 0) > 0 AND v_thr_action IS NOT NULL AND v_streak = 'increment'"

if (LIVE.policy.id !== POLICY_ID || LIVE.policy.source !== SOURCE || LIVE.policy.target_effect !== 'requeue' || !LIVE.policy.is_active
  || LIVE.policy.campaign_effect !== null || LIVE.policy.streak_threshold !== null || LIVE.policy.campaign_hold_minutes !== null) {
  throw new Error('V784: dòng chính sách 596 trong bản đọc không như bản V736')
}
if (!LIVE.report_has_rest) throw new Error('V784: report_v1 production chưa có nhánh nghỉ của V762')
if (LIVE.wait_note_sample !== WAIT_SAMPLE) throw new Error(`V784: câu chờ production khác: ${LIVE.wait_note_sample}`)

const q = text => `'${String(text).replace(/'/g, "''")}'`
const lit = value => value === null ? 'NULL' : typeof value === 'number' ? String(value) : q(value)
const keyOf = (phase, status) => `${phase}|${status === null ? 'null' : status}`
const strip = p => { const { policy_ids: _i, revisions: _r, ...rest } = p; return rest }
const BEFORE = Object.fromEntries(PHASES.flatMap(ph => STATUSES.map(st => [keyOf(ph, st), strip(LIVE.resolved[keyOf(ph, st)])])))
const AFTER = Object.fromEntries(Object.entries(BEFORE).map(([k, v]) => [k, { ...v, ...CHANGE }]))
for (const [k, v] of Object.entries(BEFORE)) {
  if (v.campaign_effect !== 'pause' || v.target_effect !== 'requeue' || v.target_streak_effect !== 'increment' || 'streak_threshold' in v) {
    throw new Error(`V784: chính sách gộp FB02 đăng nhóm ${k} không như bản V736: ${JSON.stringify(v)}`)
  }
}
// Bộ kiểm DB: bảng khoá dòng nguồn v736 theo mã + thao tác (id ở DB thử khác production).
const ROW_WHERE = `error_code = ${q(FB02.code)} AND action_code = ${q(ACTION)} AND source = ${q(SOURCE)} AND is_active AND NOT is_delete`
const POLICIES_SQL = `UPDATE public.auto_outcome_policies SET campaign_effect = 'hold', streak_threshold = 1, campaign_hold_minutes = ${REST_MINUTES},
       description = ${q(DESCRIPTION)}, revision = revision + 1, updated_at = now()
 WHERE ${ROW_WHERE} AND campaign_effect IS NULL AND streak_threshold IS NULL AND campaign_hold_minutes IS NULL;`
const ROLLBACK_POLICIES_SQL = `UPDATE public.auto_outcome_policies SET campaign_effect = NULL, streak_threshold = NULL, campaign_hold_minutes = NULL,
       description = ${q(LIVE.policy.description)}, revision = revision + 1, updated_at = now()
 WHERE ${ROW_WHERE} AND campaign_effect = 'hold' AND streak_threshold = 1 AND campaign_hold_minutes = ${REST_MINUTES};`

const resolveSql = (phase, status) => `public.aka_agent_engine_resolve_policy(${q(FB02.code)}, ${lit(status)}, ${q(ACTION)}, ${q(CAMPAIGN_ACTION)}, 'desktop', ${q(phase)}) - 'policy_ids' - 'revisions'`
const resolveChecks = (label, want) => PHASES.flatMap(ph => STATUSES.map(st => `  IF (${resolveSql(ph, st)}) IS DISTINCT FROM ${q(JSON.stringify(want[keyOf(ph, st)]))}::jsonb THEN
    RAISE EXCEPTION '${label}: chính sách gộp FB02 ở đăng nhóm (${keyOf(ph, st)}) ra %', ${resolveSql(ph, st)};
  END IF;`)).join('\n')
// Mọi dòng chính sách khác 596 và mọi mã × thao tác Facebook khác không được đổi: chụp trước / sau trong cùng giao dịch.
const SNAP_OTHERS = `CREATE TEMP TABLE IF NOT EXISTS v784_snap (k text PRIMARY KEY, v text) ON COMMIT DROP;
INSERT INTO v784_snap
SELECT 'policies', md5(string_agg((to_jsonb(p) - 'updated_at')::text, '|' ORDER BY p.id)) FROM public.auto_outcome_policies p WHERE NOT (p.error_code = ${q(FB02.code)} AND p.action_code = ${q(ACTION)} AND p.source = ${q(SOURCE)})
UNION ALL SELECT 'lint', count(*)::text FROM public.aka_agent_engine_policy_lint
UNION ALL SELECT 'others', md5(string_agg(public.aka_agent_engine_resolve_policy(${q(FB02.code)}, st, a, ca, 'desktop', ph)::text, '|' ORDER BY a, ca, ph, st))
  FROM (VALUES ('fb_add_friend', 'facebook_add_friend'), ('fb_comment', 'facebook_group_post'), ('fb_post_page', 'facebook_page_post'),
               ('fb_post_my_profile', 'facebook_timeline_post'), ('fb_join_group', 'facebook_join_group')) x(a, ca)
  CROSS JOIN unnest(ARRAY['before_send', 'in_flight', 'after_send']) ph CROSS JOIN unnest(ARRAY[NULL, 21, 22]::bigint[]) st
UNION ALL SELECT 'report', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure))
UNION ALL SELECT 'wait', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));`
const CHECK_OTHERS = label => `  IF EXISTS (SELECT 1 FROM v784_snap s WHERE s.v IS DISTINCT FROM CASE s.k
      WHEN 'policies' THEN (SELECT md5(string_agg((to_jsonb(p) - 'updated_at')::text, '|' ORDER BY p.id)) FROM public.auto_outcome_policies p WHERE NOT (p.error_code = ${q(FB02.code)} AND p.action_code = ${q(ACTION)} AND p.source = ${q(SOURCE)}))
      WHEN 'lint' THEN (SELECT count(*)::text FROM public.aka_agent_engine_policy_lint)
      WHEN 'others' THEN (SELECT md5(string_agg(public.aka_agent_engine_resolve_policy(${q(FB02.code)}, st, a, ca, 'desktop', ph)::text, '|' ORDER BY a, ca, ph, st))
        FROM (VALUES ('fb_add_friend', 'facebook_add_friend'), ('fb_comment', 'facebook_group_post'), ('fb_post_page', 'facebook_page_post'),
                     ('fb_post_my_profile', 'facebook_timeline_post'), ('fb_join_group', 'facebook_join_group')) x(a, ca)
        CROSS JOIN unnest(ARRAY['before_send', 'in_flight', 'after_send']) ph CROSS JOIN unnest(ARRAY[NULL, 21, 22]::bigint[]) st)
      WHEN 'report' THEN md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure))
      WHEN 'wait' THEN md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) END) THEN
    RAISE EXCEPTION '${label}: có dòng chính sách khác, mã / thao tác khác, danh sách lint hoặc hàm bị đổi';
  END IF;`

const migration = `-- ${NAME}: đăng nhóm gặp FB02 (Facebook tạm chặn tài khoản đăng bài vào nhóm vì đăng quá nhanh) thì tài khoản nghỉ đăng nhóm 6 giờ rồi tự thử
-- lại, không dừng chiến dịch (anh chốt 14/12/2026, tiếp câu 42392; docs/ENGINE_V2_FACEBOOK_GROUP_POST_FREQUENCY_REST_V784.md). Sinh bằng
-- scripts/build-v784-sql.cjs (nguồn kiểm scripts/fixtures/engine-v2-facebook/v784-live-20261214.json), không sửa tay. Chỉ dữ liệu, không thay hàm
-- (không nạp lại schema PostgREST).
--   * Dòng chính sách FB02 × fb_post_group (id ${POLICY_ID}, nguồn v736): thêm campaign_effect = 'hold', streak_threshold = 1, campaign_hold_minutes = ${REST_MINUTES}.
--     aka_agent_engine_report_v1 (nhánh nghỉ của V762) thấy vậy thì khoá thao tác đăng nhóm của tài khoản ${REST_MINUTES} phút và kết thúc lượt, không
--     dừng chiến dịch. Bước nhận lượt ghi câu chờ "⏳ ${FB02.title}, chạy tiếp lúc … (FB02)" cho mọi chiến dịch đăng nhóm của tài khoản và tự chạy
--     tiếp khi hết giờ; còn bị chặn thì nghỉ tiếp, không bao giờ dừng chiến dịch. Data và nhóm chia sẻ kèm về hàng đợi, không tính lượt như V736.
-- Gỡ: ${ROLLBACK_NAME}.sql (gỡ V784 trước rồi mới gỡ V736).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v784_%') THEN
      RAISE EXCEPTION 'V784: sổ migration đã có migration_v784_%%, không chạy lại';
    END IF;
  END IF;
  IF (SELECT count(*) FROM public.auto_outcome_policies WHERE ${ROW_WHERE}) <> 1 THEN
    RAISE EXCEPTION 'V784: cần đúng một dòng chính sách FB02 × fb_post_group nguồn v736 đang bật';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND target_effect = 'requeue'
                   AND campaign_effect IS NULL AND streak_threshold IS NULL AND campaign_hold_minutes IS NULL) THEN
    RAISE EXCEPTION 'V784: dòng chính sách FB02 × fb_post_group khác bản V736 (đã ai sửa sau V736)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = ${q(FB02.code)} AND action_code = ${q(ACTION)} AND is_active AND NOT is_delete
               AND source IS DISTINCT FROM ${q(SOURCE)}) THEN
    RAISE EXCEPTION 'V784: có dòng chính sách FB02 × fb_post_group khác ngoài dòng v736';
  END IF;
  IF strpos(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure), ${q(REST_BRANCH)}) = 0 THEN
    RAISE EXCEPTION 'V784: aka_agent_engine_report_v1 chưa có nhánh nghỉ của V762';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) IS DISTINCT FROM ${q(LIVE.wait_md5)} THEN
    RAISE EXCEPTION 'V784: aka_agent_engine_wait_note khác bản đã đọc (md5 ${LIVE.wait_md5})';
  END IF;
  IF public.aka_agent_engine_wait_note(${q(FB02.code)}, ${q(WAIT_SAMPLE_AT)}::timestamptz) IS DISTINCT FROM ${q(WAIT_SAMPLE)} THEN
    RAISE EXCEPTION 'V784: câu chờ của FB02 ra %', public.aka_agent_engine_wait_note(${q(FB02.code)}, ${q(WAIT_SAMPLE_AT)}::timestamptz);
  END IF;
${resolveChecks('V784', BEFORE)}
END $pre$;

${SNAP_OTHERS}

${POLICIES_SQL}

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND target_effect = 'requeue'
                   AND campaign_effect = 'hold' AND streak_threshold = 1 AND campaign_hold_minutes = ${REST_MINUTES}) THEN
    RAISE EXCEPTION 'V784 postflight: dòng chính sách FB02 × fb_post_group chưa đổi';
  END IF;
${resolveChecks('V784 postflight', AFTER)}
${CHECK_OTHERS('V784 postflight')}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả dòng chính sách FB02 × fb_post_group (nguồn v736) về bản V736 (data về hàng đợi, tạm dừng chiến dịch, không nghỉ).
-- Chỉ chạy khi dòng đang đúng bản V784 (đã ai sửa sau V784 thì dừng, không ghi đè). Sinh bằng scripts/build-v784-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND target_effect = 'requeue'
                   AND campaign_effect = 'hold' AND streak_threshold = 1 AND campaign_hold_minutes = ${REST_MINUTES}) THEN
    RAISE EXCEPTION 'Gỡ V784: dòng chính sách FB02 × fb_post_group khác bản V784';
  END IF;
END $pre$;

${SNAP_OTHERS}

${ROLLBACK_POLICIES_SQL}

DO $post$
BEGIN
${resolveChecks('Gỡ V784', BEFORE)}
${CHECK_OTHERS('Gỡ V784')}
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, LIVE, FB02, ACTION, CAMPAIGN_ACTION, POLICY_ID, SOURCE, REST_MINUTES, PHASES, STATUSES, CHANGE, BEFORE, AFTER,
  WAIT_SAMPLE, POLICIES_SQL, ROLLBACK_POLICIES_SQL, migration, rollback }

if (require.main === module) {
  const files = [[path.join(ROOT, 'migrations', `${NAME}.sql`), migration], [path.join(ROOT, 'migrations', `${ROLLBACK_NAME}.sql`), rollback]]
  if (process.argv.includes('--check')) {
    let ok = true
    for (const [file, text] of files) {
      const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text
      console.log(`${same ? 'OK  ' : 'DIFF'} ${path.relative(ROOT, file)}`)
      ok = ok && same
    }
    process.exit(ok ? 0 : 1)
  }
  for (const [file, text] of files) {
    fs.writeFileSync(file, text)
    console.log(`ghi ${path.relative(ROOT, file)}`)
  }
}
