#!/usr/bin/env node
// Sinh migration V705 (App Server thả tổ chức Fly đã giữ sẵn tài khoản) + bản gỡ từ thân hàm production đọc 02/12/2026.
// Chạy: node scripts/build-v705-sql.cjs   (ghi migrations/migration_v705_*.sql và rollback_v705_*.sql, in md5)
// Không sửa tay hai file SQL: sửa ở đây rồi sinh lại. Đổi số migration thì đổi NUMBER rồi sinh lại.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const NUMBER = 705
const NAME = `migration_v${NUMBER}_zalo_server_release_fly_bound_orgs`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_server_release_fly_bound_orgs`
const ROOT = path.resolve(__dirname, '..')
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/zalo-server-fly-bound/live-functions-20261202.json'), 'utf8'))
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const CHAT_ORGS_SIG = 'public.aka_agent_app_access_chat_organizations(bigint[])'
const RECOVER_SIG = 'public.recover_server_zalo_running_state(bigint,text,boolean)'
const fixtureKey = sig => sig.replace(/^public\./, '')

function live(sig) {
  const entry = LIVE.functions[fixtureKey(sig)]
  if (!entry) throw new Error(`Thiếu ${sig} trong fixture`)
  if (md5(entry.definition) !== entry.md5) throw new Error(`md5 fixture của ${sig} không khớp nội dung`)
  return entry
}

function replaceOnce(text, anchor, replacement, label) {
  const count = text.split(anchor).length - 1
  if (count !== 1) throw new Error(`${label}: mốc xuất hiện ${count} lần, cần đúng 1`)
  return text.replace(anchor, replacement)
}

function replaceAll(text, anchor, replacement, expected, label) {
  const count = text.split(anchor).length - 1
  if (count !== expected) throw new Error(`${label}: mốc xuất hiện ${count} lần, cần ${expected}`)
  return text.split(anchor).join(replacement)
}

// Điều kiện "tài khoản có binding Fly kèm phiên" viết đúng như ChatApi requestToFly
// (packages/database/src/zaloServerSessionHandoffRepository.ts), để "không tài khoản nào cần chuyển phiên"
// trùng với "requestToFly không bao giờ tạo dòng to_fly".
const BOUND = alias => `EXISTS (
            SELECT 1 FROM public.chat_zalo_account_organization AS binding
            WHERE binding.auto_account_id = ${alias}.id
              AND binding.organization_id = ${alias}.organization_id
              AND binding.is_active = true
              AND binding.session_ciphertext IS NOT NULL
              AND binding.session_format_version IS NOT NULL
          )`

// 1) aka_agent_app_access_chat_organizations: trả thêm tổ chức đi Fly theo cờ mà không còn tài khoản Server nào cần
//    chuyển phiên (mọi tài khoản đã có binding Fly kèm phiên, hoặc chưa có tài khoản Server). Cột của unnest tên "id"
//    trùng auto_accounts.id nên viết id.id.
const chatOrgsOld = live(CHAT_ORGS_SIG)
const chatOrgsNew = replaceOnce(chatOrgsOld.definition,
  `       WHERE handoff.organization_id = id AND handoff.direction = 'to_fly'
    )
$function$`,
  `       WHERE handoff.organization_id = id AND handoff.direction = 'to_fly'
    )
    -- Tổ chức đi Fly theo cờ mà không còn tài khoản Server nào cần chuyển phiên: tài khoản quét QR thẳng trên Fly
    -- (tổ chức mới bật cờ sẵn) hay chưa có tài khoản Server. ChatApi requestToFly không tạo dòng to_fly cho
    -- tài khoản đã có binding Fly kèm phiên, nên thiếu nhánh này thì App Server giữ các tổ chức đó mãi.
    OR (
      public.aka_agent_zalo_server_flag_route(id.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.auto_accounts AS account
        WHERE account.organization_id = id.id
          AND account.flatform_type = 'zalo'
          AND account.is_zalo_server = true
          AND account.is_zalo_show_web = false
          AND account.is_active = true
          AND account.is_delete = false
          AND account.staff_id IS NOT NULL
          AND NOT ${BOUND('account')}
      )
    )
$function$`, 'chat_organizations')

// 2) recover_server_zalo_running_state: khi App Server gọi (service_role) thì bỏ qua tài khoản Fly đang giữ
//    (binding Fly kèm phiên + tổ chức đã giao cho Fly). Fly / Desktop gọi thì như cũ.
const recoverOld = live(RECOVER_SIG)
let recoverNew = recoverOld.definition
recoverNew = replaceOnce(recoverNew,
  `  v_campaign_id bigint;
