#!/usr/bin/env node
// Sinh migration V737 (anh chốt 08/12/2026 qua hộp chọn, tìm ra khi xử lý câu 42392 của hộp thư lỗi; docs/ENGINE_V2_FACEBOOK_UPLOAD_WHILE_POSTING_V737.md):
// đăng nhóm ra FB56 "Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm" (V685). Bài chính đã đóng, không đăng lại, nhưng mã thuộc
// lớp transient nên kết quả ghi "chưa giao" (not_delivered) và các nhóm chia sẻ kèm về hàng đợi rồi được đăng lại (21 ngày tới 08/12: 5 bài, 14 nhóm,
// 10 nhóm đã đăng lại; nếu bài FB56 đã lên thì là bài trùng). FB30 "Chưa xác nhận được bài đã đăng" cùng nghĩa mà thuộc lớp unknown_delivery.
//   * FB56 sang lớp unknown_delivery (như FB30): report_v1 ghi "không rõ đã giao" ⇒ nhóm chia sẻ kèm đóng UNK01, không đăng lại (closeFacebookEngineShareRuns,
//     có từ 9.9.0). Chính sách bài chính giữ nguyên (dòng 537 khai đủ mọi trường mà dòng lớp transient / unknown_delivery khác nhau); dòng tiến trình
//     bài chính đổi ❌ thành ⚠️ như FB30.
//   * Một dòng chính sách UNK01 × fb_post_group chỉ đặt câu lịch sử: "Chưa xác nhận được bài đã lên nhóm này, không đăng lại để tránh trùng" (anh chọn câu
//     mới thay câu chung "Không xác nhận được tin đã tới…"). 7 ngày tới 08/12 mọi UNK01 của Đăng bài đều là nhóm chia sẻ kèm (53 dòng).
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), không đụng block nào (độc lập V736), không cần phát hành app.
//   node scripts/build-v737-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v737-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v737_engine_facebook_upload_while_posting_unknown'
const ROLLBACK_NAME = 'rollback_v737_engine_facebook_upload_while_posting_unknown'
const SOURCE = 'v737'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v737-live-20261208.json'), 'utf8'))

