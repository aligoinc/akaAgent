#!/usr/bin/env node
'use strict'
// V745: Cafeland, sửa sau khi chạy lại bằng app thật 09/12/2026 (sau V743 + V744):
//   - Ảnh: nhóm "Hình ảnh chung" có mã khác nhau theo loại BĐS (plan; văn phòng office_amenities; kho, xưởng warehouse_common_area), block chọn theo
//     tên thay vì mã plan (văn phòng / kho xưởng báo "Không gán được nhóm cho ảnh").
//   - Địa chỉ: block mở hộp chọn tỉnh trước khi trang tải xong danh sách thì trang đứng "Đang tải" mãi (quá 90 giây, WP05); đứng quá 6 giây
//     (danh sách đường 25 giây) thì đóng hộp, mở lại.
// Chỉ dữ liệu (auto_blocks.code). Bộ sinh: scripts/listing-post/block-fix-sql.cjs (so code mới với code đang chạy V740 + V742 + V743).
// Ghi file: node scripts/build-v745-sql.cjs; so file với bộ sinh: --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.buildBlockFix({
  version: 'V745',
  name: 'migration_v745_listing_post_cafeland_photos_address',
  rollback: 'rollback_v745_listing_post_cafeland_photos_address',
  generator: 'scripts/build-v745-sql.cjs',
  title: 'LISTING POST CAFELAND PHOTOS ADDRESS',
  notes: [
    'Cafeland: chọn nhóm ảnh "Hình ảnh chung" theo tên (mã khác nhau theo loại BĐS); hộp chọn địa chỉ đứng "Đang tải" quá lâu thì đóng, mở lại.'
  ]
})

if (require.main === module) F.writeFix(module.exports)
