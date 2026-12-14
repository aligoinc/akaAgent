#!/usr/bin/env node
'use strict'
// V743: Cafeland, sửa sau khi thử bằng app thật trên trang thật 09/12/2026: trang bắt buộc "Số người tối đa" khi cho thuê Phòng trọ và
// "Thời hạn thuê tối thiểu" khi cho thuê Nhà phố / Nhà riêng / Biệt thự / Văn phòng (block điền, chọn đơn vị Tháng); phòng ngủ app tách ô bắt buộc
// (căn hộ) và không bắt buộc, block điền cả hai vào ô "Phòng ngủ" của trang. Bộ trường trong DB đi cùng ở V744 (build-v744-sql.cjs).
// ĐÃ APPLY akachat 14:17 VN 09/12/2026 (sổ 20261209071700, md5 sổ = file 7d911679…): không sinh lại, module đọc lại file đã apply
// (scripts/listing-post/block-fix-sql.cjs frozenFix). Kiểm file còn đúng bản đã apply: node scripts/build-v743-sql.cjs --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.frozenFix('V743')

if (require.main === module) {
  console.log(`${module.exports.NAME}.sql đúng bản đã apply (${module.exports.CHANGED.length} block)`)
  if (!process.argv.includes('--check')) { console.error('V743 đã apply, không sinh lại. Sửa block: viết bản sửa mới bằng scripts/listing-post/block-fix-sql.cjs'); process.exit(1) }
}
