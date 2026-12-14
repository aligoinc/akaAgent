#!/usr/bin/env node
// V752: "Tìm kiếm data trong group" (facebook_find_data_group) tìm bài viết theo từ khóa bên trong từng group (10/12/2026).
// Mỗi group: lần lượt nhập từng từ khóa vào ô tìm kiếm của group (/groups/<nhóm>/search/?q=…), áp bộ lọc "Mới đây nhất" / "Ngày đăng" theo
// năm (group Mua và bán thuần tự bật "Xem bài viết"), rồi tải bài viết + comment trả về như luồng feed; data tìm được ghi kèm từ khóa đã ra nó.
//
// Chỉ workflow engine (như V577 / V616 / V710: "engine cũ đừng đụng vào", anh chốt 17/11): workflow 318 "[engine] … Tìm kiếm data trong group"
// thêm nhánh tìm theo từ khóa (if 2838 → vòng lặp 2839 → merge 2840, node "Tìm từ khóa trong group" dùng block mới
// "[engine] fb_open_group_keyword_search"); sáu block engine 2860–2864, 2866 đổi code. Bộ cũ (workflow 206 / 246, block 2599–2605) không đổi:
// tài khoản "Chạy ngẫu nhiên" và Desktop < 9.9.0 vẫn quét feed như cũ dù chiến dịch bật tìm theo từ khóa.
// Không bật tìm theo từ khóa (hoặc app chưa gửi biến) thì đi nhánh false: đúng chuỗi node như trước V752.
//
// Vòng lặp của workflowEngine chạy thân vòng với bản sao nông của vars ({ ...vars, loopItem }): block mở group khởi tạo sẵn
// vars.findDataResults / vars.findDataGroupSearchState trước vòng để các lượt cùng ghi vào một object; block sau vòng (thành viên group, tổng kết)
// chỉ đọc biến đặt trước vòng. Bước trong thân vòng lỗi thì Desktop (bản có V752) báo lỗi của bước đó như khi không có vòng lặp.
// Đoạn chạy trong trang nằm trong template literal: regex phải viết \\ (\\/, \\s) như các block cũ, bộ sinh kiểm (một \ bị nuốt, \/ thành //).
//
// Nguồn guard: scripts/fixtures/engine-v2-facebook/v752-live-20261210.json (đọc chỉ đọc production 10/12 15:57 VN).
// Code block: scripts/find-data-group-keyword-search/blocks/*.js (đã gồm phần riêng của bản engine 2863 / 2864). Code block không ghi số migration.
// Số chỉ thật sự giữ được khi đã có dòng trong sổ: kiểm lại sổ ngay trước khi apply.
// Chạy: node scripts/build-v752-sql.cjs (ghi migration + bản gỡ); --check: so với file đang có, không ghi.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '..')
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v752-live-20261210.json'), 'utf8'))
// V752 đã apply (10/12/2026): bộ sinh đọc bản đóng băng ở v752/, code block mới sửa ở blocks/ rồi viết migration mới (V757 trở đi).
const BLOCK_DIR = path.join(ROOT, 'scripts/find-data-group-keyword-search/v752')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const NAME = 'migration_v752_find_data_group_keyword_search'
const ROLLBACK_NAME = 'rollback_v752_find_data_group_keyword_search'
const PURPOSE = 'facebook_find_data_group'
const WF = LIVE.workflow
const LOOP_BLOCK_ID = 2839
const KW_BLOCK = {
  name: '[engine] fb_open_group_keyword_search',
  legacyName: 'fb_open_group_keyword_search',
  file: 'fb_open_group_keyword_search.js',
  description: 'Mở trang tìm kiếm bài viết theo từ khóa bên trong group Facebook và áp bộ lọc (tự bật Xem bài viết ở group Mua bán thuần; áp Mới đây nhất / Ngày đăng theo năm ở group chuẩn).',
  icon: 'Search',
  outputSchema: [{ name: 'keyword', type: 'string', label: 'Từ khóa' }, { name: 'searchUrl', type: 'string', label: 'URL tìm kiếm' }]
}
const KW_ID_TOKEN = '__V752_KW_BLOCK_ID__'

