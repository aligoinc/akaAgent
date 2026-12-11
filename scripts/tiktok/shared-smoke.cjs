// Kiểm src/shared/tiktok.ts: node scripts/tiktok/shared-smoke.cjs
const path = require('path')
const { buildSync } = require('esbuild')
const out = path.join(require('os').tmpdir(), `tiktok-shared-${process.pid}.cjs`)
buildSync({ entryPoints: [path.join(__dirname, '../../src/shared/tiktok.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent' })
const t = require(out)
let pass = 0, fail = 0
function eq(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want)
  if (a === b) pass++
  else { fail++; console.log(`FAIL ${name}\n  got  ${a}\n  want ${b}`) }
}

// Danh sách tài khoản
eq('user @', t.normalizeTiktokUsername('@ShopABC'), { ok: true, username: '@shopabc' })
eq('user trần', t.normalizeTiktokUsername('asanh.quan7'), { ok: true, username: '@asanh.quan7' })
eq('user link', t.normalizeTiktokUsername('https://www.tiktok.com/@Boodiann?lang=vi'), { ok: true, username: '@boodiann' })
eq('user link không scheme', t.normalizeTiktokUsername('tiktok.com/@beans.saigon'), { ok: true, username: '@beans.saigon' })
eq('user link video', t.normalizeTiktokUsername('https://www.tiktok.com/@boodiann/video/7710219771635272968'), { ok: true, username: '@boodiann' })
eq('user link m.', t.normalizeTiktokUsername('https://m.tiktok.com/@x_y.z'), { ok: true, username: '@x_y.z' })
eq('user link rút gọn', t.normalizeTiktokUsername('https://vm.tiktok.com/ZSabc123/'), { ok: false, reason: 'short_link' })
eq('user link facebook', t.normalizeTiktokUsername('https://facebook.com/@abc'), { ok: false, reason: 'not_tiktok' })
eq('user trống', t.normalizeTiktokUsername('  '), { ok: false, reason: 'empty' })
eq('user có dấu cách', t.normalizeTiktokUsername('quán ăn'), { ok: false, reason: 'invalid' })
eq('user dấu chấm cuối', t.normalizeTiktokUsername('abc.'), { ok: false, reason: 'invalid' })
eq('user 1 ký tự', t.normalizeTiktokUsername('a'), { ok: false, reason: 'invalid' })
eq('user trang không phải @', t.normalizeTiktokUsername('https://www.tiktok.com/explore'), { ok: false, reason: 'invalid' })
eq('profile url', t.tiktokProfileUrl('@abc'), 'https://www.tiktok.com/@abc')

// Link video / bài ảnh
eq('video', t.parseTiktokPostUrl('https://www.tiktok.com/@asanh.quan7/video/7717655516993834292?is_from_webapp=1'), { username: '@asanh.quan7', postId: '7717655516993834292', kind: 'video' })
eq('photo', t.parseTiktokPostUrl('www.tiktok.com/@Abc/photo/7712345678901234567'), { username: '@abc', postId: '7712345678901234567', kind: 'photo' })
eq('không phải video', t.parseTiktokPostUrl('https://www.tiktok.com/@abc'), null)
eq('video url', t.tiktokPostUrl({ username: '@abc', postId: '1234567890' }), 'https://www.tiktok.com/@abc/video/1234567890')

// Mã -> thời điểm (đo đợt 0: video 1 đăng 10/12 19:45:01 VN, comment 1 lúc 11/12 12:40:23 VN)
eq('id video', t.tiktokIdUnixSeconds('7717655516993834292'), 1796906701)
eq('id comment', t.tiktokIdUnixSeconds('7717917174790144774'), 1796967623)
eq('id sai', t.tiktokIdUnixSeconds('abc'), null)
eq('id quá ngắn', t.tiktokIdUnixSeconds('123'), null)

// Từ khoá, nguồn
eq('keyword', t.normalizeTiktokKeyword('  quán   ăn  quận 7 '), 'quán ăn quận 7')
eq('keyword trống', t.normalizeTiktokKeyword(' '), null)
eq('source lạ', t.normalizeTiktokSeedingSource('x'), 'accounts')
eq('source', t.normalizeTiktokSeedingSource('keyword_videos'), 'keyword_videos')

// Nội dung comment: Enter là gửi nên xuống dòng thành dấu cách
eq('comment nhiều dòng', t.normalizeTiktokCommentText('Ngon quá\nghé thử\r\n  nha'), 'Ngon quá ghé thử nha')
eq('comment cắt', t.normalizeTiktokCommentText('abcdef', 3), 'abc')
eq('comment emoji không cắt đôi', t.normalizeTiktokCommentText('😋😋😋', 2), '😋😋')
eq('comment trần 2200', t.tiktokCommentLength(t.normalizeTiktokCommentText('x'.repeat(5000), 99999)), 2200)

// Giới thiệu
eq('bio số chấm', t.extractTiktokBioContacts('Đặt bàn: 0909.123.456 | Zalo 0378 123 456'), { phones: ['0909123456', '0378123456'], emails: [] })
eq('bio +84', t.extractTiktokBioContacts('📞 +84 912 345 678 ✉️ Shop.ABC@gmail.com.'), { phones: ['0912345678'], emails: ['shop.abc@gmail.com'] })
eq('bio số cũ', t.extractTiktokBioContacts('LH 01662345678'), { phones: ['0362345678'], emails: [] })
eq('bio giá không phải SĐT', t.extractTiktokBioContacts('Giá 10.000.000.000đ, mở 7h-22h'), { phones: [], emails: [] })
eq('bio trùng', t.extractTiktokBioContacts('0909123456 - 0909 123 456'), { phones: ['0909123456'], emails: [] })
eq('bio trống', t.extractTiktokBioContacts(null), { phones: [], emails: [] })

require('fs').unlinkSync(out)
console.log(`tiktok shared smoke: ${pass} đạt, ${fail} hỏng`)
process.exit(fail ? 1 : 0)
