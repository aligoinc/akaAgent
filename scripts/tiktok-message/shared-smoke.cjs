// node scripts/tiktok-message/shared-smoke.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { buildSync } = require('esbuild')

const out = path.join(os.tmpdir(), `tiktok-message-shared-${process.pid}.cjs`)
buildSync({
  stdin: {
    resolveDir: path.resolve(__dirname, '../../src'),
    contents: `
      exports.t = require('./shared/tiktokMessage')
      exports.tt = require('./shared/tiktok')
      exports.types = require('./shared/types')
      exports.split = require('./shared/campaignDataSplit')
      exports.repeat = require('./shared/campaignRepeat')
      exports.groups = require('./shared/campaignResultGroups')
      exports.actions = require('./shared/campaignActionDescriptors')
      exports.append = require('./shared/campaignAppendData')
      exports.guard = require('./main/services/tiktokMessageFormGuard')
    `
  },
  platform: 'node', format: 'cjs', bundle: true, outfile: out, logLevel: 'silent'
})
const { t, tt, types, split, repeat, groups, actions, append, guard } = require(out)
fs.unlinkSync(out)

const account = { kind: 'account', uid: '@shopabc', name: '@shopabc' }
const videoId = '7350192837465012345'
const video = { kind: 'video', uid: `https://www.tiktok.com/@shopabc/video/${videoId}`, name: `@shopabc · video ${videoId}`, videoId }
const photo = `tiktok.com/@ShopABC/photo/${videoId}?lang=vi-VN`
for (const input of ['@ShopABC', '  ShopABC  ', 'https://www.tiktok.com/@ShopABC?lang=vi', 'https://tiktok.com/@shopabc/', 'tiktok.com/@ShopABC']) {
  assert.deepEqual(t.normalizeTiktokMessageTarget(input), { ok: true, target: account })
}
for (const input of [video.uid, photo, `https://www.tiktok.com/@ShopABC/video/${videoId}/?lang=en`]) {
  assert.deepEqual(t.normalizeTiktokMessageTarget(input), { ok: true, target: video })
}
for (const [input, reason] of [
  ['https://vt.tiktok.com/ZZ/', 'short_link'], ['vm.tiktok.com/123', 'short_link'],
  [`https://vm.tiktok.com/@shopabc/video/${videoId}`, 'short_link'],
  ['https://facebook.com/@shopabc', 'not_tiktok'], ['   ', 'empty'], ['tên sai', 'invalid'],
  ['https://www.tiktok.com/@shopabc/photo/abc', 'invalid'], ['https://tiktok.com/@%XX', 'invalid'],
  ['https://tiktok.com/@shopabc/video', 'invalid'], [`${video.uid}/extra`, 'invalid']
]) assert.deepEqual(t.normalizeTiktokMessageTarget(input), { ok: false, reason, raw: input.trim() })

assert.deepEqual(t.parseTiktokMessageTargetRows(`@ShopABC\r\n\n${photo}\rshopabc\n${video.uid}\nvm.tiktok.com/test\nQuan.7`), {
  rows: [account, video, { kind: 'account', uid: '@quan.7', name: '@quan.7' }],
  rejected: [{ line: 2, reason: 'empty', raw: '' }, { line: 6, reason: 'short_link', raw: 'vm.tiktok.com/test' }],
  duplicates: 2
})
assert.equal(t.tiktokMessageLength('a\u{1F600}'), 2)
assert.equal(t.tiktokMessageTooLongQuestion(['a\u{1F600}', 'bc'], 2), null)
assert.match(t.tiktokMessageTooLongQuestion(['a', 'abc'], 2), /thứ 2 dài 3 ký tự/)
assert.equal(t.tiktokMessageTooLongQuestion(['a'.repeat(149)], 100),
  'Tin nhắn thứ 1 dài 149 ký tự, vượt giới hạn 100 ký tự. TikTok có thể không gửi được tin quá dài.')
assert.equal(tt.parseTiktokLimits(null, null).messageMaxChars, 1000)
assert.equal(tt.parseTiktokLimits(null, null, '735').messageMaxChars, 735)

const actionId = 'tiktok_message'
assert.ok(t.isTiktokMessageAction(actionId) && !t.isTiktokMessageAction('tiktok_comment_seeding'))
assert.ok(tt.isTiktokActionCode(actionId))
assert.deepEqual(t.TIKTOK_MESSAGE_DEFAULT_LIMITS, { daily: 30, hourly: 9, sleepSeconds: 30 })
assert.deepEqual(actions.getCampaignActionDescriptors({ actionId }), [{ code: actionId, name: 'Nhắn tin TikTok' }])
assert.deepEqual(actions.getCampaignExecutableActionDescriptors({ actionId, extraSettings: { enablePostLike: true } }),
  [{ code: actionId, name: 'Nhắn tin TikTok' }])