const ACTION = 'fb_post_group'
const CAMPAIGN_ACTION = 'facebook_group_post'
const FB56 = { code: 'err_fb_group_post_upload_failed_while_posting', pub: 'FB56', oldClass: 'transient', newClass: 'unknown_delivery',
  title: 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm' }
const FB30 = { code: 'err_fb_post_not_confirmed', pub: 'FB30', cls: 'unknown_delivery' }
const UNK01 = { code: 'err_engine_unknown_delivery', pub: 'UNK01', cls: 'unknown_delivery', title: 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng' }
const SHARE_LOG = 'Chưa xác nhận được bài đã lên nhóm này, không đăng lại để tránh trùng'
const PHASES = ['before_send', 'in_flight', 'after_send']
// Trạng thái kết quả gửi lên: không có, 21 "thất bại", 22 "lỗi".
const STATUSES = [null, 21, 22]
const KEYS = PHASES.flatMap(phase => STATUSES.map(st => ({ phase, st, key: `${phase}|${st === null ? 'null' : st}` })))
// Thao tác khác của Facebook / Zalo có thể ra UNK01: dòng chính sách mới không được áp cho chúng.
const OTHER_UNK_ACTIONS = [['fb_comment', 'facebook_group_post'], ['fb_post_page', 'facebook_page_post'], ['fb_post_my_profile', 'facebook_timeline_post'],
  ['fb_message_page_inbox_customer', 'facebook_page_to_message'], ['fb_message_stranger', 'facebook_message_uid'], ['zalo_message_stranger', 'zalo_message_phone']]

// ------------------------------------------------------------------ kiểm bản chụp production (đọc 08/12/2026)
const err = code => {
  const e = LIVE.errors.find(x => x.error_code === code)
  if (!e) throw new Error(`Fixture thiếu mã ${code}`)
  return e
}
const e56 = err(FB56.code)
if (e56.public_code !== FB56.pub || e56.error_class !== FB56.oldClass || e56.customer_title !== FB56.title || !e56.is_active || e56.is_delete) {
  throw new Error('Fixture mã FB56 lệch')
}
const eUnk = err(UNK01.code)
if (eUnk.public_code !== UNK01.pub || eUnk.error_class !== UNK01.cls || eUnk.customer_title !== UNK01.title || !eUnk.is_active || eUnk.is_delete) {
  throw new Error('Fixture mã UNK01 lệch')
}
if (err(FB30.code).error_class !== FB30.cls) throw new Error('Fixture: FB30 không thuộc lớp unknown_delivery')
if (LIVE.ledgerV737 !== 0 || LIVE.v737Source !== 0) throw new Error('Fixture: production đã có V737')
const active = LIVE.policies.filter(p => p.is_active && !p.is_delete)
const fb56Policies = active.filter(p => p.error_code === FB56.code)
if (fb56Policies.length !== 1 || fb56Policies[0].action_code !== ACTION || fb56Policies[0].campaign_action_id || fb56Policies[0].runtime_target
  || fb56Policies[0].status_id) throw new Error('Fixture: FB56 phải có đúng một dòng chính sách (đăng nhóm)')
// Dòng mã FB56 khai đủ mọi trường mà hai dòng lớp khác nhau ⇒ đổi lớp không đổi chính sách gộp của bài chính.
const classRow = cls => {
  const rows = active.filter(p => !p.error_code && p.error_class === cls && !p.action_code && !p.campaign_action_id && !p.runtime_target && !p.status_id)
  if (rows.length !== 1) throw new Error(`Fixture: lớp ${cls} phải có đúng một dòng chính sách chung`)
  return rows[0]
}
const POLICY_FIELDS = ['detail_mode', 'detail_status_id', 'sub_status_id', 'log_template', 'campaign_note_template', 'quota_effect', 'target_streak_effect',
  'streak_threshold', 'target_effect', 'requeue_after_minutes', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'lock_minutes', 'lock_days', 'lock_time',
  'run_effect', 'pace_mode', 'pace_seconds', 'campaign_effect', 'campaign_hold_minutes', 'account_effect', 'login_effect', 'streak_after_delivery']
const oldCls = classRow(FB56.oldClass)
const newCls = classRow(FB56.newClass)
for (const f of POLICY_FIELDS) {
  if (JSON.stringify(oldCls[f] ?? null) !== JSON.stringify(newCls[f] ?? null) && fb56Policies[0][f] == null) {
    throw new Error(`Fixture: dòng chính sách FB56 không khai ${f} mà hai lớp khác nhau ⇒ đổi lớp đổi chính sách bài chính`)
  }
}
if (active.some(p => p.error_code === UNK01.code && p.action_code === ACTION)) throw new Error('Fixture: đã có chính sách UNK01 riêng cho đăng nhóm')
if (active.some(p => !p.error_code && p.error_class === FB56.newClass && (p.action_code === ACTION || p.campaign_action_id === CAMPAIGN_ACTION))) {
  throw new Error('Fixture: đã có dòng lớp unknown_delivery riêng cho đăng nhóm')
}
// Chính sách gộp hôm nay: bài chính FB56 data đóng, tính lượt, cộng chuỗi; nhóm chia sẻ UNK01 đóng, câu chung, tính lượt khi không rõ.
const RES56 = {}
const RESUNK = {}
for (const { key } of KEYS) {
  const r = LIVE.resolvedFb56[key]
  if (!r || r.error_class !== FB56.oldClass || r.target_effect !== 'complete' || r.quota_effect !== 'count' || r.target_streak_effect !== 'increment'
    || r.campaign_effect !== 'none' || r.log_template !== '{message}') throw new Error(`Fixture chính sách gộp FB56 (${key}) lệch`)
  const { policy_ids: _a, error_class: _b, ...rest } = r
  RES56[key] = rest
  const u = LIVE.resolvedUnk[key]
  if (!u || u.error_class !== UNK01.cls || u.target_effect !== 'complete' || u.quota_effect !== 'count_if_committed' || u.log_template !== undefined
    || u.target_streak_effect !== 'ignore') throw new Error(`Fixture chính sách gộp UNK01 đăng nhóm (${key}) lệch`)
  const { policy_ids: _c, ...restU } = u
  RESUNK[key] = restU
}
const sign = LIVE.signFb56
if (!sign || JSON.stringify(sign.actions) !== JSON.stringify([ACTION]) || sign.source !== 'message') throw new Error('Fixture: dấu hiệu FB56 phải chỉ cho đăng nhóm')
if (LIVE.rulesFb56) throw new Error('Fixture: FB56 không được có luật tín hiệu (chỉ ra qua dấu hiệu của đăng nhóm)')

// ------------------------------------------------------------------ SQL
const POLICY = { error_code: UNK01.code, action_code: ACTION, log_template: SHARE_LOG, source: SOURCE,
  description: '[anh chốt 08/12/2026] UNK01 đăng nhóm (nhóm chia sẻ kèm đóng "không rõ đã đăng" khi bài chính ra FB30 / FB56): câu lịch sử nói về bài, không nói "tin". Mọi trường khác như UNK01 chung.' }
const CHANGES_SQL = `UPDATE public.auto_error SET error_class = ${lit(FB56.newClass)}, updated_at = now()
 WHERE error_code = ${lit(FB56.code)} AND error_class = ${lit(FB56.oldClass)};

INSERT INTO public.auto_outcome_policies (error_code, action_code, log_template, description, source) VALUES
  (${lit(POLICY.error_code)}, ${lit(POLICY.action_code)}, ${lit(POLICY.log_template)}, ${lit(POLICY.description)}, ${lit(POLICY.source)});
`
const REVERT_SQL = `UPDATE public.auto_error SET error_class = ${lit(FB56.oldClass)}, updated_at = now()
 WHERE error_code = ${lit(FB56.code)} AND error_class = ${lit(FB56.newClass)};
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
`

const resolveSql = (code, st, phase, action = ACTION, campaignAction = CAMPAIGN_ACTION) =>
  `public.aka_agent_engine_resolve_policy(${lit(code)}, ${st === null ? 'NULL::bigint' : st}, ${lit(action)}, ${lit(campaignAction)}, 'desktop', ${lit(phase)})`
// FB56: mọi trường trừ error_class như bản đã đọc; error_class theo bản trước / sau.
const fb56Guard = (label, cls) => KEYS.map(({ phase, st, key }) => `
  IF (${resolveSql(FB56.code, st, phase)} - 'policy_ids' - 'revisions' - 'error_class') IS DISTINCT FROM ${lit(JSON.stringify(RES56[key]))}::jsonb
     OR ${resolveSql(FB56.code, st, phase)}->>'error_class' IS DISTINCT FROM ${lit(cls)} THEN
    RAISE EXCEPTION '${label}: chính sách gộp FB56 ở đăng nhóm (${key}) ra %', ${resolveSql(FB56.code, st, phase)};
  END IF;`).join('')
// UNK01 đăng nhóm: mọi trường trừ log_template như bản đã đọc; log_template theo bản trước (không có) / sau (câu mới).
const unkGuard = (label, logTemplate) => KEYS.map(({ phase, st, key }) => `
  IF (${resolveSql(UNK01.code, st, phase)} - 'policy_ids' - 'revisions' - 'log_template') IS DISTINCT FROM ${lit(JSON.stringify(RESUNK[key]))}::jsonb
     OR ${resolveSql(UNK01.code, st, phase)}->>'log_template' IS DISTINCT FROM ${lit(logTemplate)} THEN
    RAISE EXCEPTION '${label}: chính sách gộp UNK01 ở đăng nhóm (${key}) ra %', ${resolveSql(UNK01.code, st, phase)};
  END IF;`).join('')

const migration = `-- ${NAME}: đăng nhóm ra FB56 "${FB56.title}" thì nhóm chia sẻ kèm đóng "không rõ đã đăng" như FB30, không về
-- hàng đợi đăng lại (anh chốt 08/12/2026; docs/ENGINE_V2_FACEBOOK_UPLOAD_WHILE_POSTING_V737.md). Sinh bằng scripts/build-v737-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v737-live-20261208.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST), không đụng block.
--   * Mã FB56 sang lớp ${FB56.newClass} (như FB30): kết quả bài chính ghi "không rõ đã giao" ⇒ Desktop đóng nhóm chia sẻ kèm UNK01 (không đăng lại,
--     tính lượt như mọi nhóm chia sẻ không rõ). Chính sách bài chính không đổi (data đóng, tính lượt, cộng chuỗi); dòng tiến trình ❌ thành ⚠️.
--   * Một dòng chính sách UNK01 × ${ACTION} chỉ đặt câu lịch sử: "${SHARE_LOG}".
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v737_%') THEN
      RAISE EXCEPTION 'V737: sổ migration đã có migration_v737_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB56.code)} AND public_code = ${lit(FB56.pub)} AND error_class = ${lit(FB56.oldClass)}
                   AND customer_title = ${lit(FB56.title)} AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V737: mã FB56 khác bản đã đọc (lớp ${FB56.oldClass})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(UNK01.code)} AND public_code = ${lit(UNK01.pub)} AND error_class = ${lit(UNK01.cls)}
                   AND customer_title = ${lit(UNK01.title)} AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V737: mã UNK01 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)}
                OR (error_code = ${lit(UNK01.code)} AND action_code = ${lit(ACTION)} AND is_active AND NOT is_delete)) THEN
    RAISE EXCEPTION 'V737: đã có chính sách nguồn ${SOURCE} hoặc chính sách UNK01 riêng cho đăng nhóm';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE is_active AND NOT is_delete AND error_code = ${lit(FB56.code)}
                AND (action_code IS DISTINCT FROM ${lit(ACTION)} OR campaign_action_id IS NOT NULL OR runtime_target IS NOT NULL OR status_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'V737: FB56 có chính sách ngoài dòng đăng nhóm đã đọc';
  END IF;${fb56Guard('V737', FB56.oldClass)}${unkGuard('V737', null)}
END $pre$;

${CHANGES_SQL}
DO $post$
DECLARE v_id bigint; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB56.code)} AND error_class = ${lit(FB56.newClass)}) THEN
    RAISE EXCEPTION 'V737 postflight: mã FB56 chưa sang lớp ${FB56.newClass}';
  END IF;
  SELECT count(*), max(id) INTO v_n, v_id FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V737 postflight: % dòng chính sách mới', v_n; END IF;${fb56Guard('V737 postflight', FB56.newClass)}${unkGuard('V737 postflight', SHARE_LOG)}${OTHER_UNK_ACTIONS.map(([a, ca]) => `
  IF (${resolveSql(UNK01.code, null, 'in_flight', a, ca)}->'policy_ids') @> to_jsonb(v_id) THEN
    RAISE EXCEPTION 'V737 postflight: dòng chính sách mới áp nhầm cho ${a}';
  END IF;`).join('')}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả mã FB56 về lớp ${FB56.oldClass}; tắt dòng chính sách nguồn ${SOURCE} (không xoá). Sinh bằng scripts/build-v737-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB56.code)} AND error_class = ${lit(FB56.newClass)}) THEN
    RAISE EXCEPTION 'Gỡ V737: mã FB56 không ở lớp ${FB56.newClass} (V737 chưa apply hoặc đã có người sửa)';
  END IF;
END $pre$;

${REVERT_SQL}
DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V737: dòng chính sách nguồn ${SOURCE} còn bật';
  END IF;${fb56Guard('Gỡ V737', FB56.oldClass)}${unkGuard('Gỡ V737', null)}
END $post$;

COMMIT;
`

if (require.main === module) {
  const files = [[path.join(ROOT, 'migrations', `${NAME}.sql`), migration], [path.join(ROOT, 'migrations', `${ROLLBACK_NAME}.sql`), rollback]]
  if (process.argv.includes('--check')) {
    let bad = 0
    for (const [file, text] of files) {
      const ok = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text
      if (!ok) bad++
      console.log(`${ok ? 'OK ' : 'LỆCH'} ${path.relative(ROOT, file)}`)
    }
    process.exit(bad ? 1 : 0)
  }
  for (const [file, text] of files) {
    fs.writeFileSync(file, text)
    console.log(`${path.relative(ROOT, file)} md5 ${md5(text)} (${Buffer.byteLength(text)} byte)`)
  }
}

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, CAMPAIGN_ACTION, FB56, FB30, UNK01, SHARE_LOG, PHASES, STATUSES, KEYS, OTHER_UNK_ACTIONS, LIVE,
  RES56, RESUNK, CHANGES_SQL, REVERT_SQL, migration, rollback }
