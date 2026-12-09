#!/usr/bin/env node
'use strict'
// V746: Batdongsan bước 3 "Cấu hình & thanh toán": ô số ngày vẽ sau thẻ gói, block đọc ngay sau khi chọn gói thì có lúc chưa có và báo nhầm WP05
// "duration" (quét đủ tổ hợp bằng app thật 09/12/2026: 4 / 28 tin); chờ ô số ngày tới 10 giây.
// ĐÃ APPLY akachat 18:04:30 VN 09/12/2026 (sổ 20261209110430, md5 sổ = file d9ceeef1…): không sinh lại, module đọc lại file đã apply
// (scripts/listing-post/block-fix-sql.cjs frozenFix). Kiểm file còn đúng bản đã apply: node scripts/build-v746-sql.cjs --check.
const F = require('./listing-post/block-fix-sql.cjs')

module.exports = F.frozenFix('V746')

if (require.main === module) {
  console.log(`${module.exports.NAME}.sql đúng bản đã apply (${module.exports.CHANGED.length} block)`)
  if (!process.argv.includes('--check')) { console.error('V746 đã apply, không sinh lại. Sửa block: viết bản sửa mới bằng scripts/listing-post/block-fix-sql.cjs'); process.exit(1) }
}
