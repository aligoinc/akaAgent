#!/usr/bin/env node
// Sinh migration V730 + bản gỡ: tài khoản SMS tự tạo cho nhân viên mới theo quyền tách akaAgent / akaChat.
//
// Lỗi (07/12/2026, tổ chức 2481 chỉ có gói akaChat dùng thử): thêm nhân viên trong akaChat Web báo "app_access_package_required".
// Trigger AFTER INSERT trg_ensure_sms_auto_account_on_staff_insert trên org_staff gọi public.ensure_sms_auto_account_for_staff(bigint),
// hàm này tạo một tài khoản SMS (auto_accounts, flatform_type 'sms') cho nhân viên mới mà không ghi hai cờ quyền, nên dòng mới lấy mặc
// định của cột: is_aka_agent_enabled = true. Ở tổ chức tách quyền (có dòng sản phẩm 5), private.app_access_validate_account từ chối
// tài khoản bật akaAgent khi tổ chức không có gói SMS của akaAgent (sản phẩm 17) còn hạn, và cả lệnh thêm nhân viên bị huỷ theo.
//
// V730 (người dùng duyệt 07/12/2026, "Ok, viết migration đi"): ở tổ chức tách quyền, tài khoản SMS tự tạo chỉ bật akaAgent khi nhân viên được
// dùng akaAgent và tổ chức còn gói SMS của akaAgent còn suất (đúng các điều kiện private.app_access_validate_account kiểm lúc ghi);
// không đủ thì vẫn tạo nhưng tắt akaAgent. akaChat luôn tắt (SMS không thuộc akaChat). Tổ chức chưa tách quyền: dòng ghi ra như cũ
// (true / false trùng mặc định của cột). Không tự cấp quyền nào ngoài gói; về sau muốn bật thì quản trị bật ở phần quyền sử dụng.
//
// Nguồn: thân production đọc 07/12/2026 (scripts/fixtures/sms-auto-account-app-access/live-20261207.json). Hàm này chưa từng có
// trong migration nào của repo (chỉ có các dòng quyền ở V435), nên bản production là nguồn duy nhất.
// Thay thân hàm bằng CREATE OR REPLACE nên PostgREST nạp lại schema: apply ngoài giờ làm việc (AGENTS.md).
// Chạy: node scripts/build-v730-sql.cjs   Kiểm: bash scripts/sms-auto-account-app-access/v730-smoke.sh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')

const NUMBER = 730
const NAME = `migration_v${NUMBER}_sms_auto_account_app_access`
const ROLLBACK_NAME = `rollback_v${NUMBER}_sms_auto_account_app_access`
const READ = '07/12/2026'
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/sms-auto-account-app-access/live-20261207.json'), 'utf8'))
const fn = sig => {
  const found = LIVE.functions.find(f => f.sig === sig)
  if (!found) throw new Error(`bản chụp thiếu hàm ${sig}`)
  if (md5(found.def) !== found.defMd5) throw new Error(`bản chụp của ${sig} không khớp md5 đã ghi`)
  return found
}

