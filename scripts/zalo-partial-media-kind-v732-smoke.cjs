#!/usr/bin/env node
// Kiểm migration V732 (câu giao một phần theo loại tệp + phạm vi media_send của aka_agent_chat_aux_settings): chạy nguyên văn tệp migration / gỡ trên PostgreSQL cục bộ có report_v1 đúng bản production
// sau V727 (md5 pg_get_functiondef như production đọc 07/12/2026), kiểm câu mẫu, md5 trước / sau, chặn chạy lại, chặn khi khác bản, chặn theo sổ.
// Phần chạy thật qua lõi engine (video / ảnh / tệp) ở scripts/campaign-outcome-engine-media-smoke.cjs (nhóm "V732").
// Chạy: CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/zalo-partial-media-kind-v732-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { ROOT, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V732 = require('./build-v732-sql.cjs')

const PORT = Number(process.env.V732_TEST_PORT || 55732)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

async function main() {
  assert.equal(read(`migrations/${V732.NAME}.sql`), V732.migration, 'file migration = bản sinh (chạy node scripts/build-v732-sql.cjs)')
  assert.equal(read(`migrations/${V732.ROLLBACK_NAME}.sql`), V732.rollback, 'file gỡ = bản sinh')
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v732-', timeoutMs: 300_000 })
  const db = await connect()
  try {
    // report_v1 đúng bản production: thân sau V727 nguyên văn, chủ / quyền / cấu hình như production (V687.REPORT_META).
    await db.query(`DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$`)
    // DB thử không có bảng nghiệp vụ: tắt kiểm thân hàm (khai báo %ROWTYPE), cả lúc migration EXECUTE lại thân mới.
    await db.query('SET check_function_bodies = off')
    await db.query(V732.REPORT_OLD_DEF)
    await db.query(`REVOKE ALL ON FUNCTION ${V732.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V732.REPORT_SIG} TO service_role;
      GRANT EXECUTE ON FUNCTION ${V732.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V732.REPORT_SIG} TO aka_agent_desktop`)
    // Lỗi giữa BEGIN / COMMIT để giao dịch ở trạng thái hỏng: ROLLBACK như psql khi gặp lỗi.
    const rejects = async (sql, pattern) => { await assert.rejects(db.query(sql), pattern); await db.query('ROLLBACK') }
    const defMd5 = async () => md5((await db.query(`SELECT pg_get_functiondef('${V732.REPORT_SIG}'::regprocedure) AS d`)).rows[0].d)
    assert.equal(await defMd5(), V732.REPORT_OLD_MD5, 'DB thử có report_v1 trùng production')
    pass('DB thử: report_v1 trùng md5 production sau V727, quyền như production')

    // aka_agent_chat_aux_settings đúng bản production + bảng cài đặt tối thiểu (các cột hàm đọc).
    await db.query(`CREATE TABLE IF NOT EXISTS public.auto_system_settings (id bigserial PRIMARY KEY, key text UNIQUE NOT NULL, value text,
      updated_at timestamptz NOT NULL DEFAULT now(), is_active boolean NOT NULL DEFAULT true, is_secret boolean NOT NULL DEFAULT false)`)
    await db.query(V732.AUX_OLD_DEF)
    await db.query(`REVOKE ALL ON FUNCTION ${V732.AUX_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V732.AUX_SIG} TO service_role`)
    const auxMd5 = async () => md5((await db.query(`SELECT pg_get_functiondef('${V732.AUX_SIG}'::regprocedure) AS d`)).rows[0].d)
    assert.equal(await auxMd5(), V732.AUX_OLD_MD5, 'DB thử có aka_agent_chat_aux_settings trùng production')
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES
      ('zalo.campaign_engagement.enabled', 'true'), ('app.notification', '{}'), ('zalo.media_send', '{"retryInPlace":false}')`)
    const scope = async name => (await db.query(`SELECT key, value FROM public.aka_agent_chat_aux_settings($1) ORDER BY key`, [name])).rows
    assert.deepEqual(await scope('media_send'), [], 'bản cũ chưa có phạm vi media_send')
    pass('DB thử: aka_agent_chat_aux_settings trùng md5 production, chưa có phạm vi media_send')

    // Câu mẫu chạy trong migration sai thì migration dừng: thử bằng một bản sửa câu mẫu.
    const broken = V732.migration.replace("'Người nhận đã nhận video nhưng chưa nhận được chữ. '", "'Sai. '")
    assert.notEqual(broken, V732.migration)
    await rejects(broken, /Câu mẫu content_after_media \/ video ra/)
    assert.equal(await defMd5(), V732.REPORT_OLD_MD5, 'migration dừng thì không đổi gì')
    pass('câu mẫu trong migration chặn được câu sai, không đổi gì')

    await db.query(V732.migration)
    assert.equal(await defMd5(), V732.REPORT_NEW_MD5)
    const def = (await db.query(`SELECT pg_get_functiondef('${V732.REPORT_SIG}'::regprocedure) AS d`)).rows[0].d
    assert.equal(def.split(V732.TO).length, 2)
    assert.equal(def.split(V732.FROM).length, 1)
    pass('apply: thay đúng một đoạn, md5 như bản sinh, chủ / quyền giữ nguyên (guard sau kiểm)')

    assert.equal(await auxMd5(), V732.AUX_NEW_MD5)
    assert.deepEqual(await scope('media_send'), [{ key: 'zalo.media_send', value: '{"retryInPlace":false}' }])
    assert.deepEqual((await scope('engagement')).map(r => r.key), ['zalo.campaign_engagement.enabled'], 'phạm vi engagement giữ nguyên')
    assert.deepEqual((await scope('notification')).map(r => r.key), ['app.notification'], 'phạm vi notification giữ nguyên')
    assert.deepEqual(await scope('khác'), [])
    await db.query(`UPDATE public.auto_system_settings SET is_active = false WHERE key = 'zalo.media_send'`)
    assert.deepEqual(await scope('media_send'), [], 'dòng tắt thì không trả (worker coi như bật)')
    await db.query(`UPDATE public.auto_system_settings SET is_active = true, is_secret = true WHERE key = 'zalo.media_send'`)
    assert.deepEqual(await scope('media_send'), [], 'dòng bí mật không bao giờ trả')
    await db.query(`UPDATE public.auto_system_settings SET is_secret = false WHERE key = 'zalo.media_send'`)
    const auxAcl = (await db.query(`SELECT proacl::text AS acl, proconfig FROM pg_proc WHERE oid = '${V732.AUX_SIG}'::regprocedure`)).rows[0]
    assert.equal(auxAcl.acl, V732.AUX_META.acl)
    assert.deepEqual(auxAcl.proconfig, V732.AUX_META.config)
    pass('apply: aux_settings trả đúng dòng zalo.media_send (đang bật, không bí mật), phạm vi cũ giữ nguyên, quyền / cấu hình giữ nguyên')

    await rejects(V732.migration, /khác bản đã đọc 07\/12\/2026/)
    pass('chạy lại lần hai bị chặn (thân hàm đã đổi)')

    await db.query(V732.rollback)
    assert.equal(await defMd5(), V732.REPORT_OLD_MD5)
    assert.equal(await auxMd5(), V732.AUX_OLD_MD5)
    assert.deepEqual(await scope('media_send'), [])
    await rejects(V732.rollback, /không phải bản V732/)
    pass('gỡ: trả report_v1 về bản V727, aux_settings về bản production; gỡ lần hai bị chặn')

    await db.query('CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text)')
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V732.NAME}')`)
    await rejects(V732.migration, /V732 đã có trong sổ migration/)
    assert.equal(await defMd5(), V732.REPORT_OLD_MD5)
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    pass('sổ migration đã có V732 thì không chạy lại')

    await db.query(`REVOKE EXECUTE ON FUNCTION ${V732.REPORT_SIG} FROM aka_agent_desktop`)
    await rejects(V732.migration, /Chủ \/ quyền \/ cấu hình/)
    await db.query(`GRANT EXECUTE ON FUNCTION ${V732.REPORT_SIG} TO aka_agent_desktop`)
    await db.query(`GRANT EXECUTE ON FUNCTION ${V732.AUX_SIG} TO aka_agent_desktop`)
    await rejects(V732.migration, /Chủ \/ quyền \/ cấu hình của public.aka_agent_chat_aux_settings/)
    assert.equal(await defMd5(), V732.REPORT_OLD_MD5, 'aux_settings sai quyền thì cả migration huỷ, report_v1 không đổi')
    await db.query(`REVOKE EXECUTE ON FUNCTION ${V732.AUX_SIG} FROM aka_agent_desktop`)
    await db.query(V732.migration)
    assert.equal(await defMd5(), V732.REPORT_NEW_MD5)
    assert.equal(await auxMd5(), V732.AUX_NEW_MD5)
    pass('quyền khác production (report_v1 hoặc aux_settings) thì dừng cả migration; đúng quyền thì apply lại được sau khi gỡ')
  } finally {
    await db.end().catch(() => {})
    stop()
  }
  console.log(`\n${checks} nhóm kiểm tra đạt`)
}

main().catch(err => { console.error(err); process.exit(1) })