BEGIN`,
  `  v_campaign_id bigint;
  v_fly_accounts bigint[] := '{}'::bigint[];
BEGIN`, 'recover DECLARE')
recoverNew = replaceOnce(recoverNew,
  `    RAISE EXCEPTION 'runtime_mode_revision_mismatch';
  END IF;

  -- Claims/finalizers serialize`,
  `    RAISE EXCEPTION 'runtime_mode_revision_mismatch';
  END IF;

  -- App Server (service_role) không dọn tài khoản Fly đang giữ: tài khoản Server có binding Fly kèm phiên mà tổ chức
  -- đi Fly theo cờ hoặc đã giao cho Fly. Tài khoản chưa có binding (đang chờ chép phiên) và tài khoản của tổ chức đã trả
  -- về VPS (tắt cờ) vẫn được dọn như cũ. Fly và Desktop gọi thì như cũ.
  IF current_user = 'service_role' THEN
    SELECT COALESCE(array_agg(account.id ORDER BY account.id), '{}'::bigint[])
    INTO v_fly_accounts
    FROM public.auto_accounts AS account
    WHERE account.staff_id = p_staff_id
      AND lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
      AND ${BOUND('account')}
      AND (public.aka_agent_zalo_server_flag_route(account.organization_id)
        OR EXISTS (SELECT 1 FROM public.aka_agent_app_access_chat_organizations(ARRAY[account.organization_id])));
  END IF;

  -- Claims/finalizers serialize`, 'recover guard')
recoverNew = replaceAll(recoverNew,
  `      AND COALESCE(account.is_delete, false) = false\n`,
  `      AND COALESCE(account.is_delete, false) = false\n      AND account.id <> ALL (v_fly_accounts)\n`,
  4, 'recover account filters')
recoverNew = replaceOnce(recoverNew,
  `      AND COALESCE(account.is_delete, false) = false;\n    GET DIAGNOSTICS v_campaigns_reset`,
  `      AND COALESCE(account.is_delete, false) = false\n      AND account.id <> ALL (v_fly_accounts);\n    GET DIAGNOSTICS v_campaigns_reset`,
  'recover campaign filter')
recoverNew = replaceOnce(recoverNew,
  `    'campaign_input_data_completed', v_campaign_input_data_completed
  );`,
  `    'campaign_input_data_completed', v_campaign_input_data_completed,
    'accounts_skipped_on_fly', cardinality(v_fly_accounts)
  );`, 'recover result')

const FUNCS = [
  { sig: CHAT_ORGS_SIG, label: 'chat_organizations', oldDef: chatOrgsOld.definition, newDef: chatOrgsNew, acl: chatOrgsOld.acl },
  { sig: RECOVER_SIG, label: 'recover', oldDef: recoverOld.definition, newDef: recoverNew, acl: recoverOld.acl }
]
for (const f of FUNCS) {
  f.oldMd5 = md5(f.oldDef)
  f.newMd5 = md5(f.newDef)
  if (f.oldMd5 === f.newMd5) throw new Error(`${f.label}: bản mới trùng bản cũ`)
}

const create = def => def.trimEnd() + ';'
const md5Of = sig => `md5(pg_get_functiondef(to_regprocedure('${sig}')))`
const aclOf = sig => `(SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('${sig}'))`

function guarded({ fromKey, toKey, title, ledgerName, doneMessage }) {
  const pre = FUNCS.map(f => `  IF ${md5Of(f.sig)} IS DISTINCT FROM '${f[fromKey]}' THEN
    RAISE EXCEPTION 'V${NUMBER}: ${f.label} khác bản mong đợi (%), dừng để đối chiếu', ${md5Of(f.sig)};
  END IF;
  IF ${aclOf(f.sig)} IS DISTINCT FROM '${f.acl}' THEN
    RAISE EXCEPTION 'V${NUMBER}: quyền của ${f.label} khác bản đã đọc (%)', ${aclOf(f.sig)};
  END IF;`).join('\n')
  const post = FUNCS.map(f => `  IF ${md5Of(f.sig)} IS DISTINCT FROM '${f[toKey]}' THEN
    RAISE EXCEPTION 'V${NUMBER}: ${f.label} sau khi thay ra % thay vì ${f[toKey]}', ${md5Of(f.sig)};
  END IF;
  IF ${aclOf(f.sig)} IS DISTINCT FROM '${f.acl}' THEN
    RAISE EXCEPTION 'V${NUMBER}: quyền của ${f.label} bị đổi (%)', ${aclOf(f.sig)};
  END IF;`).join('\n')
  const ledger = ledgerName ? `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${ledgerName}') THEN
      RAISE EXCEPTION '${ledgerName} đã có trong sổ migration, không chạy lại';
    END IF;
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v${NUMBER}\\_%' AND name <> '${ledgerName}') THEN
      RAISE EXCEPTION 'Số V${NUMBER} đã có migration khác trong sổ: đổi NUMBER trong scripts/build-v${NUMBER}-sql.cjs rồi sinh lại';
    END IF;
  END IF;
