#!/usr/bin/env node
// Sinh V804: FB62 hộp thư Page (ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư) bỏ qua khách thay vì đưa lại hàng đợi.
// Anh chốt 17/12/2026 qua hộp chọn sau khi kiểm 16/12: khách tên 1–2 ký tự hoặc tên chữ kiểu đặc biệt mà Facebook không tìm ra cũng làm ô tìm kiếm
// không hiện gì, nên V797 đưa họ lại hàng đợi mỗi 30 phút mãi; hết khách khác thì chuỗi lỗi đủ 4 và chiến dịch dừng sai (77857, 77861 ngày 16/12).
// Anh chốt: "skip qua đi cho chắc, có ảnh chụp cho khách đối chứng rồi"; ghi "Thất bại" (không phải "Không tồn tại" vì chưa biết khách có hay không);
// không dừng chiến dịch khi nhiều khách liền FB62 (máy lỗi thật như 77118 thì cả danh sách bị bỏ qua, anh chấp nhận).
// Chỉ dữ liệu: đổi dòng chính sách FB62 × fb_message_page_inbox_customer (nguồn v797) cho giống FB61 / FB26 của hộp thư Page: đóng data, ghi dòng
// lịch sử "Thất bại" với câu đã duyệt, không tính lượt, không cộng chuỗi, chạy tiếp. Không đổi khối 2885 (vẫn tải lại hộp thư một lần), mã, câu.
//   node scripts/build-v804-sql.cjs           ghi migration + bản gỡ
//   node scripts/build-v804-sql.cjs --check   so với tệp
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const V797 = require('./build-v797-sql.cjs')
const V798 = require('./build-v798-sql.cjs')

const NAME = 'migration_v804_facebook_page_inbox_fb62_skip'
const ROLLBACK_NAME = 'rollback_v804_facebook_page_inbox_fb62_skip'
const FB62 = V797.FB62
const ACTION = V797.ACTION
const SOURCE = V797.SOURCE
const FAILED_STATUS = 21 // auto_status "Thất bại" (campaign_detail_failed), như FB61 / FB26 / FB24 hộp thư Page
const q = text => `'${String(text).replace(/'/g, "''")}'`
const lit = value => value === null ? 'NULL' : typeof value === 'number' ? String(value) : q(value)

const OLD = {
  detail_mode: 'suppress', detail_status_id: null, target_effect: 'requeue_after', requeue_after_minutes: V797.REQUEUE_MINUTES,
  target_streak_effect: 'increment', streak_threshold: V797.STREAK, campaign_effect: 'pause', pace_mode: 'none', description: V797.POLICY.description,
}
const NEW = {
  detail_mode: 'write', detail_status_id: FAILED_STATUS, target_effect: 'complete', requeue_after_minutes: null,
  target_streak_effect: 'ignore', streak_threshold: null, campaign_effect: 'none', pace_mode: 'full',
  description: `[anh chốt 15/12 + 17/12] ${FB62.pub} hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư (máy lỗi, hoặc tên khách quá ngắn / chữ đặc biệt mà Facebook không tìm ra); V804: bỏ qua khách như FB61: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.`,
}
for (const [k, v] of Object.entries(OLD)) {
  if (k !== 'description' && k !== 'detail_status_id' && V797.POLICY[k] !== v) throw new Error(`V804: bản V797 khác (${k} = ${V797.POLICY[k]})`)
}
if (V797.POLICY.detail_status_id !== null) throw new Error('V804: bản V797 khác (detail_status_id)')

const ROW_WHERE = `error_code = ${q(FB62.code)} AND action_code = ${q(ACTION)} AND source = ${q(SOURCE)} AND is_active AND NOT is_delete`
const matches = values => Object.entries(values).map(([k, v]) => v === null ? `${k} IS NULL` : `${k} = ${lit(v)}`).join(' AND ')
const sets = values => Object.entries(values).map(([k, v]) => `${k} = ${lit(v)}`).join(', ')

