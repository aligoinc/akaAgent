#!/usr/bin/env node
'use strict'
// V745: Cafeland, sửa sau khi chạy lại bằng app thật 09/12/2026 (sau V743 + V744): nhóm ảnh "Hình ảnh chung" chọn theo tên (mã khác nhau theo loại
// BĐS: plan; văn phòng office_amenities; kho, xưởng warehouse_common_area); hộp chọn địa chỉ mở trước khi trang tải xong danh sách thì đứng
// "Đang tải" mãi, đứng quá 6 giây (danh sách đường 25 giây) thì đóng hộp, mở lại.
// ĐÃ APPLY akachat 14:52:37 VN 09/12/2026 (sổ 20261209075237, md5 sổ = file fffff5e2…): không sinh lại, module đọc lại file đã apply
// (scripts/listing-post/block-fix-sql.cjs frozenFix). Kiểm file còn đúng bản đã apply: node scripts/build-v745-sql.cjs --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.frozenFix('V745')

if (require.main === module) {
  console.log(`${module.exports.NAME}.sql đúng bản đã apply (${module.exports.CHANGED.length} block)`)
  if (!process.argv.includes('--check')) { console.error('V745 đã apply, không sinh lại. Sửa block: viết bản sửa mới bằng scripts/listing-post/block-fix-sql.cjs'); process.exit(1) }
}
