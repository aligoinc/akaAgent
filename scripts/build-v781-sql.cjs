// V781 (14/12/2026). TikTok - Comment seeding: khung comment báo lỗi thì mở lại video, thử thêm một lần. Anh chốt 14/12 ("làm cách 2 đi").
// Thử bằng app dev 14/12: một lần TT07 "Không thấy ô bình luận dưới video" ở bài ảnh; ảnh lỗi cho thấy khung comment của TikTok hiện
// "Đã xảy ra lỗi. Vui lòng thử lại sau" (khối DivErrorContainer) thay cho danh sách comment; 7 phút sau chính bài đó comment được. TT07 đóng data
// nên lỗi tạm thời của TikTok làm mất người đó. V781: script mở khung comment nhận ra khung báo lỗi (element mới tiktok_comment_panel_error +
// chữ lỗi), block gõ comment mở lại video bằng link /video/<mã> rồi làm lại một lần; vẫn lỗi thì như cũ (TT07). Chưa gõ gì nên không gửi trùng.
// Chỉ dữ liệu: code khối [engine] tiktok_comment_type + một dòng auto_elements; không đổi mã lỗi, chính sách, câu cho khách.
// Code block dựng từ scripts/tiktok/blocks/ (bản V758 đóng băng ở scripts/tiktok/blocks/v758/).
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const v758 = require('./build-v758-sql.cjs')

const NAME = 'migration_v781_tiktok_comment_panel_retry'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
const BLOCK_DIR = path.join(__dirname, 'tiktok/blocks')

const base = v758.BLOCKS.find(b => b.name === '[engine] tiktok_comment_type')
const OLD_CODE = base.code
const OLD_MD5 = md5(OLD_CODE)
assert.equal(OLD_MD5, '06af915984ed61e643d138d5ebddb506', 'bản V758 trên production')

// Cùng cách ghép với bộ sinh V758.
const stripComments = text => text.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n')
const read = name => fs.readFileSync(path.join(BLOCK_DIR, name), 'utf8')
const COMMON = stripComments(read('page-common.js'))
const pageScript = name => JSON.stringify(COMMON + '\n' + stripComments(read(`${name}.page.js`)))
const BLOCK_COMMON = stripComments(read('block-common.js'))
let code = `// Sinh từ scripts/tiktok/blocks/${base.file}.block.js (+ block-common.js, ${Object.values(base.pages).map(p => `${p}.page.js`).join(', ')}), không sửa tay trong DB.\n`
  + BLOCK_COMMON + '\n' + read(`${base.file}.block.js`)
for (const [slot, page] of Object.entries(base.pages)) code = code.split(`__PAGE_${slot}__`).join(pageScript(page))
assert.ok(!/__PAGE_[A-Z]+__/.test(code))
assert.ok(!code.includes('$v781$'))
const NEW_CODE = code
const NEW_MD5 = md5(NEW_CODE)
assert.notEqual(NEW_MD5, OLD_MD5)
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)

const ELEMENT = {
  name: 'tiktok_comment_panel_error',
  xpath: `//*[contains(@class,'DivErrorContainer')]`,
  description: 'TikTok: khung báo lỗi "Đã xảy ra lỗi" thay cho danh sách comment'
}
const q = s => `'${String(s).replace(/'/g, "''")}'`

function sql(undo) {
  const [before, after] = undo ? [NEW_MD5, OLD_MD5] : [OLD_MD5, NEW_MD5]
  const body = undo ? OLD_CODE : NEW_CODE
  return `-- ${undo ? 'Gỡ ' : ''}V781. Sinh bằng scripts/build-v781-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v781\\_%') THEN
      RAISE EXCEPTION 'V781 đã có trong sổ';
    END IF;
  END IF;`}
  IF (SELECT count(*) FROM public.auto_blocks WHERE name='[engine] tiktok_comment_type') <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE name='[engine] tiktok_comment_type' AND md5(code)='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V781: block [engine] tiktok_comment_type đã thay đổi'; END IF;
  ${undo
    ? `DELETE FROM public.auto_elements WHERE name=${q(ELEMENT.name)} AND xpath=${q(ELEMENT.xpath)};`
    : `IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name=${q(ELEMENT.name)}) THEN RAISE EXCEPTION 'V781: element đã có'; END IF;
  INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin)
    VALUES (${q(ELEMENT.name)}, ${q(ELEMENT.xpath)}, ${q(ELEMENT.description)}, 'tiktok', true);`}

  UPDATE public.auto_blocks SET updated_at=now(), code=$v781$${body}$v781$
    WHERE name='[engine] tiktok_comment_type' AND md5(code)='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE name='[engine] tiktok_comment_type' AND md5(code)='${after}')
    OR (SELECT count(*) FROM public.auto_elements WHERE name=${q(ELEMENT.name)}) <> ${undo ? 0 : 1}
    THEN RAISE EXCEPTION 'V781: hậu kiểm không khớp'; END IF;${undo ? `
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name='${NAME}';
  END IF;` : ''}
END $patch$;
COMMIT;
`.replace(/\n +\n/g, '\n\n')
}

const migration = sql(false)
const rollback = sql(true)
if (require.main === module) {
  for (const [name, text] of [[NAME, migration], [ROLLBACK_NAME, rollback]]) {
    const file = path.join(__dirname, '..', 'migrations', name + '.sql')
    if (process.argv.includes('--check')) assert.equal(fs.readFileSync(file, 'utf8'), text)
    else fs.writeFileSync(file, text)
  }
  console.log('V781', OLD_MD5, '->', NEW_MD5, 'migration', md5(migration), 'rollback', md5(rollback), 'bytes', migration.length)
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, OLD_MD5, NEW_MD5, ELEMENT, migration, rollback, base }