// ----- Block engine đổi code -----
const CHANGED = [2860, 2861, 2862, 2863, 2864, 2866].map(id => {
  const live = LIVE.blocks.find(block => block.id === id)
  if (!live || md5(live.code) !== live.md5) throw new Error(`Fixture: block ${id} thiếu hoặc md5 không khớp`)
  if (!live.name.startsWith('[engine] ')) throw new Error(`Fixture: block ${id} không phải bản engine`)
  const file = live.name.slice('[engine] '.length) + '.js'
  const code = fs.readFileSync(path.join(BLOCK_DIR, file), 'utf8')
  if (code === live.code) throw new Error(`Block ${id}: code mới trùng code đang chạy`)
  return { id, name: live.name, oldCode: live.code, oldMd5: live.md5, code, md5: md5(code) }
})
const KW_CODE = fs.readFileSync(path.join(BLOCK_DIR, KW_BLOCK.file), 'utf8')
const KW_MD5 = md5(KW_CODE)
const UNCHANGED = LIVE.blocks.filter(block => !CHANGED.some(item => item.id === block.id))

// ----- Kiểm code: dựng được thành hàm async như BlockExecutor; đoạn chạy trong trang (template literal dài) biên dịch được và không mất \ -----
const TAG = '$v752_block$'
function checkBlockCode(label, code) {
  if (code.includes(TAG)) throw new Error(`${label}: chứa thẻ dollar-quote`)
  const wrapped = `(async function () {\n${code}\n})`
  try { new Function('page', 'helpers', 'vars', 'input', 'signal', `return ${wrapped}`) } catch (error) { throw new Error(`${label} không hợp lệ: ${error.message}`) }
  const source = ts.createSourceFile('block.js', wrapped, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const scripts = []
  const visit = node => {
    if (ts.isNoSubstitutionTemplateLiteral(node) && node.text.length > 200) scripts.push(node)
    ts.forEachChild(node, visit)
  }
  visit(source)
  for (const [index, node] of scripts.entries()) {
    // String.raw`…` giữ nguyên mọi dấu \ nên chuỗi chạy trong trang là phần chữ thô.
    const isRaw = ts.isTaggedTemplateExpression(node.parent) && node.parent.tag.getText() === 'String.raw'
    const raw = node.getText().slice(1, -1)
    // pageController.evaluate bọc code trong (async function () { var __args = …; <code> })().
    try { new Function(`return (async function () { var __args = []; ${isRaw ? raw : node.text}\n})`) } catch (error) {
      throw new Error(`${label}: đoạn chạy trong trang #${index + 1} không biên dịch được: ${error.message}`)
    }
    if (isRaw) continue
    // Một \ đứng trước / s d w b trong template bị nuốt khi dựng chuỗi (\/ thành /, \s thành s): phải viết \\. Riêng \. có sẵn từ bản cũ (vẫn chạy).
    const lost = raw.match(/(?<!\\)\\(?!\\)[/sdwSDWb]/g) || []
    if (lost.length) throw new Error(`${label}: đoạn chạy trong trang #${index + 1} có ${lost.length} dấu \\ đơn sẽ bị nuốt (${lost.join(' ')})`)
  }
  return scripts.length
}
for (const block of CHANGED) checkBlockCode(block.name, block.code)
checkBlockCode(KW_BLOCK.name, KW_CODE)

// ----- Workflow 318: nhánh tìm theo từ khóa -----
// "Mở group" → if (lượt tìm theo từ khóa?) false → chuỗi bước như hôm nay (giữ nguyên node id, nên Desktop bản cũ không gửi biến từ khóa thì
// chạy đúng như trước V752, kể cả khi một bước lỗi); true → vòng lặp lượt tìm (mỗi từ khóa một lượt: tìm từ khóa, sắp xếp, tải bài, lọc bài,
// tải comment, lọc comment; node riêng, cùng block) → merge (any) → "Mở danh sách thành viên" như cũ.
// Không gom chuỗi hôm nay vào vòng lặp: bước trong thân vòng lỗi thì vòng lặp lỗi theo ("Body iteration #N lỗi"), Desktop bản cũ báo thêm
// một kết quả "Có lỗi xảy ra (SYS99)" thay cho lỗi của bước đó.
if (md5(WF.nodesText + WF.edgesText) !== WF.md5) throw new Error('Fixture: md5 workflow không khớp nodesText / edgesText')
if (LIVE.engineWorkflow.workflowId !== WF.id || LIVE.engineWorkflow.purpose !== PURPOSE) throw new Error('Fixture: workflow engine của tìm data group không phải 318')
const nodeById = id => WF.nodes.find(node => node.id === id)
const FEED_CHAIN = [
  ['node-sort-posts', 2861, 'fb_sort_group_posts', 'Sắp xếp bài viết'],
  ['node-collect-posts', 2862, 'fb_collect_group_posts', 'Tải bài viết'],
  ['node-extract-posts', 2863, 'fb_extract_data_from_group_posts', 'Lọc data từ bài viết'],
  ['node-collect-comments', 2864, 'fb_collect_group_comments', 'Tải comment'],
  ['node-extract-comments', 2865, 'fb_extract_data_from_group_comments', 'Lọc data từ comment']
]
const EXPECT_BLOCKS = { 'node-open-group': 2860, 'node-summary': 2866, 'node-open-members': 2876, ...Object.fromEntries(FEED_CHAIN.map(([id, blockId]) => [id, blockId])) }
for (const [id, blockId] of Object.entries(EXPECT_BLOCKS)) {
  if (!nodeById(id) || nodeById(id).blockId !== blockId) throw new Error(`Fixture: node ${id} không trỏ block ${blockId}`)
}
for (const [id, , blockName] of FEED_CHAIN) if (nodeById(id).blockName !== blockName) throw new Error(`Fixture: node ${id} không phải ${blockName}`)
const REMOVED_EDGES = ['e-open-sort', 'e-extract-comments-open-members']
for (const [id, source, target] of [['e-open-sort', 'node-open-group', 'node-sort-posts'], ['e-extract-comments-open-members', 'node-extract-comments', 'node-open-members']]) {
  const edge = WF.edges.find(item => item.id === id)
  if (!edge || edge.source !== source || edge.target !== target || edge.sourceHandle) throw new Error(`Fixture: cạnh ${id} khác bản đã đọc`)
}
const IF_NODE = {
  id: 'node-if-group-search', blockId: 2838, blockName: 'if_else', systemType: 'ifElse', label: 'Tìm theo từ khóa?', position: { x: 130, y: -120 },
  config: { condition: 'Array.isArray(vars.findDataGroupPasses) && vars.findDataGroupPasses.length > 0 && !!vars.findDataGroupPasses[0] && vars.findDataGroupPasses[0].mode === "group_search"' }
}
const LOOP_NODE = {
  id: 'node-group-pass-loop', blockId: LOOP_BLOCK_ID, blockName: 'loop', systemType: 'loop', label: 'Lặp từng từ khóa', position: { x: 260, y: -240 },
  config: { loopType: 'forEach', itemsExpr: 'vars.findDataGroupPasses' }
}
const KW_NODE = {
  id: 'node-open-group-keyword-search', blockId: KW_ID_TOKEN, blockName: KW_BLOCK.legacyName, config: {}, label: 'Tìm từ khóa trong group',
  position: { x: 390, y: -360 }
}
const SEARCH_CHAIN = FEED_CHAIN.map(([id, blockId, blockName, label], index) => ({
  id: id.replace(/^node-/, 'node-gs-'), blockId, blockName, config: {}, label: `${label} (tìm từ khóa)`, position: { x: 520 + index * 260, y: -360 }
}))
const MERGE_NODE = {
  id: 'node-merge-group-search', blockId: 2840, blockName: 'merge', systemType: 'merge', label: 'Gộp', position: { x: 1430, y: 180 }, config: { mode: 'any' }
}
const ADDED_NODES = [IF_NODE, LOOP_NODE, KW_NODE, ...SEARCH_CHAIN, MERGE_NODE]
for (const node of ADDED_NODES) if (nodeById(node.id)) throw new Error(`Fixture: workflow đã có node ${node.id}`)
const NEW_NODES = [...WF.nodes, ...ADDED_NODES]
const chainEdges = [KW_NODE, ...SEARCH_CHAIN].slice(1).map((node, index, list) => {
  const prev = index === 0 ? KW_NODE : list[index - 1]
  return { id: `e-${prev.id.replace(/^node-/, '')}-${node.id.replace(/^node-/, '')}`, source: prev.id, target: node.id }
})
const NEW_EDGES = [
  ...WF.edges.filter(edge => !REMOVED_EDGES.includes(edge.id)),
  { id: 'e-open-group-if-group-search', source: 'node-open-group', target: IF_NODE.id },
  { id: 'e-if-group-search-sort-false', source: IF_NODE.id, sourceHandle: 'false', target: 'node-sort-posts' },
  { id: 'e-if-group-search-loop-true', source: IF_NODE.id, sourceHandle: 'true', target: LOOP_NODE.id },
  { id: 'e-group-pass-loop-body', source: LOOP_NODE.id, sourceHandle: 'body', target: KW_NODE.id },
  ...chainEdges,
  { id: 'e-group-pass-loop-done-merge', source: LOOP_NODE.id, sourceHandle: 'done', target: MERGE_NODE.id },
  { id: 'e-extract-comments-merge', source: 'node-extract-comments', target: MERGE_NODE.id },
  { id: 'e-merge-group-search-open-members', source: MERGE_NODE.id, target: 'node-open-members' }
]
const NEW_VARS = [
  { default: false, label: 'Tìm bài viết theo từ khóa trong group', name: 'isFindInGroupByKeywords', type: 'boolean' },
  { default: '', label: 'Từ khóa tìm trong group', name: 'groupSearchKeywords', type: 'string' },
  { default: false, label: 'Mới đây nhất (tìm trong group)', name: 'groupSearchRecentOnly', type: 'boolean' },
  { default: 'all', label: 'Ngày đăng theo năm (tìm trong group)', name: 'groupSearchPostYear', type: 'string' }
]
for (const item of NEW_VARS) {
  if (WF.variablesSchema.some(existing => existing.name === item.name) || item.name in WF.defaultVariables) throw new Error(`Fixture: workflow đã có biến ${item.name}`)
}
const NEW_SCHEMA = [...WF.variablesSchema, ...NEW_VARS]
const NEW_DEFAULTS = { ...WF.defaultVariables, ...Object.fromEntries(NEW_VARS.map(item => [item.name, item.default])) }

const sqlText = value => `'${String(value).replace(/'/g, "''")}'`
const sqlJson = value => `${sqlText(JSON.stringify(value))}::jsonb`
// Node / cạnh mới với id block mới thay vào chỗ đánh dấu (id chỉ biết sau khi chèn).
const nodesWithKwId = idExpr => `replace(${sqlText(JSON.stringify(NEW_NODES))}, '"${KW_ID_TOKEN}"', (${idExpr})::text)::jsonb`
const KW_ID_SQL = `SELECT id FROM public.auto_blocks WHERE name = ${sqlText(KW_BLOCK.name)}`
const legacyBlockMd5s = LIVE.legacy.blocks

const preChecks = `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v752_%') THEN
      RAISE EXCEPTION 'V752 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.auto_engine_workflows') IS NULL THEN RAISE EXCEPTION 'V752 cần V556–V560 (workflow engine Facebook)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_workflows WHERE purpose = ${sqlText(PURPOSE)} AND workflow_id = ${WF.id} AND is_active) THEN
    RAISE EXCEPTION 'V752: workflow engine của ${PURPOSE} không còn là ${WF.id}';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_workflows w
   WHERE w.id = ${WF.id} AND w.name = ${sqlText(WF.name)} AND md5(w.nodes::text || w.edges::text) = '${WF.md5}'
     AND md5(w.variables_schema::text || w.default_variables::text) = '${WF.varsMd5}';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V752: workflow ${WF.id} khác bản đã đọc (md5 ${WF.md5}), đọc lại và sinh lại'; END IF;
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND name = ${sqlText(block.name)} AND md5(code) = '${block.oldMd5}') THEN
    RAISE EXCEPTION 'V752: block ${block.id} khác bản đã đọc (md5 ${block.oldMd5}), đọc lại và sinh lại';
  END IF;`).join('\n')}
${UNCHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND name = ${sqlText(block.name)} AND md5(code) = '${block.md5}') THEN
    RAISE EXCEPTION 'V752: block ${block.id} khác bản đã đọc (md5 ${block.md5})';
  END IF;`).join('\n')}
  IF (SELECT count(*) FROM public.auto_blocks WHERE kind = 'system' AND ((id = 2838 AND system_type = 'ifElse') OR (id = ${LOOP_BLOCK_ID} AND system_type = 'loop')
      OR (id = 2840 AND system_type = 'merge'))) <> 3 THEN
    RAISE EXCEPTION 'V752: không thấy đủ block hệ thống if / loop / merge của engine (2838 / ${LOOP_BLOCK_ID} / 2840)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id IN (${CHANGED.map(block => block.id).join(', ')})) THEN
    RAISE EXCEPTION 'V752: block tìm data group đã có dòng danh mục bước (V752 coi là bước đọc), xem lại trước khi chạy';
  END IF;`

const legacyUnchanged = `  -- Bộ cũ không được đổi.
  IF NOT EXISTS (SELECT 1 FROM public.auto_workflows WHERE id = ${LIVE.legacy.workflowId} AND md5(nodes::text || edges::text) = '${LIVE.legacy.workflowMd5}')
     OR NOT EXISTS (SELECT 1 FROM public.auto_workflows WHERE id = ${LIVE.legacy.testWorkflowId} AND md5(nodes::text || edges::text) = '${LIVE.legacy.testWorkflowMd5}')
     OR (SELECT count(*) FROM public.auto_blocks WHERE ${legacyBlockMd5s.map(block => `(id = ${block.id} AND md5(code) = '${block.md5}')`).join(' OR ')}) <> ${legacyBlockMd5s.length} THEN
    RAISE EXCEPTION 'V752: workflow / block bộ cũ đã đổi (V752 không đụng bộ cũ)';
  END IF;`