const SIG = 'public.ensure_sms_auto_account_for_staff(bigint)'
const TARGET = fn(SIG)
const OLD_DEF = TARGET.def
const OLD_MD5 = TARGET.defMd5
/** Các hàm mà thân mới gọi, và hàm kiểm quyền mà thân mới lặp lại điều kiện: đổi một hàm là phải đọc lại trước khi apply. */
const DEPENDS = [
  ['public.aka_agent_app_access_separate(bigint)', 'public.aka_agent_app_access_separate(bigint)'],
  ['public.aka_agent_app_access_staff_allowed(bigint,text)', 'public.aka_agent_app_access_staff_allowed(bigint,text)'],
  ['private.app_access_quota(bigint,bigint,text,text,text)', 'private.app_access_quota(bigint,bigint,text,text,text)'],
  ['private.app_access_validate_account(auto_accounts,auto_accounts)', 'private.app_access_validate_account(public.auto_accounts,public.auto_accounts)']
].map(([captured, regprocedure]) => ({ regprocedure, md5: fn(captured).defMd5 }))
/** Mặc định của hai cột quyền: thân mới ghi rõ true / false cho tổ chức chưa tách quyền, phải trùng mặc định thì dòng ghi ra mới như cũ. */
const COLUMN_DEFAULTS = [['is_aka_agent_enabled', 'true'], ['is_akachat_enabled', 'false']]
for (const [column, expected] of COLUMN_DEFAULTS) {
  const live = LIVE.columns.find(c => c.schema === 'public' && c.table === 'auto_accounts' && c.column === column)
  if (!live || live.default !== expected || live.type !== 'boolean' || !live.notNull) throw new Error(`cột auto_accounts.${column} trong bản chụp khác dự kiến`)
}
/** Vai trò không được có quyền gọi hàm (bản chụp: không có trong ACL); migration không đổi quyền, chỉ dừng nếu thấy khác. */
const NO_EXECUTE = ['anon', 'authenticated', 'aka_agent_desktop']
if (/(^|[{,])=X\//.test(TARGET.acl) || NO_EXECUTE.some(role => new RegExp(`[{,]${role}=`).test(TARGET.acl))) throw new Error('ACL trong bản chụp khác dự kiến')

const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`${SIG}: chỗ thay "${label}" phải xuất hiện đúng 1 lần (thấy ${count(text, from)})`)
  return text.replace(from, () => to)
}
// Chú thích trong thân hàm không ghi số migration: đổi số (nếu số bị lấy trước) không đổi md5 thân hàm.
const PAIRS = [
  ['khai báo biến',
    `  v_existing_account_id bigint;
BEGIN
`,
    `  v_existing_account_id bigint;
  v_agent_enabled boolean := true;
  v_sms_quota jsonb;
BEGIN
`],
  ['tính cờ akaAgent trước khi tạo',
    `  END IF;

  INSERT INTO public.auto_accounts (
`,
    `  END IF;

  -- Tổ chức tách quyền akaAgent / akaChat: tài khoản SMS tự tạo chỉ bật akaAgent khi nhân viên được dùng akaAgent và tổ chức
  -- còn gói SMS của akaAgent còn suất, đúng các điều kiện private.app_access_validate_account kiểm lúc ghi. Không đủ thì vẫn
  -- tạo nhưng tắt akaAgent, để việc tạo nhân viên không bị chặn vì một tài khoản SMS chưa ai dùng. akaChat luôn tắt.
  -- Tổ chức chưa tách quyền: true / false như mặc định của cột.
  IF public.aka_agent_app_access_separate(v_staff.organization_id) THEN
    v_sms_quota := private.app_access_quota(v_staff.organization_id, v_staff.id, 'akaAgent', 'account', 'sms');
    v_agent_enabled := COALESCE(
      public.aka_agent_app_access_staff_allowed(v_staff.id, 'akaAgent')
      AND (v_sms_quota->>'hasPackage')::boolean
      AND (v_sms_quota->>'limit' IS NULL OR (v_sms_quota->>'used')::integer < (v_sms_quota->>'limit')::integer),
      false);
  END IF;

  INSERT INTO public.auto_accounts (
`],
  ['cột ghi',
    `    created_at,
    updated_at
  ) VALUES (
`,
    `    created_at,
    updated_at,
    is_aka_agent_enabled,
    is_akachat_enabled
  ) VALUES (
`],
  ['giá trị ghi',
    `    now(),
    now()
  )
  RETURNING id INTO v_existing_account_id;
`,
    `    now(),
    now(),
    v_agent_enabled,
    false
  )
  RETURNING id INTO v_existing_account_id;
`]
]
const NEW_DEF = PAIRS.reduce((text, [label, from, to]) => once(text, from, to, label), OLD_DEF)
const NEW_MD5 = md5(NEW_DEF)
for (const [label, , to] of PAIRS) if (count(NEW_DEF, to) !== 1) throw new Error(`bản gỡ không thay lại được đúng một chỗ: ${label}`)
if ([...PAIRS].reverse().reduce((text, [, from, to]) => text.replace(to, () => from), NEW_DEF) !== OLD_DEF) throw new Error('bản gỡ không ra đúng thân cũ')
if (/\r/.test(OLD_DEF) || /\r/.test(NEW_DEF)) throw new Error('thân hàm có ký tự CR')
if (count(OLD_DEF, '$function$') !== 2 || count(NEW_DEF, '$function$') !== 2) throw new Error('thân hàm phải có đúng hai dấu $function$')

