'use strict'
// Bản sửa code block "[engine] web_post_*" sau V740 (V740 đã apply nên không sửa file V740): mỗi bản là một migration chỉ dữ liệu, UPDATE
// auto_blocks.code có kiểm md5 trước / sau. Code đang chạy trên production = code INSERT của V740 rồi lần lượt các UPDATE của các bản sửa đã
// apply (APPLIED_FIXES, kiểm md5 từng file). Thêm bản sửa mới: viết scripts/build-v<số>-sql.cjs gọi buildBlockFix; apply xong thì thêm file
// vào APPLIED_FIXES và đóng băng bộ sinh của bản đó (đọc lại file đã apply, như build-v742-sql.cjs).
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '../..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const quote = text => `'${String(text).replace(/'/g, "''")}'`
const TAG = 'wpfix'

const V740 = { version: 'V740', file: 'migrations/migration_v740_listing_post_runner.sql', md5: '89d6fbe1f80b363365a358ecfdaff8e5' }
/** Bản sửa đã apply, theo thứ tự apply. */
const APPLIED_FIXES = [
  { version: 'V742', file: 'migrations/migration_v742_listing_post_block_fixes.sql', md5: '079d2e7c493cfb8c826d34f3a7cd184f',
    rollback: 'migrations/rollback_v742_listing_post_block_fixes.sql' },
  { version: 'V743', file: 'migrations/migration_v743_listing_post_cafeland_rent_fields.sql', md5: '7d9116790533e94d2609cde12171246a',
    rollback: 'migrations/rollback_v743_listing_post_cafeland_rent_fields.sql' },
  { version: 'V745', file: 'migrations/migration_v745_listing_post_cafeland_photos_address.sql', md5: 'fffff5e23beccaa7677c334a90a6f1dc',
    rollback: 'migrations/rollback_v745_listing_post_cafeland_photos_address.sql' },
  { version: 'V746', file: 'migrations/migration_v746_listing_post_bds_duration_wait.sql', md5: 'd9ceeef1e21c6698b96732bc42a79789',
    rollback: 'migrations/rollback_v746_listing_post_bds_duration_wait.sql' },
  { version: 'V750', file: 'migrations/migration_v750_listing_post_nhatot_bds_run_fixes.sql', md5: '96dac91970c2cab10f3f5a930a182bfd',
    rollback: 'migrations/rollback_v750_listing_post_nhatot_bds_run_fixes.sql' }
]

function readChecked(item) {
  const text = fs.readFileSync(path.join(ROOT, item.file), 'utf8')
  if (md5(text) !== item.md5) throw new Error(`${item.file} khác bản ${item.version} đã apply (md5 ${md5(text)})`)
  return text
}

/** Code block của V740 (câu INSERT) kèm md5 ở chốt postflight. */
function v740Blocks() {
  const text = readChecked(V740)
  const guard = {}
  for (const match of text.matchAll(/IF \(SELECT md5\(code\) FROM public\.auto_blocks WHERE name = '([^']+)'\) IS DISTINCT FROM '([0-9a-f]{32})'/g)) {
    guard[match[1]] = match[2]
  }
  const code = {}
  for (const match of text.matchAll(/INSERT INTO public\.auto_blocks \([^)]*\)\s*VALUES \('([^']+)',[\s\S]*?\$wpblock\$([\s\S]*?)\$wpblock\$/g)) {
    code[match[1]] = match[2]
  }
  for (const [name, m] of Object.entries(guard)) {
    if (code[name] === undefined || md5(code[name]) !== m) throw new Error(`${name}: không đọc được code V740 (md5 ${code[name] && md5(code[name])} / ${m})`)
  }
  return code
}

/** Các câu UPDATE của một bản sửa: [{ name, from, code }]. */
function fixUpdates(text) {
  const out = []
  const re = new RegExp(`UPDATE public\\.auto_blocks SET code = \\$${TAG}\\$([\\s\\S]*?)\\$${TAG}\\$, updated_at = now\\(\\)\\n WHERE name = '([^']+)' AND md5\\(code\\) = '([0-9a-f]{32})';`, 'g')
  for (const match of text.matchAll(re)) out.push({ name: match[2], from: match[3], code: match[1] })
  return out
}

/** Code block đang chạy sau V740 và `count` bản sửa đầu của APPLIED_FIXES (mặc định tất cả). */
function appliedBlocks(count = APPLIED_FIXES.length) {
  const state = v740Blocks()
  for (const fix of APPLIED_FIXES.slice(0, count)) {
    const updates = fixUpdates(readChecked(fix))
    if (!updates.length) throw new Error(`${fix.file}: không đọc được câu UPDATE`)
    for (const update of updates) {
      if (state[update.name] === undefined || md5(state[update.name]) !== update.from) throw new Error(`${fix.version} ${update.name}: md5 trước khác bản đang chạy`)
      state[update.name] = update.code
    }
  }
  return state
}

