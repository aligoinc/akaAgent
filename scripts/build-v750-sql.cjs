#!/usr/bin/env node
'use strict'
// V750: ba lỗi tìm ra khi chạy thật "Copy từ nguồn" 09/12/2026 (app dev, chạy thử dừng trước nút đăng):
// - Nhà Tốt: hộp "Chọn địa chỉ" không mở trong cửa sổ chạy ngầm (2 / 2 lần, WP05 "address_modal"): phát thêm sự kiện focus / focusin khi bấm ô.
// - Nhà Tốt: nút "Bạn là" (Cá nhân / Môi giới) vẽ sau các ô đặc điểm, đọc ngay thì chưa có (WP05 "posterType:no_chip"): chờ tới 5 giây.
// - Batdongsan: nội dung tin có SĐT chưa xác thực thì trang mở hộp "SĐT chưa xác thực" và không cho sang bước 2; trước báo WP05 "continue_2",
//   nay trả câu của trang (WP04 "Trang không nhận tin: …").
// ĐÃ APPLY akachat 22:19:43 VN 09/12/2026 (sổ 20261209151943, md5 sổ = file 96dac919…): không sinh lại, module đọc lại file đã apply
// (scripts/listing-post/block-fix-sql.cjs frozenFix). Kiểm file còn đúng bản đã apply: node scripts/build-v750-sql.cjs --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.frozenFix('V750')

if (require.main === module) {
  console.log(`${module.exports.NAME}.sql đúng bản đã apply (${module.exports.CHANGED.length} block)`)
  if (!process.argv.includes('--check')) { console.error('V750 đã apply, không sinh lại. Sửa block: viết bản sửa mới bằng scripts/listing-post/block-fix-sql.cjs'); process.exit(1) }
}
