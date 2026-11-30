#!/usr/bin/env node
// Bài kiểm V693 (block + element của Bot từ khoá) trên PostgreSQL 17 cục bộ: apply sau V692, chặn apply sai thứ tự / hai lần, gỡ rồi apply lại, nội dung đúng file nguồn.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/v693-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '../..')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { BLOCKS, ELEMENTS, REUSED, up, down } = require('../build-v693-sql.cjs')
const UP = fs.readFileSync(path.join(ROOT, 'migrations/migration_v693_keyword_bot_blocks.sql'), 'utf8')
const DOWN = fs.readFileSync(path.join(ROOT, 'migrations/rollback_v693_keyword_bot_blocks.sql'), 'utf8')
// Cột / ràng buộc như production (đọc chỉ đọc 30/11/2026).
const FIXTURE = `
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
CREATE TABLE public.auto_blocks (id bigserial PRIMARY KEY, name text NOT NULL UNIQUE, description text, icon text, category text NOT NULL, kind text NOT NULL DEFAULT 'js', system_type text,
  code text NOT NULL DEFAULT '', config_schema jsonb NOT NULL DEFAULT '[]', output_schema jsonb NOT NULL DEFAULT '[]', default_config jsonb DEFAULT '{}', is_builtin boolean NOT NULL DEFAULT false,
  staff_id bigint, organization_id bigint, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.auto_elements (id bigserial PRIMARY KEY, name text NOT NULL UNIQUE, xpath text NOT NULL, description text, category text, is_builtin boolean NOT NULL DEFAULT false,
  staff_id bigint, organization_id bigint, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
INSERT INTO public.auto_blocks (name, category, code) VALUES ('khác', 'facebook', 'return 1');
`
let pass = 0
const failures = []
const test = async (name, fn) => { try { await fn(); pass += 1; console.log('  ok  ' + name) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n      ')) } }
async function main() {
  const cluster = startCluster({ port: 55694, label: 'aka-v693-' })
  try {
    const db = await cluster.connect()
    await db.query(FIXTURE)
    const apply = async sql => { try { await db.query(sql) } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e } }
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
    await test('file SQL đúng bộ sinh', async () => { assert.equal(UP, up); assert.equal(DOWN, down) })
    await test('chưa có V692 / thiếu element dùng lại: từ chối, không để lại gì', async () => {
      await assert.rejects(apply(UP), /needs migration_v692_keyword_bot/)
      await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('1', 'migration_v692_keyword_bot', null)")
      await assert.rejects(apply(UP), /needs elements: /)
      for (const name of REUSED) await db.query('INSERT INTO public.auto_elements (name, xpath, is_builtin) VALUES ($1, $2, true)', [name, '//x'])
      assert.equal(Number((await one("SELECT count(*) n FROM public.auto_blocks WHERE name LIKE '[bot]%'")).n), 0)
    })
    await test('apply: code block và XPath đúng từng byte', async () => {
      await apply(UP)
      for (const block of BLOCKS) { const row = await one('SELECT md5(code) m, kind, is_builtin, staff_id, organization_id FROM public.auto_blocks WHERE name = $1', [block.name]); assert.equal(row.m, crypto.createHash('md5').update(block.code).digest('hex'), block.name); assert.deepEqual([row.kind, row.is_builtin], ['js', true]) }
      for (const element of ELEMENTS) assert.equal((await one('SELECT xpath FROM public.auto_elements WHERE name = $1', [element.name])).xpath, element.xpath)
    })
    await test('apply lần hai từ chối (đã có block; đã có trong sổ)', async () => {
      await assert.rejects(apply(UP), /blocks already exist/)
      await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('2', 'migration_v693_keyword_bot_blocks', null)")
      await assert.rejects(apply(UP), /already recorded/)
      await db.query("DELETE FROM supabase_migrations.schema_migrations WHERE version = '2'")
    })
    await test('gỡ sạch, không đụng block / element khác, apply lại được', async () => {
      await apply(DOWN)
      assert.equal(Number((await one('SELECT count(*) n FROM public.auto_blocks')).n), 1); assert.equal(Number((await one('SELECT count(*) n FROM public.auto_elements')).n), REUSED.length)
      await apply(UP); assert.equal(Number((await one('SELECT count(*) n FROM public.auto_blocks')).n), 3)
    })
    await db.end()
  } finally { cluster.stop() }
  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  if (failures.length) process.exit(1)
}
main().catch(e => { console.error(e); process.exit(1) })