// Thân đổi chính sách, dùng chung cho migration và bài kiểm (bài kiểm chạy sau CODES_POLICIES_SQL của V797).
const UPDATE_SQL = `UPDATE public.auto_outcome_policies SET ${sets(NEW)}, revision = revision + 1, updated_at = now()
 WHERE ${ROW_WHERE} AND ${matches(OLD)};`
const ROLLBACK_SQL = `UPDATE public.auto_outcome_policies SET ${sets(OLD)}, revision = revision + 1, updated_at = now()
 WHERE ${ROW_WHERE} AND ${matches(NEW)};`

// Chính sách gộp FB62 lúc báo (khối luôn báo chưa gửi nên pha before_send). Kiểm theo từng trường, không so cả khối JSON.
const RESOLVE = `public.aka_agent_engine_resolve_policy(${q(FB62.code)}, NULL, ${q(ACTION)}, 'facebook_page_to_message', 'desktop', 'before_send')`
const resolveCheck = (label, want) => {
  const conds = Object.entries(want).map(([k, v]) => v === null ? `NOT (v_p ? ${q(k)})` : `v_p->>${q(k)} IS NOT DISTINCT FROM ${q(String(v))}`)
  return `  v_p := ${RESOLVE};
  IF NOT (${conds.join('\n      AND ')}) THEN
    RAISE EXCEPTION '${label}: chính sách gộp ${FB62.pub} ra %', v_p;
  END IF;`
}
const WANT_BEFORE = { target_effect: 'requeue_after', requeue_after_minutes: V797.REQUEUE_MINUTES, target_streak_effect: 'increment',
  streak_threshold: V797.STREAK, campaign_effect: 'pause', detail_mode: 'suppress', quota_effect: 'no_count', run_effect: 'continue',
  pace_mode: 'none', log_template: FB62.title }
const WANT_AFTER = { target_effect: 'complete', requeue_after_minutes: null, target_streak_effect: 'ignore', streak_threshold: null,
  campaign_effect: 'none', detail_mode: 'write', detail_status_id: FAILED_STATUS, quota_effect: 'no_count', run_effect: 'continue',
  remaining_steps: 'skip', pace_mode: 'full', log_template: FB62.title, account_effect: 'none', login_effect: 'none' }

// Mọi dòng chính sách khác và lint không được đổi: chụp trước / sau trong cùng giao dịch.
const OTHERS_MD5 = `(SELECT md5(string_agg((to_jsonb(p) - 'updated_at')::text, '|' ORDER BY p.id)) FROM public.auto_outcome_policies p
      WHERE NOT (p.error_code = ${q(FB62.code)} AND p.action_code = ${q(ACTION)} AND p.source = ${q(SOURCE)}))`
const LINT = `(SELECT count(*)::text FROM public.aka_agent_engine_policy_lint)`