/** Bản sửa đã apply, đọc lại từ file (không sinh lại): như buildBlockFix trả. */
function frozenFix(version) {
  const index = APPLIED_FIXES.findIndex(fix => fix.version === version)
  if (index < 0) throw new Error(`${version} không có trong APPLIED_FIXES`)
  const fix = APPLIED_FIXES[index]
  const base = appliedBlocks(index)
  const SQL = readChecked(fix)
  const CHANGED = fixUpdates(SQL).map(update => ({ name: update.name, from: update.from, to: md5(update.code), code: update.code, old: base[update.name] }))
  return {
    NAME: path.basename(fix.file, '.sql'),
    ROLLBACK: path.basename(fix.rollback, '.sql'),
    SQL,
    ROLLBACK_SQL: fs.readFileSync(path.join(ROOT, fix.rollback), 'utf8'),
    CHANGED,
    APPLIED: Object.fromEntries(Object.entries(base).map(([name, code]) => [name, md5(code)])),
    AFTER: Object.fromEntries(Object.entries(appliedBlocks(index + 1)).map(([name, code]) => [name, md5(code)]))
  }
}

/**
 * Sinh bản sửa mới: so code hiện tại (scripts/listing-post/blocks qua build-v740-sql.cjs) với code đang chạy (V740 + APPLIED_FIXES).
 * opts: { version: 'V743', name, rollback, generator (đường dẫn bộ sinh), title, notes: string[] (dòng chú thích đầu file) }.
 */
function buildBlockFix(opts) {
  const V = require('../build-v740-sql.cjs')
  const base = appliedBlocks()
  const after = APPLIED_FIXES.length ? APPLIED_FIXES[APPLIED_FIXES.length - 1].version : V740.version
  const running = [V740.version, ...APPLIED_FIXES.map(fix => fix.version)].join(' + ')
  const CHANGED = []
  for (const block of V.BLOCKS) {
    const old = base[block.name]
    if (old === undefined) throw new Error(`${block.name}: không có trong code đang chạy`)
    if (block.md5 !== md5(old)) CHANGED.push({ name: block.name, from: md5(old), to: block.md5, code: block.code, old })
  }
  if (!CHANGED.length) throw new Error(`không có block nào đổi so với ${running}`)
  for (const block of CHANGED) {
    if (block.code.includes(`$${TAG}$`) || block.old.includes(`$${TAG}$`)) throw new Error(`${block.name}: chứa thẻ dollar-quote`)
  }
  const dq = text => `$${TAG}$${text}$${TAG}$`
  const header = title => [
    `-- ${title} SINH TỪ ${opts.generator}, không sửa tay.`,
    ...opts.notes.map(line => `-- ${line}`),
    '-- Block đổi (md5 code trước → sau):',
    ...CHANGED.map(block => `--   ${block.name}: ${block.from} → ${block.to}`),
    `-- Chỉ dữ liệu (auto_blocks.code), không DDL nên PostgREST không nạp lại schema. Phải apply sau ${after}.`
  ].join('\n')
  const guard = (label, md5Of) => CHANGED.map(block => `  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = ${quote(block.name)}) IS DISTINCT FROM ${quote(md5Of(block))} THEN
    RAISE EXCEPTION '${label} ${block.name}';
  END IF;`).join('\n')
  const SQL = `${header(`${opts.version} ${opts.title}.`)}
-- Gỡ: ${opts.rollback}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${quote(opts.name)}) THEN
      RAISE EXCEPTION '${opts.version} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
${guard(`${opts.version}: code khác bản đang chạy (${running}):`, block => block.from)}
END $pre$;

${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${dq(block.code)}, updated_at = now()
 WHERE name = ${quote(block.name)} AND md5(code) = ${quote(block.from)};`).join('\n\n')}

DO $post$
BEGIN
${guard(`${opts.version} postflight: code`, block => block.to)}
END $post$;
COMMIT;
`
  const ROLLBACK_SQL = `${header(`GỠ ${opts.version}: trả code block về bản ${running}.`)}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${guard(`Gỡ ${opts.version}: code khác bản ${opts.version}:`, block => block.to)}
END $pre$;

${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${dq(block.old)}, updated_at = now()
 WHERE name = ${quote(block.name)} AND md5(code) = ${quote(block.to)};`).join('\n\n')}

DO $post$
BEGIN
${guard(`Gỡ ${opts.version} postflight: code`, block => block.from)}
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = ${quote(opts.name)};
  END IF;
END $post$;
COMMIT;
`
  return {
    NAME: opts.name,
    ROLLBACK: opts.rollback,
    SQL,
    ROLLBACK_SQL,
    CHANGED,
    APPLIED: Object.fromEntries(Object.entries(base).map(([name, code]) => [name, md5(code)])),
    AFTER: Object.fromEntries(V.BLOCKS.map(block => [block.name, block.md5]))
  }
}

/** Chạy bộ sinh: ghi file migration + bản gỡ, hoặc --check so file với bộ sinh. */
function writeFix(fix) {
  const target = path.join(ROOT, 'migrations', `${fix.NAME}.sql`)
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(target) && fs.readFileSync(target, 'utf8') === fix.SQL
    console.log(same ? `${fix.NAME}.sql khớp bộ sinh` : `${fix.NAME}.sql KHÁC bộ sinh`)
    process.exit(same ? 0 : 1)
  }
  fs.writeFileSync(target, fix.SQL)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${fix.ROLLBACK}.sql`), fix.ROLLBACK_SQL)
  console.log(`${fix.NAME}.sql md5 ${md5(fix.SQL)} (${(fix.SQL.length / 1024).toFixed(1)} KB)`)
  for (const block of fix.CHANGED) console.log(`  ${block.name}: ${block.from} → ${block.to}`)
}

module.exports = { APPLIED_FIXES, V740, appliedBlocks, frozenFix, buildBlockFix, writeFix, md5 }
