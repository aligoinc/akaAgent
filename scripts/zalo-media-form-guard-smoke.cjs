#!/usr/bin/env node
// Kiểm V8 của docs/ZALO_VIDEO_SEND_PLAN.md ở Desktop: quy tắc chung src/shared/zaloMediaFormCheck.ts (chép nguyên văn WebApp
// packages/control-api/src/zaloMediaFormCheck.ts) và phần chặn lưu ở tiến trình chính src/main/services/zaloMediaFormGuard.ts
// (IPC tạo / sửa chiến dịch). Không gọi DB: tài khoản đọc qua hàm giả.
// Chạy: node scripts/zalo-media-form-guard-smoke.cjs   (WEBAPP_REPO=<checkout akaAgentWebApp> để so md5 với bản gốc)
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const esbuild = require('esbuild')

const ROOT = path.join(__dirname, '..')
const SHARED = path.join(ROOT, 'src/shared/zaloMediaFormCheck.ts')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

function load() {
  const result = esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'src/main/services/zaloMediaFormGuard.ts')],
    bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node18', logLevel: 'silent'
  })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require)
  const shared = { exports: {} }
  new Function('module', 'exports', esbuild.transformSync(fs.readFileSync(SHARED, 'utf8'), { loader: 'ts', format: 'cjs' }).code)(shared, shared.exports)
  return { guard: mod.exports, shared: shared.exports }
}

async function main() {
  const webapp = process.env.WEBAPP_REPO
  if (webapp) {
    const source = path.join(webapp, 'packages/control-api/src/zaloMediaFormCheck.ts')
    const md5 = file => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
    assert.equal(md5(SHARED), md5(source), 'src/shared/zaloMediaFormCheck.ts phải chép nguyên văn từ WebApp')
    pass('bản Desktop trùng md5 bản WebApp')
  } else {
    console.log('SKIP so md5 với WebApp (đặt WEBAPP_REPO)')
  }

  const { guard, shared } = load()
  const MB = 1024 * 1024
  const video = { name: 'gioi-thieu.mp4', localPath: 'C:/media/gioi-thieu.mp4', cloudUrl: 'https://r2.test/gioi-thieu.mp4', sizeBytes: 5 * MB }
  const image = { name: 'anh.jpg', cloudUrl: 'https://r2.test/anh.jpg', sizeBytes: 200_000 }
  const accounts = {
    11: { isZaloShowWeb: true, isZaloServer: false },
    12: { isZaloShowWeb: false, isZaloServer: false },
    13: { isZaloShowWeb: false, isZaloServer: true }
  }
  let reads = 0
  const loadAccount = async id => { reads++; return accounts[id] ?? null }
  const blocked = async promise => {
    const error = await promise.then(() => null, caught => caught)
    assert.ok(error instanceof guard.CampaignZaloMediaError, `phải chặn, nhận ${error}`)
    assert.equal(error.code, 'campaign_zalo_browser_media_unsupported')
    assert.match(error.message, /^Tài khoản Zalo trình duyệt chỉ gửi được ảnh JPG, PNG, WEBP hoặc GIF\. Bỏ video gioi-thieu\.mp4/)
    return error
  }

  // Tạo.
  await blocked(guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_friend', accountId: 11, images: [image, video], extraSettings: { imageOption: 'all' } }, loadAccount))
  await guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_friend', accountId: 12, images: [video], extraSettings: { imageOption: 'all' } }, loadAccount)
  await guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_friend', accountId: 13, images: [video], extraSettings: { imageOption: 'all' } }, loadAccount)
  await guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_friend', accountId: 11, images: [image], extraSettings: { imageOption: 'all' } }, loadAccount)
  pass('tạo: Zalo trình duyệt + video thì chặn; tài khoản QR / Server, hoặc chỉ ảnh thì cho lưu')

  reads = 0
  await guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_friend', accountId: 11, images: [video], extraSettings: { imageOption: 'none' } }, loadAccount)
  await guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_phone', accountId: 11, images: [video], extraSettings: { enableMessage: false } }, loadAccount)
  await guard.assertZaloMediaOnCreate({ actionId: 'facebook_group_post', accountId: 11, images: [video], extraSettings: { imageOption: 'all' } }, loadAccount)
  await guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_friend', accountId: 11, images: [], extraSettings: {} }, loadAccount)
  assert.equal(reads, 0, 'không có tệp sẽ gửi thì không đọc tài khoản')
  await blocked(guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_phone', accountId: 11, images: [video], extraSettings: { enableMessage: true } }, loadAccount))
  pass('tạo: không gửi tệp / tắt "Nhắn tin" / loại khác thì không chặn, không đọc tài khoản')

  await blocked(guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_group', accountId: 11, images: [image], extraSettings: {
    advancedContentEnabled: true, advancedContentItems: [{ mediaOption: 'all', mediaItems: [video] }]
  } }, loadAccount))
  await guard.assertZaloMediaOnCreate({ actionId: 'zalo_message_group', accountId: 11, images: [video], extraSettings: {
    advancedContentEnabled: true, advancedContentItems: [{ mediaOption: 'none', mediaItems: [video] }, { mediaOption: 'all', mediaItems: [image] }]
  } }, loadAccount)
  pass('tạo: nội dung nâng cao xét tệp của các mục có gửi tệp, như bộ chạy')

  // Sửa.
  const saved = { actionId: 'zalo_message_friend', accountId: 11, images: [video], extraSettings: { imageOption: 'all' } }
  await guard.assertZaloMediaOnUpdate({ name: 'Đổi tên' }, saved, loadAccount)
  await guard.assertZaloMediaOnUpdate({ images: [{ ...video, localPath: null, provider: 'r2' }], extraSettings: { imageOption: 'all' }, accountId: 11 }, saved, loadAccount)
  await guard.assertZaloMediaOnUpdate({ images: [image] }, saved, loadAccount)
  await blocked(guard.assertZaloMediaOnUpdate({ images: [image, video] }, saved, loadAccount))
  pass('sửa: chiến dịch cũ đang có video vẫn sửa được (lưu lại cùng tệp); thêm tệp thì chặn; bỏ video thì cho lưu')

  const onServer = { ...saved, accountId: 13 }
  await blocked(guard.assertZaloMediaOnUpdate({ accountId: 11 }, onServer, loadAccount))
  await guard.assertZaloMediaOnUpdate({ accountId: 12 }, onServer, loadAccount)
  await blocked(guard.assertZaloMediaOnUpdate({ extraSettings: { imageOption: 'all', advancedContentEnabled: false } }, { ...saved, extraSettings: { imageOption: 'none' } }, loadAccount))
  await guard.assertZaloMediaOnUpdate({ name: 'x' }, null, loadAccount)
  pass('sửa: đổi sang tài khoản Zalo trình duyệt / bật gửi tệp thì chặn; đổi sang QR thì cho lưu; không đọc được bản cũ thì bỏ qua')

  // Quy tắc chung: video lớn chỉ nhắc, không chặn.
  const large = shared.checkZaloMediaForm({ actionId: 'zalo_message_phone', browserAccount: false, enableMessage: true,
    images: [{ name: 'lon.mp4', cloudUrl: 'https://r2.test/lon.mp4', sizeBytes: 21 * MB }] })
  assert.equal(large.blockMessage, null)
  assert.deepEqual(large.warnings, [shared.ZALO_LARGE_VIDEO_WARNING])
  pass('video trên 20 MB: chỉ nhắc')

  console.log(`\n${checks} nhóm kiểm tra đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
