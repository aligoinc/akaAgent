#!/usr/bin/env node
// Sinh migration V761 + bản gỡ: job dọn mỗi phút của engine v2 (public.aka_agent_engine_close_stale_v1) trả về "chờ xử lý" chiến dịch
// "đang chạy" không còn ai giữ, và câu tìm lượt mồ côi (V576) không đọc trọn bảng lượt nữa. docs/ENGINE_V2_ORPHAN_CAMPAIGN_V761.md.
//
// (1) Chiến dịch mồ côi. Mỗi tài khoản (mỗi làn) một dòng auto_engine_leases. Nơi chạy mất mạng giữa lượt của chiến dịch A nên
// release_v1 không tới DB; lease hết hạn sau 180 giây, job chỉ trả A về "chờ xử lý" khi lease quá hạn thêm engine.stale_target_minutes (10)
// phút. Trong khoảng đó chiến dịch B cùng tài khoản nhận lượt thì claim ghi đè dòng lease của A: không bước nào trả A nữa, A nằm "đang chạy"
// mãi, qua 00:00 cổng bảo trì đầu ngày đếm A nên mọi chiến dịch của nhân viên đứng (74447 và 69406, 11/12/2026). Claim bị chặn quyền ứng dụng
// giữa lượt cũng xoá lease mà để lại chiến dịch như vậy.
// Dấu hiệu chiến dịch do engine đặt "đang chạy", không phải bộ cũ: lần ghi cuối của dòng chiến dịch (updated_at) không muộn hơn lúc kết thúc
// một lượt engine của chính chiến dịch đó. Bộ cũ nhận chiến dịch luôn ghi updated_at (aka_agent_claim_campaign_runtime_checked), nên lượt bộ
// cũ đang chạy có updated_at muộn hơn mọi lượt engine. Đo chỉ đọc 12/12/2026: 373/374 chiến dịch engine đang chạy có dấu hiệu này.
// Không sửa hàm nhận lượt: hàm đó rất nóng, B đang giữ tài khoản nên trả A sớm hơn cũng chưa chạy được, và sửa ở đó không phủ đường xoá lease.
//
// (2) Câu tìm lượt mồ côi dùng EXISTS tự nối: planner chọn Hash Semi Join đọc trọn auto_engine_target_runs (3,86 triệu dòng, 30 ngày) mỗi khi
// có một lượt mở quá 2 phút chưa ghi dấu. 08:00–09:10 VN 12/12 job mất 15–98 giây ở 18 phút, sát trần 120 giây: quá trần là cả lượt dọn bị huỷ,
// kể cả phần (1). Viết thành câu con có LIMIT 1 thì mỗi lượt chỉ đọc 15 phút theo chỉ mục started_at; cùng kết quả.
//
// Nguồn: định nghĩa production đọc chỉ đọc 12/12/2026 (scripts/fixtures/engine-orphan-campaign-v761/live-20261212.json = bản sau V681).
// Chạy: node scripts/build-v761-sql.cjs [--check]
// Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-orphan-campaign-v761-smoke.cjs
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const VERSION = 'v761'
const LABEL = VERSION.toUpperCase()
const BASE = `${VERSION}_engine_orphan_running_campaign`
const NAME = `migration_${BASE}`
const ROLLBACK_NAME = `rollback_${BASE}`
const SIG = 'public.aka_agent_engine_close_stale_v1(integer)'
/** Lượt data dài nhất đo 2 ngày: 44 phút (lô chia sẻ); lượt dài nhiều giờ là lượt theo lịch (newsfeed), tìm theo chiến dịch. */
const RUN_LOOKBACK = '2 hours'
const RUN_LOOKAHEAD = '10 minutes'

const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-orphan-campaign-v761/live-20261212.json'), 'utf8'))
const live = LIVE.functions[SIG]
const OLD = live.definition
if (md5(OLD) !== live.md5) throw new Error('định nghĩa production đã lưu không khớp md5')
// Bản production phải đúng bản V681 sinh ra (không ai sửa tay trên DB từ 27/11).
if (require('./build-v681-sql.cjs').defs.close_stale !== OLD) throw new Error('close_stale production khác bản V681 sinh ra')

function patch(text, from, to, label) {
  if (text.split(from).length !== 2) throw new Error(`${label}: cần đúng một chỗ khớp, có ${text.split(from).length - 1}`)
  return text.replace(from, () => to)
}

const DECLARE_FROM = `  v_released integer := 0;
  v_lease record;
`
const DECLARE_TO = `  v_released integer := 0;
  v_lease record;
  v_recovered integer := 0;
  v_camp record;
  v_engine boolean;
`

