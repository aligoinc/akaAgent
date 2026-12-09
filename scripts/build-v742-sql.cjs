#!/usr/bin/env node
'use strict'
// V742: sửa code block "[engine] web_post_*" sau khi thử bằng app thật trên trang thật 09/12/2026 (Batdongsan: phần sau của form không đợi ô
// "Pháp lý", danh sách quận / phường đang tải thì đợi; Nhà Tốt: cú bấm vào ô địa chỉ bị mất thì bấm lại).
// ĐÃ APPLY akachat 13:36:53 VN 09/12/2026 (sổ 20261209063653, md5 sổ = file 079d2e7c…): không sinh lại, module đọc lại file đã apply
// (scripts/listing-post/block-fix-sql.cjs frozenFix). Sửa block tiếp: viết bản sửa mới (build-v743-sql.cjs).
// Kiểm file còn đúng bản đã apply: node scripts/build-v742-sql.cjs --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.frozenFix('V742')

if (require.main === module) {
  // frozenFix đã kiểm md5 file; tới được đây là file đúng bản đã apply.
  console.log(`${module.exports.NAME}.sql đúng bản đã apply (${module.exports.CHANGED.length} block)`)
  if (!process.argv.includes('--check')) { console.error('V742 đã apply, không sinh lại. Sửa block: node scripts/build-v743-sql.cjs'); process.exit(1) }
}