const sqlText = s => `'${s.replace(/'/g, "''")}'`
const sqlArr = a => `ARRAY[${a.map(sqlText).join(', ')}]::text[]`
const statement = def => `${def.replace(/\n+$/, '')};`
const ledgerGuard = `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`
/** Thuộc tính của hàm phải như bản đã đọc; quyền (ACL) được nhớ lại ở lần gọi đầu để so sau khi thay thân. */
const guard = (label, expected, err, { remember }) => `DO $${label}$
DECLARE
  v_oid oid := to_regprocedure('${SIG}');
  v_md5 text;
  v_role text;
  p record;
BEGIN
  IF v_oid IS NULL THEN RAISE EXCEPTION '${err}: không có hàm ${SIG}'; END IF;
  v_md5 := md5(pg_get_functiondef(v_oid));
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', v_md5;
  END IF;
  SELECT pg_get_userbyid(pr.proowner) AS owner, pr.prosecdef, pr.provolatile, pr.proparallel, pr.proleakproof, pr.proisstrict,
         pr.procost, pr.prorows, pr.proconfig, pr.prokind, pr.prorettype::regtype::text AS returns, l.lanname,
         COALESCE(pr.proacl::text, '<mặc định>') AS acl
    INTO p FROM pg_proc pr JOIN pg_language l ON l.oid = pr.prolang WHERE pr.oid = v_oid;
  IF p.owner IS DISTINCT FROM '${TARGET.owner}' OR p.prosecdef IS DISTINCT FROM ${TARGET.secdef} OR p.provolatile IS DISTINCT FROM '${TARGET.volatile}'
     OR p.proparallel IS DISTINCT FROM '${TARGET.parallel}' OR p.proleakproof IS DISTINCT FROM ${TARGET.leakproof} OR p.proisstrict IS DISTINCT FROM ${TARGET.strict}
     OR p.procost IS DISTINCT FROM ${TARGET.cost} OR p.prorows IS DISTINCT FROM ${TARGET.rows} OR p.proconfig IS DISTINCT FROM ${sqlArr(TARGET.config)}
     OR p.prokind IS DISTINCT FROM 'f' OR p.returns IS DISTINCT FROM 'bigint' OR p.lanname IS DISTINCT FROM 'plpgsql' THEN
    RAISE EXCEPTION 'Chủ / thuộc tính / cấu hình của ${SIG} khác bản đã đọc ${READ}: %', row_to_json(p);
  END IF;
  -- Quyền gọi hàm không đổi qua CREATE OR REPLACE. Bản đã đọc ${READ}: không cấp cho PUBLIC, ${NO_EXECUTE.join(', ')}.
  IF EXISTS (SELECT 1 FROM pg_proc pr, aclexplode(COALESCE(pr.proacl, acldefault('f', pr.proowner))) a
              WHERE pr.oid = v_oid AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
    RAISE EXCEPTION '${SIG} đang cấp EXECUTE cho PUBLIC, khác bản đã đọc ${READ}';
  END IF;
  FOR v_role IN SELECT rolname FROM pg_roles WHERE rolname = ANY (${sqlArr(NO_EXECUTE)}) LOOP
    IF has_function_privilege(v_role, v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION '${SIG} đang cho vai trò % gọi, khác bản đã đọc ${READ}', v_role;
    END IF;
  END LOOP;
${remember
    ? `  PERFORM set_config('aka_agent.v${NUMBER}_acl', p.acl, true);`
    : `  IF p.acl IS DISTINCT FROM current_setting('aka_agent.v${NUMBER}_acl', true) THEN
    RAISE EXCEPTION 'Quyền của ${SIG} bị đổi trong lúc thay thân hàm: % (trước: %)', p.acl, current_setting('aka_agent.v${NUMBER}_acl', true);
  END IF;`}
END $${label}$;`
const dependsGuard = `DO $depends$
DECLARE
  d record;
  v_oid oid;
  v_md5 text;
  v_default text;
BEGIN
  -- Thân mới gọi ba hàm đầu và lặp lại điều kiện của hàm kiểm quyền thứ tư: một hàm khác bản đã đọc ${READ} thì dừng để đọc lại.
  FOR d IN SELECT * FROM (VALUES
${DEPENDS.map(dep => `    (${sqlText(dep.regprocedure)}, '${dep.md5}')`).join(',\n')}
  ) AS t(sig, expected) LOOP
    v_oid := to_regprocedure(d.sig);
    IF v_oid IS NULL THEN RAISE EXCEPTION 'V${NUMBER}: không có hàm %', d.sig; END IF;
    v_md5 := md5(pg_get_functiondef(v_oid));
    IF v_md5 IS DISTINCT FROM d.expected THEN
      RAISE EXCEPTION 'V${NUMBER}: % khác bản đã đọc ${READ} (md5 %, cần %), đọc lại trước khi apply', d.sig, v_md5, d.expected;
    END IF;
  END LOOP;
  -- Tổ chức chưa tách quyền: thân mới ghi rõ true / false, phải trùng mặc định của cột thì dòng ghi ra mới như cũ.
  FOR d IN SELECT * FROM (VALUES ${COLUMN_DEFAULTS.map(([column, expected]) => `(${sqlText(column)}, ${sqlText(expected)})`).join(', ')}) AS t(col, expected) LOOP
    SELECT pg_get_expr(ad.adbin, ad.adrelid) INTO v_default
      FROM pg_attribute a LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
     WHERE a.attrelid = 'public.auto_accounts'::regclass AND a.attname = d.col AND NOT a.attisdropped
       AND a.atttypid = 'boolean'::regtype AND a.attnotnull;
    IF NOT FOUND OR v_default IS DISTINCT FROM d.expected THEN
      RAISE EXCEPTION 'V${NUMBER}: cột public.auto_accounts.% không phải boolean NOT NULL mặc định % (thấy %)', d.col, d.expected, coalesce(v_default, 'không có');
    END IF;
  END LOOP;
END $depends$;`