const ORPHAN_FROM = `       AND EXISTS (SELECT 1 FROM public.auto_engine_target_runs n
                    WHERE n.account_id = tr.account_id AND n.lease_token = tr.lease_token
                      AND n.started_at >= tr.started_at + interval '3 seconds' AND n.started_at <= tr.started_at + interval '15 minutes'
                      AND n.completed_at IS NOT NULL AND n.close_reason = 'reported')
`
const ORPHAN_TO = `       -- ${LABEL}: câu con có LIMIT 1, không phải EXISTS: EXISTS bị đổi thành nối băm đọc trọn bảng lượt (3,9 triệu dòng, tới 98 giây, trần của job
       -- 120 giây) mỗi khi có một lượt mở quá 2 phút chưa ghi dấu. Câu con chỉ đọc 15 phút theo chỉ mục started_at cho từng lượt đang mở.
       AND (SELECT true FROM public.auto_engine_target_runs n
             WHERE n.account_id = tr.account_id AND n.lease_token = tr.lease_token
               AND n.started_at >= tr.started_at + interval '3 seconds' AND n.started_at <= tr.started_at + interval '15 minutes'
               AND n.completed_at IS NOT NULL AND n.close_reason = 'reported'
             ORDER BY n.started_at LIMIT 1)
`

const RETURN_FROM = `  RETURN jsonb_build_object('closedTargets', v_closed, 'releasedLeases', v_released, 'orphanTargets', v_orphans, 'finalizedTargets', v_final);
`
const RETURN_TO = `
  -- ${LABEL}: chiến dịch mồ côi. Nơi chạy mất mạng giữa lượt của chiến dịch A, lease của A hết hạn rồi bị chiến dịch khác cùng tài khoản ghi đè trước
  -- khi vòng trên kịp dọn (mỗi tài khoản, mỗi làn một dòng lease), hoặc claim bị chặn quyền ứng dụng giữa lượt xoá lease: không bước nào trả A
  -- về "chờ xử lý", bộ lập lịch không lấy A nữa, và qua 00:00 cổng bảo trì đầu ngày đếm A nên mọi chiến dịch của nhân viên đứng.
  -- A mồ côi khi: "đang chạy", chưa xoá, không token bộ cũ, không lease ở làn nào, không lượt engine còn mở, lần ghi cuối quá
  -- engine.stale_target_minutes phút (bằng thời gian vòng trên chờ một lease hết hạn). Chỉ đổi trạng thái chiến dịch: data dở đã do hai vòng đầu
  -- đóng. Đặt cuối hàm để giữ khoá ngắn nhất và thấy các lượt vừa đóng ở trên.
  FOR v_camp IN
    SELECT c.id, c.account_id, c.updated_at FROM public.auto_campaigns c
     WHERE c.status = 'đang chạy' AND coalesce(c.is_delete, false) = false
       AND c.runtime_claim_token IS NULL AND c.runtime_unit_token IS NULL
       AND c.action_id IS DISTINCT FROM 'sms_send' AND c.action_id IS DISTINCT FROM 'voice_call'
       AND c.updated_at < v_now - v_stale
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases l WHERE l.campaign_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM public.auto_engine_target_runs tr WHERE tr.campaign_id = c.id AND tr.completed_at IS NULL)
     ORDER BY c.updated_at DESC LIMIT greatest(1, p_limit)
  LOOP
    -- Không phải lượt bộ cũ: bộ cũ nhận chiến dịch luôn ghi updated_at (kể cả bản không ghi token), nên lần ghi cuối của dòng chiến dịch không
    -- muộn hơn lúc kết thúc một lượt engine của chính nó nghĩa là engine là bên đặt "đang chạy" sau cùng. Lượt theo lịch (newsfeed, dài nhiều
    -- giờ) tìm theo chiến dịch; lượt data tìm quanh lần ghi cuối theo chỉ mục started_at, từ gần nhất.
    v_engine := EXISTS (SELECT 1 FROM public.auto_engine_target_runs s
                         WHERE s.campaign_id = v_camp.id AND s.slot_at IS NOT NULL AND s.completed_at >= v_camp.updated_at);
    IF NOT v_engine THEN
      v_engine := (SELECT true FROM public.auto_engine_target_runs d
                    WHERE d.campaign_id = v_camp.id AND d.completed_at >= v_camp.updated_at
                      AND d.started_at >= v_camp.updated_at - interval '${RUN_LOOKBACK}' AND d.started_at <= v_camp.updated_at + interval '${RUN_LOOKAHEAD}'
                    ORDER BY d.started_at DESC LIMIT 1);
    END IF;
    CONTINUE WHEN v_engine IS NOT TRUE;
    -- Mỗi chiến dịch một khối riêng: lỗi ở một chiến dịch (trigger) không huỷ phần dọn ở trên.
    BEGIN
      -- Khoá dòng chiến dịch không chờ (claim khoá chiến dịch → tài khoản → lease; job đang giữ khoá lease / tài khoản của các vòng trên). Đang bị
      -- giữ thì để lần chạy sau. Giữ được khoá rồi thì không claim nào của chiến dịch này còn dở, nên câu cập nhật (chụp dữ liệu mới) kiểm lại đủ
      -- điều kiện là chắc. Còn data "đang chạy" thì có bên khác đang giữ: không đụng.
      PERFORM 1 FROM public.auto_campaigns WHERE id = v_camp.id FOR NO KEY UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
      UPDATE public.auto_campaigns c SET status = 'chờ xử lý', updated_at = v_now
       WHERE c.id = v_camp.id AND c.status = 'đang chạy' AND coalesce(c.is_delete, false) = false
         AND c.runtime_claim_token IS NULL AND c.runtime_unit_token IS NULL AND c.updated_at = v_camp.updated_at
         AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases l WHERE l.campaign_id = c.id)
         AND NOT EXISTS (SELECT 1 FROM public.auto_engine_target_runs tr WHERE tr.campaign_id = c.id AND tr.completed_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_input_data i
                          WHERE i.campaign_id = c.id AND i.status = 'đang chạy' AND coalesce(i.is_delete, false) = false);
      IF FOUND THEN
        INSERT INTO public.auto_engine_target_events (campaign_id, kind, message, data)
        VALUES (v_camp.id, 'note', 'Chiến dịch "đang chạy" không còn lượt nào giữ; trả về "chờ xử lý"',
                jsonb_build_object('via', 'orphan_campaign', 'accountId', v_camp.account_id, 'lastWriteAt', v_camp.updated_at));
        v_recovered := v_recovered + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'close_stale: không trả được chiến dịch mồ côi % về "chờ xử lý": %', v_camp.id, SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('closedTargets', v_closed, 'releasedLeases', v_released, 'orphanTargets', v_orphans, 'finalizedTargets', v_final,
    'recoveredCampaigns', v_recovered);
`