const migration = `-- ${NAME}: FB62 hộp thư Page "${FB62.title}" bỏ qua khách (đóng data, ghi thất bại) thay vì đưa lại hàng đợi 30 phút,
-- và không dừng chiến dịch khi nhiều khách liền FB62. Anh chốt 17/12/2026 qua hộp chọn sau khi kiểm 16/12: khách tên 1–2 ký tự hoặc tên chữ kiểu
-- đặc biệt mà Facebook không tìm ra cũng ra FB62, quay vòng mãi rồi làm dừng sai chiến dịch (77857, 77861).
-- Sinh bằng scripts/build-v804-sql.cjs, không sửa tay. Chỉ dữ liệu: một dòng auto_outcome_policies (nguồn ${SOURCE}), không đổi khối 2885, mã, câu,
-- không thay hàm (không nạp lại schema PostgREST). Giống chính sách FB61 / FB26 của hộp thư Page.
-- Gỡ: ${ROLLBACK_NAME}.sql (gỡ V804 trước rồi mới gỡ V798 / V797).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_p jsonb;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v804\\_%') THEN
      RAISE EXCEPTION 'V804: sổ migration đã có V804, không chạy lại';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${q(V797.NAME)})
       OR NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${q(V798.NAME)}) THEN
      RAISE EXCEPTION 'V804: chưa có V797 / V798';
    END IF;
  END IF;
  IF (SELECT count(*) FROM public.auto_outcome_policies WHERE ${ROW_WHERE}) <> 1 THEN
    RAISE EXCEPTION 'V804: cần đúng một dòng chính sách ${FB62.pub} × ${ACTION} nguồn ${SOURCE} đang bật';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND ${matches(OLD)}) THEN
    RAISE EXCEPTION 'V804: dòng chính sách ${FB62.pub} khác bản V797 (đã ai sửa sau V797)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = ${q(FB62.code)} AND is_active AND NOT is_delete
               AND source IS DISTINCT FROM ${q(SOURCE)}) THEN
    RAISE EXCEPTION 'V804: có dòng chính sách ${FB62.pub} khác ngoài dòng ${SOURCE}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = ${FAILED_STATUS} AND code = 'campaign_detail_failed') THEN
    RAISE EXCEPTION 'V804: auto_status ${FAILED_STATUS} không phải "Thất bại"';
  END IF;
${resolveCheck('V804', WANT_BEFORE)}
END $pre$;

CREATE TEMP TABLE v804_snap ON COMMIT DROP AS SELECT ${OTHERS_MD5} AS others, ${LINT} AS lint;

${UPDATE_SQL}

DO $post$
DECLARE v_p jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND ${matches(NEW)}) THEN
    RAISE EXCEPTION 'V804 postflight: dòng chính sách ${FB62.pub} chưa đổi';
  END IF;
${resolveCheck('V804 postflight', WANT_AFTER)}
  IF EXISTS (SELECT 1 FROM v804_snap s WHERE s.others IS DISTINCT FROM ${OTHERS_MD5} OR s.lint IS DISTINCT FROM ${LINT}) THEN
    RAISE EXCEPTION 'V804 postflight: dòng chính sách khác hoặc danh sách lint bị đổi';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- ${ROLLBACK_NAME}: trả dòng chính sách ${FB62.pub} × ${ACTION} (nguồn ${SOURCE}) về bản V797 (khách về hàng đợi 30 phút, không ghi
-- dòng lịch sử, cộng chuỗi, 4 khách liền thì tạm dừng chiến dịch). Chỉ chạy khi dòng đang đúng bản V804. Sinh bằng scripts/build-v804-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND ${matches(NEW)}) THEN
    RAISE EXCEPTION 'Gỡ V804: dòng chính sách ${FB62.pub} khác bản V804';
  END IF;
END $pre$;

${ROLLBACK_SQL}

DO $post$
DECLARE v_p jsonb;
BEGIN
${resolveCheck('Gỡ V804', WANT_BEFORE)}
END $post$;

DELETE FROM supabase_migrations.schema_migrations WHERE name = ${q(NAME)};

COMMIT;
`

const files = [[path.join(__dirname, '..', 'migrations', NAME + '.sql'), migration], [path.join(__dirname, '..', 'migrations', ROLLBACK_NAME + '.sql'), rollback]]
if (require.main === module) {
  const check = process.argv.includes('--check')
  for (const [file, body] of files) {
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== body) { console.error('khác tệp: ' + file); process.exit(1) }
    } else fs.writeFileSync(file, body)
  }
  const md5 = text => crypto.createHash('md5').update(text).digest('hex')
  console.log('V804', md5(migration), md5(rollback))
}

module.exports = { NAME, ROLLBACK_NAME, FB62, ACTION, SOURCE, FAILED_STATUS, OLD, NEW, UPDATE_SQL, ROLLBACK_SQL, WANT_BEFORE, WANT_AFTER, migration, rollback }
