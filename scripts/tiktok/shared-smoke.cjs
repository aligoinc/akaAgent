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

// Lấy data đẩy vào Nhóm data (src/shared/tiktokCollect.ts)
const outCollect = path.join(require('os').tmpdir(), `tiktok-collect-${process.pid}.cjs`)
buildSync({ entryPoints: [path.join(__dirname, '../../src/shared/tiktokCollect.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: outCollect, logLevel: 'silent' })
const c = require(outCollect)
const def = c.normalizeTiktokCollectSettings(undefined)
eq('collect mặc định', def, { enabled: false, groups: {}, fields: ['nickname', 'username', 'profileUrl', 'bio', 'followers', 'videoUrl'],
  infoMap: { info1: 'username', info2: 'profileUrl', info3: 'followers', info4: 'videoUrl', info5: '' } })
eq('collect bỏ trường lạ, nhóm sai', c.normalizeTiktokCollectSettings({ enabled: true, fields: ['bio', 'x', 'bio'], infoMap: { info1: 'x', info2: 'bio' },
  groups: { account: { groupId: 5, groupName: ' A ' }, phone: { groupId: 'abc' }, video: { groupId: -1 } } }),
  { enabled: true, groups: { account: { groupId: 5, groupName: 'A' } }, fields: ['bio'],
    infoMap: { info1: '', info2: 'bio', info3: '', info4: '', info5: '' } })
eq('collect chặn lưu', c.tiktokCollectSaveIssue({ ...def, enabled: true }), 'Chọn ít nhất một Nhóm data để đẩy data')
eq('collect tắt không chặn', c.tiktokCollectSaveIssue(def), null)
eq('collect có nhóm không chặn', c.tiktokCollectSaveIssue({ ...def, enabled: true, groups: { email: { groupId: 1, groupName: '' } } }), null)
eq('bio link', c.tiktokBioLinks('https://linktr.ee/abc', 'Xem www.shop.vn, https://linktr.ee/abc).'), 'https://linktr.ee/abc www.shop.vn')

const rec = (u, extra = {}) => ({ username: u, nickname: '', bio: '', bioLink: '', followers: 10, videoCount: null, caption: 'cap',
  videoUrl: `https://www.tiktok.com/@${u}/video/7717655516993834292`, commentText: 'hay', ...extra })
const settings = { ...def, enabled: true, fields: ['username', 'followers', 'videoCount'] }
const rows = c.tiktokCollectRows(settings, [
  rec('Shop.ABC', { nickname: 'Shop ABC', bio: 'Zalo 0909 123 456, mail a@b.vn' }),
  rec('shop.abc', { videoUrl: 'https://www.tiktok.com/@shop.abc/video/7717655516993834299' }),
  rec('bad name!'),
  rec('quan7', { bio: '0909123456', videoUrl: 'https://vm.tiktok.com/x' })
], { campaignId: 9 })
eq('rows tài khoản bỏ trùng + bỏ tên sai', rows.account.map(r => [r.uid, r.name, r.url, r.contactType, r.flatformType]), [
  ['@shop.abc', 'Shop ABC', 'https://www.tiktok.com/@shop.abc', 'person', 'tiktok'],
  ['@quan7', '@quan7', 'https://www.tiktok.com/@quan7', 'person', 'tiktok']])
eq('rows info + extra', [rows.account[0].info1, rows.account[0].info3, rows.account[0].info5, rows.account[0].extraData],
  ['@shop.abc', '10', undefined, { campaignId: 9, tiktok: { username: '@shop.abc', followers: '10' } }])
eq('rows SĐT bỏ trùng giữa tài khoản', rows.phone.map(r => [r.uid, r.phone, r.email, r.contactType, r.flatformType]), [['0909123456', '0909123456', 'a@b.vn', 'phone', null]])
eq('rows email', rows.email.map(r => [r.uid, r.phone, r.flatformType]), [['a@b.vn', '0909123456', 'email']])
eq('rows video bỏ link sai', rows.video.map(r => [r.uid, r.contactType, r.flatformType, r.name]), [
  ['https://www.tiktok.com/@Shop.ABC/video/7717655516993834292', 'campaign_input', 'tiktok', 'cap'],
  ['https://www.tiktok.com/@shop.abc/video/7717655516993834299', 'campaign_input', 'tiktok', 'cap']])

eq('đọc dòng comment', c.readTiktokOwnerRecord({ tiktok: { owner: 'shop.abc', ownerName: 'Shop', url: 'u', caption: 'cap', text: 'hay',
  author: { username: 'Shop.ABC', nickname: '', bio: 'b', bioLink: '', followers: '12', videoCount: null } } }),
  { username: 'shop.abc', nickname: 'Shop', bio: 'b', bioLink: '', followers: 12, videoCount: null, videoUrl: 'u', caption: 'cap', commentText: 'hay' })
eq('đọc dòng thả tim (không có author)', c.readTiktokOwnerRecord({ tiktok: { owner: 'shop.abc', url: 'u' } }), null)
eq('đọc dòng sai', c.readTiktokOwnerRecord(null), null)

// Nhập file vào Nhóm data TikTok (cửa sổ "Thêm từ file data"): tài khoản chuẩn hoá @username, từ khoá bỏ trùng không phân biệt hoa thường.
const outImport = path.join(require('os').tmpdir(), `tiktok-import-${process.pid}.cjs`)
buildSync({ entryPoints: [path.join(__dirname, '../../src/shared/campaignImportVerification.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: outImport, logLevel: 'silent' })
const im = require(outImport)
const source = (data, row) => ({ data, location: { source: 'kiem.xlsx', sheet: 'Data', row, item: 1 } })
const verifyImport = (actionId, rows, kind = 'excel') => im.verifyImportRows(rows.map((data, index) => source(data, index + 2)), { platform: 'tiktok', actionId, kind })
const brief = result => ({ valid: result.valid.map(e => [e.row.name, e.row.uid, e.row.phone, e.row.info1]), rejected: result.rejected.map(e => e.reason), duplicates: result.duplicates.map(e => e.row.uid) })
eq('nhập tài khoản', brief(verifyImport(im.DATA_GROUP_TIKTOK_PERSON_ACTION, [
  { name: 'Quán A', uid: 'https://www.tiktok.com/@Quan.A?lang=vi', info1: 'VIP' }, { name: '', uid: '@quan_b', info1: '' }, { name: 'trùng', uid: 'QUAN.A', info1: '' },
  { name: '@quan_c', uid: '', info1: '' }, { name: 'x', uid: 'https://vm.tiktok.com/ZSabc/', info1: '' }, { name: 'y', uid: 'https://facebook.com/abc', info1: '' }, { name: 'z', uid: 'quán ăn', info1: '' }])),
{ valid: [['Quán A', '@quan.a', '', 'VIP'], ['', '@quan_b', '', ''], ['', '@quan_c', '', '']],
  rejected: ['Link rút gọn, hãy dán link trang tài khoản.', 'Không phải link TikTok.', 'Không đọc được tài khoản TikTok.'], duplicates: ['@quan.a'] })
eq('nhập từ khoá', brief(verifyImport(im.DATA_GROUP_TIKTOK_KEYWORD_ACTION, [
  { name: '', uid: 'quán ăn quận 7', info1: '' }, { name: '', uid: '  QUÁN ĂN  quận 7', info1: '' }, { name: 'trà sữa', uid: '', info1: '' }])),
{ valid: [['', 'quán ăn quận 7', '', ''], ['', 'trà sữa', '', '']], rejected: [], duplicates: ['QUÁN ĂN quận 7'] })
const columns = (actionId, rows) => im.detectImportColumns({ rows: rows.map(row => row.map(value => ({ value, text: String(value) }))) }, 'tiktok', actionId)
const person = columns(im.DATA_GROUP_TIKTOK_PERSON_ACTION, [['Tên', 'Tài khoản TikTok', 'Info1'], ['Quán A', '@quan.a', 'VIP'], ['Quán B', '@quan_b', '']])
eq('nhận cột tài khoản theo tiêu đề', [person.mapping.name, person.mapping.uid, person.hasHeader], [0, 1, true])
const words = columns(im.DATA_GROUP_TIKTOK_KEYWORD_ACTION, [['STT', 'Từ khoá'], ['1', 'quán ăn quận 7'], ['2', 'trà sữa']])
eq('nhận cột từ khoá theo tiêu đề', [words.mapping.uid, words.hasHeader], [1, true])
// Loại Nhóm data theo nguồn của chiến dịch; bảng khai báo trống (DB chưa có V768) thì chưa cho chọn nhóm.
const mapped = { id: 'tiktok_comment_seeding', dataTypes: [{ dataTypeCode: 'tiktok_person', canTarget: true }, { dataTypeCode: 'tiktok_search_keyword', canTarget: true }] }
eq('loại nhóm theo nguồn', ['accounts', 'keyword_accounts', 'keyword_videos'].map(t.tiktokGroupDataTypeCode), ['tiktok_person', 'tiktok_search_keyword', 'tiktok_search_keyword'])
eq('thu bảng khai báo theo nguồn', t.narrowTiktokActionDataTypes(mapped, 'keyword_videos').dataTypes.map(d => d.dataTypeCode), ['tiktok_search_keyword'])
eq('DB chưa có V768', [t.tiktokActionTakesDataGroups(mapped), t.tiktokActionTakesDataGroups({ ...mapped, dataTypes: [] })], [true, false])
require('fs').unlinkSync(outImport)

require('fs').unlinkSync(outCollect)
require('fs').unlinkSync(out)
console.log(`tiktok shared smoke: ${pass} đạt, ${fail} hỏng`)
process.exit(fail ? 1 : 0)
