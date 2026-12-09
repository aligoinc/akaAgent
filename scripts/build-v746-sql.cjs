#!/usr/bin/env node
'use strict'
// V746: Batdongsan bước 3 "Cấu hình & thanh toán": ô số ngày vẽ sau thẻ gói, block đọc ngay sau khi chọn gói thì có lúc chưa có và báo nhầm WP05
// "duration" (quét đủ tổ hợp bằng app thật 09/12/2026: 4 / 28 tin); chờ ô số ngày tới 10 giây.
// Chỉ dữ liệu (auto_blocks.code). Bộ sinh: scripts/listing-post/block-fix-sql.cjs. Ghi file: node scripts/build-v746-sql.cjs; so file: --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.buildBlockFix({
  version: 'V746',
  name: 'migration_v746_listing_post_bds_duration_wait',
  rollback: 'rollback_v746_listing_post_bds_duration_wait',
  generator: 'scripts/build-v746-sql.cjs',
  title: 'LISTING POST BDS DURATION WAIT',
  notes: ['Batdongsan bước 3: chờ ô số ngày vẽ xong (tới 10 giây) trước khi báo trang đổi giao diện.']
})

if (require.main === module) F.writeFix(module.exports)