const migration = `-- V752: "Tìm kiếm data trong group" (Facebook) tìm bài viết theo từ khóa bên trong từng group: mỗi từ khóa mở trang tìm kiếm của group, áp bộ lọc
-- "Mới đây nhất" / "Ngày đăng" theo năm, tải bài viết + comment trả về; data tìm được ghi kèm từ khóa (valueKeywords, searchKeyword).
-- Chỉ workflow engine ${WF.id}: nhánh tìm theo từ khóa (if 2838 → vòng lặp ${LOOP_BLOCK_ID} → merge 2840, node "Tìm từ khóa trong group" dùng block mới "${KW_BLOCK.name}"),
-- block ${CHANGED.map(block => block.id).join(' / ')} đổi code, biến mới ${NEW_VARS.map(item => item.name).join(', ')}. Bộ cũ (workflow ${LIVE.legacy.workflowId} / ${LIVE.legacy.testWorkflowId},
-- block ${legacyBlockMd5s[0].id}–${legacyBlockMd5s[legacyBlockMd5s.length - 1].id}) không đổi. App chưa gửi biến tìm theo từ khóa: đi nhánh false, đúng chuỗi node như trước.
-- SINH TỪ scripts/build-v752-sql.cjs (nguồn guard: scripts/fixtures/engine-v2-facebook/v752-live-20261210.json), không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Desktop nạp workflow / block khi mở lượt. Block mới không phải mốc gửi nên không có
-- dòng danh mục bước (engine coi là bước đọc). Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
${preChecks}
  IF EXISTS (SELECT 1 FROM public.auto_blocks WHERE name = ${sqlText(KW_BLOCK.name)}) THEN
    RAISE EXCEPTION 'V752: đã có block "${KW_BLOCK.name}" (lần chạy trước để lại?), dọn trước rồi chạy lại';
  END IF;
END $pre$;

-- 1. Block mới (chỉ đọc trang, không phải mốc gửi).
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES (${sqlText(KW_BLOCK.name)}, ${sqlText(KW_BLOCK.description)}, ${sqlText(KW_BLOCK.icon)}, 'facebook', 'js', ${TAG}${KW_CODE}${TAG},
        '[]'::jsonb, ${sqlJson(KW_BLOCK.outputSchema)}, '{}'::jsonb, true);

-- 2. Code block engine.
${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${TAG}${block.code}${TAG}, updated_at = now()
 WHERE id = ${block.id} AND md5(code) = '${block.oldMd5}';`).join('\n')}

