#!/usr/bin/env node
// Kiểm V757 (tìm data trong group ghi tên group đọc trên trang khi dòng data không có tên), không chạm DB thật:
//   CHAT_REPO=<akaAgentChatApi> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/find-data-group-keyword-search/v757-smoke.cjs
// 1. Bộ sinh: file migration / bản gỡ khớp, chỉ đổi đúng 5 block, code cũ trùng bản V752 đã apply.
// 2. Chromium: chạy nguyên hàm đọc tên group của hai block (mở group, tìm từ khóa) trên trang giả: tiêu đề "(N) <tên> | Facebook" ở trang group
//    và trang tìm kiếm trong group ra đúng tên; trang không phải /groups/…, tiêu đề chỉ "Facebook" thì trả rỗng; lỗi trang thì trả rỗng.
// 3. Các block dùng tên đọc được khi dòng data không có tên, giữ tên của dòng data khi có.
// 4. PostgreSQL 17 cục bộ: dữ liệu như production sau V752; V757 chạy được, không chạy lại được, md5 lệch thì từ chối; bản gỡ trả đúng bản V752.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../..')
const V752 = require('../build-v752-sql.cjs')
const V = require('../build-v757-sql.cjs')
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}
const blockCode = file => V.BLOCKS.find(block => block.file === file).code

function helperOf(code) {
  const start = code.indexOf('async function readGroupNameFromPage() {')
  assert.ok(start >= 0, 'không thấy hàm readGroupNameFromPage')
  const end = code.indexOf('\n}\n', start)
  return code.slice(start, end + 2)
}

async function pageChecks() {
  const { chromium } = require('playwright')
  const executablePath = process.env.CHROMIUM_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({ headless: true, executablePath })
  try {
    for (const file of ['fb_open_group_discussion.js', 'fb_open_group_keyword_search.js']) {
      const source = helperOf(blockCode(file))
      await check(`${file}: đọc tên group từ tiêu đề tab đúng trường hợp`, async () => {
        const pw = await browser.newPage()
        let title = ''
        await pw.route('https://www.facebook.com/**', route => route.fulfill({
          contentType: 'text/html; charset=utf-8', body: `<html><head><title>${title}</title></head><body><h1>Đoạn chat</h1></body></html>` }))
        const page = { evaluate: script => pw.evaluate(`(async function () { var __args = []; ${script}\n})()`) }
        const readGroupNameFromPage = new Function('page', `${source}\nreturn readGroupNameFromPage;`)(page)
        const cases = [
          ['/groups/khovangiaohang', '(5) Việc Làm Kho Vận - Giao Hàng | Facebook', 'Việc Làm Kho Vận - Giao Hàng'],
          ['/groups/khovangiaohang/search/?q=tuy%E1%BB%83n', '(5) Việc Làm Kho Vận - Giao Hàng | Facebook', 'Việc Làm Kho Vận - Giao Hàng'],
          ['/groups/3643861382324918/search/?q=b%C3%A1n', '(20+) BẤT ĐỘNG SẢN CHÍNH CHỦ TP.HCM | Facebook', 'BẤT ĐỘNG SẢN CHÍNH CHỦ TP.HCM'],
          ['/groups/abc', 'Nhóm A | B | Facebook', 'Nhóm A | B'],
          ['/groups/abc', 'Hội   mua  bán', 'Hội mua bán'],
          ['/groups/abc', '(5) Facebook', ''],
          ['/groups/abc', '', ''],
          ['/', '(5) Việc Làm Kho Vận - Giao Hàng | Facebook', ''],
          ['/checkpoint/1501092823525282/', 'Facebook', '']
        ]
        for (const [url, pageTitle, want] of cases) {
          title = pageTitle
          await pw.goto('https://www.facebook.com' + url)
          assert.equal(await readGroupNameFromPage(), want, `${url} "${pageTitle}"`)
        }
        const broken = new Function('page', `${source}\nreturn readGroupNameFromPage;`)({ evaluate: async () => { throw new Error('Target closed') } })
        assert.equal(await broken(), '')
        await pw.close()
      })
    }
  } finally {
    await browser.close()
  }
}

