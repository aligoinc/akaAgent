#!/usr/bin/env node
// Kiểm V752 (tìm bài viết theo từ khóa trong từng group, workflow engine 318), không chạm DB thật:
//   CHAT_REPO=<akaAgentChatApi> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/find-data-group-keyword-search/v752-smoke.cjs
//   (V752_ONLY=graph|page|sql chạy một phần; V752_COMMENTS_CODE=<tệp code block tải comment> để chạy phần trang với code khác, ví dụ bản trước khi sửa)
// 1. Bộ sinh: file migration / bản gỡ khớp, code block biên dịch được (bộ sinh tự kiểm đoạn chạy trong trang).
// 2. Đồ thị: chạy workflow 318 trước và sau V752 bằng WorkflowEngineV2 thật (block giả ghi lại node đã chạy): không tìm theo từ khóa thì sau
//    V752 chạy đúng các node như trước (cả lúc bước lỗi, cả lúc không quét bài); tìm theo từ khóa thì mỗi từ khóa một lượt rồi mới tới
//    thành viên group / tổng kết; bước trong vòng lỗi thì dừng như trước (không tới tổng kết).
// 3. Trang giả trong Chromium: chạy nguyên đoạn chạy trong trang của bước tải bài và bước tải comment (lượt tìm từ khóa): bài trùng với từ khóa
//    trước bị bỏ, trang chèn thêm bài trước khi tải comment thì comment vẫn lấy đúng bài đã tải (dấu data-aka-gs-post), không lệch sang bài khác.
// 4. PostgreSQL 17 cục bộ: bảng tối thiểu nạp từ bản đọc production (workflow 318, block 2860–2866, bộ cũ 206 / 246 / 2599–2605);
//    migration chạy được, workflow / block đúng bản mới, bộ cũ không đổi, không chạy lại được; bản gỡ trả đúng như cũ; md5 lệch thì từ chối.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../..')
const V = require('../build-v752-sql.cjs')
const ONLY = process.env.V752_ONLY || ''
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

// ------------------------------------------------------------------ 2. Đồ thị workflow
async function loadEngine() {
  const { build } = require('esbuild')
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v752-graph-'))
  const outfile = path.join(out, 'engine.cjs')
  const STUBS = {
    blockRepository: 'module.exports = { getBlock: async id => globalThis.__v752.blocks.get(Number(id)) || null }',
    workflowV2Repository: 'module.exports = { getWorkflow: async () => null }',
    runV2Repository: 'module.exports = { createRun: async () => 1, updateRun: async () => {}, createRunStep: async () => 1, updateRunStep: async () => {} }',
    elementV2Repository: 'module.exports = { resolveXpathByName: async () => null }'
  }
  await build({
    entryPoints: [path.join(ROOT, 'src/main/v2/runtime/workflowEngine.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', logLevel: 'warning',
    plugins: [{ name: 'v752-stubs', setup(plugin) {
      plugin.onResolve({ filter: /repositories\/(blockRepository|workflowV2Repository|runV2Repository|elementV2Repository)$/ }, args => ({
        path: args.path.split('/').pop(), namespace: 'stub' }))
      plugin.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: STUBS[args.path], loader: 'js' }))
      plugin.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub-electron' }))
      plugin.onLoad({ filter: /.*/, namespace: 'stub-electron' }, () => ({ contents: 'module.exports = {}', loader: 'js' }))
    } }]
  })
  const engine = require(outfile)
  fs.rmSync(out, { recursive: true, force: true })
  return engine
}

