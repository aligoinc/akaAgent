#!/usr/bin/env node
// Bài kiểm V695 (sửa block [bot] fb_messenger_reply) trên PostgreSQL 17 cục bộ, dựng V693 thật rồi apply / gỡ V695.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/v695-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '../..')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V693 = require('../build-v693-sql.cjs')
const { NAME, OLD, NEW, up, down } = require('../build-v695-sql.cjs')
const read = file => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')
const UP = read('migration_v695_keyword_bot_accept_request.sql')
const DOWN = read('rollback_v695_keyword_bot_accept_request.sql')
const md5 = value => crypto.createHash('md5').update(value).digest('hex')
const FIXTURE = fs.readFileSync(path.join(__dirname, 'v693-smoke.cjs'), 'utf8').match(/const FIXTURE = `([\s\S]*?)`/)[1]
let pass = 0
const failures = []
const test = async (name, fn) => { try { await fn(); pass += 1; console.log('  ok  ' + name) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n      ')) } }
async function main() {
  const cluster = startCluster({ port: 55696, label: 'aka-v695-' })
  try {
    const db = await cluster.connect()
    await db.query(FIXTURE)
    const apply = async sql => { try { await db.query(sql) } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e } }
    const code = async name => (await db.query('SELECT md5(code) m FROM public.auto_blocks WHERE name = $1', [name])).rows[0]?.m
    const others = async () => (await db.query('SELECT md5(string_agg(to_jsonb(b)::text, $1 ORDER BY id)) m FROM public.auto_blocks b WHERE name <> $2', ['|', NAME])).rows[0].m
    await test('file SQL đúng bộ sinh; V693 trong bộ sinh trùng bản đã apply production', async () => {
      assert.equal(UP, up); assert.equal(DOWN, down); assert.equal(read('migration_v693_keyword_bot_blocks.sql'), V693.up)
      assert.equal(md5(read('migration_v693_keyword_bot_blocks.sql')), 'fdd5d7e515794072770f2377851c5d75'); assert.equal(md5(OLD), '614996ddd9497de91c19441f69c017de')
      assert.equal(NEW, fs.readFileSync(path.join(__dirname, 'fb-messenger-reply.block.js'), 'utf8').trim() + '\n')
    })
    await test('chưa có V693: từ chối', async () => { await assert.rejects(apply(UP), /block khác bản đã kiểm/) })
    await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('1', 'migration_v692_keyword_bot', null)")
    for (const name of V693.REUSED) await db.query("INSERT INTO public.auto_elements (name, xpath, is_builtin) VALUES ($1, '//x', true)", [name])
    await apply(V693.up)
    const before = await others()
    await test('apply: đúng code mới, block khác không đổi', async () => { await apply(UP); assert.equal(await code(NAME), md5(NEW)); assert.equal(await others(), before) })
    await test('apply lần hai / đã có trong sổ / block bị sửa tay: từ chối', async () => {
      await assert.rejects(apply(UP), /block khác bản đã kiểm/)
      await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('2', 'migration_v695_keyword_bot_accept_request', null)"); await assert.rejects(apply(UP), /already recorded/)
      await db.query("DELETE FROM supabase_migrations.schema_migrations WHERE version = '2'")
    })
    await test('gỡ về đúng V693, gỡ lần hai từ chối, apply lại được', async () => {
      await apply(DOWN); assert.equal(await code(NAME), md5(OLD)); await assert.rejects(apply(DOWN), /block khác bản đã kiểm/); await apply(UP); assert.equal(await code(NAME), md5(NEW)); assert.equal(await others(), before)
    })
    await db.end()
  } finally { cluster.stop() }
  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  process.exit(failures.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