` : ''
  return `${title}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${ledger}  IF ${FUNCS.map(f => `${md5Of(f.sig)} = '${f[toKey]}'`).join(' AND ')} THEN
    RAISE EXCEPTION '${doneMessage}';
  END IF;
${pre}
END
$pre$;

${FUNCS.map(f => create(f[toKey === 'newMd5' ? 'newDef' : 'oldDef'])).join('\n\n')}

DO $post$
BEGIN
${post}
END
$post$;

COMMIT;
`
}

const header = `-- V${NUMBER}: App Server thả tổ chức mà Fly đã giữ sẵn mọi tài khoản Zalo Server. SINH TỪ scripts/build-v${NUMBER}-sql.cjs, không sửa tay.
-- Vì sao (02/12/2026): aka_agent_app_access_chat_organizations chỉ cho App Server bỏ qua tổ chức có dòng to_fly (V497), mà ChatApi
-- requestToFly bỏ qua tài khoản đã có binding Fly kèm phiên. Tổ chức mới (bật cờ sẵn từ V528) quét QR thẳng trên Fly nên không bao giờ
-- có dòng: 2289, 2291, 2356, 2418 (7 tài khoản, chiến dịch chạy 100% trên Fly) cùng 15 tổ chức bật cờ chưa có tài khoản Server bị App
-- Server giữ: đọc chiến dịch liên tục, bảo trì 00:00, và lúc khởi động recover đánh data Fly đang gửi thành "Dừng đột ngột…"
-- (data 19078149 của chiến dịch 65041, 11:43 VN 02/12; tin vẫn tới khách).
-- Thay hai hàm (giữ chữ ký, chủ sở hữu, quyền):
--   aka_agent_app_access_chat_organizations   trả thêm tổ chức aka_agent_zalo_server_flag_route đúng mà không còn tài khoản Server nào cần
--                                              chuyển phiên (điều kiện y như requestToFly; gồm tổ chức chưa có tài khoản Server)
--   recover_server_zalo_running_state          khi App Server gọi (service_role): bỏ qua tài khoản có binding Fly kèm phiên của tổ chức đi Fly
--                                              theo cờ / đã giao cho Fly; kết quả thêm accounts_skipped_on_fly. Fly / Desktop gọi thì như cũ.
-- Nguồn = pg_get_functiondef production 02/12/2026 (scripts/fixtures/zalo-server-fly-bound/live-functions-20261202.json):
${FUNCS.map(f => `--   ${f.label} ${f.oldMd5} → ${f.newMd5}`).join('\n')}
-- Hiệu lực: App Server thả tổ chức ở vòng rà kế tiếp (<= 60 giây), lúc thả gọi recover cho nhân viên đó (đã có guard mới). Chỉ hàm DB, không
-- build / deploy. CREATE OR REPLACE FUNCTION làm PostgREST nạp lại schema: apply ngoài giờ cao điểm. Gỡ: ${ROLLBACK_NAME}.sql.`

const migration = guarded({ fromKey: 'oldMd5', toKey: 'newMd5', title: header, ledgerName: NAME, doneMessage: `V${NUMBER} đã chạy` })
const rollback = guarded({
  fromKey: 'newMd5', toKey: 'oldMd5', ledgerName: null, doneMessage: `V${NUMBER} đã gỡ`,
  title: `-- Gỡ V${NUMBER}: trả aka_agent_app_access_chat_organizations và recover_server_zalo_running_state về bản production 02/12/2026.
-- SINH TỪ scripts/build-v${NUMBER}-sql.cjs. Sau khi gỡ App Server lại nhận các tổ chức Fly giữ sẵn (như trước V${NUMBER}).`
})

fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
module.exports = { NAME, ROLLBACK_NAME, FUNCS }
if (require.main === module) {
  for (const f of FUNCS) console.log(`${f.label}: ${f.oldMd5} -> ${f.newMd5}`)
  console.log(`${NAME}.sql md5 ${md5(migration)}`)
  console.log(`${ROLLBACK_NAME}.sql md5 ${md5(rollback)}`)
}
