'use strict'
// Bộ trường của từng trang đăng tin (private.auto_listing_site_specs) sau V738. App ưu tiên bộ trường trong DB hơn bản trong code
// (src/main/data/repositories/listingPostRepository.ts getListingSiteSpecs, đọc lúc đăng nhập), nên sửa bộ trường trong
// src/shared/listingPost.ts thì phải có migration cập nhật dòng của trang đó. Bộ trường đang chạy trên production = dòng V738 p2 gieo rồi lần lượt
// các bản sửa đã apply (APPLIED_SPEC_FIXES, kiểm md5 từng file). Thêm bản sửa mới: scripts/build-v<số>-sql.cjs gọi buildSpecFix; apply xong thì
// thêm file vào APPLIED_SPEC_FIXES và đóng băng bộ sinh của bản đó (đọc lại file đã apply).
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const quote = text => `'${String(text).replace(/'/g, "''")}'`
const OLD = 'specold'
const NEW = 'specnew'

const V738_P2 = { version: 'V738 p2', file: 'migrations/migration_v738_listing_post_p2.sql', md5: '4b1230cdda7711840123ff02e876ed7f' }
/** Bản sửa bộ trường đã apply, theo thứ tự apply. */
const APPLIED_SPEC_FIXES = [
  { version: 'V744', file: 'migrations/migration_v744_listing_post_cafeland_spec.sql', md5: 'acc905329c9bfcdfda4cbc9f586e6689',
    rollback: 'migrations/rollback_v744_listing_post_cafeland_spec.sql' },
  { version: 'V747', file: 'migrations/migration_v747_listing_post_guland_spec.sql', md5: 'ce9c387985c67df1ab571b2d73488997',
    rollback: 'migrations/rollback_v747_listing_post_guland_spec.sql' }
]

function readChecked(item) {
  const text = fs.readFileSync(path.join(ROOT, item.file), 'utf8')
  if (md5(text) !== item.md5) throw new Error(`${item.file} khác bản ${item.version} đã apply (md5 ${md5(text)})`)
  return text
}

/** Bộ trường V738 p2 gieo: { site: spec }. */
function seededSpecs() {
  const text = readChecked(V738_P2)
  const out = {}
  for (const match of text.matchAll(/\('([a-z]+)', \d+, \$spec\$([\s\S]*?)\$spec\$::jsonb\)/g)) out[match[1]] = JSON.parse(match[2])
  if (!Object.keys(out).length) throw new Error('không đọc được bộ trường V738 p2')
  return out
}

/** Các câu UPDATE của một bản sửa bộ trường: [{ site, from, to }]. */
function fixUpdates(text) {
  const out = []
  const re = new RegExp(`UPDATE private\\.auto_listing_site_specs SET spec = \\$${NEW}\\$([\\s\\S]*?)\\$${NEW}\\$::jsonb, version = \\d+, updated_at = clock_timestamp\\(\\)\\n WHERE site = '([a-z]+)' AND spec = \\$${OLD}\\$([\\s\\S]*?)\\$${OLD}\\$::jsonb;`, 'g')
  for (const match of text.matchAll(re)) out.push({ site: match[2], from: JSON.parse(match[3]), to: JSON.parse(match[1]) })
  return out
}

const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
/** So như jsonb: thứ tự khoá không tính. */
function canon(value) {
  if (Array.isArray(value)) return value.map(canon)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canon(value[key])]))
  return value
}

/** Bộ trường đang chạy sau V738 p2 và `count` bản sửa đầu của APPLIED_SPEC_FIXES (mặc định tất cả). */
function appliedSpecs(count = APPLIED_SPEC_FIXES.length) {
  const state = seededSpecs()
  for (const fix of APPLIED_SPEC_FIXES.slice(0, count)) {
    const updates = fixUpdates(readChecked(fix))
    if (!updates.length) throw new Error(`${fix.file}: không đọc được câu UPDATE`)
    for (const update of updates) {
      if (!state[update.site] || !same(state[update.site], update.from)) throw new Error(`${fix.version} ${update.site}: bộ trường trước khác bản đang chạy`)
      state[update.site] = update.to
    }
  }
  return state
}

