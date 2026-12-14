#!/usr/bin/env node
'use strict'
// V744: bộ trường Cafeland trong DB (private.auto_listing_site_specs) theo bản trong code, đi cùng V743 (block): app ưu tiên bộ trường trong DB nên
// V743 một mình chưa đủ. Thêm hai ô riêng của Cafeland ("Số người tối đa", "Thời hạn thuê tối thiểu (tháng)") và tách phòng ngủ bắt buộc ở căn hộ
// (mục 13.1 đợt 3). ĐÃ APPLY akachat 14:21:42 VN 09/12/2026 (sổ 20261209072142, md5 sổ = file acc90532…): không sinh lại, module đọc lại file
// đã apply (scripts/listing-post/spec-fix-sql.cjs frozenSpecFix). Kiểm file còn đúng bản đã apply: node scripts/build-v744-sql.cjs --check.
const S = require('./listing-post/spec-fix-sql.cjs')

module.exports = S.frozenSpecFix('V744')

if (require.main === module) {
  console.log(`${module.exports.NAME}.sql đúng bản đã apply (${module.exports.changed.map(item => item.site).join(', ')})`)
  if (!process.argv.includes('--check')) { console.error('V744 đã apply, không sinh lại. Sửa bộ trường: viết bản sửa mới bằng scripts/listing-post/spec-fix-sql.cjs'); process.exit(1) }
}
