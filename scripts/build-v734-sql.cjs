#!/usr/bin/env node
// V734: engine v2 Facebook, bản "[engine] fb_add_friend" (block 2856, bước kết bạn của workflow 323 "nhắn tin bạn bè" và 324 "nhắn tin theo UID"):
// mở trang cá nhân mà Facebook chuyển sang trang xác minh (/checkpoint/…) hoặc trang đăng nhập (/login) thì trả đúng mã trạng thái đăng nhập
// (FB04 / FB43) trước khi bấm gì, không còn FB22 "không thấy nút kết bạn" (câu 20205 của bộ kiểm lỗi, 08/12/2026; anh duyệt "Làm bản sửa").
//
// Đo trên production 24/11–02/12 (chỉ đọc; auto_engine_outcomes + vết bước nav_profile (block 2841, output.currentUrl) theo lượt):
//   - 939 lượt FB22, 328 lượt ở trang xác minh, cả 328 của một tài khoản / một chiến dịch, 29/11 09:20–10:52 VN; 611 lượt là trang cá nhân thật;
//   - 330 lượt FB22 của chiến dịch đó: pha after_send, not_delivered, data "hoàn thành", tài khoản vẫn "đã đăng nhập" nên nhận hết data;
//   - 02/12–08/12: 438 lượt FB22 / 19 tài khoản, 0 lượt ở trang xác minh hay đăng nhập (lỗi mới gặp một lần, sửa để phòng).
// Vì sao bản sửa câu 533 (bộ lập lịch đọc pageState) không bắt: block trả ok:false nên bước bị coi là lỗi và pageStateOf bỏ qua; dòng do
// logFacebookFriendMilestone dựng không có operationState, cộng dấu gửi mức 1 của bước 17 ⇒ placeRow ra after_send.
//
// Sửa (chỉ code block engine, như V607 / V658 / V690): thêm hàm loginPageState (đọc location.href; /checkpoint|challenge|two_step_verification|
// two_factor|recover|confirmemail/ → err_fb_checkpoint (FB04), /login → err_engine_fb_logged_out (FB43); trả actionResult chưa gửi, operationState
// not_committed), gọi ngay đầu nhánh engine (trước lượt chờ nút 5 giây) và lại ở nhánh không thấy nút (trang chuyển trong lúc chờ). Host nhận
// actionResult qua logExplicitActionResultStep → detailInputOutcome (pha before_send, mã trực tiếp, có từ 9.9.0). Chính sách FB04 / FB43 có sẵn
// (V559): data về hàng đợi, tài khoản checkpoint / chưa đăng nhập, dừng tài khoản ở lượt, không cộng chuỗi, không tính lượt, không ghi lịch sử.
// Data đã nhắn tin thành công ở bước trước trong cùng lượt thì report_v1 không trả về hàng đợi (no_requeue_after_delivery), không gửi trùng.
// Trang khác: code chạy y như cũ. Nhánh bản cũ (facebookFriendOutcomeVersion !== 1, có 18 dòng CRLF) không đổi; thay đúng byte.
// Bộ cũ (block 39) và sổ chép block giữ nguyên (như V598 / V607 / V658). Dòng danh mục bước 17 cập nhật reviewed_code_md5.
//
// Nguồn guard: scripts/fixtures/engine-v2-facebook/v734-live-20261208.json (đọc chỉ đọc production 08/12, có nguyên văn code block 2856).
// Phần code mới: scripts/engine-v2-facebook/v734-add-friend-login-page.fragment.js. Code block không ghi số migration (đổi số không đổi md5 code);
// kiểm lại sổ ngay trước khi apply. Chạy: node scripts/build-v734-sql.cjs (ghi migration + bản gỡ).
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v734-live-20261208.json'), 'utf8'))
const FRAGMENT = fs.readFileSync(path.join(ROOT, 'scripts/engine-v2-facebook/v734-add-friend-login-page.fragment.js'), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const NAME = 'migration_v734_engine_facebook_add_friend_login_page'
const ROLLBACK_NAME = 'rollback_v734_engine_facebook_add_friend_login_page'
const OLD_CODE = LIVE.blockCode
if (typeof OLD_CODE !== 'string') throw new Error('Fixture: thiếu blockCode')
const OLD_MD5 = md5(OLD_CODE)
if (OLD_MD5 !== LIVE.block.md5) throw new Error(`Fixture: blockCode (${OLD_MD5}) khác md5 block đọc 08/12 (${LIVE.block.md5})`)
if (OLD_MD5 !== 'e8712f551ee23df11353fca29c15525a') throw new Error('Fixture: block 2856 không phải bản đã kiểm 02/12 (e8712f55…)')
if (LIVE.block.id !== 2856 || LIVE.block.name !== '[engine] fb_add_friend') throw new Error('Fixture: block engine khác 2856')
if (LIVE.source.id !== 39 || LIVE.source.md5 !== OLD_MD5) throw new Error('Fixture: block bộ cũ 39 khác bản đã đọc')
if (LIVE.copy.engineBlockId !== LIVE.block.id || LIVE.copy.sourceBlockId !== LIVE.source.id) throw new Error('Fixture: sổ chép block khác 39 → 2856')
if (LIVE.steps.length !== 1) throw new Error('Fixture: block 2856 phải có đúng một dòng danh mục bước')
const STEP = LIVE.steps[0]
if (STEP.id !== 17 || STEP.commitLevel !== 1 || JSON.stringify(STEP.sendOps) !== '[]' || STEP.actionCode !== 'fb_add_friend'
  || STEP.resultMode !== 'action_result' || STEP.reviewedMd5 !== OLD_MD5) throw new Error('Fixture: dòng danh mục bước 17 khác bản đã đọc')
if (JSON.stringify(LIVE.workflowsUsing) !== '[323,324]') throw new Error('Fixture: block 2856 không chỉ workflow 323 / 324 dùng')
const CHECKPOINT_CODE = 'err_fb_checkpoint'
const LOGGED_OUT_CODE = 'err_engine_fb_logged_out'
for (const [code, publicCode, login] of [[CHECKPOINT_CODE, 'FB04', 'checkpoint'], [LOGGED_OUT_CODE, 'FB43', 'logged_out']]) {
  if (!LIVE.errors.some(e => e.errorCode === code && e.publicCode === publicCode && e.active)) throw new Error(`Fixture: thiếu mã ${code} (${publicCode})`)
  const policies = LIVE.policies.filter(p => p.errorCode === code && p.active)
  if (policies.length !== 1 || policies[0].targetEffect !== 'requeue' || policies[0].loginEffect !== login || policies[0].streak !== 'ignore'
    || policies[0].runEffect !== 'stop_account' || policies[0].actionCode || policies[0].campaignActionId) {
    throw new Error(`Fixture: chính sách của ${code} khác bản đã đọc (một dòng chung, về hàng đợi, ${login}, dừng tài khoản)`)
  }
  const resolved = LIVE.resolved[code]
  if (!resolved || resolved.target_effect !== 'requeue' || resolved.login_effect !== login || resolved.run_effect !== 'stop_account'
    || resolved.target_streak_effect !== 'ignore' || resolved.quota_effect !== 'no_count' || resolved.detail_mode !== 'suppress') {
    throw new Error(`Fixture: chính sách hiệu lực của ${code} cho fb_add_friend trước lúc gửi khác bản đã đọc`)
  }
}

const EDITS = [
  {
    why: 'khai hàm loginPageState sau hàm exists (trước khi dùng)',
    from: "`, xpath)\nlet stage = 'inspect'\n",
    to: "`, xpath)\n" + FRAGMENT + "let stage = 'inspect'\n"
  },
  {
    why: 'đầu nhánh engine: đọc trang trước lượt chờ nút 5 giây',
    from: "  if (signal.aborted) return cancelled()\n  const add = await helpers.element('fb_add_friend_button')\n",
    to: "  if (signal.aborted) return cancelled()\n  const atStart = await loginPageState()\n  if (atStart) return atStart\n"
      + "  const add = await helpers.element('fb_add_friend_button')\n"
  },
  {
    why: 'không thấy nút: đọc lại trang (Facebook chuyển trang trong lúc chờ) trước khi trả FB22',
    from: "  if (!await exists(add)) {\n    return { ok: false, clicked: false, outcome: 'unavailable',\n",
    to: "  if (!await exists(add)) {\n    const afterWait = await loginPageState()\n    if (afterWait) return afterWait\n"
      + "    return { ok: false, clicked: false, outcome: 'unavailable',\n"
  }
]

let code = OLD_CODE
for (const edit of EDITS) {
  const count = code.split(edit.from).length - 1
  if (count !== 1) throw new Error(`Sửa "${edit.why}": tìm thấy ${count} chỗ, cần đúng 1`)
  code = code.replace(edit.from, () => edit.to)
}
const NEW_CODE = code
const NEW_MD5 = md5(NEW_CODE)
// Nhánh bản cũ (có CRLF) phải giữ nguyên từng byte.
const LEGACY_END = OLD_CODE.indexOf('\nconst cancelled = ')
if (LEGACY_END < 0 || NEW_CODE.slice(0, LEGACY_END) !== OLD_CODE.slice(0, LEGACY_END)) throw new Error('Nhánh bản cũ của block bị đổi')
if ((NEW_CODE.match(/\r\n/g) || []).length !== (OLD_CODE.match(/\r\n/g) || []).length) throw new Error('Số dòng CRLF đổi')
const TAG = '$v734_add_friend$'
if (OLD_CODE.includes(TAG) || NEW_CODE.includes(TAG)) throw new Error('Code block chứa thẻ dollar-quote')
if (NEW_CODE.normalize('NFC') !== NEW_CODE) throw new Error('Code block mới có chữ không ở dạng NFC')
// Code block phải dựng được thành hàm async (đúng cách workflowEngine chạy block).
try {
  new Function('page', 'helpers', 'vars', 'input', 'signal', `return (async () => {\n${NEW_CODE}\n})`)
} catch (error) {
  throw new Error(`Code block mới không hợp lệ: ${error.message}`)
}

// Migration không chép nguyên code (nhánh bản cũ có CR, dễ hỏng khi gửi qua MCP / SQL Editor): thay từng đoạn bằng replace() trên code đang có
// trong DB, các đoạn chỉ có LF. Postgres replace() thay mọi chỗ; mỗi đoạn có đúng một chỗ nên giống String.replace. Gỡ = thay ngược theo thứ tự ngược.
const lit = text => {
  if (text.includes(TAG)) throw new Error('Đoạn sửa chứa thẻ dollar-quote')
  if (text.includes('\r')) throw new Error('Đoạn sửa có CR')
  return `${TAG}${text}${TAG}`
}
const replaceAllOnce = (text, from, to) => {
  const count = text.split(from).length - 1
  if (count !== 1) throw new Error(`Đoạn thay có ${count} chỗ, cần đúng 1`)
  return text.split(from).join(to)
}
let applyExpr = 'code'
let simulated = OLD_CODE
for (const edit of EDITS) { applyExpr = `replace(${applyExpr}, ${lit(edit.from)}, ${lit(edit.to)})`; simulated = replaceAllOnce(simulated, edit.from, edit.to) }
if (simulated !== NEW_CODE) throw new Error('Mô phỏng replace() không ra đúng code mới')
let revertExpr = 'code'
let reverted = NEW_CODE
for (const edit of [...EDITS].reverse()) { revertExpr = `replace(${revertExpr}, ${lit(edit.to)}, ${lit(edit.from)})`; reverted = replaceAllOnce(reverted, edit.to, edit.from) }
if (reverted !== OLD_CODE) throw new Error('Mô phỏng gỡ không ra đúng code cũ')
const applySql = applyExpr
const revertSql = revertExpr

const BLOCK = LIVE.block
const SOURCE = LIVE.source
const sqlText = value => `'${String(value).replace(/'/g, "''")}'`
const codesGuard = `SELECT count(*) INTO v_n FROM public.auto_error WHERE error_code IN ('${CHECKPOINT_CODE}', '${LOGGED_OUT_CODE}') AND is_active AND NOT is_delete;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V734: mã ${CHECKPOINT_CODE} / ${LOGGED_OUT_CODE} chưa có hoặc đang tắt trong auto_error (cần V559)'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE error_code IN ('${CHECKPOINT_CODE}', '${LOGGED_OUT_CODE}') AND is_active
     AND action_code IS NULL AND campaign_action_id IS NULL AND target_effect = 'requeue' AND run_effect = 'stop_account';
  IF v_n <> 2 THEN RAISE EXCEPTION 'V734: chính sách chung (về hàng đợi, dừng tài khoản) của ${CHECKPOINT_CODE} / ${LOGGED_OUT_CODE} khác bản đã đọc'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE error_code IN ('${CHECKPOINT_CODE}', '${LOGGED_OUT_CODE}') AND is_active
     AND (action_code IS NOT NULL OR campaign_action_id IS NOT NULL);
  IF v_n <> 0 THEN RAISE EXCEPTION 'V734: có % chính sách riêng theo thao tác cho ${CHECKPOINT_CODE} / ${LOGGED_OUT_CODE} (bản đọc không có), đọc lại', v_n; END IF;`

const migration = `-- V734: engine v2 Facebook, bản "[engine] fb_add_friend" (block ${BLOCK.id}, bước kết bạn của workflow 323 / 324): mở trang cá nhân mà Facebook
-- chuyển sang trang xác minh (/checkpoint/…) thì trả err_fb_checkpoint (FB04), trang đăng nhập (/login) thì err_engine_fb_logged_out (FB43) trước khi
-- bấm gì, thay cho FB22 "không thấy nút kết bạn" (câu 20205 của bộ kiểm lỗi, 08/12/2026; Q6). Chính sách FB04 / FB43 có sẵn (V559): data chưa gửi về
-- hàng đợi, tài khoản đổi trạng thái đăng nhập, dừng tài khoản ở lượt, không cộng chuỗi. Chỉ sửa code block engine và md5 đã duyệt của bước ${STEP.id};
-- bộ cũ (block ${SOURCE.id}) và sổ chép block không đổi.
-- SINH TỪ scripts/build-v734-sql.cjs (nguồn guard: scripts/fixtures/engine-v2-facebook/v734-live-20261208.json), không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Desktop đọc code block mỗi lượt. Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v734_%') THEN
      RAISE EXCEPTION 'V734 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.auto_engine_block_copies') IS NULL OR to_regclass('public.auto_engine_block_steps') IS NULL THEN
    RAISE EXCEPTION 'V734 cần V556–V560 (sổ chép block, danh mục bước)';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
   WHERE b.id = ${BLOCK.id} AND b.name = ${sqlText(BLOCK.name)} AND c.source_block_id = ${SOURCE.id} AND md5(b.code) = '${OLD_MD5}';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V734: block ${BLOCK.id} không còn đúng bản production (md5 ${OLD_MD5}), đọc lại và sinh lại'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V734: block ${BLOCK.id} có % dòng danh mục bước (bản đọc có 1), đọc lại', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${OLD_MD5}') THEN
    RAISE EXCEPTION 'V734: dòng danh mục bước ${STEP.id} của block ${BLOCK.id} khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${SOURCE.id} AND md5(code) = '${SOURCE.md5}') THEN
    RAISE EXCEPTION 'V734: block bộ cũ ${SOURCE.id} khác bản đã đọc';
  END IF;
  ${codesGuard}
END $pre$;

UPDATE public.auto_blocks SET code = ${applySql}, updated_at = now()
 WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}';

UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${OLD_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V734 postflight: code block ${BLOCK.id} không phải bản mới (md5 ${NEW_MD5})';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V734 postflight: danh mục bước của block ${BLOCK.id} chưa theo md5 mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${SOURCE.id} AND md5(code) = '${SOURCE.md5}') THEN
    RAISE EXCEPTION 'V734 postflight: block bộ cũ ${SOURCE.id} đã đổi (V734 không được đụng bộ cũ)';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V734: trả bản "[engine] fb_add_friend" (block ${BLOCK.id}) và md5 đã duyệt của bước ${STEP.id} về bản trước V734 (md5 ${OLD_MD5}). Chỉ
-- chạy khi block đang đúng bản V734 (đã ai sửa sau V734 thì dừng, không ghi đè). Bộ cũ không đổi. SINH TỪ scripts/build-v734-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V734: block ${BLOCK.id} không phải bản V734 (md5 ${NEW_MD5}), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = ${revertSql}, updated_at = now()
 WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}';

UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${OLD_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${OLD_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V734 postflight: block ${BLOCK.id} chưa về bản trước V734';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${OLD_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V734 postflight: danh mục bước của block ${BLOCK.id} chưa về md5 cũ';
  END IF;
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, LIVE, EDITS, OLD_CODE, NEW_CODE, OLD_MD5, NEW_MD5, CHECKPOINT_CODE, LOGGED_OUT_CODE, migration, rollback }
if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`V734: block ${BLOCK.id} ${OLD_MD5} → ${NEW_MD5}; migration ${md5(migration)}, rollback ${md5(rollback)}`)
}
