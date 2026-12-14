#!/usr/bin/env node
'use strict'
// V747: bộ trường Guland trong DB (private.auto_listing_site_specs) theo bản trong code: tiêu đề không được có đường dẫn / link, "Thời gian đã xây"
// chỉ nhận số nguyên 1–50 (đúng luật trang kiểm lúc bấm Đăng tin, đọc code trang 09/12/2026), để form chặn lúc lưu thay vì chạy rồi mới lỗi.
// App cũ bỏ qua khoá mới (noLink, integer) nên vẫn đọc được bộ trường; khoảng 1–50 thì mọi bản app đều kiểm.
// ĐÃ APPLY akachat 18:04:35 VN 09/12/2026 (sổ 20261209110435, md5 sổ = file ce9c3879…): không sinh lại, module đọc lại file đã apply
// (scripts/listing-post/spec-fix-sql.cjs frozenSpecFix). Kiểm file còn đúng bản đã apply: node scripts/build-v747-sql.cjs --check.
const S = require('./listing-post/spec-fix-sql.cjs')

module.exports = S.frozenSpecFix('V747')

if (require.main === module) {
  console.log(`${module.exports.NAME}.sql đúng bản đã apply (${module.exports.changed.map(item => item.site).join(', ')})`)
  if (!process.argv.includes('--check')) { console.error('V747 đã apply, không sinh lại. Sửa bộ trường: viết bản sửa mới bằng scripts/listing-post/spec-fix-sql.cjs'); process.exit(1) }
}