-- 3. Workflow ${WF.id}: nhánh tìm theo từ khóa, biến mới (mặc định tắt).
UPDATE public.auto_workflows w
   SET nodes = ${nodesWithKwId(KW_ID_SQL)},
       edges = ${sqlJson(NEW_EDGES)},
       variables_schema = ${sqlJson(NEW_SCHEMA)},
       default_variables = ${sqlJson(NEW_DEFAULTS)},
       updated_at = now()
 WHERE w.id = ${WF.id} AND md5(w.nodes::text || w.edges::text) = '${WF.md5}';

DO $post$
DECLARE v_kw bigint;
BEGIN
  SELECT id INTO v_kw FROM public.auto_blocks WHERE name = ${sqlText(KW_BLOCK.name)} AND md5(code) = '${KW_MD5}' AND kind = 'js';
  IF v_kw IS NULL THEN RAISE EXCEPTION 'V752 postflight: không thấy block mới đúng code (md5 ${KW_MD5})'; END IF;
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND md5(code) = '${block.md5}') THEN
    RAISE EXCEPTION 'V752 postflight: block ${block.id} không phải bản mới (md5 ${block.md5})';
  END IF;`).join('\n')}
  IF NOT EXISTS (SELECT 1 FROM public.auto_workflows w WHERE w.id = ${WF.id}
                    AND w.nodes = ${nodesWithKwId('v_kw')}
                    AND w.edges = ${sqlJson(NEW_EDGES)}
                    AND w.variables_schema = ${sqlJson(NEW_SCHEMA)}
                    AND w.default_variables = ${sqlJson(NEW_DEFAULTS)}) THEN
    RAISE EXCEPTION 'V752 postflight: workflow ${WF.id} không phải bản mới';
  END IF;
${legacyUnchanged}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V752: workflow engine ${WF.id} về bản trước (bỏ nhánh tìm theo từ khóa, biến mới), block ${CHANGED.map(block => block.id).join(' / ')} về code cũ,
-- xoá block "${KW_BLOCK.name}". Chỉ chạy khi workflow và các block đang đúng bản V752 (đã ai sửa sau V752 thì dừng, không ghi đè). Bộ cũ không đổi.
-- Lượt tìm data đang chạy dở lúc gỡ: lượt đó đã nạp workflow nên chạy hết theo bản V752. SINH TỪ scripts/build-v752-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_kw bigint;
BEGIN
  SELECT id INTO v_kw FROM public.auto_blocks WHERE name = ${sqlText(KW_BLOCK.name)} AND md5(code) = '${KW_MD5}';
  IF v_kw IS NULL THEN RAISE EXCEPTION 'Gỡ V752: không thấy block "${KW_BLOCK.name}" đúng bản V752, không ghi đè'; END IF;
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND md5(code) = '${block.md5}') THEN
    RAISE EXCEPTION 'Gỡ V752: block ${block.id} không phải bản V752 (md5 ${block.md5}), không ghi đè';
  END IF;`).join('\n')}
  IF NOT EXISTS (SELECT 1 FROM public.auto_workflows w WHERE w.id = ${WF.id} AND w.nodes = ${nodesWithKwId('v_kw')} AND w.edges = ${sqlJson(NEW_EDGES)}) THEN
    RAISE EXCEPTION 'Gỡ V752: workflow ${WF.id} không phải bản V752 (đã có sửa khác), không ghi đè';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = v_kw) THEN
    RAISE EXCEPTION 'Gỡ V752: block "${KW_BLOCK.name}" đã có dòng danh mục bước, gỡ dòng đó trước';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_workflows w, jsonb_array_elements(w.nodes) n WHERE w.id <> ${WF.id} AND (n->>'blockId') = v_kw::text) THEN
    RAISE EXCEPTION 'Gỡ V752: block "${KW_BLOCK.name}" còn được workflow khác dùng';
  END IF;