assert.equal(types.getDataGroupCampaignRouting(actionId), 'portable')
assert.equal(types.getCampaignInputDataRequirement(actionId).field, 'uid')
assert.equal(split.defaultSplitDataAcrossAccounts(actionId), true)
assert.equal(split.resolveSplitDataAcrossAccounts(actionId, false, true), false)
assert.deepEqual(repeat.campaignRepeatUnits(actionId), ['minute', 'hour', 'day'])
// API Web chưa hỗ trợ nhóm kết quả cho tin nhắn. Nhóm data đầu vào vẫn dùng được.
assert.equal(groups.campaignResultGroupsSupported(actionId), false)
assert.deepEqual(groups.campaignResultEnabledActionCodes(actionId), [])
assert.ok(!groups.campaignResultGroupAccepts(actionId, 'tiktok_person'))
assert.ok(groups.campaignResultGroupAccepts('tiktok_comment_seeding', 'tiktok_person'))
assert.ok(!groups.campaignResultGroupAccepts(actionId, 'tiktok_video_url') && !groups.campaignResultGroupAccepts(actionId, null))
assert.deepEqual(append.classifyAppendInputData(actionId,
  [photo, video.uid, 'ShopABC', 'vm.tiktok.com/test'].map(uid => ({ uid })), new Set(['@shopabc']), { skipExisting: true }
), { acceptedIndexes: [0], invalidIndexes: [3], batchDuplicateIndexes: [1], existingIndexes: [2] })

const image = { name: 'shop.png', cloudUrl: 'https://example.org/shop.png' }
const save = guard.assertTiktokMessageContent
const images = Array(12).fill(image)
const tooManyImages = /TikTok cho gửi tối đa 9 ảnh mỗi lần\./
assert.throws(() => save({ actionId, content: ' | ', images: [] }), /Nhập nội dung tin nhắn hoặc chọn ảnh\./)
save({ actionId, content: 'Xin chào', images: Array(12).fill({ name: 'shop.png' }), extraSettings: { imageOption: 'none' } })
save({ actionId, images, extraSettings: { imageOption: 'random' } })
save({ actionId, images, extraSettings: { imageOption: 'random', randomImageCount: 3 } })
save({ actionId, images: images.slice(0, 9), extraSettings: { imageOption: 'random', randomImageCount: 10 } })
assert.throws(() => save({ actionId, images, extraSettings: { imageOption: 'random', randomImageCount: 10 } }), tooManyImages)
assert.throws(() => save({ actionId, images: images.slice(0, 10), extraSettings: { imageOption: 'all' } }), tooManyImages)
assert.throws(() => save({ actionId, content: 'Xin chào', images: images.slice(0, 10) }), tooManyImages)
assert.throws(() => save({ actionId, images: [{ name: 'shop.png', localPath: '/tmp/shop.png' }] }), /tải ảnh lên/)
assert.throws(() => save({ content: '' }, { actionId, content: 'Xin chào' }), /Nhập nội dung/)
assert.throws(() => save({ images: [] }, { actionId, images: [image] }), /Nhập nội dung/)
assert.throws(() => save({ extraSettings: { imageOption: 'none' } }, { actionId, images: [image] }), /Nhập nội dung/)
save({ actionId, images: Array(9).fill(image) })
save({ content: '' }, { actionId, images: [image] })
save({ images: [] }, { actionId, content: 'Xin chào' })
save({ actionId: 'tiktok_comment_seeding', images: [] })
// Ô "Không nhắn lại người đã nhắn trong chiến dịch": chưa có cài đặt = bật, chỉ false mới tắt.
{
  const { tiktokMessageSkipMessaged: skip } = t
  assert.equal(skip(undefined), true)
  assert.equal(skip({}), true)
  assert.equal(skip({ tiktokMessage: { version: 1 } }), true)
  assert.equal(skip({ tiktokMessage: { version: 1, skipMessaged: 'false' } }), true)
  assert.equal(skip({ tiktokMessage: { version: 1, skipMessaged: false } }), false)
}
console.log('TikTok - Nhắn tin: chuẩn hoá, giới hạn, chia data, nhóm kết quả và kiểm khi lưu đạt.')