/** Bộ trường trong code (src/shared/listingPost.ts DEFAULT_LISTING_SITE_SPECS), dạng JSON như lúc ghi vào DB. */
function codeSpecs() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-fix-'))
  try {
    buildSync({ stdin: { contents: `export * from './src/shared/listingPost'`, resolveDir: ROOT }, outfile: path.join(tmp, 'm.cjs'), bundle: true,
      platform: 'node', logLevel: 'silent' })
    const m = require(path.join(tmp, 'm.cjs'))
    return Object.fromEntries(m.LISTING_SITES.filter(site => m.DEFAULT_LISTING_SITE_SPECS[site])
      .map(site => [site, JSON.parse(JSON.stringify(m.DEFAULT_LISTING_SITE_SPECS[site]))]))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/** Trang có bộ trường trong code khác bản đang chạy. */
function changedSpecs() {
  const base = appliedSpecs()
  const code = codeSpecs()
  return Object.keys(code).filter(site => !base[site] || !same(base[site], code[site]))
    .map(site => ({ site, from: base[site], to: code[site] }))
}

/**
 * Câu SQL sửa bộ trường (đặt trong migration, sau phần sửa block nếu có): { pre, body, post, rollbackPre, rollbackBody, rollbackPost, changed }.
 * label: tên bản sửa ('V744') để ghi trong câu báo lỗi.
 */
function specFixSql(label) {
  const changed = changedSpecs()
  const dq = (tag, value) => {
    const text = JSON.stringify(value)
    if (text.includes(`$${tag}$`)) throw new Error(`bộ trường chứa thẻ $${tag}$`)
    return `$${tag}$${text}$${tag}$`
  }
  const guard = (msg, pick) => changed.map(item => `  IF (SELECT spec FROM private.auto_listing_site_specs WHERE site = ${quote(item.site)}) IS DISTINCT FROM ${dq(OLD, pick(item))}::jsonb THEN
    RAISE EXCEPTION '${msg} ${item.site}';
  END IF;`).join('\n')
  const update = (item, to, from) => `UPDATE private.auto_listing_site_specs SET spec = ${dq(NEW, to)}::jsonb, version = ${Number(to.version) || 1}, updated_at = clock_timestamp()
 WHERE site = ${quote(item.site)} AND spec = ${dq(OLD, from)}::jsonb;`
  return {
    changed,
    pre: guard(`${label}: bộ trường khác bản đang chạy:`, item => item.from),
    body: changed.map(item => update(item, item.to, item.from)).join('\n\n'),
    post: guard(`${label} postflight: bộ trường`, item => item.to),
    rollbackPre: guard(`Gỡ ${label}: bộ trường khác bản ${label}:`, item => item.to),
    rollbackBody: changed.map(item => update(item, item.from, item.to)).join('\n\n'),
    rollbackPost: guard(`Gỡ ${label} postflight: bộ trường`, item => item.from)
  }
}

/** Bản sửa bộ trường đã apply, đọc lại từ file (không sinh lại): { NAME, ROLLBACK, SQL, ROLLBACK_SQL, changed }. */
function frozenSpecFix(version) {
  const fix = APPLIED_SPEC_FIXES.find(item => item.version === version)
  if (!fix) throw new Error(`${version} không có trong APPLIED_SPEC_FIXES`)
  const SQL = readChecked(fix)
  return { NAME: path.basename(fix.file, '.sql'), ROLLBACK: path.basename(fix.rollback, '.sql'), SQL,
    ROLLBACK_SQL: fs.readFileSync(path.join(ROOT, fix.rollback), 'utf8'), changed: fixUpdates(SQL) }
}

module.exports = { V738_P2, APPLIED_SPEC_FIXES, frozenSpecFix, seededSpecs, appliedSpecs, codeSpecs, changedSpecs, specFixSql, fixUpdates, canon, same, md5 }