END $pre$;

UPDATE public.auto_workflows
   SET nodes = ${sqlJson(WF.nodes)}, edges = ${sqlJson(WF.edges)}, variables_schema = ${sqlJson(WF.variablesSchema)},
       default_variables = ${sqlJson(WF.defaultVariables)}, updated_at = now()
 WHERE id = ${WF.id};
${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${TAG}${block.oldCode}${TAG}, updated_at = now()
 WHERE id = ${block.id} AND md5(code) = '${block.md5}';`).join('\n')}
DELETE FROM public.auto_blocks WHERE name = ${sqlText(KW_BLOCK.name)} AND md5(code) = '${KW_MD5}';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_workflows w WHERE w.id = ${WF.id} AND md5(w.nodes::text || w.edges::text) = '${WF.md5}'
                    AND md5(w.variables_schema::text || w.default_variables::text) = '${WF.varsMd5}') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: workflow ${WF.id} chưa về bản trước V752';
  END IF;
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND md5(code) = '${block.oldMd5}') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block ${block.id} chưa về code cũ';
  END IF;`).join('\n')}
  IF EXISTS (SELECT 1 FROM public.auto_blocks WHERE name = ${sqlText(KW_BLOCK.name)}) THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block "${KW_BLOCK.name}" vẫn còn';
  END IF;
END $post$;

COMMIT;
`

module.exports = {
  NAME, ROLLBACK_NAME, LIVE, WF, CHANGED, UNCHANGED, KW_BLOCK, KW_CODE, KW_MD5, KW_ID_TOKEN, IF_NODE, LOOP_NODE, KW_NODE, SEARCH_CHAIN, MERGE_NODE,
  NEW_NODES, NEW_EDGES, NEW_VARS,
  NEW_SCHEMA, NEW_DEFAULTS, checkBlockCode, migration, rollback
}
if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) { console.error(`${file} khác bản sinh, chạy lại bộ sinh`); process.exit(1) }
    }
    console.log('V752: migration / bản gỡ khớp bộ sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    console.log(`V752: block mới ${KW_MD5}; ${CHANGED.map(block => `${block.id} ${block.oldMd5.slice(0, 8)} → ${block.md5.slice(0, 8)}`).join(', ')}; migration ${md5(migration)}, rollback ${md5(rollback)}`)
  }
}
