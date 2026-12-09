#!/usr/bin/env node
'use strict'
// V746: bước kiểm trên trang lúc khách soạn tin (block "[engine] web_post_<trang>_precheck"), làm theo yêu cầu 09/12/2026 "chặn ngay ở bước lên
// chiến dịch, không để chạy gặp lỗi rồi mới kêu khách sửa":
//   - Cafeland: hỏi trang tiêu đề / mô tả có giống từ 70% tin cùng loại trong tỉnh không (đúng lệnh trang gọi ở bước Nội dung, chỉ kiểm, không lưu),
//     có thì form chặn lưu.
//   - Mua Bán: báo khi tài khoản hết lượt "Tin miễn phí" (không chặn lưu; lúc đăng tin chờ tới ngày có lượt).
//   - Alonhadat: báo khi tài khoản hết số tin được đăng / chưa được chứng thực (không chặn lưu).
//   - Batdongsan bước 3: ô số ngày vẽ sau thẻ gói, chờ tới 10 giây (quét 09/12 báo nhầm WP05 "duration").
// Chỉ dữ liệu (auto_blocks.code). Bộ sinh: scripts/listing-post/block-fix-sql.cjs. Ghi file: node scripts/build-v746-sql.cjs; so file: --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.buildBlockFix({
  version: 'V746',
  name: 'migration_v746_listing_post_precheck_dup_quota',
  rollback: 'rollback_v746_listing_post_precheck_dup_quota',
  generator: 'scripts/build-v746-sql.cjs',
  title: 'LISTING POST PRECHECK DUPLICATE QUOTA',
  notes: [
    'Bước kiểm lúc soạn tin: Cafeland kiểm tin trùng (chặn lưu); Mua Bán, Alonhadat báo hết lượt đăng (không chặn).',
    'Batdongsan bước 3: chờ ô số ngày vẽ xong (tới 10 giây) trước khi báo trang đổi giao diện.',
    'App cũ đọc kết quả mới: { duplicate } coi như chưa kiểm được (không chặn), { quota } bị bỏ qua.'
  ]
})

if (require.main === module) F.writeFix(module.exports)
