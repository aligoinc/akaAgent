// Nạp trước (node -r) cho các bộ kiểm loại trừ V657 có sẵn: dựng DB như production (V657 + V666 + V668 + V676, qua send-exclusion-v676-preload.cjs) rồi
// thay thân so khớp của V770, để kiểm phần loại trừ cũ không đổi sau V770. Không sửa file kiểm nào.
//   PG_MODULE_DIR=<thư mục có node_modules/pg> LC_ALL=C node -r ./scripts/send-exclusion-v770-preload.cjs scripts/send-exclusion-v657-smoke.cjs
// In "V770: đã nạp" / "V770: bỏ qua" để biết bộ kiểm có chạy trên thân V770 không.
'use strict'
require('./send-exclusion-v676-preload.cjs')
const fx = require('./send-exclusion-v657-fixture.cjs')
const V770 = require('./build-v770-sql.cjs')
const orig = fx.buildDb
fx.buildDb = async (...args) => {
  const T = await orig(...args)
  const now = async () => (await T.db.query(`SELECT md5(pg_get_functiondef(to_regprocedure($1))) m`, [V770.MATCH_SIG])).rows[0].m
  const apply = T.applyV657
  let applied = false
  T.applyV657 = async () => {
    await apply()
    const m = await now()
    if (m !== V770.MATCH_OLD_MD5) { console.log(`V770: bỏ qua (thân so khớp md5 ${m})`); return }
    // Cột / giá trị mặc định production có mà DB thử chưa có.
    await T.db.query('ALTER TABLE public.zalo_accounts ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(); ALTER TABLE public.chat_zalo_account ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(); ALTER TABLE public.auto_account_contacts ADD COLUMN IF NOT EXISTS created_at timestamptz; ALTER TABLE public.auto_account_contacts ALTER COLUMN created_at SET DEFAULT now()')
    await T.db.query(V770.MATCH_NEW)
    applied = true
    console.log('V770: đã nạp')
  }
  const rollback = T.rollbackV657
  T.rollbackV657 = async () => {
    if (applied) { await T.db.query(V770.MATCH_OLD); applied = false }
    await rollback()
  }
  return T
}