const KW_ID = 99752
// Block giả: ghi lại lượt (vars.loopItem.keyword) vào output; "Mở group" đặt lượt tìm như block thật; block lỗi theo vars.fail.
const STUB_CODE = {
  2860: `
const needsFeed = vars.isFindInPost === true
vars.findDataResults = { uids: [] }
vars.findDataGroupPasses = !needsFeed ? [] : (Array.isArray(vars.keywords) && vars.keywords.length
  ? vars.keywords.map((keyword, index) => ({ mode: 'group_search', keyword, index, total: vars.keywords.length }))
  : [{ mode: 'feed', keyword: '', index: 0, total: 1 }])
return { ok: true }`,
  default: `
const pass = vars.loopItem && vars.loopItem.mode === 'group_search' ? vars.loopItem.keyword : ''
if (vars.fail && vars.fail.block === input.__blockId && (vars.fail.pass === undefined || vars.fail.pass === pass)) throw new Error('lỗi giả ' + input.__blockId)
return { pass }`
}

function graphWorkflows() {
  const kwId = String(KW_ID)
  const after = JSON.parse(JSON.stringify(V.NEW_NODES).replace(`"${V.KW_ID_TOKEN}"`, kwId))
  const before = V.WF.nodes
  const withBlockId = nodes => nodes.map(node => node.systemType ? node : { ...node, config: { ...(node.config || {}), __blockId: Number(node.blockId) } })
  return {
    before: { id: 318, nodes: withBlockId(before), edges: V.WF.edges },
    after: { id: 318, nodes: withBlockId(after), edges: V.NEW_EDGES }
  }
}

async function graphChecks() {
  const { WorkflowEngineV2 } = await loadEngine()
  const blocks = new Map()
  const ids = new Set([...V.NEW_NODES, ...V.WF.nodes].filter(node => !node.systemType).map(node => Number(node.blockId === V.KW_ID_TOKEN ? KW_ID : node.blockId)))
  for (const id of ids) blocks.set(id, { id, name: `b${id}`, code: STUB_CODE[id] ?? STUB_CODE.default })
  globalThis.__v752 = { blocks }
  const { before, after } = graphWorkflows()
  const baseVars = { ...V.WF.defaultVariables, isFindInPost: true }
  const run = async (workflow, vars) => {
    const result = await new WorkflowEngineV2().run(workflow, { ...baseVars, ...vars }, null, { persist: false })
    // Node bị bỏ qua (nhánh không đi, node sau bước lỗi) không chạy: chỉ so node đã chạy.
    const steps = result.steps.filter(step => !step.nodeId.startsWith('page_identity') && step.blockName !== 'loop' && step.blockName !== 'if_else'
      && step.blockName !== 'merge' && step.status !== 'skipped')
    return { status: result.status, ran: steps.map(step => `${step.nodeId.replace(/^node-gs-/, 'node-')}${step.output?.pass ? '@' + step.output.pass : ''}:${step.status}`) }
  }

  await check('không tìm theo từ khóa: sau V752 chạy đúng các node như trước (thứ tự, trạng thái), cả lúc bước lỗi, cả lúc không quét bài', async () => {
    const scenarios = [{}, { fail: { block: 2862 } }, { fail: { block: 2864 } }, { fail: { block: 2866 } }, { isFindInPost: false }]
    for (const vars of scenarios) {
      const old = await run(before, vars)
      const now = await run(after, vars)
      assert.deepEqual(now, old, JSON.stringify(vars))
    }
    const ok = await run(after, {})
    assert.deepEqual(ok.ran, ['node-open-group:success', 'node-sort-posts:success', 'node-collect-posts:success', 'node-extract-posts:success',
      'node-collect-comments:success', 'node-extract-comments:success', 'node-open-members:success', 'node-collect-members:success', 'node-summary:success'])
    assert.equal(ok.status, 'completed')
  })

  await check('tìm theo từ khóa: mỗi từ khóa một lượt (tìm, sắp xếp, tải bài, lọc, tải comment, lọc) rồi mới tới thành viên group và tổng kết', async () => {
    const r = await run(after, { keywords: ['a', 'b'] })
    assert.equal(r.status, 'completed')
    const lap = kw => ['node-open-group-keyword-search', 'node-sort-posts', 'node-collect-posts', 'node-extract-posts', 'node-collect-comments',
      'node-extract-comments'].map(id => `${id}@${kw}:success`)
    assert.deepEqual(r.ran, ['node-open-group:success', ...lap('a'), ...lap('b'), 'node-open-members:success', 'node-collect-members:success',
      'node-summary:success'])
  })

  await check('tìm theo từ khóa: bước trong vòng lỗi ở từ khóa thứ hai thì dừng như khi không có vòng lặp (không tới thành viên group / tổng kết)', async () => {
    const r = await run(after, { keywords: ['a', 'b'], fail: { block: 2862, pass: 'b' } })
    assert.equal(r.status, 'failed')
    assert.deepEqual(r.ran.slice(-3), ['node-open-group-keyword-search@b:success', 'node-sort-posts@b:success', 'node-collect-posts:error'], JSON.stringify(r.ran))
    assert.ok(!r.ran.some(item => /node-(open-members|collect-members|summary)/.test(item)), JSON.stringify(r.ran))
    const old = await run(before, { fail: { block: 2862 } })
    assert.equal(old.status, 'failed')
    assert.ok(!old.ran.some(item => /node-(open-members|collect-members|summary)/.test(item)), JSON.stringify(old.ran))
  })

  await check('đồ thị: mọi cạnh trỏ tới node có thật, node id không trùng, node cũ giữ nguyên (id, block, cấu hình)', async () => {
    const ids = V.NEW_NODES.map(node => node.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const edge of V.NEW_EDGES) assert.ok(ids.includes(edge.source) && ids.includes(edge.target), edge.id)
    assert.equal(new Set(V.NEW_EDGES.map(edge => edge.id)).size, V.NEW_EDGES.length)
    for (const node of V.WF.nodes) assert.deepEqual(V.NEW_NODES.find(item => item.id === node.id), node)
    for (const edge of V.WF.edges.filter(item => !['e-open-sort', 'e-extract-comments-open-members'].includes(item.id))) {
      assert.deepEqual(V.NEW_EDGES.find(item => item.id === edge.id), edge)
    }
  })
}


