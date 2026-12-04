#!/usr/bin/env node
// Kiểm migration V720 (câu giao một phần theo loại tệp): chạy nguyên văn tệp migration / gỡ trên PostgreSQL cục bộ có report_v1 đúng bản production
// sau V698 (md5 pg_get_functiondef như production đọc 04/12/2026), kiểm câu mẫu, md5 trước / sau, chặn chạy lại, chặn khi khác bản, chặn theo sổ.
// Phần chạy thật qua lõi engine (video / ảnh / tệp) ở scripts/campaign-outcome-engine-media-smoke.cjs (nhóm "V720").
// Chạy: CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/zalo-partial-media-kind-v720-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { ROOT, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V720 = require('./build-v720-sql.cjs')

const PORT = Number(process.env.V720_TEST_PORT || 55720)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

async function main() {
  assert.equal(read(`migrations/${V720.NAME}.sql`), V720.migration, 'file migration = bản sinh (chạy node scripts/build-v720-sql.cjs)')
  assert.equal(read(`migrations/${V720.ROLLBACK_NAME}.sql`), V720.rollback, 'file gỡ = bản sinh')
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v720-', timeoutMs: 300_000 })
  const db = await connect()
  try {
    // report_v1 đúng bản production: thân V698 nguyên văn, chủ / quyền / cấu hình như production (V687.REPORT_META).
    await db.query(`DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$`)
    // DB thử không có bảng nghiệp vụ: tắt kiểm thân hàm (khai báo %ROWTYPE), cả lúc migration EXECUTE lại thân mới.
    await db.query('SET check_function_bodies = off')
    await db.query(V720.REPORT_OLD_DEF)
    await db.query(`REVOKE ALL ON FUNCTION ${V720.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V720.REPORT_SIG} TO service_role;
      GRANT EXECUTE ON FUNCTION ${V720.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V720.REPORT_SIG} TO aka_agent_desktop`)
    // Lỗi giữa BEGIN / COMMIT để giao dịch ở trạng thái hỏng: ROLLBACK như psql khi gặp lỗi.
    const rejects = async (sql, pattern) => { await assert.rejects(db.query(sql), pattern); await db.query('ROLLBACK') }
    const defMd5 = async () => md5((await db.query(`SELECT pg_get_functiondef('${V720.REPORT_SIG}'::regprocedure) AS d`)).rows[0].d)
    assert.equal(await defMd5(), V720.REPORT_OLD_MD5, 'DB thử có report_v1 trùng production')
    pass('DB thử: report_v1 trùng md5 production sau V698, quyền như production')

    // Câu mẫu chạy trong migration sai thì migration dừng: thử bằng một bản sửa câu mẫu.
    const broken = V720.migration.replace("'Người nhận đã nhận video nhưng chưa nhận được chữ. '", "'Sai. '")
    assert.notEqual(broken, V720.migration)
    await rejects(broken, /Câu mẫu content_after_media \/ video ra/)
    assert.equal(await defMd5(), V720.REPORT_OLD_MD5, 'migration dừng thì không đổi gì')
    pass('câu mẫu trong migration chặn được câu sai, không đổi gì')

    await db.query(V720.migration)
    assert.equal(await defMd5(), V720.REPORT_NEW_MD5)
    const def = (await db.query(`SELECT pg_get_functiondef('${V720.REPORT_SIG}'::regprocedure) AS d`)).rows[0].d
    assert.equal(def.split(V720.TO).length, 2)
    assert.equal(def.split(V720.FROM).length, 1)
    pass('apply: thay đúng một đoạn, md5 như bản sinh, chủ / quyền giữ nguyên (guard sau kiểm)')

    await rejects(V720.migration, /khác bản đã đọc 04\/12\/2026/)
    pass('chạy lại lần hai bị chặn (thân hàm đã đổi)')

    await db.query(V720.rollback)
    assert.equal(await defMd5(), V720.REPORT_OLD_MD5)
    await rejects(V720.rollback, /không phải bản V720/)
    pass('gỡ: trả về đúng bản V698; gỡ lần hai bị chặn')

    await db.query('CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text)')
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V720.NAME}')`)
    await rejects(V720.migration, /V720 đã có trong sổ migration/)
    assert.equal(await defMd5(), V720.REPORT_OLD_MD5)
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    pass('sổ migration đã có V720 thì không chạy lại')

    await db.query(`REVOKE EXECUTE ON FUNCTION ${V720.REPORT_SIG} FROM aka_agent_desktop`)
    await rejects(V720.migration, /Chủ \/ quyền \/ cấu hình/)
    await db.query(`GRANT EXECUTE ON FUNCTION ${V720.REPORT_SIG} TO aka_agent_desktop`)
    await db.query(V720.migration)
    assert.equal(await defMd5(), V720.REPORT_NEW_MD5)
    pass('quyền khác production thì dừng; đúng quyền thì apply lại được sau khi gỡ')
  } finally {
    await db.end().catch(() => {})
    stop()
  }
  console.log(`\n${checks} nhóm kiểm tra đạt`)
}

main().catch(err => { console.error(err); process.exit(1) })
