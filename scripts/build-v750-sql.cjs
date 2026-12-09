#!/usr/bin/env node
'use strict'
// V750: ba lỗi tìm ra khi chạy thật "Copy từ nguồn" 09/12/2026 (app dev, chạy thử dừng trước nút đăng):
// - Nhà Tốt: hộp "Chọn địa chỉ" không mở trong cửa sổ chạy ngầm (2 / 2 lần, WP05 "address_modal"): phát thêm sự kiện focus / focusin khi bấm ô.
// - Nhà Tốt: nút "Bạn là" (Cá nhân / Môi giới) vẽ sau các ô đặc điểm, đọc ngay thì chưa có (WP05 "posterType:no_chip"): chờ tới 5 giây.
// - Batdongsan: nội dung tin có SĐT chưa xác thực thì trang mở hộp "SĐT chưa xác thực" và không cho sang bước 2; trước báo WP05 "continue_2",
//   nay trả câu của trang (WP04 "Trang không nhận tin: …").
// Chỉ dữ liệu (auto_blocks.code). Bộ sinh: scripts/listing-post/block-fix-sql.cjs. Ghi file: node scripts/build-v750-sql.cjs; so file: --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.buildBlockFix({
  version: 'V750',
  name: 'migration_v750_listing_post_nhatot_bds_run_fixes',
  rollback: 'rollback_v750_listing_post_nhatot_bds_run_fixes',
  generator: 'scripts/build-v750-sql.cjs',
  title: 'LISTING POST NHATOT ADDRESS / POSTER, BDS UNVERIFIED PHONE',
  notes: [
    'Nhà Tốt: bấm ô "Chọn địa chỉ" kèm focus / focusin (cửa sổ chạy ngầm không có tiêu điểm); chờ nút "Bạn là" tới 5 giây.',
    'Batdongsan: hộp "SĐT chưa xác thực" thì trả câu của trang (WP04) thay vì WP05.'
  ]
})

if (require.main === module) F.writeFix(module.exports)
