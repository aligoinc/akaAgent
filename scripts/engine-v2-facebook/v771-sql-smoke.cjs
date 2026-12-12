// Chạy PostgreSQL riêng. Không kết nối Supabase.
'use strict'
const assert = require('node:assert/strict')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { LIVE } = require('../build-v591-sql.cjs')
const V = require('../build-v771-sql.cjs')

async function main() {
  const { connect, stop } = startCluster({ port: Number(process.env.V771_TEST_PORT || 55771), label: 'aka-v771-', timeoutMs: 90000 })
  const db = await connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (name text);
      CREATE TABLE auto_blocks (id bigint PRIMARY KEY, name text, code text, updated_at timestamptz);
      CREATE TABLE auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint);
      CREATE TABLE auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, action_code text, commit_level int,
        reviewed_code_md5 text, updated_at timestamptz, is_active boolean DEFAULT true);
      INSERT INTO auto_engine_block_copies VALUES (2885,2679);
      INSERT INTO auto_engine_block_steps VALUES (20,2885,'fb_message_page_inbox_customer',1,'${V.BLOCK.oldMd5}')`)
    await db.query("INSERT INTO auto_blocks VALUES (2679,'fb_send_page_inbox_message',$1),(2885,$2,$3)", [LIVE.block.code, V.BLOCK.name, V.OLD_CODE])
    const current = async () => {
      const [row] = (await db.query(`SELECT b.code, md5(b.code) AS hash, s.reviewed_code_md5 AS step,
        floor(extract(epoch from b.updated_at) * 1000)::bigint::text AS at_ms
        FROM auto_blocks b JOIN auto_engine_block_steps s ON b.id=s.block_id WHERE b.id=2885`)).rows
      assert.equal(row.hash, row.step)
      assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2679')).rows[0].code, LIVE.block.code)
      return row
    }
    async function refuse(script, change, pattern) {
      const before = await current()
      await assert.rejects(db.query(script.replace('BEGIN;', 'BEGIN; ' + change)), pattern)
      await db.query('ROLLBACK')
      assert.deepEqual(await current(), before)
    }
    assert.equal((await current()).code, V.OLD_CODE)
    await refuse(V.rollback, '', /sai bản quan sát/)
    await refuse(V.migration, "INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v771_other');", /trong sổ/)
    for (const change of [
      "UPDATE auto_blocks SET code='x' WHERE id=2885;", "UPDATE auto_blocks SET code='x' WHERE id=2679;",
      'UPDATE auto_engine_block_steps SET commit_level=2;', 'UPDATE auto_engine_block_steps SET is_active=false;',
      "UPDATE auto_engine_block_steps SET reviewed_code_md5='x';"
    ]) await refuse(V.migration, change, /block hoặc bước/)
    await db.query(V.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal((await current()).code, V.OLD_CODE)
    await db.query(V.migration)
    const row = await current()
    const start = Number(row.code.match(/const fb23StartMs = (\d{13})/)[1])
    assert.ok(start >= Number(row.at_ms) && start <= Number(row.at_ms) + 60000)
    assert.equal(row.code, V.codeAt(start))
    await refuse(V.migration, '', /sai bản V767/)
    await refuse(V.rollback, "UPDATE auto_blocks SET code=code||' ' WHERE id=2885; UPDATE auto_engine_block_steps SET reviewed_code_md5=(SELECT md5(code) FROM auto_blocks WHERE id=2885);", /sai bản quan sát/)
    await db.query('INSERT INTO supabase_migrations.schema_migrations VALUES ($1)', [V.NAME])
    await db.query(V.rollback.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual(await current(), row)
    await db.query(V.rollback)
    assert.equal((await current()).code, V.OLD_CODE)
    assert.equal((await db.query('SELECT * FROM supabase_migrations.schema_migrations')).rowCount, 0)
    await refuse(V.rollback, '', /sai bản quan sát/)
    console.log('PASS PostgreSQL V771: áp dụng, giờ DB, checksum, sai nguồn, chạy lặp, ROLLBACK và gỡ về V767')
  } finally { await db.end().catch(() => {}); stop() }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
