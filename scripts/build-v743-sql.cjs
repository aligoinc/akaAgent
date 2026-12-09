#!/usr/bin/env node
'use strict'
// V743: Cafeland, sửa sau khi thử bằng app thật trên trang thật 09/12/2026: trang bắt buộc "Số người tối đa" khi cho thuê Phòng trọ và
// "Thời hạn thuê tối thiểu" khi cho thuê Nhà phố / Nhà riêng / Biệt thự / Văn phòng (app thêm hai ô riêng của Cafeland, block điền, chọn
// đơn vị Tháng); phòng ngủ app tách ô bắt buộc (căn hộ) và không bắt buộc, block điền cả hai vào ô "Phòng ngủ" của trang.
// Chỉ dữ liệu (auto_blocks.code). Bộ sinh: scripts/listing-post/block-fix-sql.cjs (so code mới với code đang chạy V740 + V742).
// Ghi file: node scripts/build-v743-sql.cjs; so file với bộ sinh: --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.buildBlockFix({
  version: 'V743',
  name: 'migration_v743_listing_post_cafeland_rent_fields',
  rollback: 'rollback_v743_listing_post_cafeland_rent_fields',
  generator: 'scripts/build-v743-sql.cjs',
  title: 'LISTING POST CAFELAND RENT FIELDS',
  notes: [
    'Cafeland: điền "Số người tối đa" (cho thuê Phòng trọ) và "Thời hạn thuê tối thiểu" (cho thuê Nhà phố / Nhà riêng / Biệt thự / Văn phòng,',
    'đơn vị Tháng); phòng ngủ lấy cả ô không bắt buộc của app.'
  ]
})

if (require.main === module) F.writeFix(module.exports)