async function blockChecks() {
  await check('block mở group / tìm từ khóa: chỉ đọc tên khi dòng data không có tên; block lọc bài / comment / tổng kết dùng tên đó', async () => {
    const open = blockCode('fb_open_group_discussion.js')
    assert.match(open, /groupName: String\(vars\.inputDataName \|\| ''\)\.trim\(\)\.slice\(0, 300\),/)
    assert.match(open, /await page\.navigate\(groupUrl\);\nawait helpers\.sleep\(5000, signal\);\nif \(!vars\.findDataResults\.groupName\) vars\.findDataResults\.groupName = await readGroupNameFromPage\(\);/)
    const kw = blockCode('fb_open_group_keyword_search.js')
    assert.match(kw, /await page\.navigate\(searchUrl\);\nawait helpers\.sleep\(4000, signal\);\nif \(vars\.findDataResults && !vars\.findDataResults\.groupName\) vars\.findDataResults\.groupName = await readGroupNameFromPage\(\);/)
    for (const file of ['fb_extract_data_from_group_posts.js', 'fb_collect_group_comments.js']) {
      const code = blockCode(file)
      const line = code.split('\n').find(text => text.includes('containerName:'))
      const containerName = vars => new Function('vars', `return ({ ${line.trim().replace(/,$/, '')} }).containerName`)(vars)
      assert.equal(containerName({ inputDataName: 'Tên nhập tay', findDataResults: { groupName: 'Tên trên trang' } }), 'Tên nhập tay', file)
      assert.equal(containerName({ inputDataName: '', findDataResults: { groupName: 'Tên trên trang' } }), 'Tên trên trang', file)
      assert.equal(containerName({ inputDataName: '', findDataResults: { groupName: '' } }), undefined, file)
      assert.equal(containerName({ inputDataName: '' }), undefined, file)
    }
    assert.match(blockCode('fb_find_group_data_summary.js'), /name: String\(vars\.inputDataName \|\| \(vars\.findDataResults && vars\.findDataResults\.groupName\) \|\| ''\),/)
  })
}