const migration = `-- V${NUMBER} (${READ}): tài khoản SMS tự tạo cho nhân viên mới theo quyền tách akaAgent / akaChat (người dùng duyệt ${READ}: "Ok, viết migration đi").
-- SINH TỪ scripts/build-v${NUMBER}-sql.cjs, không sửa tay.
--   Lỗi: ở tổ chức tách quyền (có dòng sản phẩm 5) mà không có gói SMS của akaAgent (sản phẩm 17) còn hạn, thêm nhân viên báo
--   "app_access_package_required". Trigger sau khi thêm nhân viên gọi ${SIG} để tạo một tài khoản SMS;
--   dòng mới lấy mặc định is_aka_agent_enabled = true, private.app_access_validate_account từ chối, cả lệnh thêm nhân viên bị huỷ.
--   Sửa: ${SIG} (md5 ${OLD_MD5} → ${NEW_MD5}) ghi rõ hai cờ quyền.
--     * Tổ chức tách quyền: bật akaAgent chỉ khi nhân viên được dùng akaAgent và tổ chức còn gói SMS của akaAgent còn suất
--       (đúng điều kiện hàm kiểm quyền dùng lúc ghi); không đủ thì vẫn tạo tài khoản SMS nhưng tắt akaAgent. akaChat luôn tắt.
--     * Tổ chức chưa tách quyền: true / false, trùng mặc định của cột, dòng ghi ra như cũ.
--   Không đổi: chữ ký, chủ, SECURITY DEFINER, search_path, quyền gọi hàm, khoá, cách chọn tên đăng nhập, trigger, hàm kiểm quyền.
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

${guard('preflight', OLD_MD5, `V${NUMBER}: thân ${SIG} khác bản đã đọc ${READ}, dừng`, { remember: true })}

${dependsGuard}

${statement(NEW_DEF)}

${guard('postflight', NEW_MD5, `V${NUMBER} postflight: thân mới không như bản sinh`, { remember: false })}

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: ${SIG} về thân production đọc ${READ}
-- (md5 ${NEW_MD5} → ${OLD_MD5}). SINH TỪ scripts/build-v${NUMBER}-sql.cjs, không sửa tay.
-- Sau khi gỡ, tổ chức tách quyền không có gói SMS của akaAgent lại không thêm được nhân viên ("app_access_package_required").
-- Tài khoản SMS đã tạo trong lúc V${NUMBER} chạy giữ nguyên. Thay thân hàm: PostgREST nạp lại schema, chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${guard('preflight', NEW_MD5, `Gỡ V${NUMBER}: thân ${SIG} không phải bản V${NUMBER}, dừng`, { remember: true })}

${statement(OLD_DEF)}

${guard('postflight', OLD_MD5, `Gỡ V${NUMBER} postflight: thân sau khi gỡ không về bản đã đọc ${READ}`, { remember: false })}

COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}, ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}; ${SIG} ${OLD_MD5} -> ${NEW_MD5}`)
}

module.exports = { NUMBER, NAME, ROLLBACK_NAME, READ, SIG, LIVE, TARGET, DEPENDS, NO_EXECUTE, OLD_DEF, NEW_DEF, OLD_MD5, NEW_MD5, PAIRS, migration, rollback }
