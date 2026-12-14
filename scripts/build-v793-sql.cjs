// V793 (14/12/2026). TikTok - Comment seeding: comment bị TikTok ẩn (TT14). Anh chốt 14/12 qua hộp chọn ("Làm phần báo ẩn").
// Đo 14/12 (docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 3.5): TikTok trả `comment.status` 2 lúc đăng là comment chỉ tài khoản đăng thấy; 4/26
// comment chạy trong app bị như vậy, các comment `7` (đang xét) đều thành công khai. Trước V793 bộ chạy ghi mọi comment là "Đã comment".
// V793 thêm mã TT14 `err_tiktok_comment_hidden` + chính sách: dòng lịch sử "thất bại", câu "Comment bị TikTok ẩn", vẫn tính lượt (comment đã lên
// TikTok), data hoàn thành (video đã ở sổ, không comment lại), cộng chuỗi data lỗi; 3 data liền thì tài khoản nghỉ "Comment TikTok" 6 giờ rồi tự
// chạy tiếp, chiến dịch không tạm dừng (cơ chế V762: campaign_effect = 'hold' + streak_threshold + campaign_hold_minutes).
// Chỉ dữ liệu (một dòng auto_error, một dòng auto_outcome_policies), không đổi RPC, không tải lại schema. Apply trước khi phát hành Desktop có bộ
// chạy phát TT14 (bộ chạy mới gặp mã chưa có trong DB thì kết quả rơi về mã chung).
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')

const NAME = 'migration_v793_tiktok_comment_hidden'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
const q = s => s === null || s === undefined ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`

const CODE = 'err_tiktok_comment_hidden'
const PUBLIC = 'TT14'
const TITLE = 'Comment bị TikTok ẩn' // anh chọn 14/12/2026
const THRESHOLD = 3
const HOLD_MINUTES = 6 * 60 // anh đổi 24 → 6 giờ 14/12/2026, cho khớp bot sự kiện TikTok (V792)
const ERROR = {
  name: 'Comment TikTok bị ẩn',
  desc: 'V793: TikTok trả comment.status 2 lúc đăng: comment đã lên nhưng chỉ tài khoản đăng thấy (người khác không thấy).',
  cls: 'account_restricted'
}
const POLICY = {
  detail_mode: 'write', quota_effect: 'count', target_streak_effect: 'increment', streak_threshold: THRESHOLD, target_effect: 'complete',
  remaining_steps: 'skip', run_effect: 'continue', pace_mode: 'full', campaign_effect: 'hold', campaign_hold_minutes: HOLD_MINUTES,
  description: `[V793] TT14 comment bị TikTok ẩn: thất bại, tính lượt, data hoàn thành, cộng chuỗi; ${THRESHOLD} data liền thì tài khoản nghỉ Comment TikTok `
    + `${HOLD_MINUTES} phút rồi tự chạy tiếp, không dừng chiến dịch (anh chốt 14/12/2026).`
}

function sql(undo) {
  const head = `-- ${undo ? 'Gỡ ' : ''}V793 (TikTok TT14: comment bị TikTok ẩn). Sinh bằng scripts/build-v793-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
`
  if (undo) {
    // Như V762: mã và chính sách chỉ tắt, không xoá (dòng lịch sử / kết quả engine đã ghi mã này vẫn tra được); khoá đang có vẫn tới hết giờ.
    return head + `DO $undo$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${q(CODE)} AND is_active) THEN RAISE EXCEPTION 'Gỡ V793: chưa có mã TT14 đang bật'; END IF;
  UPDATE public.auto_outcome_policies SET is_active = false, updated_at = now() WHERE error_code = ${q(CODE)} AND source = 'v793';
  UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = ${q(CODE)};
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = ${q(NAME)};
  END IF;
END $undo$;
COMMIT;
`
  }
  return head + `DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v793\\_%') THEN RAISE EXCEPTION 'V793 đã có trong sổ'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_tiktok_comment_box_not_found' AND public_code = 'TT07') THEN
    RAISE EXCEPTION 'V793: chưa có dữ liệu TikTok của V758';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${q(CODE)} OR public_code = ${q(PUBLIC)})
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = ${q(CODE)}) THEN
    RAISE EXCEPTION 'V793: mã TT14 đã có';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_outcome_policies' AND column_name = 'campaign_hold_minutes') THEN
    RAISE EXCEPTION 'V793: chưa có cột campaign_hold_minutes (V762)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail') THEN
    RAISE EXCEPTION 'V793: thiếu trạng thái campaign_detail_failed';
  END IF;
END $pre$;

INSERT INTO public.auto_error (error_type, error_name, error_desc, error_code, noti_running_process, noti_campaign, public_code, customer_title, customer_help,
  detail_status, counts_toward_limit, counts_toward_bad_target, error_class) VALUES
  ('engine', ${q(ERROR.name)}, ${q(ERROR.desc)}, ${q(CODE)}, ${q(TITLE)}, ${q(TITLE)}, ${q(PUBLIC)}, ${q(TITLE)}, NULL, 'thất bại', false, false, ${q(ERROR.cls)});

INSERT INTO public.auto_outcome_policies (error_code, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect, pace_mode, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect, description, source) VALUES
  (${q(CODE)}, (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1),
   ${q(POLICY.detail_mode)}, ${q(TITLE)}, ${q(`${TITLE} (${PUBLIC}).`)}, ${q(POLICY.quota_effect)}, ${q(POLICY.target_streak_effect)}, ${POLICY.streak_threshold},
   ${q(POLICY.target_effect)}, ${q(POLICY.remaining_steps)}, '{}'::text[], 'fixed_minutes', NULL, ${q(POLICY.run_effect)}, ${q(POLICY.pace_mode)},
   ${q(POLICY.campaign_effect)}, ${POLICY.campaign_hold_minutes}, 'none', 'none', ${q(POLICY.description)}, 'v793');

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.auto_error WHERE error_code = ${q(CODE)} AND public_code = ${q(PUBLIC)} AND is_active) <> 1
     OR (SELECT count(*) FROM public.auto_outcome_policies WHERE error_code = ${q(CODE)} AND source = 'v793' AND is_active
           AND detail_status_id IS NOT NULL AND campaign_effect = 'hold' AND campaign_hold_minutes = ${HOLD_MINUTES} AND streak_threshold = ${THRESHOLD}) <> 1 THEN
    RAISE EXCEPTION 'V793: hậu kiểm không khớp';
  END IF;
END $post$;
COMMIT;
`
}

const migration = sql(false)
const rollback = sql(true)
if (require.main === module) {
  for (const [name, text] of [[NAME, migration], [ROLLBACK_NAME, rollback]]) {
    const file = path.join(__dirname, '..', 'migrations', name + '.sql')
    if (process.argv.includes('--check')) assert.equal(fs.readFileSync(file, 'utf8'), text, name)
    else fs.writeFileSync(file, text)
  }
  console.log('V793 migration', md5(migration), 'rollback', md5(rollback), 'bytes', migration.length)
}
module.exports = { NAME, ROLLBACK_NAME, CODE, PUBLIC, TITLE, THRESHOLD, HOLD_MINUTES, POLICY, migration, rollback }