async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const before = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v752-legacy-20261210.json'), 'utf8'))
  const cluster = startCluster({ port: 55757, label: 'aka-v757-', timeoutMs: 180000 })
  try {
    const setup = async () => {
      const db = await cluster.connect()
      await db.query(`DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS supabase_migrations CASCADE; CREATE SCHEMA public;
        CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
        CREATE TABLE public.auto_blocks (id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, name text NOT NULL UNIQUE, description text, icon text,
          category text, kind text NOT NULL DEFAULT 'js', system_type text, code text NOT NULL DEFAULT '', config_schema jsonb DEFAULT '[]',
          output_schema jsonb DEFAULT '[]', default_config jsonb DEFAULT '{}', is_builtin boolean DEFAULT false, staff_id bigint, organization_id bigint,
          created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
        CREATE TABLE public.auto_workflows (id bigint PRIMARY KEY, name text, nodes jsonb, edges jsonb, variables_schema jsonb DEFAULT '[]',
          default_variables jsonb DEFAULT '{}', updated_at timestamptz DEFAULT now());
        CREATE TABLE public.auto_engine_workflows (purpose text PRIMARY KEY, workflow_id bigint, is_active boolean DEFAULT true);
        CREATE TABLE public.auto_engine_block_steps (id bigserial PRIMARY KEY, block_id bigint REFERENCES public.auto_blocks(id) ON DELETE RESTRICT);`)
      const insertBlock = (id, name, code, kind = 'js', systemType = null) => db.query(
        'INSERT INTO public.auto_blocks (id, name, code, kind, system_type, is_builtin) VALUES ($1, $2, $3, $4, $5, true)', [id, name, code, kind, systemType])
      for (const [id, name, type] of [[2838, '[engine] if_else', 'ifElse'], [2839, '[engine] loop', 'loop'], [2840, '[engine] merge', 'merge']]) {
        await insertBlock(id, name, '', 'system', type)
      }
      for (const block of V752.LIVE.blocks) await insertBlock(block.id, block.name, block.code)
      const legacyCode = new Map(before.blocks.map(block => [block.id, block.code]))
      legacyCode.set(2604, V752.LIVE.blocks.find(block => block.id === 2865).code)
      for (const block of V752.LIVE.legacy.blocks) await insertBlock(block.id, `legacy ${block.id}`, legacyCode.get(block.id))
      await db.query(`SELECT setval(pg_get_serial_sequence('public.auto_blocks', 'id'), 2960)`)
      await db.query('INSERT INTO public.auto_workflows VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb)',
        [V752.WF.id, V752.WF.name, V752.WF.nodesText, V752.WF.edgesText, JSON.stringify(V752.WF.variablesSchema), JSON.stringify(V752.WF.defaultVariables)])
      for (const workflow of before.workflows) {
        await db.query('INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, $2, $3::jsonb, $4::jsonb)',
          [workflow.id, workflow.name, JSON.stringify(workflow.nodes), JSON.stringify(workflow.edges)])
      }
      await db.query(`INSERT INTO public.auto_engine_workflows VALUES ('facebook_find_data_group', ${V752.WF.id}, true)`)
      await db.query(V752.migration)
      return db
    }
    const state = async db => (await db.query(`SELECT
      (SELECT json_object_agg(name, md5(code) ORDER BY name) FROM public.auto_blocks) AS blocks,
      (SELECT json_object_agg(id, md5(nodes::text || edges::text || variables_schema::text || default_variables::text) ORDER BY id) FROM public.auto_workflows) AS workflows`)).rows[0]

    await check('sau V752 dữ liệu khớp md5 production (code cũ của V757)', async () => {
      const db = await setup()
      const s = await state(db)
      for (const block of V.BLOCKS) assert.equal(s.blocks[block.name], block.oldMd5, block.name)
      const kwId = (await db.query(`SELECT id FROM public.auto_blocks WHERE name = '[engine] fb_open_group_keyword_search'`)).rows[0].id
      assert.equal(Number(kwId), 2961)
      await db.end()
    })

    await check('V757 chạy được: đúng 5 block đổi code, workflow / block khác không đổi; không chạy lại được; bản gỡ trả đúng bản V752', async () => {
      const db = await setup()
      const original = await state(db)
      await db.query(V.migration)
      const after = await state(db)
      for (const block of V.BLOCKS) assert.equal(after.blocks[block.name], block.md5, block.name)
      const changed = Object.keys(after.blocks).filter(name => after.blocks[name] !== original.blocks[name]).sort()
      assert.deepEqual(changed, V.BLOCKS.map(block => block.name).sort())
      assert.deepEqual(after.workflows, original.workflows)
      await assert.rejects(db.query(V.migration), /khác bản đã đọc/)
      await db.query('ROLLBACK')
      assert.deepEqual(await state(db), after)
      await db.query(V.rollback)
      assert.deepEqual(await state(db), original)
      await assert.rejects(db.query(V.rollback), /không phải bản V757/)
      await db.query('ROLLBACK')
      await db.query(V.migration)
      assert.deepEqual(await state(db), after)
      await db.end()
    })

    await check('preflight: một block đã bị sửa / có dòng danh mục bước thì từ chối, không đổi gì', async () => {
      const db = await setup()
      await db.query(`UPDATE public.auto_blocks SET code = code || '\n// sửa tay' WHERE id = 2863`)
      const edited = await state(db)
      await assert.rejects(db.query(V.migration), /khác bản đã đọc/)
      await db.query('ROLLBACK')
      assert.deepEqual(await state(db), edited)
      await db.end()
      const db2 = await setup()
      await db2.query('INSERT INTO public.auto_engine_block_steps (block_id) VALUES (2864)')
      const s2 = await state(db2)
      await assert.rejects(db2.query(V.migration), /dòng danh mục bước/)
      await db2.query('ROLLBACK')
      assert.deepEqual(await state(db2), s2)
      await db2.end()
    })
  } finally {
    cluster.stop()
  }
}

async function main() {
  await check('bộ sinh: migration / bản gỡ khớp file, chỉ đổi đúng 5 block, code cũ trùng bản V752', async () => {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-v757-sql.cjs'), '--check'], { stdio: 'pipe' })
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-v752-sql.cjs'), '--check'], { stdio: 'pipe' })
    assert.equal(V.BLOCKS.length, 5)
    const updates = [...V.migration.matchAll(/UPDATE public\.auto_blocks SET code = /g)].length
    assert.equal(updates, 5)
    assert.ok(!/auto_workflows/.test(V.migration.replace(/^--.*$/gm, '')), 'V757 không được sửa workflow')
    for (const block of V.BLOCKS) {
      const v752 = block.id ? V752.CHANGED.find(item => item.id === block.id) : { code: V752.KW_CODE }
      assert.equal(block.oldCode, v752.code, `${block.name}: code cũ khác bản V752`)
    }
  })
  await blockChecks()
  await pageChecks()
  await sqlChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi`)
  process.exit(failed ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