// ------------------------------------------------------------------ 3. Trang giả (Chromium)
function pageScriptOf(code) {
  const ts = require('typescript')
  const source = ts.createSourceFile('block.js', `(async function () {\n${code}\n})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const scripts = []
  const visit = node => { if (ts.isNoSubstitutionTemplateLiteral(node) && node.text.length > 200) scripts.push(node.text); ts.forEachChild(node, visit) }
  visit(source)
  assert.equal(scripts.length, 1)
  return scripts[0]
}

const FAKE_SELECTORS = {
  posts: '//div[@class="post"]', seeMore: './/span[@class="see-more"]', uidInPost: './/a[@class="author"]', content: './/div[@class="content"]',
  rawPostLink: './/a[@class="link"]', postLink: './/a[@class="link"]', commentButton: './/div[@class="cmt-btn"]', mostRelevant: '//span[@class="none"]',
  allComments: '//span[@class="none"]', newestComments: '//span[@class="none"]', dialog: '//div[@role="dialog"]', commentElement: './/div[@class="cmt"]',
  uidInComment: './/a[@class="cu"]', contentInComment: './/span[@class="ct"]', closeDialog: '//div[@class="close"]'
}
const postHtml = pid => `<div class="post" data-pid="${pid}"><span data-focus="feed_story"></span><a class="author" href="https://www.facebook.com/groups/g/user/1${pid}/">Tác giả ${pid}</a>
  <div class="content">Nội dung bài ${pid}</div><a class="link" href="https://www.facebook.com/groups/g/posts/${pid}/">link</a>
  <div class="cmt-btn" role="button" aria-label="Bình luận">Bình luận</div></div>`
const FAKE_PAGE = `<html><body><div role="feed" id="feed">${['11', '12', '13', '14'].map(postHtml).join('')}</div>
<script>
document.addEventListener('click', event => {
  const btn = event.target.closest && event.target.closest('.cmt-btn')
  if (btn) {
    const pid = btn.closest('.post').getAttribute('data-pid')
    document.querySelectorAll('[role="dialog"]').forEach(el => el.remove())
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.innerHTML = '<div class="cmt"><a class="cu" href="https://www.facebook.com/groups/g/user/9' + pid + '/">Người comment ' + pid + '</a><span class="ct">Comment của bài ' + pid + '</span></div><div class="close" role="button">x</div>'
    document.body.appendChild(dialog)
  }
  if (event.target.closest && event.target.closest('.close')) document.querySelectorAll('[role="dialog"]').forEach(el => el.remove())
})
</script></body></html>`

async function pageChecks() {
  const { chromium } = require('playwright')
  const executablePath = process.env.CHROMIUM_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({ headless: true, executablePath })
  try {
    const postsScript = pageScriptOf(fs.readFileSync(path.join(__dirname, 'blocks/fb_collect_group_posts.js'), 'utf8'))
    const commentsFile = process.env.V752_COMMENTS_CODE || path.join(__dirname, 'blocks/fb_collect_group_comments.js')
    const commentsScript = pageScriptOf(fs.readFileSync(commentsFile, 'utf8'))
    const evaluate = (pw, script, args) => pw.evaluate(`(async function () { var __args = ${JSON.stringify(args)}; ${script}\n})()`)

    await check('trang giả: bỏ bài trùng từ khóa trước, đánh dấu bài đã tải; trang chèn bài mới trước khi tải comment thì comment vẫn đúng bài', async () => {
      const pw = await browser.newPage()
      await pw.setContent(FAKE_PAGE)
      // Lượt từ khóa thứ hai: bài 12 đã lấy ở từ khóa trước.
      const known = ['link:https://www.facebook.com/groups/g/posts/12']
      const posts = await evaluate(pw, postsScript, [FAKE_SELECTORS, 3, true, true, known])
      assert.deepEqual(posts.rows.map(row => [row.index, row.domIndex, row.postLink]), [
        [1, 0, 'https://www.facebook.com/groups/g/posts/11/'], [2, 2, 'https://www.facebook.com/groups/g/posts/13/'],
        [3, 3, 'https://www.facebook.com/groups/g/posts/14/']])
      assert.equal(posts.skippedDuplicates, 1)
      assert.deepEqual(await pw.evaluate(() => [...document.querySelectorAll('[data-aka-gs-post]')].map(el => el.getAttribute('data-pid') + '=' + el.getAttribute('data-aka-gs-post'))),
        ['11=1', '13=2', '14=3'])
      // Facebook chèn thêm một bài lên đầu danh sách (thứ tự trên trang lệch đi một) trước bước tải comment.
      await pw.evaluate(html => document.getElementById('feed').insertAdjacentHTML('afterbegin', html), postHtml('10'))
      const targets = posts.rows.map(row => ({ postIndex: row.index, domIndex: row.domIndex }))
      const comments = await evaluate(pw, commentsScript, [FAKE_SELECTORS, 3, 5, 'most_relevant', false, [], true, targets])
      assert.deepEqual(comments.rows.map(row => [row.postIndex, row.content]),
        [[1, 'Comment của bài 11'], [2, 'Comment của bài 13'], [3, 'Comment của bài 14']], JSON.stringify(comments.rows))
      await pw.close()
    })

    await check('trang giả: lượt feed (không tìm từ khóa) không đánh dấu bài, thứ tự như trước', async () => {
      const pw = await browser.newPage()
      await pw.setContent(FAKE_PAGE)
      const posts = await evaluate(pw, postsScript, [FAKE_SELECTORS, 2, true, false, []])
      assert.deepEqual(posts.rows.map(row => [row.index, row.domIndex]), [[1, 0], [2, 1]])
      assert.equal(await pw.evaluate(() => document.querySelectorAll('[data-aka-gs-post]').length), 0)
      await pw.close()
    })
  } finally {
    await browser.close()
  }
}

// ------------------------------------------------------------------ 4. PostgreSQL cục bộ
async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  // Bộ cũ (block 2599–2603, 2605, workflow 206 / 246) đọc production 10/12/2026 08:24Z; block 2604 = code block engine 2865.
  const before = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v752-legacy-20261210.json'), 'utf8'))
  const cluster = startCluster({ port: 55752, label: 'aka-v752-', timeoutMs: 180000 })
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
      for (const block of V.LIVE.blocks) await insertBlock(block.id, block.name, block.code)
      const legacyCode = new Map(before.blocks.map(block => [block.id, block.code]))
      legacyCode.set(2604, V.LIVE.blocks.find(block => block.id === 2865).code)
      for (const block of V.LIVE.legacy.blocks) {
        await insertBlock(block.id, `legacy ${block.id}`, legacyCode.get(block.id))
      }
      await db.query(`SELECT setval(pg_get_serial_sequence('public.auto_blocks', 'id'), 3000)`)
      await db.query('INSERT INTO public.auto_workflows VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb)',
        [V.WF.id, V.WF.name, V.WF.nodesText, V.WF.edgesText, JSON.stringify(V.WF.variablesSchema), JSON.stringify(V.WF.defaultVariables)])
      for (const workflow of before.workflows) {
        await db.query('INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, $2, $3::jsonb, $4::jsonb)',
          [workflow.id, workflow.name, JSON.stringify(workflow.nodes), JSON.stringify(workflow.edges)])
      }
      await db.query(`INSERT INTO public.auto_engine_workflows VALUES ('facebook_find_data_group', ${V.WF.id}, true)`)
      return db
    }
    const state = async db => (await db.query(`SELECT
      (SELECT md5(nodes::text || edges::text) FROM public.auto_workflows WHERE id = ${V.WF.id}) AS wf,
      (SELECT md5(variables_schema::text || default_variables::text) FROM public.auto_workflows WHERE id = ${V.WF.id}) AS vars,
      (SELECT json_object_agg(id, md5(code) ORDER BY id) FROM public.auto_blocks) AS blocks,
      (SELECT json_object_agg(id, md5(nodes::text || edges::text) ORDER BY id) FROM public.auto_workflows WHERE id <> ${V.WF.id}) AS legacy`)).rows[0]

    await check('dữ liệu nạp khớp md5 production (workflow 318, block engine, bộ cũ)', async () => {
      const db = await setup()
      const s = await state(db)
      assert.equal(s.wf, V.WF.md5); assert.equal(s.vars, V.WF.varsMd5)
      for (const block of V.LIVE.blocks) assert.equal(s.blocks[block.id], block.md5, `block ${block.id}`)
      for (const block of V.LIVE.legacy.blocks) assert.equal(s.blocks[block.id], block.md5, `bộ cũ ${block.id}`)
      assert.equal(s.legacy[V.LIVE.legacy.workflowId], V.LIVE.legacy.workflowMd5); assert.equal(s.legacy[V.LIVE.legacy.testWorkflowId], V.LIVE.legacy.testWorkflowMd5)
      await db.end()
    })

    await check('migration chạy được: workflow / block đúng bản mới, bộ cũ không đổi, không chạy lại được; bản gỡ trả đúng như cũ, apply lại được', async () => {
      const db = await setup()
      const original = await state(db)
      await db.query(V.migration)
      const after = await state(db)
      for (const block of V.CHANGED) assert.equal(after.blocks[block.id], block.md5, `block ${block.id}`)
      const kw = (await db.query(`SELECT id, md5(code) AS m, kind, is_builtin FROM public.auto_blocks WHERE name = $1`, [V.KW_BLOCK.name])).rows
      assert.equal(kw.length, 1); assert.equal(kw[0].m, V.KW_MD5); assert.equal(kw[0].kind, 'js')
      const wf = (await db.query(`SELECT nodes, edges, default_variables FROM public.auto_workflows WHERE id = ${V.WF.id}`)).rows[0]
      assert.equal(wf.nodes.find(node => node.id === 'node-open-group-keyword-search').blockId, Number(kw[0].id))
      assert.deepEqual(wf.edges, V.NEW_EDGES)
      assert.equal(wf.default_variables.isFindInGroupByKeywords, false)
      assert.deepEqual(after.legacy, original.legacy)
      for (const block of V.LIVE.legacy.blocks) assert.equal(after.blocks[block.id], original.blocks[block.id])
      await assert.rejects(db.query(V.migration), /đã có block|khác bản đã đọc/)
      await db.query('ROLLBACK')
      await db.query(V.rollback)
      assert.deepEqual(await state(db), original)
      await assert.rejects(db.query(V.rollback), /không thấy block/)
      await db.query('ROLLBACK')
      await db.query(V.migration)
      const again = await state(db)
      for (const block of V.CHANGED) assert.equal(again.blocks[block.id], block.md5, `apply lại: block ${block.id}`)
      await db.end()
    })

    await check('preflight: sổ đã có V752 / workflow 318 đã sửa / block engine đã sửa / bộ cũ đã đổi thì từ chối, không đổi gì', async () => {
      const cases = [
        [`INSERT INTO supabase_migrations.schema_migrations VALUES ('1', 'migration_v752_x', '{}')`, /đã có trong sổ/],
        [`UPDATE public.auto_workflows SET nodes = nodes || '[{"id":"x"}]'::jsonb WHERE id = ${V.WF.id}`, /workflow 318 khác bản/],
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2864`, /block 2864 khác bản/],
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2865`, /block 2865 khác bản/],
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2601`, /bộ cũ đã đổi/],
        [`INSERT INTO public.auto_engine_block_steps (block_id) VALUES (2862)`, /danh mục bước/]
      ]
      for (const [mutate, expected] of cases) {
        const db = await setup()
        await db.query(mutate)
        const snapshot = await state(db)
        await assert.rejects(db.query(V.migration), expected, mutate)
        await db.query('ROLLBACK').catch(() => {})
        assert.deepEqual(await state(db), snapshot, mutate)
        await db.end()
      }
    })

    await check('bản gỡ từ chối khi workflow / block đã bị sửa sau V752', async () => {
      const db = await setup()
      await db.query(V.migration)
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2862`)
      await assert.rejects(db.query(V.rollback), /block 2862 không phải bản V752/)
      await db.query('ROLLBACK').catch(() => {})
      await db.end()
    })
  } finally {
    cluster.stop()
  }
}

async function main() {
  await check('bộ sinh: migration / bản gỡ khớp file, code block biên dịch được, không mất dấu \\ trong đoạn chạy trong trang', async () => {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-v752-sql.cjs'), '--check'], { stdio: 'pipe' })
    for (const block of V.CHANGED) V.checkBlockCode(block.name, block.code)
    V.checkBlockCode(V.KW_BLOCK.name, V.KW_CODE)
    assert.ok(!V.migration.includes('\r') && !V.rollback.includes('\r'))
    // Chỉ sửa workflow 318 và block engine đã kê (bộ cũ không đổi).
    const updatedWorkflows = [...V.migration.matchAll(/UPDATE public\.auto_workflows w\s+SET[\s\S]*?WHERE w\.id = (\d+)/g)].map(m => Number(m[1]))
    assert.deepEqual(updatedWorkflows, [V.WF.id])
    const updatedBlocks = [...V.migration.matchAll(/UPDATE public\.auto_blocks SET [\s\S]*?\n WHERE id = (\d+)/g)].map(m => Number(m[1]))
    assert.deepEqual(updatedBlocks, V.CHANGED.map(block => block.id))
    assert.equal(md5(V.migration).length, 32)
  })
  if (!ONLY || ONLY === 'graph') await graphChecks()
  if (!ONLY || ONLY === 'page') await pageChecks()
  if (!ONLY || ONLY === 'sql') await sqlChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi`)
  process.exit(failed ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
