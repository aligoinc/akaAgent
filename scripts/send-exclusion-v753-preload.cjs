// Nạp trước (node -r) cho các bộ kiểm loại trừ V657 có sẵn: dựng DB như production (V657 + V666 + V668 + V676, qua
// send-exclusion-v676-preload.cjs) rồi nạp V753 đúng như file migration, để kiểm phần loại trừ cũ không đổi sau V753. Không sửa file kiểm nào.
//   PG_MODULE_DIR=<thư mục có node_modules/pg> LC_ALL=C node -r ./scripts/send-exclusion-v753-preload.cjs scripts/send-exclusion-v657-smoke.cjs
// In "V753: đã nạp" / "V753: bỏ qua" để biết bộ kiểm có chạy trên thân V753 không.
'use strict'
require('./send-exclusion-v676-preload.cjs')
const fs = require('node:fs')
const path = require('node:path')
const fx = require('./send-exclusion-v657-fixture.cjs')
const V753 = require('./build-v753-sql.cjs')

const ON_SIG = 'private.aka_agent_send_exclusion_precheck_on(public.auto_campaigns,bigint)'
// Đối tượng V753 cần mà DB thử của bộ kiểm V657 có thể chưa có (V729 và cột phone_number là của production).
const PREREQ = `
ALTER TABLE public.zalo_users ADD COLUMN IF NOT EXISTS phone_number text;
ALTER TABLE public.zalo_users ADD COLUMN IF NOT EXISTS is_blocked integer;
CREATE TABLE IF NOT EXISTS public.chat_zalo_account_user (id bigserial PRIMARY KEY, chat_zalo_account_id bigint, zalo_id text, global_id text);
ALTER TABLE public.chat_zalo_account_user ADD COLUMN IF NOT EXISTS is_blocked boolean;
ALTER TABLE public.chat_zalo_account_user ADD COLUMN IF NOT EXISTS phone_number text;
CREATE INDEX IF NOT EXISTS idx_zalo_users_account_blocked ON public.zalo_users (account_id) INCLUDE (zalo_uid) WHERE is_blocked = 1;
CREATE INDEX IF NOT EXISTS idx_chat_zalo_account_user_blocked ON public.chat_zalo_account_user (chat_zalo_account_id, id) WHERE is_blocked = true;
`
const LIVE = f => fs.readFileSync(path.join(__dirname, 'fixtures/zalo-blocked-phone-v753', f), 'utf8')
// Hàm thật của production (pg_get_functiondef 10/12/2026), nạp khi DB thử chưa có.
const LIVE_FNS = [
  ['private.aka_agent_campaign_blocked_mode()', LIVE('blocked-mode-live-20261210.sql')],
  ['private.aka_agent_uid_guard_norm(text)', LIVE('uid-guard-norm-live-20261210.sql')]
]

const orig = fx.buildDb
fx.buildDb = async (...args) => {
  const T = await orig(...args)
  const apply = T.applyV657
  let applied = false
  T.applyV657 = async () => {
    await apply()
    const now = (await T.db.query(`SELECT md5(pg_get_functiondef(to_regprocedure($1))) m`, [ON_SIG])).rows[0].m
    if (now !== V753.OLD_ON_MD5) { console.log(`V753: bỏ qua (precheck_on md5 ${now})`); return }
    await T.db.query(PREREQ)
    for (const [sig, body] of LIVE_FNS) {
      if (!(await T.db.query('SELECT to_regprocedure($1) r', [sig])).rows[0].r) await T.db.query(body + ';')
    }
    applied = true
    const i = V753.migration.lastIndexOf('COMMIT;')
    await T.db.query(V753.migration.slice(0, i) +
      `INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES ('20261210999990', '${V753.NAME}', '{}');\n` + V753.migration.slice(i))
    console.log('V753: đã nạp')
  }
  const rollback = T.rollbackV657
  T.rollbackV657 = async () => {
    if (applied) {
      await T.db.query(V753.rollback)
      await T.db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE name = $1`, [V753.NAME])
      applied = false
    }
    await rollback()
  }
  return T
}