let NEW = patch(OLD, DECLARE_FROM, DECLARE_TO, 'DECLARE')
NEW = patch(NEW, ORPHAN_FROM, ORPHAN_TO, 'câu lượt mồ côi')
NEW = patch(NEW, RETURN_FROM, RETURN_TO, 'RETURN')
const OLD_MD5 = md5(OLD)
const NEW_MD5 = md5(NEW)

const guard = (tag, expected, message) => `DO $${tag}$
DECLARE
  v_oid oid := to_regprocedure('${SIG}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${message} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(x.proowner) AS owner, x.prosecdef, x.provolatile, x.proconfig, x.proacl::text AS acl INTO p FROM pg_catalog.pg_proc x WHERE x.oid = v_oid;
  IF p.owner IS DISTINCT FROM '${live.owner}' OR p.prosecdef IS NOT TRUE OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '${live.acl}' THEN
    RAISE EXCEPTION '${LABEL}: chủ / quyền / cấu hình của hàm khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $${tag}$;`

const migration = `-- ${LABEL} (12/12/2026): job dọn mỗi phút của engine v2. SINH TỪ scripts/build-v761-sql.cjs, không sửa tay. docs/ENGINE_V2_ORPHAN_CAMPAIGN_V761.md
-- (1) Trả về "chờ xử lý" chiến dịch engine "đang chạy" không còn ai giữ (lease bị chiến dịch khác cùng tài khoản ghi đè lúc nơi chạy mất mạng):
--     trước đây chiến dịch đó nằm mãi, qua 00:00 làm cổng bảo trì đầu ngày đóng với cả nhân viên.
-- (2) Câu tìm lượt mồ côi (V576) không đọc trọn bảng auto_engine_target_runs: job từ 15–98 giây (trần 120 giây) về dưới 1 giây. Cùng kết quả.
-- Chỉ thay thân ${SIG}; không thêm bảng, thiết lập, chỉ mục; quyền và chủ giữ nguyên.
-- md5 pg_get_functiondef ${OLD_MD5} → ${NEW_MD5}. Gỡ: ${ROLLBACK_NAME}.sql.
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_${VERSION}\\_%') THEN
      RAISE EXCEPTION '${LABEL} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
${guard('pre', OLD_MD5, `${LABEL}: thân close_stale khác bản production đã đọc 12/12/2026 (sau V681), dừng`)}

${NEW};

${guard('post', NEW_MD5, `${LABEL}: thân mới không như bản sinh`)}
COMMIT;
`

const rollback = `-- Gỡ ${LABEL}: trả ${SIG} về bản đọc 12/12/2026 (sau V681, md5 ${OLD_MD5}).
-- SINH TỪ scripts/build-v761-sql.cjs, không sửa tay. Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
${guard('pre', NEW_MD5, `Thân close_stale không phải bản ${LABEL}, dừng`)}

${OLD};

${guard('post', OLD_MD5, 'Thân sau khi gỡ không như bản đã đọc')}
COMMIT;
`

if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) { console.error(`${file} khác bản sinh`); process.exit(1) }
    }
    console.log('hai file đúng bản sinh')
  } else {
    for (const [file, text] of files) { fs.writeFileSync(path.join(ROOT, file), text); console.log(`${file}  ${text.length} ký tự  md5 ${md5(text)}`) }
    console.log(`close_stale ${OLD_MD5} -> ${NEW_MD5}`)
  }
}

module.exports = { VERSION, NAME, ROLLBACK_NAME, SIG, LIVE, OLD, NEW, OLD_MD5, NEW_MD5, ORPHAN_FROM, ORPHAN_TO, migration, rollback }
